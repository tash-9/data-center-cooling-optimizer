import cors from "cors";
import express, { Express } from "express";
import { creatorFromConfig } from "../integration/ml/predictionCreator";
import { PythonMlWorker } from "../integration/ml/pythonWorker";
import {
  CommandInvoker,
  RecordRecommendationDecisionCommand,
  UpdateThresholdCommand,
} from "../application/alert/commands";
import { AlertRuleChecker } from "../application/alert/checker";
import { AlertMessageWriter } from "../application/alert/formatter";
import {
  AlertPublisher,
  AuditAlertObserver,
  DashboardFeedObserver,
  NotifyingObserver,
} from "../application/alert/observers";
import { AlertService } from "../application/alert/service";
import { detectorFromConfig } from "../application/anomaly_detection/detectors";
import { AnomalyDetectionService } from "../application/anomaly_detection/service";
import { ReadingPipelineFacade } from "../application/ingest";
import { MonitoringService } from "../application/monitoring/service";
import { PredictionModule } from "../application/prediction/service";
import { RecommendationService } from "../application/recommendation/service";
import { ForecastComparer } from "../application/reporting/comparison";
import { ReportingService } from "../application/reporting/service";
import { AppConfig, loadConfig } from "../core/config";
import { observeRequest } from "../presentation/observe";
import { hashPassword, verifyPassword } from "../core/security";
import { CachingReadingRepository } from "../data_access/cachingReadingRepository";
import {
  AlertRepository,
  AnomalyRepository,
  PredictionRepository,
  ReadingRepository,
  RecommendationRepository,
  ThresholdRepository,
  UserRepository,
} from "../data_access/interfaces";
import {
  InMemoryAlertRepository,
  InMemoryAnomalyRepository,
  InMemoryPredictionRepository,
  InMemoryReadingRepository,
  InMemoryRecommendationRepository,
  InMemoryThresholdRepository,
  InMemoryUserRepository,
} from "../data_access/memory";
import { Thresholds, User } from "../domain/models";
import { Bulkhead } from "../resilience/bulkhead";
import { CircuitBreaker } from "../resilience/circuitBreaker";
import { createApp } from "../presentation/http";
import { MqttAlertPublisher } from "../presentation/mqttAlertPublisher";
import { MqttSubscriber } from "../presentation/mqttSubscriber";

export interface Container {
  config: AppConfig;
  app: Express;
  users: UserRepository;
  thresholds: ThresholdRepository;
  monitoring: MonitoringService;
  prediction: PredictionModule;
  recommendation: RecommendationService;
  alerts: AlertService;
  reporting: ReportingService;
  ingest: ReadingPipelineFacade;
  commands: CommandInvoker;
  dashboardFeed: DashboardFeedObserver;
  auditLog: AuditAlertObserver;
  notifier: NotifyingObserver;
  mqtt: MqttSubscriber | null;
  alertEvents: MqttAlertPublisher | null;
  mlWorker: PythonMlWorker | null;
  breaker: CircuitBreaker;
  thresholdCommand(next: Thresholds, username?: string): UpdateThresholdCommand;
  recommendationDecisionCommand(
    readingId: string,
    nodeId: string,
    decision: "accepted" | "declined",
    username: string,
  ): RecordRecommendationDecisionCommand;
}

function seedUsers(users: UserRepository, adminPassword: string, operatorPassword: string): void {
  const accounts = [
    { username: "admin", password: adminPassword, role: "admin" },
    { username: "operator", password: operatorPassword, role: "operator" },
  ];
  for (const account of accounts) {
    const existing = users.find(account.username);
    if (!existing || !verifyPassword(account.password, existing.passwordHash)) {
      users.save({ username: account.username, passwordHash: hashPassword(account.password), role: account.role });
    }
  }
}

export async function buildContainer(env: NodeJS.ProcessEnv = process.env): Promise<Container> {
  const config = loadConfig(env);
  let readings: ReadingRepository;
  let predictions: PredictionRepository;
  let anomalies: AnomalyRepository;
  let recommendations: RecommendationRepository;
  let alertsRepo: AlertRepository;
  let thresholds: ThresholdRepository;
  let users: UserRepository;

  if (config.storage === "memory") {
    readings = new InMemoryReadingRepository();
    predictions = new InMemoryPredictionRepository();
    anomalies = new InMemoryAnomalyRepository();
    recommendations = new InMemoryRecommendationRepository();
    alertsRepo = new InMemoryAlertRepository();
    thresholds = new InMemoryThresholdRepository({
      tempWarnC: config.tempWarnC,
      tempCritC: config.tempCritC,
      humidityWarnPct: 70,
    });
    users = new InMemoryUserRepository();
  } else {
    const { SqliteDatabase } = require("../database/connection") as typeof import("../database/connection");
    const sqlite = require("../data_access/sqlite") as typeof import("../data_access/sqlite");
    const db = new SqliteDatabase(config.sqlitePath);
    readings = new sqlite.SqliteReadingRepository(db);
    predictions = new sqlite.SqlitePredictionRepository(db);
    anomalies = new sqlite.SqliteAnomalyRepository(db);
    recommendations = new sqlite.SqliteRecommendationRepository(db);
    alertsRepo = new sqlite.SqliteAlertRepository(db);
    thresholds = new sqlite.SqliteThresholdRepository(db, {
      tempWarnC: config.tempWarnC,
      tempCritC: config.tempCritC,
      humidityWarnPct: 70,
    });
    users = new sqlite.SqliteUserRepository(db);
  }

  readings = new CachingReadingRepository(readings, 3000);
  seedUsers(users, config.adminPassword, config.operatorPassword);

  const monitoring = new MonitoringService(readings);
  const breaker = new CircuitBreaker({
    failureThreshold: config.breakerThreshold,
    cooldownMs: config.breakerCooldownMs,
  });
  const bulkhead = new Bulkhead(config.predictionBulkhead);
  let mlWorker: PythonMlWorker | null = null;
  if (!config.predictionUrl) {
    mlWorker = new PythonMlWorker();
    try {
      await mlWorker.start();
    } catch (error) {
      console.error(`ml worker unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
      mlWorker.stop();
      mlWorker = null;
    }
  }
  const prediction = new PredictionModule(
    creatorFromConfig(config.predictionModel, {
      worker: mlWorker,
      predictionUrl: config.predictionUrl || undefined,
      timeoutMs: config.predictionTimeoutMs,
      budgetMs: config.predictionBudgetMs,
      breaker,
      bulkhead,
      retryAttempts: Math.max(1, config.predictionRetries),
      serviceKey: config.serviceKey,
    }),
    predictions,
  );
  const anomaly = new AnomalyDetectionService(anomalies, thresholds, detectorFromConfig(config.anomalyStrategy), {
    riseLimitC: config.tempRiseC,
    windowMs: config.tempRiseWindowS * 1000,
  });
  const recommendation = new RecommendationService(recommendations, thresholds, readings);
  const publisher = new AlertPublisher();
  const dashboardFeed = new DashboardFeedObserver();
  const auditLog = new AuditAlertObserver();
  const notifier = new NotifyingObserver();
  publisher.subscribe(dashboardFeed);
  publisher.subscribe(auditLog);
  publisher.subscribe(notifier);
  let alertEvents: MqttAlertPublisher | null = null;
  if (config.mqttEventsEnabled) {
    alertEvents = new MqttAlertPublisher(
      config.mqttHost,
      config.mqttPort,
      config.mqttAlertTopic,
      config.mqttUsername,
      config.mqttPassword,
      { enabled: config.mqttTls, caFile: config.mqttCaFile },
    );
    alertEvents.start();
    publisher.subscribe(alertEvents);
  }
  const alerts = new AlertService(new AlertRuleChecker(), new AlertMessageWriter(), alertsRepo, publisher);
  alerts.reconcileLegacy((nodeId) => {
    const latest = monitoring.recent(1, nodeId)[0];
    if (!latest) return false;
    const limits = thresholds.get();
    return latest.temperatureC < limits.tempWarnC && latest.humidityPct < limits.humidityWarnPct;
  });
  const reporting = new ReportingService(
    monitoring,
    prediction,
    recommendation,
    alerts,
    new ForecastComparer(config.predictionUrl, config.serviceKey),
  );
  const ingest = new ReadingPipelineFacade(monitoring, prediction, anomaly, recommendation, alerts);
  const commands = new CommandInvoker(thresholds);

  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json());
  app.use(observeRequest("backend"));

  const container: Container = {
    config,
    app,
    users,
    thresholds,
    monitoring,
    prediction,
    recommendation,
    alerts,
    reporting,
    ingest,
    commands,
    dashboardFeed,
    auditLog,
    notifier,
    mqtt: null,
    alertEvents,
    mlWorker,
    breaker,
    thresholdCommand(next: Thresholds, username = "") {
      return new UpdateThresholdCommand(thresholds, next, username);
    },
    recommendationDecisionCommand(readingId, nodeId, decision, username) {
      return new RecordRecommendationDecisionCommand(recommendation, readingId, nodeId, decision, username);
    },
  };

  createApp(app, container);
  app.use((error: { status?: number; type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const invalidJson = error?.type === "entity.parse.failed" || error instanceof SyntaxError;
    res.status(invalidJson ? 400 : error.status || 500).json({ detail: invalidJson ? "invalid JSON" : "invalid request" });
  });

  if (config.mqttEnabled) {
    container.mqtt = new MqttSubscriber(
      ingest,
      config.mqttHost,
      config.mqttPort,
      config.mqttTopic,
      config.mqttUsername,
      config.mqttPassword,
      { enabled: config.mqttTls, caFile: config.mqttCaFile },
    );
    container.mqtt.start();
  }

  return container;
}

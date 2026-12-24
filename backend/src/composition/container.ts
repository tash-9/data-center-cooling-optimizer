import cors from "cors";
import express, { Express } from "express";
import { creatorFromConfig } from "../../../ml/factory/predictionCreator";
import { PythonMlWorker } from "../../../ml/runtime/pythonWorker";
import { AlertRuleChecker } from "../application/alert/checker";
import { AlertMessageWriter } from "../application/alert/formatter";
import { AlertService } from "../application/alert/service";
import { AnomalyDetectionService } from "../application/anomaly_detection/service";
import { ProcessReadingUseCase } from "../application/ingest";
import { MonitoringService } from "../application/monitoring/service";
import { PredictionModule } from "../application/prediction/service";
import { RecommendationService } from "../application/recommendation/service";
import { ReportingService } from "../application/reporting/service";
import { AppConfig, loadConfig } from "../core/config";
import { hashPassword } from "../core/security";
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
  InMemoryAlertNotifier,
  InMemoryAlertRepository,
  InMemoryAnomalyRepository,
  InMemoryPredictionRepository,
  InMemoryReadingRepository,
  InMemoryRecommendationRepository,
  InMemoryThresholdRepository,
  InMemoryUserRepository,
} from "../data_access/memory";
import { User } from "../domain/models";
import { createApp } from "../presentation/http";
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
  ingest: ProcessReadingUseCase;
  mqtt: MqttSubscriber | null;
  mlWorker: PythonMlWorker;
}

function seedUsers(users: UserRepository): void {
  if (!users.find("admin")) users.save({ username: "admin", passwordHash: hashPassword("admin123"), role: "admin" });
  if (!users.find("operator")) {
    users.save({ username: "operator", passwordHash: hashPassword("operator123"), role: "operator" });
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

  seedUsers(users);

  const monitoring = new MonitoringService(readings);
  const mlWorker = new PythonMlWorker();
  await mlWorker.start();
  const prediction = new PredictionModule(creatorFromConfig(config.predictionModel, mlWorker), predictions);
  const anomaly = new AnomalyDetectionService(anomalies, thresholds);
  const recommendation = new RecommendationService(recommendations, thresholds);
  const notifier = new InMemoryAlertNotifier();
  const alerts = new AlertService(new AlertRuleChecker(), new AlertMessageWriter(), alertsRepo, notifier);
  const reporting = new ReportingService(monitoring, prediction, recommendation, alerts);
  const ingest = new ProcessReadingUseCase(monitoring, prediction, anomaly, recommendation, alerts);

  const app = express();
  app.use(cors());
  app.use(express.json());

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
    mqtt: null,
    mlWorker,
  };

  createApp(app, container);

  if (config.mqttEnabled) {
    container.mqtt = new MqttSubscriber(ingest, config.mqttHost, config.mqttPort, config.mqttTopic);
    container.mqtt.start();
  }

  return container;
}

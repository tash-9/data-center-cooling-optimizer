import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { CommandInvoker, UpdateThresholdCommand } from "../src/application/alert/commands";
import { AlertRuleChecker } from "../src/application/alert/checker";
import { AlertMessageWriter } from "../src/application/alert/formatter";
import { AlertPublisher, AuditAlertObserver, DashboardFeedObserver, NotifyingObserver } from "../src/application/alert/observers";
import { AlertService } from "../src/application/alert/service";
import { stateFor } from "../src/application/alert/states";
import { detectorFromConfig, ModelAnomalyDetector, ThresholdAnomalyDetector } from "../src/application/anomaly_detection/detectors";
import { ReportBuilder } from "../src/application/reporting/builder";
import { ReportGroup, ReportLeaf, temperatureTree } from "../src/application/reporting/composite";
import { CachingReadingRepository } from "../src/data_access/cachingReadingRepository";
import { InMemoryAlertRepository, InMemoryReadingRepository, InMemoryThresholdRepository } from "../src/data_access/memory";
import {
  creatorFromConfig,
  LinearRegressionPredictionService,
  RandomForestPredictionService,
} from "../src/integration/ml/predictionCreator";
import { TimedPredictionModel } from "../src/integration/ml/timedPredictionModel";
import { PythonSklearnPredictor } from "../src/integration/ml/pythonSklearnPredictor";
import { PythonMlWorker } from "../src/integration/ml/pythonWorker";
import { CircuitBreaker } from "../src/resilience/circuitBreaker";
import { authHeaders, sampleReading, startTestServer } from "./helpers";

function testRuntime(worker: PythonMlWorker) {
  return {
    worker,
    breaker: new CircuitBreaker({ failureThreshold: 3, cooldownMs: 10_000 }),
    timeoutMs: 1000,
  };
}

test("factory method and timed model stay within the 1 second budget", async () => {
  const worker = new PythonMlWorker();
  await worker.start();
  try {
    const runtime = testRuntime(worker);
    assert.ok(creatorFromConfig("linear", runtime) instanceof LinearRegressionPredictionService);
    assert.ok(creatorFromConfig("forest", runtime) instanceof RandomForestPredictionService);
    const timed = new TimedPredictionModel(new PythonSklearnPredictor("linear", worker));
    const forecast = await timed.predictNext15Min([24.2, 33.4]);
    assert.ok(forecast >= 29.4 && forecast <= 37.4);
    assert.equal(timed.withinBudget, true);
  } finally {
    worker.stop();
  }
});

test("linear forecast stays near latest reading after a spike", async () => {
  const worker = new PythonMlWorker();
  await worker.start();
  try {
    const forecast = await creatorFromConfig("linear", testRuntime(worker)).forecast([24.2, 33.4]);
    assert.ok(forecast.value >= 29.4 && forecast.value <= 37.4);
    assert.equal(forecast.modelName, "linear");
  } finally {
    worker.stop();
  }
});

test("report builder requires period and summary", () => {
  const start = new Date();
  assert.throws(() => new ReportBuilder().addSummary("ok").build());
  const report = new ReportBuilder()
    .setPeriod(start, new Date(start.getTime() + 3600_000))
    .addChart("temperature")
    .addSummary("ok")
    .build();
  assert.deepEqual(report.charts, ["temperature"]);
});

test("alert service uses srp collaborators", () => {
  const repo = new InMemoryAlertRepository();
  const publisher = new AlertPublisher();
  const notifier = new NotifyingObserver();
  publisher.subscribe(notifier);
  const service = new AlertService(new AlertRuleChecker(), new AlertMessageWriter(), repo, publisher);
  const reading = {
    readingId: "r1",
    nodeId: "edge-1",
    temperatureC: 33,
    humidityPct: 40,
    workloadPct: 50,
    recordedAt: new Date(),
  };
  const anomaly = {
    readingId: "r1",
    kind: "temperature_spike",
    severity: "critical",
    message: "too hot",
    createdAt: new Date(),
  };
  const alert = service.handle(reading, anomaly);
  assert.ok(alert);
  assert.equal(repo.latest()[0].alertId, alert.alertId);
  assert.equal(notifier.sent[0].alertId, alert.alertId);
  assert.equal(service.handle(reading, null), null);
});

test("caching proxy uses ttl and avoids a second repository read", async () => {
  const inner = new InMemoryReadingRepository();
  inner.save({
    readingId: "r1",
    nodeId: "edge-1",
    temperatureC: 24,
    humidityPct: 45,
    workloadPct: 50,
    recordedAt: new Date(),
  });
  const proxy = new CachingReadingRepository(inner, 50);
  proxy.latest(10);
  proxy.latest(10);
  assert.equal(proxy.misses, 1);
  await new Promise((resolve) => setTimeout(resolve, 60));
  proxy.latest(10);
  assert.equal(proxy.misses, 2);
});

test("report composite computes nested temperature min max and average", () => {
  const tree = new ReportGroup("room")
    .add(temperatureTree([20, 24, 28]))
    .add(new ReportGroup("alerts").add(new ReportLeaf("count", "1")));
  assert.equal(tree.itemCount(), 4);
  assert.match(tree.summarize(), /min_c: 20.00/);
  assert.match(tree.summarize(), /max_c: 28.00/);
  assert.match(tree.summarize(), /avg_c: 24.00/);
});

test("threshold and model strategies are interchangeable", () => {
  const limits = { tempWarnC: 27, tempCritC: 32, humidityWarnPct: 70 };
  const reading = {
    readingId: "hot",
    nodeId: "edge-1",
    temperatureC: 33.4,
    humidityPct: 45,
    workloadPct: 50,
    recordedAt: new Date(),
  };
  const prediction = {
    readingId: "hot",
    predictedTempC: 37,
    horizonMinutes: 15,
    modelName: "linear",
    durationMs: 1,
    createdAt: new Date(),
  };
  assert.equal(new ThresholdAnomalyDetector().detect(reading, prediction, limits)[0]?.severity, "critical");
  assert.equal(new ModelAnomalyDetector().detect(reading, prediction, limits)[0]?.severity, "critical");
  assert.ok(detectorFromConfig("model") instanceof ModelAnomalyDetector);
});

test("alert observers receive saved alerts and state rejects illegal moves", async () => {
  const publisher = new AlertPublisher();
  const feed = new DashboardFeedObserver();
  const audit = new AuditAlertObserver();
  publisher.subscribe(feed);
  publisher.subscribe(audit);
  const { container, server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("obs-1", 33.5)),
    });
    assert.equal(container.dashboardFeed.events.length, 1);
    assert.equal(container.auditLog.entries.length, 1);
    const alertId = container.alerts.recent()[0].alertId;
    const acknowledged = await fetch(`${baseUrl}/alerts/${alertId}/acknowledge`, {
      method: "POST",
      headers: authHeaders(token),
    });
    assert.equal(((await acknowledged.json()) as { status: string }).status, "acknowledged");
    assert.throws(() => stateFor("raised").resolve());
    assert.throws(() => stateFor("resolved").acknowledge());
  } finally {
    server.close();
  }
});

test("threshold command can be undone", async () => {
  const repo = new InMemoryThresholdRepository({ tempWarnC: 27, tempCritC: 32, humidityWarnPct: 70 });
  const invoker = new CommandInvoker();
  invoker.run(new UpdateThresholdCommand(repo, { tempWarnC: 25, tempCritC: 30, humidityWarnPct: 60 }));
  assert.equal(repo.get().tempWarnC, 25);
  invoker.undoLast();
  assert.equal(repo.get().tempWarnC, 27);

  const { server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/thresholds`, {
      method: "PUT",
      headers: authHeaders(token),
      body: JSON.stringify({ temp_warn_c: 25, temp_crit_c: 30, humidity_warn_pct: 60 }),
    });
    const undone = await fetch(`${baseUrl}/thresholds/undo`, { method: "POST", headers: authHeaders(token) });
    assert.equal(undone.status, 200);
    assert.equal(((await undone.json()) as { temp_warn_c: number }).temp_warn_c, 27);
  } finally {
    server.close();
  }
});

test("json and text reports share generation order and include the tree", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("rep-1", 24.2)),
    });
    const jsonReport = (await (await fetch(`${baseUrl}/reports`, { headers: authHeaders(token) })).json()) as {
      format: string;
      body: { tree_items: number };
    };
    const textReport = (await (
      await fetch(`${baseUrl}/reports?fmt=text`, { headers: authHeaders(token) })
    ).json()) as { format: string; text: string };
    assert.equal(jsonReport.format, "json");
    assert.ok(jsonReport.body.tree_items >= 1);
    assert.equal(textReport.format, "text");
    assert.match(textReport.text, /temperature/i);
    assert.match(textReport.text, /Lowest:/);
    assert.match(textReport.text, /Forecast comparison/);
    assert.match(textReport.text, /Repeat last reading/);
    assert.match(textReport.text, /Random Forest/);
  } finally {
    server.close();
  }
});

test("routes and mqtt subscriber enter through the reading pipeline facade", () => {
  const http = fs.readFileSync(path.resolve(__dirname, "../../../src/presentation/http.ts"), "utf8");
  const mqtt = fs.readFileSync(path.resolve(__dirname, "../../../src/presentation/mqttSubscriber.ts"), "utf8");
  assert.match(http, /container\.ingest\.ingest/);
  assert.match(mqtt, /this\.ingest\.ingest/);
  assert.doesNotMatch(http, /prediction\.forecast/);
  assert.doesNotMatch(mqtt, /prediction\.forecast/);
});

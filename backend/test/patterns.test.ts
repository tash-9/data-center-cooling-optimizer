import assert from "node:assert/strict";
import test from "node:test";
import { AlertRuleChecker } from "../src/application/alert/checker";
import { AlertMessageWriter } from "../src/application/alert/formatter";
import { AlertService } from "../src/application/alert/service";
import { ReportBuilder } from "../src/application/reporting/builder";
import { InMemoryAlertNotifier, InMemoryAlertRepository } from "../src/data_access/memory";
import {
  creatorFromConfig,
  LinearRegressionPredictionService,
  RandomForestPredictionService,
} from "../../ml/factory/predictionCreator";
import { PythonMlWorker } from "../../ml/runtime/pythonWorker";

test("factory method picks model from config", async () => {
  const worker = new PythonMlWorker();
  await worker.start();
  try {
    const linear = creatorFromConfig("linear", worker);
    const forest = creatorFromConfig("forest", worker);
    assert.ok(linear instanceof LinearRegressionPredictionService);
    assert.ok(forest instanceof RandomForestPredictionService);
    const history = [24.0, 24.2, 24.4, 24.5];
    assert.equal(typeof (await linear.forecast(history)), "number");
    assert.equal(linear.modelName, "linear");
    assert.equal(forest.modelName, "forest");
  } finally {
    worker.stop();
  }
});

test("linear forecast stays near latest reading after a spike", async () => {
  const worker = new PythonMlWorker();
  await worker.start();
  try {
    const forecast = await creatorFromConfig("linear", worker).forecast([24.2, 33.4]);
    assert.ok(forecast >= 29.4 && forecast <= 37.4);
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
  const notifier = new InMemoryAlertNotifier();
  const service = new AlertService(new AlertRuleChecker(), new AlertMessageWriter(), repo, notifier);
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

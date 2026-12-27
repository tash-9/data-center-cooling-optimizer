import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { detectSuddenRise } from "../src/application/anomaly_detection/detectors";
import { RecommendationService } from "../src/application/recommendation/service";
import { loadConfig } from "../src/core/config";
import { mqttBrokerUrl, mqttConnectOptions } from "../src/presentation/mqttOptions";
import {
  InMemoryReadingRepository,
  InMemoryRecommendationRepository,
  InMemoryThresholdRepository,
} from "../src/data_access/memory";
import { Anomaly, Prediction, SensorReading } from "../src/domain/models";
import { buildContainer } from "../src/composition/container";
import { authHeaders, readingAt, startTestServer } from "./helpers";

const secrets = {
  TOKEN_SECRET: "test-secret-key-1",
  ADMIN_PASSWORD: "admin123",
  OPERATOR_PASSWORD: "operator123",
};

function reading(
  readingId: string,
  temperatureC: number,
  recordedAt: Date,
  nodeId = "edge-1",
): SensorReading {
  return {
    readingId,
    nodeId,
    temperatureC,
    humidityPct: 45,
    workloadPct: 50,
    recordedAt,
  };
}

function prediction(predictedTempC: number): Prediction {
  return {
    readingId: "pred-1",
    predictedTempC,
    horizonMinutes: 15,
    modelName: "test",
    durationMs: 1,
    createdAt: new Date(),
  };
}

function riseAnomaly(): Anomaly {
  return {
    readingId: "rise-1",
    kind: "temperature_rise",
    severity: "warning",
    message: "sudden rise",
    createdAt: new Date(),
  };
}

function recommender(): RecommendationService {
  return new RecommendationService(
    new InMemoryRecommendationRepository(),
    new InMemoryThresholdRepository({ tempWarnC: 27, tempCritC: 32, humidityWarnPct: 70 }),
    new InMemoryReadingRepository(),
  );
}

test("FR-05 defaults are 3C in 60 seconds and both values are configurable", () => {
  const defaults = loadConfig(secrets);
  assert.equal(defaults.tempRiseC, 3);
  assert.equal(defaults.tempRiseWindowS, 60);
  const custom = loadConfig({ ...secrets, TEMP_RISE_C: "5", TEMP_RISE_WINDOW_S: "30" });
  assert.equal(custom.tempRiseC, 5);
  assert.equal(custom.tempRiseWindowS, 30);
});

test("FR-05 detects a sudden rise on the same node", () => {
  const start = new Date("2026-12-27T00:00:00.000Z");
  const history = [reading("a", 24, start), reading("b", 27.2, new Date(start.getTime() + 20_000))];
  const found = detectSuddenRise(history[1], history, 3, 60_000);
  assert.ok(found);
  assert.equal(found?.kind, "temperature_rise");
});

test("FR-05 ignores a normal change and sensor noise", () => {
  const start = new Date("2026-12-27T00:00:00.000Z");
  const normal = [reading("a", 24, start), reading("b", 25.4, new Date(start.getTime() + 20_000))];
  assert.equal(detectSuddenRise(normal[1], normal, 3, 60_000), null);

  const noisy = [
    reading("n1", 24.0, start),
    reading("n2", 24.3, new Date(start.getTime() + 10_000)),
    reading("n3", 23.8, new Date(start.getTime() + 20_000)),
    reading("n4", 24.2, new Date(start.getTime() + 30_000)),
  ];
  assert.equal(detectSuddenRise(noisy[3], noisy, 3, 60_000), null);
});

test("FR-05 a shorter time window ignores a slower rise", () => {
  const start = new Date("2026-12-27T00:00:00.000Z");
  const history = [reading("slow-a", 24, start), reading("slow-b", 27.2, new Date(start.getTime() + 45_000))];
  assert.ok(detectSuddenRise(history[1], history, 3, 60_000));
  assert.equal(detectSuddenRise(history[1], history, 3, 30_000), null);
});

test("FR-05 does not invent a rise when earlier readings are missing", () => {
  const now = new Date("2026-12-27T00:01:00.000Z");
  const first = reading("only", 28, now);
  assert.equal(detectSuddenRise(first, [first], 3, 60_000), null);

  const stale = reading("old", 22, new Date(now.getTime() - 120_000));
  const later = reading("new", 30, now);
  assert.equal(detectSuddenRise(later, [stale, later], 3, 60_000), null);
});

test("FR-05 rise detection stays on one node", () => {
  const start = new Date("2026-12-27T00:00:00.000Z");
  const history = [
    reading("a", 22, start, "edge-1"),
    reading("b", 28, new Date(start.getTime() + 10_000), "edge-2"),
  ];
  assert.equal(detectSuddenRise(history[1], history, 3, 60_000), null);
});

test("FR-05 ingest raises a sudden-rise alert and honours a custom limit", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const now = Date.now();
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("rise-a", 23.5, 45, new Date(now - 20_000))),
    });
    const jumped = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("rise-b", 26.8, 45, new Date(now))),
    });
    const body = (await jumped.json()) as {
      anomalies: Array<{ kind: string }>;
      alert: { kind: string; severity: string } | null;
      recommendation: { action: string };
    };
    assert.ok(body.anomalies.some((item) => item.kind === "temperature_rise"));
    assert.equal(body.alert?.kind, "temperature");
    assert.equal(body.alert?.severity, "warning");
    assert.equal(body.recommendation.action, "act_early");
  } finally {
    server.close();
  }

  const custom = await startTestServer({ TEMP_RISE_C: "5" });
  try {
    const now = Date.now();
    await fetch(`${custom.baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(custom.token),
      body: JSON.stringify(readingAt("lim-a", 23.5, 45, new Date(now - 20_000))),
    });
    const jumped = await fetch(`${custom.baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(custom.token),
      body: JSON.stringify(readingAt("lim-b", 26.8, 45, new Date(now))),
    });
    const body = (await jumped.json()) as { anomalies: Array<{ kind: string }> };
    assert.equal(
      body.anomalies.some((item) => item.kind === "temperature_rise"),
      false,
    );
  } finally {
    custom.server.close();
  }
});

test("FR-06 advice follows the first matching forecast row", () => {
  const service = recommender();
  const at = new Date();

  assert.equal(service.suggest(reading("c1", 33, at), prediction(24), []).action, "urgent");
  assert.equal(service.suggest(reading("c2", 33, at), prediction(40), []).action, "urgent");
  assert.equal(service.suggest(reading("w1", 28, at), prediction(33), []).action, "urgent");
  assert.equal(service.suggest(reading("w2", 28, at), prediction(28), []).action, "increase_cooling");
  assert.equal(service.suggest(reading("w3", 28, at), prediction(24), []).action, "increase_cooling");
  assert.equal(service.suggest(reading("n1", 24, at), prediction(28), []).action, "act_early");
  assert.equal(service.suggest(reading("n2", 24, at), prediction(33), []).action, "act_early");
  assert.equal(service.suggest(reading("n3", 24, at), prediction(24), []).action, "maintain");
});

test("FR-06 a sudden-rise alert changes Maintain to Act early", () => {
  const service = recommender();
  const current = reading("rise", 24, new Date());
  assert.equal(service.suggest(current, prediction(24), []).action, "maintain");
  assert.equal(service.suggest(current, prediction(24), [riseAnomaly()]).action, "act_early");
  assert.equal(service.suggest(reading("hot", 33, new Date()), prediction(24), [riseAnomaly()]).action, "urgent");
});

test("MQTT TLS options reject unauthorized certificates", () => {
  assert.equal(mqttBrokerUrl("mosquitto", 8883, true), "mqtts://mosquitto:8883");
  assert.throws(() => mqttConnectOptions("cloud-backend", "backend", "secret", false, { enabled: true, caFile: "" }));
});

test("FR-08 saved predictions survive a restart", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pred-")), "cooling.db");
  const env = {
    STORAGE: "sqlite",
    SQLITE_PATH: file,
    ...secrets,
  };
  const first = await buildContainer(env);
  const server = first.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = (server.address() as { port: number }).port;
  const login = await fetch(`http://127.0.0.1:${port}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "admin123" }),
  });
  const token = ((await login.json()) as { token: string }).token;
  const posted = await fetch(`http://127.0.0.1:${port}/readings`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(readingAt("persist-1", 24.2, 45, new Date())),
  });
  const postedBody = (await posted.json()) as {
    prediction: { predicted_temp_c: number; model_name: string; horizon_minutes: number };
  };
  assert.ok(postedBody.prediction);
  const saved = first.prediction.forReading("persist-1");
  assert.ok(saved);
  first.mlWorker?.stop();
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));

  const second = await buildContainer(env);
  const restarted = second.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => restarted.once("listening", resolve));
  const nextPort = (restarted.address() as { port: number }).port;
  try {
    const restored = second.prediction.forReading("persist-1");
    assert.ok(restored);
    assert.equal(restored?.predictedTempC, saved?.predictedTempC);
    assert.equal(restored?.modelName, saved?.modelName);
    assert.equal(restored?.horizonMinutes, 15);
    const loginAgain = await fetch(`http://127.0.0.1:${nextPort}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    const nextToken = ((await loginAgain.json()) as { token: string }).token;
    const page = (await (
      await fetch(`http://127.0.0.1:${nextPort}/readings?node_id=edge-1`, { headers: authHeaders(nextToken) })
    ).json()) as { latest_prediction: { predicted_temp_c: number; horizon_minutes: number } | null };
    assert.equal(page.latest_prediction?.horizon_minutes, 15);
    assert.equal(page.latest_prediction?.predicted_temp_c, postedBody.prediction.predicted_temp_c);
  } finally {
    second.mlWorker?.stop();
    restarted.close();
  }
});

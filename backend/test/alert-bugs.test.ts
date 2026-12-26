import assert from "node:assert/strict";
import test from "node:test";
import { ModelAnomalyDetector, ThresholdAnomalyDetector } from "../src/application/anomaly_detection/detectors";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildContainer } from "../src/composition/container";
import { authHeaders, readingAt, startTestServer } from "./helpers";

test("BUG-01 old buffered readings do not close a live humidity alert", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const now = Date.now();
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("live-humid", 24, 88, new Date(now))),
    });
    for (const [index, minutesAgo] of [10, 9, 8].entries()) {
      await fetch(`${baseUrl}/readings`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify(readingAt(`old-${index}`, 24, 45, new Date(now - minutesAgo * 60_000))),
      });
    }
    const alerts = (await (await fetch(`${baseUrl}/alerts?node_id=edge-1`, { headers: authHeaders(token) })).json()) as {
      alerts: Array<{ status: string; kind: string }>;
    };
    const open = alerts.alerts.filter((item) => item.status !== "resolved");
    assert.equal(open.length, 1);
    assert.equal(open[0].kind, "humidity");
    const live = (await (await fetch(`${baseUrl}/readings?node_id=edge-1`, { headers: authHeaders(token) })).json()) as {
      latest_reading: { humidity_pct: number };
    };
    assert.equal(live.latest_reading.humidity_pct, 88);
  } finally {
    server.close();
  }
});

test("BUG-03 high humidity is reported together with high temperature", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    for (let index = 0; index < 8; index += 1) {
      await fetch(`${baseUrl}/readings`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify(readingAt(`steady-${index}`, 24, 45, new Date(Date.now() - (8 - index) * 1000))),
      });
    }
    const both = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("hot-humid", 28, 95, new Date())),
    });
    const bothBody = (await both.json()) as {
      anomalies: Array<{ kind: string }>;
    };
    const kinds = bothBody.anomalies.map((item) => item.kind);
    assert.ok(kinds.some((kind) => kind.startsWith("temperature")));
    assert.ok(kinds.includes("humidity_high"));

    const listed = (await (await fetch(`${baseUrl}/alerts?node_id=edge-1`, { headers: authHeaders(token) })).json()) as {
      alerts: Array<{ kind: string; status: string }>;
    };
    const openKinds = listed.alerts.filter((item) => item.status !== "resolved").map((item) => item.kind);
    assert.ok(openKinds.includes("temperature"));
    assert.ok(openKinds.includes("humidity"));

    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("cool-humid", 24, 80, new Date())),
    });
    const after = (await (await fetch(`${baseUrl}/alerts?node_id=edge-1`, { headers: authHeaders(token) })).json()) as {
      alerts: Array<{ kind: string; status: string }>;
    };
    const stillOpen = after.alerts.filter((item) => item.status !== "resolved").map((item) => item.kind);
    assert.ok(stillOpen.includes("temperature"));
    assert.ok(stillOpen.includes("humidity"));
  } finally {
    server.close();
  }
});

test("BUG-20 and BUG-21 node filter and open count use the selected node", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("early-hot", 36, 45, new Date(), "early")),
    });
    for (let index = 0; index < 55; index += 1) {
      await fetch(`${baseUrl}/readings`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify(readingAt(`other-${index}`, 36, 45, new Date(), `node-${index}`)),
      });
    }
    const filtered = (await (
      await fetch(`${baseUrl}/alerts?node_id=early`, { headers: authHeaders(token) })
    ).json()) as { open_count: number; alerts: Array<{ node_id: string; status: string }> };
    assert.equal(filtered.alerts.length, 1);
    assert.equal(filtered.alerts[0].node_id, "early");
    assert.equal(filtered.open_count, 1);

    const quiet = (await (
      await fetch(`${baseUrl}/alerts?node_id=quiet`, { headers: authHeaders(token) })
    ).json()) as { open_count: number; alerts: unknown[] };
    assert.equal(quiet.open_count, 0);
    assert.equal(quiet.alerts.length, 0);
  } finally {
    server.close();
  }
});

test("BUG-38 the model strategy still warns before 32 C and for humidity", () => {
  const detector = new ModelAnomalyDetector();
  const limits = { tempWarnC: 27, tempCritC: 32, humidityWarnPct: 70 };
  const prediction = {
    readingId: "m1",
    predictedTempC: 28,
    horizonMinutes: 15,
    modelName: "linear",
    durationMs: 1,
    createdAt: new Date(),
  };
  const warm = detector.detect(
    {
      readingId: "m1",
      nodeId: "edge-1",
      temperatureC: 28,
      humidityPct: 50,
      workloadPct: 50,
      recordedAt: new Date(),
    },
    prediction,
    limits,
  );
  const humid = detector.detect(
    {
      readingId: "m2",
      nodeId: "edge-1",
      temperatureC: 24,
      humidityPct: 95,
      workloadPct: 50,
      recordedAt: new Date(),
    },
    { ...prediction, readingId: "m2", predictedTempC: 24 },
    limits,
  );
  assert.ok(warm.some((item) => item.kind === "temperature_high"));
  assert.ok(humid.some((item) => item.kind === "humidity_high"));
  assert.equal(new ThresholdAnomalyDetector().name, "threshold");
});

test("BUG-56 a restart keeps a temperature alert on a node named humidity-lab", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alert-")), "cooling.db");
  const env = {
    STORAGE: "sqlite",
    SQLITE_PATH: file,
    TOKEN_SECRET: "test-secret-key-1",
    ADMIN_PASSWORD: "admin123",
    OPERATOR_PASSWORD: "operator123",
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
  await fetch(`http://127.0.0.1:${port}/readings`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(readingAt("hot-h", 35, 45, new Date(), "humidity-lab")),
  });
  first.mlWorker?.stop();
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));

  const second = await buildContainer(env);
  const restarted = second.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => restarted.once("listening", resolve));
  const nextPort = (restarted.address() as { port: number }).port;
  try {
    const loginAgain = await fetch(`http://127.0.0.1:${nextPort}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    const nextToken = ((await loginAgain.json()) as { token: string }).token;
    const alerts = (await (
      await fetch(`http://127.0.0.1:${nextPort}/alerts?node_id=humidity-lab`, { headers: authHeaders(nextToken) })
    ).json()) as { alerts: Array<{ kind: string; status: string }> };
    const open = alerts.alerts.find((item) => item.status !== "resolved");
    assert.equal(open?.kind, "temperature");
  } finally {
    second.mlWorker?.stop();
    restarted.close();
  }
});

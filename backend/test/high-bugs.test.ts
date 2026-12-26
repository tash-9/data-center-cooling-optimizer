import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/core/config";
import { authHeaders, sampleReading, startTestServer } from "./helpers";

function readingAt(
  readingId: string,
  temperature: number,
  humidity: number,
  recordedAt: Date,
  nodeId = "edge-1",
) {
  return {
    reading_id: readingId,
    node_id: nodeId,
    temperature_c: temperature,
    humidity_pct: humidity,
    workload_pct: 50,
    recorded_at: recordedAt.toISOString(),
  };
}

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

test("BUG-05 a future recorded_at is refused and does not hide a later hot reading", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const future = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("future-1", 24.4, 45, new Date("2099-01-01T00:00:00.000Z"))),
    });
    assert.equal(future.status, 400);
    assert.match(((await future.json()) as { detail: string }).detail, /future/);

    const hot = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("real-hot", 38)),
    });
    assert.equal(hot.status, 200);
    const page = (await (await fetch(`${baseUrl}/readings?node_id=edge-1`, { headers: authHeaders(token) })).json()) as {
      latest_reading: { temperature_c: number };
    };
    assert.equal(page.latest_reading.temperature_c, 38);
  } finally {
    server.close();
  }
});

test("BUG-06 and BUG-07 missing or empty secrets stop start-up", () => {
  assert.throws(() => loadConfig({}), /TOKEN_SECRET is required/);
  assert.throws(
    () =>
      loadConfig({
        TOKEN_SECRET: "short",
        ADMIN_PASSWORD: "admin123",
        OPERATOR_PASSWORD: "operator123",
      }),
    /TOKEN_SECRET must be at least 16 characters/,
  );
  assert.throws(
    () =>
      loadConfig({
        TOKEN_SECRET: "test-secret-key-1",
        ADMIN_PASSWORD: "",
        OPERATOR_PASSWORD: "operator123",
      }),
    /ADMIN_PASSWORD is required/,
  );
  assert.throws(
    () =>
      loadConfig({
        TOKEN_SECRET: "test-secret-key-1",
        ADMIN_PASSWORD: "admin123",
        OPERATOR_PASSWORD: "",
      }),
    /OPERATOR_PASSWORD is required/,
  );
  assert.throws(
    () =>
      loadConfig({
        TOKEN_SECRET: "test-secret-key-1",
        ADMIN_PASSWORD: "admin123",
        OPERATOR_PASSWORD: "operator123",
        PREDICTION_URL: "http://127.0.0.1:8001",
        SERVICE_KEY: "",
      }),
    /SERVICE_KEY is required/,
  );
});

test("BUG-06 default secret is not accepted when TOKEN_SECRET is set", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const forged = Buffer.from(JSON.stringify({ sub: "admin", role: "admin", exp: Math.floor(Date.now() / 1000) + 3600 })).toString(
      "base64url",
    );
    const denied = await fetch(`${baseUrl}/thresholds`, {
      method: "PUT",
      headers: { authorization: `Bearer ${forged}.deadbeef`, "content-type": "application/json" },
      body: JSON.stringify({ temp_warn_c: 26, temp_crit_c: 31, humidity_warn_pct: 65 }),
    });
    assert.equal(denied.status, 401);
  } finally {
    server.close();
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { authHeaders, sampleReading, startTestServer } from "./helpers";

test("health is public and protected routes need a token", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.equal(((await health.json()) as { version: string }).version, "0.8.0");
    for (const path of ["/readings", "/alerts", "/reports", "/thresholds"]) {
      assert.equal((await fetch(`${baseUrl}${path}`)).status, 401);
    }
  } finally {
    server.close();
  }
});

test("login rejects a bad password and stores a hash", async () => {
  const { container, server, baseUrl } = await startTestServer();
  try {
    const bad = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "wrong" }),
    });
    assert.equal(bad.status, 401);
    const admin = container.users.find("admin");
    assert.ok(admin);
    assert.notEqual(admin.passwordHash, "admin123");
    assert.match(admin.passwordHash, /\$/);
  } finally {
    server.close();
  }
});

test("operator cannot change thresholds and admin can", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const operatorLogin = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "operator", password: "operator123" }),
    });
    const operator = (await operatorLogin.json()) as { token: string };
    const denied = await fetch(`${baseUrl}/thresholds`, {
      method: "PUT",
      headers: authHeaders(operator.token),
      body: JSON.stringify({ temp_warn_c: 26, temp_crit_c: 31, humidity_warn_pct: 65 }),
    });
    assert.equal(denied.status, 403);

    const adminLogin = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    const admin = (await adminLogin.json()) as { token: string };
    const allowed = await fetch(`${baseUrl}/thresholds`, {
      method: "PUT",
      headers: authHeaders(admin.token),
      body: JSON.stringify({ temp_warn_c: 26, temp_crit_c: 31, humidity_warn_pct: 65 }),
    });
    assert.equal(allowed.status, 200);
    assert.equal(((await allowed.json()) as { temp_warn_c: number }).temp_warn_c, 26);
  } finally {
    server.close();
  }
});

test("normal reading, duplicate, spike, and report pipeline", async () => {
  const { container, server, baseUrl, token } = await startTestServer();
  try {
    const first = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("r1", 24)),
    });
    const firstBody = (await first.json()) as { stored: boolean; prediction: { horizon_minutes: number } };
    assert.equal(firstBody.stored, true);
    assert.equal(firstBody.prediction.horizon_minutes, 15);

    const duplicate = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("r1", 24.5)),
    });
    assert.equal(((await duplicate.json()) as { duplicate: boolean }).duplicate, true);
    assert.equal(container.monitoring.count(), 1);

    const spike = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("hot-1", 33.5)),
    });
    const spikeBody = (await spike.json()) as {
      anomaly: { severity: string };
      alert: { severity: string };
      recommendation: { action: string };
    };
    assert.equal(spikeBody.anomaly.severity, "critical");
    assert.equal(spikeBody.alert.severity, "critical");
    assert.equal(spikeBody.recommendation.action, "urgent");

    const report = await fetch(`${baseUrl}/reports`, { headers: authHeaders(token) });
    const reportBody = (await report.json()) as {
      summary: string;
      charts: string[];
      body: {
        reading_count: number;
        forecast_comparison: { same_test_data: boolean; methods: Record<string, { mae: number }> };
        energy: { estimated: boolean; estimated_kwh: number };
      };
    };
    assert.ok(reportBody.summary);
    assert.ok(reportBody.charts.includes("temperature"));
    assert.equal(reportBody.body.reading_count, 2);
    assert.equal(reportBody.body.forecast_comparison.same_test_data, true);
    assert.ok(reportBody.body.forecast_comparison.methods.repeat_last_reading);
    assert.ok(reportBody.body.forecast_comparison.methods.linear);
    assert.ok(reportBody.body.forecast_comparison.methods.forest);
    assert.equal(reportBody.body.energy.estimated, true);
    assert.ok(reportBody.body.energy.estimated_kwh > 0);
  } finally {
    server.close();
  }
});

test("readings can be filtered by node and grouped alerts auto-resolve", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("mix-a", 24), node_id: "edge-1" }),
    });
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("mix-b", 24.4), node_id: "dashboard-sim" }),
    });
    const filtered = await fetch(`${baseUrl}/readings?node_id=edge-1`, { headers: authHeaders(token) });
    const filteredBody = (await filtered.json()) as {
      selected_node_id: string;
      readings: Array<{ node_id: string }>;
      nodes: Array<{ node_id: string }>;
    };
    assert.equal(filteredBody.selected_node_id, "edge-1");
    assert.ok(filteredBody.readings.every((item) => item.node_id === "edge-1"));
    assert.equal(filteredBody.nodes.length, 2);

    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("hot-a", 33.5)),
    });
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("hot-b", 33.6)),
    });
    const alerts = await fetch(`${baseUrl}/alerts?node_id=edge-1`, { headers: authHeaders(token) });
    const alertBody = (await alerts.json()) as { alerts: Array<{ count: number; status: string }> };
    const open = alertBody.alerts.filter((item) => item.status !== "resolved");
    assert.equal(open.length, 1);
    assert.equal(open[0].count, 2);

    for (let index = 0; index < 20; index += 1) {
      await fetch(`${baseUrl}/readings`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify(sampleReading(`cool-${index}`, 24.1)),
      });
    }
    const after = await fetch(`${baseUrl}/alerts?node_id=edge-1`, { headers: authHeaders(token) });
    const afterBody = (await after.json()) as { alerts: Array<{ status: string; node_id: string }> };
    assert.equal(afterBody.alerts.filter((item) => item.node_id === "edge-1" && item.status !== "resolved").length, 0);
  } finally {
    server.close();
  }
});

test("admin can accept a cooling recommendation", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("rec-1", 33.5)),
    });
    const decided = await fetch(`${baseUrl}/recommendations/decision`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ reading_id: "rec-1", node_id: "edge-1", decision: "accepted" }),
    });
    assert.equal(decided.status, 200);
    const readings = await fetch(`${baseUrl}/readings?node_id=edge-1`, { headers: authHeaders(token) });
    const body = (await readings.json()) as { latest_recommendation: { decision: string } };
    assert.equal(body.latest_recommendation.decision, "accepted");
  } finally {
    server.close();
  }
});

test("forecast history is filtered by node", async () => {
  const { container, server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("n1-a", 24), node_id: "edge-1" }),
    });
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("n2-a", 40), node_id: "edge-2" }),
    });
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("n1-b", 24.2), node_id: "edge-1" }),
    });
    assert.deepEqual(container.monitoring.temperatures("edge-1"), [24, 24.2]);
    assert.deepEqual(container.monitoring.temperatures("edge-2"), [40]);
  } finally {
    server.close();
  }
});

test("bad readings, hours, and thresholds are rejected", async () => {
  const { container, server, baseUrl, token } = await startTestServer();
  try {
    const missingId = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("r-missing", 24), reading_id: undefined }),
    });
    assert.equal(missingId.status, 400);

    const nanTemp = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("r-nan", 24), temperature_c: "hot" }),
    });
    assert.equal(nanTemp.status, 400);

    const badDate = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("r-date", 24), recorded_at: "not-a-date" }),
    });
    assert.equal(badDate.status, 400);
    assert.equal(container.monitoring.count(), 0);

    const badHours = await fetch(`${baseUrl}/reports?hours=nope`, { headers: authHeaders(token) });
    assert.equal(badHours.status, 400);

    const longHours = await fetch(`${baseUrl}/reports?hours=200`, { headers: authHeaders(token) });
    assert.equal(longHours.status, 422);

    const longLimit = await fetch(`${baseUrl}/readings?limit=501`, { headers: authHeaders(token) });
    assert.equal(longLimit.status, 422);

    assert.equal((await fetch(`${baseUrl}/metrics`)).status, 401);
    const metrics = await fetch(`${baseUrl}/metrics`, { headers: authHeaders(token) });
    assert.equal(metrics.status, 200);
    assert.equal(typeof ((await metrics.json()) as { requests_total: number }).requests_total, "number");

    const inverted = await fetch(`${baseUrl}/thresholds`, {
      method: "PUT",
      headers: authHeaders(token),
      body: JSON.stringify({ temp_warn_c: 33, temp_crit_c: 30, humidity_warn_pct: 65 }),
    });
    assert.equal(inverted.status, 400);

    const negative = await fetch(`${baseUrl}/thresholds`, {
      method: "PUT",
      headers: authHeaders(token),
      body: JSON.stringify({ temp_warn_c: -1, temp_crit_c: 32, humidity_warn_pct: 65 }),
    });
    assert.equal(negative.status, 400);
  } finally {
    server.close();
  }
});

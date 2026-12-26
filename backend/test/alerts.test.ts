import assert from "node:assert/strict";
import test from "node:test";
import { SerialQueue } from "../src/presentation/serialQueue";
import { authHeaders, sampleReading, startTestServer } from "./helpers";

test("warning to critical re-raises an acknowledged alert and publishes again", async () => {
  const { container, server, baseUrl, token } = await startTestServer({
    TEMP_WARN_C: "30",
    TEMP_CRIT_C: "38",
  });
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("warn-1", 31)),
    });
    const raised = container.alerts.recent()[0];
    assert.equal(raised.severity, "warning");
    await fetch(`${baseUrl}/alerts/${raised.alertId}/acknowledge`, {
      method: "POST",
      headers: authHeaders(token),
    });
    assert.equal(container.dashboardFeed.events.length, 1);

    const spike = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("crit-1", 40)),
    });
    const body = (await spike.json()) as { alert: { status: string; severity: string; alert_id: string } };
    assert.equal(body.alert.alert_id, raised.alertId);
    assert.equal(body.alert.severity, "critical");
    assert.equal(body.alert.status, "raised");
    assert.equal(container.dashboardFeed.events.length, 2);
    assert.equal(container.dashboardFeed.events[1].severity, "critical");
  } finally {
    server.close();
  }
});

test("alerts resolve only after three normal readings in a row", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("hot-open", 33.5)),
    });
    let normal = 0;
    for (let index = 0; index < 20 && normal < 3; index += 1) {
      const cool = await fetch(`${baseUrl}/readings`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify(sampleReading(`cool-${index}`, 24.1)),
      });
      const body = (await cool.json()) as { anomaly: unknown; alert: unknown };
      if (body.anomaly || body.alert) continue;
      normal += 1;
      const alerts = (await (await fetch(`${baseUrl}/alerts`, { headers: authHeaders(token) })).json()) as {
        alerts: Array<{ status: string }>;
      };
      const open = alerts.alerts.filter((item) => item.status !== "resolved").length;
      if (normal < 3) assert.equal(open, 1);
      else assert.equal(open, 0);
    }
    assert.equal(normal, 3);
  } finally {
    server.close();
  }
});

test("reports use the selected hours instead of the last 200 readings", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const old = {
      ...sampleReading("old-1", 22),
      recorded_at: new Date(Date.now() - 5 * 3600_000).toISOString(),
    };
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(old),
    });
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("new-1", 24)),
    });
    const hour = (await (await fetch(`${baseUrl}/reports?hours=1`, { headers: authHeaders(token) })).json()) as {
      body: { reading_count: number };
    };
    const day = (await (await fetch(`${baseUrl}/reports?hours=24`, { headers: authHeaders(token) })).json()) as {
      body: { reading_count: number };
    };
    assert.equal(hour.body.reading_count, 1);
    assert.equal(day.body.reading_count, 2);
  } finally {
    server.close();
  }
});

test("mqtt readings are processed one at a time", async () => {
  const queue = new SerialQueue();
  const order: number[] = [];
  const first = queue.enqueue(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
    order.push(1);
  });
  const second = queue.enqueue(async () => {
    order.push(2);
  });
  await Promise.all([first, second]);
  assert.deepEqual(order, [1, 2]);
});

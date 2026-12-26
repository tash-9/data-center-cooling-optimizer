import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { AddressInfo } from "node:net";
import { createNotificationApp } from "../src/app";
import { handleAlertEvent } from "../src/handler";
import { NotificationStore } from "../src/store";

test("notification store keeps one row per alert id and severity", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "notify-")), "notifications.db");
  const store = new NotificationStore(file);
  const warning = JSON.stringify({
    event_id: "e-warn",
    alert_id: "a1",
    reading_id: "r1",
    severity: "warning",
    message: "warm",
    status: "raised",
    created_at: "2026-12-26T00:00:00.000Z",
  });
  const critical = JSON.stringify({
    event_id: "e-crit-1",
    alert_id: "a1",
    reading_id: "r2",
    severity: "critical",
    message: "hot",
    status: "raised",
    created_at: "2026-12-26T00:01:00.000Z",
  });
  assert.equal(handleAlertEvent(store, warning), true);
  assert.equal(handleAlertEvent(store, warning), false);
  assert.equal(handleAlertEvent(store, critical), true);
  assert.equal(store.latest().length, 2);
  assert.equal(store.latest()[0].severity, "critical");
});

test("a second critical event for the same alert is stored", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "notify-")), "notifications.db");
  const store = new NotificationStore(file);
  const first = JSON.stringify({
    event_id: "e-crit-1",
    alert_id: "a1",
    reading_id: "r1",
    severity: "critical",
    message: "hot",
    status: "raised",
    count: 1,
    created_at: "2026-12-26T00:00:00.000Z",
    updated_at: "2026-12-26T00:00:00.000Z",
  });
  const second = JSON.stringify({
    event_id: "e-crit-2",
    alert_id: "a1",
    reading_id: "r3",
    severity: "critical",
    message: "hot again",
    status: "raised",
    count: 3,
    created_at: "2026-12-26T00:00:00.000Z",
    updated_at: "2026-12-26T00:02:00.000Z",
  });
  assert.equal(handleAlertEvent(store, first), true);
  assert.equal(handleAlertEvent(store, first), false);
  assert.equal(handleAlertEvent(store, second), true);
  assert.equal(store.latest().length, 2);
  assert.deepEqual(
    store.latest().map((row) => row.eventId),
    ["e-crit-2", "e-crit-1"],
  );
});

test("notifications reject a missing or invalid service key and cap limit", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "notify-")), "notifications.db");
  const store = new NotificationStore(file);
  const app = createNotificationApp(store, () => "test-service-key");
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.equal((await fetch(`${baseUrl}/notifications`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/notifications`, { headers: { "x-service-key": "wrong" } })).status, 401);
    const ok = await fetch(`${baseUrl}/notifications`, { headers: { "x-service-key": "test-service-key" } });
    assert.equal(ok.status, 200);
    const over = await fetch(`${baseUrl}/notifications?limit=201`, { headers: { "x-service-key": "test-service-key" } });
    assert.equal(over.status, 422);
    const metrics = await fetch(`${baseUrl}/metrics`);
    assert.equal(metrics.status, 200);
    assert.equal(typeof ((await metrics.json()) as { requests_total: number }).requests_total, "number");
  } finally {
    server.close();
  }
});

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { handleAlertEvent } from "../src/handler";
import { NotificationStore } from "../src/store";

test("notification store keeps one row per alert id and severity", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "notify-")), "notifications.db");
  const store = new NotificationStore(file);
  const warning = JSON.stringify({
    alert_id: "a1",
    reading_id: "r1",
    severity: "warning",
    message: "warm",
    status: "raised",
    created_at: "2026-12-26T00:00:00.000Z",
  });
  const critical = JSON.stringify({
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

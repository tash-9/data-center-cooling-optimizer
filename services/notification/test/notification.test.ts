import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { handleAlertEvent } from "../src/handler";
import { NotificationStore } from "../src/store";

test("notification store keeps one row per alert id", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "notify-")), "notifications.db");
  const store = new NotificationStore(file);
  const payload = JSON.stringify({
    alert_id: "a1",
    reading_id: "r1",
    severity: "critical",
    message: "hot",
    status: "raised",
    created_at: "2026-12-26T00:00:00.000Z",
  });
  assert.equal(handleAlertEvent(store, payload), true);
  assert.equal(handleAlertEvent(store, payload), false);
  assert.equal(store.latest().length, 1);
  assert.equal(store.latest()[0].alertId, "a1");
});

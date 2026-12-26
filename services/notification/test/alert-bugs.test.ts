import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { handleAlertEvent } from "../src/handler";
import { NotificationStore } from "../src/store";

test("BUG-02 a second critical event for the same alert is stored", () => {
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

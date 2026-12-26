import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { AddressInfo } from "node:net";
import { createNotificationApp } from "../src/app";
import { NotificationStore } from "../src/store";

test("BUG-31 a fractional notification limit is refused", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "notify-")), "notifications.db");
  const store = new NotificationStore(file);
  const app = createNotificationApp(store, () => "test-service-key");
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const fraction = await fetch(`${baseUrl}/notifications?limit=1.5`, {
      headers: { "x-service-key": "test-service-key" },
    });
    assert.equal(fraction.status, 400);
    assert.match(((await fraction.json()) as { detail: string }).detail, /whole number/);
  } finally {
    server.close();
  }
});

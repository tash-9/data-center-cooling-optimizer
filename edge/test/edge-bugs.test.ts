import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { InMemoryBuffer } from "../src/buffer/inMemoryBuffer";
import { SqliteBuffer } from "../src/buffer/sqliteBuffer";
import { EdgeService } from "../src/edgeService";
import { FakePublisher } from "../src/mqttClient";
import { SensorPayload } from "../src/buffer/readingBuffer";
import { LocalAlarm } from "../src/localAlarm";
import { parseIntervalSeconds } from "../src/interval";
import { PUBLISH_TIMEOUT_MS } from "../src/timeout";

function reading(id: string): SensorPayload {
  return {
    reading_id: id,
    node_id: "edge-1",
    temperature_c: 24,
    humidity_pct: 45,
    workload_pct: 50,
    recorded_at: "2026-12-22T00:00:00.000Z",
  };
}

test("BUG-04 a hung publish times out and sampling can continue", { timeout: 15_000 }, async () => {
  const alarm = new LocalAlarm({ critC: 32, clearC: 30 }, () => undefined);
  const publisher = new FakePublisher();
  publisher.publish = () => new Promise(() => undefined);
  const service = new EdgeService(new InMemoryBuffer(), publisher, "datacenter/room1/readings", alarm);
  assert.equal(service.acceptReading({ ...reading("hot-hang"), temperature_c: 33 }), true);
  assert.equal(alarm.active, true);
  const started = Date.now();
  const sent = await service.handleReading({ ...reading("hang-2"), temperature_c: 33.2 });
  assert.equal(sent, false);
  assert.ok(Date.now() - started >= PUBLISH_TIMEOUT_MS - 50);
  assert.equal(service.acceptReading({ ...reading("after-hang"), temperature_c: 33.4 }), true);
  assert.equal(alarm.active, true);
});

test("BUG-35 sent sqlite rows are deleted", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "edge-")), "edge.db");
  const buffer = new SqliteBuffer(file);
  buffer.save(reading("sent-1"));
  buffer.markSent("sent-1");
  const again = new SqliteBuffer(file);
  again.save(reading("sent-2"));
  assert.equal(again.pendingCount(), 1);
});

test("BUG-62 a bad INTERVAL_SECONDS is refused", () => {
  assert.equal(parseIntervalSeconds(undefined), 10);
  assert.equal(parseIntervalSeconds("10"), 10);
  assert.throws(() => parseIntervalSeconds("ten"), /INTERVAL_SECONDS must be a number of at least 1/);
  assert.throws(() => parseIntervalSeconds("0"), /INTERVAL_SECONDS must be a number of at least 1/);
});

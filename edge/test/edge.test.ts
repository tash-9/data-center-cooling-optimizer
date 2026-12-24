import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { InMemoryBuffer } from "../src/buffer/inMemoryBuffer";
import { SqliteBuffer } from "../src/buffer/sqliteBuffer";
import { EdgeService } from "../src/edgeService";
import { FakePublisher, MqttConnectionManager } from "../src/mqttClient";
import { RoomSimulator } from "../src/simulator";
import { SensorPayload } from "../src/buffer/readingBuffer";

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

test("edge service works with in-memory buffer", async () => {
  const publisher = new FakePublisher();
  const service = new EdgeService(new InMemoryBuffer(), publisher, "datacenter/room1/readings");
  assert.equal(await service.handleReading(reading("a1")), true);
  assert.equal(publisher.published[0][1].reading_id, "a1");
});

test("offline edge keeps readings then replays", async () => {
  const buffer = new InMemoryBuffer();
  const publisher = new FakePublisher();
  publisher.online = false;
  const service = new EdgeService(buffer, publisher, "datacenter/room1/readings");
  await service.handleReading(reading("b1"));
  await service.handleReading(reading("b2"));
  assert.equal(buffer.pendingCount(), 2);
  publisher.online = true;
  assert.equal(await service.replayPending(), 2);
  assert.equal(buffer.pendingCount(), 0);
});

test("sqlite buffer survives and marks sent", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "edge-")), "edge.db");
  const buffer = new SqliteBuffer(file);
  buffer.save(reading("c1"));
  assert.equal(buffer.pendingCount(), 1);
  buffer.markSent("c1");
  assert.equal(buffer.pendingCount(), 0);
});

test("mqtt manager is singleton", () => {
  MqttConnectionManager.resetForTesting();
  const first = MqttConnectionManager.getInstance();
  const second = MqttConnectionManager.getInstance();
  assert.equal(first, second);
  MqttConnectionManager.resetForTesting();
});

test("simulator ids are unique", () => {
  const simulator = new RoomSimulator("edge-1");
  const ids = new Set(Array.from({ length: 5 }, () => simulator.nextReading().reading_id));
  assert.equal(ids.size, 5);
});

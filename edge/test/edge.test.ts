import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { InMemoryBuffer } from "../src/buffer/inMemoryBuffer";
import { SqliteBuffer } from "../src/buffer/sqliteBuffer";
import { EdgeService } from "../src/edgeService";
import { FakeMqttClient, FakePublisher, MqttConnectionManager, MqttLibraryAdapter } from "../src/mqttClient";
import { LoggingPublisher, RetryingPublisher } from "../src/publisherDecorators";
import { RoomSimulator } from "../src/simulator";
import { SensorPayload } from "../src/buffer/readingBuffer";
import { LocalAlarm } from "../src/localAlarm";
import { validateReading } from "../src/validateReading";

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
  assert.equal(service.buffer.pendingCount(), 1);
  service.handleAck({ reading_id: "a1", node_id: "edge-1", status: "saved" });
  assert.equal(service.buffer.pendingCount(), 0);
});

test("offline edge keeps readings then replays", async () => {
  const buffer = new InMemoryBuffer();
  const publisher = new FakePublisher();
  publisher.online = false;
  const service = new EdgeService(buffer, publisher, "datacenter/room1/readings");
  await service.handleReading(reading("b1"));
  await service.handleReading(reading("b2"));
  assert.equal(buffer.pendingCount(), 2);
  assert.equal(service.state.name, "offline");
  publisher.online = true;
  assert.equal(await service.replayPending(), 2);
  assert.equal(buffer.pendingCount(), 2);
  service.handleAck({ reading_id: "b1", node_id: "edge-1", status: "saved" });
  service.handleAck({ reading_id: "b2", node_id: "edge-1", status: "duplicate" });
  assert.equal(buffer.pendingCount(), 0);
  assert.equal(service.state.name, "online");
});

test("sqlite buffer survives and marks sent", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "edge-")), "edge.db");
  const buffer = new SqliteBuffer(file);
  buffer.save(reading("c1"));
  assert.equal(buffer.pendingCount(), 1);
  buffer.markSent("c1");
  assert.equal(buffer.pendingCount(), 0);
  buffer.save(reading("c2"));
  buffer.markSent("c2");
  assert.equal(buffer.pendingCount(), 0);
});

test("mqtt manager is singleton and adapter accepts a fake client", async () => {
  MqttConnectionManager.resetForTesting();
  const client = new FakeMqttClient();
  const first = MqttConnectionManager.getInstance(client);
  const second = MqttConnectionManager.getInstance();
  assert.equal(first, second);
  const adapter = new MqttLibraryAdapter(client);
  assert.equal(await adapter.connect("localhost", 1883, "edge-1"), true);
  assert.equal(await adapter.publish("topic", { reading_id: "x" }), true);
  MqttConnectionManager.resetForTesting();
});

test("retry and logging decorators stay short and forward connect", async () => {
  const inner = new FakePublisher();
  inner.failuresBeforeSuccess = 2;
  const publisher = new LoggingPublisher(new RetryingPublisher(inner, 3));
  assert.equal(await publisher.connect("localhost", 1883, "edge-1"), true);
  assert.equal(await publisher.publish("datacenter/room1/readings", { reading_id: "d1" }), true);
  assert.deepEqual(publisher.events, [
    "connect:localhost:1883:true",
    "publish:datacenter/room1/readings:true",
  ]);
});

test("simulator ids are unique", () => {
  const simulator = new RoomSimulator("edge-1");
  const ids = new Set(Array.from({ length: 5 }, () => simulator.nextReading().reading_id));
  assert.equal(ids.size, 5);
});

test("impossible readings are rejected before buffering", async () => {
  const buffer = new InMemoryBuffer();
  const publisher = new FakePublisher();
  const logs: string[] = [];
  const service = new EdgeService(
    buffer,
    publisher,
    "datacenter/room1/readings",
    new LocalAlarm({ critC: 32, clearC: 30 }, (message) => logs.push(message)),
    (message) => logs.push(message),
  );
  const invalid = { ...reading("bad-1"), humidity_pct: 140 };
  assert.equal(validateReading(invalid), "humidity_pct is out of range");
  assert.equal(await service.handleReading(invalid), false);
  assert.equal(buffer.pendingCount(), 0);
  assert.equal(publisher.published.length, 0);
  assert.equal(service.lastRejectReason, "humidity_pct is out of range");
  assert.deepEqual(logs, ["rejected bad-1: humidity_pct is out of range"]);
});

test("local alarm starts at 32 C and clears only below 30 C", () => {
  const logs: string[] = [];
  const alarm = new LocalAlarm({ critC: 32, clearC: 30 }, (message) => logs.push(message));
  alarm.observe(31.9);
  assert.equal(alarm.active, false);
  alarm.observe(32);
  assert.equal(alarm.active, true);
  alarm.observe(33.5);
  alarm.observe(30);
  assert.equal(alarm.active, true);
  alarm.observe(29.9);
  assert.equal(alarm.active, false);
  assert.equal(logs.length, 2);
  assert.match(logs[0], /local alarm started/);
  assert.match(logs[1], /local alarm cleared/);
});

test("invalid readings cannot start or clear the alarm", async () => {
  const logs: string[] = [];
  const alarm = new LocalAlarm({ critC: 32, clearC: 30 }, (message) => logs.push(message));
  const service = new EdgeService(
    new InMemoryBuffer(),
    new FakePublisher(),
    "datacenter/room1/readings",
    alarm,
    (message) => logs.push(message),
  );

  await service.handleReading({ ...reading("ok-1"), temperature_c: 24 });
  assert.equal(alarm.active, false);

  await service.handleReading({ ...reading("bad-hot"), temperature_c: 40, humidity_pct: 140 });
  assert.equal(alarm.active, false);
  assert.equal(service.lastRejectReason, "humidity_pct is out of range");

  await service.handleReading({ ...reading("hot-1"), temperature_c: 32.4 });
  assert.equal(alarm.active, true);

  await service.handleReading({ ...reading("bad-cool"), temperature_c: 20, humidity_pct: -5 });
  assert.equal(alarm.active, true);
  assert.equal(service.lastRejectReason, "humidity_pct is out of range");

  await service.handleReading({ ...reading("cool-1"), temperature_c: 29.5 });
  assert.equal(alarm.active, false);
  assert.equal(logs.filter((line) => line.startsWith("local alarm")).length, 2);
});

test("sqlite buffer replays oldest readings first", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "edge-")), "edge.db");
  const buffer = new SqliteBuffer(file);
  buffer.save({ ...reading("z-new"), recorded_at: "2026-12-22T00:00:02.000Z" });
  buffer.save({ ...reading("a-old"), recorded_at: "2026-12-22T00:00:01.000Z" });
  assert.deepEqual(
    buffer.pending().map((item) => item.reading_id),
    ["z-new", "a-old"],
  );
});

test("edge keeps a reading until acknowledgement and retries after timeout", async () => {
  let now = 1_000;
  const publisher = new FakePublisher();
  const buffer = new InMemoryBuffer();
  const service = new EdgeService(
    buffer,
    publisher,
    "datacenter/room1/readings",
    new LocalAlarm({ critC: 32, clearC: 30 }),
    () => undefined,
    50,
    () => now,
  );
  assert.equal(await service.handleReading(reading("ack-1")), true);
  assert.equal(publisher.published.length, 1);
  assert.equal(buffer.pendingCount(), 1);
  assert.equal(await service.replayPending(), 0);
  now += 50;
  assert.equal(await service.replayPending(), 1);
  assert.equal(publisher.published.length, 2);
  service.handleAck({ reading_id: "ack-1", node_id: "edge-1", status: "saved" });
  assert.equal(buffer.pendingCount(), 0);
});

test("invalid acknowledgement is logged and not retried", async () => {
  const logs: string[] = [];
  const buffer = new InMemoryBuffer();
  const service = new EdgeService(
    buffer,
    new FakePublisher(),
    "datacenter/room1/readings",
    new LocalAlarm({ critC: 32, clearC: 30 }),
    (message) => logs.push(message),
  );
  await service.handleReading(reading("bad-ack"));
  service.handleAck({ reading_id: "bad-ack", node_id: "edge-1", status: "invalid" });
  assert.equal(buffer.pendingCount(), 0);
  assert.deepEqual(logs, ["invalid bad-ack: backend rejected the reading"]);
});

test("sqlite buffer keeps an unacknowledged reading across reopen", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "edge-")), "edge.db");
  const first = new SqliteBuffer(file);
  first.save(reading("persist-ack"));
  const second = new SqliteBuffer(file);
  assert.equal(second.pendingCount(), 1);
  assert.equal(second.pending()[0].reading_id, "persist-ack");
});

test("alarm runs before publish and logs only transitions", async () => {
  const order: string[] = [];
  const alarm = new LocalAlarm({ critC: 32, clearC: 30 }, (message) => order.push(message));
  const publisher = new FakePublisher();
  const originalPublish = publisher.publish.bind(publisher);
  publisher.publish = async (topic, payload) => {
    order.push(`publish:${payload.reading_id}`);
    return originalPublish(topic, payload);
  };
  const service = new EdgeService(new InMemoryBuffer(), publisher, "datacenter/room1/readings", alarm);
  await service.handleReading({ ...reading("seq-1"), temperature_c: 32.2 });
  await service.handleReading({ ...reading("seq-2"), temperature_c: 32.4 });
  assert.equal(order[0].startsWith("local alarm started"), true);
  assert.equal(order[1], "publish:seq-1");
  assert.equal(order[2], "publish:seq-2");
});

import path from "node:path";
import { SqliteBuffer } from "./buffer/sqliteBuffer";
import { EdgeService } from "./edgeService";
import { loadAlarmLimits, LocalAlarm } from "./localAlarm";
import { MqttConnectionManager } from "./mqttClient";
import { MqttJsClient } from "./mqttJsClient";
import { LoggingPublisher, RetryingPublisher } from "./publisherDecorators";
import { RoomSimulator } from "./simulator";

async function main(): Promise<void> {
  const nodeId = process.env.NODE_ID ?? "edge-1";
  const topic = process.env.MQTT_TOPIC ?? "datacenter/room1/readings";
  const host = process.env.MQTT_HOST ?? "localhost";
  const port = Number(process.env.MQTT_PORT ?? "1883");
  const interval = Number(process.env.INTERVAL_SECONDS ?? "10") * 1000;
  const username = process.env.MQTT_USERNAME ?? "";
  const password = process.env.MQTT_PASSWORD ?? "";
  const dbPath = process.env.EDGE_DB ?? path.join(__dirname, "..", "data", "edge_buffer.db");
  const limits = loadAlarmLimits();

  const buffer = new SqliteBuffer(dbPath);
  const manager = MqttConnectionManager.getInstance(new MqttJsClient(username, password));
  const publisher = new LoggingPublisher(new RetryingPublisher(manager, 3));
  await publisher.connect(host, port, nodeId);
  const alarm = new LocalAlarm(limits);
  const service = new EdgeService(buffer, publisher, topic, alarm);
  const simulator = new RoomSimulator(nodeId);

  console.log(
    `edge node ${nodeId} started; interval=${interval / 1000}s crit=${limits.critC} clear=${limits.clearC}`,
  );
  while (true) {
    const reading = simulator.nextReading();
    const sent = await service.handleReading(reading);
    if (service.lastRejectReason) {
      await sleep(interval);
      continue;
    }
    const replayed = sent ? await service.replayPending() : 0;
    if (sent) {
      console.log(`published ${reading.reading_id} temp=${reading.temperature_c} replayed=${replayed} state=${service.state.name}`);
    } else {
      console.log(`buffered ${reading.reading_id} pending=${buffer.pendingCount()} state=${service.state.name}`);
    }
    await sleep(interval);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

void main();

import path from "node:path";
import { SqliteBuffer } from "./buffer/sqliteBuffer";
import { parseIntervalSeconds } from "./interval";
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
  let intervalSeconds: number;
  try {
    intervalSeconds = parseIntervalSeconds(process.env.INTERVAL_SECONDS);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "INTERVAL_SECONDS is invalid");
    process.exit(1);
  }
  const interval = intervalSeconds * 1000;
  const username = process.env.MQTT_USERNAME ?? "";
  const password = process.env.MQTT_PASSWORD ?? "";
  const tlsEnabled = ["1", "true", "yes"].includes((process.env.MQTT_TLS ?? "false").toLowerCase());
  const caFile = process.env.MQTT_CA_FILE ?? "";
  const dbPath = process.env.EDGE_DB ?? path.join(__dirname, "..", "data", "edge_buffer.db");
  const limits = loadAlarmLimits();

  const buffer = new SqliteBuffer(dbPath);
  const mqttClient = new MqttJsClient(username, password, { enabled: tlsEnabled, caFile });
  const manager = MqttConnectionManager.getInstance(mqttClient);
  const publisher = new LoggingPublisher(new RetryingPublisher(manager, 3));
  const alarm = new LocalAlarm(limits);
  const service = new EdgeService(buffer, publisher, topic, alarm);
  mqttClient.onAck((ack) => service.handleAck(ack));
  await publisher.connect(host, port, nodeId);
  const simulator = new RoomSimulator(nodeId);

  console.log(
    `edge node ${nodeId} started; interval=${interval / 1000}s crit=${limits.critC} clear=${limits.clearC}`,
  );

  let pumping = false;
  const pump = async (): Promise<void> => {
    if (pumping) return;
    pumping = true;
    try {
      const pendingBefore = buffer.pendingCount();
      const replayed = await service.replayPending();
      if (replayed > 0) {
        console.log(`published pending=${pendingBefore} replayed=${replayed} waiting_ack=${buffer.pendingCount()} state=${service.state.name}`);
      } else if (buffer.pendingCount() > 0) {
        console.log(`buffered pending=${buffer.pendingCount()} state=${service.state.name}`);
      }
    } finally {
      pumping = false;
    }
  };

  const sample = (): void => {
    const reading = simulator.nextReading();
    if (!service.acceptReading(reading)) {
      return;
    }
    console.log(`sampled ${reading.reading_id} temp=${reading.temperature_c} state=${service.state.name}`);
    void pump();
  };

  sample();
  setInterval(sample, interval);
}

void main();

import mqtt from "mqtt";
import { ReadingPipelineFacade } from "../application/ingest";
import { parseReading } from "../domain/models";
import { ackTopic, idsFromBody, readingAck, ReadingAckStatus } from "./mqttAck";
import { mqttBrokerUrl, mqttConnectOptions, MqttTlsOptions } from "./mqttOptions";
import { retryTransient } from "./mqttStore";
import { SerialQueue } from "./serialQueue";

export class MqttSubscriber {
  private client: mqtt.MqttClient | null = null;
  private readonly queue = new SerialQueue();

  constructor(
    private readonly ingest: ReadingPipelineFacade,
    private readonly host: string,
    private readonly port: number,
    private readonly topic: string,
    private readonly username = "",
    private readonly password = "",
    private readonly tls: MqttTlsOptions = { enabled: false, caFile: "" },
  ) {}

  start(): void {
    this.client = mqtt.connect(
      mqttBrokerUrl(this.host, this.port, this.tls.enabled),
      mqttConnectOptions("cloud-backend", this.username, this.password, false, this.tls),
    );
    this.client.on("connect", () => {
      this.client?.subscribe(this.topic, { qos: 1 }, (error) => {
        if (error) console.error(`backend mqtt subscribe failed: ${error.message}`);
      });
    });
    this.client.on("error", (error) => {
      console.error(`backend mqtt error: ${error.message}`);
    });
    this.client.on("message", (_topic, payload) => {
      void this.queue.enqueue(() => this.handleMessage(payload));
    });
  }

  private async handleMessage(payload: Buffer): Promise<void> {
    let body: Record<string, unknown> | null = null;
    let reading;
    try {
      body = JSON.parse(payload.toString()) as Record<string, unknown>;
      reading = parseReading(body);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "invalid payload";
      console.error(`backend dropped mqtt reading: ${reason}`);
      const ids = body ? idsFromBody(body) : null;
      if (ids) this.acknowledge(ids.readingId, ids.nodeId, "invalid");
      return;
    }

    let saved;
    try {
      saved = await retryTransient(() => this.ingest.store(reading));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "storage failed";
      console.error(`backend mqtt storage failed: ${reason}`);
      return;
    }

    this.acknowledge(reading.readingId, reading.nodeId, saved.duplicate ? "duplicate" : "saved");
    if (saved.stored && !saved.late) {
      try {
        await this.ingest.ingestStored(reading);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "processing failed";
        console.error(`backend mqtt processing failed after save: ${reason}`);
      }
    }
  }

  private acknowledge(readingId: string, nodeId: string, status: ReadingAckStatus): void {
    if (!this.client) return;
    this.client.publish(ackTopic(nodeId), JSON.stringify(readingAck(readingId, nodeId, status)), { qos: 1 }, (error) => {
      if (error) console.error(`backend mqtt ack failed: ${error.message}`);
    });
  }

  stop(): void {
    this.client?.end(true);
    this.client = null;
  }
}

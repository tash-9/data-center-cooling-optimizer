import mqtt from "mqtt";
import { ProcessReadingUseCase } from "../application/ingest";
import { parseReading } from "../domain/models";

export class MqttSubscriber {
  private client: mqtt.MqttClient | null = null;

  constructor(
    private readonly ingest: ProcessReadingUseCase,
    private readonly host: string,
    private readonly port: number,
    private readonly topic: string,
  ) {}

  start(): void {
    this.client = mqtt.connect(`mqtt://${this.host}:${this.port}`, {
      clientId: "cloud-backend",
      clean: false,
      reconnectPeriod: 2000,
    });
    this.client.on("connect", () => {
      this.client?.subscribe(this.topic, { qos: 1 }, (error) => {
        if (error) console.error(`backend mqtt subscribe failed: ${error.message}`);
      });
    });
    this.client.on("error", (error) => {
      console.error(`backend mqtt error: ${error.message}`);
    });
    this.client.on("message", (_topic, payload) => {
      void this.handleMessage(payload);
    });
  }

  private async handleMessage(payload: Buffer): Promise<void> {
    try {
      const body = JSON.parse(payload.toString()) as Record<string, unknown>;
      await this.ingest.execute(parseReading(body));
    } catch (error) {
      console.error(`backend dropped mqtt reading: ${error instanceof Error ? error.message : "invalid payload"}`);
    }
  }

  stop(): void {
    this.client?.end(true);
    this.client = null;
  }
}

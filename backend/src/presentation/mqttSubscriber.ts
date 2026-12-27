import mqtt from "mqtt";
import { ReadingPipelineFacade } from "../application/ingest";
import { parseReading } from "../domain/models";
import { mqttBrokerUrl, mqttConnectOptions, MqttTlsOptions } from "./mqttOptions";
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
    try {
      const body = JSON.parse(payload.toString()) as Record<string, unknown>;
      await this.ingest.ingest(parseReading(body));
    } catch (error) {
      console.error(`backend dropped mqtt reading: ${error instanceof Error ? error.message : "invalid payload"}`);
    }
  }

  stop(): void {
    this.client?.end(true);
    this.client = null;
  }
}

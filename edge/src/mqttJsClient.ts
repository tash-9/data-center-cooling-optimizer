import mqtt from "mqtt";
import { MqttClientPort } from "./mqttClient";
import { PUBLISH_TIMEOUT_MS, settleWithin } from "./timeout";

export class MqttJsClient implements MqttClientPort {
  private client: mqtt.MqttClient | null = null;
  private connected = false;

  constructor(
    private readonly username = "",
    private readonly password = "",
  ) {}

  async connect(host: string, port: number, clientId: string): Promise<boolean> {
    if (!this.client) {
      this.client = mqtt.connect(`mqtt://${host}:${port}`, {
        clientId,
        reconnectPeriod: 2000,
        clean: true,
        ...(this.username ? { username: this.username } : {}),
        ...(this.password ? { password: this.password } : {}),
      });
      this.client.on("connect", () => {
        this.connected = true;
      });
      this.client.on("reconnect", () => {
        this.connected = false;
      });
      this.client.on("close", () => {
        this.connected = false;
      });
      this.client.on("offline", () => {
        this.connected = false;
      });
      this.client.on("error", (error) => {
        console.error(`edge mqtt error: ${error.message}`);
      });
    }
    if (this.connected) return true;
    return this.waitUntilConnected(5000);
  }

  async publish(topic: string, message: string): Promise<boolean> {
    if (!this.connected || !this.client) return false;
    try {
      const published = await settleWithin(
        this.client.publishAsync(topic, message, { qos: 1 }).then(() => true),
        PUBLISH_TIMEOUT_MS,
        false,
      );
      if (!published) {
        console.error("edge mqtt publish timed out");
        return false;
      }
      return true;
    } catch (error) {
      console.error(`edge mqtt publish failed: ${error instanceof Error ? error.message : "unknown error"}`);
      return false;
    }
  }

  private waitUntilConnected(timeoutMs: number): Promise<boolean> {
    if (this.connected) return Promise.resolve(true);
    return new Promise((resolve) => {
      const onConnect = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        this.client?.off("connect", onConnect);
        resolve(this.connected);
      }, timeoutMs);
      this.client?.once("connect", onConnect);
    });
  }
}

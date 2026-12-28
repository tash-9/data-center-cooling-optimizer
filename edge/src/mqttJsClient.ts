import fs from "node:fs";
import mqtt from "mqtt";
import { ackTopic, parseAck, ReadingAck } from "./mqttAck";
import { MqttClientPort } from "./mqttClient";
import { PUBLISH_TIMEOUT_MS, settleWithin } from "./timeout";

export interface EdgeMqttTls {
  enabled: boolean;
  caFile: string;
}

export class MqttJsClient implements MqttClientPort {
  private client: mqtt.MqttClient | null = null;
  private connected = false;
  private nodeId = "";
  private ackHandler: ((ack: ReadingAck) => void) | null = null;

  constructor(
    private readonly username = "",
    private readonly password = "",
    private readonly tls: EdgeMqttTls = { enabled: false, caFile: "" },
  ) {}

  onAck(handler: (ack: ReadingAck) => void): void {
    this.ackHandler = handler;
  }

  async connect(host: string, port: number, clientId: string): Promise<boolean> {
    this.nodeId = clientId;
    if (!this.client) {
      const options: mqtt.IClientOptions = {
        clientId,
        reconnectPeriod: 2000,
        clean: true,
        ...(this.username ? { username: this.username } : {}),
        ...(this.password ? { password: this.password } : {}),
      };
      if (this.tls.enabled) {
        if (!this.tls.caFile) throw new Error("MQTT_CA_FILE is required when MQTT TLS is enabled");
        options.ca = fs.readFileSync(this.tls.caFile);
        options.rejectUnauthorized = true;
      }
      this.client = mqtt.connect(`${this.tls.enabled ? "mqtts" : "mqtt"}://${host}:${port}`, options);
      this.client.on("connect", () => {
        this.connected = true;
        this.client?.subscribe(ackTopic(this.nodeId), { qos: 1 }, (error) => {
          if (error) console.error(`edge mqtt ack subscribe failed: ${error.message}`);
        });
      });
      this.client.on("message", (_topic, payload) => {
        const ack = parseAck(payload.toString());
        if (!ack) {
          console.error("edge dropped mqtt acknowledgement: invalid payload");
          return;
        }
        this.ackHandler?.(ack);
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

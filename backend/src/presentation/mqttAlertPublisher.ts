import crypto from "node:crypto";
import mqtt from "mqtt";
import { Alert } from "../domain/models";
import { AlertObserver } from "../application/alert/observers";
import { mqttBrokerUrl, mqttConnectOptions, MqttTlsOptions } from "./mqttOptions";

export class MqttAlertPublisher implements AlertObserver {
  private client: mqtt.MqttClient | null = null;

  constructor(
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
      mqttConnectOptions("cloud-alert-publisher", this.username, this.password, false, this.tls),
    );
    this.client.on("error", (error) => {
      console.error(`alert mqtt error: ${error.message}`);
    });
  }

  onAlert(alert: Alert): void {
    if (!this.client) return;
    const payload = JSON.stringify({
      event_id: crypto.randomUUID(),
      alert_id: alert.alertId,
      reading_id: alert.readingId,
      node_id: alert.nodeId,
      kind: alert.kind,
      severity: alert.severity,
      message: alert.message,
      status: alert.status,
      count: alert.count,
      created_at: alert.createdAt.toISOString(),
      updated_at: alert.updatedAt.toISOString(),
    });
    this.client.publish(this.topic, payload, { qos: 1 }, (error) => {
      if (error) console.error(`alert mqtt publish failed: ${error.message}`);
    });
  }

  stop(): void {
    this.client?.end(true);
    this.client = null;
  }
}

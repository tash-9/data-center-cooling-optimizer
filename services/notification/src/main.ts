import express from "express";
import mqtt from "mqtt";
import path from "node:path";
import { handleAlertEvent } from "./handler";
import { NotificationStore } from "./store";

const port = Number(process.env.PORT ?? "8003");
const host = process.env.HOST ?? "0.0.0.0";
const store = new NotificationStore(process.env.SQLITE_PATH ?? path.join(process.cwd(), "data", "notifications.db"));
const topic = process.env.MQTT_ALERT_TOPIC ?? "datacenter/events/alert/raised";
const username = process.env.MQTT_USERNAME ?? "";
const password = process.env.MQTT_PASSWORD ?? "";

const client = mqtt.connect(`mqtt://${process.env.MQTT_HOST ?? "localhost"}:${process.env.MQTT_PORT ?? "1883"}`, {
  clientId: "notification-service",
  clean: false,
  reconnectPeriod: 2000,
  ...(username ? { username } : {}),
  ...(password ? { password } : {}),
});

client.on("connect", () => {
  client.subscribe(topic, { qos: 1 }, (error) => {
    if (error) console.error(`notification subscribe failed: ${error.message}`);
  });
});
client.on("error", (error) => {
  console.error(`notification mqtt error: ${error.message}`);
});
client.on("message", (_topic, payload) => {
  try {
    const stored = handleAlertEvent(store, payload.toString());
    if (!stored) console.log("duplicate alert ignored");
  } catch (error) {
    console.error(`notification dropped event: ${error instanceof Error ? error.message : "invalid payload"}`);
  }
});

const app = express();
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});
app.get("/notifications", (req, res) => {
  const limit = Number(req.query.limit ?? 50);
  res.json({
    notifications: store.latest(Number.isFinite(limit) && limit > 0 ? limit : 50).map((item) => ({
      alert_id: item.alertId,
      reading_id: item.readingId,
      severity: item.severity,
      message: item.message,
      status: item.status,
      created_at: item.createdAt,
      received_at: item.receivedAt,
    })),
  });
});

app.listen(port, host, () => {
  console.log(`notification service listening on http://${host}:${port}`);
});

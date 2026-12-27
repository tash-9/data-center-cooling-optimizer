import fs from "node:fs";
import mqtt from "mqtt";
import path from "node:path";
import { createNotificationApp } from "./app";
import { handleAlertEvent } from "./handler";
import { NotificationStore } from "./store";

const port = Number(process.env.PORT ?? "8003");
const host = process.env.HOST ?? "0.0.0.0";
const store = new NotificationStore(process.env.SQLITE_PATH ?? path.join(process.cwd(), "data", "notifications.db"));
const topic = process.env.MQTT_ALERT_TOPIC ?? "datacenter/events/alert/raised";
const username = process.env.MQTT_USERNAME ?? "";
const password = process.env.MQTT_PASSWORD ?? "";

const tlsEnabled = ["1", "true", "yes"].includes((process.env.MQTT_TLS ?? "false").toLowerCase());
const caFile = process.env.MQTT_CA_FILE ?? "";
if (tlsEnabled && !caFile) {
  throw new Error("MQTT_CA_FILE is required when MQTT TLS is enabled");
}
const client = mqtt.connect(
  `${tlsEnabled ? "mqtts" : "mqtt"}://${process.env.MQTT_HOST ?? "localhost"}:${process.env.MQTT_PORT ?? (tlsEnabled ? "8883" : "1883")}`,
  {
    clientId: "notification-service",
    clean: false,
    reconnectPeriod: 2000,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
    ...(tlsEnabled ? { ca: fs.readFileSync(caFile), rejectUnauthorized: true } : {}),
  },
);

client.on("connect", () => {
  client.subscribe(topic, { qos: 1 }, (error) => {
    if (error) {
      console.log(JSON.stringify({ level: "error", service: "notification", msg: `subscribe failed: ${error.message}` }));
    }
  });
});
client.on("error", (error) => {
  console.log(JSON.stringify({ level: "error", service: "notification", msg: `mqtt error: ${error.message}` }));
});
client.on("message", (_topic, payload) => {
  try {
    const stored = handleAlertEvent(store, payload.toString());
    if (!stored) {
      console.log(JSON.stringify({ level: "info", service: "notification", msg: "duplicate alert ignored" }));
    }
  } catch (error) {
    console.log(
      JSON.stringify({
        level: "error",
        service: "notification",
        msg: `dropped event: ${error instanceof Error ? error.message : "invalid payload"}`,
      }),
    );
  }
});

const app = createNotificationApp(store);
app.listen(port, host, () => {
  console.log(JSON.stringify({ level: "info", service: "notification", msg: `listening on ${host}:${port}` }));
});

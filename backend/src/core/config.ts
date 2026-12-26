import path from "node:path";

export interface AppConfig {
  storage: string;
  sqlitePath: string;
  predictionModel: string;
  predictionUrl: string;
  predictionTimeoutMs: number;
  breakerThreshold: number;
  breakerCooldownMs: number;
  anomalyStrategy: string;
  mqttEnabled: boolean;
  mqttEventsEnabled: boolean;
  mqttHost: string;
  mqttPort: number;
  mqttTopic: string;
  mqttAlertTopic: string;
  tokenSecret: string;
  tempWarnC: number;
  tempCritC: number;
  host: string;
  port: number;
}

function flag(value: string | undefined, fallback: string): boolean {
  return ["1", "true", "yes"].includes((value ?? fallback).toLowerCase());
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    storage: (env.STORAGE ?? "sqlite").toLowerCase(),
    sqlitePath: env.SQLITE_PATH ?? path.join(process.cwd(), "data", "cooling.db"),
    predictionModel: (env.PREDICTION_MODEL ?? "linear").toLowerCase(),
    predictionUrl: (env.PREDICTION_URL ?? "").trim(),
    predictionTimeoutMs: Number(env.PREDICTION_TIMEOUT_MS ?? "1000"),
    breakerThreshold: Number(env.BREAKER_THRESHOLD ?? "3"),
    breakerCooldownMs: Number(env.BREAKER_COOLDOWN_MS ?? "10000"),
    anomalyStrategy: (env.ANOMALY_STRATEGY ?? "threshold").toLowerCase(),
    mqttEnabled: flag(env.MQTT_ENABLED, "false"),
    mqttEventsEnabled: flag(env.MQTT_EVENTS_ENABLED, env.MQTT_ENABLED ?? "false"),
    mqttHost: env.MQTT_HOST ?? "localhost",
    mqttPort: Number(env.MQTT_PORT ?? "1883"),
    mqttTopic: env.MQTT_TOPIC ?? "datacenter/room1/readings",
    mqttAlertTopic: env.MQTT_ALERT_TOPIC ?? "datacenter/events/alert/raised",
    tokenSecret: env.TOKEN_SECRET ?? "dev-secret",
    tempWarnC: Number(env.TEMP_WARN_C ?? "27"),
    tempCritC: Number(env.TEMP_CRIT_C ?? "32"),
    host: env.HOST ?? "0.0.0.0",
    port: Number(env.PORT ?? "8000"),
  };
}

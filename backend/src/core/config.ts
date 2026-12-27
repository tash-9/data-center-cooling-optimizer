import path from "node:path";

export interface AppConfig {
  storage: string;
  sqlitePath: string;
  predictionModel: string;
  predictionUrl: string;
  predictionTimeoutMs: number;
  predictionBudgetMs: number;
  breakerThreshold: number;
  breakerCooldownMs: number;
  predictionBulkhead: number;
  predictionRetries: number;
  serviceKey: string;
  anomalyStrategy: string;
  mqttEnabled: boolean;
  mqttEventsEnabled: boolean;
  mqttHost: string;
  mqttPort: number;
  mqttTopic: string;
  mqttAlertTopic: string;
  mqttUsername: string;
  mqttPassword: string;
  mqttTls: boolean;
  mqttCaFile: string;
  tokenSecret: string;
  adminPassword: string;
  operatorPassword: string;
  corsOrigin: string;
  tempWarnC: number;
  tempCritC: number;
  tempRiseC: number;
  tempRiseWindowS: number;
  host: string;
  port: number;
  loginRateLimit: number;
}

function flag(value: string | undefined, fallback: string): boolean {
  return ["1", "true", "yes"].includes((value ?? fallback).toLowerCase());
}

export function requiredSecret(env: NodeJS.ProcessEnv, name: string, minLength: number): string {
  const value = (env[name] ?? "").trim();
  if (!value) {
    throw new Error(`${name} is required`);
  }
  if (value.length < minLength) {
    throw new Error(`${name} must be at least ${minLength} characters`);
  }
  return value;
}

function requiredNumber(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: string,
  options: { min?: number; max?: number; integer?: boolean } = {},
): number {
  const raw = env[name] ?? fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be a number`);
  }
  if (options.integer && !Number.isInteger(value)) {
    throw new Error(`${name} must be a whole number`);
  }
  if (options.min !== undefined && value < options.min) {
    throw new Error(`${name} must be at least ${options.min}`);
  }
  if (options.max !== undefined && value > options.max) {
    throw new Error(`${name} must be at most ${options.max}`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const predictionUrl = (env.PREDICTION_URL ?? "").trim();
  const serviceKey = (env.SERVICE_KEY ?? "").trim();
  if (predictionUrl && !serviceKey) {
    throw new Error("SERVICE_KEY is required");
  }
  const tempWarnC = requiredNumber(env, "TEMP_WARN_C", "27", { min: 10, max: 60 });
  const tempCritC = requiredNumber(env, "TEMP_CRIT_C", "32", { min: 10, max: 60 });
  if (tempWarnC >= tempCritC) {
    throw new Error("TEMP_WARN_C must be below TEMP_CRIT_C");
  }
  const tempRiseC = requiredNumber(env, "TEMP_RISE_C", "3", { min: 0.1, max: 40 });
  const tempRiseWindowS = requiredNumber(env, "TEMP_RISE_WINDOW_S", "60", { min: 1, max: 3600, integer: true });
  return {
    storage: (env.STORAGE ?? "sqlite").toLowerCase(),
    sqlitePath: env.SQLITE_PATH ?? path.join(process.cwd(), "data", "cooling.db"),
    predictionModel: (env.PREDICTION_MODEL ?? "linear").toLowerCase(),
    predictionUrl,
    predictionTimeoutMs: requiredNumber(env, "PREDICTION_TIMEOUT_MS", "500", { min: 1, integer: true }),
    predictionBudgetMs: requiredNumber(env, "PREDICTION_BUDGET_MS", "1500", { min: 1, integer: true }),
    breakerThreshold: requiredNumber(env, "BREAKER_THRESHOLD", "3", { min: 1, integer: true }),
    breakerCooldownMs: requiredNumber(env, "BREAKER_COOLDOWN_MS", "10000", { min: 1, integer: true }),
    predictionBulkhead: requiredNumber(env, "PREDICTION_BULKHEAD", "8", { min: 1, integer: true }),
    predictionRetries: requiredNumber(env, "PREDICTION_RETRIES", "2", { min: 0, integer: true }),
    serviceKey,
    anomalyStrategy: (env.ANOMALY_STRATEGY ?? "threshold").toLowerCase(),
    mqttEnabled: flag(env.MQTT_ENABLED, "false"),
    mqttEventsEnabled: flag(env.MQTT_EVENTS_ENABLED, env.MQTT_ENABLED ?? "false"),
    mqttHost: env.MQTT_HOST ?? "localhost",
    mqttPort: requiredNumber(env, "MQTT_PORT", "1883", { min: 1, max: 65535, integer: true }),
    mqttTopic: env.MQTT_TOPIC ?? "datacenter/room1/readings",
    mqttAlertTopic: env.MQTT_ALERT_TOPIC ?? "datacenter/events/alert/raised",
    mqttUsername: env.MQTT_USERNAME ?? "",
    mqttPassword: env.MQTT_PASSWORD ?? "",
    mqttTls: flag(env.MQTT_TLS, "false"),
    mqttCaFile: env.MQTT_CA_FILE ?? "",
    tokenSecret: requiredSecret(env, "TOKEN_SECRET", 16),
    adminPassword: requiredSecret(env, "ADMIN_PASSWORD", 8),
    operatorPassword: requiredSecret(env, "OPERATOR_PASSWORD", 8),
    corsOrigin: env.CORS_ORIGIN ?? "http://localhost:5173",
    tempWarnC,
    tempCritC,
    tempRiseC,
    tempRiseWindowS,
    host: env.HOST ?? "0.0.0.0",
    port: requiredNumber(env, "PORT", "8000", { min: 1, max: 65535, integer: true }),
    loginRateLimit: requiredNumber(env, "LOGIN_RATE_LIMIT", "10", { min: 1, integer: true }),
  };
}

export interface SensorReading {
  readingId: string;
  nodeId: string;
  temperatureC: number;
  humidityPct: number;
  workloadPct: number;
  recordedAt: Date;
  receivedAt?: Date;
}

export const MAX_FUTURE_SKEW_MS = 5 * 60_000;

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${field} is required`);
  }
  return value.trim();
}

const NODE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function parseNodeId(value: unknown, field = "node_id"): string {
  const nodeId = requiredText(value, field);
  if (!NODE_ID.test(nodeId)) {
    throw new Error(`${field} must be 1-64 letters, digits, - or _`);
  }
  return nodeId;
}

function requiredFinite(value: unknown, field: string): number {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(number)) {
    throw new Error(`${field} must be a finite number`);
  }
  return number;
}

export function parseReading(body: Record<string, unknown>): SensorReading {
  let recordedAt = new Date();
  if (body.recorded_at !== undefined && body.recorded_at !== null && body.recorded_at !== "") {
    recordedAt = new Date(String(body.recorded_at));
  }
  const reading: SensorReading = {
    readingId: requiredText(body.reading_id, "reading_id"),
    nodeId: parseNodeId(body.node_id),
    temperatureC: requiredFinite(body.temperature_c, "temperature_c"),
    humidityPct: requiredFinite(body.humidity_pct, "humidity_pct"),
    workloadPct: requiredFinite(body.workload_pct, "workload_pct"),
    recordedAt,
    receivedAt: new Date(),
  };
  validateReading(reading);
  return reading;
}

export function validateReading(reading: SensorReading): void {
  if (!reading.readingId || !reading.nodeId) {
    throw new Error("reading_id and node_id are required");
  }
  if (!Number.isFinite(reading.temperatureC) || reading.temperatureC < -20 || reading.temperatureC > 80) {
    throw new Error("temperature_c is out of range");
  }
  if (!Number.isFinite(reading.humidityPct) || reading.humidityPct < 0 || reading.humidityPct > 100) {
    throw new Error("humidity_pct is out of range");
  }
  if (!Number.isFinite(reading.workloadPct) || reading.workloadPct < 0 || reading.workloadPct > 100) {
    throw new Error("workload_pct is out of range");
  }
  if (!(reading.recordedAt instanceof Date) || Number.isNaN(reading.recordedAt.getTime())) {
    throw new Error("recorded_at is invalid");
  }
  if (reading.recordedAt.getTime() > Date.now() + MAX_FUTURE_SKEW_MS) {
    throw new Error("recorded_at is too far in the future");
  }
}

export const MAX_HOURS = 168;
export const MAX_LIMIT = 500;

export function parseHours(value: unknown): number {
  if (value === undefined || value === null || value === "") return 1;
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours <= 0) {
    throw new Error("hours must be a positive number");
  }
  if (hours > MAX_HOURS) {
    throw new Error(`hours must be at most ${MAX_HOURS}`);
  }
  return hours;
}

export function parseLimit(value: unknown, fallback = 50, max = MAX_LIMIT): number {
  if (value === undefined || value === null || value === "") return fallback;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error("limit must be a whole number");
  }
  if (limit > max) {
    throw new Error(`limit must be at most ${max}`);
  }
  return limit;
}

export function parseFormat(value: unknown): string {
  const fmt = String(value ?? "json");
  if (fmt !== "json" && fmt !== "text") {
    throw new Error("fmt must be json or text");
  }
  return fmt;
}

export function requiredNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${field} must be a number`);
  }
  return value;
}

export function validateThresholds(limits: Thresholds): void {
  const values = [limits.tempWarnC, limits.tempCritC, limits.humidityWarnPct];
  if (!values.every((value) => typeof value === "number" && Number.isFinite(value))) {
    throw new Error("thresholds must be numbers");
  }
  if (limits.tempWarnC < 10 || limits.tempWarnC > 60 || limits.tempCritC < 10 || limits.tempCritC > 60) {
    throw new Error("temperature limits must be between 10 and 60");
  }
  if (limits.tempWarnC >= limits.tempCritC) {
    throw new Error("temp_warn_c must be below temp_crit_c");
  }
  if (limits.humidityWarnPct < 1 || limits.humidityWarnPct > 100) {
    throw new Error("humidity_warn_pct is out of range");
  }
}

export interface Prediction {
  readingId: string;
  predictedTempC: number;
  horizonMinutes: number;
  modelName: string;
  durationMs: number;
  createdAt: Date;
}

export interface Anomaly {
  readingId: string;
  kind: string;
  severity: string;
  message: string;
  createdAt: Date;
}

export interface Recommendation {
  readingId: string;
  action: string;
  reason: string;
  createdAt: Date;
}

export interface RecommendationDecision {
  readingId: string;
  nodeId: string;
  action: string;
  decision: "accepted" | "declined";
  username: string;
  createdAt: Date;
}

export interface Alert {
  alertId: string;
  readingId: string;
  nodeId: string;
  kind: string;
  severity: string;
  message: string;
  createdAt: Date;
  updatedAt: Date;
  status: string;
  count: number;
  acknowledgedBy?: string;
  resolvedBy?: string;
}

export function alertKindFamily(kind: string): string {
  if (kind.startsWith("temperature") || kind === "forecast_divergence") return "temperature";
  if (kind.startsWith("humidity")) return "humidity";
  return kind || "temperature";
}

export interface Thresholds {
  tempWarnC: number;
  tempCritC: number;
  humidityWarnPct: number;
}

export interface User {
  username: string;
  passwordHash: string;
  role: string;
}

export interface Report {
  title: string;
  periodStart: Date;
  periodEnd: Date;
  charts: string[];
  summary: string;
  fmt: string;
  generatedAt: Date;
  body: Record<string, unknown>;
}

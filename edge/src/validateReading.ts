import { SensorPayload } from "./buffer/readingBuffer";

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function validateReading(reading: Partial<SensorPayload> | Record<string, unknown>): string | null {
  const readingId = reading.reading_id;
  const nodeId = reading.node_id;
  if (typeof readingId !== "string" || readingId.trim() === "") return "reading_id is required";
  if (typeof nodeId !== "string" || nodeId.trim() === "") return "node_id is required";

  const temperature = finiteNumber(reading.temperature_c);
  if (temperature === null) return "temperature_c must be a finite number";
  if (temperature < -20 || temperature > 80) return "temperature_c is out of range";

  const humidity = finiteNumber(reading.humidity_pct);
  if (humidity === null) return "humidity_pct must be a finite number";
  if (humidity < 0 || humidity > 100) return "humidity_pct is out of range";

  const workload = finiteNumber(reading.workload_pct);
  if (workload === null) return "workload_pct must be a finite number";
  if (workload < 0 || workload > 100) return "workload_pct is out of range";

  if (typeof reading.recorded_at !== "string" || reading.recorded_at.trim() === "") {
    return "recorded_at is required";
  }
  if (Number.isNaN(new Date(reading.recorded_at).getTime())) return "recorded_at is invalid";
  return null;
}

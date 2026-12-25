import { AlertItem, Reading, Thresholds } from "../types";

export type RoomStatusKind = "ok" | "warning" | "critical";

export interface RoomStatus {
  kind: RoomStatusKind;
  title: string;
  detail: string;
}

export function formatSecondsAgo(updatedAt: number | null, now = Date.now()): string {
  if (!updatedAt) return "—";
  const seconds = Math.max(0, Math.round((now - updatedAt) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  return `${minutes} min ago`;
}

export function formatAlertTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function alertTone(severity: string): "warning" | "critical" | "default" {
  const normalized = severity.toLowerCase();
  if (normalized.includes("crit")) return "critical";
  if (normalized.includes("warn")) return "warning";
  return "default";
}

export function buildRoomStatus(
  latest: Reading | undefined,
  forecastC: number | undefined,
  recommendation: { action: string; reason: string } | null | undefined,
  thresholds: Thresholds | null,
): RoomStatus | null {
  if (!latest && forecastC === undefined) return null;

  const warn = thresholds?.temp_warn_c ?? 27;
  const crit = thresholds?.temp_crit_c ?? 32;
  const temp = latest?.temperature_c;
  const projected = Math.max(temp ?? -Infinity, forecastC ?? -Infinity);

  if (projected >= crit) {
    const action = recommendation?.action || "Critical cooling response";
    return {
      kind: "critical",
      title: `Critical · ${action}`,
      detail: recommendation?.reason || "Temperature or forecast is at or above the critical limit.",
    };
  }

  if (projected >= warn) {
    const action = recommendation?.action || "Increase cooling";
    return {
      kind: "warning",
      title: `Warning · ${action}`,
      detail:
        recommendation?.reason ||
        "Forecast or current temperature is above the warning limit.",
    };
  }

  if (recommendation) {
    return {
      kind: "ok",
      title: recommendation.action,
      detail: recommendation.reason,
    };
  }

  return {
    kind: "ok",
    title: "Normal",
    detail: "Temperature and forecast are within limits.",
  };
}

export function temperatureCardHint(
  temp: number | undefined,
  warn: number,
): { text: string; warnTone: boolean } {
  if (temp === undefined) return { text: "—", warnTone: false };
  const delta = temp - warn;
  if (delta >= 0.05) {
    return {
      text: `${delta.toFixed(1)} °C above warning`,
      warnTone: true,
    };
  }
  return { text: `${(warn - temp).toFixed(1)} °C below warning`, warnTone: false };
}

export function humidityHint(humidity: number | undefined, limit: number): string {
  if (humidity === undefined) return "—";
  if (humidity >= limit) return `At or above the ${limit} % limit`;
  return `Below the ${limit} % limit`;
}

export function forecastHint(
  readings: Reading[],
  forecastC: number | undefined,
  model?: string | null,
): string {
  if (forecastC === undefined) return "—";
  const last = readings[readings.length - 1]?.temperature_c;
  if (last === undefined) return model || "—";
  const delta = forecastC - last;
  const trend =
    Math.abs(delta) < 0.05 ? "Steady" : delta > 0 ? "Rising" : "Falling";
  return model ? `${trend} · ${model}` : trend;
}

export function workloadHint(workload: number | undefined): string {
  if (workload === undefined) return "—";
  if (workload >= 80) return "Above 80 % watch level";
  if (workload >= 70) return "Watch at 80 %";
  return "Within normal range";
}

export function nodeLabel(latest: Reading | undefined): string {
  if (!latest) return "Waiting for readings";
  return `Node ${latest.node_id}`;
}

export function visibleAlerts(alerts: AlertItem[], expanded: boolean): AlertItem[] {
  if (expanded) return alerts;
  return alerts.slice(0, 3);
}

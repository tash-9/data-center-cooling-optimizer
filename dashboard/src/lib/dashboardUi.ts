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

export function humanizeAction(action: string | undefined): string {
  if (!action) return "No action";
  const labels: Record<string, string> = {
    increase_cooling: "Increase cooling",
    watch_workload: "Watch workload",
    maintain: "Keep current cooling",
  };
  return labels[action] ?? action.replace(/_/g, " ");
}

export function humanizeAlertMessage(message: string): string {
  return message
    .replace(/^\[(WARNING|CRITICAL|INFO)\]\s*/i, "")
    .replace(/\s*\(node [^)]+\)\s*$/i, "")
    .replace(/(\d+(?:\.\d+)?)C\b/g, "$1 °C");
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
  const humidityLimit = thresholds?.humidity_warn_pct ?? 70;
  const temp = latest?.temperature_c;
  const humidity = latest?.humidity_pct;

  if (temp !== undefined && temp >= crit) {
    return {
      kind: "critical",
      title: "Critical temperature",
      detail: `Room is at ${temp.toFixed(1)} °C. Increase cooling now.`,
    };
  }

  if (temp !== undefined && temp >= warn) {
    return {
      kind: "warning",
      title: "Temperature above warning",
      detail: `Room is at ${temp.toFixed(1)} °C. Warning limit is ${warn} °C.`,
    };
  }

  if (forecastC !== undefined && forecastC >= crit) {
    return {
      kind: "warning",
      title: "Forecast may reach critical",
      detail: `Now ${temp !== undefined ? `${temp.toFixed(1)} °C` : "—"}, expected ${forecastC.toFixed(1)} °C in 15 minutes.`,
    };
  }

  if (forecastC !== undefined && forecastC >= warn) {
    return {
      kind: "warning",
      title: "Forecast above warning",
      detail: `Now ${temp !== undefined ? `${temp.toFixed(1)} °C` : "—"}, expected ${forecastC.toFixed(1)} °C in 15 minutes.`,
    };
  }

  if (humidity !== undefined && humidity >= humidityLimit) {
    return {
      kind: "warning",
      title: "Humidity is high",
      detail: `Humidity is ${humidity} %. Limit is ${humidityLimit} %.`,
    };
  }

  if (recommendation?.action === "watch_workload") {
    return {
      kind: "ok",
      title: humanizeAction(recommendation.action),
      detail: recommendation.reason,
    };
  }

  return {
    kind: "ok",
    title: "Room is stable",
    detail: "Temperature, forecast, and humidity are within limits.",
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
  durationMs?: number | null,
): string {
  if (forecastC === undefined) return "—";
  const last = readings[readings.length - 1]?.temperature_c;
  if (last === undefined) return model || "—";
  const delta = forecastC - last;
  const trend =
    Math.abs(delta) < 0.05 ? "Steady" : delta > 0 ? "Rising" : "Falling";
  const timing = durationMs !== undefined && durationMs !== null ? ` · ${durationMs} ms` : "";
  return model ? `${trend} · ${model}${timing}` : `${trend}${timing}`;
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

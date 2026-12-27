import { AlertItem, Reading, Thresholds } from "../types";

export type RoomStatusKind = "ok" | "warning" | "critical";
export type FreshnessKind = "live" | "stale" | "offline" | "server";

export interface RoomStatus {
  kind: RoomStatusKind;
  title: string;
  detail: string;
}

export function formatAge(isoOrMs: string | number | null | undefined, now = Date.now()): string {
  if (isoOrMs === null || isoOrMs === undefined || isoOrMs === "") return "—";
  const then = typeof isoOrMs === "number" ? isoOrMs : new Date(isoOrMs).getTime();
  if (Number.isNaN(then)) return "—";
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return `${hours} h ago`;
}

export function freshnessKind(
  recordedAt: string | undefined,
  requestFailed: boolean,
  now = Date.now(),
): FreshnessKind {
  if (requestFailed) return "server";
  if (!recordedAt) return "offline";
  const ageMs = now - new Date(recordedAt).getTime();
  if (Number.isNaN(ageMs) || ageMs > 120_000) return "offline";
  if (ageMs > 30_000) return "stale";
  return "live";
}

export function freshnessLabel(kind: FreshnessKind, recordedAt: string | undefined, now = Date.now()): string {
  if (kind === "server") {
    return recordedAt
      ? `Server not reachable, showing data from ${formatAge(recordedAt, now)}`
      : "Server not reachable";
  }
  if (kind === "offline" && !recordedAt) return "No reading yet";
  if (kind === "offline") return `Edge offline · last reading ${formatAge(recordedAt, now)}`;
  if (kind === "stale") return `Stale · last reading ${formatAge(recordedAt, now)}`;
  return `Live · last reading ${formatAge(recordedAt, now)}`;
}

export function formatAlertWhen(iso: string, now = Date.now()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const stamp = date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${stamp} · ${formatAge(iso, now)}`;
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
    urgent: "Urgent",
    increase_cooling: "Increase cooling",
    act_early: "Act early",
    reduce_humidity: "Reduce humidity",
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
  openAlerts: AlertItem[] = [],
  roomSeverity?: string,
): RoomStatus | null {
  if (!latest && forecastC === undefined) return null;

  const warn = thresholds?.temp_warn_c ?? 27;
  const crit = thresholds?.temp_crit_c ?? 32;
  const humidityLimit = thresholds?.humidity_warn_pct ?? 70;
  const temp = latest?.temperature_c;
  const humidity = latest?.humidity_pct;
  const unresolved = openAlerts.filter((alert) => (alert.status || "raised") !== "resolved");
  const criticalAlert = unresolved.find((alert) => alert.severity.toLowerCase().includes("crit"));
  const warningAlert = unresolved.find((alert) => alert.severity.toLowerCase().includes("warn"));

  if (criticalAlert || roomSeverity === "critical" || (temp !== undefined && temp >= crit)) {
    return {
      kind: "critical",
      title: "Critical temperature",
      detail: criticalAlert
        ? humanizeAlertMessage(criticalAlert.message)
        : `Room is at ${temp !== undefined ? `${temp.toFixed(1)} °C` : "—"}. Increase cooling now.`,
    };
  }

  if (warningAlert || roomSeverity === "warning" || (temp !== undefined && temp >= warn)) {
    return {
      kind: "warning",
      title: warningAlert?.kind === "humidity" || (humidity !== undefined && humidity >= humidityLimit)
        ? "Humidity is high"
        : "Temperature above warning",
      detail: warningAlert
        ? humanizeAlertMessage(warningAlert.message)
        : `Room is at ${temp !== undefined ? `${temp.toFixed(1)} °C` : "—"}. Warning limit is ${warn} °C.`,
    };
  }

  if (humidity !== undefined && humidity >= humidityLimit) {
    return {
      kind: "warning",
      title: "Humidity is high",
      detail: `Humidity is ${humidity} %. Limit is ${humidityLimit} %.`,
    };
  }

  if (recommendation?.action === "act_early" || recommendation?.action === "watch_workload") {
    return {
      kind: recommendation.action === "act_early" ? "warning" : "ok",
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
  const trend = Math.abs(delta) < 0.05 ? "Steady" : delta > 0 ? "Rising" : "Falling";
  const timing = durationMs !== undefined && durationMs !== null ? ` · ${durationMs} ms` : "";
  return model ? `${trend} · ${model}${timing}` : `${trend}${timing}`;
}

export function workloadHint(workload: number | undefined): string {
  if (workload === undefined) return "—";
  if (workload >= 80) return "Above 80 % watch level";
  if (workload >= 70) return "Watch at 80 %";
  return "Within normal range";
}

export function visibleAlerts(alerts: AlertItem[], expanded: boolean): AlertItem[] {
  const unresolved = alerts.filter((alert) => (alert.status || "raised") !== "resolved");
  const resolved = alerts.filter((alert) => alert.status === "resolved");
  const ordered = [...unresolved, ...resolved];
  if (expanded) return ordered;
  return ordered.slice(0, 4);
}

export function parseThresholdDraft(draft: {
  temp_warn_c: string;
  temp_crit_c: string;
  humidity_warn_pct: string;
}): { ok: true; value: Thresholds } | { ok: false; error: string } {
  const warn = Number(draft.temp_warn_c);
  const crit = Number(draft.temp_crit_c);
  const humidity = Number(draft.humidity_warn_pct);
  if (![warn, crit, humidity].every((value) => Number.isFinite(value) && value > 0)) {
    return { ok: false, error: "Enter positive numbers for every limit." };
  }
  if (warn < 10 || warn > 60 || crit < 10 || crit > 60) {
    return { ok: false, error: "Temperature limits must be between 10 and 60 °C." };
  }
  if (warn >= crit) return { ok: false, error: "Warning must stay below critical." };
  if (humidity < 1 || humidity > 100) return { ok: false, error: "Humidity limit must be between 1 and 100 %." };
  return { ok: true, value: { temp_warn_c: warn, temp_crit_c: crit, humidity_warn_pct: humidity } };
}

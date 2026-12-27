import { ReportResponse } from "../types";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function formatWhen(value: string | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function cleanAlertMessage(message: string): string {
  return message
    .replace(/^\[(WARNING|CRITICAL|INFO)\]\s*/i, "")
    .replace(/\s*\(node [^)]+\)\s*$/i, "")
    .replace(/(\d+(?:\.\d+)?)C\b/g, "$1 °C");
}

function humanizeAction(action: string | undefined): string {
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

export function readableReportSummary(report: ReportResponse | null): string {
  if (!report) return "No report yet.";
  if (report.summary && !report.summary.includes("min_c:")) return report.summary;

  const body = asRecord(report.body);
  const temperature = asRecord(body?.temperature);
  const count = typeof body?.reading_count === "number" ? body.reading_count : null;
  const alerts = Array.isArray(body?.alerts) ? body.alerts.length : null;
  if (count !== null && temperature) {
    return `${count} readings. Temperature ranged from ${temperature.min_c} °C to ${temperature.max_c} °C, average ${temperature.avg_c} °C. ${alerts ?? 0} recent alerts.`;
  }
  return report.summary || "No report yet.";
}

export function buildReadableReport(payload: ReportResponse): string {
  if (payload.text && payload.text.includes("\n") && payload.text.includes("Temperature")) {
    return payload.text;
  }

  const body = asRecord(payload.body);
  const temperature = asRecord(body?.temperature);
  const prediction = asRecord(body?.latest_prediction);
  const recommendation = asRecord(body?.latest_recommendation);
  const comparison = asRecord(body?.forecast_comparison);
  const methods = asRecord(comparison?.methods);
  const alerts = Array.isArray(body?.alerts) ? body.alerts : [];

  const lines = [
    payload.title || "Data Center Cooling Report",
    typeof body?.node_id === "string" && body.node_id ? `Node ${body.node_id}` : "All rooms",
    `Generated: ${formatWhen(payload.generated_at)}`,
    `Period: ${formatWhen(payload.period_start)} to ${formatWhen(payload.period_end)}`,
    "",
    "Summary",
    readableReportSummary(payload),
    "",
    "Temperature",
  ];

  if (temperature) {
    lines.push(`Lowest: ${temperature.min_c} °C`);
    lines.push(`Highest: ${temperature.max_c} °C`);
    lines.push(`Average: ${temperature.avg_c} °C`);
  } else {
    lines.push("No temperature readings in this period.");
  }

  lines.push("", "Latest forecast");
  if (prediction && typeof prediction.predicted_temp_c === "number") {
    lines.push(
      `${prediction.predicted_temp_c} °C in 15 minutes (${String(prediction.model_name ?? "model")})`,
    );
  } else {
    lines.push("No forecast yet.");
  }

  const energy = asRecord(body?.energy);
  lines.push("", "Estimated energy");
  if (energy && typeof energy.estimated_kwh === "number") {
    lines.push(String(energy.label ?? "Estimated cooling energy from the simulation, not a meter reading."));
    lines.push(`Estimated cooling energy: ${energy.estimated_kwh} kWh from ${String(energy.reading_count ?? 0)} readings.`);
  } else {
    lines.push("Estimated energy is not available.");
  }

  lines.push("", "Forecast comparison");
  const last = asRecord(methods?.repeat_last_reading);
  const linear = asRecord(methods?.linear);
  const forest = asRecord(methods?.forest);
  if (last && linear && forest) {
    lines.push(
      `Time-split test data, ${String(comparison?.horizon_minutes ?? 15)} minute horizon, ${String(linear.samples ?? "")} samples.`,
    );
    lines.push(`Repeat last reading: MAE ${String(last.mae)} °C, RMSE ${String(last.rmse)} °C`);
    lines.push(`Linear: MAE ${String(linear.mae)} °C, RMSE ${String(linear.rmse)} °C`);
    lines.push(`Random Forest: MAE ${String(forest.mae)} °C, RMSE ${String(forest.rmse)} °C`);
  } else {
    lines.push("Forecast comparison is not available.");
  }

  lines.push("", "Cooling recommendation");
  if (recommendation) {
    lines.push(humanizeAction(typeof recommendation.action === "string" ? recommendation.action : undefined));
    if (typeof recommendation.reason === "string") lines.push(recommendation.reason);
  } else {
    lines.push("No recommendation yet.");
  }

  lines.push("", "Recent alerts");
  if (!alerts.length) {
    lines.push("No alerts.");
  } else {
    for (const item of alerts) {
      const alert = asRecord(item);
      if (!alert) continue;
      lines.push(
        `- ${String(alert.severity ?? "alert")} · ${String(alert.status ?? "raised")}: ${cleanAlertMessage(String(alert.message ?? ""))}`,
      );
    }
  }

  lines.push("", "This report is from the cooling simulation.");
  return lines.join("\n");
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

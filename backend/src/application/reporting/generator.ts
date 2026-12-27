import { AlertService } from "../alert/service";
import { MonitoringService } from "../monitoring/service";
import { PredictionModule } from "../prediction/service";
import { RecommendationService } from "../recommendation/service";
import { Report } from "../../domain/models";
import { ReportBuilder } from "./builder";
import { ForecastComparer, ForecastComparison } from "./comparison";
import { ReportGroup, ReportLeaf, temperatureTree } from "./composite";

interface ReportData {
  start: Date;
  end: Date;
  nodeId: string;
  stats: { count: number; min: number; max: number; avg: number } | null;
  readings: ReturnType<MonitoringService["recent"]>;
  alerts: ReturnType<AlertService["recent"]>;
  tree: ReportGroup;
  prediction: ReturnType<PredictionModule["latest"]>;
  recommendation: ReturnType<RecommendationService["latest"]>;
  comparison: ForecastComparison | null;
  energy: {
    estimated: true;
    label: string;
    interval_seconds: number;
    estimated_kwh: number;
    reading_count: number;
  };
}

function formatWhen(value: Date): string {
  return value.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

function estimateEnergy(readings: Array<{ temperatureC: number; workloadPct: number }>): ReportData["energy"] {
  const intervalSeconds = 10;
  const hours = intervalSeconds / 3600;
  let kwh = 0;
  for (const reading of readings) {
    const coolingKw = 1.6 + Math.max(0, reading.temperatureC - 24) * 0.12 + (reading.workloadPct / 100) * 0.4;
    kwh += coolingKw * hours;
  }
  return {
    estimated: true,
    label: "Estimated cooling energy from the simulation, not a meter reading.",
    interval_seconds: intervalSeconds,
    estimated_kwh: Number(kwh.toFixed(3)),
    reading_count: readings.length,
  };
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

function cleanAlertMessage(message: string): string {
  return message
    .replace(/^\[(WARNING|CRITICAL|INFO)\]\s*/i, "")
    .replace(/\s*\(node [^)]+\)\s*$/i, "")
    .replace(/(\d+(?:\.\d+)?)C\b/g, "$1 °C");
}

export abstract class ReportGenerator {
  constructor(
    protected readonly monitoring: MonitoringService,
    protected readonly prediction: PredictionModule,
    protected readonly recommendation: RecommendationService,
    protected readonly alerts: AlertService,
    protected readonly comparer: ForecastComparer,
  ) {}

  async generate(hours = 1, nodeId = ""): Promise<Report> {
    const data = await this.load(hours, nodeId);
    const summary = this.summarize(data);
    return this.render(data, summary);
  }

  protected async load(hours: number, nodeId = ""): Promise<ReportData> {
    const end = new Date();
    const start = new Date(end.getTime() - hours * 3600_000);
    const selected = nodeId.trim();
    const stats = this.monitoring.statsSince(hours, selected || undefined);
    const readings = this.monitoring.recentSince(hours, selected || undefined, 3000);
    const alerts = this.alerts
      .recent(200, selected || undefined)
      .filter((alert) => alert.updatedAt >= start && alert.updatedAt <= end);
    const tree = new ReportGroup(selected || "all-rooms")
      .add(temperatureTree(stats ? [stats.min, stats.max, stats.avg] : readings.map((item) => item.temperatureC)))
      .add(new ReportGroup("alerts").add(new ReportLeaf("count", String(alerts.length))));
    return {
      start,
      end,
      nodeId: selected,
      stats,
      readings,
      alerts,
      tree,
      prediction: this.prediction.latest(),
      recommendation: this.recommendation.latest(),
      comparison: await this.comparer.load(),
      energy: estimateEnergy(readings),
    };
  }

  protected summarize(data: ReportData): string {
    const stats = data.stats;
    if (!stats) {
      return `No readings in this period. ${data.alerts.length} recent alerts.`;
    }
    const readingLabel = stats.count === 1 ? "reading" : "readings";
    const alertLabel = data.alerts.length === 1 ? "alert" : "alerts";
    return `${stats.count} ${readingLabel}. Temperature ranged from ${stats.min.toFixed(1)} °C to ${stats.max.toFixed(1)} °C, average ${stats.avg.toFixed(1)} °C. ${data.alerts.length} recent ${alertLabel}.`;
  }

  protected abstract render(data: ReportData, summary: string): Report;

  protected body(data: ReportData): Record<string, unknown> {
    const stats = data.stats;
    return {
      reading_count: stats?.count ?? 0,
      node_id: data.nodeId || null,
      tree: data.tree.summarize(),
      tree_items: data.tree.itemCount(),
      temperature: stats
        ? {
            min_c: Number(stats.min.toFixed(2)),
            max_c: Number(stats.max.toFixed(2)),
            avg_c: Number(stats.avg.toFixed(2)),
          }
        : null,
      latest_prediction: data.prediction
        ? {
            predicted_temp_c: data.prediction.predictedTempC,
            model_name: data.prediction.modelName,
            duration_ms: data.prediction.durationMs,
          }
        : null,
      latest_recommendation: data.recommendation
        ? { action: data.recommendation.action, reason: data.recommendation.reason }
        : null,
      alerts: data.alerts.map((alert) => ({
        severity: alert.severity,
        message: alert.message,
        status: alert.status,
      })),
      forecast_comparison: data.comparison,
      energy: data.energy,
    };
  }

  protected readableText(data: ReportData, summary: string): string {
    const stats = data.stats;
    const lines = [
      "Data Center Cooling Report",
      data.nodeId ? `Node ${data.nodeId}` : "All rooms",
      `Generated: ${formatWhen(data.end)}`,
      `Period: ${formatWhen(data.start)} to ${formatWhen(data.end)}`,
      "",
      "Summary",
      summary,
      "",
      "Temperature",
    ];

    if (stats) {
      lines.push(`Lowest: ${stats.min.toFixed(1)} °C`);
      lines.push(`Highest: ${stats.max.toFixed(1)} °C`);
      lines.push(`Average: ${stats.avg.toFixed(1)} °C`);
    } else {
      lines.push("No temperature readings in this period.");
    }

    lines.push("", "Latest forecast");
    if (data.prediction) {
      lines.push(
        `${data.prediction.predictedTempC.toFixed(1)} °C in 15 minutes (${data.prediction.modelName})`,
      );
    } else {
      lines.push("No forecast yet.");
    }

    lines.push("", "Estimated energy");
    lines.push(data.energy.label);
    lines.push(
      `Estimated cooling energy: ${data.energy.estimated_kwh.toFixed(3)} kWh from ${data.energy.reading_count} readings.`,
    );

    lines.push("", "Forecast comparison");
    if (data.comparison) {
      const methods = data.comparison.methods;
      lines.push(
        `Time-split test data, ${data.comparison.horizon_minutes} minute horizon, ${methods.linear.samples} samples.`,
      );
      lines.push(
        `Repeat last reading: MAE ${methods.repeat_last_reading.mae.toFixed(3)} °C, RMSE ${methods.repeat_last_reading.rmse.toFixed(3)} °C`,
      );
      lines.push(`Linear: MAE ${methods.linear.mae.toFixed(3)} °C, RMSE ${methods.linear.rmse.toFixed(3)} °C`);
      lines.push(
        `Random Forest: MAE ${methods.forest.mae.toFixed(3)} °C, RMSE ${methods.forest.rmse.toFixed(3)} °C`,
      );
    } else {
      lines.push("Forecast comparison is not available.");
    }

    lines.push("", "Cooling recommendation");
    if (data.recommendation) {
      lines.push(humanizeAction(data.recommendation.action));
      lines.push(data.recommendation.reason);
    } else {
      lines.push("No recommendation yet.");
    }

    lines.push("", "Recent alerts");
    if (!data.alerts.length) {
      lines.push("No alerts.");
    } else {
      for (const alert of data.alerts) {
        const status = alert.status || "raised";
        lines.push(`- ${alert.severity} · ${status}: ${cleanAlertMessage(alert.message)}`);
      }
    }

    lines.push("", "This report is from the cooling simulation.");
    return lines.join("\n");
  }
}

export class JsonReportGenerator extends ReportGenerator {
  protected render(data: ReportData, summary: string): Report {
    return new ReportBuilder()
      .setTitle(data.nodeId ? `Cooling report for ${data.nodeId}` : "Cooling report for all rooms")
      .setPeriod(data.start, data.end)
      .addChart("temperature")
      .addChart("humidity")
      .addSummary(summary)
      .setFormat("json")
      .setBody(this.body(data))
      .build();
  }
}

export class TextReportGenerator extends ReportGenerator {
  protected render(data: ReportData, summary: string): Report {
    const body = this.body(data);
    body.text = this.readableText(data, summary);
    return new ReportBuilder()
      .setTitle(data.nodeId ? `Cooling report for ${data.nodeId}` : "Cooling report for all rooms")
      .setPeriod(data.start, data.end)
      .addChart("temperature")
      .addChart("humidity")
      .addSummary(summary)
      .setFormat("text")
      .setBody(body)
      .build();
  }
}

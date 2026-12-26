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
  readings: ReturnType<MonitoringService["recent"]>;
  alerts: ReturnType<AlertService["recent"]>;
  tree: ReportGroup;
  prediction: ReturnType<PredictionModule["latest"]>;
  recommendation: ReturnType<RecommendationService["latest"]>;
  comparison: ForecastComparison | null;
}

function temperatureStats(values: number[]): { min: number; max: number; avg: number } | null {
  if (!values.length) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
  return { min, max, avg };
}

function formatWhen(value: Date): string {
  return value.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

function humanizeAction(action: string | undefined): string {
  if (!action) return "No action";
  const labels: Record<string, string> = {
    increase_cooling: "Increase cooling",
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

  async generate(hours = 1): Promise<Report> {
    const data = await this.load(hours);
    const summary = this.summarize(data);
    return this.render(data, summary);
  }

  protected async load(hours: number): Promise<ReportData> {
    const end = new Date();
    const start = new Date(end.getTime() - hours * 3600_000);
    const readings = this.monitoring.recentSince(hours, undefined, 3000);
    const alerts = this.alerts
      .recent(200)
      .filter((alert) => alert.updatedAt >= start && alert.updatedAt <= end);
    const tree = new ReportGroup("room")
      .add(temperatureTree(readings.map((item) => item.temperatureC)))
      .add(new ReportGroup("alerts").add(new ReportLeaf("count", String(alerts.length))));
    return {
      start,
      end,
      readings,
      alerts,
      tree,
      prediction: this.prediction.latest(),
      recommendation: this.recommendation.latest(),
      comparison: await this.comparer.load(),
    };
  }

  protected summarize(data: ReportData): string {
    const stats = temperatureStats(data.readings.map((item) => item.temperatureC));
    if (!stats) {
      return `No readings in this period. ${data.alerts.length} recent alerts.`;
    }
    const readingLabel = data.readings.length === 1 ? "reading" : "readings";
    const alertLabel = data.alerts.length === 1 ? "alert" : "alerts";
    return `${data.readings.length} ${readingLabel}. Temperature ranged from ${stats.min.toFixed(1)} °C to ${stats.max.toFixed(1)} °C, average ${stats.avg.toFixed(1)} °C. ${data.alerts.length} recent ${alertLabel}.`;
  }

  protected abstract render(data: ReportData, summary: string): Report;

  protected body(data: ReportData): Record<string, unknown> {
    const stats = temperatureStats(data.readings.map((item) => item.temperatureC));
    return {
      reading_count: data.readings.length,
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
    };
  }

  protected readableText(data: ReportData, summary: string): string {
    const stats = temperatureStats(data.readings.map((item) => item.temperatureC));
    const lines = [
      "Data Center Cooling Report",
      "Room 1",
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

    lines.push("", "Forecast comparison");
    if (data.comparison) {
      const methods = data.comparison.methods;
      lines.push(
        `Same held-out test data, ${data.comparison.horizon_minutes} minute horizon, ${methods.linear.samples} samples.`,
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
      .setPeriod(data.start, data.end)
      .addChart("temperature")
      .addChart("humidity")
      .addSummary(summary)
      .setFormat("text")
      .setBody(body)
      .build();
  }
}

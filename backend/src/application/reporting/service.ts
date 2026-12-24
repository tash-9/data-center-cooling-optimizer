import { Report } from "../../domain/models";
import { AlertService } from "../alert/service";
import { MonitoringService } from "../monitoring/service";
import { PredictionModule } from "../prediction/service";
import { RecommendationService } from "../recommendation/service";
import { ReportBuilder } from "./builder";

export class ReportingService {
  constructor(
    private readonly monitoring: MonitoringService,
    private readonly prediction: PredictionModule,
    private readonly recommendation: RecommendationService,
    private readonly alerts: AlertService,
  ) {}

  buildReport(hours = 1, fmt = "json"): Report {
    const end = new Date();
    const start = new Date(end.getTime() - hours * 3600 * 1000);
    const readings = this.monitoring.recent(200);
    const latestPrediction = this.prediction.latest();
    const latestRecommendation = this.recommendation.latest();
    const alerts = this.alerts.recent(20);
    const avgTemp = readings.length
      ? Math.round((readings.reduce((sum, item) => sum + item.temperatureC, 0) / readings.length) * 100) / 100
      : 0;
    const summary = `${readings.length} readings, average temperature ${avgTemp}C, ${alerts.length} recent alerts.`;
    const body = {
      reading_count: readings.length,
      average_temperature_c: avgTemp,
      latest_prediction: latestPrediction
        ? { predicted_temp_c: latestPrediction.predictedTempC, model_name: latestPrediction.modelName }
        : null,
      latest_recommendation: latestRecommendation
        ? { action: latestRecommendation.action, reason: latestRecommendation.reason }
        : null,
      alerts: alerts.map((alert) => ({ severity: alert.severity, message: alert.message })),
    };
    return new ReportBuilder()
      .setPeriod(start, end)
      .addChart("temperature")
      .addChart("humidity")
      .addSummary(summary)
      .setFormat(fmt)
      .setBody(body)
      .build();
  }
}

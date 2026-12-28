import { metrics } from "../core/observe";
import { Alert, Anomaly, Prediction, Recommendation, SensorReading } from "../domain/models";
import { AlertService } from "./alert/service";
import { AnomalyDetectionService, primaryAnomaly } from "./anomaly_detection/service";
import { MonitoringService } from "./monitoring/service";
import { PredictionModule } from "./prediction/service";
import { RecommendationService } from "./recommendation/service";

export interface IngestResult {
  stored: boolean;
  duplicate: boolean;
  prediction: Prediction | null;
  anomaly: Anomaly | null;
  anomalies: Anomaly[];
  recommendation: Recommendation | null;
  alert: Alert | null;
}

export class ReadingPipelineFacade {
  constructor(
    private readonly monitoring: MonitoringService,
    private readonly prediction: PredictionModule,
    private readonly anomaly: AnomalyDetectionService,
    private readonly recommendation: RecommendationService,
    private readonly alerts: AlertService,
  ) {}

  store(reading: SensorReading): { stored: boolean; duplicate: boolean; late: boolean } {
    const latestByTime = this.monitoring.recent(1, reading.nodeId)[0];
    const stored = this.monitoring.ingest(reading);
    if (!stored) return { stored: false, duplicate: true, late: false };
    metrics.readings_total += 1;
    const late = Boolean(latestByTime && reading.recordedAt.getTime() < latestByTime.recordedAt.getTime());
    return { stored: true, duplicate: false, late };
  }

  async ingest(reading: SensorReading): Promise<IngestResult> {
    const saved = this.store(reading);
    if (saved.duplicate) {
      return {
        stored: false,
        duplicate: true,
        prediction: null,
        anomaly: null,
        anomalies: [],
        recommendation: null,
        alert: null,
      };
    }
    if (saved.late) {
      return {
        stored: true,
        duplicate: false,
        prediction: null,
        anomaly: null,
        anomalies: [],
        recommendation: null,
        alert: null,
      };
    }
    return this.ingestStored(reading);
  }

  async ingestStored(reading: SensorReading): Promise<IngestResult> {
    const history = this.monitoring.temperatures(reading.nodeId);
    const prediction = await this.prediction.forecast(reading, history);
    metrics.predictions_total += 1;
    metrics.prediction_duration_ms_sum += prediction.durationMs;
    if (prediction.modelName === "fallback") metrics.fallback_total += 1;
    const nodeHistory = this.monitoring.recent(500, reading.nodeId);
    const anomalies = this.anomaly.inspect(reading, prediction, nodeHistory);
    const anomaly = primaryAnomaly(anomalies);
    const recommendation = this.recommendation.suggest(reading, prediction, anomalies);
    const alert = this.alerts.handle(reading, anomalies);
    return { stored: true, duplicate: false, prediction, anomaly, anomalies, recommendation, alert };
  }
}

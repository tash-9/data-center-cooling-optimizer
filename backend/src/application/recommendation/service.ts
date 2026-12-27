import { ReadingRepository, RecommendationRepository, ThresholdRepository } from "../../data_access/interfaces";
import {
  Anomaly,
  Prediction,
  Recommendation,
  RecommendationDecision,
  SensorReading,
} from "../../domain/models";
import { hasSuddenRise } from "../anomaly_detection/service";

export class RecommendationService {
  constructor(
    private readonly recommendations: RecommendationRepository,
    private readonly thresholds: ThresholdRepository,
    private readonly readings: ReadingRepository,
  ) {}

  suggest(reading: SensorReading, prediction: Prediction, anomalies: Anomaly[] | Anomaly | null): Recommendation {
    const limits = this.thresholds.get();
    const found = Array.isArray(anomalies) ? anomalies : anomalies ? [anomalies] : [];
    const current = reading.temperatureC;
    const forecast = prediction.predictedTempC;
    let action = "maintain";
    let reason = "Temperature and the 15-minute forecast are within limits. Keep the current cooling level.";

    if (current >= limits.tempCritC) {
      action = "urgent";
      reason = "Current temperature is above the critical limit. Act urgently.";
    } else if (current >= limits.tempWarnC && forecast >= limits.tempCritC) {
      action = "urgent";
      reason = "Current temperature is above warning and the 15-minute forecast is above critical. Act urgently.";
    } else if (current >= limits.tempWarnC) {
      action = "increase_cooling";
      reason = "Current temperature is above the warning limit. Increase cooling.";
    } else if (forecast >= limits.tempWarnC) {
      action = "act_early";
      reason = "Current temperature is normal, but the 15-minute forecast is above a limit. Act early.";
    } else if (hasSuddenRise(found)) {
      action = "act_early";
      reason = "A sudden temperature rise was detected. Act early.";
    } else if (reading.humidityPct >= limits.humidityWarnPct) {
      action = "reduce_humidity";
      reason = "Humidity is above the warning limit. Reduce humidity.";
    } else if (reading.workloadPct >= 80) {
      action = "watch_workload";
      reason = "High workload may raise temperature soon. Keep cooling ready.";
    }

    const recommendation: Recommendation = {
      readingId: reading.readingId,
      action,
      reason,
      createdAt: new Date(),
    };
    this.recommendations.save(recommendation);
    return recommendation;
  }

  latest(): Recommendation | null {
    return this.recommendations.latest();
  }

  forReading(readingId: string): Recommendation | null {
    return this.recommendations.forReading(readingId);
  }

  decisionFor(readingId: string): RecommendationDecision | null {
    return this.recommendations.decisionFor(readingId);
  }

  decisionForNodeAction(nodeId: string, action: string): RecommendationDecision | null {
    return this.recommendations.decisionForNodeAction(nodeId, action);
  }

  decide(
    readingId: string,
    nodeId: string,
    decision: "accepted" | "declined",
    username: string,
  ): RecommendationDecision {
    const recommendation = this.recommendations.forReading(readingId);
    if (!recommendation) throw new Error("recommendation not found");
    const reading = this.readings.get(nodeId, readingId);
    if (!reading) throw new Error("node_id does not match the reading");
    const existing = this.recommendations.decisionFor(readingId);
    if (existing) throw new Error("recommendation already decided");
    const record: RecommendationDecision = {
      readingId,
      nodeId,
      action: recommendation.action,
      decision,
      username,
      createdAt: new Date(),
    };
    this.recommendations.saveDecision(record);
    return record;
  }
}

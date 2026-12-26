import {
  Alert,
  Anomaly,
  Prediction,
  Recommendation,
  RecommendationDecision,
  SensorReading,
  Thresholds,
  User,
} from "../domain/models";

export interface ReadingRepository {
  save(reading: SensorReading): boolean;
  latest(limit?: number): SensorReading[];
  latestForNode(nodeId: string, limit?: number): SensorReading[];
  latestSince(since: Date, nodeId?: string, limit?: number): SensorReading[];
  newest(nodeId?: string): SensorReading | null;
  listNodeIds(): string[];
  count(): number;
}

export interface PredictionRepository {
  save(prediction: Prediction): void;
  latest(): Prediction | null;
  forReading(readingId: string): Prediction | null;
}

export interface AnomalyRepository {
  save(anomaly: Anomaly): void;
  latest(limit?: number): Anomaly[];
}

export interface RecommendationRepository {
  save(recommendation: Recommendation): void;
  latest(): Recommendation | null;
  forReading(readingId: string): Recommendation | null;
  saveDecision(decision: RecommendationDecision): void;
  decisionFor(readingId: string): RecommendationDecision | null;
}

export interface AlertRepository {
  save(alert: Alert): void;
  latest(limit?: number): Alert[];
  get(alertId: string): Alert | null;
  update(alert: Alert): void;
  findOpen(nodeId: string, kind: string): Alert | null;
  openForNode(nodeId: string): Alert[];
}

export interface ThresholdRepository {
  get(): Thresholds;
  save(thresholds: Thresholds): void;
}

export interface UserRepository {
  find(username: string): User | null;
  save(user: User): void;
}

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
  get(nodeId: string, readingId: string): SensorReading | null;
  latest(limit?: number): SensorReading[];
  latestForNode(nodeId: string, limit?: number): SensorReading[];
  latestSince(since: Date, nodeId?: string, limit?: number): SensorReading[];
  newest(nodeId?: string): SensorReading | null;
  statsSince(since: Date, nodeId?: string): { count: number; min: number; max: number; avg: number } | null;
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
  decisionForNodeAction(nodeId: string, action: string): RecommendationDecision | null;
}

export interface AlertRepository {
  save(alert: Alert): void;
  latest(limit?: number, nodeId?: string): Alert[];
  get(alertId: string): Alert | null;
  update(alert: Alert): void;
  findOpen(nodeId: string, kind: string): Alert | null;
  openForNode(nodeId: string): Alert[];
  openCount(nodeId?: string): number;
}

export interface ThresholdRepository {
  get(): Thresholds;
  save(thresholds: Thresholds): void;
  pushUndo(previous: Thresholds, username: string): void;
  popUndo(): Thresholds | null;
}

export interface UserRepository {
  find(username: string): User | null;
  save(user: User): void;
}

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
import {
  AlertRepository,
  AnomalyRepository,
  PredictionRepository,
  ReadingRepository,
  RecommendationRepository,
  ThresholdRepository,
  UserRepository,
} from "./interfaces";

export class InMemoryReadingRepository implements ReadingRepository {
  private readonly rows = new Map<string, SensorReading>();
  private readonly order: string[] = [];

  save(reading: SensorReading): boolean {
    if (this.rows.has(reading.readingId)) return false;
    this.rows.set(reading.readingId, { ...reading, receivedAt: reading.receivedAt ?? new Date() });
    this.order.push(reading.readingId);
    return true;
  }

  latest(limit = 50): SensorReading[] {
    return this.byRecordedAt().slice(-limit);
  }

  latestForNode(nodeId: string, limit = 50): SensorReading[] {
    return this.byRecordedAt()
      .filter((reading) => reading.nodeId === nodeId)
      .slice(-limit);
  }

  latestSince(since: Date, nodeId?: string, limit = 500): SensorReading[] {
    return this.byRecordedAt()
      .filter((reading) => reading.recordedAt >= since && (!nodeId || reading.nodeId === nodeId))
      .slice(-limit);
  }

  newest(nodeId?: string): SensorReading | null {
    for (let index = this.order.length - 1; index >= 0; index -= 1) {
      const reading = this.rows.get(this.order[index])!;
      if (!nodeId || reading.nodeId === nodeId) return reading;
    }
    return null;
  }

  listNodeIds(): string[] {
    return [...new Set(this.order.map((id) => this.rows.get(id)!.nodeId))];
  }

  count(): number {
    return this.rows.size;
  }

  private byRecordedAt(): SensorReading[] {
    return this.order
      .map((id) => this.rows.get(id)!)
      .sort((left, right) => left.recordedAt.getTime() - right.recordedAt.getTime());
  }
}

export class InMemoryPredictionRepository implements PredictionRepository {
  private readonly rows: Prediction[] = [];
  save(prediction: Prediction): void {
    this.rows.push(prediction);
  }
  latest(): Prediction | null {
    return this.rows.at(-1) ?? null;
  }
  forReading(readingId: string): Prediction | null {
    return [...this.rows].reverse().find((row) => row.readingId === readingId) ?? null;
  }
}

export class InMemoryAnomalyRepository implements AnomalyRepository {
  private readonly rows: Anomaly[] = [];
  save(anomaly: Anomaly): void {
    this.rows.push(anomaly);
  }
  latest(limit = 50): Anomaly[] {
    return this.rows.slice(-limit);
  }
}

export class InMemoryRecommendationRepository implements RecommendationRepository {
  private readonly rows: Recommendation[] = [];
  save(recommendation: Recommendation): void {
    this.rows.push(recommendation);
  }
  latest(): Recommendation | null {
    return this.rows.at(-1) ?? null;
  }
  forReading(readingId: string): Recommendation | null {
    return [...this.rows].reverse().find((row) => row.readingId === readingId) ?? null;
  }
  saveDecision(decision: RecommendationDecision): void {
    this.decisions = this.decisions.filter((row) => row.readingId !== decision.readingId);
    this.decisions.push(decision);
  }
  decisionFor(readingId: string): RecommendationDecision | null {
    return this.decisions.find((row) => row.readingId === readingId) ?? null;
  }
  private decisions: RecommendationDecision[] = [];
}

export class InMemoryAlertRepository implements AlertRepository {
  private rows: Alert[] = [];
  save(alert: Alert): void {
    this.rows.push(alert);
  }
  latest(limit = 50): Alert[] {
    return [...this.rows]
      .sort((left, right) => {
        const leftOpen = left.status === "resolved" ? 1 : 0;
        const rightOpen = right.status === "resolved" ? 1 : 0;
        if (leftOpen !== rightOpen) return leftOpen - rightOpen;
        return right.updatedAt.getTime() - left.updatedAt.getTime();
      })
      .slice(0, limit);
  }
  get(alertId: string): Alert | null {
    return this.rows.find((alert) => alert.alertId === alertId) ?? null;
  }
  update(alert: Alert): void {
    const index = this.rows.findIndex((row) => row.alertId === alert.alertId);
    if (index < 0) throw new Error(alert.alertId);
    this.rows[index] = alert;
  }
  findOpen(nodeId: string, kind: string): Alert | null {
    return (
      [...this.rows]
        .reverse()
        .find((alert) => alert.nodeId === nodeId && alert.kind === kind && alert.status !== "resolved") ?? null
    );
  }
  openForNode(nodeId: string): Alert[] {
    return this.rows.filter((alert) => alert.nodeId === nodeId && alert.status !== "resolved");
  }
}

export class InMemoryThresholdRepository implements ThresholdRepository {
  constructor(private thresholds: Thresholds = { tempWarnC: 27, tempCritC: 32, humidityWarnPct: 70 }) {}
  get(): Thresholds {
    return this.thresholds;
  }
  save(thresholds: Thresholds): void {
    this.thresholds = thresholds;
  }
}

export class InMemoryUserRepository implements UserRepository {
  private readonly users = new Map<string, User>();
  find(username: string): User | null {
    return this.users.get(username) ?? null;
  }
  save(user: User): void {
    this.users.set(user.username, user);
  }
}


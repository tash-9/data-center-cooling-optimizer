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
import { SqliteDatabase } from "../database/connection";
import {
  AlertRepository,
  AnomalyRepository,
  PredictionRepository,
  ReadingRepository,
  RecommendationRepository,
  ThresholdRepository,
  UserRepository,
} from "./interfaces";

function parseDate(value: string): Date {
  return new Date(value);
}

function toReading(row: Record<string, string | number>): SensorReading {
  return {
    readingId: String(row.reading_id),
    nodeId: String(row.node_id),
    temperatureC: Number(row.temperature_c),
    humidityPct: Number(row.humidity_pct),
    workloadPct: Number(row.workload_pct),
    recordedAt: parseDate(String(row.recorded_at)),
    receivedAt: parseDate(String(row.received_at || row.recorded_at)),
  };
}

function receivedAtIso(reading: SensorReading): string {
  return (reading.receivedAt ?? new Date()).toISOString();
}

export class SqliteReadingRepository implements ReadingRepository {
  constructor(private readonly db: SqliteDatabase) {}

  save(reading: SensorReading): boolean {
    const result = this.db.conn
      .prepare(
        `INSERT OR IGNORE INTO readings
         (reading_id, node_id, temperature_c, humidity_pct, workload_pct, recorded_at, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        reading.readingId,
        reading.nodeId,
        reading.temperatureC,
        reading.humidityPct,
        reading.workloadPct,
        reading.recordedAt.toISOString(),
        receivedAtIso(reading),
      );
    return Number(result.changes) === 1;
  }

  get(nodeId: string, readingId: string): SensorReading | null {
    const row = this.db.conn
      .prepare("SELECT * FROM readings WHERE node_id = ? AND reading_id = ?")
      .get(nodeId, readingId) as Record<string, string | number> | undefined;
    return row ? toReading(row) : null;
  }

  latest(limit = 50): SensorReading[] {
    const rows = this.db.conn
      .prepare("SELECT * FROM readings ORDER BY recorded_at DESC LIMIT ?")
      .all(limit) as Array<Record<string, string | number>>;
    return rows.map(toReading).reverse();
  }

  latestForNode(nodeId: string, limit = 50): SensorReading[] {
    const rows = this.db.conn
      .prepare("SELECT * FROM readings WHERE node_id = ? ORDER BY recorded_at DESC LIMIT ?")
      .all(nodeId, limit) as Array<Record<string, string | number>>;
    return rows.map(toReading).reverse();
  }

  latestSince(since: Date, nodeId?: string, limit = 500): SensorReading[] {
    const rows = nodeId
      ? (this.db.conn
          .prepare(
            "SELECT * FROM readings WHERE recorded_at >= ? AND node_id = ? ORDER BY recorded_at DESC LIMIT ?",
          )
          .all(since.toISOString(), nodeId, limit) as Array<Record<string, string | number>>)
      : (this.db.conn
          .prepare("SELECT * FROM readings WHERE recorded_at >= ? ORDER BY recorded_at DESC LIMIT ?")
          .all(since.toISOString(), limit) as Array<Record<string, string | number>>);
    return rows.map(toReading).reverse();
  }

  statsSince(since: Date, nodeId?: string): { count: number; min: number; max: number; avg: number } | null {
    const row = (
      nodeId
        ? this.db.conn
            .prepare(
              `SELECT COUNT(*) AS n, MIN(temperature_c) AS min_c, MAX(temperature_c) AS max_c, AVG(temperature_c) AS avg_c
               FROM readings WHERE recorded_at >= ? AND node_id = ?`,
            )
            .get(since.toISOString(), nodeId)
        : this.db.conn
            .prepare(
              `SELECT COUNT(*) AS n, MIN(temperature_c) AS min_c, MAX(temperature_c) AS max_c, AVG(temperature_c) AS avg_c
               FROM readings WHERE recorded_at >= ?`,
            )
            .get(since.toISOString())
    ) as { n: number; min_c: number | null; max_c: number | null; avg_c: number | null };
    if (!row || Number(row.n) === 0) return null;
    return { count: Number(row.n), min: Number(row.min_c), max: Number(row.max_c), avg: Number(row.avg_c) };
  }

  newest(nodeId?: string): SensorReading | null {
    const row = (
      nodeId
        ? this.db.conn
            .prepare(
              "SELECT * FROM readings WHERE node_id = ? ORDER BY received_at DESC, recorded_at DESC LIMIT 1",
            )
            .get(nodeId)
        : this.db.conn.prepare("SELECT * FROM readings ORDER BY received_at DESC, recorded_at DESC LIMIT 1").get()
    ) as Record<string, string | number> | undefined;
    return row ? toReading(row) : null;
  }

  listNodeIds(): string[] {
    const rows = this.db.conn
      .prepare("SELECT DISTINCT node_id FROM readings ORDER BY node_id")
      .all() as Array<{ node_id: string }>;
    return rows.map((row) => row.node_id);
  }

  count(): number {
    const row = this.db.conn.prepare("SELECT COUNT(*) AS n FROM readings").get() as { n: number };
    return Number(row.n);
  }
}

export class SqlitePredictionRepository implements PredictionRepository {
  constructor(private readonly db: SqliteDatabase) {}

  save(prediction: Prediction): void {
    this.db.conn
      .prepare(
        `INSERT INTO predictions
         (reading_id, predicted_temp_c, horizon_minutes, model_name, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        prediction.readingId,
        prediction.predictedTempC,
        prediction.horizonMinutes,
        prediction.modelName,
        prediction.durationMs,
        prediction.createdAt.toISOString(),
      );
  }

  latest(): Prediction | null {
    const row = this.db.conn.prepare("SELECT * FROM predictions ORDER BY id DESC LIMIT 1").get() as
      | Record<string, string | number>
      | undefined;
    if (!row) return null;
    return {
      readingId: String(row.reading_id),
      predictedTempC: Number(row.predicted_temp_c),
      horizonMinutes: Number(row.horizon_minutes),
      modelName: String(row.model_name),
      durationMs: Number(row.duration_ms ?? 0),
      createdAt: parseDate(String(row.created_at)),
    };
  }

  forReading(readingId: string): Prediction | null {
    const row = this.db.conn
      .prepare("SELECT * FROM predictions WHERE reading_id = ? ORDER BY id DESC LIMIT 1")
      .get(readingId) as Record<string, string | number> | undefined;
    if (!row) return null;
    return {
      readingId: String(row.reading_id),
      predictedTempC: Number(row.predicted_temp_c),
      horizonMinutes: Number(row.horizon_minutes),
      modelName: String(row.model_name),
      durationMs: Number(row.duration_ms ?? 0),
      createdAt: parseDate(String(row.created_at)),
    };
  }
}

export class SqliteAnomalyRepository implements AnomalyRepository {
  constructor(private readonly db: SqliteDatabase) {}

  save(anomaly: Anomaly): void {
    this.db.conn
      .prepare(
        `INSERT INTO anomalies (reading_id, kind, severity, message, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        anomaly.readingId,
        anomaly.kind,
        anomaly.severity,
        anomaly.message,
        anomaly.createdAt.toISOString(),
      );
  }

  latest(limit = 50): Anomaly[] {
    const rows = this.db.conn
      .prepare("SELECT * FROM anomalies ORDER BY id DESC LIMIT ?")
      .all(limit) as Array<Record<string, string>>;
    return rows.map((row) => ({
      readingId: row.reading_id,
      kind: row.kind,
      severity: row.severity,
      message: row.message,
      createdAt: parseDate(row.created_at),
    }));
  }
}

export class SqliteRecommendationRepository implements RecommendationRepository {
  constructor(private readonly db: SqliteDatabase) {}

  save(recommendation: Recommendation): void {
    this.db.conn
      .prepare(
        `INSERT INTO recommendations (reading_id, action, reason, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(
        recommendation.readingId,
        recommendation.action,
        recommendation.reason,
        recommendation.createdAt.toISOString(),
      );
  }

  latest(): Recommendation | null {
    const row = this.db.conn
      .prepare("SELECT * FROM recommendations ORDER BY id DESC LIMIT 1")
      .get() as Record<string, string> | undefined;
    if (!row) return null;
    return {
      readingId: row.reading_id,
      action: row.action,
      reason: row.reason,
      createdAt: parseDate(row.created_at),
    };
  }

  forReading(readingId: string): Recommendation | null {
    const row = this.db.conn
      .prepare("SELECT * FROM recommendations WHERE reading_id = ? ORDER BY id DESC LIMIT 1")
      .get(readingId) as Record<string, string> | undefined;
    if (!row) return null;
    return {
      readingId: row.reading_id,
      action: row.action,
      reason: row.reason,
      createdAt: parseDate(row.created_at),
    };
  }

  saveDecision(decision: RecommendationDecision): void {
    this.db.conn
      .prepare(
        `INSERT INTO recommendation_decisions (reading_id, node_id, action, decision, username, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(reading_id) DO UPDATE SET
           node_id = excluded.node_id,
           action = excluded.action,
           decision = excluded.decision,
           username = excluded.username,
           created_at = excluded.created_at`,
      )
      .run(
        decision.readingId,
        decision.nodeId,
        decision.action,
        decision.decision,
        decision.username,
        decision.createdAt.toISOString(),
      );
  }

  decisionFor(readingId: string): RecommendationDecision | null {
    const row = this.db.conn
      .prepare("SELECT * FROM recommendation_decisions WHERE reading_id = ?")
      .get(readingId) as Record<string, string> | undefined;
    return row ? this.toDecision(row) : null;
  }

  decisionForNodeAction(nodeId: string, action: string): RecommendationDecision | null {
    const row = this.db.conn
      .prepare(
        "SELECT * FROM recommendation_decisions WHERE node_id = ? AND action = ? ORDER BY created_at DESC LIMIT 1",
      )
      .get(nodeId, action) as Record<string, string> | undefined;
    return row ? this.toDecision(row) : null;
  }

  private toDecision(row: Record<string, string>): RecommendationDecision {
    return {
      readingId: row.reading_id,
      nodeId: row.node_id,
      action: row.action ?? "",
      decision: row.decision === "declined" ? "declined" : "accepted",
      username: row.username,
      createdAt: parseDate(row.created_at),
    };
  }
}

export class SqliteAlertRepository implements AlertRepository {
  constructor(private readonly db: SqliteDatabase) {}

  save(alert: Alert): void {
    this.db.conn
      .prepare(
        `INSERT INTO alerts
         (alert_id, reading_id, node_id, kind, severity, message, created_at, updated_at, status, occurrence_count, acknowledged_by, resolved_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        alert.alertId,
        alert.readingId,
        alert.nodeId,
        alert.kind,
        alert.severity,
        alert.message,
        alert.createdAt.toISOString(),
        alert.updatedAt.toISOString(),
        alert.status,
        alert.count,
        alert.acknowledgedBy ?? "",
        alert.resolvedBy ?? "",
      );
  }

  latest(limit = 50, nodeId?: string): Alert[] {
    const rows = (
      nodeId
        ? this.db.conn
            .prepare(
              `SELECT * FROM alerts
               WHERE node_id = ?
               ORDER BY CASE WHEN status = 'resolved' THEN 1 ELSE 0 END, updated_at DESC, created_at DESC
               LIMIT ?`,
            )
            .all(nodeId, limit)
        : this.db.conn
            .prepare(
              `SELECT * FROM alerts
               ORDER BY CASE WHEN status = 'resolved' THEN 1 ELSE 0 END, updated_at DESC, created_at DESC
               LIMIT ?`,
            )
            .all(limit)
    ) as Array<Record<string, string | number>>;
    return rows.map((row) => this.toAlert(row));
  }

  get(alertId: string): Alert | null {
    const row = this.db.conn.prepare("SELECT * FROM alerts WHERE alert_id = ?").get(alertId) as
      | Record<string, string | number>
      | undefined;
    return row ? this.toAlert(row) : null;
  }

  update(alert: Alert): void {
    this.db.conn
      .prepare(
        `UPDATE alerts SET
           reading_id = ?, node_id = ?, kind = ?, severity = ?, message = ?,
           updated_at = ?, status = ?, occurrence_count = ?, acknowledged_by = ?, resolved_by = ?
         WHERE alert_id = ?`,
      )
      .run(
        alert.readingId,
        alert.nodeId,
        alert.kind,
        alert.severity,
        alert.message,
        alert.updatedAt.toISOString(),
        alert.status,
        alert.count,
        alert.acknowledgedBy ?? "",
        alert.resolvedBy ?? "",
        alert.alertId,
      );
  }

  findOpen(nodeId: string, kind: string): Alert | null {
    const row = this.db.conn
      .prepare(
        `SELECT * FROM alerts
         WHERE node_id = ? AND kind = ? AND status != 'resolved'
         ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(nodeId, kind) as Record<string, string | number> | undefined;
    return row ? this.toAlert(row) : null;
  }

  openForNode(nodeId: string): Alert[] {
    const rows = this.db.conn
      .prepare("SELECT * FROM alerts WHERE node_id = ? AND status != 'resolved'")
      .all(nodeId) as Array<Record<string, string | number>>;
    return rows.map((row) => this.toAlert(row));
  }

  openCount(nodeId?: string): number {
    const row = (
      nodeId
        ? this.db.conn.prepare("SELECT COUNT(*) AS n FROM alerts WHERE status != 'resolved' AND node_id = ?").get(nodeId)
        : this.db.conn.prepare("SELECT COUNT(*) AS n FROM alerts WHERE status != 'resolved'").get()
    ) as { n: number };
    return Number(row.n);
  }

  private toAlert(row: Record<string, string | number>): Alert {
    const createdAt = parseDate(String(row.created_at));
    return {
      alertId: String(row.alert_id),
      readingId: String(row.reading_id),
      nodeId: String(row.node_id ?? ""),
      kind: String(row.kind ?? "temperature"),
      severity: String(row.severity),
      message: String(row.message),
      createdAt,
      updatedAt: row.updated_at ? parseDate(String(row.updated_at)) : createdAt,
      status: String(row.status ?? "raised"),
      count: Number(row.occurrence_count ?? 1),
      acknowledgedBy: String(row.acknowledged_by ?? ""),
      resolvedBy: String(row.resolved_by ?? ""),
    };
  }
}

export class SqliteThresholdRepository implements ThresholdRepository {
  constructor(
    private readonly db: SqliteDatabase,
    defaults: Thresholds,
  ) {
    const existing = this.db.conn.prepare("SELECT id FROM thresholds WHERE id = 1").get();
    if (!existing) this.save(defaults);
  }

  get(): Thresholds {
    const row = this.db.conn.prepare("SELECT * FROM thresholds WHERE id = 1").get() as Record<
      string,
      number
    >;
    return {
      tempWarnC: Number(row.temp_warn_c),
      tempCritC: Number(row.temp_crit_c),
      humidityWarnPct: Number(row.humidity_warn_pct),
    };
  }

  save(thresholds: Thresholds): void {
    this.db.conn
      .prepare(
        `INSERT INTO thresholds (id, temp_warn_c, temp_crit_c, humidity_warn_pct)
         VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           temp_warn_c = excluded.temp_warn_c,
           temp_crit_c = excluded.temp_crit_c,
           humidity_warn_pct = excluded.humidity_warn_pct`,
      )
      .run(thresholds.tempWarnC, thresholds.tempCritC, thresholds.humidityWarnPct);
  }

  pushUndo(previous: Thresholds, username: string): void {
    this.db.conn
      .prepare(
        `INSERT INTO threshold_undo (temp_warn_c, temp_crit_c, humidity_warn_pct, username, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(previous.tempWarnC, previous.tempCritC, previous.humidityWarnPct, username, new Date().toISOString());
  }

  popUndo(): Thresholds | null {
    const row = this.db.conn
      .prepare("SELECT * FROM threshold_undo ORDER BY id DESC LIMIT 1")
      .get() as Record<string, string | number> | undefined;
    if (!row) return null;
    this.db.conn.prepare("DELETE FROM threshold_undo WHERE id = ?").run(row.id);
    return {
      tempWarnC: Number(row.temp_warn_c),
      tempCritC: Number(row.temp_crit_c),
      humidityWarnPct: Number(row.humidity_warn_pct),
    };
  }
}

export class SqliteUserRepository implements UserRepository {
  constructor(private readonly db: SqliteDatabase) {}

  find(username: string): User | null {
    const row = this.db.conn.prepare("SELECT * FROM users WHERE username = ?").get(username) as
      | Record<string, string>
      | undefined;
    if (!row) return null;
    return { username: row.username, passwordHash: row.password_hash, role: row.role };
  }

  save(user: User): void {
    this.db.conn
      .prepare(
        `INSERT INTO users (username, password_hash, role)
         VALUES (?, ?, ?)
         ON CONFLICT(username) DO UPDATE SET
           password_hash = excluded.password_hash,
           role = excluded.role`,
      )
      .run(user.username, user.passwordHash, user.role);
  }
}

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface NotificationRecord {
  eventId: string;
  alertId: string;
  readingId: string;
  severity: string;
  message: string;
  status: string;
  createdAt: string;
  receivedAt: string;
}

export class NotificationStore {
  private readonly db: DatabaseSync;

  constructor(filePath: string) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.db = new DatabaseSync(filePath);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS notifications (
        event_id TEXT PRIMARY KEY,
        alert_id TEXT NOT NULL,
        reading_id TEXT NOT NULL,
        severity TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        received_at TEXT NOT NULL
      )
    `);
    this.migrateLegacyPrimaryKey();
  }

  save(record: NotificationRecord): boolean {
    const existing = this.db.prepare("SELECT event_id FROM notifications WHERE event_id = ?").get(record.eventId);
    if (existing) return false;
    this.db
      .prepare(
        `INSERT INTO notifications (event_id, alert_id, reading_id, severity, message, status, created_at, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.eventId,
        record.alertId,
        record.readingId,
        record.severity,
        record.message,
        record.status,
        record.createdAt,
        record.receivedAt,
      );
    return true;
  }

  latest(limit = 50): NotificationRecord[] {
    const rows = this.db
      .prepare(
        `SELECT event_id, alert_id, reading_id, severity, message, status, created_at, received_at
         FROM notifications ORDER BY received_at DESC LIMIT ?`,
      )
      .all(limit) as Array<Record<string, string>>;
    return rows.map((row) => ({
      eventId: row.event_id,
      alertId: row.alert_id,
      readingId: row.reading_id,
      severity: row.severity,
      message: row.message,
      status: row.status,
      createdAt: row.created_at,
      receivedAt: row.received_at,
    }));
  }

  private migrateLegacyPrimaryKey(): void {
    const columns = this.db.prepare("PRAGMA table_info(notifications)").all() as Array<{ name: string; pk: number }>;
    if (columns.some((column) => column.name === "event_id" && column.pk > 0)) return;
    this.db.exec(`
      CREATE TABLE notifications_v3 (
        event_id TEXT PRIMARY KEY,
        alert_id TEXT NOT NULL,
        reading_id TEXT NOT NULL,
        severity TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        received_at TEXT NOT NULL
      );
      INSERT OR IGNORE INTO notifications_v3
        SELECT alert_id || ':' || severity || ':' || created_at, alert_id, reading_id, severity, message, status, created_at, received_at
        FROM notifications;
      DROP TABLE notifications;
      ALTER TABLE notifications_v3 RENAME TO notifications;
    `);
  }
}

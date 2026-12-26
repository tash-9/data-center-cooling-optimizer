import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface NotificationRecord {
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
        alert_id TEXT NOT NULL,
        reading_id TEXT NOT NULL,
        severity TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        received_at TEXT NOT NULL,
        PRIMARY KEY (alert_id, severity)
      )
    `);
    this.migrateLegacyPrimaryKey();
  }

  save(record: NotificationRecord): boolean {
    const existing = this.db
      .prepare("SELECT alert_id FROM notifications WHERE alert_id = ? AND severity = ?")
      .get(record.alertId, record.severity);
    if (existing) return false;
    this.db
      .prepare(
        `INSERT INTO notifications (alert_id, reading_id, severity, message, status, created_at, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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
        `SELECT alert_id, reading_id, severity, message, status, created_at, received_at
         FROM notifications ORDER BY received_at DESC LIMIT ?`,
      )
      .all(limit) as Array<Record<string, string>>;
    return rows.map((row) => ({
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
    const pkColumns = columns.filter((column) => column.pk > 0).map((column) => column.name);
    if (pkColumns.length === 2 && pkColumns.includes("alert_id") && pkColumns.includes("severity")) return;
    this.db.exec(`
      CREATE TABLE notifications_v2 (
        alert_id TEXT NOT NULL,
        reading_id TEXT NOT NULL,
        severity TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        received_at TEXT NOT NULL,
        PRIMARY KEY (alert_id, severity)
      );
      INSERT OR IGNORE INTO notifications_v2
        SELECT alert_id, reading_id, severity, message, status, created_at, received_at FROM notifications;
      DROP TABLE notifications;
      ALTER TABLE notifications_v2 RENAME TO notifications;
    `);
  }
}

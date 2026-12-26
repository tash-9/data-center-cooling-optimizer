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
        alert_id TEXT PRIMARY KEY,
        reading_id TEXT NOT NULL,
        severity TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        received_at TEXT NOT NULL
      )
    `);
  }

  save(record: NotificationRecord): boolean {
    const existing = this.db.prepare("SELECT alert_id FROM notifications WHERE alert_id = ?").get(record.alertId);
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
}

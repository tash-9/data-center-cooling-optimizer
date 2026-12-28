import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS readings (
  reading_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  temperature_c REAL NOT NULL,
  humidity_pct REAL NOT NULL,
  workload_pct REAL NOT NULL,
  recorded_at TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (node_id, reading_id)
);
CREATE TABLE IF NOT EXISTS predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reading_id TEXT NOT NULL,
  predicted_temp_c REAL NOT NULL,
  horizon_minutes INTEGER NOT NULL,
  model_name TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS anomalies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reading_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recommendations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reading_id TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recommendation_decisions (
  reading_id TEXT PRIMARY KEY,
  node_id TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT '',
  decision TEXT NOT NULL,
  username TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
  alert_id TEXT PRIMARY KEY,
  reading_id TEXT NOT NULL,
  node_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'temperature',
  severity TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'raised',
  occurrence_count INTEGER NOT NULL DEFAULT 1,
  acknowledged_by TEXT NOT NULL DEFAULT '',
  resolved_by TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS thresholds (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  temp_warn_c REAL NOT NULL,
  temp_crit_c REAL NOT NULL,
  humidity_warn_pct REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS threshold_undo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  temp_warn_c REAL NOT NULL,
  temp_crit_c REAL NOT NULL,
  humidity_warn_pct REAL NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
`;

export class SqliteDatabase {
  readonly conn: DatabaseSync;

  constructor(filePath: string) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.conn = new DatabaseSync(filePath);
    this.conn.exec("PRAGMA busy_timeout = 5000");
    this.conn.exec("PRAGMA journal_mode = WAL");
    this.conn.exec("PRAGMA synchronous = NORMAL");
    this.conn.exec(SCHEMA);
    const columns = this.conn.prepare("PRAGMA table_info(alerts)").all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "status")) {
      this.conn.exec("ALTER TABLE alerts ADD COLUMN status TEXT NOT NULL DEFAULT 'raised'");
    }
    const alertColumns = this.conn.prepare("PRAGMA table_info(alerts)").all() as Array<{ name: string }>;
    if (!alertColumns.some((column) => column.name === "node_id")) {
      this.conn.exec("ALTER TABLE alerts ADD COLUMN node_id TEXT NOT NULL DEFAULT ''");
    }
    if (!alertColumns.some((column) => column.name === "kind")) {
      this.conn.exec("ALTER TABLE alerts ADD COLUMN kind TEXT NOT NULL DEFAULT 'temperature'");
    }
    if (!alertColumns.some((column) => column.name === "updated_at")) {
      this.conn.exec("ALTER TABLE alerts ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");
    }
    if (!alertColumns.some((column) => column.name === "occurrence_count")) {
      this.conn.exec("ALTER TABLE alerts ADD COLUMN occurrence_count INTEGER NOT NULL DEFAULT 1");
    }
    this.conn.exec("UPDATE alerts SET updated_at = created_at WHERE updated_at = ''");
    const predictionColumns = this.conn.prepare("PRAGMA table_info(predictions)").all() as Array<{
      name: string;
    }>;
    if (!predictionColumns.some((column) => column.name === "duration_ms")) {
      this.conn.exec("ALTER TABLE predictions ADD COLUMN duration_ms INTEGER NOT NULL DEFAULT 0");
    }
    const readingColumns = this.conn.prepare("PRAGMA table_info(readings)").all() as Array<{ name: string }>;
    if (!readingColumns.some((column) => column.name === "received_at")) {
      this.conn.exec("ALTER TABLE readings ADD COLUMN received_at TEXT NOT NULL DEFAULT ''");
    }
    this.conn.exec("UPDATE readings SET received_at = recorded_at WHERE received_at = ''");
    this.migrateReadingsPrimaryKey();
    this.conn.exec("CREATE INDEX IF NOT EXISTS idx_readings_node_recorded ON readings(node_id, recorded_at)");
    const decisionColumns = this.conn.prepare("PRAGMA table_info(recommendation_decisions)").all() as Array<{
      name: string;
    }>;
    if (!decisionColumns.some((column) => column.name === "action")) {
      this.conn.exec("ALTER TABLE recommendation_decisions ADD COLUMN action TEXT NOT NULL DEFAULT ''");
    }
    const latestAlertColumns = this.conn.prepare("PRAGMA table_info(alerts)").all() as Array<{ name: string }>;
    if (!latestAlertColumns.some((column) => column.name === "acknowledged_by")) {
      this.conn.exec("ALTER TABLE alerts ADD COLUMN acknowledged_by TEXT NOT NULL DEFAULT ''");
    }
    if (!latestAlertColumns.some((column) => column.name === "resolved_by")) {
      this.conn.exec("ALTER TABLE alerts ADD COLUMN resolved_by TEXT NOT NULL DEFAULT ''");
    }
  }

  private migrateReadingsPrimaryKey(): void {
    const columns = this.conn.prepare("PRAGMA table_info(readings)").all() as Array<{ name: string; pk: number }>;
    const pk = columns.filter((column) => column.pk > 0).map((column) => column.name);
    if (pk.length === 2 && pk.includes("node_id") && pk.includes("reading_id")) return;
    this.conn.exec(`
      CREATE TABLE readings_v2 (
        reading_id TEXT NOT NULL,
        node_id TEXT NOT NULL,
        temperature_c REAL NOT NULL,
        humidity_pct REAL NOT NULL,
        workload_pct REAL NOT NULL,
        recorded_at TEXT NOT NULL,
        received_at TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (node_id, reading_id)
      );
      INSERT OR IGNORE INTO readings_v2
        SELECT reading_id, node_id, temperature_c, humidity_pct, workload_pct, recorded_at, received_at FROM readings;
      DROP TABLE readings;
      ALTER TABLE readings_v2 RENAME TO readings;
    `);
  }
}

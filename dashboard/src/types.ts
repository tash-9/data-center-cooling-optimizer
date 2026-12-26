export interface Session {
  token: string | null;
  role: string | null;
  username: string | null;
}

export interface Reading {
  reading_id: string;
  node_id: string;
  temperature_c: number;
  humidity_pct: number;
  workload_pct: number;
  recorded_at: string;
  received_at?: string;
}

export interface NodeSummary {
  node_id: string;
  temperature_c: number | null;
  humidity_pct: number | null;
  recorded_at: string | null;
  received_at?: string | null;
  status: "ok" | "warning" | "critical" | "stale";
}

export interface ReadingsResponse {
  count: number;
  selected_node_id: string | null;
  nodes: NodeSummary[];
  readings: Reading[];
  latest_reading?: Reading | null;
  room_status?: { severity: string; open_alerts: number } | null;
  latest_prediction: {
    predicted_temp_c: number;
    model_name: string;
    horizon_minutes: number;
    duration_ms?: number;
  } | null;
  latest_recommendation: {
    reading_id: string;
    action: string;
    reason: string;
    decision: "accepted" | "declined" | null;
  } | null;
}

export interface AlertItem {
  alert_id: string;
  reading_id: string;
  node_id?: string;
  kind?: string;
  severity: string;
  message: string;
  status?: string;
  count?: number;
  created_at: string;
  updated_at?: string;
}

export interface AlertsResponse {
  open_count: number;
  alerts: AlertItem[];
}

export interface ReportResponse {
  title?: string;
  summary: string;
  format?: string;
  text?: string;
  body?: Record<string, unknown>;
  charts?: string[];
  generated_at?: string;
  period_start?: string;
  period_end?: string;
}

export interface Thresholds {
  temp_warn_c: number;
  temp_crit_c: number;
  humidity_warn_pct: number;
}

export type ChartRange = "15m" | "1h" | "6h";

import { NotificationRecord, NotificationStore } from "./store";

export function parseAlertEvent(payload: string): NotificationRecord {
  const body = JSON.parse(payload) as Record<string, unknown>;
  const alertId = String(body.alert_id ?? "");
  if (!alertId) throw new Error("alert_id is required");
  return {
    alertId,
    readingId: String(body.reading_id ?? ""),
    severity: String(body.severity ?? ""),
    message: String(body.message ?? ""),
    status: String(body.status ?? "raised"),
    createdAt: String(body.created_at ?? new Date().toISOString()),
    receivedAt: new Date().toISOString(),
  };
}

export function handleAlertEvent(store: NotificationStore, payload: string): boolean {
  return store.save(parseAlertEvent(payload));
}

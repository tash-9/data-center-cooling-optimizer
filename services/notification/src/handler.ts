import { NotificationRecord, NotificationStore } from "./store";

export function parseAlertEvent(payload: string): NotificationRecord {
  const body = JSON.parse(payload) as Record<string, unknown>;
  const alertId = String(body.alert_id ?? "");
  if (!alertId) throw new Error("alert_id is required");
  const severity = String(body.severity ?? "");
  const createdAt = String(body.created_at ?? new Date().toISOString());
  const updatedAt = String(body.updated_at ?? createdAt);
  const count = String(body.count ?? "");
  const eventId = String(body.event_id ?? `${alertId}:${severity}:${updatedAt}:${count}`);
  return {
    eventId,
    alertId,
    readingId: String(body.reading_id ?? ""),
    severity,
    message: String(body.message ?? ""),
    status: String(body.status ?? "raised"),
    createdAt,
    receivedAt: new Date().toISOString(),
  };
}

export function handleAlertEvent(store: NotificationStore, payload: string): boolean {
  return store.save(parseAlertEvent(payload));
}

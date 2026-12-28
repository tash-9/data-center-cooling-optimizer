export const MQTT_ACK_PREFIX = "datacenter/events/reading/ack";

export type ReadingAckStatus = "saved" | "duplicate" | "invalid";

export interface ReadingAck {
  reading_id: string;
  node_id: string;
  status: ReadingAckStatus;
}

export function ackTopic(nodeId: string): string {
  return `${MQTT_ACK_PREFIX}/${nodeId}`;
}

export function parseAck(payload: string): ReadingAck | null {
  try {
    const body = JSON.parse(payload) as Record<string, unknown>;
    const readingId = typeof body.reading_id === "string" ? body.reading_id.trim() : "";
    const nodeId = typeof body.node_id === "string" ? body.node_id.trim() : "";
    const status = body.status;
    if (!readingId || !nodeId) return null;
    if (status !== "saved" && status !== "duplicate" && status !== "invalid") return null;
    return { reading_id: readingId, node_id: nodeId, status };
  } catch {
    return null;
  }
}

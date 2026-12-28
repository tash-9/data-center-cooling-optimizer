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

export function readingAck(readingId: string, nodeId: string, status: ReadingAckStatus): ReadingAck {
  return { reading_id: readingId, node_id: nodeId, status };
}

export function idsFromBody(body: Record<string, unknown>): { readingId: string; nodeId: string } | null {
  const readingId = typeof body.reading_id === "string" ? body.reading_id.trim() : "";
  const nodeId = typeof body.node_id === "string" ? body.node_id.trim() : "";
  if (!readingId || !nodeId) return null;
  return { readingId, nodeId };
}

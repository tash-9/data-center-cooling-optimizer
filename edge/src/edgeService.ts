import { ReadingBuffer, SensorPayload } from "./buffer/readingBuffer";
import { ConnectionState, OnlineState } from "./connectionStates";
import { LocalAlarm } from "./localAlarm";
import { ReadingAck } from "./mqttAck";
import { Publisher } from "./mqttClient";
import { ACK_TIMEOUT_MS, PUBLISH_TIMEOUT_MS, settleWithin } from "./timeout";
import { validateReading } from "./validateReading";

export type EdgeLogger = (message: string) => void;

export class EdgeService {
  state: ConnectionState = new OnlineState();
  lastRejectReason: string | null = null;
  private readonly publishedAt = new Map<string, number>();

  constructor(
    readonly buffer: ReadingBuffer,
    readonly publisher: Publisher,
    readonly topic: string,
    readonly alarm: LocalAlarm = new LocalAlarm({ critC: 32, clearC: 30 }),
    private readonly log: EdgeLogger = console.log,
    private readonly ackTimeoutMs = ACK_TIMEOUT_MS,
    private readonly now: () => number = () => Date.now(),
  ) {}

  acceptReading(reading: SensorPayload): boolean {
    this.lastRejectReason = validateReading(reading);
    if (this.lastRejectReason) {
      this.log(`rejected ${reading.reading_id ?? "unknown"}: ${this.lastRejectReason}`);
      return false;
    }
    this.alarm.observe(reading.temperature_c);
    this.buffer.save(reading);
    return true;
  }

  async handleReading(reading: SensorPayload): Promise<boolean> {
    if (!this.acceptReading(reading)) return false;
    return this.trySend(reading);
  }

  handleAck(ack: ReadingAck): void {
    if (ack.status === "invalid") {
      this.log(`invalid ${ack.reading_id}: backend rejected the reading`);
    }
    this.buffer.markSent(ack.reading_id);
    this.publishedAt.delete(ack.reading_id);
    if (this.buffer.pendingCount() === 0) {
      this.state = this.state.onReplayFinished();
    }
  }

  async replayPending(limit = 100): Promise<number> {
    let sent = 0;
    for (const reading of this.buffer.pending(limit)) {
      if (!this.dueForRetry(reading.reading_id)) continue;
      if (await this.trySend(reading)) sent += 1;
      else break;
    }
    if (this.buffer.pendingCount() === 0) {
      this.state = this.state.onReplayFinished();
    }
    return sent;
  }

  private dueForRetry(readingId: string): boolean {
    const last = this.publishedAt.get(readingId);
    if (last === undefined) return true;
    return this.now() - last >= this.ackTimeoutMs;
  }

  private async trySend(reading: SensorPayload): Promise<boolean> {
    const ok = await settleWithin(
      this.publisher.publish(this.topic, reading as unknown as Record<string, unknown>),
      PUBLISH_TIMEOUT_MS,
      false,
    );
    if (ok) {
      this.publishedAt.set(reading.reading_id, this.now());
      this.state = this.state.onPublishSuccess();
      return true;
    }
    this.state = this.state.onPublishFailure();
    return false;
  }
}

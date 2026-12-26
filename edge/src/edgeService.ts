import { ReadingBuffer, SensorPayload } from "./buffer/readingBuffer";
import { ConnectionState, OnlineState } from "./connectionStates";
import { LocalAlarm } from "./localAlarm";
import { Publisher } from "./mqttClient";
import { PUBLISH_TIMEOUT_MS, settleWithin } from "./timeout";
import { validateReading } from "./validateReading";

export type EdgeLogger = (message: string) => void;

export class EdgeService {
  state: ConnectionState = new OnlineState();
  lastRejectReason: string | null = null;

  constructor(
    readonly buffer: ReadingBuffer,
    readonly publisher: Publisher,
    readonly topic: string,
    readonly alarm: LocalAlarm = new LocalAlarm({ critC: 32, clearC: 30 }),
    private readonly log: EdgeLogger = console.log,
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

  async replayPending(limit = 100): Promise<number> {
    let sent = 0;
    for (const reading of this.buffer.pending(limit)) {
      if (await this.trySend(reading)) sent += 1;
      else break;
    }
    if (this.buffer.pendingCount() === 0) {
      this.state = this.state.onReplayFinished();
    }
    return sent;
  }

  private async trySend(reading: SensorPayload): Promise<boolean> {
    const ok = await settleWithin(
      this.publisher.publish(this.topic, reading as unknown as Record<string, unknown>),
      PUBLISH_TIMEOUT_MS,
      false,
    );
    if (ok) {
      this.buffer.markSent(reading.reading_id);
      this.state = this.state.onPublishSuccess();
      return true;
    }
    this.state = this.state.onPublishFailure();
    return false;
  }
}

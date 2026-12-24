import { ReadingBuffer, SensorPayload } from "./buffer/readingBuffer";
import { Publisher } from "./mqttClient";

export class EdgeService {
  constructor(
    readonly buffer: ReadingBuffer,
    readonly publisher: Publisher,
    readonly topic: string,
  ) {}

  async handleReading(reading: SensorPayload): Promise<boolean> {
    this.buffer.save(reading);
    return this.trySend(reading);
  }

  async replayPending(limit = 100): Promise<number> {
    let sent = 0;
    for (const reading of this.buffer.pending(limit)) {
      if (await this.trySend(reading)) sent += 1;
      else break;
    }
    return sent;
  }

  private async trySend(reading: SensorPayload): Promise<boolean> {
    const ok = await this.publisher.publish(this.topic, reading as unknown as Record<string, unknown>);
    if (ok) this.buffer.markSent(reading.reading_id);
    return ok;
  }
}

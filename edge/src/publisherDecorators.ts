import { Publisher } from "./mqttClient";

export class RetryingPublisher implements Publisher {
  constructor(
    private readonly inner: Publisher,
    private readonly attempts = 3,
  ) {}

  connect(host: string, port: number, clientId?: string): boolean | Promise<boolean> {
    return this.inner.connect ? this.inner.connect(host, port, clientId) : true;
  }

  async publish(topic: string, payload: Record<string, unknown>): Promise<boolean> {
    for (let attempt = 0; attempt < this.attempts; attempt += 1) {
      if (await this.inner.publish(topic, payload)) return true;
    }
    return false;
  }
}

export class LoggingPublisher implements Publisher {
  readonly events: string[] = [];

  constructor(private readonly inner: Publisher) {}

  async connect(host: string, port: number, clientId?: string): Promise<boolean> {
    const ok = this.inner.connect ? await this.inner.connect(host, port, clientId) : true;
    this.remember(`connect:${host}:${port}:${ok}`);
    return ok;
  }

  async publish(topic: string, payload: Record<string, unknown>): Promise<boolean> {
    const ok = await this.inner.publish(topic, payload);
    this.remember(`publish:${topic}:${ok}`);
    return ok;
  }

  private remember(event: string): void {
    this.events.push(event);
    if (this.events.length > 100) this.events.splice(0, this.events.length - 100);
  }
}

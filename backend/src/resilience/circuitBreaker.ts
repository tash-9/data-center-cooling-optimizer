import { Clock, systemClock } from "./clock";

export type BreakerState = "CLOSED" | "OPEN" | "HALF_OPEN";

export class CircuitOpenError extends Error {
  constructor() {
    super("circuit breaker is OPEN");
    this.name = "CircuitOpenError";
  }
}

export interface CircuitBreakerOptions {
  failureThreshold: number;
  cooldownMs: number;
}

export class CircuitBreaker {
  private state: BreakerState = "CLOSED";
  private failures = 0;
  private openedAt = 0;
  private trialRunning = false;

  constructor(
    private readonly opts: CircuitBreakerOptions,
    private readonly clock: Clock = systemClock,
  ) {}

  get current(): BreakerState {
    return this.state;
  }

  async execute<T>(action: () => Promise<T>): Promise<T> {
    if (this.state === "OPEN") {
      if (this.clock.now() - this.openedAt >= this.opts.cooldownMs) {
        this.state = "HALF_OPEN";
      } else {
        throw new CircuitOpenError();
      }
    }
    if (this.state === "HALF_OPEN") {
      if (this.trialRunning) throw new CircuitOpenError();
      this.trialRunning = true;
    }
    try {
      const result = await action();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    } finally {
      this.trialRunning = false;
    }
  }

  private onSuccess(): void {
    this.failures = 0;
    this.state = "CLOSED";
  }

  private onFailure(): void {
    this.failures += 1;
    if (this.state === "HALF_OPEN" || this.failures >= this.opts.failureThreshold) {
      this.state = "OPEN";
      this.openedAt = this.clock.now();
    }
  }
}

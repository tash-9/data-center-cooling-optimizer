import { Bulkhead } from "../../resilience/bulkhead";
import { CircuitBreaker } from "../../resilience/circuitBreaker";
import { retry } from "../../resilience/retry";
import { ForecastOutcome, TemperaturePredictor } from "./temperaturePredictor";
import { TimeoutError, withTimeout } from "./timeout";

export class ResilientPredictor implements TemperaturePredictor {
  constructor(
    private readonly inner: TemperaturePredictor,
    private readonly breaker: CircuitBreaker,
    private readonly timeoutMs = 500,
    private readonly bulkhead: Bulkhead = new Bulkhead(8),
    private readonly retryAttempts = 2,
    private readonly budgetMs = 1500,
  ) {}

  get name(): string {
    return this.inner.name;
  }

  async predictNext15Min(temperatures: number[]): Promise<number> {
    return (await this.forecast(temperatures)).value;
  }

  async forecast(temperatures: number[]): Promise<ForecastOutcome> {
    const started = Date.now();
    try {
      const outcome = await this.bulkhead.execute(() =>
        this.breaker.execute(() =>
          retry(
            () => {
              const remaining = this.budgetMs - (Date.now() - started);
              if (remaining <= 0) throw new TimeoutError(this.budgetMs);
              return withTimeout(this.inner.forecast(temperatures), Math.min(this.timeoutMs, remaining));
            },
            { attempts: this.retryAttempts, baseDelayMs: 20 },
          ),
        ),
      );
      return { ...outcome, durationMs: Date.now() - started };
    } catch {
      const value = temperatures.length ? Math.round(temperatures[temperatures.length - 1] * 100) / 100 : 0;
      return { value, modelName: "fallback", durationMs: Date.now() - started };
    }
  }
}

import { CircuitBreaker } from "../../resilience/circuitBreaker";
import { TemperaturePredictor } from "./temperaturePredictor";
import { withTimeout } from "./timeout";

export class ResilientPredictor implements TemperaturePredictor {
  private usedFallback = false;

  constructor(
    private readonly inner: TemperaturePredictor,
    private readonly breaker: CircuitBreaker,
    private readonly timeoutMs = 1000,
  ) {}

  get name(): string {
    return this.usedFallback ? "fallback" : this.inner.name;
  }

  async predictNext15Min(temperatures: number[]): Promise<number> {
    this.usedFallback = false;
    try {
      return await this.breaker.execute(() => withTimeout(this.inner.predictNext15Min(temperatures), this.timeoutMs));
    } catch {
      this.usedFallback = true;
      if (!temperatures.length) return 0;
      return Math.round(temperatures[temperatures.length - 1] * 100) / 100;
    }
  }
}

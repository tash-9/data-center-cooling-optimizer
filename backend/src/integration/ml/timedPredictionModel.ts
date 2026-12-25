import { TemperaturePredictor } from "./temperaturePredictor";

export class TimedPredictionModel implements TemperaturePredictor {
  lastDurationMs = 0;
  withinBudget = true;

  constructor(
    private readonly inner: TemperaturePredictor,
    private readonly budgetMs = 1000,
  ) {}

  get name(): string {
    return this.inner.name;
  }

  async predictNext15Min(temperatures: number[]): Promise<number> {
    const started = Date.now();
    const value = await this.inner.predictNext15Min(temperatures);
    this.lastDurationMs = Date.now() - started;
    this.withinBudget = this.lastDurationMs <= this.budgetMs;
    return value;
  }
}

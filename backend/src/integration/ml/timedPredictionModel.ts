import { ForecastOutcome, TemperaturePredictor } from "./temperaturePredictor";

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
    return (await this.forecast(temperatures)).value;
  }

  async forecast(temperatures: number[]): Promise<ForecastOutcome> {
    const started = Date.now();
    const outcome = await this.inner.forecast(temperatures);
    this.lastDurationMs = Date.now() - started;
    this.withinBudget = this.lastDurationMs <= this.budgetMs;
    return { ...outcome, durationMs: this.lastDurationMs };
  }
}

export interface ForecastOutcome {
  value: number;
  modelName: string;
  durationMs: number;
}

export interface TemperaturePredictor {
  readonly name: string;
  predictNext15Min(temperatures: number[]): Promise<number>;
  forecast(temperatures: number[]): Promise<ForecastOutcome>;
}

export async function forecastFromPredict(
  predictor: Pick<TemperaturePredictor, "name" | "predictNext15Min">,
  temperatures: number[],
): Promise<ForecastOutcome> {
  const started = Date.now();
  const value = await predictor.predictNext15Min(temperatures);
  return { value, modelName: predictor.name, durationMs: Date.now() - started };
}

import { PythonMlWorker } from "./pythonWorker";
import { ForecastOutcome, TemperaturePredictor, forecastFromPredict } from "./temperaturePredictor";

export class PythonSklearnPredictor implements TemperaturePredictor {
  constructor(
    readonly name: string,
    private readonly worker: PythonMlWorker,
  ) {}

  predictNext15Min(temperatures: number[]): Promise<number> {
    return this.worker.predict(this.name, temperatures);
  }

  forecast(temperatures: number[]): Promise<ForecastOutcome> {
    return forecastFromPredict(this, temperatures);
  }
}

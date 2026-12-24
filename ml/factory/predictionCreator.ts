import { PythonSklearnPredictor } from "../models/pythonSklearnPredictor";
import { TemperaturePredictor } from "../models/temperaturePredictor";
import { TimedPredictionModel } from "../models/timedPredictionModel";
import { PythonMlWorker } from "../runtime/pythonWorker";

export abstract class PredictionService {
  private readonly predictor: TimedPredictionModel;

  constructor(protected readonly worker: PythonMlWorker) {
    this.predictor = new TimedPredictionModel(this.createPredictor());
  }

  abstract createPredictor(): TemperaturePredictor;

  get modelName(): string {
    return this.predictor.name;
  }

  get lastDurationMs(): number {
    return this.predictor.lastDurationMs;
  }

  get withinBudget(): boolean {
    return this.predictor.withinBudget;
  }

  forecast(temperatures: number[]): Promise<number> {
    return this.predictor.predictNext15Min(temperatures);
  }
}

export class LinearRegressionPredictionService extends PredictionService {
  createPredictor(): TemperaturePredictor {
    return new PythonSklearnPredictor("linear", this.worker);
  }
}

export class RandomForestPredictionService extends PredictionService {
  createPredictor(): TemperaturePredictor {
    return new PythonSklearnPredictor("forest", this.worker);
  }
}

export function creatorFromConfig(modelName: string, worker: PythonMlWorker): PredictionService {
  if (modelName === "forest") {
    return new RandomForestPredictionService(worker);
  }
  return new LinearRegressionPredictionService(worker);
}

import { Bulkhead } from "../../resilience/bulkhead";
import { CircuitBreaker } from "../../resilience/circuitBreaker";
import { HttpPredictor } from "./httpPredictor";
import { PythonSklearnPredictor } from "./pythonSklearnPredictor";
import { PythonMlWorker } from "./pythonWorker";
import { ResilientPredictor } from "./resilientPredictor";
import { ForecastOutcome, TemperaturePredictor } from "./temperaturePredictor";
import { TimedPredictionModel } from "./timedPredictionModel";

export interface PredictorRuntime {
  worker?: PythonMlWorker | null;
  predictionUrl?: string;
  timeoutMs?: number;
  breaker: CircuitBreaker;
  bulkhead?: Bulkhead;
  retryAttempts?: number;
}

export abstract class PredictionService {
  private readonly predictor: TimedPredictionModel;

  constructor(protected readonly runtime: PredictorRuntime) {
    this.predictor = new TimedPredictionModel(
      new ResilientPredictor(
        this.createPredictor(),
        runtime.breaker,
        runtime.timeoutMs ?? 1000,
        runtime.bulkhead ?? new Bulkhead(8),
        runtime.retryAttempts ?? 2,
      ),
    );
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

  forecast(temperatures: number[]): Promise<ForecastOutcome> {
    return this.predictor.forecast(temperatures);
  }

  protected innerPredictor(modelName: string): TemperaturePredictor {
    if (this.runtime.predictionUrl) {
      return new HttpPredictor(modelName, this.runtime.predictionUrl, this.runtime.timeoutMs ?? 1000);
    }
    if (!this.runtime.worker) {
      throw new Error("prediction worker is not running");
    }
    return new PythonSklearnPredictor(modelName, this.runtime.worker);
  }
}

export class LinearRegressionPredictionService extends PredictionService {
  createPredictor(): TemperaturePredictor {
    return this.innerPredictor("linear");
  }
}

export class RandomForestPredictionService extends PredictionService {
  createPredictor(): TemperaturePredictor {
    return this.innerPredictor("forest");
  }
}

export function creatorFromConfig(modelName: string, runtime: PredictorRuntime): PredictionService {
  if (modelName === "forest") {
    return new RandomForestPredictionService(runtime);
  }
  return new LinearRegressionPredictionService(runtime);
}

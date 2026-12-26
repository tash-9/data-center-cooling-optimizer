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
  budgetMs?: number;
  breaker: CircuitBreaker;
  bulkhead?: Bulkhead;
  retryAttempts?: number;
  serviceKey?: string;
}

export abstract class PredictionService {
  private readonly predictor: TimedPredictionModel;

  constructor(protected readonly runtime: PredictorRuntime) {
    this.predictor = new TimedPredictionModel(
      new ResilientPredictor(
        this.createPredictor(),
        runtime.breaker,
        runtime.timeoutMs ?? 500,
        runtime.bulkhead ?? new Bulkhead(8),
        Math.max(1, runtime.retryAttempts ?? 2),
        runtime.budgetMs ?? 1500,
      ),
      runtime.timeoutMs ?? 500,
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
      return new HttpPredictor(
        modelName,
        this.runtime.predictionUrl,
        this.runtime.timeoutMs ?? 500,
        this.runtime.serviceKey ?? "",
      );
    }
    if (!this.runtime.worker) {
      return {
        name: modelName,
        predictNext15Min: async (temperatures: number[]) => temperatures[temperatures.length - 1] ?? 0,
        forecast: async (temperatures: number[]) => ({
          value: temperatures[temperatures.length - 1] ?? 0,
          modelName: "fallback",
          durationMs: 0,
        }),
      };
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

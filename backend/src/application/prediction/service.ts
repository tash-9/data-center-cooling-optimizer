import { PredictionService as ModelPredictionService } from "../../integration/ml/predictionCreator";
import { PredictionRepository } from "../../data_access/interfaces";
import { Prediction, SensorReading } from "../../domain/models";

export class PredictionModule {
  constructor(
    private readonly modelService: ModelPredictionService,
    private readonly predictions: PredictionRepository,
  ) {}

  async forecast(reading: SensorReading, history: number[]): Promise<Prediction> {
    const value = await this.modelService.forecast(history);
    const prediction: Prediction = {
      readingId: reading.readingId,
      predictedTempC: value,
      horizonMinutes: 15,
      modelName: this.modelService.modelName,
      durationMs: this.modelService.lastDurationMs,
      createdAt: new Date(),
    };
    this.predictions.save(prediction);
    return prediction;
  }

  latest(): Prediction | null {
    return this.predictions.latest();
  }

  forReading(readingId: string): Prediction | null {
    return this.predictions.forReading(readingId);
  }
}

import { AnomalyRepository, ThresholdRepository } from "../../data_access/interfaces";
import { Anomaly, Prediction, SensorReading } from "../../domain/models";

export class AnomalyDetectionService {
  constructor(
    private readonly anomalies: AnomalyRepository,
    private readonly thresholds: ThresholdRepository,
  ) {}

  inspect(reading: SensorReading, prediction: Prediction): Anomaly | null {
    const limits = this.thresholds.get();
    let anomaly: Anomaly | null = null;
    if (reading.temperatureC >= limits.tempCritC || prediction.predictedTempC >= limits.tempCritC) {
      anomaly = {
        readingId: reading.readingId,
        kind: "temperature_spike",
        severity: "critical",
        message: `Temperature ${reading.temperatureC.toFixed(1)}C / forecast ${prediction.predictedTempC.toFixed(1)}C is critical`,
        createdAt: new Date(),
      };
    } else if (reading.temperatureC >= limits.tempWarnC || prediction.predictedTempC >= limits.tempWarnC) {
      anomaly = {
        readingId: reading.readingId,
        kind: "temperature_high",
        severity: "warning",
        message: `Temperature ${reading.temperatureC.toFixed(1)}C / forecast ${prediction.predictedTempC.toFixed(1)}C is high`,
        createdAt: new Date(),
      };
    } else if (reading.humidityPct >= limits.humidityWarnPct) {
      anomaly = {
        readingId: reading.readingId,
        kind: "humidity_high",
        severity: "warning",
        message: `Humidity ${reading.humidityPct.toFixed(1)}% is high`,
        createdAt: new Date(),
      };
    }
    if (anomaly) this.anomalies.save(anomaly);
    return anomaly;
  }

  recent(limit = 50): Anomaly[] {
    return this.anomalies.latest(limit);
  }
}

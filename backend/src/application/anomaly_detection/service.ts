import { AnomalyRepository, ThresholdRepository } from "../../data_access/interfaces";
import { Anomaly, Prediction, SensorReading } from "../../domain/models";
import { AnomalyDetector, ThresholdAnomalyDetector } from "./detectors";

export class AnomalyDetectionService {
  constructor(
    private readonly anomalies: AnomalyRepository,
    private readonly thresholds: ThresholdRepository,
    private readonly detector: AnomalyDetector = new ThresholdAnomalyDetector(),
  ) {}

  inspect(reading: SensorReading, prediction: Prediction): Anomaly[] {
    const found = this.detector.detect(reading, prediction, this.thresholds.get());
    for (const anomaly of found) this.anomalies.save(anomaly);
    return found;
  }
}

export function primaryAnomaly(anomalies: Anomaly[]): Anomaly | null {
  return anomalies.find((item) => item.severity === "critical") ?? anomalies[0] ?? null;
}

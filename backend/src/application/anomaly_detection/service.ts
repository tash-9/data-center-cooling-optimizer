import { AnomalyRepository, ThresholdRepository } from "../../data_access/interfaces";
import { Anomaly, Prediction, SensorReading } from "../../domain/models";
import { AnomalyDetector, detectSuddenRise, ThresholdAnomalyDetector } from "./detectors";

export interface RiseLimits {
  riseLimitC: number;
  windowMs: number;
}

export class AnomalyDetectionService {
  constructor(
    private readonly anomalies: AnomalyRepository,
    private readonly thresholds: ThresholdRepository,
    private readonly detector: AnomalyDetector = new ThresholdAnomalyDetector(),
    private readonly riseLimits: RiseLimits = { riseLimitC: 3, windowMs: 60_000 },
  ) {}

  inspect(reading: SensorReading, prediction: Prediction, history: SensorReading[] = []): Anomaly[] {
    const found = this.detector.detect(reading, prediction, this.thresholds.get());
    const rise = detectSuddenRise(reading, history, this.riseLimits.riseLimitC, this.riseLimits.windowMs);
    if (rise) found.push(rise);
    for (const anomaly of found) this.anomalies.save(anomaly);
    return found;
  }
}

export function primaryAnomaly(anomalies: Anomaly[]): Anomaly | null {
  return anomalies.find((item) => item.severity === "critical") ?? anomalies[0] ?? null;
}

export function hasSuddenRise(anomalies: Anomaly[]): boolean {
  return anomalies.some((item) => item.kind === "temperature_rise");
}

import { Anomaly, Prediction, SensorReading, Thresholds } from "../../domain/models";

export interface AnomalyDetector {
  readonly name: string;
  detect(reading: SensorReading, prediction: Prediction, limits: Thresholds): Anomaly[];
}

function anomaly(
  reading: SensorReading,
  kind: string,
  severity: string,
  message: string,
): Anomaly {
  return {
    readingId: reading.readingId,
    kind,
    severity,
    message,
    createdAt: new Date(),
  };
}

export class ThresholdAnomalyDetector implements AnomalyDetector {
  readonly name = "threshold";

  detect(reading: SensorReading, prediction: Prediction, limits: Thresholds): Anomaly[] {
    const found: Anomaly[] = [];
    if (reading.temperatureC >= limits.tempCritC) {
      found.push(
        anomaly(
          reading,
          "temperature_spike",
          "critical",
          `Temperature ${reading.temperatureC.toFixed(1)}C / forecast ${prediction.predictedTempC.toFixed(1)}C is critical`,
        ),
      );
    } else if (reading.temperatureC >= limits.tempWarnC) {
      found.push(
        anomaly(
          reading,
          "temperature_high",
          "warning",
          `Temperature ${reading.temperatureC.toFixed(1)}C / forecast ${prediction.predictedTempC.toFixed(1)}C is high`,
        ),
      );
    }
    if (reading.humidityPct >= limits.humidityWarnPct) {
      found.push(
        anomaly(reading, "humidity_high", "warning", `Humidity ${reading.humidityPct.toFixed(1)}% is high`),
      );
    }
    return found;
  }
}

export class ModelAnomalyDetector implements AnomalyDetector {
  readonly name = "model";

  detect(reading: SensorReading, prediction: Prediction, limits: Thresholds): Anomaly[] {
    const found = new ThresholdAnomalyDetector().detect(reading, prediction, limits);
    const gap = Math.abs(prediction.predictedTempC - reading.temperatureC);
    if (gap >= 3) {
      found.push(
        anomaly(
          reading,
          "forecast_divergence",
          "warning",
          `Model check: reading ${reading.temperatureC.toFixed(1)}C and forecast ${prediction.predictedTempC.toFixed(1)}C differ by ${gap.toFixed(1)}C`,
        ),
      );
    }
    return found;
  }
}

export function detectorFromConfig(name: string): AnomalyDetector {
  if (name === "model") return new ModelAnomalyDetector();
  return new ThresholdAnomalyDetector();
}

export function detectSuddenRise(
  reading: SensorReading,
  history: SensorReading[],
  riseLimitC: number,
  windowMs: number,
): Anomaly | null {
  const currentAt = reading.recordedAt.getTime();
  const windowStart = currentAt - windowMs;
  const prior = history.filter((item) => {
    if (item.nodeId !== reading.nodeId || item.readingId === reading.readingId) return false;
    if (!Number.isFinite(item.temperatureC)) return false;
    const at = item.recordedAt.getTime();
    return Number.isFinite(at) && at >= windowStart && at <= currentAt;
  });
  if (prior.length === 0) return null;
  const baseline = Math.min(...prior.map((item) => item.temperatureC));
  const rise = reading.temperatureC - baseline;
  if (rise < riseLimitC) return null;
  return anomaly(
    reading,
    "temperature_rise",
    "warning",
    `Temperature rose ${rise.toFixed(1)}C in ${Math.round(windowMs / 1000)}s (limit ${riseLimitC.toFixed(1)}C)`,
  );
}

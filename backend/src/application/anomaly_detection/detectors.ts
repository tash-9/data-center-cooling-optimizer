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
    if (reading.temperatureC >= limits.tempCritC || prediction.predictedTempC >= limits.tempCritC) {
      found.push(
        anomaly(
          reading,
          "temperature_spike",
          "critical",
          `Temperature ${reading.temperatureC.toFixed(1)}C / forecast ${prediction.predictedTempC.toFixed(1)}C is critical`,
        ),
      );
    } else if (reading.temperatureC >= limits.tempWarnC || prediction.predictedTempC >= limits.tempWarnC) {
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
    const found: Anomaly[] = [];
    const gap = Math.abs(prediction.predictedTempC - reading.temperatureC);
    if (reading.temperatureC >= limits.tempCritC) {
      found.push(
        anomaly(
          reading,
          "temperature_spike",
          "critical",
          `Model check: temperature ${reading.temperatureC.toFixed(1)}C is critical`,
        ),
      );
    }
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

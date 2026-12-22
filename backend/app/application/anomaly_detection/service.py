from __future__ import annotations

from app.data_access.interfaces import AnomalyRepository, ThresholdRepository
from app.domain.models import Anomaly, Prediction, SensorReading


class AnomalyDetectionService:
    """Week 1-3 uses a threshold rule. A model can replace this later behind the same API."""

    def __init__(self, anomalies: AnomalyRepository, thresholds: ThresholdRepository) -> None:
        self._anomalies = anomalies
        self._thresholds = thresholds

    def inspect(self, reading: SensorReading, prediction: Prediction) -> Anomaly | None:
        limits = self._thresholds.get()
        anomaly = None
        if reading.temperature_c >= limits.temp_crit_c or prediction.predicted_temp_c >= limits.temp_crit_c:
            anomaly = Anomaly(
                reading_id=reading.reading_id,
                kind="temperature_spike",
                severity="critical",
                message=f"Temperature {reading.temperature_c:.1f}C / forecast {prediction.predicted_temp_c:.1f}C is critical",
            )
        elif reading.temperature_c >= limits.temp_warn_c or prediction.predicted_temp_c >= limits.temp_warn_c:
            anomaly = Anomaly(
                reading_id=reading.reading_id,
                kind="temperature_high",
                severity="warning",
                message=f"Temperature {reading.temperature_c:.1f}C / forecast {prediction.predicted_temp_c:.1f}C is high",
            )
        elif reading.humidity_pct >= limits.humidity_warn_pct:
            anomaly = Anomaly(
                reading_id=reading.reading_id,
                kind="humidity_high",
                severity="warning",
                message=f"Humidity {reading.humidity_pct:.1f}% is high",
            )
        if anomaly:
            self._anomalies.save(anomaly)
        return anomaly

    def recent(self, limit: int = 50) -> list[Anomaly]:
        return self._anomalies.latest(limit)

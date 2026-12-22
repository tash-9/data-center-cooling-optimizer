from __future__ import annotations

from app.data_access.interfaces import RecommendationRepository, ThresholdRepository
from app.domain.models import Anomaly, Prediction, Recommendation, SensorReading


class RecommendationService:
    def __init__(
        self,
        recommendations: RecommendationRepository,
        thresholds: ThresholdRepository,
    ) -> None:
        self._recommendations = recommendations
        self._thresholds = thresholds

    def suggest(
        self,
        reading: SensorReading,
        prediction: Prediction,
        anomaly: Anomaly | None,
    ) -> Recommendation:
        limits = self._thresholds.get()
        if anomaly and anomaly.severity == "critical":
            action = "increase_cooling"
            reason = "Critical temperature: raise cooling immediately."
        elif prediction.predicted_temp_c >= limits.temp_warn_c or reading.temperature_c >= limits.temp_warn_c:
            action = "increase_cooling"
            reason = "Forecast or current temperature is above the warning limit."
        elif reading.workload_pct >= 80:
            action = "watch_workload"
            reason = "High workload may raise temperature soon. Keep cooling ready."
        else:
            action = "maintain"
            reason = "Temperature is within the safe band. Keep the current cooling level."
        recommendation = Recommendation(
            reading_id=reading.reading_id,
            action=action,
            reason=reason,
        )
        self._recommendations.save(recommendation)
        return recommendation

    def latest(self) -> Recommendation | None:
        return self._recommendations.latest()

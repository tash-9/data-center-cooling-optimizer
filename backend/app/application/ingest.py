from __future__ import annotations

from dataclasses import dataclass

from app.application.alert.service import AlertService
from app.application.anomaly_detection.service import AnomalyDetectionService
from app.application.monitoring.service import MonitoringService
from app.application.prediction.service import PredictionModule
from app.application.recommendation.service import RecommendationService
from app.domain.models import Alert, Anomaly, Prediction, Recommendation, SensorReading


@dataclass
class IngestResult:
    stored: bool
    duplicate: bool
    prediction: Prediction | None = None
    anomaly: Anomaly | None = None
    recommendation: Recommendation | None = None
    alert: Alert | None = None


class ProcessReadingUseCase:
    """Application use case: store a reading, then predict, detect, recommend, alert."""

    def __init__(
        self,
        monitoring: MonitoringService,
        prediction: PredictionModule,
        anomaly: AnomalyDetectionService,
        recommendation: RecommendationService,
        alerts: AlertService,
    ) -> None:
        self._monitoring = monitoring
        self._prediction = prediction
        self._anomaly = anomaly
        self._recommendation = recommendation
        self._alerts = alerts

    def execute(self, reading: SensorReading) -> IngestResult:
        stored = self._monitoring.ingest(reading)
        if not stored:
            return IngestResult(stored=False, duplicate=True)
        history = self._monitoring.temperatures(reading.node_id)
        prediction = self._prediction.forecast(reading, history)
        anomaly = self._anomaly.inspect(reading, prediction)
        recommendation = self._recommendation.suggest(reading, prediction, anomaly)
        alert = self._alerts.handle(reading, anomaly)
        return IngestResult(
            stored=True,
            duplicate=False,
            prediction=prediction,
            anomaly=anomaly,
            recommendation=recommendation,
            alert=alert,
        )

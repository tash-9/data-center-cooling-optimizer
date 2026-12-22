from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.application.alert.service import AlertService
from app.application.monitoring.service import MonitoringService
from app.application.prediction.service import PredictionModule
from app.application.recommendation.service import RecommendationService
from app.application.reporting.builder import ReportBuilder
from app.domain.models import Report


class ReportingService:
    def __init__(
        self,
        monitoring: MonitoringService,
        prediction: PredictionModule,
        recommendation: RecommendationService,
        alerts: AlertService,
    ) -> None:
        self._monitoring = monitoring
        self._prediction = prediction
        self._recommendation = recommendation
        self._alerts = alerts

    def build_report(self, hours: int = 1, fmt: str = "json") -> Report:
        end = datetime.now(timezone.utc)
        start = end - timedelta(hours=hours)
        readings = self._monitoring.recent(200)
        latest_prediction = self._prediction.latest()
        latest_recommendation = self._recommendation.latest()
        alerts = self._alerts.recent(20)
        avg_temp = (
            round(sum(item.temperature_c for item in readings) / len(readings), 2) if readings else 0.0
        )
        summary = (
            f"{len(readings)} readings, average temperature {avg_temp}C, "
            f"{len(alerts)} recent alerts."
        )
        body = {
            "reading_count": len(readings),
            "average_temperature_c": avg_temp,
            "latest_prediction": None
            if latest_prediction is None
            else {
                "predicted_temp_c": latest_prediction.predicted_temp_c,
                "model_name": latest_prediction.model_name,
            },
            "latest_recommendation": None
            if latest_recommendation is None
            else {
                "action": latest_recommendation.action,
                "reason": latest_recommendation.reason,
            },
            "alerts": [
                {"severity": alert.severity, "message": alert.message} for alert in alerts
            ],
        }
        return (
            ReportBuilder()
            .set_period(start, end)
            .add_chart("temperature")
            .add_chart("humidity")
            .add_summary(summary)
            .set_format(fmt)
            .set_body(body)
            .build()
        )

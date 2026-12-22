from __future__ import annotations

from uuid import uuid4

from app.application.alert.checker import AlertRuleChecker
from app.application.alert.formatter import AlertMessageWriter
from app.data_access.interfaces import AlertNotifier, AlertRepository
from app.domain.models import Alert, Anomaly, SensorReading


class AlertService:
    """SRP: coordinates checker, writer, repository, and notifier. It does not own their jobs."""

    def __init__(
        self,
        checker: AlertRuleChecker,
        formatter: AlertMessageWriter,
        repository: AlertRepository,
        notifier: AlertNotifier,
    ) -> None:
        self._checker = checker
        self._formatter = formatter
        self._repository = repository
        self._notifier = notifier

    def handle(self, reading: SensorReading, anomaly: Anomaly | None) -> Alert | None:
        if not self._checker.needs_alert(anomaly) or anomaly is None:
            return None
        alert = Alert(
            alert_id=str(uuid4()),
            reading_id=reading.reading_id,
            severity=anomaly.severity,
            message=self._formatter.format(reading, anomaly),
        )
        self._repository.save(alert)
        self._notifier.notify(alert)
        return alert

    def recent(self, limit: int = 50) -> list[Alert]:
        return self._repository.latest(limit)

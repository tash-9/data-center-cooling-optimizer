from __future__ import annotations

from app.domain.models import Anomaly, SensorReading


class AlertMessageWriter:
    """SRP: wording only."""

    def format(self, reading: SensorReading, anomaly: Anomaly) -> str:
        return (
            f"[{anomaly.severity.upper()}] {anomaly.message} "
            f"(node {reading.node_id}, reading {reading.reading_id})"
        )

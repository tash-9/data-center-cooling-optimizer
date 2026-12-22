from __future__ import annotations

from app.domain.models import Anomaly


class AlertRuleChecker:
    """SRP: decides only whether an anomaly needs an alert."""

    def needs_alert(self, anomaly: Anomaly | None) -> bool:
        return anomaly is not None and anomaly.severity in {"warning", "critical"}

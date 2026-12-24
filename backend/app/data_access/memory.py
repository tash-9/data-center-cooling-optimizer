from __future__ import annotations

from typing import Optional

from app.domain.models import (
    Alert,
    Anomaly,
    Prediction,
    Recommendation,
    SensorReading,
    Thresholds,
    User,
)

from .interfaces import (
    AlertNotifier,
    AlertRepository,
    AnomalyRepository,
    PredictionRepository,
    ReadingRepository,
    RecommendationRepository,
    ThresholdRepository,
    UserRepository,
)


class InMemoryReadingRepository(ReadingRepository):
    def __init__(self) -> None:
        self._rows: dict[str, SensorReading] = {}
        self._order: list[str] = []

    def save(self, reading: SensorReading) -> bool:
        if reading.reading_id in self._rows:
            return False
        self._rows[reading.reading_id] = reading
        self._order.append(reading.reading_id)
        return True

    def latest(self, limit: int = 50) -> list[SensorReading]:
        ids = self._order[-limit:]
        return [self._rows[i] for i in ids]

    def latest_for_node(self, node_id: str, limit: int = 50) -> list[SensorReading]:
        ids = [reading_id for reading_id in self._order if self._rows[reading_id].node_id == node_id]
        return [self._rows[reading_id] for reading_id in ids[-limit:]]

    def count(self) -> int:
        return len(self._rows)


class InMemoryPredictionRepository(PredictionRepository):
    def __init__(self) -> None:
        self._rows: list[Prediction] = []

    def save(self, prediction: Prediction) -> None:
        self._rows.append(prediction)

    def latest(self) -> Optional[Prediction]:
        return self._rows[-1] if self._rows else None


class InMemoryAnomalyRepository(AnomalyRepository):
    def __init__(self) -> None:
        self._rows: list[Anomaly] = []

    def save(self, anomaly: Anomaly) -> None:
        self._rows.append(anomaly)

    def latest(self, limit: int = 50) -> list[Anomaly]:
        return self._rows[-limit:]


class InMemoryRecommendationRepository(RecommendationRepository):
    def __init__(self) -> None:
        self._rows: list[Recommendation] = []

    def save(self, recommendation: Recommendation) -> None:
        self._rows.append(recommendation)

    def latest(self) -> Optional[Recommendation]:
        return self._rows[-1] if self._rows else None


class InMemoryAlertRepository(AlertRepository):
    def __init__(self) -> None:
        self._rows: list[Alert] = []

    def save(self, alert: Alert) -> None:
        self._rows.append(alert)

    def latest(self, limit: int = 50) -> list[Alert]:
        return list(reversed(self._rows[-limit:]))


class InMemoryThresholdRepository(ThresholdRepository):
    def __init__(self, thresholds: Thresholds | None = None) -> None:
        self._thresholds = thresholds or Thresholds()

    def get(self) -> Thresholds:
        return self._thresholds

    def save(self, thresholds: Thresholds) -> None:
        self._thresholds = thresholds


class InMemoryUserRepository(UserRepository):
    def __init__(self) -> None:
        self._users: dict[str, User] = {}

    def find(self, username: str) -> Optional[User]:
        return self._users.get(username)

    def save(self, user: User) -> None:
        self._users[user.username] = user


class InMemoryAlertNotifier(AlertNotifier):
    def __init__(self) -> None:
        self.sent: list[Alert] = []

    def notify(self, alert: Alert) -> None:
        self.sent.append(alert)

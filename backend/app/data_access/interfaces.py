from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Optional, Sequence

from app.domain.models import (
    Alert,
    Anomaly,
    Prediction,
    Recommendation,
    SensorReading,
    Thresholds,
    User,
)


class ReadingRepository(ABC):
    @abstractmethod
    def save(self, reading: SensorReading) -> bool:
        """Return True if inserted, False if the reading_id already existed."""

    @abstractmethod
    def latest(self, limit: int = 50) -> list[SensorReading]:
        ...

    @abstractmethod
    def latest_for_node(self, node_id: str, limit: int = 50) -> list[SensorReading]:
        ...

    @abstractmethod
    def count(self) -> int:
        ...


class PredictionRepository(ABC):
    @abstractmethod
    def save(self, prediction: Prediction) -> None:
        ...

    @abstractmethod
    def latest(self) -> Optional[Prediction]:
        ...


class AnomalyRepository(ABC):
    @abstractmethod
    def save(self, anomaly: Anomaly) -> None:
        ...

    @abstractmethod
    def latest(self, limit: int = 50) -> list[Anomaly]:
        ...


class RecommendationRepository(ABC):
    @abstractmethod
    def save(self, recommendation: Recommendation) -> None:
        ...

    @abstractmethod
    def latest(self) -> Optional[Recommendation]:
        ...


class AlertRepository(ABC):
    @abstractmethod
    def save(self, alert: Alert) -> None:
        ...

    @abstractmethod
    def latest(self, limit: int = 50) -> list[Alert]:
        ...


class ThresholdRepository(ABC):
    @abstractmethod
    def get(self) -> Thresholds:
        ...

    @abstractmethod
    def save(self, thresholds: Thresholds) -> None:
        ...


class UserRepository(ABC):
    @abstractmethod
    def find(self, username: str) -> Optional[User]:
        ...

    @abstractmethod
    def save(self, user: User) -> None:
        ...


class AlertNotifier(ABC):
    @abstractmethod
    def notify(self, alert: Alert) -> None:
        ...

from __future__ import annotations

from app.data_access.interfaces import ReadingRepository
from app.domain.models import SensorReading


class MonitoringService:
    """Stores readings and ignores duplicates so edge replay stays reliable."""

    def __init__(self, readings: ReadingRepository) -> None:
        self._readings = readings

    def ingest(self, reading: SensorReading) -> bool:
        reading.validate()
        return self._readings.save(reading)

    def recent(self, limit: int = 50) -> list[SensorReading]:
        return self._readings.latest(limit)

    def temperatures(self, node_id: str, limit: int = 30) -> list[float]:
        return [item.temperature_c for item in self._readings.latest_for_node(node_id, limit)]

    def count(self) -> int:
        return self._readings.count()

from __future__ import annotations

from typing import Any

from .reading_buffer import ReadingBuffer


class InMemoryBuffer(ReadingBuffer):
    def __init__(self) -> None:
        self._rows: dict[str, dict[str, Any]] = {}
        self._sent: set[str] = set()

    def save(self, reading: dict[str, Any]) -> None:
        self._rows[reading["reading_id"]] = dict(reading)

    def pending(self, limit: int = 100) -> list[dict[str, Any]]:
        rows = [row for key, row in self._rows.items() if key not in self._sent]
        return rows[:limit]

    def mark_sent(self, reading_id: str) -> None:
        self._sent.add(reading_id)

    def pending_count(self) -> int:
        return len(self.pending(limit=10_000))

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any


class ReadingBuffer(ABC):
    """DIP: EdgeService depends on this interface, not on SQLite."""

    @abstractmethod
    def save(self, reading: dict[str, Any]) -> None:
        ...

    @abstractmethod
    def pending(self, limit: int = 100) -> list[dict[str, Any]]:
        ...

    @abstractmethod
    def mark_sent(self, reading_id: str) -> None:
        ...

    @abstractmethod
    def pending_count(self) -> int:
        ...

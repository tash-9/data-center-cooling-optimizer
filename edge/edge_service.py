from __future__ import annotations

from typing import Any

from buffer.reading_buffer import ReadingBuffer
from mqtt_client import Publisher


class EdgeService:
    """High-level edge logic. Buffer and publisher are injected (DIP)."""

    def __init__(self, buffer: ReadingBuffer, publisher: Publisher, topic: str) -> None:
        self.buffer = buffer
        self.publisher = publisher
        self.topic = topic

    def handle_reading(self, reading: dict[str, Any]) -> bool:
        self.buffer.save(reading)
        return self._try_send(reading)

    def replay_pending(self, limit: int = 100) -> int:
        sent = 0
        for reading in self.buffer.pending(limit):
            if self._try_send(reading):
                sent += 1
            else:
                break
        return sent

    def _try_send(self, reading: dict[str, Any]) -> bool:
        ok = self.publisher.publish(self.topic, reading)
        if ok:
            self.buffer.mark_sent(reading["reading_id"])
        return ok

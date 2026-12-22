from __future__ import annotations

import math
import random
from datetime import datetime, timezone


class RoomSimulator:
    def __init__(self, node_id: str = "edge-1") -> None:
        self.node_id = node_id
        self.counter = 0
        self.temperature = 24.0

    def next_reading(self, spike: bool = False) -> dict:
        self.counter += 1
        drift = math.sin(self.counter / 8) * 0.4
        noise = random.uniform(-0.15, 0.15)
        self.temperature = max(18.0, min(40.0, self.temperature + drift * 0.05 + noise))
        if spike:
            self.temperature = 33.5
        recorded_at = datetime.now(timezone.utc)
        return {
            "reading_id": f"{self.node_id}-{int(recorded_at.timestamp())}-{self.counter}",
            "node_id": self.node_id,
            "temperature_c": round(self.temperature, 2),
            "humidity_pct": round(45 + random.uniform(-3, 3), 2),
            "workload_pct": round(55 + random.uniform(-10, 20), 2),
            "recorded_at": recorded_at.isoformat(),
        }

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


@dataclass(frozen=True)
class SensorReading:
    reading_id: str
    node_id: str
    temperature_c: float
    humidity_pct: float
    workload_pct: float
    recorded_at: datetime

    def validate(self) -> None:
        if not self.reading_id or not self.node_id:
            raise ValueError("reading_id and node_id are required")
        if not -20 <= self.temperature_c <= 80:
            raise ValueError("temperature_c is out of range")
        if not 0 <= self.humidity_pct <= 100:
            raise ValueError("humidity_pct is out of range")
        if not 0 <= self.workload_pct <= 100:
            raise ValueError("workload_pct is out of range")


@dataclass(frozen=True)
class Prediction:
    reading_id: str
    predicted_temp_c: float
    horizon_minutes: int
    model_name: str
    created_at: datetime = field(default_factory=utc_now)


@dataclass(frozen=True)
class Anomaly:
    reading_id: str
    kind: str
    severity: str
    message: str
    created_at: datetime = field(default_factory=utc_now)


@dataclass(frozen=True)
class Recommendation:
    reading_id: str
    action: str
    reason: str
    created_at: datetime = field(default_factory=utc_now)


@dataclass(frozen=True)
class Alert:
    alert_id: str
    reading_id: str
    severity: str
    message: str
    created_at: datetime = field(default_factory=utc_now)


@dataclass(frozen=True)
class Thresholds:
    temp_warn_c: float = 27.0
    temp_crit_c: float = 32.0
    humidity_warn_pct: float = 70.0


@dataclass(frozen=True)
class User:
    username: str
    password_hash: str
    role: str


@dataclass
class Report:
    title: str
    period_start: Optional[datetime] = None
    period_end: Optional[datetime] = None
    charts: list[str] = field(default_factory=list)
    summary: str = ""
    fmt: str = "json"
    generated_at: datetime = field(default_factory=utc_now)
    body: dict = field(default_factory=dict)

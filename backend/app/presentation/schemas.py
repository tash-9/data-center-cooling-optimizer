from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str
    password: str


class LoginResponse(BaseModel):
    token: str
    role: str
    username: str


class ReadingIn(BaseModel):
    reading_id: str
    node_id: str
    temperature_c: float
    humidity_pct: float
    workload_pct: float
    recorded_at: Optional[datetime] = None


class ThresholdIn(BaseModel):
    temp_warn_c: float = Field(gt=0)
    temp_crit_c: float = Field(gt=0)
    humidity_warn_pct: float = Field(gt=0, le=100)


class ReportQuery(BaseModel):
    hours: int = 1
    fmt: str = "json"

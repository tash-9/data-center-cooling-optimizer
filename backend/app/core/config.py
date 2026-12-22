from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class AppConfig:
    storage: str
    sqlite_path: str
    prediction_model: str
    mqtt_enabled: bool
    mqtt_host: str
    mqtt_port: int
    mqtt_topic: str
    token_secret: str
    temp_warn_c: float
    temp_crit_c: float


def load_config(env: dict[str, str] | None = None) -> AppConfig:
    source = env if env is not None else os.environ
    backend_root = Path(__file__).resolve().parents[2]
    default_db = str(backend_root / "data" / "cooling.db")
    return AppConfig(
        storage=source.get("STORAGE", "sqlite").lower(),
        sqlite_path=source.get("SQLITE_PATH", default_db),
        prediction_model=source.get("PREDICTION_MODEL", "linear").lower(),
        mqtt_enabled=source.get("MQTT_ENABLED", "false").lower() in {"1", "true", "yes"},
        mqtt_host=source.get("MQTT_HOST", "localhost"),
        mqtt_port=int(source.get("MQTT_PORT", "1883")),
        mqtt_topic=source.get("MQTT_TOPIC", "datacenter/room1/readings"),
        token_secret=source.get("TOKEN_SECRET", "dev-secret"),
        temp_warn_c=float(source.get("TEMP_WARN_C", "27")),
        temp_crit_c=float(source.get("TEMP_CRIT_C", "32")),
    )

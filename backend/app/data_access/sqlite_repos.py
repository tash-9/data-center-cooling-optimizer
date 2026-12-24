from __future__ import annotations

from datetime import datetime
from typing import Optional

from app.database.connection import SqliteDatabase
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
    AlertRepository,
    AnomalyRepository,
    PredictionRepository,
    ReadingRepository,
    RecommendationRepository,
    ThresholdRepository,
    UserRepository,
)


def _parse_dt(value: str) -> datetime:
    return datetime.fromisoformat(value)


class SqliteReadingRepository(ReadingRepository):
    def __init__(self, db: SqliteDatabase) -> None:
        self.db = db

    def save(self, reading: SensorReading) -> bool:
        cur = self.db.conn.execute(
            """
            INSERT OR IGNORE INTO readings
            (reading_id, node_id, temperature_c, humidity_pct, workload_pct, recorded_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                reading.reading_id,
                reading.node_id,
                reading.temperature_c,
                reading.humidity_pct,
                reading.workload_pct,
                reading.recorded_at.isoformat(),
            ),
        )
        self.db.conn.commit()
        return cur.rowcount == 1

    def latest(self, limit: int = 50) -> list[SensorReading]:
        rows = self.db.conn.execute(
            "SELECT * FROM readings ORDER BY recorded_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        readings = [
            SensorReading(
                reading_id=row["reading_id"],
                node_id=row["node_id"],
                temperature_c=row["temperature_c"],
                humidity_pct=row["humidity_pct"],
                workload_pct=row["workload_pct"],
                recorded_at=_parse_dt(row["recorded_at"]),
            )
            for row in rows
        ]
        return list(reversed(readings))

    def latest_for_node(self, node_id: str, limit: int = 50) -> list[SensorReading]:
        rows = self.db.conn.execute(
            "SELECT * FROM readings WHERE node_id = ? ORDER BY recorded_at DESC LIMIT ?",
            (node_id, limit),
        ).fetchall()
        readings = [
            SensorReading(
                reading_id=row["reading_id"],
                node_id=row["node_id"],
                temperature_c=row["temperature_c"],
                humidity_pct=row["humidity_pct"],
                workload_pct=row["workload_pct"],
                recorded_at=_parse_dt(row["recorded_at"]),
            )
            for row in rows
        ]
        return list(reversed(readings))

    def count(self) -> int:
        row = self.db.conn.execute("SELECT COUNT(*) AS n FROM readings").fetchone()
        return int(row["n"])


class SqlitePredictionRepository(PredictionRepository):
    def __init__(self, db: SqliteDatabase) -> None:
        self.db = db

    def save(self, prediction: Prediction) -> None:
        self.db.conn.execute(
            """
            INSERT INTO predictions
            (reading_id, predicted_temp_c, horizon_minutes, model_name, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                prediction.reading_id,
                prediction.predicted_temp_c,
                prediction.horizon_minutes,
                prediction.model_name,
                prediction.created_at.isoformat(),
            ),
        )
        self.db.conn.commit()

    def latest(self) -> Optional[Prediction]:
        row = self.db.conn.execute(
            "SELECT * FROM predictions ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if not row:
            return None
        return Prediction(
            reading_id=row["reading_id"],
            predicted_temp_c=row["predicted_temp_c"],
            horizon_minutes=row["horizon_minutes"],
            model_name=row["model_name"],
            created_at=_parse_dt(row["created_at"]),
        )


class SqliteAnomalyRepository(AnomalyRepository):
    def __init__(self, db: SqliteDatabase) -> None:
        self.db = db

    def save(self, anomaly: Anomaly) -> None:
        self.db.conn.execute(
            """
            INSERT INTO anomalies (reading_id, kind, severity, message, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                anomaly.reading_id,
                anomaly.kind,
                anomaly.severity,
                anomaly.message,
                anomaly.created_at.isoformat(),
            ),
        )
        self.db.conn.commit()

    def latest(self, limit: int = 50) -> list[Anomaly]:
        rows = self.db.conn.execute(
            "SELECT * FROM anomalies ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [
            Anomaly(
                reading_id=row["reading_id"],
                kind=row["kind"],
                severity=row["severity"],
                message=row["message"],
                created_at=_parse_dt(row["created_at"]),
            )
            for row in rows
        ]


class SqliteRecommendationRepository(RecommendationRepository):
    def __init__(self, db: SqliteDatabase) -> None:
        self.db = db

    def save(self, recommendation: Recommendation) -> None:
        self.db.conn.execute(
            """
            INSERT INTO recommendations (reading_id, action, reason, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (
                recommendation.reading_id,
                recommendation.action,
                recommendation.reason,
                recommendation.created_at.isoformat(),
            ),
        )
        self.db.conn.commit()

    def latest(self) -> Optional[Recommendation]:
        row = self.db.conn.execute(
            "SELECT * FROM recommendations ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if not row:
            return None
        return Recommendation(
            reading_id=row["reading_id"],
            action=row["action"],
            reason=row["reason"],
            created_at=_parse_dt(row["created_at"]),
        )


class SqliteAlertRepository(AlertRepository):
    def __init__(self, db: SqliteDatabase) -> None:
        self.db = db

    def save(self, alert: Alert) -> None:
        self.db.conn.execute(
            """
            INSERT INTO alerts (alert_id, reading_id, severity, message, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                alert.alert_id,
                alert.reading_id,
                alert.severity,
                alert.message,
                alert.created_at.isoformat(),
            ),
        )
        self.db.conn.commit()

    def latest(self, limit: int = 50) -> list[Alert]:
        rows = self.db.conn.execute(
            "SELECT * FROM alerts ORDER BY created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [
            Alert(
                alert_id=row["alert_id"],
                reading_id=row["reading_id"],
                severity=row["severity"],
                message=row["message"],
                created_at=_parse_dt(row["created_at"]),
            )
            for row in rows
        ]


class SqliteThresholdRepository(ThresholdRepository):
    def __init__(self, db: SqliteDatabase, defaults: Thresholds) -> None:
        self.db = db
        if self.db.conn.execute("SELECT id FROM thresholds WHERE id = 1").fetchone() is None:
            self.save(defaults)

    def get(self) -> Thresholds:
        row = self.db.conn.execute("SELECT * FROM thresholds WHERE id = 1").fetchone()
        return Thresholds(
            temp_warn_c=row["temp_warn_c"],
            temp_crit_c=row["temp_crit_c"],
            humidity_warn_pct=row["humidity_warn_pct"],
        )

    def save(self, thresholds: Thresholds) -> None:
        self.db.conn.execute(
            """
            INSERT INTO thresholds (id, temp_warn_c, temp_crit_c, humidity_warn_pct)
            VALUES (1, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                temp_warn_c = excluded.temp_warn_c,
                temp_crit_c = excluded.temp_crit_c,
                humidity_warn_pct = excluded.humidity_warn_pct
            """,
            (thresholds.temp_warn_c, thresholds.temp_crit_c, thresholds.humidity_warn_pct),
        )
        self.db.conn.commit()


class SqliteUserRepository(UserRepository):
    def __init__(self, db: SqliteDatabase) -> None:
        self.db = db

    def find(self, username: str) -> Optional[User]:
        row = self.db.conn.execute(
            "SELECT * FROM users WHERE username = ?",
            (username,),
        ).fetchone()
        if not row:
            return None
        return User(username=row["username"], password_hash=row["password_hash"], role=row["role"])

    def save(self, user: User) -> None:
        self.db.conn.execute(
            """
            INSERT INTO users (username, password_hash, role)
            VALUES (?, ?, ?)
            ON CONFLICT(username) DO UPDATE SET
                password_hash = excluded.password_hash,
                role = excluded.role
            """,
            (user.username, user.password_hash, user.role),
        )
        self.db.conn.commit()

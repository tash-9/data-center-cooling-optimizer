from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

from .reading_buffer import ReadingBuffer


class SQLiteBuffer(ReadingBuffer):
    def __init__(self, path: str) -> None:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute(
            """
            CREATE TABLE IF NOT EXISTS buffered_readings (
                reading_id TEXT PRIMARY KEY,
                payload TEXT NOT NULL,
                sent INTEGER NOT NULL DEFAULT 0
            )
            """
        )
        self.conn.commit()

    def save(self, reading: dict[str, Any]) -> None:
        self.conn.execute(
            "INSERT OR REPLACE INTO buffered_readings (reading_id, payload, sent) VALUES (?, ?, 0)",
            (reading["reading_id"], json.dumps(reading)),
        )
        self.conn.commit()

    def pending(self, limit: int = 100) -> list[dict[str, Any]]:
        rows = self.conn.execute(
            "SELECT payload FROM buffered_readings WHERE sent = 0 ORDER BY reading_id LIMIT ?",
            (limit,),
        ).fetchall()
        return [json.loads(row["payload"]) for row in rows]

    def mark_sent(self, reading_id: str) -> None:
        # Reliability: delete/mark only after the cloud path accepted the publish.
        self.conn.execute(
            "UPDATE buffered_readings SET sent = 1 WHERE reading_id = ?",
            (reading_id,),
        )
        self.conn.commit()

    def pending_count(self) -> int:
        row = self.conn.execute(
            "SELECT COUNT(*) AS n FROM buffered_readings WHERE sent = 0"
        ).fetchone()
        return int(row["n"])

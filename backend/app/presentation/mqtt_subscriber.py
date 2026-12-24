from __future__ import annotations

import json
import time
from datetime import datetime

from app.domain.models import SensorReading


class MqttSubscriber:
    """Presentation adapter: MQTT payload in, ProcessReadingUseCase out. No SQL here."""

    def __init__(self, ingest, host: str, port: int, topic: str) -> None:
        self._ingest = ingest
        self._host = host
        self._port = port
        self._topic = topic
        self._client = None

    def start(self) -> None:
        import paho.mqtt.client as mqtt

        client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="cloud-backend")
        client.on_connect = self._on_connect
        client.on_message = self._on_message
        client.reconnect_delay_set(min_delay=1, max_delay=30)
        self._client = client

        delay = 1.0
        while True:
            try:
                client.connect(self._host, self._port, keepalive=30)
                break
            except Exception as exc:
                print(f"MQTT broker {self._host}:{self._port} not ready ({exc}); retrying in {delay:.0f}s")
                time.sleep(delay)
                delay = min(delay * 2, 30)

        client.loop_start()

    def stop(self) -> None:
        if self._client is not None:
            self._client.loop_stop()
            self._client.disconnect()
            self._client = None

    def _on_connect(self, client, userdata, flags, reason_code, properties=None) -> None:
        if getattr(reason_code, "is_failure", False) or (
            not hasattr(reason_code, "is_failure") and reason_code != 0
        ):
            return
        client.subscribe(self._topic)

    def _on_message(self, client, userdata, message) -> None:
        payload = json.loads(message.payload.decode())
        reading = SensorReading(
            reading_id=payload["reading_id"],
            node_id=payload["node_id"],
            temperature_c=float(payload["temperature_c"]),
            humidity_pct=float(payload["humidity_pct"]),
            workload_pct=float(payload["workload_pct"]),
            recorded_at=datetime.fromisoformat(payload["recorded_at"]),
        )
        self._ingest.execute(reading)

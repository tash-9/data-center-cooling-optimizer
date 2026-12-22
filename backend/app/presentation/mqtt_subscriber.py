from __future__ import annotations

import json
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
        client.on_message = self._on_message
        client.connect(self._host, self._port, keepalive=30)
        client.subscribe(self._topic)
        client.loop_start()
        self._client = client

    def stop(self) -> None:
        if self._client is not None:
            self._client.loop_stop()
            self._client.disconnect()
            self._client = None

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

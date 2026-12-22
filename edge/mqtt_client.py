from __future__ import annotations

import json
import threading
from typing import Any, Protocol


class Publisher(Protocol):
    def publish(self, topic: str, payload: dict[str, Any]) -> bool:
        ...


class MqttConnectionManager:
    """SINGLETON: one shared broker connection for live publish and buffer replay."""

    _instance: "MqttConnectionManager | None" = None
    _lock = threading.Lock()

    def __init__(self) -> None:
        self._client = None
        self._connected = False

    @classmethod
    def get_instance(cls) -> "MqttConnectionManager":
        with cls._lock:
            if cls._instance is None:
                cls._instance = cls()
            return cls._instance

    @classmethod
    def reset_for_testing(cls) -> None:
        with cls._lock:
            cls._instance = None

    def connect(self, host: str, port: int, client_id: str = "edge-node-1") -> bool:
        try:
            import paho.mqtt.client as mqtt

            client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=client_id)
            client.connect(host, port, keepalive=30)
            client.loop_start()
            self._client = client
            self._connected = True
            return True
        except Exception:
            self._connected = False
            return False

    def publish(self, topic: str, payload: dict[str, Any]) -> bool:
        if not self._connected or self._client is None:
            return False
        try:
            info = self._client.publish(topic, json.dumps(payload), qos=1)
            info.wait_for_publish(timeout=2)
            return info.is_published()
        except Exception:
            self._connected = False
            return False


class FakePublisher:
    def __init__(self, online: bool = True) -> None:
        self.online = online
        self.published: list[tuple[str, dict[str, Any]]] = []

    def publish(self, topic: str, payload: dict[str, Any]) -> bool:
        if not self.online:
            return False
        self.published.append((topic, payload))
        return True

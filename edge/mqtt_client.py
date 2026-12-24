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
        self._client_id: str | None = None

    @classmethod
    def get_instance(cls) -> "MqttConnectionManager":
        with cls._lock:
            if cls._instance is None:
                cls._instance = cls()
            return cls._instance

    @classmethod
    def reset_for_testing(cls) -> None:
        with cls._lock:
            if cls._instance is not None:
                cls._instance._close_client()
            cls._instance = None

    def connect(self, host: str, port: int, client_id: str = "edge-node-1") -> bool:
        try:
            import paho.mqtt.client as mqtt

            if self._client is None or self._client_id != client_id:
                self._close_client()
                self._client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=client_id)
                self._client_id = client_id
            else:
                self._stop_loop()

            self._client.connect(host, port, keepalive=30)
            self._client.loop_start()
            self._connected = True
            return True
        except Exception:
            self._connected = False
            self._stop_loop()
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

    def _stop_loop(self) -> None:
        if self._client is None:
            return
        try:
            self._client.loop_stop()
        except Exception:
            pass
        try:
            self._client.disconnect()
        except Exception:
            pass

    def _close_client(self) -> None:
        self._stop_loop()
        self._client = None
        self._client_id = None
        self._connected = False


class FakePublisher:
    def __init__(self, online: bool = True) -> None:
        self.online = online
        self.published: list[tuple[str, dict[str, Any]]] = []

    def publish(self, topic: str, payload: dict[str, Any]) -> bool:
        if not self.online:
            return False
        self.published.append((topic, payload))
        return True

import paho.mqtt.client as mqtt

from app.presentation.mqtt_subscriber import MqttSubscriber


class _FakeIngest:
    def execute(self, reading) -> None:
        return None


class _FakeClient:
    def __init__(self, *args, **kwargs) -> None:
        self.connect_attempts = 0
        self.fail_times = 0
        self.subscribed: list[str] = []
        self.on_connect = None
        self.on_message = None
        self.loop_started = False

    def reconnect_delay_set(self, min_delay=1, max_delay=30) -> None:
        return None

    def connect(self, host, port, keepalive=30) -> None:
        self.connect_attempts += 1
        if self.connect_attempts <= self.fail_times:
            raise ConnectionRefusedError("broker not ready")

    def loop_start(self) -> None:
        self.loop_started = True

    def loop_stop(self) -> None:
        self.loop_started = False

    def disconnect(self) -> None:
        return None

    def subscribe(self, topic: str) -> None:
        self.subscribed.append(topic)


def test_mqtt_start_retries_until_broker_accepts(monkeypatch):
    fake = _FakeClient()
    fake.fail_times = 2
    monkeypatch.setattr(mqtt, "Client", lambda *args, **kwargs: fake)
    monkeypatch.setattr("app.presentation.mqtt_subscriber.time.sleep", lambda _seconds: None)

    subscriber = MqttSubscriber(_FakeIngest(), "localhost", 1883, "datacenter/room1/readings")
    subscriber.start()

    assert fake.connect_attempts == 3
    assert fake.loop_started is True
    subscriber.stop()


def test_mqtt_resubscribes_on_every_connect():
    fake = _FakeClient()
    subscriber = MqttSubscriber(_FakeIngest(), "localhost", 1883, "datacenter/room1/readings")
    subscriber._on_connect(fake, None, None, 0, None)
    subscriber._on_connect(fake, None, None, 0, None)
    assert fake.subscribed == ["datacenter/room1/readings", "datacenter/room1/readings"]

from buffer.in_memory_buffer import InMemoryBuffer
from buffer.sqlite_buffer import SQLiteBuffer
from edge_service import EdgeService
from mqtt_client import FakePublisher, MqttConnectionManager
from simulator import RoomSimulator


def _reading(reading_id: str) -> dict:
    return {
        "reading_id": reading_id,
        "node_id": "edge-1",
        "temperature_c": 24.0,
        "humidity_pct": 45.0,
        "workload_pct": 50.0,
        "recorded_at": "2026-12-22T00:00:00+00:00",
    }


def test_edge_service_works_with_in_memory_buffer():
    publisher = FakePublisher(online=True)
    service = EdgeService(InMemoryBuffer(), publisher, "datacenter/room1/readings")
    assert service.handle_reading(_reading("a1")) is True
    assert publisher.published[0][1]["reading_id"] == "a1"


def test_offline_edge_keeps_readings_then_replays():
    buffer = InMemoryBuffer()
    publisher = FakePublisher(online=False)
    service = EdgeService(buffer, publisher, "datacenter/room1/readings")
    service.handle_reading(_reading("b1"))
    service.handle_reading(_reading("b2"))
    assert buffer.pending_count() == 2
    publisher.online = True
    assert service.replay_pending() == 2
    assert buffer.pending_count() == 0
    assert len(publisher.published) == 2


def test_sqlite_buffer_survives_and_marks_sent(tmp_path):
    path = tmp_path / "edge.db"
    buffer = SQLiteBuffer(str(path))
    buffer.save(_reading("c1"))
    assert buffer.pending_count() == 1
    buffer.mark_sent("c1")
    assert buffer.pending_count() == 0


def test_mqtt_manager_is_singleton():
    MqttConnectionManager.reset_for_testing()
    first = MqttConnectionManager.get_instance()
    second = MqttConnectionManager.get_instance()
    assert first is second
    MqttConnectionManager.reset_for_testing()


def test_simulator_ids_are_unique():
    simulator = RoomSimulator("edge-1")
    ids = {simulator.next_reading()["reading_id"] for _ in range(5)}
    assert len(ids) == 5

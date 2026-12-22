from __future__ import annotations

import os
import time

from buffer.sqlite_buffer import SQLiteBuffer
from edge_service import EdgeService
from mqtt_client import MqttConnectionManager
from simulator import RoomSimulator


def main() -> None:
    node_id = os.getenv("NODE_ID", "edge-1")
    topic = os.getenv("MQTT_TOPIC", "datacenter/room1/readings")
    host = os.getenv("MQTT_HOST", "localhost")
    port = int(os.getenv("MQTT_PORT", "1883"))
    interval = float(os.getenv("INTERVAL_SECONDS", "10"))
    db_path = os.getenv("EDGE_DB", os.path.join(os.path.dirname(__file__), "data", "edge_buffer.db"))

    buffer = SQLiteBuffer(db_path)
    publisher = MqttConnectionManager.get_instance()
    publisher.connect(host, port, client_id=node_id)
    service = EdgeService(buffer, publisher, topic)
    simulator = RoomSimulator(node_id)
    backoff = 1.0

    print(f"edge node {node_id} started; interval={interval}s")
    while True:
        reading = simulator.next_reading()
        sent = service.handle_reading(reading)
        if sent:
            replayed = service.replay_pending()
            backoff = 1.0
            print(f"published {reading['reading_id']} temp={reading['temperature_c']} replayed={replayed}")
        else:
            publisher.connect(host, port, client_id=node_id)
            print(f"buffered {reading['reading_id']} pending={buffer.pending_count()} retry_in={backoff:.0f}s")
            time.sleep(backoff)
            backoff = min(backoff * 2, 30)
            continue
        time.sleep(interval)


if __name__ == "__main__":
    main()

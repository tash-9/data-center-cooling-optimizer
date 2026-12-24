from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.composition.container import build_container


def _auth_client():
    container = build_container({"STORAGE": "memory", "TOKEN_SECRET": "test-secret"})
    client = TestClient(container.app)
    token = client.post("/auth/login", json={"username": "admin", "password": "admin123"}).json()["token"]
    return client, {"Authorization": f"Bearer {token}"}, container


def _reading(reading_id: str, temperature: float, node_id: str = "edge-1") -> dict:
    return {
        "reading_id": reading_id,
        "node_id": node_id,
        "temperature_c": temperature,
        "humidity_pct": 45,
        "workload_pct": 50,
        "recorded_at": datetime.now(timezone.utc).isoformat(),
    }


def test_normal_reading_gets_prediction_and_recommendation():
    client, headers, container = _auth_client()
    response = client.post("/readings", headers=headers, json=_reading("r1", 24.0))
    assert response.status_code == 200
    body = response.json()
    assert body["stored"] is True
    assert body["prediction"]["horizon_minutes"] == 15
    assert body["recommendation"]["action"] in {"maintain", "watch_workload", "increase_cooling"}
    assert container.monitoring.count() == 1


def test_duplicate_reading_id_creates_one_row():
    client, headers, container = _auth_client()
    first = client.post("/readings", headers=headers, json=_reading("dup-1", 24.0))
    second = client.post("/readings", headers=headers, json=_reading("dup-1", 24.5))
    assert first.json()["stored"] is True
    assert second.json()["duplicate"] is True
    assert container.monitoring.count() == 1


def test_temperature_spike_raises_alert_and_cooling_recommendation():
    client, headers, _ = _auth_client()
    response = client.post("/readings", headers=headers, json=_reading("hot-1", 33.5))
    body = response.json()
    assert body["anomaly"]["severity"] == "critical"
    assert body["alert"]["severity"] == "critical"
    assert body["recommendation"]["action"] == "increase_cooling"
    alerts = client.get("/alerts", headers=headers).json()["alerts"]
    assert len(alerts) == 1


def test_report_is_built_after_readings():
    client, headers, _ = _auth_client()
    client.post("/readings", headers=headers, json=_reading("r-report", 24.2))
    report = client.get("/reports", headers=headers).json()
    assert report["summary"]
    assert "temperature" in report["charts"]
    assert report["body"]["reading_count"] == 1


def test_forecast_history_is_filtered_by_node():
    client, headers, container = _auth_client()
    client.post("/readings", headers=headers, json=_reading("n1-a", 24.0, "edge-1"))
    client.post("/readings", headers=headers, json=_reading("n2-a", 40.0, "edge-2"))
    client.post("/readings", headers=headers, json=_reading("n1-b", 24.2, "edge-1"))
    client.post("/readings", headers=headers, json=_reading("n2-b", 41.0, "edge-2"))
    assert container.monitoring.temperatures("edge-1") == [24.0, 24.2]
    assert container.monitoring.temperatures("edge-2") == [40.0, 41.0]

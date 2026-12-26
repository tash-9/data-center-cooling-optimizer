import os

from fastapi.testclient import TestClient

from services.prediction.app import app

os.environ["SERVICE_KEY"] = "test-service-key"
client = TestClient(app)
AUTH = {"x-service-key": "test-service-key"}


def test_health_is_ok() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_predict_returns_a_forecast() -> None:
    response = client.post("/predict", json={"model": "linear", "temperatures": [24.2, 33.4]}, headers=AUTH)
    assert response.status_code == 200
    body = response.json()
    assert body["model"] == "linear"
    assert 29.4 <= body["value"] <= 37.4
    assert "instance" in body
    assert body["duration_ms"] >= 0


def test_predict_rejects_a_long_temperature_list() -> None:
    response = client.post("/predict", json={"model": "linear", "temperatures": [24.0] * 121}, headers=AUTH)
    assert response.status_code == 422


def test_predict_rejects_missing_or_invalid_service_key() -> None:
    missing = client.post("/predict", json={"model": "linear", "temperatures": [24.0]})
    invalid = client.post(
        "/predict",
        json={"model": "linear", "temperatures": [24.0]},
        headers={"x-service-key": "wrong"},
    )
    assert missing.status_code == 401
    assert invalid.status_code == 401


def test_predict_rejects_an_unknown_model() -> None:
    response = client.post("/predict", json={"model": "mystery", "temperatures": [24.0]}, headers=AUTH)
    assert response.status_code == 422
    assert response.json()["detail"] == "unknown model"


def test_metrics_are_available() -> None:
    response = client.get("/metrics")
    assert response.status_code == 200
    assert "requests_total" in response.json()

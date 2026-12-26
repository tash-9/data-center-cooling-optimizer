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


def test_predict_rejects_bad_input() -> None:
    empty = client.post("/predict", json={"model": "linear", "temperatures": []}, headers=AUTH)
    nan = client.post(
        "/predict",
        content='{"model":"linear","temperatures":[NaN]}',
        headers={**AUTH, "content-type": "application/json"},
    )
    too_hot = client.post("/predict", json={"model": "linear", "temperatures": [999]}, headers=AUTH)
    assert empty.status_code == 422
    assert nan.status_code == 422
    assert too_hot.status_code == 422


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


def test_compare_uses_the_same_test_data_for_three_methods() -> None:
    denied = client.get("/compare")
    assert denied.status_code == 401
    response = client.get("/compare", headers=AUTH)
    assert response.status_code == 200
    body = response.json()
    methods = body["methods"]
    assert body["same_test_data"] is True
    assert set(methods) == {"repeat_last_reading", "linear", "forest"}
    samples = {methods[name]["samples"] for name in methods}
    assert len(samples) == 1
    assert methods["repeat_last_reading"]["mae"] >= 0
    assert methods["linear"]["mae"] >= 0
    assert methods["forest"]["mae"] >= 0

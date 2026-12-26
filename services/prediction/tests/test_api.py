from fastapi.testclient import TestClient

from services.prediction.app import app

client = TestClient(app)


def test_health_is_ok() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_predict_returns_a_forecast() -> None:
    response = client.post("/predict", json={"model": "linear", "temperatures": [24.2, 33.4]})
    assert response.status_code == 200
    body = response.json()
    assert body["model"] == "linear"
    assert 29.4 <= body["value"] <= 37.4


def test_predict_rejects_a_long_temperature_list() -> None:
    response = client.post("/predict", json={"model": "linear", "temperatures": [24.0] * 121})
    assert response.status_code == 422

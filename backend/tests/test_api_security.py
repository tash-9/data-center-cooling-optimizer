from fastapi.testclient import TestClient

from app.composition.container import build_container


def _client() -> TestClient:
    container = build_container({"STORAGE": "memory", "TOKEN_SECRET": "test-secret"})
    return TestClient(container.app)


def _login(client: TestClient, username: str, password: str) -> str:
    response = client.post("/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200
    return response.json()["token"]


def test_health_is_public():
    client = _client()
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["version"] == "0.3.0-week3"


def test_protected_routes_need_token():
    client = _client()
    for path in ("/readings", "/alerts", "/reports", "/thresholds"):
        assert client.get(path).status_code == 401


def test_login_rejects_bad_password():
    client = _client()
    response = client.post("/auth/login", json={"username": "admin", "password": "wrong"})
    assert response.status_code == 401


def test_passwords_are_stored_hashed():
    container = build_container({"STORAGE": "memory", "TOKEN_SECRET": "test-secret"})
    admin = container.users.find("admin")
    assert admin is not None
    assert admin.password_hash != "admin123"
    assert "$" in admin.password_hash


def test_operator_cannot_change_thresholds():
    client = _client()
    token = _login(client, "operator", "operator123")
    response = client.put(
        "/thresholds",
        headers={"Authorization": f"Bearer {token}"},
        json={"temp_warn_c": 26, "temp_crit_c": 31, "humidity_warn_pct": 65},
    )
    assert response.status_code == 403


def test_admin_can_change_thresholds():
    client = _client()
    token = _login(client, "admin", "admin123")
    response = client.put(
        "/thresholds",
        headers={"Authorization": f"Bearer {token}"},
        json={"temp_warn_c": 26, "temp_crit_c": 31, "humidity_warn_pct": 65},
    )
    assert response.status_code == 200
    assert response.json()["temp_warn_c"] == 26

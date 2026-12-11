import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app.core.config import Settings
from app.main import create_app
from tests.conftest import TEST_KEY


def test_health_is_public(client: TestClient) -> None:
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_ping_without_key_is_unauthorized(client: TestClient) -> None:
    res = client.get("/v1/ping")
    assert res.status_code == 401
    assert res.json() == {
        "error": {"code": "UNAUTHORIZED", "message": "missing or invalid X-Internal-Key"}
    }


def test_ping_with_wrong_key_is_unauthorized(client: TestClient) -> None:
    res = client.get("/v1/ping", headers={"X-Internal-Key": "wrong"})
    assert res.status_code == 401


def test_ping_with_valid_key(client: TestClient) -> None:
    res = client.get("/v1/ping", headers={"X-Internal-Key": TEST_KEY})
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_unknown_route_uses_error_format(client: TestClient) -> None:
    res = client.get("/nope")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "NOT_FOUND"


def test_cors_allows_only_configured_origin(client: TestClient) -> None:
    allowed = client.options(
        "/health",
        headers={"Origin": "https://crux.example", "Access-Control-Request-Method": "GET"},
    )
    assert allowed.headers.get("access-control-allow-origin") == "https://crux.example"

    blocked = client.options(
        "/health",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
    )
    assert "access-control-allow-origin" not in blocked.headers


def test_short_internal_key_is_rejected() -> None:
    with pytest.raises(ValidationError):
        Settings(internal_key=SecretStr("too-short"))


def test_env_values_tolerate_paste_artifacts(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INTERNAL_KEY", f"  {TEST_KEY}\n")
    monkeypatch.setenv("ALLOWED_ORIGINS", ' "https://crux.example/" , https://b.example ')
    s = Settings(_env_file=None)
    assert s.internal_key.get_secret_value() == TEST_KEY
    assert s.cors_origins == ["https://crux.example", "https://b.example"]


def test_docs_disabled_by_default(client: TestClient) -> None:
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404


def test_docs_can_be_enabled() -> None:
    app = create_app(Settings(internal_key=SecretStr(TEST_KEY), enable_docs=True))
    c = TestClient(app)
    assert c.get("/docs").status_code == 200
    assert c.get("/openapi.json").status_code == 200

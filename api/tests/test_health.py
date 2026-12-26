import json
import logging
import uuid

from httpx import AsyncClient

from app.core.logging import JsonFormatter, request_id_ctx
from app.services import health_service


async def test_live(client: AsyncClient) -> None:
    response = await client.get("/health/live")
    assert response.status_code == 200
    assert response.json() == {"status": "alive"}


async def test_ready_checks_real_dependencies(client: AsyncClient) -> None:
    response = await client.get("/health/ready")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "ready"
    assert set(body["checks"]) == {"postgres", "redis", "minio"}
    for check in body["checks"].values():
        assert check["status"] == "ok"
        assert check["error"] is None


async def test_ready_returns_503_when_dependency_fails(client: AsyncClient, monkeypatch) -> None:
    async def broken() -> None:
        raise ConnectionError("redis unreachable")

    monkeypatch.setitem(health_service.CHECKS, "redis", broken)
    response = await client.get("/health/ready")
    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "not_ready"
    assert body["checks"]["redis"]["status"] == "error"
    assert "redis unreachable" in body["checks"]["redis"]["error"]
    assert body["checks"]["postgres"]["status"] == "ok"


async def test_request_id_is_generated(client: AsyncClient) -> None:
    response = await client.get("/health/live")
    request_id = response.headers["X-Request-ID"]
    assert uuid.UUID(request_id)


async def test_request_id_is_propagated(client: AsyncClient) -> None:
    response = await client.get("/health/live", headers={"X-Request-ID": "abc-123.trace"})
    assert response.headers["X-Request-ID"] == "abc-123.trace"


async def test_invalid_request_id_is_replaced(client: AsyncClient) -> None:
    response = await client.get("/health/live", headers={"X-Request-ID": "bad id\twith spaces"})
    assert response.headers["X-Request-ID"] != "bad id\twith spaces"
    assert uuid.UUID(response.headers["X-Request-ID"])


async def test_access_log_is_structured_json_with_request_id(client: AsyncClient, caplog) -> None:
    with caplog.at_level(logging.INFO, logger="folio.access"):
        await client.get("/health/live", headers={"X-Request-ID": "log-test-1"})
    records = [r for r in caplog.records if r.name == "folio.access"]
    assert records
    payload = json.loads(JsonFormatter().format(records[-1]))
    assert payload["message"] == "request completed"
    assert payload["path"] == "/health/live"
    assert payload["status_code"] == 200
    assert "duration_ms" in payload


def test_json_formatter_uses_request_id_context() -> None:
    token = request_id_ctx.set("ctx-42")
    try:
        record = logging.LogRecord("folio", logging.INFO, __file__, 1, "hello", (), None)
        payload = json.loads(JsonFormatter().format(record))
    finally:
        request_id_ctx.reset(token)
    assert payload["request_id"] == "ctx-42"
    assert payload["level"] == "INFO"
    assert payload["message"] == "hello"


async def test_cors_allows_configured_frontend_origins(client: AsyncClient) -> None:
    for origin in ("http://localhost:5173", "http://localhost:3000"):
        preflight = await client.options(
            "/api/v1/auth/login",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers.get("access-control-allow-origin") == origin

    denied = await client.options(
        "/api/v1/auth/login",
        headers={
            "Origin": "https://evil.example.com",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert denied.headers.get("access-control-allow-origin") is None

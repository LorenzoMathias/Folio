"""Testes de proteção SSRF, CRUD de webhooks, disparo de alertas HMAC e idempotência 24h."""

import hashlib
import hmac
import ipaddress
import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from httpx import AsyncClient

from app.core.db import SessionLocal
from app.services import alert_service, ssrf
from app.worker import WorkerSettings, check_deadline_alerts
from tests.conftest import AuthUser

DOCS_URL = "/api/v1/documents"
DEADLINES_URL = "/api/v1/deadlines"
WEBHOOKS_URL = "/api/v1/webhooks"
ALERTS_URL = "/api/v1/alerts"


async def _public_resolver(_host: str, _port: int) -> list[ssrf.IPAddress]:
    return [ipaddress.IPv4Address("93.184.216.34")]


async def _private_resolver(_host: str, _port: int) -> list[ssrf.IPAddress]:
    return [ipaddress.IPv4Address("169.254.169.254")]


# ------------------------------------------------------------------ SSRF
@pytest.mark.parametrize(
    "blocked_url",
    [
        "http://localhost/webhook",
        "http://sub.localhost:8000/hook",
        "http://127.0.0.1/hook",
        "http://127.0.0.1:9000/hook",
        "http://[::1]/hook",
        "http://[::ffff:127.0.0.1]/hook",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5/hook",
        "http://172.16.0.10/hook",
        "http://192.168.1.50/hook",
        "http://0.0.0.0/hook",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://db.local/hook",
        "ftp://93.184.216.34/hook",
        "file:///etc/passwd",
        "https://user:pass@93.184.216.34/hook",
    ],
)
async def test_ssrf_blocks_private_and_invalid_urls(blocked_url: str) -> None:
    with pytest.raises(ssrf.SSRFValidationError):
        await ssrf.validate_webhook_url(blocked_url, resolver=_public_resolver)


async def test_ssrf_blocks_dns_resolving_to_private_ip() -> None:
    with pytest.raises(ssrf.SSRFValidationError):
        await ssrf.validate_webhook_url(
            "https://rebind.example.com/hook", resolver=_private_resolver
        )


async def test_ssrf_allows_public_url() -> None:
    url = await ssrf.validate_webhook_url(
        "https://hooks.example.com/folio", resolver=_public_resolver
    )
    assert url == "https://hooks.example.com/folio"


# ------------------------------------------------------------------ Webhooks CRUD & RBAC
async def test_webhooks_crud_ssrf_and_rbac(
    client: AsyncClient,
    admin: AuthUser,
    make_user,
    departments,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(ssrf, "resolve_host", _public_resolver)

    jur_id = departments["juridico"]
    fin_id = departments["financeiro"]
    jur_editor = await make_user("editor", jur_id)
    fin_editor = await make_user("editor", fin_id)
    jur_viewer = await make_user("viewer", jur_id)

    # Viewer não tem permissão em nenhum endpoint de webhook
    assert (await client.get(WEBHOOKS_URL, headers=jur_viewer.headers)).status_code == 403
    assert (
        await client.post(
            WEBHOOKS_URL,
            json={"name": "Viewer Hook", "url": "https://hooks.example.com/v"},
            headers=jur_viewer.headers,
        )
    ).status_code == 403

    # SSRF bloqueado no POST /api/v1/webhooks
    ssrf_resp = await client.post(
        WEBHOOKS_URL,
        json={"name": "Local", "url": "http://127.0.0.1:8000/internal"},
        headers=jur_editor.headers,
    )
    assert ssrf_resp.status_code == 422

    # Editor não pode criar webhook para outro departamento
    cross_create = await client.post(
        WEBHOOKS_URL,
        json={
            "name": "Cross",
            "url": "https://hooks.example.com/cross",
            "department_id": fin_id,
        },
        headers=jur_editor.headers,
    )
    assert cross_create.status_code == 403

    # Editor cria webhook no próprio departamento com secret
    created = await client.post(
        WEBHOOKS_URL,
        json={
            "name": "Slack Jurídico",
            "url": "https://hooks.example.com/juridico",
            "secret": "super-secret-key-123",
        },
        headers=jur_editor.headers,
    )
    assert created.status_code == 201, created.text
    wh = created.json()
    assert wh["department_id"] == jur_id
    assert wh["has_secret"] is True
    assert "secret" not in wh
    assert wh["is_active"] is True

    # Isolamento: editor do financeiro não vê nem altera webhook do jurídico
    assert (await client.get(WEBHOOKS_URL, headers=fin_editor.headers)).json() == []
    assert (
        await client.patch(
            f"{WEBHOOKS_URL}/{wh['id']}", json={"is_active": False}, headers=fin_editor.headers
        )
    ).status_code == 404
    assert (
        await client.delete(f"{WEBHOOKS_URL}/{wh['id']}", headers=fin_editor.headers)
    ).status_code == 404

    # Editor atualiza (e tenta SSRF no PATCH -> 422)
    assert (
        await client.patch(
            f"{WEBHOOKS_URL}/{wh['id']}",
            json={"url": "http://169.254.169.254/latest"},
            headers=jur_editor.headers,
        )
    ).status_code == 422

    updated = await client.patch(
        f"{WEBHOOKS_URL}/{wh['id']}",
        json={"name": "Slack Jurídico V2", "secret": None, "is_active": False},
        headers=jur_editor.headers,
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Slack Jurídico V2"
    assert updated.json()["has_secret"] is False
    assert updated.json()["is_active"] is False

    # Admin enxerga e remove
    assert len((await client.get(WEBHOOKS_URL, headers=admin.headers)).json()) == 1
    assert (
        await client.delete(f"{WEBHOOKS_URL}/{wh['id']}", headers=admin.headers)
    ).status_code == 204
    assert (await client.get(WEBHOOKS_URL, headers=admin.headers)).json() == []


# ------------------------------------------------------------------ Alerts & HMAC & 24h cooldown
async def test_alert_dispatch_hmac_retries_idempotency_and_department_isolation(
    client: AsyncClient,
    admin: AuthUser,
    make_user,
    departments,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(ssrf, "resolve_host", _public_resolver)

    jur_id = departments["juridico"]
    fin_id = departments["financeiro"]
    jur_editor = await make_user("editor", jur_id)
    fin_viewer = await make_user("viewer", fin_id)

    # Cria documento no Jurídico
    doc_resp = await client.post(
        DOCS_URL,
        data={"department_id": jur_id, "title": "Contrato Crítico"},
        files={"file": ("critico.md", b"# Contrato Critico\n\nSem datas.", "text/markdown")},
        headers=admin.headers,
    )
    assert doc_resp.status_code == 201
    doc_id = doc_resp.json()["id"]

    now = datetime.now(UTC)
    today = now.date()

    async def _create_deadline(title: str, delta_days: int, **extra) -> dict:
        payload = {
            "title": title,
            "category": "expiration",
            "due_date": (today + timedelta(days=delta_days)).isoformat(),
            "notify_days_before": 30,
            **extra,
        }
        r = await client.post(f"{DOCS_URL}/{doc_id}/deadlines", json=payload, headers=admin.headers)
        assert r.status_code == 201, r.text
        return r.json()

    d_overdue = await _create_deadline("Vencido", -3, amount_cents=500_000)
    d_due_soon = await _create_deadline("Vencendo em 5 dias", 5)
    await _create_deadline("Longe", 120)  # on_track -> não dispara
    d_completed = await _create_deadline("Já concluído", -1)
    await client.patch(
        f"{DEADLINES_URL}/{d_completed['id']}",
        json={"completed_at": now.isoformat()},
        headers=admin.headers,
    )
    d_pending = await _create_deadline("Pendente revisão", 2)
    await client.patch(
        f"{DEADLINES_URL}/{d_pending['id']}",
        json={"review_status": "pending_review"},
        headers=admin.headers,
    )

    secret = "webhook-hmac-secret-999"
    wh_resp = await client.post(
        WEBHOOKS_URL,
        json={
            "name": "Destino Jurídico",
            "url": "https://hooks.example.com/alerts",
            "secret": secret,
            "department_id": jur_id,
        },
        headers=admin.headers,
    )
    assert wh_resp.status_code == 201
    wh_id = wh_resp.json()["id"]

    # MockTransport simula 1 falha 503 transitória seguida de 200 OK
    received_requests: list[httpx.Request] = []
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        received_requests.append(request)
        if call_count == 1:
            return httpx.Response(503, text="temporary outage")
        return httpx.Response(200, json={"ok": True})

    async with (
        httpx.AsyncClient(transport=httpx.MockTransport(handler)) as mock_http,
        SessionLocal() as session,
    ):
        first_run = await alert_service.check_and_dispatch_alerts(
            session, http_client=mock_http, now=now, retry_backoff=0.0
        )

    assert first_run.checked_deadlines == 2
    assert first_run.alerts_sent == 2
    assert first_run.alerts_failed == 0
    assert first_run.skipped_no_webhooks == 0
    # 1ª entrega falhou com 503 e passou na 2ª tentativa + 2ª entrega passou de primeira = 3 calls
    assert call_count == 3

    # Valida assinatura HMAC-SHA256 e payloads recebidos
    successful_requests = [received_requests[1], received_requests[2]]
    events_seen: dict[str, str] = {}
    for req in successful_requests:
        expected_sig = (
            "sha256=" + hmac.new(secret.encode("utf-8"), req.content, hashlib.sha256).hexdigest()
        )
        assert req.headers["X-Folio-Signature"] == expected_sig
        body = json.loads(req.content)
        assert req.headers["X-Folio-Event"] == body["event"]
        assert body["deadline"]["document_title"] == "Contrato Crítico"
        events_seen[body["deadline"]["id"]] = body["event"]

    assert events_seen == {d_overdue["id"]: "overdue", d_due_soon["id"]: "due_soon"}

    # Idempotência de 24h: rodar novamente 1 hora depois não deve reenviar nada
    async with (
        httpx.AsyncClient(transport=httpx.MockTransport(handler)) as mock_http,
        SessionLocal() as session,
    ):
        second_run = await alert_service.check_and_dispatch_alerts(
            session,
            http_client=mock_http,
            now=now + timedelta(hours=1),
            retry_backoff=0.0,
        )
    assert second_run.checked_deadlines == 0
    assert second_run.alerts_sent == 0
    assert call_count == 3

    # Após 25 horas (fora do cooldown de 24h), dispara novamente
    async with (
        httpx.AsyncClient(transport=httpx.MockTransport(handler)) as mock_http,
        SessionLocal() as session,
    ):
        third_run = await alert_service.check_and_dispatch_alerts(
            session,
            http_client=mock_http,
            now=now + timedelta(hours=25),
            retry_backoff=0.0,
        )
    assert third_run.checked_deadlines == 2
    assert third_run.alerts_sent == 2

    # Verifica histórico via GET /api/v1/alerts e isolamento por departamento
    jur_alerts = (await client.get(ALERTS_URL, headers=jur_editor.headers)).json()
    assert jur_alerts["total"] == 4
    assert all(a["webhook_endpoint_id"] == wh_id for a in jur_alerts["items"])
    assert all(a["status"] == "sent" and a["http_status"] == 200 for a in jur_alerts["items"])

    fin_alerts = (await client.get(ALERTS_URL, headers=fin_viewer.headers)).json()
    assert fin_alerts["total"] == 0


async def test_alert_dispatch_blocks_dns_rebinding_and_logs_failure(
    client: AsyncClient,
    admin: AuthUser,
    departments,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # DNS inicialmente público no cadastro do webhook
    monkeypatch.setattr(ssrf, "resolve_host", _public_resolver)
    jur_id = departments["juridico"]

    doc = (
        await client.post(
            DOCS_URL,
            data={"department_id": jur_id},
            files={"file": ("reb.md", b"# Rebind test", "text/markdown")},
            headers=admin.headers,
        )
    ).json()

    await client.post(
        f"{DOCS_URL}/{doc['id']}/deadlines",
        json={
            "title": "Vencimento urgente",
            "category": "payment",
            "due_date": (datetime.now(UTC).date() + timedelta(days=2)).isoformat(),
        },
        headers=admin.headers,
    )
    await client.post(
        WEBHOOKS_URL,
        json={
            "name": "Rebind Hook",
            "url": "https://rebind.example.com/hook",
            "department_id": jur_id,
        },
        headers=admin.headers,
    )

    # Na hora do disparo, o DNS passa a resolver para IP privado (DNS rebinding)
    monkeypatch.setattr(ssrf, "resolve_host", _private_resolver)

    called = False

    def should_not_be_called(_request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(200)

    async with (
        httpx.AsyncClient(transport=httpx.MockTransport(should_not_be_called)) as mock_http,
        SessionLocal() as session,
    ):
        res = await alert_service.check_and_dispatch_alerts(
            session, http_client=mock_http, retry_backoff=0.0
        )

    assert called is False
    assert res.alerts_sent == 0
    assert res.alerts_failed == 1

    logs = (await client.get(ALERTS_URL, headers=admin.headers)).json()["items"]
    assert len(logs) == 1
    assert logs[0]["status"] == "failed"
    assert logs[0]["http_status"] is None
    assert "SSRF blocked" in logs[0]["error_message"]


async def test_check_alerts_endpoint_rbac_and_worker_cron_registered(
    client: AsyncClient,
    admin: AuthUser,
    make_user,
    departments,
) -> None:
    editor = await make_user("editor", departments["juridico"])
    viewer = await make_user("viewer", departments["juridico"])

    assert (
        await client.post(f"{DEADLINES_URL}/check-alerts", headers=editor.headers)
    ).status_code == 403
    assert (
        await client.post(f"{DEADLINES_URL}/check-alerts", headers=viewer.headers)
    ).status_code == 403

    resp = await client.post(f"{DEADLINES_URL}/check-alerts", headers=admin.headers)
    assert resp.status_code == 200
    assert resp.json() == {
        "checked_deadlines": 0,
        "alerts_sent": 0,
        "alerts_failed": 0,
        "skipped_no_webhooks": 0,
    }

    # Confirma registro do cron job no WorkerSettings do ARQ
    assert any(job.coroutine is check_deadline_alerts for job in WorkerSettings.cron_jobs)


async def test_alert_dispatch_exhausts_retries_on_persistent_500_without_setting_notified(
    client: AsyncClient,
    admin: AuthUser,
    departments,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(ssrf, "resolve_host", _public_resolver)
    jur_id = departments["juridico"]

    doc = (
        await client.post(
            DOCS_URL,
            data={"department_id": jur_id},
            files={"file": ("retry.md", b"# Retry test", "text/markdown")},
            headers=admin.headers,
        )
    ).json()

    deadline = (
        await client.post(
            f"{DOCS_URL}/{doc['id']}/deadlines",
            json={
                "title": "Pagamento atrasado",
                "category": "payment",
                "due_date": (datetime.now(UTC).date() - timedelta(days=1)).isoformat(),
            },
            headers=admin.headers,
        )
    ).json()

    await client.post(
        WEBHOOKS_URL,
        json={
            "name": "Flaky Hook",
            "url": "https://hooks.example.com/always-500",
            "department_id": jur_id,
        },
        headers=admin.headers,
    )

    attempts = 0

    def always_fail(_request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        return httpx.Response(500, text="server error")

    async with (
        httpx.AsyncClient(transport=httpx.MockTransport(always_fail)) as mock_http,
        SessionLocal() as session,
    ):
        res = await alert_service.check_and_dispatch_alerts(
            session, http_client=mock_http, retry_backoff=0.0
        )

    assert attempts == 3
    assert res.alerts_sent == 0
    assert res.alerts_failed == 1

    logs = (await client.get(ALERTS_URL, headers=admin.headers)).json()["items"]
    assert len(logs) == 1
    assert logs[0]["status"] == "failed"
    assert logs[0]["http_status"] == 500

    # last_notified_at permanece None para permitir nova tentativa no próximo ciclo
    deadlines = (
        await client.get(DEADLINES_URL, params={"document_id": doc["id"]}, headers=admin.headers)
    ).json()["items"]
    assert deadlines[0]["id"] == deadline["id"]
    assert deadlines[0]["last_notified_at"] is None

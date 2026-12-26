"""Serviço de checagem de vencimentos, envio de webhooks assinados (HMAC-SHA256) e histórico."""

import asyncio
import hashlib
import hmac
import json
import logging
import math
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import Date, cast, func, literal, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.alert_log import AlertEventType, AlertLog, AlertStatus
from app.models.deadline import Deadline, DeadlineReviewStatus
from app.models.document import Document
from app.models.user import User, UserRole
from app.models.webhook import WebhookEndpoint
from app.schemas.webhook import AlertCheckResponse, AlertLogPage, AlertLogRead
from app.services.ssrf import SSRFValidationError, validate_webhook_url

logger = logging.getLogger("folio.alerts")

MAX_ERROR_LENGTH = 400
_RETRYABLE_STATUS_CODES = frozenset({408, 429, 500, 502, 503, 504})


def sign_payload(secret: str, body: bytes) -> str:
    """Calcula assinatura HMAC-SHA256 no formato `sha256=<hex>`."""
    digest = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def build_alert_payload(
    deadline: Deadline,
    document_title: str,
    event_type: AlertEventType,
    sent_at: datetime,
) -> dict[str, Any]:
    days_remaining = (deadline.due_date - sent_at.date()).days
    return {
        "event": event_type.value,
        "sent_at": sent_at.isoformat(),
        "deadline": {
            "id": str(deadline.id),
            "document_id": str(deadline.document_id),
            "document_title": document_title,
            "department_id": str(deadline.department_id),
            "title": deadline.title,
            "category": deadline.category.value,
            "due_date": deadline.due_date.isoformat(),
            "days_remaining": days_remaining,
            "urgency": event_type.value,
            "amount_cents": deadline.amount_cents,
            "currency": deadline.currency,
            "source_page": deadline.source_page,
        },
    }


async def _send_with_retries(
    client: httpx.AsyncClient,
    url: str,
    body: bytes,
    headers: dict[str, str],
    *,
    max_retries: int,
    backoff_seconds: float,
) -> tuple[AlertStatus, int | None, str | None]:
    last_status: int | None = None
    last_error: str | None = None

    for attempt in range(1, max_retries + 1):
        try:
            response = await client.post(url, content=body, headers=headers)
            last_status = response.status_code
            if 200 <= response.status_code < 300:
                return AlertStatus.SENT, response.status_code, None
            last_error = f"HTTP {response.status_code}"
            if response.status_code not in _RETRYABLE_STATUS_CODES:
                return AlertStatus.FAILED, last_status, last_error
        except httpx.HTTPError as exc:
            last_status = None
            detail = str(exc).splitlines()[0] if str(exc) else ""
            raw_err = f"{type(exc).__name__}: {detail}" if detail else type(exc).__name__
            last_error = raw_err[:MAX_ERROR_LENGTH]

        if attempt < max_retries and backoff_seconds > 0:
            await asyncio.sleep(backoff_seconds * (2 ** (attempt - 1)))

    return AlertStatus.FAILED, last_status, last_error


async def _dispatch_to_endpoint(
    client: httpx.AsyncClient,
    endpoint: WebhookEndpoint,
    *,
    deadline: Deadline,
    event_type: AlertEventType,
    payload: dict[str, Any],
    body: bytes,
    sent_at: datetime,
    max_retries: int,
    backoff_seconds: float,
) -> AlertLog:
    try:
        safe_url = await validate_webhook_url(endpoint.url)
    except SSRFValidationError as exc:
        return AlertLog(
            deadline_id=deadline.id,
            webhook_endpoint_id=endpoint.id,
            event_type=event_type,
            status=AlertStatus.FAILED,
            http_status=None,
            error_message=f"SSRF blocked: {exc.message}"[:MAX_ERROR_LENGTH],
            payload=payload,
            sent_at=sent_at,
        )

    headers = {
        "Content-Type": "application/json",
        "User-Agent": "Folio-Webhooks/1.0",
        "X-Folio-Event": event_type.value,
    }
    if endpoint.secret:
        headers["X-Folio-Signature"] = sign_payload(endpoint.secret, body)

    status_res, http_status, error_msg = await _send_with_retries(
        client,
        safe_url,
        body,
        headers,
        max_retries=max_retries,
        backoff_seconds=backoff_seconds,
    )
    return AlertLog(
        deadline_id=deadline.id,
        webhook_endpoint_id=endpoint.id,
        event_type=event_type,
        status=status_res,
        http_status=http_status,
        error_message=error_msg,
        payload=payload,
        sent_at=sent_at,
    )


async def check_and_dispatch_alerts(
    session: AsyncSession,
    *,
    http_client: httpx.AsyncClient | None = None,
    now: datetime | None = None,
    retry_backoff: float | None = None,
) -> AlertCheckResponse:
    """Encontra prazos elegíveis (`confirmed`, não concluídos, fora do cooldown de 24h)
    e dispara alertas para os webhooks ativos do respectivo departamento."""
    current_time = now or datetime.now(UTC)
    today = current_time.date()
    today_sql = cast(literal(today), Date)
    cutoff = current_time - timedelta(hours=settings.alert_cooldown_hours)
    backoff = settings.webhook_retry_backoff_seconds if retry_backoff is None else retry_backoff
    max_retries = settings.webhook_max_retries

    eligible_rows = (
        await session.execute(
            select(Deadline, Document.title)
            .join(Document, Document.id == Deadline.document_id)
            .where(
                Deadline.review_status == DeadlineReviewStatus.CONFIRMED,
                Deadline.completed_at.is_(None),
                Deadline.due_date <= today_sql + Deadline.notify_days_before,
                or_(Deadline.last_notified_at.is_(None), Deadline.last_notified_at <= cutoff),
            )
            .order_by(Deadline.due_date.asc(), Deadline.created_at.asc())
        )
    ).all()

    if not eligible_rows:
        return AlertCheckResponse(
            checked_deadlines=0, alerts_sent=0, alerts_failed=0, skipped_no_webhooks=0
        )

    department_ids = {row[0].department_id for row in eligible_rows}
    active_webhooks = list(
        await session.scalars(
            select(WebhookEndpoint).where(
                WebhookEndpoint.department_id.in_(department_ids),
                WebhookEndpoint.is_active.is_(True),
            )
        )
    )
    webhooks_by_dept: dict[uuid.UUID, list[WebhookEndpoint]] = {}
    for wh in active_webhooks:
        webhooks_by_dept.setdefault(wh.department_id, []).append(wh)

    owns_client = http_client is None
    client = http_client or httpx.AsyncClient(
        timeout=httpx.Timeout(settings.webhook_timeout_seconds),
        follow_redirects=False,
    )

    alerts_sent = 0
    alerts_failed = 0
    skipped_no_webhooks = 0

    try:
        for deadline, document_title in eligible_rows:
            endpoints = webhooks_by_dept.get(deadline.department_id, [])
            if not endpoints:
                skipped_no_webhooks += 1
                continue

            event_type = (
                AlertEventType.OVERDUE if deadline.due_date < today else AlertEventType.DUE_SOON
            )
            payload = build_alert_payload(deadline, document_title, event_type, current_time)
            body = json.dumps(
                payload, separators=(",", ":"), sort_keys=True, ensure_ascii=False
            ).encode("utf-8")

            any_sent = False
            for endpoint in endpoints:
                log_entry = await _dispatch_to_endpoint(
                    client,
                    endpoint,
                    deadline=deadline,
                    event_type=event_type,
                    payload=payload,
                    body=body,
                    sent_at=current_time,
                    max_retries=max_retries,
                    backoff_seconds=backoff,
                )
                session.add(log_entry)
                if log_entry.status == AlertStatus.SENT:
                    alerts_sent += 1
                    any_sent = True
                else:
                    alerts_failed += 1

            if any_sent:
                deadline.last_notified_at = current_time

        await session.commit()
    finally:
        if owns_client:
            await client.aclose()

    result = AlertCheckResponse(
        checked_deadlines=len(eligible_rows),
        alerts_sent=alerts_sent,
        alerts_failed=alerts_failed,
        skipped_no_webhooks=skipped_no_webhooks,
    )
    logger.info("deadline alerts checked", extra=result.model_dump())
    return result


async def list_alert_logs(
    session: AsyncSession,
    user: User,
    *,
    page: int,
    page_size: int,
    deadline_id: uuid.UUID | None = None,
    webhook_endpoint_id: uuid.UUID | None = None,
    department_id: uuid.UUID | None = None,
    event_type: AlertEventType | None = None,
    status: AlertStatus | None = None,
) -> AlertLogPage:
    stmt = select(AlertLog, Deadline.department_id).join(
        Deadline, Deadline.id == AlertLog.deadline_id
    )
    if user.role != UserRole.ADMIN:
        if user.department_id is None:
            return AlertLogPage(items=[], total=0, page=page, page_size=page_size, pages=0)
        stmt = stmt.where(Deadline.department_id == user.department_id)

    if department_id is not None:
        stmt = stmt.where(Deadline.department_id == department_id)
    if deadline_id is not None:
        stmt = stmt.where(AlertLog.deadline_id == deadline_id)
    if webhook_endpoint_id is not None:
        stmt = stmt.where(AlertLog.webhook_endpoint_id == webhook_endpoint_id)
    if event_type is not None:
        stmt = stmt.where(AlertLog.event_type == event_type)
    if status is not None:
        stmt = stmt.where(AlertLog.status == status)

    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = (
        await session.execute(
            stmt.order_by(AlertLog.sent_at.desc(), AlertLog.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()

    items = [
        AlertLogRead(
            id=log.id,
            deadline_id=log.deadline_id,
            webhook_endpoint_id=log.webhook_endpoint_id,
            department_id=dept_id,
            event_type=log.event_type,
            status=log.status,
            http_status=log.http_status,
            error_message=log.error_message,
            payload=log.payload,
            sent_at=log.sent_at,
        )
        for log, dept_id in rows
    ]
    return AlertLogPage(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        pages=math.ceil(total / page_size) if total else 0,
    )

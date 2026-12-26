import logging
import uuid

from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.department import Department
from app.models.user import User, UserRole
from app.models.webhook import WebhookEndpoint
from app.schemas.webhook import WebhookCreate, WebhookRead, WebhookUpdate
from app.services.document_service import can_access_department
from app.services.errors import ForbiddenError, NotFoundError, ValidationError
from app.services.ssrf import validate_webhook_url

logger = logging.getLogger("folio.webhooks")


def to_webhook_read(webhook: WebhookEndpoint) -> WebhookRead:
    return WebhookRead(
        id=webhook.id,
        department_id=webhook.department_id,
        name=webhook.name,
        url=webhook.url,
        has_secret=bool(webhook.secret),
        is_active=webhook.is_active,
        created_at=webhook.created_at,
        updated_at=webhook.updated_at,
    )


def _ensure_manager(user: User) -> None:
    if user.role not in {UserRole.ADMIN, UserRole.EDITOR}:
        raise ForbiddenError("insufficient permissions")


def _scoped_webhook_query(user: User) -> Select[tuple[WebhookEndpoint]]:
    stmt = select(WebhookEndpoint)
    if user.role != UserRole.ADMIN:
        if user.department_id is None:
            return stmt.where(False)
        stmt = stmt.where(WebhookEndpoint.department_id == user.department_id)
    return stmt


async def _get_webhook_for_user(
    session: AsyncSession, user: User, webhook_id: uuid.UUID
) -> WebhookEndpoint:
    _ensure_manager(user)
    webhook = await session.scalar(
        _scoped_webhook_query(user).where(WebhookEndpoint.id == webhook_id)
    )
    if webhook is None:
        raise NotFoundError("webhook endpoint not found")
    return webhook


async def list_webhooks(
    session: AsyncSession,
    user: User,
    *,
    department_id: uuid.UUID | None = None,
) -> list[WebhookRead]:
    _ensure_manager(user)
    stmt = _scoped_webhook_query(user)
    if department_id is not None:
        stmt = stmt.where(WebhookEndpoint.department_id == department_id)
    rows = await session.scalars(stmt.order_by(WebhookEndpoint.created_at.desc()))
    return [to_webhook_read(w) for w in rows]


async def create_webhook(
    session: AsyncSession,
    user: User,
    data: WebhookCreate,
) -> WebhookRead:
    _ensure_manager(user)

    target_department = data.department_id or user.department_id
    if target_department is None:
        raise ValidationError("department_id is required")
    if not can_access_department(user, target_department):
        raise ForbiddenError("you cannot manage webhooks for this department")
    if await session.get(Department, target_department) is None:
        raise NotFoundError("department not found")

    validated_url = await validate_webhook_url(data.url)

    webhook = WebhookEndpoint(
        department_id=target_department,
        name=data.name,
        url=validated_url,
        secret=data.secret,
        is_active=data.is_active,
    )
    session.add(webhook)
    await session.commit()
    await session.refresh(webhook)
    logger.info(
        "webhook endpoint created",
        extra={"webhook_id": str(webhook.id), "department_id": str(target_department)},
    )
    return to_webhook_read(webhook)


async def update_webhook(
    session: AsyncSession,
    user: User,
    webhook_id: uuid.UUID,
    data: WebhookUpdate,
) -> WebhookRead:
    webhook = await _get_webhook_for_user(session, user, webhook_id)
    updates = data.model_dump(exclude_unset=True)

    if "url" in updates and updates["url"] is not None:
        updates["url"] = await validate_webhook_url(updates["url"])

    for field_name, value in updates.items():
        if value is None and field_name != "secret":
            continue
        setattr(webhook, field_name, value)

    await session.commit()
    await session.refresh(webhook)
    logger.info("webhook endpoint updated", extra={"webhook_id": str(webhook.id)})
    return to_webhook_read(webhook)


async def delete_webhook(session: AsyncSession, user: User, webhook_id: uuid.UUID) -> None:
    webhook = await _get_webhook_for_user(session, user, webhook_id)
    await session.delete(webhook)
    await session.commit()
    logger.info("webhook endpoint deleted", extra={"webhook_id": str(webhook_id)})

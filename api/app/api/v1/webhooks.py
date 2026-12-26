import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status

from app.api.deps import SessionDep, require_roles
from app.models.user import User, UserRole
from app.schemas.webhook import WebhookCreate, WebhookRead, WebhookUpdate
from app.services import webhook_service

router = APIRouter(prefix="/webhooks", tags=["webhooks"])

WebhookManager = Annotated[User, Depends(require_roles(UserRole.ADMIN, UserRole.EDITOR))]


@router.get("", response_model=list[WebhookRead])
async def list_webhooks(
    session: SessionDep,
    user: WebhookManager,
    department_id: uuid.UUID | None = None,
) -> list[WebhookRead]:
    return await webhook_service.list_webhooks(session, user, department_id=department_id)


@router.post("", response_model=WebhookRead, status_code=status.HTTP_201_CREATED)
async def create_webhook(
    payload: WebhookCreate,
    session: SessionDep,
    user: WebhookManager,
) -> WebhookRead:
    return await webhook_service.create_webhook(session, user, payload)


@router.patch("/{webhook_id}", response_model=WebhookRead)
async def update_webhook(
    webhook_id: uuid.UUID,
    payload: WebhookUpdate,
    session: SessionDep,
    user: WebhookManager,
) -> WebhookRead:
    return await webhook_service.update_webhook(session, user, webhook_id, payload)


@router.delete("/{webhook_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_webhook(
    webhook_id: uuid.UUID,
    session: SessionDep,
    user: WebhookManager,
) -> Response:
    await webhook_service.delete_webhook(session, user, webhook_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

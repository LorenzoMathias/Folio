import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from app.api.deps import CurrentUser, SessionDep, require_roles
from app.models.deadline import DeadlineCategory, DeadlineReviewStatus
from app.models.user import User, UserRole
from app.schemas.deadline import (
    DeadlinePage,
    DeadlineRead,
    DeadlineSummary,
    DeadlineUpdate,
    DeadlineUrgency,
)
from app.schemas.webhook import AlertCheckResponse
from app.services import alert_service, deadline_service

router = APIRouter(prefix="/deadlines", tags=["deadlines"])


@router.get("", response_model=DeadlinePage)
async def list_deadlines(
    session: SessionDep,
    user: CurrentUser,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    document_id: uuid.UUID | None = None,
    department_id: uuid.UUID | None = None,
    category: DeadlineCategory | None = None,
    review_status: DeadlineReviewStatus | None = None,
    urgency: DeadlineUrgency | None = None,
) -> DeadlinePage:
    return await deadline_service.list_deadlines(
        session,
        user,
        page=page,
        page_size=page_size,
        document_id=document_id,
        department_id=department_id,
        category=category,
        review_status=review_status,
        urgency=urgency,
    )


@router.get("/summary", response_model=DeadlineSummary)
async def deadlines_summary(
    session: SessionDep,
    user: CurrentUser,
    department_id: uuid.UUID | None = None,
) -> DeadlineSummary:
    return await deadline_service.get_deadlines_summary(session, user, department_id=department_id)


@router.post("/check-alerts", response_model=AlertCheckResponse)
async def trigger_alert_check(
    session: SessionDep,
    _: Annotated[User, Depends(require_roles(UserRole.ADMIN))],
) -> AlertCheckResponse:
    return await alert_service.check_and_dispatch_alerts(session)


@router.patch("/{deadline_id}", response_model=DeadlineRead)
async def update_deadline(
    deadline_id: uuid.UUID,
    payload: DeadlineUpdate,
    session: SessionDep,
    user: CurrentUser,
) -> DeadlineRead:
    return await deadline_service.update_deadline(session, user, deadline_id, payload)


@router.delete("/{deadline_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_deadline(
    deadline_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
) -> Response:
    await deadline_service.delete_deadline(session, user, deadline_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

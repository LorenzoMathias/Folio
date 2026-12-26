import uuid
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentUser, SessionDep
from app.models.alert_log import AlertEventType, AlertStatus
from app.schemas.webhook import AlertLogPage
from app.services import alert_service

router = APIRouter(prefix="/alerts", tags=["alerts"])


@router.get("", response_model=AlertLogPage)
async def list_alerts(
    session: SessionDep,
    user: CurrentUser,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    deadline_id: uuid.UUID | None = None,
    webhook_endpoint_id: uuid.UUID | None = None,
    department_id: uuid.UUID | None = None,
    event_type: AlertEventType | None = None,
    status_filter: Annotated[AlertStatus | None, Query(alias="status")] = None,
) -> AlertLogPage:
    return await alert_service.list_alert_logs(
        session,
        user,
        page=page,
        page_size=page_size,
        deadline_id=deadline_id,
        webhook_endpoint_id=webhook_endpoint_id,
        department_id=department_id,
        event_type=event_type,
        status=status_filter,
    )

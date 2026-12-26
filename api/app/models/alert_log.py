import enum
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Enum, ForeignKey, Integer, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDPrimaryKeyMixin


class AlertEventType(enum.StrEnum):
    DUE_SOON = "due_soon"
    OVERDUE = "overdue"


class AlertStatus(enum.StrEnum):
    SENT = "sent"
    FAILED = "failed"


alert_event_type_enum = Enum(
    AlertEventType,
    name="alert_event_type",
    values_callable=lambda e: [m.value for m in e],
)
alert_status_enum = Enum(
    AlertStatus,
    name="alert_status",
    values_callable=lambda e: [m.value for m in e],
)


class AlertLog(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "alert_logs"

    deadline_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deadlines.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    webhook_endpoint_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("webhook_endpoints.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    event_type: Mapped[AlertEventType] = mapped_column(alert_event_type_enum, nullable=False)
    status: Mapped[AlertStatus] = mapped_column(alert_status_enum, nullable=False)
    http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    sent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), index=True
    )

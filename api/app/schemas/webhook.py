import re
import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.alert_log import AlertEventType, AlertStatus


class WebhookCreate(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    url: str = Field(min_length=8, max_length=2048)
    department_id: uuid.UUID | None = None
    secret: str | None = Field(default=None, min_length=8, max_length=255)
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        cleaned = re.sub(r"\s+", " ", value).strip()
        if len(cleaned) < 2:
            raise ValueError("name must have at least 2 characters")
        return cleaned

    @field_validator("url")
    @classmethod
    def strip_url(cls, value: str) -> str:
        return value.strip()


class WebhookUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    url: str | None = Field(default=None, min_length=8, max_length=2048)
    secret: str | None = Field(default=None, min_length=8, max_length=255)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = re.sub(r"\s+", " ", value).strip()
        if len(cleaned) < 2:
            raise ValueError("name must have at least 2 characters")
        return cleaned

    @field_validator("url")
    @classmethod
    def strip_url(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class WebhookRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    department_id: uuid.UUID
    name: str
    url: str
    has_secret: bool
    is_active: bool
    created_at: datetime
    updated_at: datetime


class AlertLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    deadline_id: uuid.UUID
    webhook_endpoint_id: uuid.UUID
    department_id: uuid.UUID
    event_type: AlertEventType
    status: AlertStatus
    http_status: int | None
    error_message: str | None
    payload: dict[str, Any]
    sent_at: datetime


class AlertLogPage(BaseModel):
    items: list[AlertLogRead]
    total: int
    page: int
    page_size: int
    pages: int


class AlertCheckResponse(BaseModel):
    checked_deadlines: int
    alerts_sent: int
    alerts_failed: int
    skipped_no_webhooks: int

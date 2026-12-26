import enum
import re
import uuid
from datetime import UTC, date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.deadline import DeadlineCategory, DeadlineReviewStatus, DeadlineSource

_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")


class DeadlineUrgency(enum.StrEnum):
    OVERDUE = "overdue"
    DUE_SOON = "due_soon"
    ON_TRACK = "on_track"
    COMPLETED = "completed"


class DeadlineCreate(BaseModel):
    title: str = Field(min_length=2, max_length=255)
    category: DeadlineCategory
    due_date: date
    notify_days_before: int = Field(default=30, ge=0, le=365)
    amount_cents: int | None = Field(default=None, ge=0)
    currency: str = Field(default="BRL", min_length=3, max_length=3)
    source_page: int | None = Field(default=None, ge=1)
    source_excerpt: str | None = Field(default=None, max_length=2000)

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        cleaned = re.sub(r"\s+", " ", value).strip()
        if len(cleaned) < 2:
            raise ValueError("title must have at least 2 characters")
        return cleaned

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        upper = value.strip().upper()
        if not _CURRENCY_RE.match(upper):
            raise ValueError("currency must be a 3-letter ISO code")
        return upper


class DeadlineUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=255)
    category: DeadlineCategory | None = None
    due_date: date | None = None
    notify_days_before: int | None = Field(default=None, ge=0, le=365)
    amount_cents: int | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    review_status: DeadlineReviewStatus | None = None
    completed_at: datetime | None = None

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = re.sub(r"\s+", " ", value).strip()
        if len(cleaned) < 2:
            raise ValueError("title must have at least 2 characters")
        return cleaned

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        upper = value.strip().upper()
        if not _CURRENCY_RE.match(upper):
            raise ValueError("currency must be a 3-letter ISO code")
        return upper

    @field_validator("completed_at")
    @classmethod
    def ensure_utc(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value


class DeadlineRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_id: uuid.UUID
    document_title: str | None = None
    department_id: uuid.UUID
    title: str
    category: DeadlineCategory
    due_date: date
    notify_days_before: int
    amount_cents: int | None
    currency: str
    source: DeadlineSource
    review_status: DeadlineReviewStatus
    source_page: int | None
    source_excerpt: str | None
    last_notified_at: datetime | None
    completed_at: datetime | None
    created_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    urgency: DeadlineUrgency
    days_remaining: int


class DeadlinePage(BaseModel):
    items: list[DeadlineRead]
    total: int
    page: int
    page_size: int
    pages: int


class DeadlineSummary(BaseModel):
    overdue: int
    due_soon: int
    on_track: int
    completed: int
    pending_review: int
    total: int

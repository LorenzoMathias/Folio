import enum
import uuid
from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, CreatedAtMixin, UUIDPrimaryKeyMixin


class DeadlineCategory(enum.StrEnum):
    EXPIRATION = "expiration"
    RENEWAL = "renewal"
    NOTICE = "notice"
    PAYMENT = "payment"
    OTHER = "other"


class DeadlineSource(enum.StrEnum):
    EXTRACTED = "extracted"
    MANUAL = "manual"


class DeadlineReviewStatus(enum.StrEnum):
    PENDING_REVIEW = "pending_review"
    CONFIRMED = "confirmed"
    DISMISSED = "dismissed"


deadline_category_enum = Enum(
    DeadlineCategory,
    name="deadline_category",
    values_callable=lambda e: [m.value for m in e],
)
deadline_source_enum = Enum(
    DeadlineSource,
    name="deadline_source",
    values_callable=lambda e: [m.value for m in e],
)
deadline_review_status_enum = Enum(
    DeadlineReviewStatus,
    name="deadline_review_status",
    values_callable=lambda e: [m.value for m in e],
)


class Deadline(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    __tablename__ = "deadlines"
    __table_args__ = (
        CheckConstraint("notify_days_before >= 0", name="notify_days_before_non_negative"),
        CheckConstraint(
            "amount_cents IS NULL OR amount_cents >= 0", name="amount_cents_non_negative"
        ),
        CheckConstraint("source_page IS NULL OR source_page >= 1", name="source_page_positive"),
        Index("ix_deadlines_department_due_date", "department_id", "due_date"),
        Index("ix_deadlines_document_review_status", "document_id", "review_status"),
    )

    document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("documents.id", ondelete="CASCADE"), nullable=False
    )
    department_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("departments.id", ondelete="RESTRICT"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[DeadlineCategory] = mapped_column(deadline_category_enum, nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    notify_days_before: Mapped[int] = mapped_column(
        Integer, nullable=False, default=30, server_default=text("30")
    )
    amount_cents: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    currency: Mapped[str] = mapped_column(
        String(3), nullable=False, default="BRL", server_default=text("'BRL'")
    )
    source: Mapped[DeadlineSource] = mapped_column(
        deadline_source_enum,
        nullable=False,
        default=DeadlineSource.MANUAL,
        server_default=DeadlineSource.MANUAL,
    )
    review_status: Mapped[DeadlineReviewStatus] = mapped_column(
        deadline_review_status_enum,
        nullable=False,
        default=DeadlineReviewStatus.CONFIRMED,
        server_default=DeadlineReviewStatus.CONFIRMED,
    )
    source_page: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_excerpt: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_notified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

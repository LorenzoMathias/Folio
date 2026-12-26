"""add deadlines, webhook_endpoints and alert_logs tables

Revision ID: 0003_deadlines_webhooks_alerts
Revises: 0002_document_chunks
Create Date: 2026-12-26 18:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_deadlines_webhooks_alerts"
down_revision: str | None = "0002_document_chunks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

deadline_category = postgresql.ENUM(
    "expiration",
    "renewal",
    "notice",
    "payment",
    "other",
    name="deadline_category",
    create_type=False,
)
deadline_source = postgresql.ENUM("extracted", "manual", name="deadline_source", create_type=False)
deadline_review_status = postgresql.ENUM(
    "pending_review", "confirmed", "dismissed", name="deadline_review_status", create_type=False
)
alert_event_type = postgresql.ENUM(
    "due_soon", "overdue", name="alert_event_type", create_type=False
)
alert_status = postgresql.ENUM("sent", "failed", name="alert_status", create_type=False)


def upgrade() -> None:
    bind = op.get_bind()
    deadline_category.create(bind, checkfirst=True)
    deadline_source.create(bind, checkfirst=True)
    deadline_review_status.create(bind, checkfirst=True)
    alert_event_type.create(bind, checkfirst=True)
    alert_status.create(bind, checkfirst=True)

    op.create_table(
        "deadlines",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("document_id", sa.UUID(), nullable=False),
        sa.Column("department_id", sa.UUID(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("category", deadline_category, nullable=False),
        sa.Column("due_date", sa.Date(), nullable=False),
        sa.Column("notify_days_before", sa.Integer(), server_default=sa.text("30"), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=True),
        sa.Column("currency", sa.String(length=3), server_default=sa.text("'BRL'"), nullable=False),
        sa.Column("source", deadline_source, server_default="manual", nullable=False),
        sa.Column(
            "review_status", deadline_review_status, server_default="confirmed", nullable=False
        ),
        sa.Column("source_page", sa.Integer(), nullable=True),
        sa.Column("source_excerpt", sa.Text(), nullable=True),
        sa.Column("last_notified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.UUID(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "notify_days_before >= 0",
            name=op.f("ck_deadlines_notify_days_before_non_negative"),
        ),
        sa.CheckConstraint(
            "amount_cents IS NULL OR amount_cents >= 0",
            name=op.f("ck_deadlines_amount_cents_non_negative"),
        ),
        sa.CheckConstraint(
            "source_page IS NULL OR source_page >= 1",
            name=op.f("ck_deadlines_source_page_positive"),
        ),
        sa.ForeignKeyConstraint(
            ["document_id"],
            ["documents.id"],
            name=op.f("fk_deadlines_document_id_documents"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["department_id"],
            ["departments.id"],
            name=op.f("fk_deadlines_department_id_departments"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name=op.f("fk_deadlines_created_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_deadlines")),
    )
    op.create_index("ix_deadlines_department_due_date", "deadlines", ["department_id", "due_date"])
    op.create_index(
        "ix_deadlines_document_review_status", "deadlines", ["document_id", "review_status"]
    )

    op.create_table(
        "webhook_endpoints",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("department_id", sa.UUID(), nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("url", sa.String(length=2048), nullable=False),
        sa.Column("secret", sa.String(length=255), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["department_id"],
            ["departments.id"],
            name=op.f("fk_webhook_endpoints_department_id_departments"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_webhook_endpoints")),
    )
    op.create_index(
        op.f("ix_webhook_endpoints_department_id"), "webhook_endpoints", ["department_id"]
    )

    op.create_table(
        "alert_logs",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("deadline_id", sa.UUID(), nullable=False),
        sa.Column("webhook_endpoint_id", sa.UUID(), nullable=False),
        sa.Column("event_type", alert_event_type, nullable=False),
        sa.Column("status", alert_status, nullable=False),
        sa.Column("http_status", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "sent_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["deadline_id"],
            ["deadlines.id"],
            name=op.f("fk_alert_logs_deadline_id_deadlines"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["webhook_endpoint_id"],
            ["webhook_endpoints.id"],
            name=op.f("fk_alert_logs_webhook_endpoint_id_webhook_endpoints"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_alert_logs")),
    )
    op.create_index(op.f("ix_alert_logs_deadline_id"), "alert_logs", ["deadline_id"])
    op.create_index(
        op.f("ix_alert_logs_webhook_endpoint_id"), "alert_logs", ["webhook_endpoint_id"]
    )
    op.create_index(op.f("ix_alert_logs_sent_at"), "alert_logs", ["sent_at"])


def downgrade() -> None:
    op.drop_table("alert_logs")
    op.drop_table("webhook_endpoints")
    op.drop_table("deadlines")

    bind = op.get_bind()
    alert_status.drop(bind, checkfirst=True)
    alert_event_type.drop(bind, checkfirst=True)
    deadline_review_status.drop(bind, checkfirst=True)
    deadline_source.drop(bind, checkfirst=True)
    deadline_category.drop(bind, checkfirst=True)

import logging
import math
import uuid
from datetime import UTC, date, datetime

from sqlalchemy import Date, Select, case, cast, func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.deadline import (
    Deadline,
    DeadlineCategory,
    DeadlineReviewStatus,
    DeadlineSource,
)
from app.models.document import Document
from app.models.user import User, UserRole
from app.schemas.deadline import (
    DeadlineCreate,
    DeadlinePage,
    DeadlineRead,
    DeadlineSummary,
    DeadlineUpdate,
    DeadlineUrgency,
)
from app.services.document_service import get_document_for_user
from app.services.errors import ForbiddenError, NotFoundError

logger = logging.getLogger("folio.deadlines")


def compute_urgency(
    due_date: date,
    notify_days_before: int,
    completed_at: datetime | None,
    *,
    today: date | None = None,
) -> tuple[DeadlineUrgency, int]:
    ref_date = today or datetime.now(UTC).date()
    days_remaining = (due_date - ref_date).days
    if completed_at is not None:
        return DeadlineUrgency.COMPLETED, days_remaining
    if days_remaining < 0:
        return DeadlineUrgency.OVERDUE, days_remaining
    if days_remaining <= notify_days_before:
        return DeadlineUrgency.DUE_SOON, days_remaining
    return DeadlineUrgency.ON_TRACK, days_remaining


def to_deadline_read(
    deadline: Deadline,
    *,
    document_title: str | None = None,
    today: date | None = None,
) -> DeadlineRead:
    urgency, days_remaining = compute_urgency(
        deadline.due_date, deadline.notify_days_before, deadline.completed_at, today=today
    )
    return DeadlineRead(
        id=deadline.id,
        document_id=deadline.document_id,
        document_title=document_title,
        department_id=deadline.department_id,
        title=deadline.title,
        category=deadline.category,
        due_date=deadline.due_date,
        notify_days_before=deadline.notify_days_before,
        amount_cents=deadline.amount_cents,
        currency=deadline.currency,
        source=deadline.source,
        review_status=deadline.review_status,
        source_page=deadline.source_page,
        source_excerpt=deadline.source_excerpt,
        last_notified_at=deadline.last_notified_at,
        completed_at=deadline.completed_at,
        created_by=deadline.created_by,
        created_at=deadline.created_at,
        updated_at=deadline.updated_at,
        urgency=urgency,
        days_remaining=days_remaining,
    )


def _scoped_stmt(user: User) -> Select:
    stmt = select(Deadline, Document.title.label("document_title")).join(
        Document, Document.id == Deadline.document_id
    )
    if user.role != UserRole.ADMIN:
        if user.department_id is None:
            return stmt.where(False)
        stmt = stmt.where(Deadline.department_id == user.department_id)
    return stmt


async def get_deadline_for_user(
    session: AsyncSession, user: User, deadline_id: uuid.UUID
) -> tuple[Deadline, str]:
    row = (await session.execute(_scoped_stmt(user).where(Deadline.id == deadline_id))).first()
    if row is None:
        raise NotFoundError("deadline not found")
    return row[0], row[1]


async def list_deadlines(
    session: AsyncSession,
    user: User,
    *,
    page: int,
    page_size: int,
    document_id: uuid.UUID | None = None,
    department_id: uuid.UUID | None = None,
    category: DeadlineCategory | None = None,
    review_status: DeadlineReviewStatus | None = None,
    urgency: DeadlineUrgency | None = None,
    today: date | None = None,
) -> DeadlinePage:
    ref_date = today or datetime.now(UTC).date()
    today_sql = cast(literal(ref_date), Date)

    stmt = _scoped_stmt(user)
    if document_id is not None:
        stmt = stmt.where(Deadline.document_id == document_id)
    if department_id is not None:
        stmt = stmt.where(Deadline.department_id == department_id)
    if category is not None:
        stmt = stmt.where(Deadline.category == category)
    if review_status is not None:
        stmt = stmt.where(Deadline.review_status == review_status)

    if urgency == DeadlineUrgency.COMPLETED:
        stmt = stmt.where(Deadline.completed_at.is_not(None))
    elif urgency == DeadlineUrgency.OVERDUE:
        stmt = stmt.where(Deadline.completed_at.is_(None), Deadline.due_date < today_sql)
    elif urgency == DeadlineUrgency.DUE_SOON:
        stmt = stmt.where(
            Deadline.completed_at.is_(None),
            Deadline.due_date >= today_sql,
            Deadline.due_date <= today_sql + Deadline.notify_days_before,
        )
    elif urgency == DeadlineUrgency.ON_TRACK:
        stmt = stmt.where(
            Deadline.completed_at.is_(None),
            Deadline.due_date > today_sql + Deadline.notify_days_before,
        )

    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = (
        await session.execute(
            stmt.order_by(Deadline.due_date.asc(), Deadline.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()

    items = [to_deadline_read(row[0], document_title=row[1], today=ref_date) for row in rows]
    return DeadlinePage(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        pages=math.ceil(total / page_size) if total else 0,
    )


async def get_deadlines_summary(
    session: AsyncSession,
    user: User,
    *,
    department_id: uuid.UUID | None = None,
    today: date | None = None,
) -> DeadlineSummary:
    ref_date = today or datetime.now(UTC).date()
    today_sql = cast(literal(ref_date), Date)

    confirmed = Deadline.review_status == DeadlineReviewStatus.CONFIRMED
    active = confirmed & Deadline.completed_at.is_(None)
    pending = (Deadline.review_status == DeadlineReviewStatus.PENDING_REVIEW) & (
        Deadline.completed_at.is_(None)
    )

    stmt = select(
        func.coalesce(
            func.sum(case((active & (Deadline.due_date < today_sql), 1), else_=0)), 0
        ).label("overdue"),
        func.coalesce(
            func.sum(
                case(
                    (
                        active
                        & (Deadline.due_date >= today_sql)
                        & (Deadline.due_date <= today_sql + Deadline.notify_days_before),
                        1,
                    ),
                    else_=0,
                )
            ),
            0,
        ).label("due_soon"),
        func.coalesce(
            func.sum(
                case(
                    (active & (Deadline.due_date > today_sql + Deadline.notify_days_before), 1),
                    else_=0,
                )
            ),
            0,
        ).label("on_track"),
        func.coalesce(
            func.sum(case((confirmed & Deadline.completed_at.is_not(None), 1), else_=0)), 0
        ).label("completed"),
        func.coalesce(func.sum(case((pending, 1), else_=0)), 0).label("pending_review"),
    ).where(Deadline.review_status != DeadlineReviewStatus.DISMISSED)

    if user.role != UserRole.ADMIN:
        if user.department_id is None:
            return DeadlineSummary(
                overdue=0, due_soon=0, on_track=0, completed=0, pending_review=0, total=0
            )
        stmt = stmt.where(Deadline.department_id == user.department_id)
    if department_id is not None:
        stmt = stmt.where(Deadline.department_id == department_id)

    row = (await session.execute(stmt)).one()
    overdue = int(row.overdue)
    due_soon = int(row.due_soon)
    on_track = int(row.on_track)
    completed = int(row.completed)
    pending_review = int(row.pending_review)
    return DeadlineSummary(
        overdue=overdue,
        due_soon=due_soon,
        on_track=on_track,
        completed=completed,
        pending_review=pending_review,
        total=overdue + due_soon + on_track + completed + pending_review,
    )


async def create_manual_deadline(
    session: AsyncSession,
    user: User,
    document_id: uuid.UUID,
    data: DeadlineCreate,
) -> DeadlineRead:
    if user.role not in {UserRole.ADMIN, UserRole.EDITOR}:
        raise ForbiddenError("insufficient permissions")

    document = await get_document_for_user(session, user, document_id)
    deadline = Deadline(
        document_id=document.id,
        department_id=document.department_id,
        title=data.title,
        category=data.category,
        due_date=data.due_date,
        notify_days_before=data.notify_days_before,
        amount_cents=data.amount_cents,
        currency=data.currency,
        source=DeadlineSource.MANUAL,
        review_status=DeadlineReviewStatus.CONFIRMED,
        source_page=data.source_page,
        source_excerpt=data.source_excerpt,
        created_by=user.id,
    )
    session.add(deadline)
    await session.commit()
    await session.refresh(deadline)
    logger.info(
        "manual deadline created",
        extra={"deadline_id": str(deadline.id), "document_id": str(document.id)},
    )
    return to_deadline_read(deadline, document_title=document.title)


async def update_deadline(
    session: AsyncSession,
    user: User,
    deadline_id: uuid.UUID,
    data: DeadlineUpdate,
) -> DeadlineRead:
    deadline, document_title = await get_deadline_for_user(session, user, deadline_id)
    if user.role not in {UserRole.ADMIN, UserRole.EDITOR}:
        raise ForbiddenError("insufficient permissions")

    updates = data.model_dump(exclude_unset=True)
    for field_name, value in updates.items():
        if value is None and field_name not in {"amount_cents", "completed_at"}:
            continue
        setattr(deadline, field_name, value)

    await session.commit()
    await session.refresh(deadline)
    logger.info("deadline updated", extra={"deadline_id": str(deadline.id)})
    return to_deadline_read(deadline, document_title=document_title)


async def delete_deadline(session: AsyncSession, user: User, deadline_id: uuid.UUID) -> None:
    deadline, _ = await get_deadline_for_user(session, user, deadline_id)
    if user.role not in {UserRole.ADMIN, UserRole.EDITOR}:
        raise ForbiddenError("insufficient permissions")

    await session.delete(deadline)
    await session.commit()
    logger.info("deadline deleted", extra={"deadline_id": str(deadline_id)})

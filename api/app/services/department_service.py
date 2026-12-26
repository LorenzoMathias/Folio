import re
import unicodedata

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.department import Department
from app.schemas.department import DepartmentCreate
from app.services.errors import ConflictError, ValidationError


def slugify(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-")


async def list_departments(session: AsyncSession) -> list[Department]:
    result = await session.scalars(select(Department).order_by(Department.name))
    return list(result)


async def create_department(session: AsyncSession, data: DepartmentCreate) -> Department:
    slug = data.slug or slugify(data.name)
    if not slug:
        raise ValidationError("could not derive a slug from name; provide one explicitly")

    existing = await session.scalar(
        select(Department).where(or_(Department.name == data.name, Department.slug == slug))
    )
    if existing:
        raise ConflictError(
            "department with this name or slug already exists",
            extra={"existing_department_id": str(existing.id)},
        )

    department = Department(name=data.name, slug=slug)
    session.add(department)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise ConflictError("department with this name or slug already exists") from exc
    await session.refresh(department)
    return department

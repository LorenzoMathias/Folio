"""Seed idempotente: departamentos padrão + usuário admin inicial.

Uso: python -m app.seed
"""

import asyncio
import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import SessionLocal, engine
from app.core.logging import configure_logging
from app.core.security import hash_password
from app.models.department import Department
from app.models.user import User, UserRole
from app.services.department_service import slugify
from app.services.storage import get_storage

logger = logging.getLogger("folio.seed")

DEFAULT_DEPARTMENTS = ("Jurídico", "Financeiro", "Operações")


async def seed_departments(session: AsyncSession) -> list[Department]:
    departments: list[Department] = []
    for name in DEFAULT_DEPARTMENTS:
        slug = slugify(name)
        department = await session.scalar(select(Department).where(Department.slug == slug))
        if department is None:
            department = Department(name=name, slug=slug)
            session.add(department)
            await session.flush()
            logger.info("department created", extra={"slug": slug})
        departments.append(department)
    return departments


async def seed_admin(session: AsyncSession) -> User:
    email = settings.seed_admin_email.strip().lower()
    admin = await session.scalar(select(User).where(User.email == email))
    if admin is None:
        admin = User(
            name=settings.seed_admin_name,
            email=email,
            password_hash=hash_password(settings.seed_admin_password),
            role=UserRole.ADMIN,
        )
        session.add(admin)
        await session.flush()
        logger.info("admin user created", extra={"email": email})
    elif admin.role != UserRole.ADMIN:
        admin.role = UserRole.ADMIN
        logger.info("existing user promoted to admin", extra={"email": email})
    return admin


async def run_seed(session: AsyncSession) -> None:
    await seed_departments(session)
    await seed_admin(session)
    await session.commit()


async def main() -> None:
    configure_logging(settings.log_level)
    async with SessionLocal() as session:
        await run_seed(session)
    try:
        await get_storage().ensure_bucket()
    except Exception:
        logger.warning("could not ensure storage bucket", exc_info=True)
    await engine.dispose()
    logger.info("seed completed")


if __name__ == "__main__":
    asyncio.run(main())

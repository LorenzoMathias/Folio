import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, hash_password, verify_password
from app.models.department import Department
from app.models.user import User, UserRole
from app.schemas.auth import RegisterRequest
from app.services.errors import AuthenticationError, ConflictError, ForbiddenError, NotFoundError

# Hash fixo para mitigar timing attacks quando o e-mail não existe.
_DUMMY_HASH = hash_password("folio-dummy-password")


async def get_user_by_email(session: AsyncSession, email: str) -> User | None:
    return await session.scalar(select(User).where(User.email == email.lower()))


async def register_user(session: AsyncSession, data: RegisterRequest, actor: User | None) -> User:
    is_admin = actor is not None and actor.role == UserRole.ADMIN
    if data.role != UserRole.VIEWER and not is_admin:
        raise ForbiddenError("only administrators can assign roles other than 'viewer'")

    if data.department_id is not None and await session.get(Department, data.department_id) is None:
        raise NotFoundError("department not found")

    if await get_user_by_email(session, data.email):
        raise ConflictError("email already registered")

    user = User(
        name=data.name,
        email=data.email,
        password_hash=hash_password(data.password),
        role=data.role,
        department_id=data.department_id,
    )
    session.add(user)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise ConflictError("email already registered") from exc
    await session.refresh(user)
    return user


async def authenticate(session: AsyncSession, email: str, password: str) -> tuple[str, int]:
    user = await get_user_by_email(session, email)
    if user is None:
        verify_password(password, _DUMMY_HASH)
        raise AuthenticationError("invalid credentials")
    if not verify_password(password, user.password_hash):
        raise AuthenticationError("invalid credentials")
    return create_access_token(user.id, user.role.value)


async def get_user(session: AsyncSession, user_id: uuid.UUID) -> User | None:
    return await session.get(User, user_id)

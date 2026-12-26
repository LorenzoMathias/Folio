from fastapi import APIRouter, status

from app.api.deps import CurrentUser, OptionalUser, SessionDep
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse, UserRead
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=UserRead, status_code=status.HTTP_201_CREATED)
async def register(data: RegisterRequest, session: SessionDep, actor: OptionalUser) -> UserRead:
    """Cadastro público cria usuários `viewer`. Um admin autenticado pode definir qualquer papel."""
    user = await auth_service.register_user(session, data, actor)
    return UserRead.model_validate(user)


@router.post("/login", response_model=TokenResponse)
async def login(data: LoginRequest, session: SessionDep) -> TokenResponse:
    token, expires_in = await auth_service.authenticate(session, data.email, data.password)
    return TokenResponse(access_token=token, expires_in=expires_in)


@router.get("/me", response_model=UserRead)
async def me(user: CurrentUser) -> UserRead:
    return UserRead.model_validate(user)

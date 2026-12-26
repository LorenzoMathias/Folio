from httpx import AsyncClient
from sqlalchemy import func, select, text

from app.core.db import SessionLocal
from app.models import Department, User, UserRole
from app.seed import run_seed
from tests.conftest import AuthUser


async def test_list_requires_auth(client: AsyncClient) -> None:
    assert (await client.get("/api/v1/departments")).status_code == 401


async def test_list_default_departments(client: AsyncClient, admin: AuthUser) -> None:
    response = await client.get("/api/v1/departments", headers=admin.headers)
    assert response.status_code == 200
    names = {d["name"] for d in response.json()}
    assert names == {"Jurídico", "Financeiro", "Operações"}


async def test_viewer_can_list(client: AsyncClient, make_user, departments) -> None:
    viewer = await make_user("viewer", departments["juridico"])
    response = await client.get("/api/v1/departments", headers=viewer.headers)
    assert response.status_code == 200
    assert len(response.json()) == 3


async def test_admin_creates_department_with_auto_slug(
    client: AsyncClient, admin: AuthUser
) -> None:
    response = await client.post(
        "/api/v1/departments", json={"name": "Recursos  Humanos"}, headers=admin.headers
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["name"] == "Recursos Humanos"
    assert body["slug"] == "recursos-humanos"


async def test_duplicate_department_conflict(client: AsyncClient, admin: AuthUser) -> None:
    response = await client.post(
        "/api/v1/departments", json={"name": "Jurídico"}, headers=admin.headers
    )
    assert response.status_code == 409
    assert "existing_department_id" in response.json()


async def test_invalid_slug_rejected(client: AsyncClient, admin: AuthUser) -> None:
    response = await client.post(
        "/api/v1/departments", json={"name": "Compras", "slug": "Not A Slug"}, headers=admin.headers
    )
    assert response.status_code == 422


async def test_editor_cannot_create_department(client: AsyncClient, make_user, departments) -> None:
    editor = await make_user("editor", departments["juridico"])
    response = await client.post(
        "/api/v1/departments", json={"name": "Compras"}, headers=editor.headers
    )
    assert response.status_code == 403


async def test_viewer_cannot_create_department(client: AsyncClient, make_user, departments) -> None:
    viewer = await make_user("viewer", departments["juridico"])
    response = await client.post(
        "/api/v1/departments", json={"name": "Compras"}, headers=viewer.headers
    )
    assert response.status_code == 403


async def test_seed_is_idempotent() -> None:
    async with SessionLocal() as session:
        await run_seed(session)
        await run_seed(session)
        departments = await session.scalar(select(func.count()).select_from(Department))
        admins = await session.scalar(
            select(func.count()).select_from(User).where(User.role == UserRole.ADMIN)
        )
    assert departments == 3
    assert admins == 1


async def test_pgvector_extension_enabled() -> None:
    async with SessionLocal() as session:
        version = await session.scalar(
            text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")
        )
        server = await session.scalar(text("SHOW server_version"))
    assert version is not None
    assert server.startswith("16")

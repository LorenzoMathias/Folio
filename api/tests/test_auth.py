import uuid
from datetime import UTC, datetime, timedelta

import jwt
from httpx import AsyncClient

from app.core.config import settings
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, AuthUser


async def test_register_creates_viewer(client: AsyncClient, departments: dict[str, str]) -> None:
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "Maria Silva",
            "email": "Maria@Example.com",
            "password": "Senha1234",
            "department_id": departments["juridico"],
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["email"] == "maria@example.com"
    assert body["role"] == "viewer"
    assert body["department_id"] == departments["juridico"]
    assert "password" not in body
    assert "password_hash" not in body


async def test_register_duplicate_email_conflict(client: AsyncClient) -> None:
    payload = {"name": "João", "email": "joao@example.com", "password": "Senha1234"}
    assert (await client.post("/api/v1/auth/register", json=payload)).status_code == 201
    payload["email"] = "JOAO@example.com"
    response = await client.post("/api/v1/auth/register", json=payload)
    assert response.status_code == 409


async def test_register_validates_payload(client: AsyncClient) -> None:
    response = await client.post(
        "/api/v1/auth/register", json={"name": "X", "email": "not-an-email", "password": "123"}
    )
    assert response.status_code == 422


async def test_register_unknown_department(client: AsyncClient) -> None:
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "Ana",
            "email": "ana@example.com",
            "password": "Senha1234",
            "department_id": str(uuid.uuid4()),
        },
    )
    assert response.status_code == 404


async def test_public_register_cannot_escalate_role(client: AsyncClient) -> None:
    response = await client.post(
        "/api/v1/auth/register",
        json={"name": "Hacker", "email": "h@example.com", "password": "Senha1234", "role": "admin"},
    )
    assert response.status_code == 403


async def test_non_admin_cannot_assign_role(
    client: AsyncClient, make_user, departments: dict[str, str]
) -> None:
    editor = await make_user("editor", departments["juridico"])
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "Novo",
            "email": "novo@example.com",
            "password": "Senha1234",
            "role": "editor",
        },
        headers=editor.headers,
    )
    assert response.status_code == 403


async def test_admin_can_register_editor(client: AsyncClient, make_user, departments) -> None:
    editor = await make_user("editor", departments["financeiro"])
    assert editor.role == "editor"


async def test_login_returns_bearer_jwt(client: AsyncClient) -> None:
    response = await client.post(
        "/api/v1/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == settings.jwt_expires_minutes * 60
    claims = jwt.decode(body["access_token"], settings.jwt_secret, algorithms=["HS256"])
    assert claims["role"] == "admin"
    assert claims["type"] == "access"


async def test_login_invalid_password(client: AsyncClient) -> None:
    response = await client.post(
        "/api/v1/auth/login", json={"email": ADMIN_EMAIL, "password": "wrong-password"}
    )
    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"


async def test_login_unknown_user(client: AsyncClient) -> None:
    response = await client.post(
        "/api/v1/auth/login", json={"email": "ghost@example.com", "password": "whatever1"}
    )
    assert response.status_code == 401


async def test_me_returns_current_user(client: AsyncClient, admin: AuthUser) -> None:
    response = await client.get("/api/v1/auth/me", headers=admin.headers)
    assert response.status_code == 200
    assert response.json()["email"] == ADMIN_EMAIL
    assert response.json()["role"] == "admin"


async def test_me_requires_token(client: AsyncClient) -> None:
    response = await client.get("/api/v1/auth/me")
    assert response.status_code == 401


async def test_me_rejects_garbage_token(client: AsyncClient) -> None:
    response = await client.get("/api/v1/auth/me", headers={"Authorization": "Bearer abc.def.ghi"})
    assert response.status_code == 401


async def test_me_rejects_expired_token(client: AsyncClient, admin: AuthUser) -> None:
    past = datetime.now(UTC) - timedelta(hours=2)
    token = jwt.encode(
        {"sub": admin.id, "role": "admin", "type": "access", "iat": past, "exp": past},
        settings.jwt_secret,
        algorithm="HS256",
    )
    response = await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


async def test_me_rejects_token_signed_with_other_secret(
    client: AsyncClient, admin: AuthUser
) -> None:
    now = datetime.now(UTC)
    token = jwt.encode(
        {
            "sub": admin.id,
            "role": "admin",
            "type": "access",
            "iat": now,
            "exp": now + timedelta(minutes=5),
        },
        "another-secret-that-is-long-enough-for-hs256-xx",
        algorithm="HS256",
    )
    response = await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


async def test_me_rejects_token_for_deleted_user(client: AsyncClient) -> None:
    now = datetime.now(UTC)
    token = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "role": "admin",
            "type": "access",
            "iat": now,
            "exp": now + timedelta(minutes=5),
        },
        settings.jwt_secret,
        algorithm="HS256",
    )
    response = await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401

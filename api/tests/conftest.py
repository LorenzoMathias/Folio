"""Fixtures de teste — rodam contra PostgreSQL 16 (pgvector) + Redis + MinIO reais.

Usa um banco (`folio_test`) e um bucket (`folio-documents-test`) dedicados, recriados
via Alembic no início da sessão e limpos antes de cada teste.
"""

import asyncio
import io
import os
import threading
import uuid
import zipfile
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from dotenv import dotenv_values

# --- Configuração de ambiente ANTES de importar a aplicação -----------------
API_DIR = Path(__file__).resolve().parents[1]


def _default_test_db_url() -> str:
    base = os.environ.get("DATABASE_URL") or dotenv_values(API_DIR / ".env").get(
        "DATABASE_URL", "postgresql+asyncpg://folio:folio@localhost:5432/folio"
    )
    parts = urlsplit(base)
    return urlunsplit(parts._replace(path="/folio_test"))


os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL") or _default_test_db_url()
os.environ["DATABASE_NULL_POOL"] = "true"
os.environ["S3_BUCKET"] = os.environ.get("TEST_S3_BUCKET", "folio-documents-test")
os.environ["MAX_UPLOAD_BYTES"] = str(2 * 1024 * 1024)
os.environ["LOG_LEVEL"] = "WARNING"
os.environ["SEED_ADMIN_EMAIL"] = "admin@example.com"
os.environ["SEED_ADMIN_PASSWORD"] = "AdminPass123!"
os.environ["ENVIRONMENT"] = "test"
os.environ["EMBEDDING_PROVIDER"] = "deterministic"

import asyncpg  # noqa: E402
import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from docx import Document as DocxDocument  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from pypdf import PdfWriter  # noqa: E402
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject  # noqa: E402
from redis.asyncio import Redis  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.core.db import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import run_seed  # noqa: E402
from app.services.queue import close_task_queue  # noqa: E402
from app.services.storage import StorageService, get_storage  # noqa: E402

ADMIN_EMAIL = os.environ["SEED_ADMIN_EMAIL"]
ADMIN_PASSWORD = os.environ["SEED_ADMIN_PASSWORD"]
DEFAULT_PASSWORD = "Secret123!"


# --- Banco / bucket --------------------------------------------------------
async def _create_database_if_missing(url: str) -> None:
    parts = urlsplit(url.replace("+asyncpg", ""))
    db_name = parts.path.lstrip("/")
    admin_dsn = urlunsplit(parts._replace(path="/postgres"))
    conn = await asyncpg.connect(admin_dsn)
    try:
        exists = await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", db_name)
        if not exists:
            await conn.execute(f'CREATE DATABASE "{db_name}"')
    finally:
        await conn.close()


def _alembic_config() -> Config:
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", settings.database_url.replace("%", "%%"))
    cfg.attributes["configure_logger"] = False
    return cfg


@pytest.fixture(scope="session", autouse=True)
def _database() -> None:
    """Cria o banco de testes e aplica downgrade/upgrade completo das migrations."""

    def _setup() -> None:
        asyncio.run(_create_database_if_missing(settings.database_url))
        cfg = _alembic_config()
        command.downgrade(cfg, "base")
        command.upgrade(cfg, "head")

    # Executa fora do event loop do pytest-asyncio (alembic/env.py usa asyncio.run).
    errors: list[BaseException] = []

    def _target() -> None:
        try:
            _setup()
        except BaseException as exc:
            errors.append(exc)

    thread = threading.Thread(target=_target)
    thread.start()
    thread.join()
    if errors:
        raise errors[0]


@pytest.fixture(scope="session")
async def storage(_database: None) -> StorageService:
    service = get_storage()
    assert service.bucket == os.environ["S3_BUCKET"]
    await service.ensure_bucket()
    return service


@pytest.fixture(autouse=True)
async def _clean_state(storage: StorageService) -> AsyncIterator[None]:
    async with SessionLocal() as session:
        await session.execute(
            text(
                "TRUNCATE alert_logs, webhook_endpoints, deadlines, document_chunks, "
                "documents, users, departments RESTART IDENTITY CASCADE"
            )
        )
        await session.commit()
        await run_seed(session)
    await storage.empty_bucket()
    await close_task_queue()
    redis_client = Redis.from_url(settings.redis_url)
    try:
        await redis_client.flushdb()
    finally:
        await redis_client.aclose()
    yield
    await close_task_queue()


@pytest.fixture
async def client() -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


# --- Helpers de domínio ----------------------------------------------------
@dataclass
class AuthUser:
    id: str
    email: str
    role: str
    department_id: str | None
    token: str

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"}


async def login(client: AsyncClient, email: str, password: str) -> str:
    response = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


@pytest.fixture
async def admin(client: AsyncClient) -> AuthUser:
    token = await login(client, ADMIN_EMAIL, ADMIN_PASSWORD)
    me = (await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})).json()
    return AuthUser(me["id"], me["email"], me["role"], me["department_id"], token)


@pytest.fixture
async def departments(client: AsyncClient, admin: AuthUser) -> dict[str, str]:
    response = await client.get("/api/v1/departments", headers=admin.headers)
    assert response.status_code == 200
    return {d["slug"]: d["id"] for d in response.json()}


MakeUser = Callable[..., Awaitable[AuthUser]]


@pytest.fixture
def make_user(client: AsyncClient, admin: AuthUser) -> MakeUser:
    async def _make(role: str, department_id: str | None) -> AuthUser:
        email = f"{role}-{uuid.uuid4().hex[:8]}@example.com"
        response = await client.post(
            "/api/v1/auth/register",
            json={
                "name": f"Test {role}",
                "email": email,
                "password": DEFAULT_PASSWORD,
                "role": role,
                "department_id": department_id,
            },
            headers=admin.headers,
        )
        assert response.status_code == 201, response.text
        body = response.json()
        token = await login(client, email, DEFAULT_PASSWORD)
        return AuthUser(body["id"], email, role, department_id, token)

    return _make


# --- Fábricas de arquivos --------------------------------------------------
def make_pdf(content: str = "Contrato de teste") -> bytes:
    return (
        b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n"
        + f"% {content} {uuid.uuid4()}\n".encode()
        + b"trailer\n<< /Root 1 0 R >>\n%%EOF\n"
    )


def make_docx(content: str = "Contrato DOCX") -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/'
            'content-types"><Override PartName="/word/document.xml" ContentType="application/'
            'vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        )
        zf.writestr(
            "word/document.xml",
            f"<w:document><w:body><w:p><w:r><w:t>{content} {uuid.uuid4()}</w:t></w:r></w:p>"
            "</w:body></w:document>",
        )
    return buffer.getvalue()


def make_markdown(content: str = "# Política interna") -> bytes:
    return f"{content}\n\nGerado em teste {uuid.uuid4()}.\n".encode()


def _pdf_escape(text_val: str) -> str:
    return text_val.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def make_real_pdf(pages: list[str]) -> bytes:
    """Constrói um PDF multipágina válido com streams de texto extraíveis pelo `pypdf`."""
    writer = PdfWriter()
    font_dict = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
            NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
        }
    )
    font_ref = writer._add_object(font_dict)

    for page_text in pages:
        page = writer.add_blank_page(width=595, height=842)
        resources = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font_ref})}
        )
        page[NameObject("/Resources")] = resources

        lines = page_text.splitlines() or [""]
        ops = ["BT", "/F1 11 Tf", "50 790 Td", "14 TL"]
        for line in lines:
            encoded_line = _pdf_escape(line)
            ops.append(f"({encoded_line}) Tj T*")
        ops.append("ET")
        stream = DecodedStreamObject()
        stream.set_data("\n".join(ops).encode("cp1252", errors="replace"))
        stream_ref = writer._add_object(stream)
        page[NameObject("/Contents")] = stream_ref

    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def make_real_docx(
    paragraphs: list[str],
    table_rows: list[list[str]] | None = None,
) -> bytes:
    """Constrói um DOCX real via `python-docx` com parágrafos e tabela opcional."""
    doc = DocxDocument()
    for para in paragraphs:
        doc.add_paragraph(para)
    if table_rows:
        cols = max(len(r) for r in table_rows)
        tbl = doc.add_table(rows=len(table_rows), cols=cols)
        for r_idx, row in enumerate(table_rows):
            for c_idx, val in enumerate(row):
                tbl.cell(r_idx, c_idx).text = val
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

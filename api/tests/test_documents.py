import hashlib
import uuid
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.services.storage import StorageService
from tests.conftest import DOCX_TYPE, AuthUser, make_docx, make_markdown, make_pdf

URL = "/api/v1/documents"


async def upload(
    client: AsyncClient,
    user: AuthUser,
    *,
    filename: str = "contrato.pdf",
    content: bytes | None = None,
    content_type: str = "application/pdf",
    department_id: str | None = None,
    title: str | None = None,
    tags: list[str] | None = None,
) -> httpx.Response:
    data: dict = {}
    if department_id:
        data["department_id"] = department_id
    if title:
        data["title"] = title
    if tags:
        data["tags"] = tags
    files = {"file": (filename, content if content is not None else make_pdf(), content_type)}
    return await client.post(URL, data=data, files=files, headers=user.headers)


# ------------------------------------------------------------------ upload
@pytest.mark.parametrize(
    ("filename", "factory", "content_type", "expected_type"),
    [
        ("contrato.pdf", make_pdf, "application/pdf", "application/pdf"),
        ("aditivo.docx", make_docx, DOCX_TYPE, DOCX_TYPE),
        ("politica.md", make_markdown, "text/markdown", "text/markdown"),
        ("readme.md", make_markdown, "text/plain", "text/markdown"),
    ],
)
async def test_upload_supported_types(
    client: AsyncClient,
    storage: StorageService,
    make_user,
    departments,
    filename,
    factory,
    content_type,
    expected_type,
) -> None:
    editor = await make_user("editor", departments["juridico"])
    content = factory()
    response = await upload(
        client,
        editor,
        filename=filename,
        content=content,
        content_type=content_type,
        tags=["Contratos, 2026", "contratos"],
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["status"] == "pending"
    assert body["version"] == 1
    assert body["content_type"] == expected_type
    assert body["original_filename"] == filename
    assert body["size_bytes"] == len(content)
    assert body["sha256_hash"] == hashlib.sha256(content).hexdigest()
    assert body["department_id"] == departments["juridico"]
    assert body["uploaded_by"] == editor.id
    assert body["tags"] == ["contratos", "2026"]
    assert body["title"] == filename.rsplit(".", 1)[0]
    assert body["page_count"] is None and body["chunk_count"] is None
    assert await storage.object_exists(body["storage_key"])


async def test_admin_upload_requires_department(client: AsyncClient, admin: AuthUser) -> None:
    response = await upload(client, admin)
    assert response.status_code == 422


async def test_admin_uploads_to_any_department(
    client: AsyncClient, admin: AuthUser, departments
) -> None:
    response = await upload(
        client, admin, department_id=departments["operacoes"], title="  Manual de Operações "
    )
    assert response.status_code == 201
    assert response.json()["department_id"] == departments["operacoes"]
    assert response.json()["title"] == "Manual de Operações"


async def test_upload_unknown_department(client: AsyncClient, admin: AuthUser) -> None:
    response = await upload(client, admin, department_id=str(uuid.uuid4()))
    assert response.status_code == 404


async def test_viewer_cannot_upload(client: AsyncClient, make_user, departments) -> None:
    viewer = await make_user("viewer", departments["juridico"])
    response = await upload(client, viewer)
    assert response.status_code == 403


async def test_editor_cannot_upload_to_other_department(
    client: AsyncClient, make_user, departments
) -> None:
    editor = await make_user("editor", departments["juridico"])
    response = await upload(client, editor, department_id=departments["financeiro"])
    assert response.status_code == 403


async def test_upload_requires_auth(client: AsyncClient) -> None:
    response = await client.post(URL, files={"file": ("a.pdf", make_pdf(), "application/pdf")})
    assert response.status_code == 401


@pytest.mark.parametrize(
    ("filename", "content", "content_type"),
    [
        ("malware.exe", b"MZ\x90\x00binary", "application/octet-stream"),
        ("notas.txt", b"texto simples", "text/plain"),
        ("imagem.png", b"\x89PNG\r\n\x1a\n", "image/png"),
        ("sem_extensao", b"%PDF-1.4 ...", "application/pdf"),
    ],
)
async def test_rejects_unsupported_type(
    client: AsyncClient, make_user, departments, filename, content, content_type
) -> None:
    editor = await make_user("editor", departments["juridico"])
    response = await upload(
        client, editor, filename=filename, content=content, content_type=content_type
    )
    assert response.status_code == 415


@pytest.mark.parametrize(
    ("filename", "content", "content_type"),
    [
        ("falso.pdf", b"isto nao e um pdf", "application/pdf"),  # assinatura inválida
        ("falso.docx", b"PK\x03\x04corrompido", DOCX_TYPE),  # zip inválido
        ("falso.pdf", make_pdf(), "image/png"),  # content-type incompatível com extensão
        ("binario.md", b"\xff\xfe\x00\x00", "text/markdown"),  # não é UTF-8
    ],
)
async def test_rejects_spoofed_content(
    client: AsyncClient, make_user, departments, filename, content, content_type
) -> None:
    editor = await make_user("editor", departments["juridico"])
    response = await upload(
        client, editor, filename=filename, content=content, content_type=content_type
    )
    assert response.status_code == 415, response.text


async def test_rejects_empty_file(client: AsyncClient, make_user, departments) -> None:
    editor = await make_user("editor", departments["juridico"])
    response = await upload(client, editor, content=b"")
    assert response.status_code == 422


async def test_rejects_file_too_large(
    client: AsyncClient, storage: StorageService, make_user, departments
) -> None:
    editor = await make_user("editor", departments["juridico"])
    content = b"%PDF-1.4\n" + b"0" * settings.max_upload_bytes
    response = await upload(client, editor, content=content)
    assert response.status_code == 413
    listing = (await client.get(URL, headers=editor.headers)).json()
    assert listing["total"] == 0


async def test_rejects_too_many_tags(client: AsyncClient, make_user, departments) -> None:
    editor = await make_user("editor", departments["juridico"])
    response = await upload(client, editor, tags=[",".join(f"t{i}" for i in range(25))])
    assert response.status_code == 422


# ------------------------------------------------------------------ dedup
async def test_duplicate_sha256_in_same_department_conflict(
    client: AsyncClient, storage: StorageService, make_user, departments
) -> None:
    editor = await make_user("editor", departments["juridico"])
    content = make_pdf("duplicado")
    first = await upload(client, editor, content=content, filename="a.pdf")
    assert first.status_code == 201

    second = await upload(client, editor, content=content, filename="copia-renomeada.pdf")
    assert second.status_code == 409
    body = second.json()
    assert body["existing_document_id"] == first.json()["id"]

    listing = (await client.get(URL, headers=editor.headers)).json()
    assert listing["total"] == 1


async def test_same_content_allowed_in_other_department(
    client: AsyncClient, admin: AuthUser, departments
) -> None:
    content = make_pdf("compartilhado")
    first = await upload(client, admin, content=content, department_id=departments["juridico"])
    second = await upload(client, admin, content=content, department_id=departments["financeiro"])
    assert first.status_code == 201
    assert second.status_code == 201
    assert first.json()["sha256_hash"] == second.json()["sha256_hash"]
    assert first.json()["storage_key"] != second.json()["storage_key"]


# ------------------------------------------------------------------ list / scope
@pytest.fixture
async def seeded_docs(client: AsyncClient, admin: AuthUser, departments) -> dict[str, list[str]]:
    docs: dict[str, list[str]] = {"juridico": [], "financeiro": []}
    specs = [
        ("juridico", "Contrato de Locação", ["contratos", "imoveis"]),
        ("juridico", "Contrato de Prestação de Serviços", ["contratos"]),
        ("juridico", "Parecer 100% confidencial", ["pareceres"]),
        ("financeiro", "Relatório Financeiro Q4", ["relatorios"]),
        ("financeiro", "Contrato de Empréstimo", ["contratos"]),
    ]
    for slug, title, tags in specs:
        response = await upload(
            client, admin, department_id=departments[slug], title=title, tags=tags
        )
        assert response.status_code == 201, response.text
        docs[slug].append(response.json()["id"])
    return docs


async def test_admin_sees_all_documents(client: AsyncClient, admin: AuthUser, seeded_docs) -> None:
    response = await client.get(URL, headers=admin.headers)
    assert response.status_code == 200
    assert response.json()["total"] == 5


@pytest.mark.parametrize("role", ["viewer", "editor"])
async def test_non_admin_only_sees_own_department(
    client: AsyncClient, make_user, departments, seeded_docs, role
) -> None:
    user = await make_user(role, departments["juridico"])
    body = (await client.get(URL, headers=user.headers)).json()
    assert body["total"] == 3
    assert {d["id"] for d in body["items"]} == set(seeded_docs["juridico"])
    assert all(d["department_id"] == departments["juridico"] for d in body["items"])

    # Filtrar explicitamente por outro departamento não vaza dados.
    other = await client.get(
        URL, params={"department_id": departments["financeiro"]}, headers=user.headers
    )
    assert other.json()["total"] == 0


async def test_user_without_department_sees_nothing(
    client: AsyncClient, make_user, seeded_docs
) -> None:
    viewer = await make_user("viewer", None)
    assert (await client.get(URL, headers=viewer.headers)).json()["total"] == 0


async def test_list_filters(client: AsyncClient, admin: AuthUser, departments, seeded_docs) -> None:
    async def total(**params) -> int:
        response = await client.get(URL, params=params, headers=admin.headers)
        assert response.status_code == 200, response.text
        return response.json()["total"]

    assert await total(tag="contratos") == 3
    assert await total(tag="CONTRATOS", department_id=departments["juridico"]) == 2
    assert await total(q="contrato") == 3
    assert await total(q="LOCAÇÃO") == 1
    assert await total(q="100%") == 1  # wildcard escapado
    assert await total(q="%") == 1
    assert await total(status="pending") == 5
    assert await total(status="indexed") == 0
    assert await total(department_id=departments["operacoes"]) == 0


async def test_list_invalid_status_rejected(client: AsyncClient, admin: AuthUser) -> None:
    response = await client.get(URL, params={"status": "archived"}, headers=admin.headers)
    assert response.status_code == 422


async def test_list_pagination(client: AsyncClient, admin: AuthUser, seeded_docs) -> None:
    page1 = (await client.get(URL, params={"page_size": 2}, headers=admin.headers)).json()
    page3 = (
        await client.get(URL, params={"page_size": 2, "page": 3}, headers=admin.headers)
    ).json()
    assert page1["total"] == 5
    assert page1["pages"] == 3
    assert len(page1["items"]) == 2
    assert len(page3["items"]) == 1
    all_ids = {d["id"] for d in page1["items"]} | {d["id"] for d in page3["items"]}
    assert len(all_ids) == 3

    too_big = await client.get(URL, params={"page_size": 1000}, headers=admin.headers)
    assert too_big.status_code == 422


async def test_get_document_respects_scope(
    client: AsyncClient, make_user, departments, seeded_docs
) -> None:
    viewer = await make_user("viewer", departments["juridico"])
    own = await client.get(f"{URL}/{seeded_docs['juridico'][0]}", headers=viewer.headers)
    assert own.status_code == 200
    assert own.json()["id"] == seeded_docs["juridico"][0]

    foreign = await client.get(f"{URL}/{seeded_docs['financeiro'][0]}", headers=viewer.headers)
    assert foreign.status_code == 404

    missing = await client.get(f"{URL}/{uuid.uuid4()}", headers=viewer.headers)
    assert missing.status_code == 404


# ------------------------------------------------------------------ download
async def test_download_returns_working_presigned_url(
    client: AsyncClient, make_user, departments
) -> None:
    editor = await make_user("editor", departments["juridico"])
    content = make_pdf("download")
    doc = (await upload(client, editor, content=content, filename="Contrato Ação.pdf")).json()

    viewer = await make_user("viewer", departments["juridico"])
    response = await client.get(f"{URL}/{doc['id']}/download", headers=viewer.headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["expires_in"] == settings.presigned_url_expires_seconds == 300
    assert body["filename"] == "Contrato Ação.pdf"
    assert body["content_type"] == "application/pdf"

    query = parse_qs(urlsplit(body["url"]).query)
    assert query["X-Amz-Expires"] == ["300"]
    assert "X-Amz-Signature" in query

    # A URL funciona direto contra o MinIO, sem passar o binário pela API.
    async with httpx.AsyncClient() as raw:
        fetched = await raw.get(body["url"])
    assert fetched.status_code == 200
    assert fetched.content == content
    assert "attachment" in fetched.headers["content-disposition"]

    # Adulterar a assinatura invalida o acesso.
    async with httpx.AsyncClient() as raw:
        tampered = await raw.get(body["url"].replace("X-Amz-Signature=", "X-Amz-Signature=00"))
    assert tampered.status_code == 403


async def test_download_respects_scope(
    client: AsyncClient, make_user, departments, seeded_docs
) -> None:
    viewer = await make_user("viewer", departments["financeiro"])
    response = await client.get(
        f"{URL}/{seeded_docs['juridico'][0]}/download", headers=viewer.headers
    )
    assert response.status_code == 404


# ------------------------------------------------------------------ delete
async def test_editor_deletes_own_department_document(
    client: AsyncClient, storage: StorageService, make_user, departments
) -> None:
    editor = await make_user("editor", departments["juridico"])
    doc = (await upload(client, editor)).json()
    assert await storage.object_exists(doc["storage_key"])

    response = await client.delete(f"{URL}/{doc['id']}", headers=editor.headers)
    assert response.status_code == 204
    assert not await storage.object_exists(doc["storage_key"])
    assert (await client.get(f"{URL}/{doc['id']}", headers=editor.headers)).status_code == 404

    # Após excluir, o mesmo conteúdo pode ser reenviado.
    again = await client.delete(f"{URL}/{doc['id']}", headers=editor.headers)
    assert again.status_code == 404


async def test_viewer_cannot_delete(
    client: AsyncClient, storage: StorageService, make_user, departments
) -> None:
    editor = await make_user("editor", departments["juridico"])
    viewer = await make_user("viewer", departments["juridico"])
    doc = (await upload(client, editor)).json()
    response = await client.delete(f"{URL}/{doc['id']}", headers=viewer.headers)
    assert response.status_code == 403
    assert await storage.object_exists(doc["storage_key"])


async def test_editor_cannot_delete_other_department(
    client: AsyncClient, storage: StorageService, make_user, departments, seeded_docs
) -> None:
    editor = await make_user("editor", departments["juridico"])
    target = seeded_docs["financeiro"][0]
    response = await client.delete(f"{URL}/{target}", headers=editor.headers)
    assert response.status_code == 404


async def test_admin_deletes_any_document(
    client: AsyncClient, storage: StorageService, admin: AuthUser, make_user, departments
) -> None:
    editor = await make_user("editor", departments["financeiro"])
    content = make_docx()
    doc = (
        await upload(client, editor, filename="x.docx", content=content, content_type=DOCX_TYPE)
    ).json()
    response = await client.delete(f"{URL}/{doc['id']}", headers=admin.headers)
    assert response.status_code == 204
    assert not await storage.object_exists(doc["storage_key"])

    reupload = await upload(
        client, editor, filename="x.docx", content=content, content_type=DOCX_TYPE
    )
    assert reupload.status_code == 201

"""Testes de integração do worker ARQ, endpoints de chunks/reprocess e busca híbrida RRF."""

import io
import uuid

from arq import create_pool
from httpx import AsyncClient
from redis.asyncio import Redis

from app.core.config import settings
from app.services.embeddings import get_embedding_provider
from app.services.queue import get_redis_settings
from app.services.storage import StorageService
from app.worker import process_document
from tests.conftest import DOCX_TYPE, AuthUser, make_real_docx, make_real_pdf

DOCS_URL = "/api/v1/documents"
SEARCH_URL = "/api/v1/search"


def _worker_ctx(storage: StorageService) -> dict:
    return {"storage": storage, "embedder": get_embedding_provider()}


async def _upload_and_index(
    client: AsyncClient,
    storage: StorageService,
    user: AuthUser,
    *,
    filename: str,
    content: bytes,
    content_type: str,
    department_id: str | None = None,
    title: str | None = None,
) -> dict:
    data: dict[str, str] = {}
    if department_id:
        data["department_id"] = department_id
    if title:
        data["title"] = title
    resp = await client.post(
        DOCS_URL,
        data=data,
        files={"file": (filename, content, content_type)},
        headers=user.headers,
    )
    assert resp.status_code == 201, resp.text
    doc = resp.json()
    assert doc["status"] == "pending"

    ok = await process_document(_worker_ctx(storage), doc["id"])
    assert ok is True

    refreshed = await client.get(f"{DOCS_URL}/{doc['id']}", headers=user.headers)
    assert refreshed.status_code == 200
    return refreshed.json()


# ------------------------------------------------------------------ worker & ingestion
async def test_upload_enqueues_arq_job_in_redis(
    client: AsyncClient, make_user, departments
) -> None:
    editor = await make_user("editor", departments["juridico"])
    pdf = make_real_pdf(["Contrato de confidencialidade NDA entre as partes."])
    resp = await client.post(
        DOCS_URL,
        files={"file": ("nda.pdf", pdf, "application/pdf")},
        headers=editor.headers,
    )
    assert resp.status_code == 201
    doc_id = resp.json()["id"]

    pool = await create_pool(get_redis_settings())
    try:
        queued = await pool.queued_jobs()
    finally:
        await pool.aclose()

    assert any(j.function == "process_document" and doc_id in map(str, j.args) for j in queued)


async def test_worker_processes_pdf_docx_and_markdown_updating_metadata(
    client: AsyncClient,
    storage: StorageService,
    make_user,
    departments,
) -> None:
    editor = await make_user("editor", departments["juridico"])

    # 1. PDF com 2 páginas longas -> múltiplos chunks com page_number preservado
    p1 = " ".join(
        f"Clausula {i}: O locatario devera pagar aluguel mensal reajustado pelo IGPM."
        for i in range(1, 20)
    )
    p2 = " ".join(
        f"Paragrafo {i}: A garantia locaticia sera prestada mediante fianca bancaria."
        for i in range(1, 18)
    )
    pdf_doc = await _upload_and_index(
        client,
        storage,
        editor,
        filename="locacao.pdf",
        content=make_real_pdf([p1, p2]),
        content_type="application/pdf",
        title="Contrato de Locação Comercial",
    )
    assert pdf_doc["status"] == "indexed"
    assert pdf_doc["page_count"] == 2
    assert pdf_doc["chunk_count"] >= 3
    assert isinstance(pdf_doc["processing_ms"], int) and pdf_doc["processing_ms"] >= 0
    assert pdf_doc["error_message"] is None

    # Inspeciona chunks paginados via GET /api/v1/documents/{id}/chunks
    chunks_resp = await client.get(
        f"{DOCS_URL}/{pdf_doc['id']}/chunks",
        params={"page": 1, "page_size": 10},
        headers=editor.headers,
    )
    assert chunks_resp.status_code == 200
    chunks_page = chunks_resp.json()
    assert chunks_page["total"] == pdf_doc["chunk_count"]
    page_numbers = {item["page_number"] for item in chunks_page["items"]}
    assert page_numbers == {1, 2}

    # 2. DOCX com parágrafos e tabela
    docx_doc = await _upload_and_index(
        client,
        storage,
        editor,
        filename="fornecimento.docx",
        content=make_real_docx(
            ["Aditivo de Prestacao de Servicos de Nuvem"],
            [["SLA", "Disponibilidade"], ["Producao", "99.95%"]],
        ),
        content_type=DOCX_TYPE,
    )
    assert docx_doc["status"] == "indexed"
    assert docx_doc["page_count"] == 1
    assert docx_doc["chunk_count"] == 1

    # 3. Markdown
    md_doc = await _upload_and_index(
        client,
        storage,
        editor,
        filename="lgpd.md",
        content=(
            "# Política de Retenção de Dados Pessoais\n\n"
            "Os registros contratuais devem ser anonimizados após cinco anos."
        ).encode(),
        content_type="text/markdown",
    )
    assert md_doc["status"] == "indexed"
    assert md_doc["page_count"] == 1
    assert md_doc["chunk_count"] == 1


async def test_chunks_endpoint_enforces_department_isolation(
    client: AsyncClient,
    storage: StorageService,
    admin: AuthUser,
    make_user,
    departments,
) -> None:
    doc = await _upload_and_index(
        client,
        storage,
        admin,
        filename="restrito.md",
        content=b"# Auditoria Fiscal\n\nContingencia tributaria reservada ao financeiro.",
        content_type="text/markdown",
        department_id=departments["financeiro"],
    )
    juridico_viewer = await make_user("viewer", departments["juridico"])
    fin_viewer = await make_user("viewer", departments["financeiro"])

    forbidden_resp = await client.get(
        f"{DOCS_URL}/{doc['id']}/chunks", headers=juridico_viewer.headers
    )
    assert forbidden_resp.status_code == 404

    allowed_resp = await client.get(f"{DOCS_URL}/{doc['id']}/chunks", headers=fin_viewer.headers)
    assert allowed_resp.status_code == 200
    assert allowed_resp.json()["total"] == 1


async def test_worker_marks_failed_on_extraction_error_and_reprocess_recovers(
    client: AsyncClient,
    storage: StorageService,
    make_user,
    departments,
) -> None:
    editor = await make_user("editor", departments["juridico"])
    viewer = await make_user("viewer", departments["juridico"])
    other_editor = await make_user("editor", departments["financeiro"])

    # PDF com cabeçalho válido (%PDF-) mas estrutura interna inválida para pypdf
    broken_pdf = b"%PDF-1.4\ncorrupted-body-without-xref"
    upload_resp = await client.post(
        DOCS_URL,
        files={"file": ("quebrado.pdf", broken_pdf, "application/pdf")},
        headers=editor.headers,
    )
    assert upload_resp.status_code == 201
    doc = upload_resp.json()

    ok = await process_document(_worker_ctx(storage), doc["id"])
    assert ok is False

    failed = (await client.get(f"{DOCS_URL}/{doc['id']}", headers=editor.headers)).json()
    assert failed["status"] == "failed"
    assert failed["error_message"] is not None
    assert "PDF" in failed["error_message"]

    # RBAC em /reprocess: viewer = 403, editor de outro depto = 404
    assert (
        await client.post(f"{DOCS_URL}/{doc['id']}/reprocess", headers=viewer.headers)
    ).status_code == 403
    assert (
        await client.post(f"{DOCS_URL}/{doc['id']}/reprocess", headers=other_editor.headers)
    ).status_code == 404

    # Substitui o objeto no MinIO por um PDF íntegro e aciona /reprocess
    valid_bytes = make_real_pdf(["Contrato recuperado apos reprocessamento completo."])
    await storage.put_object(doc["storage_key"], io.BytesIO(valid_bytes), "application/pdf")

    redis_client = Redis.from_url(settings.redis_url)
    try:
        await redis_client.flushdb()
    finally:
        await redis_client.aclose()

    reproc_resp = await client.post(f"{DOCS_URL}/{doc['id']}/reprocess", headers=editor.headers)
    assert reproc_resp.status_code == 202, reproc_resp.text
    reset_body = reproc_resp.json()
    assert reset_body["status"] == "pending"
    assert reset_body["error_message"] is None

    # Confirma que o job foi reenfileirado no Redis e processa com sucesso
    pool = await create_pool(get_redis_settings())
    try:
        queued = await pool.queued_jobs()
    finally:
        await pool.aclose()
    assert any(j.function == "process_document" and doc["id"] in map(str, j.args) for j in queued)

    assert await process_document(_worker_ctx(storage), doc["id"]) is True
    recovered = (await client.get(f"{DOCS_URL}/{doc['id']}", headers=editor.headers)).json()
    assert recovered["status"] == "indexed"
    assert recovered["error_message"] is None
    assert recovered["page_count"] == 1
    assert recovered["chunk_count"] == 1


# ------------------------------------------------------------------ hybrid RRF search
async def test_search_fulltext_semantic_hybrid_and_department_rbac(
    client: AsyncClient,
    storage: StorageService,
    admin: AuthUser,
    make_user,
    departments,
) -> None:
    jur_id = departments["juridico"]
    fin_id = departments["financeiro"]
    ops_id = departments["operacoes"]

    jur_doc_1 = await _upload_and_index(
        client,
        storage,
        admin,
        filename="rescisao.pdf",
        content=make_real_pdf(
            [
                "Introducao geral das partes contratantes e foro de eleicao em Sao Paulo.",
                "Em caso de inadimplemento ou rescisão antecipada, aplica-se multa compensatória "
                "de vinte por cento sobre o saldo contratual remanescente.",
            ]
        ),
        content_type="application/pdf",
        department_id=jur_id,
        title="Contrato Master de Serviços",
    )

    jur_doc_2 = await _upload_and_index(
        client,
        storage,
        admin,
        filename="propriedade_intelectual.md",
        content=(
            "# Propriedade Intelectual e Licenciamento\n\n"
            "Todos os direitos autorais sobre códigos-fonte e patentes permanecem exclusivos."
        ).encode(),
        content_type="text/markdown",
        department_id=jur_id,
        title="Anexo de Propriedade Intelectual",
    )

    fin_doc = await _upload_and_index(
        client,
        storage,
        admin,
        filename="orcamento_rescisao.md",
        content=(
            "# Provisão Financeira de Contingências\n\n"
            "Reserva contábil destinada a cobrir multa compensatória de rescisão contratual "
            "e inadimplemento de fornecedores críticos."
        ).encode(),
        content_type="text/markdown",
        department_id=fin_id,
        title="Relatório de Provisões Financeiras",
    )

    # 1. Busca FULLTEXT como admin -> encontra chunks em Jurídico e Financeiro (stemming PT-BR)
    ft_resp = await client.post(
        SEARCH_URL,
        json={"q": "rescisão multa compensatória", "mode": "fulltext", "limit": 10},
        headers=admin.headers,
    )
    assert ft_resp.status_code == 200, ft_resp.text
    ft_body = ft_resp.json()
    assert ft_body["mode"] == "fulltext"
    assert ft_body["total"] == 2
    ft_doc_ids = {item["document_id"] for item in ft_body["items"]}
    assert ft_doc_ids == {jur_doc_1["id"], fin_doc["id"]}
    for item in ft_body["items"]:
        assert item["matched_by"] == ["fulltext"]
        assert item["score"] > 0

    # Verifica que o trecho do PDF jurídico aponta para a página 2 exata
    jur_hit = next(i for i in ft_body["items"] if i["document_id"] == jur_doc_1["id"])
    assert jur_hit["page_number"] == 2
    assert jur_hit["document_title"] == "Contrato Master de Serviços"

    # 2. Busca SEMANTIC como admin -> ordena por similaridade vetorial no pgvector
    sem_resp = await client.post(
        SEARCH_URL,
        json={"q": "direitos autorais patentes propriedade intelectual", "mode": "semantic"},
        headers=admin.headers,
    )
    assert sem_resp.status_code == 200
    sem_items = sem_resp.json()["items"]
    assert len(sem_items) >= 3
    assert sem_items[0]["document_id"] == jur_doc_2["id"]
    assert sem_items[0]["matched_by"] == ["semantic"]

    # 3. Busca HYBRID (RRF) -> combina fulltext + semantic com score RRF (1/(60+rank))
    hyb_resp = await client.post(
        SEARCH_URL,
        json={"q": "inadimplemento multa rescisão", "mode": "hybrid", "limit": 5},
        headers=admin.headers,
    )
    assert hyb_resp.status_code == 200
    hyb_items = hyb_resp.json()["items"]
    assert len(hyb_items) >= 2
    top = hyb_items[0]
    assert set(top["matched_by"]) == {"fulltext", "semantic"}
    # Rank 1 em ambos => 1/61 + 1/61 ~= 0.032787 (ou rank 1 + rank 2 => ~0.032523)
    assert top["score"] > 1.0 / 61.0
    assert hyb_items == sorted(hyb_items, key=lambda x: x["score"], reverse=True)

    # Também suporta GET /api/v1/search com query params e filtro por document_id
    get_resp = await client.get(
        SEARCH_URL,
        params={"q": "multa rescisão", "mode": "hybrid", "document_id": jur_doc_1["id"]},
        headers=admin.headers,
    )
    assert get_resp.status_code == 200
    assert all(i["document_id"] == jur_doc_1["id"] for i in get_resp.json()["items"])

    # 4. Isolamento RBAC obrigatório por departamento
    jur_viewer = await make_user("viewer", jur_id)
    jur_editor = await make_user("editor", jur_id)
    ops_viewer = await make_user("viewer", ops_id)
    no_dept_viewer = await make_user("viewer", None)

    for scoped_user in (jur_viewer, jur_editor):
        scoped_resp = await client.post(
            SEARCH_URL,
            json={"q": "inadimplemento multa rescisão", "mode": "hybrid"},
            headers=scoped_user.headers,
        )
        assert scoped_resp.status_code == 200
        items = scoped_resp.json()["items"]
        assert len(items) >= 1
        assert all(i["department_id"] == jur_id for i in items)
        assert all(i["document_id"] != fin_doc["id"] for i in items)

        # Tentar forçar department_id de outro departamento retorna vazio (sem vazamento)
        cross_resp = await client.post(
            SEARCH_URL,
            json={
                "q": "inadimplemento multa rescisão",
                "mode": "hybrid",
                "department_id": fin_id,
            },
            headers=scoped_user.headers,
        )
        assert cross_resp.status_code == 200
        assert cross_resp.json()["items"] == []

    # Departamento sem documentos indexados -> vazio même em busca semântica
    ops_resp = await client.post(
        SEARCH_URL,
        json={"q": "multa rescisão", "mode": "semantic"},
        headers=ops_viewer.headers,
    )
    assert ops_resp.status_code == 200
    assert ops_resp.json()["items"] == []

    # Usuário sem departamento -> vazio
    none_resp = await client.post(
        SEARCH_URL,
        json={"q": "multa rescisão", "mode": "hybrid"},
        headers=no_dept_viewer.headers,
    )
    assert none_resp.status_code == 200
    assert none_resp.json()["items"] == []

    # Admin filtrando por department_id específico
    admin_fin = await client.post(
        SEARCH_URL,
        json={"q": "multa rescisão", "mode": "hybrid", "department_id": fin_id},
        headers=admin.headers,
    )
    assert admin_fin.status_code == 200
    assert [i["document_id"] for i in admin_fin.json()["items"]] == [fin_doc["id"]]


async def test_search_validation_and_auth(client: AsyncClient, admin: AuthUser) -> None:
    assert (await client.post(SEARCH_URL, json={"q": "contrato"})).status_code == 401
    assert (
        await client.post(SEARCH_URL, json={"q": "   "}, headers=admin.headers)
    ).status_code == 422
    assert (
        await client.get(SEARCH_URL, params={"q": "   "}, headers=admin.headers)
    ).status_code == 422
    assert (
        await client.post(SEARCH_URL, json={"q": "contrato", "limit": 999}, headers=admin.headers)
    ).status_code == 422
    assert (
        await client.post(
            SEARCH_URL,
            json={"q": "contrato", "document_id": str(uuid.uuid4())},
            headers=admin.headers,
        )
    ).json()["items"] == []


async def test_search_on_empty_database_returns_200_empty_list(
    client: AsyncClient, admin: AuthUser
) -> None:
    for mode in ("hybrid", "fulltext", "semantic"):
        resp = await client.post(
            SEARCH_URL,
            json={"q": "aviso prévio", "mode": mode},
            headers=admin.headers,
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["mode"] == mode
        assert body["total"] == 0
        assert body["items"] == []

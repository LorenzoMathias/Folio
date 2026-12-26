"""Testes de integração da extração no worker, revisão humana, urgência e RBAC de prazos."""

from datetime import UTC, date, datetime, timedelta

from httpx import AsyncClient

from app.services.embeddings import get_embedding_provider
from app.services.storage import StorageService
from app.worker import process_document
from tests.conftest import AuthUser, make_real_pdf

DOCS_URL = "/api/v1/documents"
DEADLINES_URL = "/api/v1/deadlines"


def _worker_ctx(storage: StorageService) -> dict:
    return {"storage": storage, "embedder": get_embedding_provider()}


async def _upload_and_process(
    client: AsyncClient,
    storage: StorageService,
    user: AuthUser,
    *,
    filename: str,
    content: bytes,
    content_type: str = "application/pdf",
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
    assert await process_document(_worker_ctx(storage), doc["id"]) is True
    return doc


async def test_ingestion_extracts_deadlines_and_reprocess_preserves_reviewed_and_manual(
    client: AsyncClient,
    storage: StorageService,
    make_user,
    departments,
) -> None:
    editor = await make_user("editor", departments["juridico"])
    pdf = make_real_pdf(
        [
            "Clausula 1: Este contrato tem vigencia ate 30/11/2027 no valor de R$ 180.000,00.",
            "Clausula 2: A fatura inicial tem pagamento em 2027-01-15 no valor de R$ 15.000,00.\n"
            "Clausula 3: Exige-se aviso previo de 30 dias para encerramento.",
        ]
    )
    doc = await _upload_and_process(
        client, storage, editor, filename="contrato_master.pdf", content=pdf
    )

    resp = await client.get(
        DEADLINES_URL, params={"document_id": doc["id"]}, headers=editor.headers
    )
    assert resp.status_code == 200
    items = resp.json()["items"]
    assert len(items) == 3
    assert all(i["source"] == "extracted" for i in items)
    assert all(i["review_status"] == "pending_review" for i in items)

    by_cat = {i["category"]: i for i in items}
    assert by_cat["expiration"]["due_date"] == "2027-11-30"
    assert by_cat["expiration"]["amount_cents"] == 18_000_000
    assert by_cat["expiration"]["source_page"] == 1
    assert by_cat["payment"]["due_date"] == "2027-01-15"
    assert by_cat["payment"]["source_page"] == 2
    assert by_cat["notice"]["due_date"] == "2027-10-31"
    assert by_cat["notice"]["source_page"] == 2

    # Confirma expiration, descarta payment, deixa notice como pending_review
    confirm_resp = await client.patch(
        f"{DEADLINES_URL}/{by_cat['expiration']['id']}",
        json={"review_status": "confirmed", "title": "Vigência confirmada pelo jurídico"},
        headers=editor.headers,
    )
    assert confirm_resp.status_code == 200
    assert confirm_resp.json()["review_status"] == "confirmed"
    assert confirm_resp.json()["title"] == "Vigência confirmada pelo jurídico"

    dismiss_resp = await client.patch(
        f"{DEADLINES_URL}/{by_cat['payment']['id']}",
        json={"review_status": "dismissed"},
        headers=editor.headers,
    )
    assert dismiss_resp.status_code == 200
    assert dismiss_resp.json()["review_status"] == "dismissed"

    # Cria um prazo manual no documento
    manual_resp = await client.post(
        f"{DOCS_URL}/{doc['id']}/deadlines",
        json={
            "title": "Revisão anual de SLA",
            "category": "other",
            "due_date": "2027-06-01",
            "notify_days_before": 15,
            "amount_cents": 500_000,
            "currency": "brl",
        },
        headers=editor.headers,
    )
    assert manual_resp.status_code == 201, manual_resp.text
    manual_id = manual_resp.json()["id"]
    assert manual_resp.json()["source"] == "manual"
    assert manual_resp.json()["review_status"] == "confirmed"
    assert manual_resp.json()["currency"] == "BRL"

    # Reprocessa o documento -> substitui APENAS pending_review (notice), preserva demais!
    assert await process_document(_worker_ctx(storage), doc["id"]) is True

    after_items = (
        await client.get(DEADLINES_URL, params={"document_id": doc["id"]}, headers=editor.headers)
    ).json()["items"]
    assert len(after_items) == 4

    after_by_id = {i["id"]: i for i in after_items}
    # Confirmado, descartado e manual mantiveram os mesmos IDs e dados
    assert by_cat["expiration"]["id"] in after_by_id
    assert after_by_id[by_cat["expiration"]["id"]]["title"] == "Vigência confirmada pelo jurídico"
    assert by_cat["payment"]["id"] in after_by_id
    assert after_by_id[by_cat["payment"]["id"]]["review_status"] == "dismissed"
    assert manual_id in after_by_id

    # O pendente (notice) foi recriado com novo ID sem duplicar os revisados
    notices = [i for i in after_items if i["category"] == "notice"]
    assert len(notices) == 1
    assert notices[0]["id"] != by_cat["notice"]["id"]
    assert notices[0]["review_status"] == "pending_review"


async def test_urgency_summary_completion_and_department_isolation(
    client: AsyncClient,
    storage: StorageService,
    admin: AuthUser,
    make_user,
    departments,
) -> None:
    jur_id = departments["juridico"]
    fin_id = departments["financeiro"]
    today = datetime.now(UTC).date()

    jur_doc = await _upload_and_process(
        client,
        storage,
        admin,
        filename="jur.md",
        content=b"# Contrato Juridico\n\nTexto sem datas para controle manual.",
        content_type="text/markdown",
        department_id=jur_id,
        title="Contrato Jurídico",
    )
    fin_doc = await _upload_and_process(
        client,
        storage,
        admin,
        filename="fin.md",
        content=(
            f"# Contrato Financeiro\n\nVigência até {(today + timedelta(days=10)).isoformat()}."
        ).encode(),
        content_type="text/markdown",
        department_id=fin_id,
        title="Contrato Financeiro",
    )

    # Cria 4 prazos no Jurídico: overdue, due_soon, on_track e um a ser concluído
    async def _add(doc_id: str, title: str, delta_days: int, notify: int = 30) -> dict:
        r = await client.post(
            f"{DOCS_URL}/{doc_id}/deadlines",
            json={
                "title": title,
                "category": "expiration",
                "due_date": (today + timedelta(days=delta_days)).isoformat(),
                "notify_days_before": notify,
            },
            headers=admin.headers,
        )
        assert r.status_code == 201, r.text
        return r.json()

    d_overdue = await _add(jur_doc["id"], "Vencido", -5)
    d_due_soon = await _add(jur_doc["id"], "Vencendo", 10, notify=30)
    d_on_track = await _add(jur_doc["id"], "No prazo", 90, notify=30)
    d_completed = await _add(jur_doc["id"], "Concluído", -2)

    assert d_overdue["urgency"] == "overdue"
    assert d_overdue["days_remaining"] == -5
    assert d_due_soon["urgency"] == "due_soon"
    assert d_due_soon["days_remaining"] == 10
    assert d_on_track["urgency"] == "on_track"
    assert d_on_track["days_remaining"] == 90

    # Marca como concluído e depois desmarca e remarca para validar completed_at = null
    done_at = datetime.now(UTC).isoformat()
    mark_done = await client.patch(
        f"{DEADLINES_URL}/{d_completed['id']}",
        json={"completed_at": done_at},
        headers=admin.headers,
    )
    assert mark_done.status_code == 200
    assert mark_done.json()["urgency"] == "completed"

    unmark = await client.patch(
        f"{DEADLINES_URL}/{d_completed['id']}",
        json={"completed_at": None},
        headers=admin.headers,
    )
    assert unmark.status_code == 200
    assert unmark.json()["urgency"] == "overdue"

    await client.patch(
        f"{DEADLINES_URL}/{d_completed['id']}",
        json={"completed_at": done_at},
        headers=admin.headers,
    )

    # Filtros por urgência
    jur_viewer = await make_user("viewer", jur_id)
    fin_viewer = await make_user("viewer", fin_id)

    overdue_list = (
        await client.get(DEADLINES_URL, params={"urgency": "overdue"}, headers=jur_viewer.headers)
    ).json()
    assert [i["id"] for i in overdue_list["items"]] == [d_overdue["id"]]

    due_soon_list = (
        await client.get(DEADLINES_URL, params={"urgency": "due_soon"}, headers=jur_viewer.headers)
    ).json()
    assert [i["id"] for i in due_soon_list["items"]] == [d_due_soon["id"]]

    on_track_list = (
        await client.get(DEADLINES_URL, params={"urgency": "on_track"}, headers=jur_viewer.headers)
    ).json()
    assert [i["id"] for i in on_track_list["items"]] == [d_on_track["id"]]

    completed_list = (
        await client.get(DEADLINES_URL, params={"urgency": "completed"}, headers=jur_viewer.headers)
    ).json()
    assert [i["id"] for i in completed_list["items"]] == [d_completed["id"]]

    # Summary por departamento (isolamento RBAC)
    jur_summary = (await client.get(f"{DEADLINES_URL}/summary", headers=jur_viewer.headers)).json()
    assert jur_summary == {
        "overdue": 1,
        "due_soon": 1,
        "on_track": 1,
        "completed": 1,
        "pending_review": 0,
        "total": 4,
    }

    fin_summary = (await client.get(f"{DEADLINES_URL}/summary", headers=fin_viewer.headers)).json()
    assert fin_summary == {
        "overdue": 0,
        "due_soon": 0,
        "on_track": 0,
        "completed": 0,
        "pending_review": 1,
        "total": 1,
    }

    # Admin enxerga todos os departamentos consolidados
    admin_summary = (await client.get(f"{DEADLINES_URL}/summary", headers=admin.headers)).json()
    assert admin_summary["total"] == 5
    assert admin_summary["pending_review"] == 1

    # Isolamento: viewer/editor do jurídico não acessa prazo do financeiro
    jur_editor = await make_user("editor", jur_id)
    fin_deadlines = (
        await client.get(
            DEADLINES_URL, params={"document_id": fin_doc["id"]}, headers=admin.headers
        )
    ).json()["items"]
    assert len(fin_deadlines) == 1
    fin_deadline_id = fin_deadlines[0]["id"]

    assert (
        await client.patch(
            f"{DEADLINES_URL}/{fin_deadline_id}",
            json={"review_status": "confirmed"},
            headers=jur_editor.headers,
        )
    ).status_code == 404
    assert (
        await client.delete(f"{DEADLINES_URL}/{fin_deadline_id}", headers=jur_editor.headers)
    ).status_code == 404

    # Viewer não pode criar, editar nem deletar no próprio departamento
    assert (
        await client.post(
            f"{DOCS_URL}/{jur_doc['id']}/deadlines",
            json={
                "title": "Bloqueado",
                "category": "other",
                "due_date": date(2027, 1, 1).isoformat(),
            },
            headers=jur_viewer.headers,
        )
    ).status_code == 403
    assert (
        await client.patch(
            f"{DEADLINES_URL}/{d_overdue['id']}",
            json={"title": "Alterado"},
            headers=jur_viewer.headers,
        )
    ).status_code == 403
    assert (
        await client.delete(f"{DEADLINES_URL}/{d_overdue['id']}", headers=jur_viewer.headers)
    ).status_code == 403

    # Editor do mesmo departamento pode deletar
    assert (
        await client.delete(f"{DEADLINES_URL}/{d_overdue['id']}", headers=jur_editor.headers)
    ).status_code == 204

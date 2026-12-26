"""Pipeline de ingestão de documentos executado pelo worker ARQ."""

import logging
import re
import time
import uuid

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import SessionLocal
from app.models.deadline import Deadline, DeadlineReviewStatus, DeadlineSource
from app.models.document import Document, DocumentStatus
from app.models.document_chunk import DocumentChunk
from app.services.chunker import TextChunk, chunk_pages
from app.services.deadline_extractor import (
    ExtractedDeadlineCandidate,
    extract_deadlines_from_pages,
)
from app.services.embeddings import EmbeddingProvider, get_embedding_provider
from app.services.extractor import ExtractionError, extract_pages_with_metadata
from app.services.storage import StorageService, get_storage

logger = logging.getLogger("folio.ingestion")

_SENSITIVE_URI_RE = re.compile(r"[a-zA-Z][a-zA-Z0-9+.-]*://[^\s]+")
MAX_ERROR_LENGTH = 400


def sanitize_error_message(exc: BaseException) -> str:
    """Gera uma mensagem de erro limpa sem credenciais, URIs internas ou stacktrace."""
    if isinstance(exc, ExtractionError):
        raw = str(exc) or "document extraction failed"
    else:
        detail = str(exc).splitlines()[0] if str(exc) else ""
        raw = f"{type(exc).__name__}: {detail}" if detail else type(exc).__name__
    sanitized = _SENSITIVE_URI_RE.sub("[redacted-uri]", raw)
    sanitized = re.sub(r"\s+", " ", sanitized).strip()
    return sanitized[:MAX_ERROR_LENGTH] or "document processing failed"


async def _persist_indexed_document(
    session: AsyncSession,
    document_id: uuid.UUID,
    *,
    text_chunks: list[TextChunk],
    vectors: list[list[float]],
    deadline_candidates: list[ExtractedDeadlineCandidate],
    total_pages: int,
    elapsed_ms: int,
) -> int | None:
    doc = await session.get(Document, document_id)
    if doc is None:
        return None

    await session.execute(delete(DocumentChunk).where(DocumentChunk.document_id == document_id))
    await session.execute(
        delete(Deadline).where(
            Deadline.document_id == document_id,
            Deadline.source == DeadlineSource.EXTRACTED,
            Deadline.review_status == DeadlineReviewStatus.PENDING_REVIEW,
        )
    )
    await session.flush()

    preserved_rows = (
        await session.execute(
            select(Deadline.due_date, Deadline.category).where(Deadline.document_id == document_id)
        )
    ).all()
    preserved_keys = {(row.due_date, row.category) for row in preserved_rows}

    session.add_all(
        [
            DocumentChunk(
                document_id=document_id,
                chunk_index=tc.chunk_index,
                page_number=tc.page_number,
                content=tc.content,
                embedding=vec,
            )
            for tc, vec in zip(text_chunks, vectors, strict=True)
        ]
    )

    new_deadlines = [
        Deadline(
            document_id=document_id,
            department_id=doc.department_id,
            title=cand.title[:255],
            category=cand.category,
            due_date=cand.due_date,
            notify_days_before=cand.notify_days_before,
            amount_cents=cand.amount_cents,
            currency=cand.currency,
            source=DeadlineSource.EXTRACTED,
            review_status=DeadlineReviewStatus.PENDING_REVIEW,
            source_page=cand.source_page,
            source_excerpt=cand.source_excerpt,
        )
        for cand in deadline_candidates
        if (cand.due_date, cand.category) not in preserved_keys
    ]
    if new_deadlines:
        session.add_all(new_deadlines)

    doc.status = DocumentStatus.INDEXED
    doc.page_count = total_pages
    doc.chunk_count = len(text_chunks)
    doc.processing_ms = elapsed_ms
    doc.error_message = None
    await session.commit()
    return len(new_deadlines)


async def run_document_ingestion(
    document_id: uuid.UUID,
    *,
    storage: StorageService | None = None,
    embedder: EmbeddingProvider | None = None,
) -> bool:
    """Processa um documento fim a fim: MinIO -> Extração -> Chunks -> Embeddings -> PG.

    Retorna `True` quando indexado com sucesso, `False` quando o documento não existe ou falha.
    """
    storage_svc = storage or get_storage()
    embedding_svc = embedder or get_embedding_provider()
    started = time.perf_counter()

    # 1. Marca status = processing e obtém metadados do documento
    async with SessionLocal() as session:
        document = await session.get(Document, document_id)
        if document is None:
            logger.warning(
                "document not found for ingestion",
                extra={"document_id": str(document_id)},
            )
            return False
        storage_key = document.storage_key
        content_type = document.content_type
        document.status = DocumentStatus.PROCESSING
        document.error_message = None
        await session.commit()

    try:
        # 2. Baixa bytes do MinIO e extrai páginas
        raw_bytes = await storage_svc.get_object_bytes(storage_key)
        extracted = extract_pages_with_metadata(raw_bytes, content_type)
        if not extracted.pages:
            raise ExtractionError("no extractable text found in document")

        # 3. Divide cada página em chunks preservando page_number
        text_chunks = chunk_pages(
            extracted.pages,
            target_size=settings.chunk_target_size,
            max_size=max(settings.chunk_target_size + 100, settings.chunk_target_size),
            overlap=settings.chunk_overlap,
        )
        if not text_chunks:
            raise ExtractionError("no text chunks generated from document")

        # 4. Gera embeddings em lote e extrai candidatos a prazos contratuais
        vectors = await embedding_svc.embed_documents([c.content for c in text_chunks])
        if len(vectors) != len(text_chunks):
            raise RuntimeError("embedding count mismatch")

        deadline_candidates = extract_deadlines_from_pages(extracted.pages)
        elapsed_ms = max(round((time.perf_counter() - started) * 1000), 0)

        # 5. Substitui chunks + prazos pendentes extraídos e marca indexed atomicamente
        async with SessionLocal() as session:
            inserted_deadlines = await _persist_indexed_document(
                session,
                document_id,
                text_chunks=text_chunks,
                vectors=vectors,
                deadline_candidates=deadline_candidates,
                total_pages=extracted.total_pages,
                elapsed_ms=elapsed_ms,
            )
            if inserted_deadlines is None:
                return False

        logger.info(
            "document indexed",
            extra={
                "document_id": str(document_id),
                "page_count": extracted.total_pages,
                "chunk_count": len(text_chunks),
                "deadlines_extracted": inserted_deadlines,
                "processing_ms": elapsed_ms,
            },
        )
        return True

    except Exception as exc:
        elapsed_ms = max(round((time.perf_counter() - started) * 1000), 0)
        error_msg = sanitize_error_message(exc)
        logger.exception(
            "document ingestion failed",
            extra={"document_id": str(document_id), "error": error_msg},
        )
        async with SessionLocal() as session:
            await session.execute(
                update(Document)
                .where(Document.id == document_id)
                .values(
                    status=DocumentStatus.FAILED,
                    error_message=error_msg,
                    processing_ms=elapsed_ms,
                )
            )
            await session.commit()
        return False

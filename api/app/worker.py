"""Worker ARQ para processamento assíncrono de documentos.

Execução: `uv run arq app.worker.WorkerSettings`
"""

import logging
import uuid
from typing import Any

from app.core.config import settings
from app.core.db import engine
from app.core.logging import configure_logging
from app.services.embeddings import EmbeddingProvider, get_embedding_provider
from app.services.ingestion_service import run_document_ingestion
from app.services.queue import get_redis_settings
from app.services.storage import StorageService, get_storage

logger = logging.getLogger("folio.worker")


async def startup(ctx: dict[str, Any]) -> None:
    configure_logging(settings.log_level)
    ctx["storage"] = get_storage()
    ctx["embedder"] = get_embedding_provider()
    logger.info(
        "arq worker started",
        extra={
            "embedding_provider": settings.embedding_provider,
            "embedding_model": settings.embedding_model,
        },
    )


async def shutdown(_: dict[str, Any]) -> None:
    await engine.dispose()
    logger.info("arq worker stopped")


async def process_document(ctx: dict[str, Any], document_id: str | uuid.UUID) -> bool:
    doc_uuid = document_id if isinstance(document_id, uuid.UUID) else uuid.UUID(str(document_id))
    storage: StorageService | None = ctx.get("storage")
    embedder: EmbeddingProvider | None = ctx.get("embedder")
    return await run_document_ingestion(doc_uuid, storage=storage, embedder=embedder)


class WorkerSettings:
    functions = [process_document]  # noqa: RUF012
    on_startup = startup
    on_shutdown = shutdown
    redis_settings = get_redis_settings()
    max_jobs = 4
    job_timeout = 300

"""Fila de jobs ARQ no Redis para processamento assíncrono de documentos."""

import logging
import uuid

from arq import create_pool
from arq.connections import ArqRedis, RedisSettings

from app.core.config import settings

logger = logging.getLogger("folio.queue")


def get_redis_settings() -> RedisSettings:
    return RedisSettings.from_dsn(settings.redis_url)


class TaskQueueService:
    """Enfileirador assíncrono sobre ARQ/Redis."""

    def __init__(self) -> None:
        self._pool: ArqRedis | None = None

    async def _get_pool(self) -> ArqRedis:
        if self._pool is None:
            self._pool = await create_pool(get_redis_settings())
        return self._pool

    async def enqueue_process_document(self, document_id: uuid.UUID) -> str | None:
        pool = await self._get_pool()
        job = await pool.enqueue_job("process_document", str(document_id))
        job_id = job.job_id if job is not None else None
        logger.info(
            "enqueued process_document",
            extra={"document_id": str(document_id), "job_id": job_id},
        )
        return job_id

    async def close(self) -> None:
        if self._pool is not None:
            await self._pool.aclose()
            self._pool = None


_task_queue: TaskQueueService | None = None


def get_task_queue() -> TaskQueueService:
    global _task_queue  # noqa: PLW0603
    if _task_queue is None:
        _task_queue = TaskQueueService()
    return _task_queue


async def close_task_queue() -> None:
    global _task_queue  # noqa: PLW0603
    if _task_queue is not None:
        await _task_queue.close()
        _task_queue = None

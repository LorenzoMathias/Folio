import asyncio
import time
from collections.abc import Awaitable, Callable

from redis.asyncio import Redis
from sqlalchemy import text

from app.core.config import settings
from app.core.db import engine
from app.schemas.health import CheckResult, ReadyResponse
from app.services.storage import get_storage


async def check_postgres() -> None:
    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))


async def check_redis() -> None:
    client = Redis.from_url(
        settings.redis_url,
        socket_connect_timeout=settings.health_check_timeout_seconds,
        socket_timeout=settings.health_check_timeout_seconds,
    )
    try:
        if not await client.ping():
            raise RuntimeError("redis ping failed")
    finally:
        await client.aclose()


async def check_minio() -> None:
    await get_storage().check()


CHECKS: dict[str, Callable[[], Awaitable[None]]] = {
    "postgres": check_postgres,
    "redis": check_redis,
    "minio": check_minio,
}


async def _run(check: Callable[[], Awaitable[None]]) -> CheckResult:
    start = time.perf_counter()
    try:
        await asyncio.wait_for(check(), timeout=settings.health_check_timeout_seconds)
    except Exception as exc:
        return CheckResult(
            status="error",
            latency_ms=round((time.perf_counter() - start) * 1000, 2),
            error=f"{type(exc).__name__}: {exc}"[:300] if str(exc) else type(exc).__name__,
        )
    return CheckResult(status="ok", latency_ms=round((time.perf_counter() - start) * 1000, 2))


async def readiness() -> ReadyResponse:
    names = list(CHECKS)
    results = await asyncio.gather(*(_run(CHECKS[n]) for n in names))
    checks = dict(zip(names, results, strict=True))
    ready = all(r.status == "ok" for r in results)
    return ReadyResponse(status="ready" if ready else "not_ready", checks=checks)

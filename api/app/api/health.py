from fastapi import APIRouter, Response, status

from app.schemas.health import LiveResponse, ReadyResponse
from app.services import health_service

router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live", response_model=LiveResponse)
async def live() -> LiveResponse:
    """Liveness: o processo está de pé (não toca dependências externas)."""
    return LiveResponse()


@router.get(
    "/ready",
    response_model=ReadyResponse,
    responses={503: {"model": ReadyResponse, "description": "Alguma dependência indisponível"}},
)
async def ready(response: Response) -> ReadyResponse:
    """Readiness: valida conexão real com PostgreSQL, Redis e MinIO."""
    result = await health_service.readiness()
    if result.status != "ready":
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return result

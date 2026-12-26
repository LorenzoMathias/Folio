import uuid
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import ValidationError as PydanticValidationError

from app.api.deps import CurrentUser, EmbedderDep, SessionDep
from app.schemas.search import SearchMode, SearchRequest, SearchResponse
from app.services import search_service
from app.services.errors import ValidationError

router = APIRouter(prefix="/search", tags=["search"])


@router.post("", response_model=SearchResponse)
async def search_post(
    payload: SearchRequest,
    session: SessionDep,
    embedder: EmbedderDep,
    user: CurrentUser,
) -> SearchResponse:
    return await search_service.search_chunks(session, embedder, user, payload)


@router.get("", response_model=SearchResponse)
async def search_get(
    session: SessionDep,
    embedder: EmbedderDep,
    user: CurrentUser,
    q: Annotated[str, Query(min_length=1, max_length=500)],
    mode: SearchMode = SearchMode.HYBRID,
    department_id: uuid.UUID | None = None,
    document_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> SearchResponse:
    try:
        request = SearchRequest(
            q=q,
            mode=mode,
            department_id=department_id,
            document_id=document_id,
            limit=limit,
        )
    except PydanticValidationError as exc:
        raise ValidationError("query must not be blank") from exc
    return await search_service.search_chunks(session, embedder, user, request)

"""Busca híbrida (Full-Text `tsvector` + Vetorial `pgvector`) com Reciprocal Rank Fusion."""

import uuid
from dataclasses import dataclass, field

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.document import Document, DocumentStatus
from app.models.document_chunk import DocumentChunk
from app.models.user import User, UserRole
from app.schemas.search import (
    MatchedBy,
    SearchMode,
    SearchRequest,
    SearchResponse,
    SearchResultItem,
)
from app.services.embeddings import EmbeddingProvider

RRF_K = 60
CANDIDATE_MULTIPLIER = 3
MIN_CANDIDATES = 30


@dataclass
class _Candidate:
    chunk_id: uuid.UUID
    document_id: uuid.UUID
    document_title: str
    department_id: uuid.UUID
    page_number: int
    chunk_index: int
    content: str


@dataclass
class _FusedEntry:
    candidate: _Candidate
    rrf_score: float = 0.0
    raw_score: float = 0.0
    matched_by: list[MatchedBy] = field(default_factory=list)


def _apply_scope_filters(
    stmt: Select,
    user: User,
    department_id: uuid.UUID | None,
    document_id: uuid.UUID | None,
) -> Select:
    stmt = stmt.where(Document.status == DocumentStatus.INDEXED)
    if user.role != UserRole.ADMIN:
        if user.department_id is None:
            return stmt.where(False)
        stmt = stmt.where(Document.department_id == user.department_id)
    if department_id is not None:
        stmt = stmt.where(Document.department_id == department_id)
    if document_id is not None:
        stmt = stmt.where(DocumentChunk.document_id == document_id)
    return stmt


async def _fetch_fulltext(
    session: AsyncSession,
    user: User,
    query: str,
    department_id: uuid.UUID | None,
    document_id: uuid.UUID | None,
    candidate_limit: int,
) -> list[tuple[_Candidate, float]]:
    ts_query = func.websearch_to_tsquery("pt_unaccent", query)
    rank_expr = func.ts_rank(DocumentChunk.search_vector, ts_query)

    stmt = (
        select(
            DocumentChunk.id,
            DocumentChunk.document_id,
            Document.title,
            Document.department_id,
            DocumentChunk.page_number,
            DocumentChunk.chunk_index,
            DocumentChunk.content,
            rank_expr.label("rank_score"),
        )
        .join(Document, Document.id == DocumentChunk.document_id)
        .where(DocumentChunk.search_vector.op("@@")(ts_query))
    )
    stmt = _apply_scope_filters(stmt, user, department_id, document_id)
    stmt = stmt.order_by(rank_expr.desc(), DocumentChunk.chunk_index.asc()).limit(candidate_limit)

    rows = (await session.execute(stmt)).all()
    return [
        (
            _Candidate(
                chunk_id=row.id,
                document_id=row.document_id,
                document_title=row.title,
                department_id=row.department_id,
                page_number=row.page_number,
                chunk_index=row.chunk_index,
                content=row.content,
            ),
            float(row.rank_score),
        )
        for row in rows
    ]


async def _fetch_semantic(
    session: AsyncSession,
    embedder: EmbeddingProvider,
    user: User,
    query: str,
    department_id: uuid.UUID | None,
    document_id: uuid.UUID | None,
    candidate_limit: int,
) -> list[tuple[_Candidate, float]]:
    query_vec = await embedder.embed_query(query)
    distance_expr = DocumentChunk.embedding.cosine_distance(query_vec)

    stmt = select(
        DocumentChunk.id,
        DocumentChunk.document_id,
        Document.title,
        Document.department_id,
        DocumentChunk.page_number,
        DocumentChunk.chunk_index,
        DocumentChunk.content,
        distance_expr.label("distance"),
    ).join(Document, Document.id == DocumentChunk.document_id)
    stmt = _apply_scope_filters(stmt, user, department_id, document_id)
    stmt = stmt.order_by(distance_expr.asc(), DocumentChunk.chunk_index.asc()).limit(
        candidate_limit
    )

    rows = (await session.execute(stmt)).all()
    return [
        (
            _Candidate(
                chunk_id=row.id,
                document_id=row.document_id,
                document_title=row.title,
                department_id=row.department_id,
                page_number=row.page_number,
                chunk_index=row.chunk_index,
                content=row.content,
            ),
            max(0.0, 1.0 - float(row.distance)),
        )
        for row in rows
    ]


def fuse_rrf(
    fulltext_results: list[tuple[_Candidate, float]],
    semantic_results: list[tuple[_Candidate, float]],
    *,
    mode: SearchMode,
    limit: int,
    k: int = RRF_K,
) -> list[SearchResultItem]:
    """Combina resultados usando Reciprocal Rank Fusion `1 / (k + rank)` (rank 1-based)."""
    fused: dict[uuid.UUID, _FusedEntry] = {}

    for rank, (cand, raw_score) in enumerate(fulltext_results, start=1):
        entry = fused.get(cand.chunk_id)
        if entry is None:
            entry = _FusedEntry(candidate=cand)
            fused[cand.chunk_id] = entry
        entry.rrf_score += 1.0 / (k + rank)
        entry.raw_score = raw_score
        if "fulltext" not in entry.matched_by:
            entry.matched_by.append("fulltext")

    for rank, (cand, raw_score) in enumerate(semantic_results, start=1):
        entry = fused.get(cand.chunk_id)
        if entry is None:
            entry = _FusedEntry(candidate=cand)
            fused[cand.chunk_id] = entry
        entry.rrf_score += 1.0 / (k + rank)
        if not entry.raw_score:
            entry.raw_score = raw_score
        if "semantic" not in entry.matched_by:
            entry.matched_by.append("semantic")

    if mode == SearchMode.HYBRID:
        ordered = sorted(
            fused.values(),
            key=lambda e: (-e.rrf_score, -len(e.matched_by), -e.raw_score, e.candidate.chunk_index),
        )
        return [
            SearchResultItem(
                document_id=e.candidate.document_id,
                document_title=e.candidate.document_title,
                department_id=e.candidate.department_id,
                page_number=e.candidate.page_number,
                chunk_index=e.candidate.chunk_index,
                content=e.candidate.content,
                score=round(e.rrf_score, 6),
                matched_by=e.matched_by,
            )
            for e in ordered[:limit]
        ]

    ordered_single = sorted(
        fused.values(),
        key=lambda e: (-e.raw_score, -e.rrf_score, e.candidate.chunk_index),
    )
    return [
        SearchResultItem(
            document_id=e.candidate.document_id,
            document_title=e.candidate.document_title,
            department_id=e.candidate.department_id,
            page_number=e.candidate.page_number,
            chunk_index=e.candidate.chunk_index,
            content=e.candidate.content,
            score=round(e.raw_score, 6),
            matched_by=e.matched_by,
        )
        for e in ordered_single[:limit]
    ]


async def _has_indexed_chunks_in_scope(
    session: AsyncSession,
    user: User,
    department_id: uuid.UUID | None,
    document_id: uuid.UUID | None,
) -> bool:
    stmt = select(DocumentChunk.id).join(Document, Document.id == DocumentChunk.document_id)
    stmt = _apply_scope_filters(stmt, user, department_id, document_id).limit(1)
    return (await session.scalar(stmt)) is not None


async def search_chunks(
    session: AsyncSession,
    embedder: EmbeddingProvider,
    user: User,
    request: SearchRequest,
) -> SearchResponse:
    # Retorna lista vazia (200) de imediato se não houver trechos indexados no escopo,
    # evitando carregar/baixar modelo de embedding sem necessidade em bases vazias.
    if not await _has_indexed_chunks_in_scope(
        session, user, request.department_id, request.document_id
    ):
        return SearchResponse(
            query=request.q,
            mode=request.mode,
            total=0,
            items=[],
        )

    candidate_limit = (
        max(request.limit * CANDIDATE_MULTIPLIER, MIN_CANDIDATES)
        if request.mode == SearchMode.HYBRID
        else request.limit
    )

    fulltext_hits: list[tuple[_Candidate, float]] = []
    semantic_hits: list[tuple[_Candidate, float]] = []

    if request.mode in {SearchMode.HYBRID, SearchMode.FULLTEXT}:
        fulltext_hits = await _fetch_fulltext(
            session,
            user,
            request.q,
            request.department_id,
            request.document_id,
            candidate_limit,
        )

    if request.mode in {SearchMode.HYBRID, SearchMode.SEMANTIC}:
        semantic_hits = await _fetch_semantic(
            session,
            embedder,
            user,
            request.q,
            request.department_id,
            request.document_id,
            candidate_limit,
        )

    items = fuse_rrf(
        fulltext_hits,
        semantic_hits,
        mode=request.mode,
        limit=request.limit,
        k=RRF_K,
    )
    return SearchResponse(
        query=request.q,
        mode=request.mode,
        total=len(items),
        items=items,
    )

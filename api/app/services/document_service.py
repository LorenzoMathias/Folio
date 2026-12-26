import logging
import math
import re
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import Select, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.department import Department
from app.models.document import Document, DocumentStatus
from app.models.document_chunk import DocumentChunk
from app.models.user import User, UserRole
from app.schemas.document import (
    DocumentChunkPage,
    DocumentChunkRead,
    DocumentPage,
    DocumentRead,
    DownloadURLResponse,
)
from app.services.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.services.file_validation import ValidatedFile
from app.services.queue import TaskQueueService
from app.services.storage import StorageService

logger = logging.getLogger("folio.documents")

MAX_TAGS = 20
MAX_TAG_LENGTH = 64
_TAG_RE = re.compile(r"\s+")


# ------------------------------------------------------------------ helpers
def parse_tags(raw: list[str] | None) -> list[str]:
    """Aceita tags repetidas (`tags=a&tags=b`) e/ou separadas por vírgula."""
    tags: list[str] = []
    for item in raw or []:
        for part in item.split(","):
            tag = _TAG_RE.sub(" ", part).strip().lower()
            if not tag:
                continue
            if len(tag) > MAX_TAG_LENGTH:
                raise ValidationError(f"tag '{tag[:20]}...' exceeds {MAX_TAG_LENGTH} characters")
            if tag not in tags:
                tags.append(tag)
    if len(tags) > MAX_TAGS:
        raise ValidationError(f"at most {MAX_TAGS} tags are allowed")
    return tags


def can_access_department(user: User, department_id: uuid.UUID) -> bool:
    return user.role == UserRole.ADMIN or (
        user.department_id is not None and user.department_id == department_id
    )


def scoped_query(user: User) -> Select[tuple[Document]]:
    stmt = select(Document)
    if user.role != UserRole.ADMIN:
        if user.department_id is None:
            return stmt.where(False)  # usuário sem departamento não enxerga nada
        stmt = stmt.where(Document.department_id == user.department_id)
    return stmt


def build_storage_key(department_id: uuid.UUID, document_id: uuid.UUID, ext: str) -> str:
    return f"departments/{department_id}/documents/{document_id}/original{ext}"


# ------------------------------------------------------------------ queries
async def get_document_for_user(
    session: AsyncSession, user: User, document_id: uuid.UUID
) -> Document:
    """Retorna 404 tanto para inexistente quanto fora do escopo (não vaza existência)."""
    document = await session.scalar(scoped_query(user).where(Document.id == document_id))
    if document is None:
        raise NotFoundError("document not found")
    return document


async def list_documents(
    session: AsyncSession,
    user: User,
    *,
    page: int,
    page_size: int,
    status: DocumentStatus | None = None,
    department_id: uuid.UUID | None = None,
    tag: str | None = None,
    q: str | None = None,
) -> DocumentPage:
    stmt = scoped_query(user)
    if status is not None:
        stmt = stmt.where(Document.status == status)
    if department_id is not None:
        stmt = stmt.where(Document.department_id == department_id)
    if tag:
        stmt = stmt.where(Document.tags.contains([tag.strip().lower()]))
    if q and q.strip():
        escaped = q.strip().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
        stmt = stmt.where(Document.title.ilike(f"%{escaped}%", escape="\\"))

    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = await session.scalars(
        stmt.order_by(Document.created_at.desc(), Document.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return DocumentPage(
        items=[DocumentRead.model_validate(d) for d in rows],
        total=total,
        page=page,
        page_size=page_size,
        pages=math.ceil(total / page_size) if total else 0,
    )


# ------------------------------------------------------------------ commands
async def create_document(
    session: AsyncSession,
    storage: StorageService,
    user: User,
    file: ValidatedFile,
    *,
    title: str | None,
    department_id: uuid.UUID | None,
    tags: list[str],
    queue: TaskQueueService | None = None,
) -> Document:
    if user.role not in {UserRole.ADMIN, UserRole.EDITOR}:
        raise ForbiddenError("insufficient permissions")

    target_department = department_id or user.department_id
    if target_department is None:
        raise ValidationError("department_id is required")
    if not can_access_department(user, target_department):
        raise ForbiddenError("you cannot upload documents to this department")
    if await session.get(Department, target_department) is None:
        raise NotFoundError("department not found")

    existing_id = await session.scalar(
        select(Document.id).where(
            Document.department_id == target_department,
            Document.sha256_hash == file.sha256_hash,
        )
    )
    if existing_id is not None:
        raise ConflictError(
            "document with identical content already exists in this department",
            extra={"existing_document_id": str(existing_id)},
        )

    document_id = uuid.uuid4()
    storage_key = build_storage_key(target_department, document_id, file.extension)
    clean_title = (title or "").strip() or file.filename.rsplit(".", 1)[0] or file.filename

    await storage.put_object(
        storage_key,
        file.stream,
        file.content_type,
        metadata={"document-id": str(document_id), "sha256": file.sha256_hash},
    )

    document = Document(
        id=document_id,
        title=clean_title[:255],
        original_filename=file.filename,
        content_type=file.content_type,
        size_bytes=file.size_bytes,
        sha256_hash=file.sha256_hash,
        storage_key=storage_key,
        status=DocumentStatus.PENDING,
        department_id=target_department,
        uploaded_by=user.id,
        tags=tags,
    )
    session.add(document)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        await _safe_delete_object(storage, storage_key)
        existing_id = await session.scalar(
            select(Document.id).where(
                Document.department_id == target_department,
                Document.sha256_hash == file.sha256_hash,
            )
        )
        raise ConflictError(
            "document with identical content already exists in this department",
            extra={"existing_document_id": str(existing_id) if existing_id else None},
        ) from exc
    except Exception:
        await session.rollback()
        await _safe_delete_object(storage, storage_key)
        raise

    await session.refresh(document)
    logger.info(
        "document uploaded",
        extra={
            "document_id": str(document.id),
            "department_id": str(target_department),
            "size_bytes": file.size_bytes,
            "content_type": file.content_type,
        },
    )
    if queue is not None:
        try:
            await queue.enqueue_process_document(document.id)
        except Exception:
            logger.exception(
                "failed to enqueue document processing after upload",
                extra={"document_id": str(document.id)},
            )
    return document


def build_download_url(storage: StorageService, document: Document) -> DownloadURLResponse:
    expires_in = settings.presigned_url_expires_seconds
    url = storage.presigned_get_url(
        document.storage_key,
        expires_in,
        filename=document.original_filename,
        content_type=document.content_type,
    )
    return DownloadURLResponse(
        url=url,
        expires_in=expires_in,
        expires_at=datetime.now(UTC) + timedelta(seconds=expires_in),
        filename=document.original_filename,
        content_type=document.content_type,
    )


async def delete_document(
    session: AsyncSession, storage: StorageService, user: User, document_id: uuid.UUID
) -> None:
    document = await get_document_for_user(session, user, document_id)
    if user.role not in {UserRole.ADMIN, UserRole.EDITOR}:
        raise ForbiddenError("insufficient permissions")

    # Remove primeiro do storage: se falhar, o registro permanece consistente.
    await storage.delete_object(document.storage_key)
    await session.delete(document)
    await session.commit()
    logger.info("document deleted", extra={"document_id": str(document_id)})


async def reprocess_document(
    session: AsyncSession,
    queue: TaskQueueService,
    user: User,
    document_id: uuid.UUID,
) -> Document:
    document = await get_document_for_user(session, user, document_id)
    if user.role not in {UserRole.ADMIN, UserRole.EDITOR}:
        raise ForbiddenError("insufficient permissions")

    document.status = DocumentStatus.PENDING
    document.error_message = None
    await session.commit()
    await session.refresh(document)

    await queue.enqueue_process_document(document.id)
    logger.info("document reprocess scheduled", extra={"document_id": str(document.id)})
    return document


async def list_document_chunks(
    session: AsyncSession,
    user: User,
    document_id: uuid.UUID,
    *,
    page: int,
    page_size: int,
) -> DocumentChunkPage:
    document = await get_document_for_user(session, user, document_id)
    base_stmt = select(DocumentChunk).where(DocumentChunk.document_id == document.id)
    total = await session.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    rows = await session.scalars(
        base_stmt.order_by(DocumentChunk.chunk_index.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return DocumentChunkPage(
        items=[DocumentChunkRead.model_validate(c) for c in rows],
        total=total,
        page=page,
        page_size=page_size,
        pages=math.ceil(total / page_size) if total else 0,
    )


async def _safe_delete_object(storage: StorageService, key: str) -> None:
    try:
        await storage.delete_object(key)
    except Exception:
        logger.exception("failed to cleanup orphan object", extra={"storage_key": key})

import uuid
from typing import Annotated

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)

from app.api.deps import CurrentUser, QueueDep, SessionDep, StorageDep, require_roles
from app.core.config import settings
from app.models.document import DocumentStatus
from app.models.user import User, UserRole
from app.schemas.deadline import DeadlineCreate, DeadlineRead
from app.schemas.document import (
    DocumentChunkPage,
    DocumentPage,
    DocumentRead,
    DownloadURLResponse,
)
from app.services import deadline_service, document_service
from app.services.file_validation import FileTooLargeError, InvalidFileError, validate_upload

router = APIRouter(prefix="/documents", tags=["documents"])

Uploader = Annotated[User, Depends(require_roles(UserRole.ADMIN, UserRole.EDITOR))]


@router.post(
    "",
    response_model=DocumentRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        409: {"description": "Documento idêntico (SHA-256) já existe no departamento"},
        413: {"description": "Arquivo excede o tamanho máximo"},
        415: {"description": "Tipo de arquivo não suportado"},
    },
)
async def upload_document(
    session: SessionDep,
    storage: StorageDep,
    queue: QueueDep,
    user: Uploader,
    file: Annotated[UploadFile, File(description="PDF, DOCX ou Markdown (.md)")],
    title: Annotated[str | None, Form(max_length=255)] = None,
    department_id: Annotated[
        uuid.UUID | None,
        Form(
            description="Obrigatório para admin sem departamento; padrão: departamento do usuário"
        ),
    ] = None,
    tags: Annotated[list[str] | None, Form(description="Repetido ou separado por vírgulas")] = None,
) -> DocumentRead:
    parsed_tags = document_service.parse_tags(tags)
    try:
        validated = await validate_upload(file, settings.max_upload_bytes)
    except FileTooLargeError as exc:
        raise HTTPException(
            status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"file exceeds the maximum size of {exc.max_bytes} bytes",
        ) from exc
    except InvalidFileError as exc:
        raise HTTPException(exc.status_code, detail=exc.message) from exc

    try:
        document = await document_service.create_document(
            session,
            storage,
            user,
            validated,
            title=title,
            department_id=department_id,
            tags=parsed_tags,
            queue=queue,
        )
    finally:
        validated.stream.close()
    return DocumentRead.model_validate(document)


@router.get("", response_model=DocumentPage)
async def list_documents(
    session: SessionDep,
    user: CurrentUser,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    status_filter: Annotated[DocumentStatus | None, Query(alias="status")] = None,
    department_id: uuid.UUID | None = None,
    tag: Annotated[str | None, Query(max_length=64)] = None,
    q: Annotated[str | None, Query(max_length=255, description="Busca por título")] = None,
) -> DocumentPage:
    return await document_service.list_documents(
        session,
        user,
        page=page,
        page_size=page_size,
        status=status_filter,
        department_id=department_id,
        tag=tag,
        q=q,
    )


@router.get("/{document_id}", response_model=DocumentRead)
async def get_document(
    document_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> DocumentRead:
    document = await document_service.get_document_for_user(session, user, document_id)
    return DocumentRead.model_validate(document)


@router.get("/{document_id}/download", response_model=DownloadURLResponse)
async def download_document(
    document_id: uuid.UUID, session: SessionDep, storage: StorageDep, user: CurrentUser
) -> DownloadURLResponse:
    document = await document_service.get_document_for_user(session, user, document_id)
    return document_service.build_download_url(storage, document)


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(
    document_id: uuid.UUID, session: SessionDep, storage: StorageDep, user: CurrentUser
) -> Response:
    await document_service.delete_document(session, storage, user, document_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{document_id}/reprocess",
    response_model=DocumentRead,
    status_code=status.HTTP_202_ACCEPTED,
)
async def reprocess_document(
    document_id: uuid.UUID,
    session: SessionDep,
    queue: QueueDep,
    user: CurrentUser,
) -> DocumentRead:
    document = await document_service.reprocess_document(session, queue, user, document_id)
    return DocumentRead.model_validate(document)


@router.get("/{document_id}/chunks", response_model=DocumentChunkPage)
async def list_document_chunks(
    document_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
) -> DocumentChunkPage:
    return await document_service.list_document_chunks(
        session,
        user,
        document_id,
        page=page,
        page_size=page_size,
    )


@router.post(
    "/{document_id}/deadlines",
    response_model=DeadlineRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_document_deadline(
    document_id: uuid.UUID,
    payload: DeadlineCreate,
    session: SessionDep,
    user: CurrentUser,
) -> DeadlineRead:
    return await deadline_service.create_manual_deadline(session, user, document_id, payload)

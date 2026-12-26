import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.models.document import DocumentStatus


class DocumentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    original_filename: str
    content_type: str
    size_bytes: int
    sha256_hash: str
    storage_key: str
    version: int
    status: DocumentStatus
    page_count: int | None
    chunk_count: int | None
    processing_ms: int | None
    error_message: str | None
    department_id: uuid.UUID
    uploaded_by: uuid.UUID
    tags: list[str]
    created_at: datetime
    updated_at: datetime


class DocumentPage(BaseModel):
    items: list[DocumentRead]
    total: int
    page: int
    page_size: int
    pages: int


class DownloadURLResponse(BaseModel):
    url: str
    expires_in: int
    expires_at: datetime
    filename: str
    content_type: str


class DocumentChunkRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_id: uuid.UUID
    chunk_index: int
    page_number: int
    content: str
    created_at: datetime


class DocumentChunkPage(BaseModel):
    items: list[DocumentChunkRead]
    total: int
    page: int
    page_size: int
    pages: int

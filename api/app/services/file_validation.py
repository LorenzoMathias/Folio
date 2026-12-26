"""Validação de arquivos enviados: extensão + content-type + assinatura (magic bytes)."""

import hashlib
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import PurePath
from typing import BinaryIO

from fastapi import UploadFile

PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MARKDOWN = "text/markdown"


@dataclass(frozen=True)
class FileKind:
    extension: str
    canonical_content_type: str
    accepted_content_types: frozenset[str]


ALLOWED_KINDS: dict[str, FileKind] = {
    ".pdf": FileKind(".pdf", PDF, frozenset({PDF, "application/x-pdf"})),
    ".docx": FileKind(
        ".docx",
        DOCX,
        # Alguns clientes enviam DOCX como zip/octet-stream; a assinatura é validada abaixo.
        frozenset({DOCX, "application/zip", "application/octet-stream"}),
    ),
    ".md": FileKind(
        ".md",
        MARKDOWN,
        frozenset({MARKDOWN, "text/x-markdown", "text/plain", "application/octet-stream"}),
    ),
    ".markdown": FileKind(
        ".markdown",
        MARKDOWN,
        frozenset({MARKDOWN, "text/x-markdown", "text/plain", "application/octet-stream"}),
    ),
}

CHUNK_SIZE = 1024 * 1024


class InvalidFileError(Exception):
    def __init__(self, message: str, status_code: int = 415) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class FileTooLargeError(Exception):
    def __init__(self, max_bytes: int) -> None:
        super().__init__(f"file exceeds the maximum size of {max_bytes} bytes")
        self.max_bytes = max_bytes


@dataclass
class ValidatedFile:
    filename: str
    extension: str
    content_type: str
    size_bytes: int
    sha256_hash: str
    stream: BinaryIO


def sanitize_filename(filename: str | None) -> str:
    name = PurePath((filename or "").replace("\\", "/")).name.strip()
    name = "".join(ch for ch in name if ch.isprintable() and ch not in '<>:"|?*')
    return name[:255]


def resolve_kind(filename: str, content_type: str | None) -> FileKind:
    extension = PurePath(filename).suffix.lower()
    kind = ALLOWED_KINDS.get(extension)
    if kind is None:
        raise InvalidFileError("unsupported file type; allowed extensions: .pdf, .docx, .md")
    declared = (content_type or "application/octet-stream").split(";")[0].strip().lower()
    if declared not in kind.accepted_content_types:
        raise InvalidFileError(f"content type '{declared}' does not match extension '{extension}'")
    return kind


def _check_signature(kind: FileKind, head: bytes, stream: BinaryIO) -> None:
    if kind.canonical_content_type == PDF:
        if not head.startswith(b"%PDF-"):
            raise InvalidFileError("file content is not a valid PDF")
    elif kind.canonical_content_type == DOCX:
        if not head.startswith(b"PK\x03\x04"):
            raise InvalidFileError("file content is not a valid DOCX")
        stream.seek(0)
        try:
            with zipfile.ZipFile(stream) as zf:
                names = set(zf.namelist())
        except zipfile.BadZipFile as exc:
            raise InvalidFileError("file content is not a valid DOCX") from exc
        if "[Content_Types].xml" not in names or not any(n.startswith("word/") for n in names):
            raise InvalidFileError("file content is not a valid DOCX")
    elif kind.canonical_content_type == MARKDOWN:
        stream.seek(0)
        decoder_input = stream.read()
        if b"\x00" in decoder_input:
            raise InvalidFileError("markdown file must be UTF-8 text")
        try:
            decoder_input.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise InvalidFileError("markdown file must be UTF-8 text") from exc
    stream.seek(0)


async def validate_upload(upload: UploadFile, max_bytes: int) -> ValidatedFile:
    """Lê o upload em chunks para um arquivo temporário (spool), calculando SHA-256
    e abortando assim que o limite de tamanho é excedido."""
    filename = sanitize_filename(upload.filename)
    if not filename:
        raise InvalidFileError("filename is required", status_code=422)
    kind = resolve_kind(filename, upload.content_type)

    digest = hashlib.sha256()
    size = 0
    spool = tempfile.SpooledTemporaryFile(max_size=8 * 1024 * 1024)  # noqa: SIM115
    try:
        while chunk := await upload.read(CHUNK_SIZE):
            size += len(chunk)
            if size > max_bytes:
                raise FileTooLargeError(max_bytes)
            digest.update(chunk)
            spool.write(chunk)
        if size == 0:
            raise InvalidFileError("file is empty", status_code=422)
        spool.seek(0)
        _check_signature(kind, spool.read(8), spool)
    except Exception:
        spool.close()
        raise

    return ValidatedFile(
        filename=filename,
        extension=kind.extension,
        content_type=kind.canonical_content_type,
        size_bytes=size,
        sha256_hash=digest.hexdigest(),
        stream=spool,
    )

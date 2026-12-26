"""Extração de texto página por página para PDF, DOCX e Markdown."""

import io
import re
from dataclasses import dataclass

from docx import Document as DocxDocument
from docx.oxml.table import CT_Tbl
from docx.oxml.text.paragraph import CT_P
from docx.table import Table
from docx.text.paragraph import Paragraph
from pypdf import PdfReader

from app.services.file_validation import DOCX, MARKDOWN, PDF

_SPACE_RUNS_RE = re.compile(r"[^\S\n]+")
_TRAILING_SPACE_RE = re.compile(r" *\n *")
_EXCESS_NEWLINES_RE = re.compile(r"\n{3,}")


class ExtractionError(Exception):
    """Falha determinística ao extrair conteúdo de um documento."""


@dataclass(frozen=True)
class ExtractedResult:
    """Páginas extraídas `(page_number, text)` e contagem total de páginas do arquivo."""

    pages: list[tuple[int, str]]
    total_pages: int


def normalize_text(raw: str) -> str:
    """Normaliza espaços excessivos e quebras de linha preservando parágrafos."""
    cleaned = raw.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    cleaned = _SPACE_RUNS_RE.sub(" ", cleaned)
    cleaned = _TRAILING_SPACE_RE.sub("\n", cleaned)
    cleaned = _EXCESS_NEWLINES_RE.sub("\n\n", cleaned)
    return cleaned.strip()


def extract_pdf(data: bytes) -> ExtractedResult:
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and reader.decrypt("") == 0:
            raise ExtractionError("encrypted PDF cannot be extracted")
        total = len(reader.pages)
        pages: list[tuple[int, str]] = []
        for idx, page in enumerate(reader.pages, start=1):
            text = normalize_text(page.extract_text() or "")
            if text:
                pages.append((idx, text))
    except ExtractionError:
        raise
    except Exception as exc:
        raise ExtractionError(f"failed to parse PDF: {type(exc).__name__}") from exc
    return ExtractedResult(pages=pages, total_pages=max(total, 1))


def _iter_docx_blocks(doc: DocxDocument) -> list[str]:
    blocks: list[str] = []
    for child in doc.element.body.iterchildren():
        if isinstance(child, CT_P):
            para = Paragraph(child, doc)
            has_page_break = bool(
                child.xpath(".//*[local-name()='br' and @*[local-name()='type']='page']")
            )
            text = para.text.strip()
            if text:
                blocks.append(text)
            if has_page_break:
                blocks.append("\f")
        elif isinstance(child, CT_Tbl):
            table = Table(child, doc)
            rows_txt: list[str] = []
            for row in table.rows:
                cells: list[str] = []
                seen_tc: set[int] = set()
                for cell in row.cells:
                    tc_id = id(cell._tc)
                    if tc_id in seen_tc:
                        continue
                    seen_tc.add(tc_id)
                    cell_val = normalize_text(cell.text).replace("\n", " ")
                    cells.append(cell_val)
                if any(cells):
                    rows_txt.append(" | ".join(cells))
            if rows_txt:
                blocks.append("\n".join(rows_txt))
    return blocks


def extract_docx(data: bytes) -> ExtractedResult:
    try:
        doc = DocxDocument(io.BytesIO(data))
        blocks = _iter_docx_blocks(doc)
    except Exception as exc:
        raise ExtractionError(f"failed to parse DOCX: {type(exc).__name__}") from exc

    raw_pages = "\n\n".join(blocks).split("\f")
    pages: list[tuple[int, str]] = []
    for idx, raw_page in enumerate(raw_pages, start=1):
        normalized = normalize_text(raw_page)
        if normalized:
            pages.append((idx, normalized))
    return ExtractedResult(pages=pages, total_pages=max(len(raw_pages), 1))


def extract_markdown(data: bytes) -> ExtractedResult:
    try:
        decoded = data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ExtractionError("markdown file is not valid UTF-8") from exc

    normalized = normalize_text(decoded)
    pages = [(1, normalized)] if normalized else []
    return ExtractedResult(pages=pages, total_pages=1)


def extract_pages_with_metadata(data: bytes, content_type: str) -> ExtractedResult:
    normalized_type = content_type.split(";", maxsplit=1)[0].strip().lower()
    if normalized_type == PDF:
        return extract_pdf(data)
    if normalized_type == DOCX:
        return extract_docx(data)
    if normalized_type in {MARKDOWN, "text/x-markdown", "text/plain"}:
        return extract_markdown(data)
    raise ExtractionError(f"unsupported content type for extraction: '{normalized_type}'")


def extract_pages(data: bytes, content_type: str) -> list[tuple[int, str]]:
    """Retorna lista de `(page_number, text)` com `page_number` 1-based real."""
    return extract_pages_with_metadata(data, content_type).pages

"""Chunking de texto página a página com janela ~600–800 caracteres e overlap ~100."""

import re
from dataclasses import dataclass

_SENTENCE_BOUNDARY_RE = re.compile(r"(?<=[.!?;:])\s+|\n+")


@dataclass(frozen=True)
class TextChunk:
    chunk_index: int
    page_number: int
    content: str


def _find_split_point(text: str, start: int, target_end: int, max_end: int) -> int:
    """Encontra um corte natural (parágrafo, quebra de linha, fim de frase ou espaço)."""
    n = len(text)
    if max_end >= n:
        return n

    min_end = start + max((target_end - start) // 2, 1)
    window = text[min_end:max_end]

    # 1. Quebra de parágrafo
    para_pos = window.rfind("\n\n")
    if para_pos != -1:
        return min_end + para_pos + 2

    # 2. Quebra de linha simples
    nl_pos = window.rfind("\n")
    if nl_pos != -1:
        return min_end + nl_pos + 1

    # 3. Fim de sentença próximo a target_end
    last_sentence_end = -1
    for match in _SENTENCE_BOUNDARY_RE.finditer(window):
        last_sentence_end = min_end + match.end()
    if last_sentence_end != -1:
        return last_sentence_end

    # 4. Último espaço em branco
    space_pos = window.rfind(" ")
    if space_pos != -1:
        return min_end + space_pos + 1

    # 5. Palavra contínua muito longa: corte exato
    return min(target_end, n)


def _align_overlap_start(text: str, candidate_start: int, prev_start: int, prev_end: int) -> int:
    """Alinha o início do próximo chunk (com overlap) em fronteira de palavra."""
    start = max(candidate_start, prev_start + 1)
    if start >= prev_end:
        return prev_end
    if start > 0 and not text[start - 1].isspace() and not text[start].isspace():
        next_space = text.find(" ", start, prev_end)
        if next_space != -1 and next_space + 1 < prev_end:
            start = next_space + 1
    while start < prev_end and text[start].isspace():
        start += 1
    return start


def split_page_text(
    text: str,
    *,
    target_size: int = 700,
    max_size: int = 800,
    overlap: int = 100,
) -> list[str]:
    cleaned = text.strip()
    if not cleaned:
        return []
    if target_size <= 0:
        raise ValueError("target_size must be positive")
    effective_max = max(max_size, target_size)
    effective_overlap = min(max(overlap, 0), target_size // 2)

    if len(cleaned) <= effective_max:
        return [cleaned]

    chunks: list[str] = []
    start = 0
    n = len(cleaned)

    while start < n:
        if n - start <= effective_max:
            piece = cleaned[start:].strip()
            if piece:
                chunks.append(piece)
            break

        end = _find_split_point(cleaned, start, start + target_size, start + effective_max)
        if end <= start:
            end = min(start + target_size, n)

        piece = cleaned[start:end].strip()
        if piece:
            chunks.append(piece)

        if end >= n:
            break

        next_start = _align_overlap_start(cleaned, end - effective_overlap, start, end)
        start = next_start if next_start > start else end

    return chunks


def chunk_pages(
    pages: list[tuple[int, str]],
    *,
    target_size: int = 700,
    max_size: int = 800,
    overlap: int = 100,
) -> list[TextChunk]:
    """Divide cada `(page_number, text)` em `TextChunk`s sequenciais preservando `page_number`."""
    results: list[TextChunk] = []
    chunk_idx = 0
    for page_number, page_text in pages:
        if page_number < 1:
            raise ValueError("page_number must be >= 1")
        for piece in split_page_text(
            page_text, target_size=target_size, max_size=max_size, overlap=overlap
        ):
            results.append(TextChunk(chunk_index=chunk_idx, page_number=page_number, content=piece))
            chunk_idx += 1
    return results

"""Testes unitários e de integração do pipeline de extração, chunking e embeddings."""

import math

import pytest

from app.services.chunker import chunk_pages, split_page_text
from app.services.embeddings import DeterministicEmbeddingProvider, get_embedding_provider
from app.services.extractor import ExtractionError, extract_pages, extract_pages_with_metadata
from app.services.file_validation import DOCX, MARKDOWN, PDF
from tests.conftest import make_real_docx, make_real_pdf


def test_extract_pdf_preserves_page_numbers() -> None:
    pdf_bytes = make_real_pdf(
        [
            "Clausula Primeira: Objeto do contrato de prestacao de servicos.",
            "",  # página 2 em branco
            "Clausula Terceira: Prazo de vigencia de 24 meses e multa rescisoria.",
        ]
    )
    result = extract_pages_with_metadata(pdf_bytes, PDF)
    assert result.total_pages == 3
    assert [p for p, _ in result.pages] == [1, 3]
    assert "Clausula Primeira" in result.pages[0][1]
    assert "Clausula Terceira" in result.pages[1][1]


def test_extract_docx_paragraphs_and_tables() -> None:
    docx_bytes = make_real_docx(
        paragraphs=[
            "Contrato de Fornecimento Corporativo",
            "As partes concordam com os termos financeiros abaixo:",
        ],
        table_rows=[
            ["Item", "Valor Mensal", "Indice"],
            ["Licenca Enterprise", "R$ 15.000,00", "IPCA"],
        ],
    )
    pages = extract_pages(docx_bytes, DOCX)
    assert len(pages) == 1
    page_num, text = pages[0]
    assert page_num == 1
    assert "Contrato de Fornecimento Corporativo" in text
    assert "Licenca Enterprise | R$ 15.000,00 | IPCA" in text


def test_extract_markdown_normalizes_whitespace() -> None:
    md_bytes = (
        "# Política de Segurança\r\n\r\n\r\n\r\n"
        "Todo   acesso   remoto   exige   autenticação   multifator.\n"
    ).encode()
    pages = extract_pages(md_bytes, MARKDOWN)
    assert pages == [
        (1, "# Política de Segurança\n\nTodo acesso remoto exige autenticação multifator.")
    ]


def test_extract_rejects_corrupted_pdf() -> None:
    with pytest.raises(ExtractionError):
        extract_pages(b"%PDF-1.4 broken binary payload", PDF)


def test_chunker_splits_with_overlap_and_preserves_page_number() -> None:
    page1 = " ".join(
        f"Sentenca juridica numero {i} sobre obrigacoes contratuais e confidencialidade."
        for i in range(1, 30)
    )
    page4 = " ".join(
        f"Anexo financeiro item {i} detalhando cronograma de desembolso mensal."
        for i in range(1, 20)
    )

    chunks = chunk_pages(
        [(1, page1), (4, page4)],
        target_size=700,
        max_size=800,
        overlap=100,
    )

    assert len(chunks) >= 4
    assert [c.chunk_index for c in chunks] == list(range(len(chunks)))

    p1_chunks = [c for c in chunks if c.page_number == 1]
    p4_chunks = [c for c in chunks if c.page_number == 4]
    assert len(p1_chunks) >= 2
    assert len(p4_chunks) >= 2

    for c in chunks:
        assert len(c.content) <= 800

    # Verifica overlap real entre os dois primeiros chunks da página 1
    tail_words = p1_chunks[0].content.split()[-5:]
    overlap_phrase = " ".join(tail_words)
    assert overlap_phrase in p1_chunks[1].content


def test_split_page_text_handles_empty_and_short() -> None:
    assert split_page_text("   \n\n  ") == []
    assert split_page_text("Texto curto.") == ["Texto curto."]


async def test_deterministic_embedding_provider_properties() -> None:
    provider = get_embedding_provider()
    assert isinstance(provider, DeterministicEmbeddingProvider)
    assert provider.dimensions == 384

    v1 = await provider.embed_query("rescisão contratual por inadimplemento e multa")
    v1_repeat = await provider.embed_query("rescisão contratual por inadimplemento e multa")
    v_similar = await provider.embed_query("multa por rescisão de contrato e inadimplemento")
    v_unrelated = await provider.embed_query("topologia de kubernetes e balanceamento bgp")

    assert len(v1) == 384
    assert v1 == v1_repeat
    norm = math.sqrt(sum(x * x for x in v1))
    assert math.isclose(norm, 1.0, rel_tol=1e-6)

    sim_related = sum(a * b for a, b in zip(v1, v_similar, strict=True))
    sim_unrelated = sum(a * b for a, b in zip(v1, v_unrelated, strict=True))
    assert sim_related > sim_unrelated
    assert sim_related > 0.5

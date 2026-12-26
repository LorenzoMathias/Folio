"""Testes unitários do extrator determinístico de prazos e valores contratuais."""

from datetime import date

from app.models.deadline import DeadlineCategory
from app.services.deadline_extractor import extract_deadlines_from_pages


def test_extracts_ptbr_iso_and_en_dates_with_amounts_and_pages() -> None:
    pages = [
        (
            1,
            "Contrato assinado em 10/01/2025 conforme Lei nº 13.709 de 14/08/2018.\n"
            "Cláusula 2: O contrato terá vigência até 30/11/2026 no valor total de R$ 150.000,00.",
        ),
        (
            2,
            "Cláusula 5: O pagamento da fatura mensal vence em 2026-06-15 no valor de "
            "USD 25,000.50.\n"
            "Cláusula 6: A renovação automática ocorrerá em 30 de novembro de 2026.",
        ),
        (
            3,
            "Section 9: This agreement expires on November 30, 2027 with a fee of US$ 12,500.00.",
        ),
    ]

    candidates = extract_deadlines_from_pages(pages, reference_date=date(2026, 1, 10))
    by_key = {(c.due_date, c.category): c for c in candidates}

    # Datas de assinatura e lei NÃO devem ser extraídas
    assert all(c.due_date not in {date(2025, 1, 10), date(2018, 8, 14)} for c in candidates)

    # Página 1: DD/MM/YYYY + R$
    exp_br = by_key[(date(2026, 11, 30), DeadlineCategory.EXPIRATION)]
    assert exp_br.amount_cents == 15_000_000
    assert exp_br.currency == "BRL"
    assert exp_br.source_page == 1
    assert "30/11/2026" in exp_br.source_excerpt

    # Página 2: ISO YYYY-MM-DD + USD + payment
    pay_iso = by_key[(date(2026, 6, 15), DeadlineCategory.PAYMENT)]
    assert pay_iso.amount_cents == 2_500_050
    assert pay_iso.currency == "USD"
    assert pay_iso.source_page == 2
    assert "2026-06-15" in pay_iso.source_excerpt

    # Página 2: data por extenso em PT-BR + renewal
    ren_pt = by_key[(date(2026, 11, 30), DeadlineCategory.RENEWAL)]
    assert ren_pt.source_page == 2
    assert "30 de novembro de 2026" in ren_pt.source_excerpt

    # Página 3: data por extenso em EN + US$
    exp_en = by_key[(date(2027, 11, 30), DeadlineCategory.EXPIRATION)]
    assert exp_en.amount_cents == 1_250_000
    assert exp_en.currency == "USD"
    assert exp_en.source_page == 3
    assert "November 30, 2027" in exp_en.source_excerpt


def test_extracts_relative_notice_anchored_to_expiration_date() -> None:
    pages = [
        (1, "O contrato possui vigência até 30 de novembro de 2026, valor R$ 40.000,00."),
        (
            2,
            "Qualquer das partes poderá rescindir mediante aviso prévio de 30 (trinta) dias.",
        ),
    ]

    candidates = extract_deadlines_from_pages(pages, reference_date=date(2026, 1, 1))
    by_cat = {c.category: c for c in candidates}

    assert by_cat[DeadlineCategory.EXPIRATION].due_date == date(2026, 11, 30)
    notice = by_cat[DeadlineCategory.NOTICE]
    assert notice.due_date == date(2026, 10, 31)
    assert notice.source_page == 2
    assert "aviso prévio" in notice.source_excerpt.lower()
    assert notice.notify_days_before == 30


def test_extracts_standalone_relative_notice_without_anchor_date() -> None:
    pages = [(1, "Cancelamento sujeito a prior written notice of 45 days.")]
    candidates = extract_deadlines_from_pages(pages, reference_date=date(2026, 5, 1))
    assert len(candidates) == 1
    notice = candidates[0]
    assert notice.category == DeadlineCategory.NOTICE
    assert notice.due_date == date(2026, 6, 15)
    assert notice.notify_days_before == 45
    assert notice.source_page == 1


def test_deduplicates_same_date_and_category_preserving_amount() -> None:
    pages = [
        (1, "O término da vigência será em 31/12/2026."),
        (
            3,
            "Reiteramos que o vencimento do contrato ocorre em 2026-12-31 no valor de R$ 9.500,50.",
        ),
    ]
    candidates = extract_deadlines_from_pages(pages)
    assert len(candidates) == 1
    cand = candidates[0]
    assert cand.due_date == date(2026, 12, 31)
    assert cand.category == DeadlineCategory.EXPIRATION
    assert cand.amount_cents == 950_050
    assert cand.currency == "BRL"
    assert cand.source_page == 1


def test_ignores_invalid_calendar_dates() -> None:
    pages = [(1, "Vigência até 31/02/2026 e vencimento em 99/99/2026.")]
    assert extract_deadlines_from_pages(pages) == []

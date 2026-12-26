"""Extrator determinístico (100% offline) de prazos, avisos prévios e valores contratuais."""

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation

from app.models.deadline import DeadlineCategory

MIN_YEAR = 1990
MAX_YEAR = 2100
DEFAULT_NOTIFY_DAYS = 30
MAX_AMOUNT_CENTS = 10**15
EXCERPT_RADIUS = 100

_PT_MONTHS: dict[str, int] = {
    "jan": 1,
    "janeiro": 1,
    "fev": 2,
    "fevereiro": 2,
    "mar": 3,
    "marco": 3,
    "abr": 4,
    "abril": 4,
    "mai": 5,
    "maio": 5,
    "jun": 6,
    "junho": 6,
    "jul": 7,
    "julho": 7,
    "ago": 8,
    "agosto": 8,
    "set": 9,
    "setembro": 9,
    "out": 10,
    "outubro": 10,
    "nov": 11,
    "novembro": 11,
    "dez": 12,
    "dezembro": 12,
}

_EN_MONTHS: dict[str, int] = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}

_PT_MONTH_ALT = "|".join(sorted(_PT_MONTHS, key=len, reverse=True))
_EN_MONTH_ALT = "|".join(sorted(_EN_MONTHS, key=len, reverse=True))

# Regexes de datas executadas sobre texto ASCII normalizado (sem acentos, preservando índices 1:1)
_ISO_DATE_RE = re.compile(r"(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)")
_BR_DATE_RE = re.compile(r"(?<!\d)(\d{1,2})/(\d{1,2})/(\d{4})(?!\d)")
_PT_LONG_DATE_RE = re.compile(
    rf"\b(\d{{1,2}})(?:o)?\s+de\s+({_PT_MONTH_ALT})\.?\s+de\s+(\d{{4}})\b",
    re.IGNORECASE,
)
_EN_MDY_DATE_RE = re.compile(
    rf"\b({_EN_MONTH_ALT})\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?(?:,)?\s+(\d{{4}})\b",
    re.IGNORECASE,
)
_EN_DMY_DATE_RE = re.compile(
    rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?({_EN_MONTH_ALT})\.?(?:,)?\s+(\d{{4}})\b",
    re.IGNORECASE,
)

# Regexes de valores monetários (R$, BRL, US$, USD, $, EUR, €)
_MONEY_RE = re.compile(
    r"(?P<currency>R\$|US\$|USD|BRL|EUR|€|\$)\s*"
    r"(?P<amount>\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)",
    re.IGNORECASE,
)

# Regexes de prazos relativos (aviso prévio / antecedência / prior notice)
_DAYS_UNIT = r"(?:\([^)]{1,30}\)\s*)?(?:dias(?:\s+(?:uteis|corridos))?|days?)"
_RELATIVE_NOTICE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        rf"\b(?:aviso\s+previo|notificacao\s+previa|comunicacao\s+previa)\s+"
        rf"(?:minimo\s+|minima\s+)?(?:de\s+)?(?P<days>\d{{1,3}})\s*{_DAYS_UNIT}\b",
        re.IGNORECASE,
    ),
    re.compile(
        rf"\bantecedencia\s+(?:minima\s+)?(?:de\s+)?(?P<days>\d{{1,3}})\s*{_DAYS_UNIT}\b",
        re.IGNORECASE,
    ),
    re.compile(
        rf"\b(?P<days>\d{{1,3}})\s*{_DAYS_UNIT}\s+de\s+(?:antecedencia|aviso\s+previo)\b",
        re.IGNORECASE,
    ),
    re.compile(
        rf"\b(?:prior\s+(?:written\s+)?notice|advance\s+(?:written\s+)?notice|notice\s+period)"
        rf"\s+(?:of\s+)?(?:at\s+least\s+)?(?P<days>\d{{1,3}})\s*{_DAYS_UNIT}\b",
        re.IGNORECASE,
    ),
    re.compile(
        rf"\b(?P<days>\d{{1,3}})\s*{_DAYS_UNIT}(?:'|\s+of)?\s+"
        rf"(?:prior\s+)?(?:written\s+|advance\s+)?notice\b",
        re.IGNORECASE,
    ),
)

# Palavras-chave que indicam data de assinatura/lei (não prazo contratual)
_NON_DEADLINE_PREFIX_RE = re.compile(
    r"\b(?:assinad[oa]|celebrad[oa]|firmad[oa]|datado|data\s+de\s+assinatura|"
    r"lei\s+n|decreto\s+n|portaria\s+n|publicad[oa]|emitid[oa]|nascid[oa]|"
    r"signed\s+on|executed\s+on|dated\s+as\s+of|effective\s+from)\s*(?:em|on|:)?\s*$",
    re.IGNORECASE,
)

# Regras de classificação por categoria (palavras normalizadas sem acento)
_CATEGORY_KEYWORDS: dict[DeadlineCategory, tuple[tuple[str, float], ...]] = {
    DeadlineCategory.PAYMENT: (
        ("pagamento", 1.55),
        ("pagar", 1.35),
        ("fatura", 1.55),
        ("faturamento", 1.35),
        ("boleto", 1.55),
        ("parcela", 1.5),
        ("mensalidade", 1.5),
        ("aluguel", 1.45),
        ("cobranca", 1.4),
        ("desembolso", 1.4),
        ("honorarios", 1.4),
        ("quitacao", 1.4),
        ("reajuste", 1.25),
        ("payment", 1.55),
        ("invoice", 1.55),
        ("installment", 1.5),
        ("billing", 1.4),
        ("payable", 1.4),
        ("rent", 1.4),
        ("fee", 0.95),
    ),
    DeadlineCategory.RENEWAL: (
        ("renovacao automatica", 1.6),
        ("automatic renewal", 1.6),
        ("auto-renewal", 1.6),
        ("renovacao", 1.45),
        ("renova", 1.3),
        ("renovar", 1.3),
        ("prorrogacao", 1.4),
        ("prorroga", 1.3),
        ("prorrogar", 1.3),
        ("renewal", 1.45),
        ("renew", 1.3),
        ("extension", 1.2),
    ),
    DeadlineCategory.NOTICE: (
        ("aviso previo", 1.6),
        ("notificacao previa", 1.55),
        ("comunicacao previa", 1.5),
        ("manifestacao previa", 1.45),
        ("antecedencia", 1.45),
        ("denuncia", 1.25),
        ("prior notice", 1.6),
        ("written notice", 1.5),
        ("advance notice", 1.55),
        ("notice period", 1.55),
        ("opt-out", 1.45),
        ("opt out", 1.45),
    ),
    DeadlineCategory.EXPIRATION: (
        ("vigencia", 1.45),
        ("vigente", 1.3),
        ("vencimento", 1.0),
        ("vence", 0.95),
        ("vencera", 1.0),
        ("termino", 1.4),
        ("encerramento", 1.4),
        ("encerra", 1.3),
        ("expiracao", 1.45),
        ("expira", 1.4),
        ("validade", 1.35),
        ("valido ate", 1.4),
        ("prazo final", 1.35),
        ("data limite", 1.3),
        ("rescisao", 1.2),
        ("expiration", 1.45),
        ("expires", 1.45),
        ("expiry", 1.45),
        ("end date", 1.4),
        ("term ends", 1.4),
        ("valid until", 1.4),
        ("termination date", 1.4),
        ("maturity", 1.35),
    ),
    DeadlineCategory.OTHER: (
        ("prazo", 0.9),
        ("entrega", 1.0),
        ("auditoria", 1.0),
        ("obrigacao", 0.95),
        ("marco", 0.95),
        ("deadline", 1.0),
        ("due date", 1.0),
        ("due by", 1.0),
        ("due on", 1.0),
        ("delivery", 1.0),
        ("milestone", 1.0),
    ),
}

_CATEGORY_REGEXES: dict[DeadlineCategory, tuple[tuple[re.Pattern[str], float], ...]] = {
    cat: tuple((re.compile(rf"\b{re.escape(kw)}\b", re.IGNORECASE), weight) for kw, weight in kws)
    for cat, kws in _CATEGORY_KEYWORDS.items()
}


@dataclass(frozen=True)
class ExtractedDeadlineCandidate:
    title: str
    category: DeadlineCategory
    due_date: date
    notify_days_before: int
    amount_cents: int | None
    currency: str
    source_page: int
    source_excerpt: str


@dataclass(frozen=True)
class _DateMatch:
    start: int
    end: int
    value: date


@dataclass(frozen=True)
class _MoneyMatch:
    start: int
    end: int
    amount_cents: int
    currency: str


def _strip_accents_preserve_len(text: str) -> str:
    """Remove acentos preservando exatamente o mesmo comprimento e posições de caracteres."""
    out: list[str] = []
    for ch in text:
        if ch in {"º", "ª"}:
            out.append("o")
            continue
        decomp = unicodedata.normalize("NFKD", ch)
        base = next((c for c in decomp if not unicodedata.combining(c)), ch)
        out.append(base)
    return "".join(out)


def _safe_date(year: int, month: int, day: int) -> date | None:
    if not (MIN_YEAR <= year <= MAX_YEAR):
        return None
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _normalize_single_separator(val: str, sep: str) -> str | None:
    parts = val.split(sep)
    if len(parts) == 2 and len(parts[1]) in {1, 2}:
        return val.replace(sep, ".")
    if all(len(p) == 3 for p in parts[1:]):
        return val.replace(sep, "")
    return None


def _parse_money_amount(raw: str) -> int | None:
    """Converte representações BR (`15.000,50`) ou EN (`15,000.50`) para centavos exatos."""
    val = raw.strip()
    if not val:
        return None

    normalized: str | None
    if "." in val and "," in val:
        normalized = (
            val.replace(".", "").replace(",", ".")
            if val.rfind(",") > val.rfind(".")
            else val.replace(",", "")
        )
    elif "," in val:
        normalized = _normalize_single_separator(val, ",")
    elif "." in val:
        normalized = _normalize_single_separator(val, ".")
    else:
        normalized = val

    if normalized is None:
        return None

    try:
        cents = int((Decimal(normalized) * 100).quantize(Decimal("1")))
    except (InvalidOperation, ValueError):
        return None
    return cents if 0 <= cents <= MAX_AMOUNT_CENTS else None


def _normalize_currency(symbol: str) -> str:
    upper = symbol.upper()
    if upper in {"R$", "BRL"}:
        return "BRL"
    if upper in {"US$", "USD", "$"}:
        return "USD"
    if upper in {"EUR", "€"}:
        return "EUR"
    return "BRL"


def _find_money_matches(text: str) -> list[_MoneyMatch]:
    matches: list[_MoneyMatch] = []
    for match in _MONEY_RE.finditer(text):
        cents = _parse_money_amount(match.group("amount"))
        if cents is None:
            continue
        currency = _normalize_currency(match.group("currency"))
        matches.append(
            _MoneyMatch(
                start=match.start(),
                end=match.end(),
                amount_cents=cents,
                currency=currency,
            )
        )
    return matches


def _find_date_matches(ascii_text: str) -> list[_DateMatch]:
    raw_matches: list[_DateMatch] = []
    occupied: list[tuple[int, int]] = []

    def _overlaps(s: int, e: int) -> bool:
        return any(not (e <= os or s >= oe) for os, oe in occupied)

    def _register(s: int, e: int, val: date | None) -> None:
        if val is None or _overlaps(s, e):
            return
        occupied.append((s, e))
        raw_matches.append(_DateMatch(start=s, end=e, value=val))

    for m in _ISO_DATE_RE.finditer(ascii_text):
        _register(m.start(), m.end(), _safe_date(int(m.group(1)), int(m.group(2)), int(m.group(3))))

    for m in _BR_DATE_RE.finditer(ascii_text):
        _register(m.start(), m.end(), _safe_date(int(m.group(3)), int(m.group(2)), int(m.group(1))))

    for m in _PT_LONG_DATE_RE.finditer(ascii_text):
        month = _PT_MONTHS.get(m.group(2).lower())
        if month:
            _register(m.start(), m.end(), _safe_date(int(m.group(3)), month, int(m.group(1))))

    for m in _EN_MDY_DATE_RE.finditer(ascii_text):
        month = _EN_MONTHS.get(m.group(1).lower())
        if month:
            _register(m.start(), m.end(), _safe_date(int(m.group(3)), month, int(m.group(2))))

    for m in _EN_DMY_DATE_RE.finditer(ascii_text):
        month = _EN_MONTHS.get(m.group(2).lower())
        if month:
            _register(m.start(), m.end(), _safe_date(int(m.group(3)), month, int(m.group(1))))

    raw_matches.sort(key=lambda dm: dm.start)
    return raw_matches


def _sentence_bounds(text: str, start: int, end: int) -> tuple[int, int]:
    """Localiza os limites da sentença/linha que contém `[start, end]`."""
    left_limit = max(0, start - 260)
    right_limit = min(len(text), end + 260)

    sent_start = left_limit
    for idx in range(start - 1, left_limit - 1, -1):
        ch = text[idx]
        if ch in {"\n", ";"} or (
            ch in {".", "!", "?"} and idx + 1 < len(text) and text[idx + 1] == " "
        ):
            sent_start = idx + 1
            break

    sent_end = right_limit
    for idx in range(end, right_limit):
        ch = text[idx]
        if ch in {"\n", ";"} or (
            ch in {".", "!", "?"} and (idx + 1 >= len(text) or text[idx + 1].isspace())
        ):
            sent_end = idx + 1
            break

    return sent_start, sent_end


def _make_excerpt(text: str, start: int, end: int) -> str:
    sent_start, sent_end = _sentence_bounds(text, start, end)
    # Se a sentença couber confortavelmente, usa a sentença inteira
    if sent_end - sent_start <= EXCERPT_RADIUS * 2 + 40:
        snippet = text[sent_start:sent_end].strip()
        return re.sub(r"\s+", " ", snippet)

    left = max(0, start - EXCERPT_RADIUS)
    right = min(len(text), end + EXCERPT_RADIUS)
    if left > 0:
        space = text.find(" ", left, start)
        if space != -1:
            left = space + 1
    if right < len(text):
        space = text.rfind(" ", end, right)
        if space != -1:
            right = space

    prefix = "..." if left > 0 else ""
    suffix = "..." if right < len(text) else ""
    snippet = re.sub(r"\s+", " ", text[left:right]).strip()
    return f"{prefix}{snippet}{suffix}"


def _classify_date_context(
    ascii_text: str, start: int, end: int, nearby_money: _MoneyMatch | None
) -> tuple[DeadlineCategory, str] | None:
    sent_start, sent_end = _sentence_bounds(ascii_text, start, end)
    prefix_immediate = ascii_text[max(sent_start, start - 45) : start]

    if _NON_DEADLINE_PREFIX_RE.search(prefix_immediate):
        return None

    sentence = ascii_text[sent_start:sent_end]
    rel_start = start - sent_start
    rel_end = end - sent_start

    scores: dict[DeadlineCategory, float] = {}
    matched_kw: dict[DeadlineCategory, str] = {}

    for category, patterns in _CATEGORY_REGEXES.items():
        best_score = 0.0
        best_term = ""
        for pattern, weight in patterns:
            for m in pattern.finditer(sentence):
                dist = min(abs(m.end() - rel_start), abs(m.start() - rel_end))
                proximity = 1.0 / (1.0 + dist / 60.0)
                score = weight * proximity
                if score > best_score:
                    best_score = score
                    best_term = m.group(0).lower()
        if best_score > 0:
            scores[category] = best_score
            matched_kw[category] = best_term

    if not scores:
        if nearby_money is not None and sent_start <= nearby_money.start <= sent_end:
            return DeadlineCategory.PAYMENT, "Vencimento de pagamento"
        return None

    best_category = max(scores, key=lambda c: scores[c])
    term = matched_kw[best_category]
    return best_category, _title_for_category(best_category, term)


_CATEGORY_DEFAULT_TITLES: dict[DeadlineCategory, str] = {
    DeadlineCategory.EXPIRATION: "Vencimento contratual",
    DeadlineCategory.RENEWAL: "Renovação contratual",
    DeadlineCategory.NOTICE: "Aviso prévio",
    DeadlineCategory.PAYMENT: "Vencimento de pagamento",
    DeadlineCategory.OTHER: "Prazo contratual",
}

_CATEGORY_SPECIFIC_TITLES: dict[DeadlineCategory, tuple[tuple[tuple[str, ...], str], ...]] = {
    DeadlineCategory.EXPIRATION: ((("vigenc", "vigent"), "Fim de vigência"),),
    DeadlineCategory.RENEWAL: (
        (("auto",), "Renovação automática"),
        (("prorrog", "extens"), "Prorrogação contratual"),
    ),
    DeadlineCategory.PAYMENT: (
        (("fatura", "invoice"), "Vencimento de fatura"),
        (("aluguel", "rent"), "Vencimento de aluguel"),
        (("reajuste",), "Data de reajuste"),
    ),
}


def _title_for_category(category: DeadlineCategory, term: str) -> str:
    for keywords, title in _CATEGORY_SPECIFIC_TITLES.get(category, ()):
        if any(kw in term for kw in keywords):
            return title
    return _CATEGORY_DEFAULT_TITLES[category]


def _find_nearest_money(
    money_matches: list[_MoneyMatch], start: int, end: int, sent_start: int, sent_end: int
) -> _MoneyMatch | None:
    if not money_matches:
        return None

    # Prioriza valores na mesma sentença; depois em uma janela de ±250 caracteres
    same_sentence = [m for m in money_matches if sent_start <= m.start and m.end <= sent_end]
    pool = same_sentence or [
        m for m in money_matches if abs(m.start - end) <= 250 or abs(start - m.end) <= 250
    ]
    if not pool:
        return None

    return min(pool, key=lambda m: min(abs(m.start - end), abs(start - m.end)))


def _deduplicate_candidates(
    candidates: list[ExtractedDeadlineCandidate],
) -> list[ExtractedDeadlineCandidate]:
    by_key: dict[tuple[date, DeadlineCategory], ExtractedDeadlineCandidate] = {}
    for cand in candidates:
        key = (cand.due_date, cand.category)
        existing = by_key.get(key)
        if existing is None:
            by_key[key] = cand
            continue
        # Prefere candidato com valor monetário ou página anterior
        if existing.amount_cents is None and cand.amount_cents is not None:
            by_key[key] = ExtractedDeadlineCandidate(
                title=existing.title,
                category=existing.category,
                due_date=existing.due_date,
                notify_days_before=existing.notify_days_before,
                amount_cents=cand.amount_cents,
                currency=cand.currency,
                source_page=existing.source_page,
                source_excerpt=existing.source_excerpt,
            )
    return sorted(by_key.values(), key=lambda c: (c.due_date, c.source_page, c.category.value))


@dataclass(frozen=True)
class _RelativeNoticeMatch:
    page_number: int
    days: int
    excerpt: str
    money: _MoneyMatch | None


def _extract_page_candidates(
    page_number: int, text: str
) -> tuple[list[ExtractedDeadlineCandidate], list[_RelativeNoticeMatch]]:
    ascii_text = _strip_accents_preserve_len(text)
    money_matches = _find_money_matches(text)
    explicit: list[ExtractedDeadlineCandidate] = []
    explicit_notice_spans: list[tuple[int, int]] = []

    for dm in _find_date_matches(ascii_text):
        sent_start, sent_end = _sentence_bounds(text, dm.start, dm.end)
        nearest_money = _find_nearest_money(money_matches, dm.start, dm.end, sent_start, sent_end)
        classification = _classify_date_context(ascii_text, dm.start, dm.end, nearest_money)
        if classification is None:
            continue
        category, title = classification
        if category == DeadlineCategory.NOTICE:
            explicit_notice_spans.append((sent_start, sent_end))
        explicit.append(
            ExtractedDeadlineCandidate(
                title=title,
                category=category,
                due_date=dm.value,
                notify_days_before=DEFAULT_NOTIFY_DAYS,
                amount_cents=nearest_money.amount_cents if nearest_money else None,
                currency=nearest_money.currency if nearest_money else "BRL",
                source_page=page_number,
                source_excerpt=_make_excerpt(text, dm.start, dm.end),
            )
        )

    notices: list[_RelativeNoticeMatch] = []
    seen_spans: list[tuple[int, int]] = []
    for pattern in _RELATIVE_NOTICE_PATTERNS:
        for match in pattern.finditer(ascii_text):
            s, e = match.start(), match.end()
            if any(not (e <= os or s >= oe) for os, oe in seen_spans):
                continue
            if any(ns <= s and e <= ne for ns, ne in explicit_notice_spans):
                continue
            days = int(match.group("days"))
            if not (1 <= days <= 365):
                continue
            seen_spans.append((s, e))
            sent_start, sent_end = _sentence_bounds(text, s, e)
            notices.append(
                _RelativeNoticeMatch(
                    page_number=page_number,
                    days=days,
                    excerpt=_make_excerpt(text, s, e),
                    money=_find_nearest_money(money_matches, s, e, sent_start, sent_end),
                )
            )
    return explicit, notices


def extract_deadlines_from_pages(
    pages: Sequence[tuple[int, str]],
    *,
    reference_date: date | None = None,
) -> list[ExtractedDeadlineCandidate]:
    """Extrai candidatos a prazos e valores monetários de páginas `(page_number, text)`."""
    today = reference_date or datetime.now(UTC).date()
    explicit_candidates: list[ExtractedDeadlineCandidate] = []
    relative_notices: list[_RelativeNoticeMatch] = []

    for page_number, text in pages:
        if not text or not text.strip():
            continue
        page_explicit, page_notices = _extract_page_candidates(page_number, text)
        explicit_candidates.extend(page_explicit)
        relative_notices.extend(page_notices)

    anchor_candidates = [
        c
        for c in explicit_candidates
        if c.category in {DeadlineCategory.EXPIRATION, DeadlineCategory.RENEWAL}
    ]

    all_candidates = list(explicit_candidates)
    for notice in relative_notices:
        if anchor_candidates:
            same_page = [c for c in anchor_candidates if c.source_page == notice.page_number]
            anchor = min(same_page or anchor_candidates, key=lambda c: c.due_date)
            notice_due_date = anchor.due_date - timedelta(days=notice.days)
            amount_cents = notice.money.amount_cents if notice.money else anchor.amount_cents
            currency = notice.money.currency if notice.money else anchor.currency
        else:
            notice_due_date = today + timedelta(days=notice.days)
            amount_cents = notice.money.amount_cents if notice.money else None
            currency = notice.money.currency if notice.money else "BRL"

        all_candidates.append(
            ExtractedDeadlineCandidate(
                title=f"Aviso prévio ({notice.days} dias)",
                category=DeadlineCategory.NOTICE,
                due_date=notice_due_date,
                notify_days_before=min(max(notice.days, 1), 365),
                amount_cents=amount_cents,
                currency=currency,
                source_page=notice.page_number,
                source_excerpt=notice.excerpt,
            )
        )

    return _deduplicate_candidates(all_candidates)

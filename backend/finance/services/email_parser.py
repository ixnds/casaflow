"""
Intelligent bill email parser for CasaFlow.

Primary engine: Google Gemini Interactions API (google-genai) with strict
JSON schema extraction (provider, total_amount, due_date, payment_url).
Fallback engine: Deterministic Regex parser when GEMINI_API_KEY is unset
or when the Gemini API fails/returns invalid data.

Strict mathematical rule:
- All extracted amounts are parsed and returned as quantized Decimal (never float).
"""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import json
import logging
import re
from typing import Optional

from django.conf import settings
from pydantic import BaseModel, Field

from finance.models import ZERO, quantize_decimal

logger = logging.getLogger(__name__)

KNOWN_PROVIDERS: dict[str, str] = {
    "epcor": "EPCOR",
    "telus": "Telus",
    "apollo": "Apollo Insurance",
    "rentcafe": "RentCafe",
    "enmax": "ENMAX",
    "atco": "ATCO",
    "rogers": "Rogers",
    "bell": "Bell",
    "fido": "Fido",
    "koodo": "Koodo",
    "shaw": "Shaw",
    "virgin": "Virgin Plus",
    "directenergy": "Direct Energy",
    "direct energy": "Direct Energy",
    "hydro": "Hydro",
}

MONTH_MAP: dict[str, int] = {
    "jan": 1, "january": 1, "ene": 1, "enero": 1,
    "feb": 2, "february": 2, "febrero": 2,
    "mar": 3, "march": 3, "marzo": 3,
    "apr": 4, "april": 4, "abr": 4, "abril": 4,
    "may": 5, "mayo": 5,
    "jun": 6, "june": 6, "junio": 6,
    "jul": 7, "july": 7, "julio": 7,
    "aug": 8, "august": 8, "ago": 8, "agosto": 8,
    "sep": 9, "sept": 9, "september": 9, "septiembre": 9,
    "oct": 10, "october": 10, "octubre": 10,
    "nov": 11, "november": 11, "noviembre": 11,
    "dec": 12, "december": 12, "dic": 12, "diciembre": 12,
}


class ExtractedBillSchema(BaseModel):
    """Strict JSON schema for Gemini structured output."""

    provider: str = Field(
        default="",
        description="Name of the utility, telecom, insurance, or rent provider (e.g. EPCOR, Telus, RentCafe, Apollo).",
    )
    total_amount: Optional[str] = Field(
        default=None,
        description="Total bill amount due as a plain decimal string without currency symbols (e.g. '164.50'), or null if not found.",
    )
    due_date: Optional[str] = Field(
        default=None,
        description="Payment due date in strict ISO YYYY-MM-DD format, or null if not found.",
    )
    payment_url: str = Field(
        default="",
        description="Direct HTTPS URL to view or pay the bill, or empty string if not found.",
    )


@dataclass
class ParsedBillData:
    provider: str = ""
    total_amount: Optional[Decimal] = None
    due_date: Optional[date] = None
    payment_url: str = ""
    parser_used: str = "regex"


def _parse_decimal_amount(raw: object) -> Optional[Decimal]:
    """Safely parse a string or number into a non-negative quantized Decimal."""
    if raw is None:
        return None
    text = str(raw).strip()
    if not text:
        return None

    # Remove currency symbols, spaces, and thousands separators carefully
    cleaned = re.sub(r"[^\d.,]", "", text)
    if not cleaned:
        return None

    # Handle European decimal comma (e.g. "164,50" -> "164.50") vs US thousands comma ("1,850.00")
    if "," in cleaned and "." in cleaned:
        if cleaned.rfind(",") > cleaned.rfind("."):
            cleaned = cleaned.replace(".", "").replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
    elif "," in cleaned:
        parts = cleaned.split(",")
        if len(parts[-1]) == 2:
            cleaned = "".join(parts[:-1]) + "." + parts[-1]
        else:
            cleaned = cleaned.replace(",", "")

    try:
        value = Decimal(cleaned)
    except InvalidOperation:
        return None

    if value < ZERO:
        return None
    return quantize_decimal(value)


def _parse_date_string(raw: Optional[str]) -> Optional[date]:
    """Parse ISO or common human-readable English/Spanish dates."""
    if not raw:
        return None
    text = raw.strip()
    if not text:
        return None

    # 1. ISO YYYY-MM-DD
    iso_match = re.search(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b", text)
    if iso_match:
        try:
            return date(
                int(iso_match.group(1)),
                int(iso_match.group(2)),
                int(iso_match.group(3)),
            )
        except ValueError:
            pass

    # 2. Month DD, YYYY (e.g., December 22, 2026 or Dec 22 2026)
    mdy_text = re.search(
        r"\b([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b",
        text,
        re.IGNORECASE,
    )
    if mdy_text:
        month_num = MONTH_MAP.get(mdy_text.group(1).lower())
        if month_num:
            try:
                return date(int(mdy_text.group(3)), month_num, int(mdy_text.group(2)))
            except ValueError:
                pass

    # 3. DD de Month de YYYY (e.g., 22 de diciembre de 2026)
    dmy_text = re.search(
        r"\b(\d{1,2})\s+(?:de\s+)?([A-Za-z]+)\.?\s+(?:de\s+)?(\d{4})\b",
        text,
        re.IGNORECASE,
    )
    if dmy_text:
        month_num = MONTH_MAP.get(dmy_text.group(2).lower())
        if month_num:
            try:
                return date(int(dmy_text.group(3)), month_num, int(dmy_text.group(1)))
            except ValueError:
                pass

    # 4. Numeric MM/DD/YYYY or DD/MM/YYYY
    for fmt in ("%m/%d/%Y", "%d/%m/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue

    return None


def _sanitize_url(url: str) -> str:
    cleaned = (url or "").strip().rstrip(".,;)>]\"'")
    if cleaned.startswith(("https://", "http://")) and len(cleaned) <= 500:
        return cleaned
    return ""


def _extract_provider_regex(sender: str, subject: str, body: str) -> str:
    combined = f"{sender} {subject} {body}".lower()
    for key, display_name in KNOWN_PROVIDERS.items():
        if key in combined:
            return display_name

    # Fall back to sender display name or domain
    display_match = re.match(r"^\s*\"?([A-Za-z0-9 &._-]{2,60})\"?\s*<", sender or "")
    if display_match:
        return display_match.group(1).strip()

    domain_match = re.search(r"@([A-Za-z0-9-]+)\.", sender or "")
    if domain_match:
        return domain_match.group(1).capitalize()

    return ""


def _extract_amount_regex(subject: str, body: str) -> Optional[Decimal]:
    text = f"{subject}\n{body}"

    # High-priority labeled patterns
    labeled_patterns = [
        r"(?:total\s+amount\s+due|amount\s+due|total\s+due|balance\s+due|new\s+balance|current\s+charges|total\s+a\s+pagar|monto\s+a\s+pagar|valor\s+a\s+pagar|total\s+factura)[^\d$]{0,25}(?:CAD|USD|MXN|CLP)?\s*\$?\s*([\d,]+(?:\.\d{2})?)",
        r"(?:CAD|USD)\s*\$\s*([\d,]+\.\d{2})",
        r"\$\s*([\d,]+\.\d{2})",
    ]
    for pattern in labeled_patterns:
        match = re.search(pattern, text, re.IGNORECASE)
        if match:
            parsed = _parse_decimal_amount(match.group(1))
            if parsed is not None:
                return parsed
    return None


def _extract_due_date_regex(subject: str, body: str) -> Optional[date]:
    text = f"{subject}\n{body}"

    # Look near due-date keywords first
    due_context = re.search(
        r"(?:due\s+date|payment\s+due|pay\s+by|due\s+by|due\s+on|fecha\s+l[ií]mite|vencimiento|vence\s+el)[^\n\r]{0,50}",
        text,
        re.IGNORECASE,
    )
    if due_context:
        snippet = due_context.group(0)
        parsed = _parse_date_string(snippet)
        if parsed:
            return parsed
        num_match = re.search(r"\b(\d{1,2}/\d{1,2}/\d{4})\b", snippet)
        if num_match:
            parsed = _parse_date_string(num_match.group(1))
            if parsed:
                return parsed

    # Fallback: scan entire text for explicit dates
    return _parse_date_string(text)


def _extract_payment_url_regex(body: str) -> str:
    urls = re.findall(r"https?://[^\s<>\"'()]+", body or "")
    if not urls:
        return ""

    ignore_tokens = ("unsubscribe", "optout", "privacy", "facebook.com", "twitter.com", "instagram.com")
    priority_tokens = ("pay", "bill", "invoice", "account", "portal", "epcor", "telus", "rentcafe", "apollo")

    filtered = [
        _sanitize_url(u)
        for u in urls
        if _sanitize_url(u) and not any(tok in u.lower() for tok in ignore_tokens)
    ]
    for u in filtered:
        if any(tok in u.lower() for tok in priority_tokens):
            return u
    return filtered[0] if filtered else ""


def parse_bill_with_regex(
    *,
    sender: str = "",
    subject: str = "",
    body: str = "",
) -> ParsedBillData:
    """Deterministic Regex bill email parser (zero external dependencies)."""
    return ParsedBillData(
        provider=_extract_provider_regex(sender, subject, body)[:120],
        total_amount=_extract_amount_regex(subject, body),
        due_date=_extract_due_date_regex(subject, body),
        payment_url=_extract_payment_url_regex(body),
        parser_used="regex",
    )


def _call_gemini_structured(
    *,
    api_key: str,
    model_name: str,
    sender: str,
    subject: str,
    body: str,
) -> str:
    """Invoke google-genai Interactions API for strict JSON bill extraction."""
    from google import genai

    client = genai.Client(api_key=api_key)
    prompt = (
        "Extract billing details from the following incoming bill email and return ONLY JSON "
        "matching the schema.\n"
        "- provider: company name\n"
        "- total_amount: numeric decimal string like '164.50' (no currency symbol), or null\n"
        "- due_date: YYYY-MM-DD, or null\n"
        "- payment_url: direct payment/billing portal URL, or ''\n\n"
        f"From: {sender}\n"
        f"Subject: {subject}\n"
        f"Body:\n{body[:6000]}"
    )

    interaction = client.interactions.create(
        model=model_name,
        input=prompt,
        response_format={
            "type": "text",
            "mime_type": "application/json",
            "schema": ExtractedBillSchema.model_json_schema(),
        },
        store=False,
    )
    return interaction.output_text or ""


def parse_bill_email(
    *,
    sender: str = "",
    subject: str = "",
    body: str = "",
) -> ParsedBillData:
    """
    Parse an incoming bill email using Gemini API when GEMINI_API_KEY is
    configured, seamlessly falling back to the deterministic Regex parser
    on missing credentials, network/SDK errors, or invalid JSON output.
    """
    api_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
    model_name = (getattr(settings, "GEMINI_MODEL", "") or "gemini-4-hydrogen").strip()

    if not api_key:
        logger.debug("GEMINI_API_KEY not configured; using Regex bill parser fallback.")
        return parse_bill_with_regex(sender=sender, subject=subject, body=body)

    try:
        raw_output = _call_gemini_structured(
            api_key=api_key,
            model_name=model_name,
            sender=sender,
            subject=subject,
            body=body,
        )
        data = json.loads(raw_output)
        if not isinstance(data, dict):
            raise ValueError("Gemini output is not a JSON object.")

        regex_backup = parse_bill_with_regex(sender=sender, subject=subject, body=body)

        provider = str(data.get("provider") or "").strip()[:120] or regex_backup.provider
        total_amount = _parse_decimal_amount(data.get("total_amount"))
        if total_amount is None:
            total_amount = regex_backup.total_amount

        due_date = _parse_date_string(data.get("due_date"))
        if due_date is None:
            due_date = regex_backup.due_date

        payment_url = _sanitize_url(str(data.get("payment_url") or "")) or regex_backup.payment_url

        return ParsedBillData(
            provider=provider,
            total_amount=total_amount,
            due_date=due_date,
            payment_url=payment_url,
            parser_used="gemini",
        )
    except Exception as exc:
        logger.warning(
            "Gemini bill parser failed (%s); falling back to Regex parser.",
            exc,
        )
        return parse_bill_with_regex(sender=sender, subject=subject, body=body)

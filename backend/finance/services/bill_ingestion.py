"""
Central idempotent bill email ingestion pipeline.

Shared by:
- Gmail IMAP sync (gmail_imap_service.py / sync_gmail_bills command)
- External webhook endpoint (POST /api/bills/ingest-email/)
- Development simulator endpoint (POST /api/bills/simulate/)
"""

from dataclasses import dataclass
from typing import Optional

from django.core.exceptions import ValidationError

from finance.models import BillAlert, EmailRule, FixedBill
from finance.services.calendar_service import create_bill_reminder_event
from finance.services.email_parser import ParsedBillData, parse_bill_email


@dataclass
class IngestionResult:
    alert: BillAlert
    created: bool
    parser_used: str
    parsed: Optional[ParsedBillData] = None


def match_fixed_bill_for_email(
    *,
    user,
    sender: str = "",
    subject: str = "",
    body: str = "",
    detected_provider: str = "",
) -> Optional[FixedBill]:
    """
    Match an incoming email to one of the user's FixedBills:
    1. Active EmailRules matching sender_pattern and/or keyword.
    2. Fallback: active FixedBill whose provider or name matches detected_provider.
    """
    rules = EmailRule.objects.filter(user=user, is_active=True).select_related(
        "fixed_bill"
    )
    for rule in rules:
        if rule.matches(sender=sender, subject=subject, body=body):
            return rule.fixed_bill

    provider_norm = (detected_provider or "").strip().lower()
    if provider_norm:
        bills = FixedBill.objects.filter(user=user, is_active=True)
        for bill in bills:
            bill_provider = (bill.provider or "").strip().lower()
            bill_name = (bill.name or "").strip().lower()
            if bill_provider and (
                bill_provider in provider_norm or provider_norm in bill_provider
            ):
                return bill
            if bill_name and provider_norm in bill_name:
                return bill

    return None


def ingest_bill_email(
    *,
    user,
    email_message_id: str,
    sender: str = "",
    subject: str = "",
    body: str = "",
    fixed_bill: Optional[FixedBill] = None,
    create_calendar_event: bool = True,
) -> IngestionResult:
    """
    Idempotently parse and ingest a bill email into a BillAlert.
    Checks email_message_id before invoking Gemini to avoid unnecessary API calls.
    """
    normalized_id = (email_message_id or "").strip()
    if not normalized_id:
        raise ValidationError("email_message_id no puede estar vacío.")

    # Strict idempotency fast-path (avoids calling Gemini API on duplicates)
    existing = (
        BillAlert.objects.filter(email_message_id=normalized_id)
        .select_related("fixed_bill")
        .first()
    )
    if existing is not None:
        return IngestionResult(
            alert=existing,
            created=False,
            parser_used="cached",
            parsed=None,
        )

    parsed = parse_bill_email(sender=sender, subject=subject, body=body)

    matched_bill = fixed_bill
    if matched_bill is None:
        matched_bill = match_fixed_bill_for_email(
            user=user,
            sender=sender,
            subject=subject,
            body=body,
            detected_provider=parsed.provider,
        )

    alert, created = BillAlert.create_idempotent(
        email_message_id=normalized_id,
        user=user,
        fixed_bill=matched_bill,
        detected_provider=parsed.provider[:120],
        detected_total_amount=parsed.total_amount,
        detected_due_date=parsed.due_date,
        detected_payment_url=parsed.payment_url[:500],
        raw_subject=(subject or "")[:500],
        raw_sender=(sender or "")[:255],
        status=BillAlert.Status.UNREAD,
    )

    if created and create_calendar_event:
        create_bill_reminder_event(alert)

    return IngestionResult(
        alert=alert,
        created=created,
        parser_used=parsed.parser_used if created else "cached",
        parsed=parsed,
    )

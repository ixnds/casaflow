"""
Gmail IMAP bill synchronization service for CasaFlow.

Connects with GMAIL_IMAP_USER and GMAIL_APP_PASSWORD (App Password avoids
7-day OAuth testing token expiration), scans recent emails matching the user's
active EmailRules, and ingests them idempotently via bill_ingestion.py.
"""

from dataclasses import dataclass, field
from datetime import timedelta
import email
from email.header import decode_header
from email.message import Message
from html import unescape
import imaplib
import logging
import re

from django.conf import settings
from django.utils import timezone

from finance.models import EmailRule
from finance.services.bill_ingestion import ingest_bill_email

logger = logging.getLogger(__name__)


class GmailIMAPConfigError(RuntimeError):
    """Raised when Gmail IMAP credentials are missing."""


@dataclass
class IMAPSyncSummary:
    scanned: int = 0
    matched: int = 0
    created: int = 0
    skipped_duplicates: int = 0
    errors: list[str] = field(default_factory=list)


def _decode_mime_header(value: str | None) -> str:
    if not value:
        return ""
    decoded_parts: list[str] = []
    for chunk, charset in decode_header(value):
        if isinstance(chunk, bytes):
            encoding = charset or "utf-8"
            try:
                decoded_parts.append(chunk.decode(encoding, errors="replace"))
            except LookupError:
                decoded_parts.append(chunk.decode("utf-8", errors="replace"))
        else:
            decoded_parts.append(str(chunk))
    return "".join(decoded_parts).strip()


def _strip_html(html_text: str) -> str:
    # Remove script/style blocks then tags
    no_scripts = re.sub(
        r"<(script|style)[^>]*>.*?</\1>",
        " ",
        html_text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    # Preserve href URLs before stripping anchor tags so payment links survive
    with_links = re.sub(
        r'<a[^>]+href=["\']([^"\']+)["\'][^>]*>(.*?)</a>',
        r"\2 (\1)",
        no_scripts,
        flags=re.IGNORECASE | re.DOTALL,
    )
    text_only = re.sub(r"<[^>]+>", " ", with_links)
    return re.sub(r"\s+", " ", unescape(text_only)).strip()


def extract_email_body(msg: Message) -> str:
    """Extract readable text body from a MIME email message (plain preferred, HTML fallback)."""
    plain_parts: list[str] = []
    html_parts: list[str] = []

    if msg.is_multipart():
        for part in msg.walk():
            content_type = (part.get_content_type() or "").lower()
            disposition = str(part.get("Content-Disposition") or "").lower()
            if "attachment" in disposition:
                continue
            payload = part.get_payload(decode=True)
            if payload is None:
                continue
            charset = part.get_content_charset() or "utf-8"
            try:
                decoded = payload.decode(charset, errors="replace")
            except LookupError:
                decoded = payload.decode("utf-8", errors="replace")

            if content_type == "text/plain":
                plain_parts.append(decoded)
            elif content_type == "text/html":
                html_parts.append(decoded)
    else:
        payload = msg.get_payload(decode=True)
        if payload is not None:
            charset = msg.get_content_charset() or "utf-8"
            try:
                decoded = payload.decode(charset, errors="replace")
            except LookupError:
                decoded = payload.decode("utf-8", errors="replace")
            if (msg.get_content_type() or "").lower() == "text/html":
                html_parts.append(decoded)
            else:
                plain_parts.append(decoded)

    if plain_parts:
        return "\n".join(plain_parts).strip()
    if html_parts:
        return _strip_html("\n".join(html_parts))
    return ""


def sync_gmail_bills_for_user(
    *,
    user,
    days_back: int = 14,
    limit: int = 50,
    unseen_only: bool = False,
    mailbox: str | None = None,
) -> IMAPSyncSummary:
    """
    Scan Gmail via IMAP for emails matching the user's active EmailRules
    and create idempotent BillAlerts.
    """
    imap_host = (getattr(settings, "GMAIL_IMAP_HOST", "") or "imap.gmail.com").strip()
    imap_user = (getattr(settings, "GMAIL_IMAP_USER", "") or "").strip()
    imap_password = (getattr(settings, "GMAIL_APP_PASSWORD", "") or "").strip()
    target_mailbox = (
        mailbox or getattr(settings, "GMAIL_IMAP_MAILBOX", "") or "INBOX"
    ).strip()

    if not imap_user or not imap_password:
        raise GmailIMAPConfigError(
            "GMAIL_IMAP_USER y GMAIL_APP_PASSWORD deben estar configurados para sincronizar Gmail."
        )

    rules = list(
        EmailRule.objects.filter(user=user, is_active=True).select_related("fixed_bill")
    )
    summary = IMAPSyncSummary()
    if not rules:
        logger.info("User %s has no active EmailRules; skipping IMAP scan.", user.username)
        return summary

    since_date = (timezone.localdate() - timedelta(days=max(1, days_back))).strftime(
        "%d-%b-%Y"
    )
    criteria_parts = ["SINCE", since_date]
    if unseen_only:
        criteria_parts.insert(0, "UNSEEN")

    conn = imaplib.IMAP4_SSL(imap_host)
    try:
        conn.login(imap_user, imap_password)
        status_code, _ = conn.select(target_mailbox, readonly=True)
        if status_code != "OK":
            raise RuntimeError(f"No se pudo abrir el buzón IMAP '{target_mailbox}'.")

        search_status, search_data = conn.search(None, *criteria_parts)
        if search_status != "OK" or not search_data or not search_data[0]:
            return summary

        message_nums = search_data[0].split()
        # Process newest messages up to limit
        selected_nums = list(reversed(message_nums))[: max(1, limit)]

        for num in selected_nums:
            summary.scanned += 1
            try:
                fetch_status, msg_data = conn.fetch(num, "(RFC822)")
                if fetch_status != "OK" or not msg_data:
                    continue

                raw_bytes = None
                for item in msg_data:
                    if isinstance(item, tuple) and len(item) >= 2 and isinstance(item[1], bytes):
                        raw_bytes = item[1]
                        break
                if raw_bytes is None:
                    continue

                parsed_msg = email.message_from_bytes(raw_bytes)
                sender = _decode_mime_header(parsed_msg.get("From"))
                subject = _decode_mime_header(parsed_msg.get("Subject"))
                body = extract_email_body(parsed_msg)

                matched_rule = next(
                    (r for r in rules if r.matches(sender=sender, subject=subject, body=body)),
                    None,
                )
                if matched_rule is None:
                    continue

                summary.matched += 1
                raw_msg_id = (parsed_msg.get("Message-ID") or "").strip()
                msg_num_str = num.decode("utf-8", errors="ignore") if isinstance(num, bytes) else str(num)
                email_message_id = raw_msg_id or f"<imap-{target_mailbox}-{msg_num_str}@{imap_host}>"

                result = ingest_bill_email(
                    user=user,
                    email_message_id=email_message_id,
                    sender=sender,
                    subject=subject,
                    body=body,
                    fixed_bill=matched_rule.fixed_bill,
                )
                if result.created:
                    summary.created += 1
                else:
                    summary.skipped_duplicates += 1
            except Exception as exc:
                logger.warning("Error processing IMAP message %s: %s", num, exc)
                summary.errors.append(f"msg {num}: {exc}")
    finally:
        try:
            conn.logout()
        except Exception:
            pass

    return summary

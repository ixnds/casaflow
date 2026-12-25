"""
Decoupled Google Calendar integration for CasaFlow using a Google Service Account.

- Creates bill due-date reminder events with alerts 3 days before (4320 min)
  and on the due date itself (0 min).
- Prepends "[PAGADO] " to existing events when a bill is marked paid.
- Performs graceful fallback with clean logging whenever credentials are absent
  or unreachable so local development and core flows never break.
"""

import base64
from datetime import date, timedelta
import json
import logging
from pathlib import Path
from typing import Any

from django.conf import settings
from django.utils import timezone

from finance.models import BillAlert
from finance.services.dashboard_service import get_due_date_for_month

logger = logging.getLogger(__name__)

CALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar"]
PAID_PREFIX = "[PAGADO]"
THREE_DAYS_MINUTES = 3 * 24 * 60  # 4320 minutes


def _load_service_account_info(raw_value: str) -> dict[str, Any] | None:
    """
    Parse GOOGLE_SERVICE_ACCOUNT_JSON from:
    1. Raw JSON string
    2. Base64-encoded JSON string
    3. Local filesystem path to a JSON file
    """
    cleaned = (raw_value or "").strip()
    if not cleaned:
        return None

    # 1. Raw JSON object
    if cleaned.startswith("{"):
        return json.loads(cleaned)

    # 2. Local file path
    candidate_path = Path(cleaned)
    if candidate_path.is_file():
        return json.loads(candidate_path.read_text(encoding="utf-8"))

    # 3. Base64-encoded JSON
    decoded = base64.b64decode(cleaned).decode("utf-8")
    return json.loads(decoded)


def _build_calendar_client():
    """
    Build an authenticated Google Calendar API client using Service Account
    credentials, or return None if not configured.
    """
    raw_json = (getattr(settings, "GOOGLE_SERVICE_ACCOUNT_JSON", "") or "").strip()
    if not raw_json:
        logger.info(
            "Google Calendar skipped: GOOGLE_SERVICE_ACCOUNT_JSON is not configured (graceful fallback)."
        )
        return None

    try:
        from google.oauth2 import service_account
        from googleapiclient.discovery import build

        info = _load_service_account_info(raw_json)
        if not info:
            return None

        credentials = service_account.Credentials.from_service_account_info(
            info,
            scopes=CALENDAR_SCOPES,
        )
        return build("calendar", "v3", credentials=credentials, cache_discovery=False)
    except Exception as exc:
        logger.warning(
            "Google Calendar client initialization failed (%s); continuing with graceful fallback.",
            exc,
        )
        return None


def _resolve_alert_due_date(alert: BillAlert) -> date | None:
    if alert.detected_due_date:
        return alert.detected_due_date
    if alert.fixed_bill_id and alert.fixed_bill is not None:
        today = timezone.localdate()
        return get_due_date_for_month(alert.fixed_bill.due_day, today.year, today.month)
    return None


def _build_event_payload(alert: BillAlert, due_date: date) -> dict[str, Any]:
    bill_label = (
        alert.fixed_bill.name
        if alert.fixed_bill_id and alert.fixed_bill is not None
        else (alert.detected_provider or alert.raw_subject or "Bill del Departamento")
    )
    share = alert.detected_my_share_amount
    amount_suffix = f" (${share})" if share is not None else ""

    description_lines = [
        f"Proveedor: {alert.detected_provider or 'No especificado'}",
    ]
    if alert.detected_total_amount is not None:
        description_lines.append(f"Monto total factura: ${alert.detected_total_amount}")
    if share is not None:
        description_lines.append(f"Tu parte a pagar: ${share}")
    if alert.detected_payment_url:
        description_lines.append(f"Link de pago: {alert.detected_payment_url}")
    if alert.raw_subject:
        description_lines.append(f"Asunto correo: {alert.raw_subject}")

    return {
        "summary": f"CasaFlow: Pagar {bill_label}{amount_suffix}",
        "description": "\n".join(description_lines),
        "start": {"date": due_date.isoformat()},
        "end": {"date": (due_date + timedelta(days=1)).isoformat()},
        "reminders": {
            "useDefault": False,
            "overrides": [
                {"method": "popup", "minutes": THREE_DAYS_MINUTES},
                {"method": "popup", "minutes": 0},
            ],
        },
    }


def create_bill_reminder_event(alert: BillAlert) -> str | None:
    """
    Create a Google Calendar reminder event for a BillAlert.
    Idempotent: if alert.calendar_event_id is already set, returns it directly.
    Returns the created event ID, or None on graceful fallback.
    """
    if alert.calendar_event_id:
        return alert.calendar_event_id

    due_date = _resolve_alert_due_date(alert)
    if due_date is None:
        logger.info(
            "Google Calendar skipped for BillAlert %s: no due date detected.",
            alert.pk,
        )
        return None

    client = _build_calendar_client()
    if client is None:
        return None

    calendar_id = (getattr(settings, "GOOGLE_CALENDAR_ID", "") or "primary").strip()
    body = _build_event_payload(alert, due_date)

    try:
        created = client.events().insert(calendarId=calendar_id, body=body).execute()
        event_id = str(created.get("id") or "").strip()
        if event_id:
            alert.calendar_event_id = event_id
            alert.save(update_fields=["calendar_event_id", "updated_at"])
            logger.info(
                "Created Google Calendar event %s for BillAlert %s.",
                event_id,
                alert.pk,
            )
            return event_id
        return None
    except Exception as exc:
        logger.warning(
            "Failed to create Google Calendar event for BillAlert %s (%s); continuing gracefully.",
            alert.pk,
            exc,
        )
        return None


def mark_calendar_event_paid(alert: BillAlert) -> bool:
    """
    Update an existing Google Calendar event's summary to start with '[PAGADO] '.
    Idempotent and gracefully falls back if credentials are unconfigured.
    """
    if not alert.calendar_event_id:
        return False

    client = _build_calendar_client()
    if client is None:
        return False

    calendar_id = (getattr(settings, "GOOGLE_CALENDAR_ID", "") or "primary").strip()

    try:
        event = (
            client.events()
            .get(calendarId=calendar_id, eventId=alert.calendar_event_id)
            .execute()
        )
        current_summary = str(event.get("summary") or "CasaFlow Bill").strip()
        if not current_summary.startswith(PAID_PREFIX):
            new_summary = f"{PAID_PREFIX} {current_summary}"
            client.events().patch(
                calendarId=calendar_id,
                eventId=alert.calendar_event_id,
                body={"summary": new_summary},
            ).execute()
            logger.info(
                "Marked Google Calendar event %s as %s.",
                alert.calendar_event_id,
                PAID_PREFIX,
            )
        return True
    except Exception as exc:
        logger.warning(
            "Failed to mark Google Calendar event %s as paid (%s); continuing gracefully.",
            alert.calendar_event_id,
            exc,
        )
        return False

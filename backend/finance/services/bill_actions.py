"""
Bill lifecycle actions (mark-paid, confirm alert) with atomic transactions
and a decoupled calendar hook ready for Phase 3.
"""

from datetime import date
from decimal import Decimal
import logging
from typing import Callable

from django.db import transaction
from django.utils import timezone

from finance.models import BillAlert, FixedBill, FixedBillPayment, quantize_decimal

logger = logging.getLogger(__name__)


def get_month_start(target_date: date | None = None) -> date:
    """Return the first day of the month for target_date (or today)."""
    ref = target_date or timezone.localdate()
    return ref.replace(day=1)


@transaction.atomic
def mark_fixed_bill_paid(
    *,
    fixed_bill: FixedBill,
    user,
    amount_paid: Decimal | None = None,
    billing_month: date | None = None,
    notes: str = "",
    on_calendar_event_paid: Callable[[BillAlert], None] | None = None,
) -> tuple[FixedBill, FixedBillPayment, list[BillAlert]]:
    """
    Mark a FixedBill as paid for the current/target billing month:
    1. Updates FixedBill.current_month_status -> 'paid' and last_paid_at.
    2. Creates or updates FixedBillPayment for (fixed_bill, billing_month).
    3. Marks open linked BillAlerts (unread/confirmed) as 'paid' and triggers
       the optional calendar update callback for alerts with a calendar_event_id.
    """
    now = timezone.now()
    month_start = get_month_start(billing_month)
    effective_amount = (
        quantize_decimal(amount_paid)
        if amount_paid is not None
        else quantize_decimal(fixed_bill.my_share_amount)
    )

    fixed_bill.current_month_status = FixedBill.MonthStatus.PAID
    fixed_bill.last_paid_at = now
    fixed_bill.save(update_fields=["current_month_status", "last_paid_at"])

    payment, _ = FixedBillPayment.objects.update_or_create(
        fixed_bill=fixed_bill,
        billing_month=month_start,
        defaults={
            "user": user,
            "amount_paid": effective_amount,
            "paid_at": now,
            "notes": notes,
        },
    )

    open_alerts = list(
        BillAlert.objects.filter(
            user=user,
            fixed_bill=fixed_bill,
            status__in=[BillAlert.Status.UNREAD, BillAlert.Status.CONFIRMED],
        )
    )
    for alert in open_alerts:
        alert.status = BillAlert.Status.PAID
        alert.save(update_fields=["status", "updated_at"])
        if alert.calendar_event_id:
            updater = on_calendar_event_paid
            if updater is None:
                from finance.services.calendar_service import mark_calendar_event_paid

                updater = mark_calendar_event_paid
            updater(alert)

    return fixed_bill, payment, open_alerts


@transaction.atomic
def confirm_bill_alert(
    *,
    alert: BillAlert,
    apply_to_bill: bool = True,
    sync_calendar: bool = True,
) -> BillAlert:
    """
    Confirm an incoming BillAlert, optionally sync detected amount/URL
    onto the linked FixedBill (recalculating my_share_amount automatically),
    and ensure a Google Calendar reminder exists (graceful fallback if unconfigured).
    """
    alert.status = BillAlert.Status.CONFIRMED
    alert.save(update_fields=["status", "updated_at"])

    if apply_to_bill and alert.fixed_bill_id and alert.fixed_bill is not None:
        bill = alert.fixed_bill
        updated_fields: list[str] = []

        if alert.detected_total_amount is not None:
            bill.total_bill_amount = quantize_decimal(alert.detected_total_amount)
            updated_fields.append("total_bill_amount")

        if alert.detected_payment_url:
            bill.payment_url = alert.detected_payment_url
            updated_fields.append("payment_url")

        if alert.detected_due_date is not None:
            bill.due_day = alert.detected_due_date.day
            updated_fields.append("due_day")

        if bill.current_month_status == FixedBill.MonthStatus.PAID:
            bill.current_month_status = FixedBill.MonthStatus.PENDING
            updated_fields.append("current_month_status")

        if updated_fields:
            bill.save(update_fields=updated_fields)

    if sync_calendar and not alert.calendar_event_id:
        from finance.services.calendar_service import create_bill_reminder_event

        create_bill_reminder_event(alert)

    return alert

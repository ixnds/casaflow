"""
Dashboard summary engine for CasaFlow.

Computes exact Decimal totals, budget threshold states (ok / warning / exceeded),
due-date urgency badges, and interactive SVG donut-ring segments summing cleanly
to 100.00% without float rounding artifacts.
"""

import calendar
from datetime import date
from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.utils import timezone

from finance.models import (
    BillAlert,
    FixedBill,
    FixedBillPayment,
    HUNDRED,
    IncomeSource,
    VariableCategory,
    VariableExpense,
    ZERO,
    quantize_decimal,
)

WARNING_THRESHOLD = Decimal("80.00")
EXCEEDED_THRESHOLD = Decimal("100.00")


def parse_month_param(month_str: str | None) -> tuple[int, int]:
    """
    Parse optional 'YYYY-MM' query parameter.
    Falls back to current local year/month when omitted.
    Raises ValueError on malformed format.
    """
    if not month_str:
        today = timezone.localdate()
        return today.year, today.month

    parts = month_str.strip().split("-")
    if len(parts) != 2:
        raise ValueError("El parámetro 'month' debe tener formato YYYY-MM.")
    year, month = int(parts[0]), int(parts[1])
    if month < 1 or month > 12 or year < 2000 or year > 2100:
        raise ValueError("Mes o año fuera de rango válido.")
    return year, month


def get_due_date_for_month(due_day: int, year: int, month: int) -> date:
    """Clamp due_day to the last valid calendar day of (year, month)."""
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(due_day, last_day))


def compute_bill_urgency(bill: FixedBill, reference_date: date | None = None) -> tuple[int, str]:
    """
    Return (days_until_due, urgency_level) for UX badges:
    - paid: already paid this month
    - overdue: status is overdue OR pending past due date
    - due_soon: pending and due within 3 days (including today)
    - upcoming: pending with > 3 days remaining
    """
    today = reference_date or timezone.localdate()
    due_date = get_due_date_for_month(bill.due_day, today.year, today.month)
    days_until_due = (due_date - today).days

    if bill.current_month_status == FixedBill.MonthStatus.PAID:
        return days_until_due, "paid"
    if bill.current_month_status == FixedBill.MonthStatus.OVERDUE or days_until_due < 0:
        return days_until_due, "overdue"
    if days_until_due <= 3:
        return days_until_due, "due_soon"
    return days_until_due, "upcoming"


def classify_budget_status(usage_percent: Decimal) -> str:
    """Classify category spending against semantic UX thresholds (80% / 100%)."""
    if usage_percent >= EXCEEDED_THRESHOLD:
        return "exceeded"
    if usage_percent >= WARNING_THRESHOLD:
        return "warning"
    return "ok"


def _compute_ring_segments(
    *,
    total_income: Decimal,
    total_fixed: Decimal,
    total_variable: Decimal,
    available_balance: Decimal,
    variable_over_budget: bool,
) -> list[dict]:
    """
    Build the 3 segments for the interactive dashboard SVG ring:
    - fixed (Gastos Fijos)
    - variable (Gastos Variables)
    - available (Disponible / Ahorro)

    Guarantees exact Decimal percentages summing cleanly to 100.00 whenever
    there is any income or outflow.
    """
    is_deficit = available_balance < ZERO
    available_for_ring = max(ZERO, available_balance)
    total_outflows = total_fixed + total_variable

    if total_income > ZERO and not is_deficit:
        fixed_pct = quantize_decimal((total_fixed / total_income) * HUNDRED)
        variable_pct = quantize_decimal((total_variable / total_income) * HUNDRED)
        # Keep total strictly 100.00% so SVG ring arcs never show rounding gaps
        available_pct = quantize_decimal(max(ZERO, HUNDRED - fixed_pct - variable_pct))
    elif total_outflows > ZERO:
        fixed_pct = quantize_decimal((total_fixed / total_outflows) * HUNDRED)
        variable_pct = quantize_decimal(max(ZERO, HUNDRED - fixed_pct))
        available_pct = ZERO
    else:
        fixed_pct = ZERO
        variable_pct = ZERO
        available_pct = ZERO

    fixed_of_income = (
        quantize_decimal((total_fixed / total_income) * HUNDRED)
        if total_income > ZERO
        else ZERO
    )
    variable_of_income = (
        quantize_decimal((total_variable / total_income) * HUNDRED)
        if total_income > ZERO
        else ZERO
    )

    variable_color = "#ef4444" if (is_deficit or variable_over_budget) else "#f59e0b"

    return [
        {
            "key": "fixed",
            "label": "Gastos Fijos",
            "amount": str(quantize_decimal(total_fixed)),
            "percent": str(fixed_pct),
            "percent_of_income": str(fixed_of_income),
            "color": "#ece7e0",
        },
        {
            "key": "variable",
            "label": "Gastos Variables",
            "amount": str(quantize_decimal(total_variable)),
            "percent": str(variable_pct),
            "percent_of_income": str(variable_of_income),
            "color": variable_color,
        },
        {
            "key": "available",
            "label": "Disponible / Ahorro",
            "amount": str(quantize_decimal(available_for_ring)),
            "percent": str(available_pct),
            "percent_of_income": str(available_pct if not is_deficit else ZERO),
            "color": "#e86a33",
        },
    ]


def build_dashboard_summary(
    *,
    user,
    year: int,
    month: int,
    reference_date: date | None = None,
) -> dict:
    """
    Build the master payload for GET /api/dashboard/summary/.
    """
    today = reference_date or timezone.localdate()

    # 1. Income totals
    incomes_qs = IncomeSource.objects.filter(user=user, is_active=True)
    income_agg = incomes_qs.aggregate(
        total_gross=Sum("monthly_gross_amount"),
        total_net=Sum("monthly_net_amount"),
        count=Count("id"),
    )
    total_monthly_gross = quantize_decimal(income_agg["total_gross"] or ZERO)
    total_monthly_net = quantize_decimal(income_agg["total_net"] or ZERO)

    # 2. Fixed bills totals & breakdown (per-month state derived from FixedBillPayment)
    target_month_start = date(year, month, 1)
    paid_bill_ids = set(
        FixedBillPayment.objects.filter(
            user=user,
            billing_month=target_month_start,
        ).values_list("fixed_bill_id", flat=True)
    )
    is_current_month = (year, month) == (today.year, today.month)
    is_future_month = (year, month) > (today.year, today.month)

    fixed_bills = list(
        FixedBill.objects.filter(user=user, is_active=True).order_by("due_day", "name")
    )
    total_fixed = ZERO
    paid_fixed = ZERO
    pending_fixed = ZERO
    overdue_fixed = ZERO
    paid_count = 0
    pending_count = 0
    overdue_count = 0
    fixed_items: list[dict] = []

    for bill in fixed_bills:
        share = quantize_decimal(bill.my_share_amount)
        due_date_for_month = get_due_date_for_month(bill.due_day, year, month)
        days_until_due = (due_date_for_month - today).days

        # Determine accurate status for the viewed (year, month)
        if bill.id in paid_bill_ids or (
            is_current_month and bill.current_month_status == FixedBill.MonthStatus.PAID
        ):
            month_status = FixedBill.MonthStatus.PAID
            urgency = "paid"
        elif is_future_month:
            month_status = FixedBill.MonthStatus.PENDING
            urgency = "upcoming"
        elif is_current_month:
            days_until_due, urgency = compute_bill_urgency(bill, reference_date=today)
            month_status = (
                FixedBill.MonthStatus.OVERDUE
                if urgency == "overdue"
                else FixedBill.MonthStatus.PENDING
            )
        else:
            # Past month without a recorded FixedBillPayment
            month_status = FixedBill.MonthStatus.OVERDUE
            urgency = "overdue"

        total_fixed += share

        if urgency == "paid":
            paid_fixed += share
            paid_count += 1
        elif urgency == "overdue":
            overdue_fixed += share
            overdue_count += 1
        else:
            pending_fixed += share
            pending_count += 1

        fixed_items.append(
            {
                "id": bill.id,
                "name": bill.name,
                "provider": bill.provider,
                "category": bill.category,
                "total_bill_amount": str(quantize_decimal(bill.total_bill_amount)),
                "my_share_percent": str(quantize_decimal(bill.my_share_percent)),
                "my_share_amount": str(share),
                "due_day": bill.due_day,
                "due_date": due_date_for_month.isoformat(),
                "payment_url": bill.payment_url,
                "current_month_status": month_status,
                "days_until_due": days_until_due,
                "urgency_level": urgency,
            }
        )

    total_fixed = quantize_decimal(total_fixed)
    paid_fixed = quantize_decimal(paid_fixed)
    pending_fixed = quantize_decimal(pending_fixed)
    overdue_fixed = quantize_decimal(overdue_fixed)

    # 3. Variable categories & monthly expenses (single annotated query, zero N+1)
    month_filter = Q(expenses__date__year=year, expenses__date__month=month)
    categories = list(
        VariableCategory.objects.filter(user=user, is_active=True)
        .annotate(
            month_spent=Sum("expenses__amount", filter=month_filter),
            month_count=Count("expenses__id", filter=month_filter),
        )
        .order_by("name")
    )

    total_variable_budget = ZERO
    category_items: list[dict] = []
    any_category_exceeded = False

    for cat in categories:
        limit = quantize_decimal(cat.monthly_limit)
        spent = quantize_decimal(cat.month_spent or ZERO)
        remaining = quantize_decimal(limit - spent)
        usage_pct = cat.calculate_usage_percent(spent)
        budget_status = classify_budget_status(usage_pct)
        if budget_status == "exceeded":
            any_category_exceeded = True
        total_variable_budget += limit

        category_items.append(
            {
                "id": cat.id,
                "name": cat.name,
                "tag": cat.tag,
                "color": cat.color,
                "icon": cat.icon,
                "monthly_limit": str(limit),
                "spent_this_month": str(spent),
                "remaining_amount": str(remaining),
                "usage_percent": str(usage_pct),
                "budget_status": budget_status,
                "expenses_count": cat.month_count,
            }
        )

    # Sum all variable expenses in the target month (including inactive categories if any)
    month_expenses_qs = VariableExpense.objects.filter(
        user=user,
        date__year=year,
        date__month=month,
    ).select_related("category")
    total_variable_spent = quantize_decimal(
        month_expenses_qs.aggregate(total=Sum("amount"))["total"] or ZERO
    )
    total_variable_budget = quantize_decimal(total_variable_budget)

    recent_expenses = [
        {
            "id": exp.id,
            "category": exp.category_id,
            "category_name": exp.category.name,
            "category_tag": exp.category.tag,
            "category_color": exp.category.color,
            "category_icon": exp.category.icon,
            "description": exp.description,
            "amount": str(quantize_decimal(exp.amount)),
            "date": exp.date.isoformat(),
        }
        for exp in month_expenses_qs.order_by("-date", "-created_at")[:8]
    ]

    # 4. Overall balance & interactive SVG ring segments
    total_committed = quantize_decimal(total_fixed + total_variable_spent)
    available_balance = quantize_decimal(total_monthly_net - total_committed)
    is_over_budget = available_balance < ZERO
    deficit_amount = quantize_decimal(abs(available_balance)) if is_over_budget else ZERO

    savings_rate_percent = (
        quantize_decimal((max(ZERO, available_balance) / total_monthly_net) * HUNDRED)
        if total_monthly_net > ZERO
        else ZERO
    )

    variable_over_budget = any_category_exceeded or (
        total_variable_budget > ZERO and total_variable_spent > total_variable_budget
    )

    ring_segments = _compute_ring_segments(
        total_income=total_monthly_net,
        total_fixed=total_fixed,
        total_variable=total_variable_spent,
        available_balance=available_balance,
        variable_over_budget=variable_over_budget,
    )

    # 5. Active BillAlerts (unread + confirmed)
    active_alerts_qs = (
        BillAlert.objects.filter(
            user=user,
            status__in=[BillAlert.Status.UNREAD, BillAlert.Status.CONFIRMED],
        )
        .select_related("fixed_bill")
        .order_by("-created_at")
    )
    active_alerts = []
    unread_alerts_count = 0
    for alert in active_alerts_qs:
        if alert.status == BillAlert.Status.UNREAD:
            unread_alerts_count += 1
        active_alerts.append(
            {
                "id": alert.id,
                "fixed_bill": alert.fixed_bill_id,
                "fixed_bill_name": alert.fixed_bill.name if alert.fixed_bill else None,
                "email_message_id": alert.email_message_id,
                "detected_provider": alert.detected_provider,
                "detected_total_amount": (
                    str(quantize_decimal(alert.detected_total_amount))
                    if alert.detected_total_amount is not None
                    else None
                ),
                "detected_my_share_amount": (
                    str(alert.detected_my_share_amount)
                    if alert.detected_my_share_amount is not None
                    else None
                ),
                "detected_due_date": (
                    alert.detected_due_date.isoformat()
                    if alert.detected_due_date
                    else None
                ),
                "detected_payment_url": alert.detected_payment_url,
                "raw_subject": alert.raw_subject,
                "status": alert.status,
                "calendar_event_id": alert.calendar_event_id,
                "created_at": alert.created_at.isoformat(),
            }
        )

    return {
        "period": f"{year:04d}-{month:02d}",
        "totals": {
            "monthly_gross_income": str(total_monthly_gross),
            "monthly_net_income": str(total_monthly_net),
            "active_income_sources_count": income_agg["count"],
            "fixed_bills_total": str(total_fixed),
            "fixed_bills_paid": str(paid_fixed),
            "fixed_bills_pending": str(pending_fixed),
            "fixed_bills_overdue": str(overdue_fixed),
            "variable_expenses_total": str(total_variable_spent),
            "variable_budget_total": str(total_variable_budget),
            "total_outflows": str(total_committed),
            "available_balance": str(available_balance),
            "is_over_budget": is_over_budget,
            "deficit_amount": str(deficit_amount),
            "savings_rate_percent": str(savings_rate_percent),
        },
        "ring_segments": ring_segments,
        "fixed_bills_summary": {
            "total_count": len(fixed_bills),
            "paid_count": paid_count,
            "pending_count": pending_count,
            "overdue_count": overdue_count,
            "items": fixed_items,
        },
        "variable_categories": category_items,
        "recent_expenses": recent_expenses,
        "alerts": {
            "unread_count": unread_alerts_count,
            "active_count": len(active_alerts),
            "items": active_alerts,
        },
    }


SHORT_MONTHS_ES = [
    "", "Ene", "Feb", "Mar", "Abr", "May", "Jun",
    "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
]


def _shift_year_month(year: int, month: int, delta: int) -> tuple[int, int]:
    total = (year * 12 + (month - 1)) + delta
    return total // 12, (total % 12) + 1


def build_monthly_history(
    *,
    user,
    months: int = 6,
    reference_date: date | None = None,
) -> dict:
    """
    Build a 6- or 12-month financial trend series using exact Decimal math:
    - income_net: current active net monthly income baseline
    - fixed_total: recorded FixedBillPayment sum for that month (or active fixed bills
      total for the current month when payments haven't been logged yet)
    - variable_total: actual VariableExpense sum for that calendar month
    - net_savings: income_net - (fixed_total + variable_total)
    """
    from finance.models import FixedBillPayment

    today = reference_date or timezone.localdate()
    clamped_months = 12 if months >= 12 else 6

    income_net = IncomeSource.total_monthly_net_for_user(user)
    active_fixed_total = FixedBill.total_my_share_for_user(user)

    start_year, start_month = _shift_year_month(
        today.year, today.month, -(clamped_months - 1)
    )
    start_date = date(start_year, start_month, 1)

    # Aggregate recorded fixed bill payments by billing_month (single query)
    payment_rows = (
        FixedBillPayment.objects.filter(
            user=user,
            billing_month__gte=start_date,
        )
        .values("billing_month")
        .annotate(total=Sum("amount_paid"))
    )
    payments_by_ym = {
        (row["billing_month"].year, row["billing_month"].month): quantize_decimal(
            row["total"] or ZERO
        )
        for row in payment_rows
    }

    # Aggregate variable expenses by (year, month) in Python (DB-agnostic for SQLite & Postgres)
    expense_rows = VariableExpense.objects.filter(
        user=user,
        date__gte=start_date,
    ).values_list("date", "amount")
    variable_by_ym: dict[tuple[int, int], Decimal] = {}
    for exp_date, exp_amount in expense_rows:
        key = (exp_date.year, exp_date.month)
        variable_by_ym[key] = variable_by_ym.get(key, ZERO) + Decimal(exp_amount)

    series: list[dict] = []
    total_saved_accum = ZERO
    total_outflows_accum = ZERO

    for offset in range(-(clamped_months - 1), 1):
        y, m = _shift_year_month(today.year, today.month, offset)
        ym = (y, m)
        is_current = ym == (today.year, today.month)

        recorded_fixed = payments_by_ym.get(ym, ZERO)
        fixed_total = (
            max(recorded_fixed, active_fixed_total)
            if is_current
            else recorded_fixed
        )
        variable_total = quantize_decimal(variable_by_ym.get(ym, ZERO))
        total_outflows = quantize_decimal(fixed_total + variable_total)
        net_savings = quantize_decimal(income_net - total_outflows)

        total_saved_accum += net_savings
        total_outflows_accum += total_outflows

        series.append(
            {
                "month": f"{y:04d}-{m:02d}",
                "label": f"{SHORT_MONTHS_ES[m]} {str(y)[-2:]}",
                "income_net": str(income_net),
                "fixed_total": str(quantize_decimal(fixed_total)),
                "variable_total": str(variable_total),
                "total_outflows": str(total_outflows),
                "net_savings": str(net_savings),
                "is_over_budget": net_savings < ZERO,
                "is_current": is_current,
            }
        )

    avg_outflows = quantize_decimal(total_outflows_accum / Decimal(clamped_months))
    avg_savings = quantize_decimal(total_saved_accum / Decimal(clamped_months))

    return {
        "months": clamped_months,
        "series": series,
        "averages": {
            "monthly_income_net": str(income_net),
            "avg_outflows": str(avg_outflows),
            "avg_savings": str(avg_savings),
        },
    }

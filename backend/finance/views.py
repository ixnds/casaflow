"""
DRF ViewSets and Dashboard Summary endpoint for CasaFlow.

Every endpoint enforces strict authentication and per-user queryset scoping.
"""

from datetime import timedelta
from decimal import Decimal
import hmac
import uuid

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from finance.models import (
    BillAlert,
    EmailRule,
    FixedBill,
    IncomeSource,
    VariableCategory,
    VariableExpense,
    quantize_decimal,
)
from finance.serializers import (
    BillAlertSerializer,
    ConfirmAlertInputSerializer,
    EmailRuleSerializer,
    FixedBillPaymentSerializer,
    FixedBillSerializer,
    IncomeSourceSerializer,
    IngestEmailInputSerializer,
    MarkPaidInputSerializer,
    SimulateBillInputSerializer,
    VariableCategorySerializer,
    VariableExpenseSerializer,
)
from finance.services.bill_actions import confirm_bill_alert, mark_fixed_bill_paid
from finance.services.bill_ingestion import ingest_bill_email
from finance.services.dashboard_service import (
    build_dashboard_summary,
    build_monthly_history,
    parse_month_param,
)

User = get_user_model()


class UserScopedModelViewSet(viewsets.ModelViewSet):
    """Base ViewSet scoping all queries and creations strictly to request.user."""

    permission_classes = (permissions.IsAuthenticated,)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class IncomeSourceViewSet(UserScopedModelViewSet):
    serializer_class = IncomeSourceSerializer

    def get_queryset(self):
        return IncomeSource.objects.filter(user=self.request.user).order_by(
            "-is_active", "name"
        )


class FixedBillViewSet(UserScopedModelViewSet):
    serializer_class = FixedBillSerializer

    def get_queryset(self):
        qs = FixedBill.objects.filter(user=self.request.user)
        status_filter = self.request.query_params.get("status")
        if status_filter:
            qs = qs.filter(current_month_status=status_filter)
        category_filter = self.request.query_params.get("category")
        if category_filter:
            qs = qs.filter(category=category_filter)
        return qs.order_by("-is_active", "due_day", "name")

    @action(detail=True, methods=["post"], url_path="mark-paid")
    def mark_paid(self, request, pk=None):
        """
        1-click action to mark a FixedBill as paid for the current/target month,
        record a FixedBillPayment, and mark open linked BillAlerts as paid.
        """
        fixed_bill = self.get_object()
        input_serializer = MarkPaidInputSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)
        data = input_serializer.validated_data

        bill, payment, updated_alerts = mark_fixed_bill_paid(
            fixed_bill=fixed_bill,
            user=request.user,
            amount_paid=data.get("amount_paid"),
            billing_month=data.get("billing_month"),
            notes=data.get("notes", ""),
        )

        return Response(
            {
                "fixed_bill": FixedBillSerializer(
                    bill, context={"request": request}
                ).data,
                "payment": FixedBillPaymentSerializer(payment).data,
                "updated_alerts_count": len(updated_alerts),
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["get"], url_path="payments")
    def payments(self, request, pk=None):
        """List historical monthly payments for this FixedBill."""
        fixed_bill = self.get_object()
        qs = fixed_bill.payments.filter(user=request.user).order_by(
            "-billing_month", "-paid_at"
        )
        serializer = FixedBillPaymentSerializer(qs, many=True)
        return Response(serializer.data)


class VariableCategoryViewSet(UserScopedModelViewSet):
    serializer_class = VariableCategorySerializer

    def get_queryset(self):
        month_param = self.request.query_params.get("month")
        try:
            year, month = parse_month_param(month_param)
        except ValueError as exc:
            raise ValidationError({"month": str(exc)}) from exc

        month_filter = Q(expenses__date__year=year, expenses__date__month=month)
        return (
            VariableCategory.objects.filter(user=self.request.user)
            .annotate(
                month_spent=Sum("expenses__amount", filter=month_filter),
                month_count=Count("expenses__id", filter=month_filter),
            )
            .order_by("-is_active", "name")
        )


class VariableExpenseViewSet(UserScopedModelViewSet):
    serializer_class = VariableExpenseSerializer

    def get_queryset(self):
        qs = VariableExpense.objects.filter(user=self.request.user).select_related(
            "category"
        )

        month_param = self.request.query_params.get("month")
        if month_param:
            try:
                year, month = parse_month_param(month_param)
            except ValueError as exc:
                raise ValidationError({"month": str(exc)}) from exc
            qs = qs.filter(date__year=year, date__month=month)

        category_id = self.request.query_params.get("category")
        if category_id:
            qs = qs.filter(category_id=category_id)

        tag = self.request.query_params.get("tag")
        if tag:
            qs = qs.filter(category__tag=tag)

        return qs.order_by("-date", "-created_at")


class EmailRuleViewSet(UserScopedModelViewSet):
    serializer_class = EmailRuleSerializer

    def get_queryset(self):
        return (
            EmailRule.objects.filter(user=self.request.user)
            .select_related("fixed_bill")
            .order_by("-is_active", "fixed_bill__name")
        )


class BillAlertViewSet(UserScopedModelViewSet):
    serializer_class = BillAlertSerializer

    def get_queryset(self):
        qs = BillAlert.objects.filter(user=self.request.user).select_related(
            "fixed_bill"
        )
        status_filter = self.request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs.order_by("-created_at")

    @action(detail=True, methods=["post"], url_path="confirm")
    def confirm(self, request, pk=None):
        """Confirm an incoming bill alert and optionally sync it to its FixedBill."""
        alert = self.get_object()
        input_serializer = ConfirmAlertInputSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)

        updated_alert = confirm_bill_alert(
            alert=alert,
            apply_to_bill=input_serializer.validated_data["apply_to_bill"],
        )
        return Response(
            BillAlertSerializer(updated_alert, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="dismiss")
    def dismiss(self, request, pk=None):
        """Dismiss a bill alert without modifying fixed bills."""
        alert = self.get_object()
        alert.status = BillAlert.Status.DISMISSED
        alert.save(update_fields=["status", "updated_at"])
        return Response(
            BillAlertSerializer(alert, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="mark-paid")
    def mark_paid(self, request, pk=None):
        """Mark alert as paid, delegating to FixedBill mark-paid when linked."""
        alert = self.get_object()
        if alert.fixed_bill_id and alert.fixed_bill is not None:
            bill, payment, _ = mark_fixed_bill_paid(
                fixed_bill=alert.fixed_bill,
                user=request.user,
                amount_paid=alert.detected_my_share_amount,
                notes=f"Pagado desde alerta: {alert.raw_subject or alert.email_message_id}"[:255],
            )
            alert.refresh_from_db()
            return Response(
                {
                    "alert": BillAlertSerializer(alert, context={"request": request}).data,
                    "fixed_bill": FixedBillSerializer(
                        bill, context={"request": request}
                    ).data,
                    "payment": FixedBillPaymentSerializer(payment).data,
                },
                status=status.HTTP_200_OK,
            )

        alert.status = BillAlert.Status.PAID
        alert.save(update_fields=["status", "updated_at"])
        return Response(
            {"alert": BillAlertSerializer(alert, context={"request": request}).data},
            status=status.HTTP_200_OK,
        )


class DashboardSummaryView(APIView):
    """
    Master summary endpoint: GET /api/dashboard/summary/?month=YYYY-MM
    Returns exact Decimal totals, SVG ring segments (100.00%), category usage,
    fixed bills breakdown, recent variable expenses, and active bill alerts.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        month_param = request.query_params.get("month")
        try:
            year, month = parse_month_param(month_param)
        except ValueError as exc:
            raise ValidationError({"month": str(exc)}) from exc

        payload = build_dashboard_summary(
            user=request.user,
            year=year,
            month=month,
        )
        return Response(payload, status=status.HTTP_200_OK)


class DashboardHistoryView(APIView):
    """
    Historical monthly trend endpoint: GET /api/dashboard/history/?months=6|12
    Returns exact Decimal income, fixed/variable outflows, and net savings per month.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        raw_months = request.query_params.get("months", "6").strip()
        try:
            months = int(raw_months)
        except ValueError:
            months = 6
        if months not in (6, 12):
            months = 12 if months >= 9 else 6

        payload = build_monthly_history(user=request.user, months=months)
        return Response(payload, status=status.HTTP_200_OK)


SIMULATION_TEMPLATES = [
    {
        "provider": "EPCOR",
        "sender": "ebilling@epcor.com",
        "subject": "Your EPCOR Electricity & Water Bill is Ready",
        "amount": Decimal("168.40"),
        "payment_url": "https://myaccount.epcor.com/pay",
        "days_ahead": 6,
    },
    {
        "provider": "Telus",
        "sender": "billing@telus.com",
        "subject": "Your TELUS PureFibre Internet Bill is Ready",
        "amount": Decimal("95.20"),
        "payment_url": "https://www.telus.com/my-telus/billing",
        "days_ahead": 4,
    },
    {
        "provider": "Apollo Insurance",
        "sender": "billing@apollocover.com",
        "subject": "Apollo Tenant Insurance Monthly Statement",
        "amount": Decimal("38.50"),
        "payment_url": "https://portal.apollocover.com/billing",
        "days_ahead": 9,
    },
    {
        "provider": "RentCafe",
        "sender": "notifications@rentcafe.com",
        "subject": "RentCafe Apartment Statement Available",
        "amount": Decimal("1850.00"),
        "payment_url": "https://www.rentcafe.com/residentservices/payments",
        "days_ahead": 3,
    },
]


class IngestEmailBillView(APIView):
    """
    External webhook ingestion endpoint: POST /api/bills/ingest-email/
    Protected via constant-time X-API-Key header check (BILL_INGEST_API_KEY).
    Compatible with n8n, Make, or custom mail forwarders.
    """

    authentication_classes = ()
    permission_classes = (permissions.AllowAny,)

    def _resolve_target_user(self, data: dict):
        if data.get("user_id") is not None:
            return User.objects.filter(pk=data["user_id"]).first()
        if data.get("username"):
            return User.objects.filter(username=data["username"].strip()).first()
        if data.get("user_email"):
            return User.objects.filter(email__iexact=data["user_email"].strip()).first()

        # Convenience for single-user self-hosted instances
        if User.objects.count() == 1:
            return User.objects.first()
        return None

    def post(self, request):
        expected_key = (getattr(settings, "BILL_INGEST_API_KEY", "") or "").strip()
        if not expected_key:
            return Response(
                {"detail": "BILL_INGEST_API_KEY no está configurada en el servidor."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        provided_key = (request.headers.get("X-API-Key") or "").strip()
        if not provided_key or not hmac.compare_digest(provided_key, expected_key):
            return Response(
                {"detail": "API Key inválida o ausente en el header X-API-Key."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        serializer = IngestEmailInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        user = self._resolve_target_user(data)
        if user is None:
            return Response(
                {
                    "detail": (
                        "No se pudo determinar el usuario destino. "
                        "Incluye 'username', 'user_email' o 'user_id'."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        result = ingest_bill_email(
            user=user,
            email_message_id=data["email_message_id"],
            sender=data.get("sender", ""),
            subject=data.get("subject", ""),
            body=data.get("body", ""),
        )
        return Response(
            {
                "created": result.created,
                "parser_used": result.parser_used,
                "alert": BillAlertSerializer(result.alert).data,
            },
            status=status.HTTP_201_CREATED if result.created else status.HTTP_200_OK,
        )


class SimulateBillArrivalView(APIView):
    """
    Development & UX simulator endpoint: POST /api/bills/simulate/
    Generates a realistic incoming bill email and runs the full ingestion,
    Gemini/Regex parsing, FixedBill matching, and Calendar fallback pipeline.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = SimulateBillInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        user = request.user
        existing_alerts_count = BillAlert.objects.filter(user=user).count()
        template = SIMULATION_TEMPLATES[
            existing_alerts_count % len(SIMULATION_TEMPLATES)
        ]

        target_bill = None
        if data.get("fixed_bill_id") is not None:
            target_bill = FixedBill.objects.filter(
                user=user, pk=data["fixed_bill_id"]
            ).first()
            if target_bill is None:
                return Response(
                    {"detail": "El gasto fijo indicado no existe en tu cuenta."},
                    status=status.HTTP_404_NOT_FOUND,
                )

        provider = (
            data.get("provider")
            or (target_bill.provider if target_bill and target_bill.provider else "")
            or (target_bill.name if target_bill else "")
            or template["provider"]
        )
        amount = data.get("total_amount")
        if amount is None:
            if target_bill and target_bill.total_bill_amount > Decimal("0.00"):
                # Simulate a slight realistic variation (+4.50) to showcase amount update UX
                amount = quantize_decimal(
                    target_bill.total_bill_amount + Decimal("4.50")
                )
            else:
                amount = template["amount"]
        else:
            amount = quantize_decimal(amount)

        due_date = data.get("due_date") or (
            timezone.localdate() + timedelta(days=template["days_ahead"])
        )
        payment_url = (
            (target_bill.payment_url if target_bill and target_bill.payment_url else "")
            or template["payment_url"]
        )

        sender = template["sender"]
        subject = f"{provider} - Nueva factura disponible (${amount})"
        body = (
            f"Hello {user.first_name or user.username},\n\n"
            f"Your {provider} monthly statement is now ready.\n"
            f"Total Amount Due: ${amount}\n"
            f"Due Date: {due_date.isoformat()}\n"
            f"Pay online now: {payment_url}\n\n"
            "Thank you for being a valued customer."
        )
        email_message_id = f"<sim-{uuid.uuid4().hex[:16]}@casaflow.local>"

        result = ingest_bill_email(
            user=user,
            email_message_id=email_message_id,
            sender=sender,
            subject=subject,
            body=body,
            fixed_bill=target_bill,
        )

        return Response(
            {
                "created": result.created,
                "parser_used": result.parser_used,
                "alert": BillAlertSerializer(
                    result.alert, context={"request": request}
                ).data,
                "simulated_email": {
                    "email_message_id": email_message_id,
                    "sender": sender,
                    "subject": subject,
                },
            },
            status=status.HTTP_201_CREATED,
        )


def _mask_email(addr: str) -> str:
    cleaned = (addr or "").strip()
    if not cleaned or "@" not in cleaned:
        return ""
    local, domain = cleaned.split("@", 1)
    if len(local) <= 2:
        masked_local = local[0] + "*"
    else:
        masked_local = f"{local[:2]}{'*' * min(4, len(local) - 2)}"
    return f"{masked_local}@{domain}"


class IntegrationsStatusView(APIView):
    """
    Safe non-secret status summary for Gmail IMAP, Gemini API, Google Calendar,
    and external webhook ingestion. Never exposes raw credentials or API keys.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        gmail_user = (getattr(settings, "GMAIL_IMAP_USER", "") or "").strip()
        gmail_pass = (getattr(settings, "GMAIL_APP_PASSWORD", "") or "").strip()
        gemini_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
        calendar_json = (
            getattr(settings, "GOOGLE_SERVICE_ACCOUNT_JSON", "") or ""
        ).strip()
        calendar_id = (
            getattr(settings, "GOOGLE_CALENDAR_ID", "") or "primary"
        ).strip()
        webhook_key = (getattr(settings, "BILL_INGEST_API_KEY", "") or "").strip()

        active_rules_count = EmailRule.objects.filter(
            user=request.user, is_active=True
        ).count()
        active_bills_count = FixedBill.objects.filter(
            user=request.user, is_active=True
        ).count()
        calendar_events_count = (
            BillAlert.objects.filter(user=request.user)
            .exclude(calendar_event_id="")
            .count()
        )

        return Response(
            {
                "gmail_imap": {
                    "configured": bool(gmail_user and gmail_pass),
                    "host": getattr(settings, "GMAIL_IMAP_HOST", "imap.gmail.com"),
                    "mailbox": getattr(settings, "GMAIL_IMAP_MAILBOX", "INBOX"),
                    "user_masked": _mask_email(gmail_user),
                    "active_rules_count": active_rules_count,
                },
                "gemini": {
                    "configured": bool(gemini_key),
                    "model": getattr(settings, "GEMINI_MODEL", "gemini-4-hydrogen"),
                    "fallback_mode": "regex",
                },
                "google_calendar": {
                    "configured": bool(calendar_json),
                    "calendar_id": calendar_id,
                    "synced_events_count": calendar_events_count,
                },
                "webhook_ingest": {
                    "configured": bool(webhook_key),
                    "endpoint": "/api/bills/ingest-email/",
                },
                "workspace": {
                    "active_incomes_count": IncomeSource.objects.filter(
                        user=request.user, is_active=True
                    ).count(),
                    "active_bills_count": active_bills_count,
                    "active_rules_count": active_rules_count,
                },
            },
            status=status.HTTP_200_OK,
        )


class SyncGmailNowView(APIView):
    """Trigger an on-demand Gmail IMAP scan for the authenticated user."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        from finance.services.gmail_imap_service import (
            GmailIMAPConfigError,
            sync_gmail_bills_for_user,
        )

        days = int(request.data.get("days", 14) or 14)
        days = max(1, min(days, 90))
        limit = int(request.data.get("limit", 50) or 50)
        limit = max(1, min(limit, 200))

        try:
            summary = sync_gmail_bills_for_user(
                user=request.user,
                days_back=days,
                limit=limit,
            )
        except GmailIMAPConfigError as exc:
            return Response(
                {
                    "ok": False,
                    "configured": False,
                    "detail": (
                        "Gmail aún no está configurado. Agrega GMAIL_IMAP_USER y "
                        "GMAIL_APP_PASSWORD en tu archivo .env y reinicia el backend."
                    ),
                    "error": str(exc),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception as exc:
            return Response(
                {
                    "ok": False,
                    "configured": True,
                    "detail": f"No se pudo conectar a Gmail IMAP: {exc}",
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )

        return Response(
            {
                "ok": True,
                "configured": True,
                "scanned": summary.scanned,
                "matched": summary.matched,
                "created": summary.created,
                "skipped_duplicates": summary.skipped_duplicates,
                "errors": summary.errors,
            },
            status=status.HTTP_200_OK,
        )


class TestGoogleCalendarView(APIView):
    """Validate Google Calendar Service Account initialization without creating events."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        from finance.services.calendar_service import _build_calendar_client

        raw_json = (
            getattr(settings, "GOOGLE_SERVICE_ACCOUNT_JSON", "") or ""
        ).strip()
        calendar_id = (
            getattr(settings, "GOOGLE_CALENDAR_ID", "") or "primary"
        ).strip()

        if not raw_json:
            return Response(
                {
                    "ok": False,
                    "configured": False,
                    "calendar_id": calendar_id,
                    "detail": (
                        "Google Calendar aún no está configurado. Agrega "
                        "GOOGLE_SERVICE_ACCOUNT_JSON y GOOGLE_CALENDAR_ID en tu archivo .env."
                    ),
                },
                status=status.HTTP_200_OK,
            )

        client = _build_calendar_client()
        if client is None:
            return Response(
                {
                    "ok": False,
                    "configured": True,
                    "calendar_id": calendar_id,
                    "detail": (
                        "Las credenciales JSON de Google Calendar no son válidas o no "
                        "pudieron inicializarse. Verifica el formato en .env."
                    ),
                },
                status=status.HTTP_200_OK,
            )

        try:
            cal_meta = client.calendars().get(calendarId=calendar_id).execute()
            return Response(
                {
                    "ok": True,
                    "configured": True,
                    "calendar_id": calendar_id,
                    "calendar_summary": cal_meta.get("summary", calendar_id),
                    "detail": "Conexión exitosa con Google Calendar.",
                },
                status=status.HTTP_200_OK,
            )
        except Exception as exc:
            return Response(
                {
                    "ok": False,
                    "configured": True,
                    "calendar_id": calendar_id,
                    "detail": f"Credenciales válidas, pero no se pudo acceder al calendario '{calendar_id}': {exc}",
                },
                status=status.HTTP_200_OK,
            )

"""
DRF Serializers for CasaFlow CRUD API.

All numeric financial fields serialize as quantized Decimal strings (never floats),
and all foreign-key references enforce strict per-user ownership validation.
"""

from decimal import Decimal

from rest_framework import serializers

from finance.models import (
    BillAlert,
    EmailRule,
    FixedBill,
    FixedBillPayment,
    IncomeSource,
    VariableCategory,
    VariableExpense,
    ZERO,
    quantize_decimal,
)
from finance.services.dashboard_service import (
    classify_budget_status,
    compute_bill_urgency,
)


class IncomeSourceSerializer(serializers.ModelSerializer):
    class Meta:
        model = IncomeSource
        fields = (
            "id",
            "name",
            "income_type",
            "base_amount",
            "hourly_rate",
            "hours_per_day",
            "days_per_week",
            "deduction_percent",
            "fixed_deduction",
            "monthly_gross_amount",
            "monthly_net_amount",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "monthly_gross_amount",
            "monthly_net_amount",
            "created_at",
            "updated_at",
        )


class FixedBillPaymentSerializer(serializers.ModelSerializer):
    fixed_bill_name = serializers.CharField(source="fixed_bill.name", read_only=True)

    class Meta:
        model = FixedBillPayment
        fields = (
            "id",
            "fixed_bill",
            "fixed_bill_name",
            "billing_month",
            "amount_paid",
            "paid_at",
            "notes",
            "created_at",
        )
        read_only_fields = fields


class MarkPaidInputSerializer(serializers.Serializer):
    """Optional payload for POST /api/fixed-bills/{id}/mark-paid/."""

    amount_paid = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=ZERO,
        required=False,
        allow_null=True,
    )
    billing_month = serializers.DateField(required=False, allow_null=True)
    notes = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class FixedBillSerializer(serializers.ModelSerializer):
    days_until_due = serializers.SerializerMethodField()
    urgency_level = serializers.SerializerMethodField()
    next_due_date = serializers.SerializerMethodField()

    class Meta:
        model = FixedBill
        fields = (
            "id",
            "name",
            "provider",
            "category",
            "total_bill_amount",
            "my_share_percent",
            "my_share_amount",
            "due_day",
            "next_due_date",
            "payment_url",
            "is_active",
            "current_month_status",
            "last_paid_at",
            "days_until_due",
            "urgency_level",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "my_share_amount",
            "next_due_date",
            "last_paid_at",
            "days_until_due",
            "urgency_level",
            "created_at",
            "updated_at",
        )

    def get_days_until_due(self, obj: FixedBill) -> int:
        days, _ = compute_bill_urgency(obj)
        return days

    def get_urgency_level(self, obj: FixedBill) -> str:
        _, urgency = compute_bill_urgency(obj)
        return urgency

    def get_next_due_date(self, obj: FixedBill) -> str:
        from django.utils import timezone
        from finance.services.dashboard_service import get_due_date_for_month

        today = timezone.localdate()
        return get_due_date_for_month(obj.due_day, today.year, today.month).isoformat()


class VariableCategorySerializer(serializers.ModelSerializer):
    spent_this_month = serializers.SerializerMethodField()
    remaining_amount = serializers.SerializerMethodField()
    usage_percent = serializers.SerializerMethodField()
    budget_status = serializers.SerializerMethodField()
    expenses_count = serializers.SerializerMethodField()

    class Meta:
        model = VariableCategory
        fields = (
            "id",
            "name",
            "tag",
            "monthly_limit",
            "color",
            "icon",
            "is_active",
            "spent_this_month",
            "remaining_amount",
            "usage_percent",
            "budget_status",
            "expenses_count",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "spent_this_month",
            "remaining_amount",
            "usage_percent",
            "budget_status",
            "expenses_count",
            "created_at",
            "updated_at",
        )

    def _get_spent(self, obj: VariableCategory) -> Decimal:
        annotated = getattr(obj, "month_spent", None)
        if annotated is not None:
            return quantize_decimal(annotated)
        return ZERO

    def get_spent_this_month(self, obj: VariableCategory) -> str:
        return str(self._get_spent(obj))

    def get_remaining_amount(self, obj: VariableCategory) -> str:
        remaining = quantize_decimal(Decimal(obj.monthly_limit) - self._get_spent(obj))
        return str(remaining)

    def get_usage_percent(self, obj: VariableCategory) -> str:
        return str(obj.calculate_usage_percent(self._get_spent(obj)))

    def get_budget_status(self, obj: VariableCategory) -> str:
        usage = obj.calculate_usage_percent(self._get_spent(obj))
        return classify_budget_status(usage)

    def get_expenses_count(self, obj: VariableCategory) -> int:
        return int(getattr(obj, "month_count", 0) or 0)

    def validate_name(self, value: str) -> str:
        cleaned = value.strip()
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            qs = VariableCategory.objects.filter(
                user=request.user,
                name__iexact=cleaned,
            )
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    "Ya tienes una categoría variable con este nombre."
                )
        return cleaned


class VariableExpenseSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    category_tag = serializers.CharField(source="category.tag", read_only=True)
    category_color = serializers.CharField(source="category.color", read_only=True)
    category_icon = serializers.CharField(source="category.icon", read_only=True)

    class Meta:
        model = VariableExpense
        fields = (
            "id",
            "category",
            "category_name",
            "category_tag",
            "category_color",
            "category_icon",
            "description",
            "amount",
            "date",
            "notes",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "category_name",
            "category_tag",
            "category_color",
            "category_icon",
            "created_at",
            "updated_at",
        )

    def validate_category(self, category: VariableCategory) -> VariableCategory:
        request = self.context.get("request")
        if request and category.user_id != request.user.id:
            raise serializers.ValidationError(
                "La categoría seleccionada no pertenece a tu cuenta."
            )
        return category


class EmailRuleSerializer(serializers.ModelSerializer):
    fixed_bill_name = serializers.CharField(source="fixed_bill.name", read_only=True)
    fixed_bill_provider = serializers.CharField(
        source="fixed_bill.provider", read_only=True
    )

    class Meta:
        model = EmailRule
        fields = (
            "id",
            "fixed_bill",
            "fixed_bill_name",
            "fixed_bill_provider",
            "sender_pattern",
            "keyword",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "fixed_bill_name",
            "fixed_bill_provider",
            "created_at",
            "updated_at",
        )

    def validate_fixed_bill(self, bill: FixedBill) -> FixedBill:
        request = self.context.get("request")
        if request and bill.user_id != request.user.id:
            raise serializers.ValidationError(
                "El gasto fijo seleccionado no pertenece a tu cuenta."
            )
        return bill

    def validate(self, attrs):
        sender_pattern = attrs.get(
            "sender_pattern",
            getattr(self.instance, "sender_pattern", ""),
        )
        keyword = attrs.get(
            "keyword",
            getattr(self.instance, "keyword", ""),
        )
        if not (sender_pattern or "").strip() and not (keyword or "").strip():
            raise serializers.ValidationError(
                "Debes indicar al menos un patrón de remitente (sender_pattern) o una palabra clave (keyword)."
            )
        return attrs


class BillAlertSerializer(serializers.ModelSerializer):
    fixed_bill_name = serializers.CharField(
        source="fixed_bill.name", read_only=True, allow_null=True
    )
    detected_my_share_amount = serializers.SerializerMethodField()

    class Meta:
        model = BillAlert
        fields = (
            "id",
            "fixed_bill",
            "fixed_bill_name",
            "email_message_id",
            "detected_provider",
            "detected_total_amount",
            "detected_my_share_amount",
            "detected_due_date",
            "detected_payment_url",
            "raw_subject",
            "raw_sender",
            "status",
            "calendar_event_id",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "fixed_bill_name",
            "detected_my_share_amount",
            "created_at",
            "updated_at",
        )

    def get_detected_my_share_amount(self, obj: BillAlert) -> str | None:
        share = obj.detected_my_share_amount
        return str(share) if share is not None else None

    def validate_fixed_bill(self, bill: FixedBill | None) -> FixedBill | None:
        request = self.context.get("request")
        if bill is not None and request and bill.user_id != request.user.id:
            raise serializers.ValidationError(
                "El gasto fijo seleccionado no pertenece a tu cuenta."
            )
        return bill

    def validate_email_message_id(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("email_message_id no puede estar vacío.")
        return cleaned


class ConfirmAlertInputSerializer(serializers.Serializer):
    """Optional payload for POST /api/bill-alerts/{id}/confirm/."""

    apply_to_bill = serializers.BooleanField(default=True)


class IngestEmailInputSerializer(serializers.Serializer):
    """Payload for webhook ingestion POST /api/bills/ingest-email/."""

    email_message_id = serializers.CharField(max_length=255, required=True)
    sender = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    subject = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    body = serializers.CharField(required=False, allow_blank=True, default="")
    user_id = serializers.IntegerField(required=False, allow_null=True)
    username = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    user_email = serializers.EmailField(required=False, allow_blank=True, default="")

    def validate_email_message_id(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("email_message_id no puede estar vacío.")
        return cleaned


class SimulateBillInputSerializer(serializers.Serializer):
    """Optional payload for POST /api/bills/simulate/."""

    fixed_bill_id = serializers.IntegerField(required=False, allow_null=True)
    provider = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    total_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=ZERO,
        required=False,
        allow_null=True,
    )
    due_date = serializers.DateField(required=False, allow_null=True)

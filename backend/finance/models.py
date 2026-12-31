"""
CasaFlow core financial models.

Strict mathematical rule:
- NEVER use FloatField for money, hours, or percentages.
- All monetary amounts, hours, days, and percentages use
  DecimalField(max_digits=12, decimal_places=2) with Decimal arithmetic
  quantized using ROUND_HALF_UP.
"""

from decimal import Decimal, ROUND_HALF_UP

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Sum
from django.utils import timezone

ZERO = Decimal("0.00")
HUNDRED = Decimal("100.00")
QUANTIZE_CENT = Decimal("0.01")
WEEKS_PER_YEAR = Decimal("52")
BIWEEKLY_PERIODS_PER_YEAR = Decimal("26")
MONTHS_PER_YEAR = Decimal("12")


def quantize_decimal(value: Decimal | int | str) -> Decimal:
    """Quantize a numeric value to 2 decimal places using ROUND_HALF_UP."""
    return Decimal(value).quantize(QUANTIZE_CENT, rounding=ROUND_HALF_UP)


class TimeStampedModel(models.Model):
    """Abstract base model adding created_at and updated_at timestamps."""

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class IncomeSource(TimeStampedModel):
    """
    User income stream supporting monthly fixed, biweekly, or hourly schedules.
    Automatically maintains quantized monthly gross and net amounts in Decimal.
    """

    class IncomeType(models.TextChoices):
        MONTHLY_FIXED = "monthly_fixed", "Sueldo Fijo Mensual"
        BIWEEKLY = "biweekly", "Quincenal / Biweekly"
        HOURLY = "hourly", "Por Hora"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="income_sources",
    )
    name = models.CharField(max_length=120)
    income_type = models.CharField(
        max_length=20,
        choices=IncomeType.choices,
        default=IncomeType.MONTHLY_FIXED,
    )
    base_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        help_text="Monto bruto mensual (monthly_fixed) o por pago quincenal (biweekly).",
    )
    hourly_rate = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
    )
    hours_per_day = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("8.00"),
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("24.00"))],
    )
    days_per_week = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("5.00"),
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("7.00"))],
    )
    deduction_percent = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO), MaxValueValidator(HUNDRED)],
        help_text="Porcentaje de impuestos/descuentos (0.00 a 100.00).",
    )
    fixed_deduction = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        help_text="Monto fijo mensual de descuento/impuestos.",
    )
    monthly_gross_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        editable=False,
    )
    monthly_net_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        editable=False,
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["-is_active", "name"]

    def __str__(self) -> str:
        return f"{self.name} ({self.income_type}) - {self.monthly_net_amount}"

    def calculate_monthly_gross(self) -> Decimal:
        """Compute monthly gross income using exact Decimal arithmetic."""
        if self.income_type == self.IncomeType.MONTHLY_FIXED:
            raw_gross = Decimal(self.base_amount)
        elif self.income_type == self.IncomeType.BIWEEKLY:
            # 26 biweekly pay periods per year / 12 months
            raw_gross = (
                Decimal(self.base_amount) * BIWEEKLY_PERIODS_PER_YEAR
            ) / MONTHS_PER_YEAR
        elif self.income_type == self.IncomeType.HOURLY:
            # hourly_rate * hours_per_day * days_per_week * 52 weeks / 12 months
            weekly_gross = (
                Decimal(self.hourly_rate)
                * Decimal(self.hours_per_day)
                * Decimal(self.days_per_week)
            )
            raw_gross = (weekly_gross * WEEKS_PER_YEAR) / MONTHS_PER_YEAR
        else:
            raw_gross = ZERO

        return quantize_decimal(max(ZERO, raw_gross))

    def calculate_monthly_net(self) -> Decimal:
        """Compute monthly net income after percentage and fixed deductions."""
        gross = self.calculate_monthly_gross()
        percent_deduction = gross * (Decimal(self.deduction_percent) / HUNDRED)
        raw_net = gross - percent_deduction - Decimal(self.fixed_deduction)
        return quantize_decimal(max(ZERO, raw_net))

    def save(self, *args, **kwargs):
        self.monthly_gross_amount = self.calculate_monthly_gross()
        self.monthly_net_amount = self.calculate_monthly_net()

        update_fields = kwargs.get("update_fields")
        if update_fields is not None:
            kwargs["update_fields"] = set(update_fields) | {
                "monthly_gross_amount",
                "monthly_net_amount",
                "updated_at",
            }
        super().save(*args, **kwargs)

    @classmethod
    def total_monthly_net_for_user(cls, user) -> Decimal:
        """Return total active monthly net income for a user as quantized Decimal."""
        result = cls.objects.filter(user=user, is_active=True).aggregate(
            total=Sum("monthly_net_amount")
        )
        return quantize_decimal(result["total"] or ZERO)


class FixedBill(TimeStampedModel):
    """
    Recurring apartment/personal fixed bill with shared-cost percentage support.
    """

    class Category(models.TextChoices):
        HOUSING = "housing", "Vivienda / Arriendo"
        UTILITIES = "utilities", "Luz / Agua / Gas"
        INSURANCE = "insurance", "Seguro Arrendatario / Hogar"
        VEHICLE_INSURANCE = "vehicle_insurance", "Seguro de Vehículo"
        VEHICLE_PAYMENT = "vehicle_payment", "Auto / Cuota / Gasolina"
        PARKING = "parking", "Estacionamiento / Parking"
        INTERNET = "internet", "Internet Hogar"
        PHONE = "phone", "Plan Celular"
        GYM = "gym", "Gimnasio / Salud"
        SUBSCRIPTION = "subscription", "Suscripciones"
        OTHER = "other", "Otros"

    class MonthStatus(models.TextChoices):
        PENDING = "pending", "Pendiente"
        PAID = "paid", "Pagado"
        OVERDUE = "overdue", "Vencido"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="fixed_bills",
    )
    name = models.CharField(max_length=120)
    provider = models.CharField(max_length=120, blank=True, default="")
    category = models.CharField(
        max_length=30,
        choices=Category.choices,
        default=Category.HOUSING,
    )
    total_bill_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
    )
    my_share_percent = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=HUNDRED,
        validators=[MinValueValidator(ZERO), MaxValueValidator(HUNDRED)],
    )
    my_share_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        editable=False,
    )
    due_day = models.PositiveSmallIntegerField(
        default=1,
        validators=[MinValueValidator(1), MaxValueValidator(31)],
    )
    payment_url = models.URLField(max_length=500, blank=True, default="")
    is_active = models.BooleanField(default=True)
    current_month_status = models.CharField(
        max_length=20,
        choices=MonthStatus.choices,
        default=MonthStatus.PENDING,
    )
    last_paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-is_active", "due_day", "name"]

    def __str__(self) -> str:
        return f"{self.name} ({self.my_share_amount} / {self.total_bill_amount})"

    def calculate_my_share(self, total_amount: Decimal | None = None) -> Decimal:
        """Compute the user's share for this bill using exact Decimal math."""
        base_total = (
            Decimal(self.total_bill_amount)
            if total_amount is None
            else Decimal(total_amount)
        )
        raw_share = (base_total * Decimal(self.my_share_percent)) / HUNDRED
        return quantize_decimal(max(ZERO, raw_share))

    def save(self, *args, **kwargs):
        self.my_share_amount = self.calculate_my_share()

        update_fields = kwargs.get("update_fields")
        if update_fields is not None:
            kwargs["update_fields"] = set(update_fields) | {
                "my_share_amount",
                "updated_at",
            }
        super().save(*args, **kwargs)

    @classmethod
    def total_my_share_for_user(cls, user) -> Decimal:
        """Return total active monthly fixed bills (user share) for a user."""
        result = cls.objects.filter(user=user, is_active=True).aggregate(
            total=Sum("my_share_amount")
        )
        return quantize_decimal(result["total"] or ZERO)


class FixedBillPayment(TimeStampedModel):
    """Historical monthly payment record for a FixedBill."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="fixed_bill_payments",
    )
    fixed_bill = models.ForeignKey(
        FixedBill,
        on_delete=models.CASCADE,
        related_name="payments",
    )
    billing_month = models.DateField(
        help_text="Primer día del mes facturado (YYYY-MM-01)."
    )
    amount_paid = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(ZERO)],
    )
    paid_at = models.DateTimeField(default=timezone.now)
    notes = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ["-billing_month", "-paid_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["fixed_bill", "billing_month"],
                name="unique_fixed_bill_payment_per_month",
            )
        ]

    def __str__(self) -> str:
        return f"{self.fixed_bill.name} - {self.billing_month:%Y-%m} ({self.amount_paid})"

    def clean(self):
        if self.fixed_bill_id and self.user_id and self.fixed_bill.user_id != self.user_id:
            raise ValidationError("El gasto fijo debe pertenecer al mismo usuario.")

    def save(self, *args, **kwargs):
        if self.billing_month:
            self.billing_month = self.billing_month.replace(day=1)
        super().save(*args, **kwargs)


class VariableCategory(TimeStampedModel):
    """Custom variable spending category with semantic tag and monthly budget limit."""

    class Tag(models.TextChoices):
        ESSENTIAL = "essential", "Esencial"
        LEISURE = "leisure", "Ocio"
        PERSONAL_GROWTH = "personal_growth", "Crecimiento Personal"
        SAVINGS = "savings", "Ahorro"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="variable_categories",
    )
    name = models.CharField(max_length=120)
    tag = models.CharField(
        max_length=30,
        choices=Tag.choices,
        default=Tag.ESSENTIAL,
    )
    monthly_limit = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
    )
    color = models.CharField(max_length=20, blank=True, default="#acc98f")
    icon = models.CharField(max_length=50, blank=True, default="shopping-bag")
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["-is_active", "name"]
        verbose_name_plural = "Variable categories"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "name"],
                name="unique_variable_category_per_user",
            )
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.tag}) - Límite {self.monthly_limit}"

    def calculate_usage_percent(self, spent_amount: Decimal) -> Decimal:
        """Compute budget utilization percentage using pure Decimal arithmetic."""
        spent = Decimal(spent_amount)
        limit = Decimal(self.monthly_limit)
        if limit <= ZERO:
            return ZERO if spent <= ZERO else HUNDRED
        return quantize_decimal((spent / limit) * HUNDRED)


class VariableExpense(TimeStampedModel):
    """Individual variable expense transaction linked to a VariableCategory."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="variable_expenses",
    )
    category = models.ForeignKey(
        VariableCategory,
        on_delete=models.CASCADE,
        related_name="expenses",
    )
    description = models.CharField(max_length=255)
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    date = models.DateField(default=timezone.localdate)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-created_at"]

    def __str__(self) -> str:
        return f"{self.description} - {self.amount} ({self.date})"

    def clean(self):
        if self.category_id and self.user_id and self.category.user_id != self.user_id:
            raise ValidationError("La categoría variable debe pertenecer al mismo usuario.")


class EmailRule(TimeStampedModel):
    """Rule mapping an incoming email sender or keyword to a FixedBill."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="email_rules",
    )
    fixed_bill = models.ForeignKey(
        FixedBill,
        on_delete=models.CASCADE,
        related_name="email_rules",
    )
    sender_pattern = models.CharField(
        max_length=255,
        blank=True,
        default="",
        help_text="Fragmento o correo del remitente (ej. epcor, billing@telus.com).",
    )
    keyword = models.CharField(
        max_length=255,
        blank=True,
        default="",
        help_text="Palabra clave en asunto o cuerpo (ej. epcor, telus, apollo, rentcafe).",
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["-is_active", "fixed_bill__name"]

    def __str__(self) -> str:
        pattern = self.sender_pattern or self.keyword
        return f"Rule({pattern}) -> {self.fixed_bill.name}"

    def clean(self):
        if not self.sender_pattern.strip() and not self.keyword.strip():
            raise ValidationError(
                "Debes especificar al menos un sender_pattern o una keyword."
            )
        if self.fixed_bill_id and self.user_id and self.fixed_bill.user_id != self.user_id:
            raise ValidationError("El gasto fijo debe pertenecer al mismo usuario.")

    def matches(self, sender: str = "", subject: str = "", body: str = "") -> bool:
        """Case-insensitive match against email sender, subject, and body."""
        if not self.is_active:
            return False

        sender_norm = (sender or "").lower()
        haystack = f"{sender or ''} {subject or ''} {body or ''}".lower()

        sender_pattern = self.sender_pattern.strip().lower()
        keyword = self.keyword.strip().lower()

        if sender_pattern and sender_pattern not in sender_norm:
            return False
        if keyword and keyword not in haystack:
            return False
        return bool(sender_pattern or keyword)


class BillAlert(TimeStampedModel):
    """
    Incoming bill alert parsed from email or webhook.
    Enforces strict idempotency via unique email_message_id.
    """

    class Status(models.TextChoices):
        UNREAD = "unread", "Sin leer"
        CONFIRMED = "confirmed", "Confirmado"
        DISMISSED = "dismissed", "Descartado"
        PAID = "paid", "Pagado"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="bill_alerts",
    )
    fixed_bill = models.ForeignKey(
        FixedBill,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="alerts",
    )
    email_message_id = models.CharField(
        max_length=255,
        unique=True,
        help_text="Identificador único del correo para garantizar idempotencia estricta.",
    )
    detected_provider = models.CharField(max_length=120, blank=True, default="")
    detected_total_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
    )
    detected_due_date = models.DateField(null=True, blank=True)
    detected_payment_url = models.URLField(max_length=500, blank=True, default="")
    raw_subject = models.CharField(max_length=500, blank=True, default="")
    raw_sender = models.CharField(max_length=255, blank=True, default="")
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.UNREAD,
    )
    calendar_event_id = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"BillAlert({self.email_message_id}) [{self.status}]"

    @property
    def detected_my_share_amount(self) -> Decimal | None:
        """Compute user's share of the detected bill amount if linked to a FixedBill."""
        if self.detected_total_amount is None:
            return None
        if self.fixed_bill_id and self.fixed_bill is not None:
            return self.fixed_bill.calculate_my_share(self.detected_total_amount)
        return quantize_decimal(self.detected_total_amount)

    def clean(self):
        if not self.email_message_id or not self.email_message_id.strip():
            raise ValidationError("email_message_id no puede estar vacío.")
        if self.fixed_bill_id and self.user_id and self.fixed_bill.user_id != self.user_id:
            raise ValidationError("El gasto fijo debe pertenecer al mismo usuario.")

    def save(self, *args, **kwargs):
        if self.email_message_id:
            self.email_message_id = self.email_message_id.strip()
        super().save(*args, **kwargs)

    @classmethod
    def create_idempotent(
        cls,
        *,
        email_message_id: str,
        user,
        **defaults,
    ) -> tuple["BillAlert", bool]:
        """
        Idempotently create or fetch a BillAlert by email_message_id.
        Returns (alert, created).
        """
        normalized_id = email_message_id.strip()
        if not normalized_id:
            raise ValidationError("email_message_id no puede estar vacío.")
        return cls.objects.get_or_create(
            email_message_id=normalized_id,
            defaults={"user": user, **defaults},
        )

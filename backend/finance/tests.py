"""
Phase 1 unit tests for CasaFlow:
- Strict DecimalField audit (zero FloatField across all finance models)
- IncomeSource calculations (monthly_fixed, biweekly, hourly, deductions)
- FixedBill shared-cost splitting & payment uniqueness
- VariableCategory / VariableExpense Decimal budget math
- EmailRule matching & BillAlert strict idempotency
- JWT authentication endpoints
"""

from datetime import date
from decimal import Decimal

from django.apps import apps
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import IntegrityError, models, transaction
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APITestCase

from .models import (
    BillAlert,
    EmailRule,
    FixedBill,
    FixedBillPayment,
    IncomeSource,
    VariableCategory,
    VariableExpense,
)

User = get_user_model()


class DecimalRuleAuditTests(TestCase):
    """Verify strict mathematical compliance across every finance model."""

    def test_no_float_fields_exist_in_finance_models(self):
        finance_models = apps.get_app_config("finance").get_models()
        for model in finance_models:
            for field in model._meta.get_fields():
                self.assertNotIsInstance(
                    field,
                    models.FloatField,
                    msg=f"FloatField prohibido encontrado en {model.__name__}.{field.name}",
                )

    def test_all_decimal_fields_use_precision_12_2(self):
        finance_models = apps.get_app_config("finance").get_models()
        decimal_field_count = 0
        for model in finance_models:
            for field in model._meta.get_fields():
                if isinstance(field, models.DecimalField):
                    decimal_field_count += 1
                    self.assertEqual(
                        field.max_digits,
                        12,
                        msg=f"{model.__name__}.{field.name} debe tener max_digits=12",
                    )
                    self.assertEqual(
                        field.decimal_places,
                        2,
                        msg=f"{model.__name__}.{field.name} debe tener decimal_places=2",
                    )
        self.assertGreaterEqual(decimal_field_count, 14)


class IncomeSourceCalculationTests(TestCase):
    """Test exact Decimal salary calculations across all income types."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="tomas",
            email="tomas@casaflow.dev",
            password="StrongPassword123!",
        )
        self.other_user = User.objects.create_user(
            username="roommate",
            email="roommate@casaflow.dev",
            password="StrongPassword123!",
        )

    def test_monthly_fixed_with_percent_and_fixed_deductions(self):
        income = IncomeSource.objects.create(
            user=self.user,
            name="Salario Base",
            income_type=IncomeSource.IncomeType.MONTHLY_FIXED,
            base_amount=Decimal("4200.00"),
            deduction_percent=Decimal("12.50"),
            fixed_deduction=Decimal("75.00"),
        )
        # 4200.00 * 12.50% = 525.00; 4200.00 - 525.00 - 75.00 = 3600.00
        self.assertEqual(income.monthly_gross_amount, Decimal("4200.00"))
        self.assertEqual(income.monthly_net_amount, Decimal("3600.00"))

    def test_biweekly_income_calculation(self):
        income = IncomeSource.objects.create(
            user=self.user,
            name="Pago Quincenal",
            income_type=IncomeSource.IncomeType.BIWEEKLY,
            base_amount=Decimal("2000.00"),
            deduction_percent=Decimal("10.00"),
        )
        # 2000 * 26 / 12 = 4333.3333... -> 4333.33
        # 4333.33 - (4333.33 * 0.10 = 433.333) = 3899.997 -> 3900.00
        self.assertEqual(income.monthly_gross_amount, Decimal("4333.33"))
        self.assertEqual(income.monthly_net_amount, Decimal("3900.00"))

    def test_hourly_income_with_fractional_hours_and_days(self):
        income = IncomeSource.objects.create(
            user=self.user,
            name="Trabajo por Hora",
            income_type=IncomeSource.IncomeType.HOURLY,
            hourly_rate=Decimal("25.50"),
            hours_per_day=Decimal("7.50"),
            days_per_week=Decimal("4.50"),
            deduction_percent=Decimal("15.00"),
            fixed_deduction=Decimal("50.00"),
        )
        # Weekly = 25.50 * 7.50 * 4.50 = 860.625
        # Monthly gross = 860.625 * 52 / 12 = 3729.375 -> 3729.38 (ROUND_HALF_UP)
        # Percent deduction = 3729.38 * 0.15 = 559.407
        # Net = 3729.38 - 559.407 - 50.00 = 3119.973 -> 3119.97
        self.assertEqual(income.monthly_gross_amount, Decimal("3729.38"))
        self.assertEqual(income.monthly_net_amount, Decimal("3119.97"))

    def test_deductions_exceeding_gross_clamp_to_zero(self):
        income = IncomeSource.objects.create(
            user=self.user,
            name="Ingreso Pequeño",
            income_type=IncomeSource.IncomeType.MONTHLY_FIXED,
            base_amount=Decimal("200.00"),
            deduction_percent=Decimal("50.00"),
            fixed_deduction=Decimal("500.00"),
        )
        self.assertEqual(income.monthly_net_amount, Decimal("0.00"))

    def test_recalculation_on_update_and_user_total_aggregation(self):
        primary = IncomeSource.objects.create(
            user=self.user,
            name="Principal",
            income_type=IncomeSource.IncomeType.MONTHLY_FIXED,
            base_amount=Decimal("3000.00"),
        )
        IncomeSource.objects.create(
            user=self.user,
            name="Freelance Activo",
            income_type=IncomeSource.IncomeType.HOURLY,
            hourly_rate=Decimal("30.00"),
            hours_per_day=Decimal("2.00"),
            days_per_week=Decimal("3.00"),
        )
        # Inactive source must be excluded
        IncomeSource.objects.create(
            user=self.user,
            name="Trabajo Anterior",
            income_type=IncomeSource.IncomeType.MONTHLY_FIXED,
            base_amount=Decimal("5000.00"),
            is_active=False,
        )
        # Other user's source must be excluded
        IncomeSource.objects.create(
            user=self.other_user,
            name="Otro Usuario",
            income_type=IncomeSource.IncomeType.MONTHLY_FIXED,
            base_amount=Decimal("9000.00"),
        )

        # Freelance: 30 * 2 * 3 * 52 / 12 = 780.00
        self.assertEqual(
            IncomeSource.total_monthly_net_for_user(self.user),
            Decimal("3780.00"),
        )

        # Update primary salary and ensure total recalculates
        primary.base_amount = Decimal("3250.00")
        primary.save()
        primary.refresh_from_db()
        self.assertEqual(primary.monthly_net_amount, Decimal("3250.00"))
        self.assertEqual(
            IncomeSource.total_monthly_net_for_user(self.user),
            Decimal("4030.00"),
        )


class FixedBillCalculationTests(TestCase):
    """Test shared apartment bill division and payment records."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="ana",
            email="ana@casaflow.dev",
            password="StrongPassword123!",
        )

    def test_default_100_percent_share(self):
        bill = FixedBill.objects.create(
            user=self.user,
            name="Plan Celular",
            provider="Telus",
            category=FixedBill.Category.PHONE,
            total_bill_amount=Decimal("65.40"),
            due_day=15,
        )
        self.assertEqual(bill.my_share_percent, Decimal("100.00"))
        self.assertEqual(bill.my_share_amount, Decimal("65.40"))

    def test_shared_50_percent_bill_and_half_up_rounding(self):
        rent = FixedBill.objects.create(
            user=self.user,
            name="Arriendo",
            provider="RentCafe",
            category=FixedBill.Category.HOUSING,
            total_bill_amount=Decimal("1850.00"),
            my_share_percent=Decimal("50.00"),
            due_day=1,
        )
        self.assertEqual(rent.my_share_amount, Decimal("925.00"))

        # Odd cent split: 101.01 * 50% = 50.505 -> 50.51 (ROUND_HALF_UP)
        power = FixedBill.objects.create(
            user=self.user,
            name="Luz",
            provider="EPCOR",
            category=FixedBill.Category.UTILITIES,
            total_bill_amount=Decimal("101.01"),
            my_share_percent=Decimal("50.00"),
            due_day=20,
        )
        self.assertEqual(power.my_share_amount, Decimal("50.51"))

        # Updating bill amount automatically recomputes share
        power.total_bill_amount = Decimal("140.00")
        power.my_share_percent = Decimal("33.33")
        power.save()
        power.refresh_from_db()
        # 140.00 * 33.33 / 100 = 46.662 -> 46.66
        self.assertEqual(power.my_share_amount, Decimal("46.66"))

        self.assertEqual(
            FixedBill.total_my_share_for_user(self.user),
            Decimal("971.66"),
        )

    def test_fixed_bill_payment_normalizes_month_and_prevents_duplicates(self):
        bill = FixedBill.objects.create(
            user=self.user,
            name="Internet Hogar",
            provider="Telus",
            category=FixedBill.Category.INTERNET,
            total_bill_amount=Decimal("90.00"),
            my_share_percent=Decimal("50.00"),
            due_day=10,
        )
        payment = FixedBillPayment.objects.create(
            user=self.user,
            fixed_bill=bill,
            billing_month=date(2026, 12, 18),
            amount_paid=bill.my_share_amount,
        )
        self.assertEqual(payment.billing_month, date(2026, 12, 1))

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                FixedBillPayment.objects.create(
                    user=self.user,
                    fixed_bill=bill,
                    billing_month=date(2026, 12, 25),
                    amount_paid=bill.my_share_amount,
                )


class VariableBudgetTests(TestCase):
    """Test VariableCategory usage percentages and ownership validation."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="carlos",
            email="carlos@casaflow.dev",
            password="StrongPassword123!",
        )
        self.other_user = User.objects.create_user(
            username="elena",
            email="elena@casaflow.dev",
            password="StrongPassword123!",
        )

    def test_category_usage_percent_thresholds(self):
        groceries = VariableCategory.objects.create(
            user=self.user,
            name="Supermercado",
            tag=VariableCategory.Tag.ESSENTIAL,
            monthly_limit=Decimal("400.00"),
        )
        self.assertEqual(
            groceries.calculate_usage_percent(Decimal("320.00")),
            Decimal("80.00"),
        )
        self.assertEqual(
            groceries.calculate_usage_percent(Decimal("450.00")),
            Decimal("112.50"),
        )

        # Zero monthly limit edge case
        no_limit = VariableCategory.objects.create(
            user=self.user,
            name="Ocio",
            tag=VariableCategory.Tag.LEISURE,
            monthly_limit=Decimal("0.00"),
        )
        self.assertEqual(no_limit.calculate_usage_percent(Decimal("0.00")), Decimal("0.00"))
        self.assertEqual(no_limit.calculate_usage_percent(Decimal("15.00")), Decimal("100.00"))

    def test_cross_user_variable_expense_fails_validation(self):
        other_cat = VariableCategory.objects.create(
            user=self.other_user,
            name="Transporte",
            tag=VariableCategory.Tag.ESSENTIAL,
            monthly_limit=Decimal("150.00"),
        )
        expense = VariableExpense(
            user=self.user,
            category=other_cat,
            description="Tarjeta Metro",
            amount=Decimal("25.00"),
        )
        with self.assertRaises(ValidationError):
            expense.full_clean()


class BillAlertIdempotencyTests(TestCase):
    """Test strict email_message_id uniqueness and shared bill alert calculations."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="sofia",
            email="sofia@casaflow.dev",
            password="StrongPassword123!",
        )
        self.epcor_bill = FixedBill.objects.create(
            user=self.user,
            name="Luz y Agua",
            provider="EPCOR",
            category=FixedBill.Category.UTILITIES,
            total_bill_amount=Decimal("150.00"),
            my_share_percent=Decimal("50.00"),
            due_day=22,
        )

    def test_duplicate_email_message_id_raises_integrity_error(self):
        msg_id = "<epcor-invoice-2026-12@epcor.com>"
        BillAlert.objects.create(
            user=self.user,
            fixed_bill=self.epcor_bill,
            email_message_id=msg_id,
            detected_provider="EPCOR",
            detected_total_amount=Decimal("164.50"),
            detected_due_date=date(2026, 12, 22),
            raw_subject="Your EPCOR bill is ready",
        )

        # Even with surrounding spaces, save() strips and hits DB unique constraint
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                BillAlert.objects.create(
                    user=self.user,
                    fixed_bill=self.epcor_bill,
                    email_message_id=f"  {msg_id}  ",
                    detected_provider="EPCOR",
                    detected_total_amount=Decimal("164.50"),
                    raw_subject="Duplicate delivery",
                )

    def test_create_idempotent_returns_existing_without_duplicating(self):
        msg_id = "<telus-bill-2026-12@telus.com>"
        alert1, created1 = BillAlert.create_idempotent(
            email_message_id=msg_id,
            user=self.user,
            fixed_bill=self.epcor_bill,
            detected_provider="EPCOR",
            detected_total_amount=Decimal("164.50"),
            raw_subject="Your EPCOR bill is ready",
        )
        alert2, created2 = BillAlert.create_idempotent(
            email_message_id=f" {msg_id} ",
            user=self.user,
            fixed_bill=self.epcor_bill,
            detected_provider="EPCOR",
            detected_total_amount=Decimal("999.99"),
            raw_subject="Should not overwrite or duplicate",
        )

        self.assertTrue(created1)
        self.assertFalse(created2)
        self.assertEqual(alert1.pk, alert2.pk)
        self.assertEqual(BillAlert.objects.filter(email_message_id=msg_id).count(), 1)
        # Share is 50% of 164.50 = 82.25
        self.assertEqual(alert1.detected_my_share_amount, Decimal("82.25"))

    def test_email_rule_matching_and_validation(self):
        rule = EmailRule.objects.create(
            user=self.user,
            fixed_bill=self.epcor_bill,
            sender_pattern="epcor.com",
            keyword="bill is ready",
        )
        self.assertTrue(
            rule.matches(
                sender="ebilling@EPCOR.com",
                subject="Your monthly EPCOR bill is ready",
                body="Amount due: $164.50",
            )
        )
        self.assertFalse(
            rule.matches(
                sender="noreply@telus.com",
                subject="Your monthly bill is ready",
            )
        )

        # Empty rule must fail clean()
        empty_rule = EmailRule(user=self.user, fixed_bill=self.epcor_bill)
        with self.assertRaises(ValidationError):
            empty_rule.full_clean()


class JWTAuthenticationTests(APITestCase):
    """Verify JWT registration, token obtain/refresh, and protected /me endpoint."""

    def test_register_me_and_token_refresh_flow(self):
        # Unauthenticated access to /api/auth/me/ is rejected
        unauth_res = self.client.get("/api/auth/me/")
        self.assertEqual(unauth_res.status_code, status.HTTP_401_UNAUTHORIZED)

        # Register returns user + JWT tokens
        reg_res = self.client.post(
            "/api/auth/register/",
            {
                "username": "casaflow_user",
                "email": "user@casaflow.dev",
                "password": "UltraSecurePassword2026!",
                "first_name": "Tomas",
            },
            format="json",
        )
        self.assertEqual(reg_res.status_code, status.HTTP_201_CREATED)
        self.assertIn("access", reg_res.data)
        self.assertIn("refresh", reg_res.data)
        self.assertEqual(reg_res.data["user"]["username"], "casaflow_user")

        # Access protected /api/auth/me/ with Bearer token
        access_token = reg_res.data["access"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
        me_res = self.client.get("/api/auth/me/")
        self.assertEqual(me_res.status_code, status.HTTP_200_OK)
        self.assertEqual(me_res.data["email"], "user@casaflow.dev")

        # Refresh token returns a new access token
        refresh_res = self.client.post(
            "/api/auth/token/refresh/",
            {"refresh": reg_res.data["refresh"]},
            format="json",
        )
        self.assertEqual(refresh_res.status_code, status.HTTP_200_OK)
        self.assertIn("access", refresh_res.data)

        # Healthcheck is publicly accessible
        self.client.credentials()
        health_res = self.client.get("/api/health/")
        self.assertEqual(health_res.status_code, status.HTTP_200_OK)
        self.assertEqual(health_res.data["status"], "ok")

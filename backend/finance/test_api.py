"""
Phase 2 API tests for CasaFlow:
- Full CRUD for IncomeSource, FixedBill, VariableCategory, VariableExpense,
  EmailRule, and BillAlert
- Strict JWT authentication & per-user multi-tenant isolation
- 1-click POST /api/fixed-bills/{id}/mark-paid/ & alert workflow actions
- Master GET /api/dashboard/summary/ (exact Decimal totals, 100.00% ring math,
  over-budget coral-red alert state, thresholds, active alerts)
"""

from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from finance.models import (
    BillAlert,
    FixedBill,
    FixedBillPayment,
    IncomeSource,
    VariableCategory,
    VariableExpense,
)

User = get_user_model()


class BaseAuthenticatedAPITestCase(APITestCase):
    """Helper base class with two isolated JWT-authenticated users."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="owner",
            email="owner@casaflow.dev",
            password="StrongPassword2026!",
        )
        self.other_user = User.objects.create_user(
            username="intruder",
            email="intruder@casaflow.dev",
            password="StrongPassword2026!",
        )
        self.authenticate(self.user)

    def authenticate(self, user):
        token = str(RefreshToken.for_user(user).access_token)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")


class CRUDAndIsolationAPITests(BaseAuthenticatedAPITestCase):
    """Test CRUD operations and strict tenant isolation across all resources."""

    def test_unauthenticated_requests_are_rejected(self):
        self.client.credentials()
        for url in (
            "/api/incomes/",
            "/api/fixed-bills/",
            "/api/variable-categories/",
            "/api/variable-expenses/",
            "/api/email-rules/",
            "/api/bill-alerts/",
            "/api/dashboard/summary/",
        ):
            res = self.client.get(url)
            self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED, msg=url)

    def test_income_source_crud_and_recalculation(self):
        # Create hourly income
        res = self.client.post(
            "/api/incomes/",
            {
                "name": "Trabajo Principal",
                "income_type": "hourly",
                "hourly_rate": "25.00",
                "hours_per_day": "8.00",
                "days_per_week": "5.00",
                "deduction_percent": "15.00",
                "fixed_deduction": "0.00",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data["monthly_gross_amount"], "4333.33")
        self.assertEqual(res.data["monthly_net_amount"], "3683.33")
        income_id = res.data["id"]

        # Patch hourly rate -> recalculates automatically
        patch_res = self.client.patch(
            f"/api/incomes/{income_id}/",
            {"hourly_rate": "30.00"},
            format="json",
        )
        self.assertEqual(patch_res.status_code, status.HTTP_200_OK)
        # 30 * 8 * 5 * 52 / 12 = 5200.00; net after 15% = 4420.00
        self.assertEqual(patch_res.data["monthly_gross_amount"], "5200.00")
        self.assertEqual(patch_res.data["monthly_net_amount"], "4420.00")

        # Other user cannot view or modify this income
        self.authenticate(self.other_user)
        self.assertEqual(
            self.client.get(f"/api/incomes/{income_id}/").status_code,
            status.HTTP_404_NOT_FOUND,
        )
        self.assertEqual(
            self.client.delete(f"/api/incomes/{income_id}/").status_code,
            status.HTTP_404_NOT_FOUND,
        )

        # Owner deletes cleanly
        self.authenticate(self.user)
        del_res = self.client.delete(f"/api/incomes/{income_id}/")
        self.assertEqual(del_res.status_code, status.HTTP_204_NO_CONTENT)

    def test_fixed_bill_crud_mark_paid_and_payment_history(self):
        # Create shared apartment bill (50%)
        res = self.client.post(
            "/api/fixed-bills/",
            {
                "name": "Arriendo Depa",
                "provider": "RentCafe",
                "category": "housing",
                "total_bill_amount": "1850.00",
                "my_share_percent": "50.00",
                "due_day": 1,
                "payment_url": "https://rentcafe.example.com/pay",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data["my_share_amount"], "925.00")
        self.assertIn(res.data["urgency_level"], ("overdue", "due_soon", "upcoming"))
        bill_id = res.data["id"]

        # Link an unread alert with a calendar_event_id
        alert = BillAlert.objects.create(
            user=self.user,
            fixed_bill_id=bill_id,
            email_message_id="<rent-2026-12@rentcafe.com>",
            detected_provider="RentCafe",
            detected_total_amount=Decimal("1850.00"),
            raw_subject="Your Rent Statement",
            calendar_event_id="gcal-evt-001",
        )

        # 1-click mark-paid
        pay_res = self.client.post(
            f"/api/fixed-bills/{bill_id}/mark-paid/",
            {"billing_month": "2026-12-18", "notes": "Pagado por e-Transfer"},
            format="json",
        )
        self.assertEqual(pay_res.status_code, status.HTTP_200_OK)
        self.assertEqual(pay_res.data["fixed_bill"]["current_month_status"], "paid")
        self.assertEqual(pay_res.data["fixed_bill"]["urgency_level"], "paid")
        self.assertEqual(pay_res.data["payment"]["amount_paid"], "925.00")
        self.assertEqual(pay_res.data["payment"]["billing_month"], "2026-12-01")
        self.assertEqual(pay_res.data["updated_alerts_count"], 1)

        alert.refresh_from_db()
        self.assertEqual(alert.status, BillAlert.Status.PAID)

        # Re-running mark-paid in the same month updates payment instead of duplicating
        pay_again = self.client.post(
            f"/api/fixed-bills/{bill_id}/mark-paid/",
            {"billing_month": "2026-12-20", "amount_paid": "930.00"},
            format="json",
        )
        self.assertEqual(pay_again.status_code, status.HTTP_200_OK)
        self.assertEqual(pay_again.data["payment"]["amount_paid"], "930.00")
        self.assertEqual(FixedBillPayment.objects.filter(fixed_bill_id=bill_id).count(), 1)

        # Payments endpoint lists history
        hist_res = self.client.get(f"/api/fixed-bills/{bill_id}/payments/")
        self.assertEqual(hist_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(hist_res.data), 1)

        # Other user cannot mark-paid owner's bill
        self.authenticate(self.other_user)
        self.assertEqual(
            self.client.post(f"/api/fixed-bills/{bill_id}/mark-paid/").status_code,
            status.HTTP_404_NOT_FOUND,
        )

    def test_variable_categories_thresholds_and_expenses_filtering(self):
        cat_res = self.client.post(
            "/api/variable-categories/",
            {
                "name": "Supermercado",
                "tag": "essential",
                "monthly_limit": "200.00",
                "color": "#acc98f",
            },
            format="json",
        )
        self.assertEqual(cat_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(cat_res.data["budget_status"], "ok")
        cat_id = cat_res.data["id"]

        # Duplicate category name for same user rejected cleanly
        dup_res = self.client.post(
            "/api/variable-categories/",
            {"name": "supermercado", "tag": "essential", "monthly_limit": "100.00"},
            format="json",
        )
        self.assertEqual(dup_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Add expense reaching 80% -> warning
        exp1 = self.client.post(
            "/api/variable-expenses/",
            {
                "category": cat_id,
                "description": "Compra semanal Costco",
                "amount": "160.00",
                "date": "2026-12-05",
            },
            format="json",
        )
        self.assertEqual(exp1.status_code, status.HTTP_201_CREATED)

        cat_warn = self.client.get(f"/api/variable-categories/{cat_id}/?month=2026-12")
        self.assertEqual(cat_warn.status_code, status.HTTP_200_OK)
        self.assertEqual(cat_warn.data["spent_this_month"], "160.00")
        self.assertEqual(cat_warn.data["usage_percent"], "80.00")
        self.assertEqual(cat_warn.data["budget_status"], "warning")

        # Add second expense exceeding 100% -> exceeded
        self.client.post(
            "/api/variable-expenses/",
            {
                "category": cat_id,
                "description": "Supermercado extra",
                "amount": "60.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        cat_exc = self.client.get(f"/api/variable-categories/{cat_id}/?month=2026-12")
        self.assertEqual(cat_exc.data["spent_this_month"], "220.00")
        self.assertEqual(cat_exc.data["remaining_amount"], "-20.00")
        self.assertEqual(cat_exc.data["usage_percent"], "110.00")
        self.assertEqual(cat_exc.data["budget_status"], "exceeded")
        self.assertEqual(cat_exc.data["expenses_count"], 2)

        # Expense in another month does not leak into 2026-12 filter
        self.client.post(
            "/api/variable-expenses/",
            {
                "category": cat_id,
                "description": "Compra noviembre",
                "amount": "50.00",
                "date": "2026-11-20",
            },
            format="json",
        )
        dec_list = self.client.get(
            f"/api/variable-expenses/?month=2026-12&category={cat_id}&tag=essential"
        )
        self.assertEqual(dec_list.status_code, status.HTTP_200_OK)
        self.assertEqual(len(dec_list.data), 2)

        # Cross-user FK injection blocked
        self.authenticate(self.other_user)
        cross_res = self.client.post(
            "/api/variable-expenses/",
            {
                "category": cat_id,
                "description": "Intento cruzado",
                "amount": "10.00",
                "date": "2026-12-15",
            },
            format="json",
        )
        self.assertEqual(cross_res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_email_rules_and_bill_alert_actions(self):
        bill = FixedBill.objects.create(
            user=self.user,
            name="Luz y Agua",
            provider="EPCOR",
            category=FixedBill.Category.UTILITIES,
            total_bill_amount=Decimal("120.00"),
            my_share_percent=Decimal("50.00"),
            due_day=15,
        )

        # Empty rule rejected
        bad_rule = self.client.post(
            "/api/email-rules/",
            {"fixed_bill": bill.id, "sender_pattern": "", "keyword": ""},
            format="json",
        )
        self.assertEqual(bad_rule.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid rule created
        rule_res = self.client.post(
            "/api/email-rules/",
            {
                "fixed_bill": bill.id,
                "sender_pattern": "epcor.com",
                "keyword": "epcor",
            },
            format="json",
        )
        self.assertEqual(rule_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(rule_res.data["fixed_bill_name"], "Luz y Agua")

        # Create alert via API
        alert_res = self.client.post(
            "/api/bill-alerts/",
            {
                "fixed_bill": bill.id,
                "email_message_id": "<epcor-dec-2026@epcor.com>",
                "detected_provider": "EPCOR",
                "detected_total_amount": "164.50",
                "detected_due_date": "2026-12-22",
                "detected_payment_url": "https://myaccount.epcor.com/pay",
                "raw_subject": "Your EPCOR Bill is Ready",
            },
            format="json",
        )
        self.assertEqual(alert_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(alert_res.data["detected_my_share_amount"], "82.25")
        alert_id = alert_res.data["id"]

        # Duplicate email_message_id returns 400
        dup_alert = self.client.post(
            "/api/bill-alerts/",
            {
                "fixed_bill": bill.id,
                "email_message_id": "<epcor-dec-2026@epcor.com>",
                "detected_total_amount": "164.50",
            },
            format="json",
        )
        self.assertEqual(dup_alert.status_code, status.HTTP_400_BAD_REQUEST)

        # Confirm alert -> syncs amount, due_day, and payment_url onto FixedBill
        confirm_res = self.client.post(
            f"/api/bill-alerts/{alert_id}/confirm/",
            {"apply_to_bill": True},
            format="json",
        )
        self.assertEqual(confirm_res.status_code, status.HTTP_200_OK)
        self.assertEqual(confirm_res.data["status"], "confirmed")

        bill.refresh_from_db()
        self.assertEqual(bill.total_bill_amount, Decimal("164.50"))
        self.assertEqual(bill.my_share_amount, Decimal("82.25"))
        self.assertEqual(bill.due_day, 22)
        self.assertEqual(bill.payment_url, "https://myaccount.epcor.com/pay")

        # Mark-paid from alert updates both alert and fixed_bill
        alert_paid_res = self.client.post(f"/api/bill-alerts/{alert_id}/mark-paid/")
        self.assertEqual(alert_paid_res.status_code, status.HTTP_200_OK)
        self.assertEqual(alert_paid_res.data["alert"]["status"], "paid")
        self.assertEqual(alert_paid_res.data["fixed_bill"]["current_month_status"], "paid")
        self.assertEqual(alert_paid_res.data["payment"]["amount_paid"], "82.25")


class DashboardSummaryAPITests(BaseAuthenticatedAPITestCase):
    """Test GET /api/dashboard/summary/ exact Decimal totals and SVG ring segments."""

    def test_dashboard_summary_balanced_budget_ring_sums_to_100(self):
        # Monthly net income = 4000.00
        IncomeSource.objects.create(
            user=self.user,
            name="Sueldo Neto",
            income_type=IncomeSource.IncomeType.MONTHLY_FIXED,
            base_amount=Decimal("4000.00"),
        )
        # Fixed bills (my share): 925.00 + 82.25 = 1007.25
        rent = FixedBill.objects.create(
            user=self.user,
            name="Arriendo",
            provider="RentCafe",
            category=FixedBill.Category.HOUSING,
            total_bill_amount=Decimal("1850.00"),
            my_share_percent=Decimal("50.00"),
            due_day=1,
            current_month_status=FixedBill.MonthStatus.PAID,
        )
        power = FixedBill.objects.create(
            user=self.user,
            name="Luz",
            provider="EPCOR",
            category=FixedBill.Category.UTILITIES,
            total_bill_amount=Decimal("164.50"),
            my_share_percent=Decimal("50.00"),
            due_day=25,
            current_month_status=FixedBill.MonthStatus.PENDING,
        )

        # Variable expenses in 2026-12 = 345.75
        groceries = VariableCategory.objects.create(
            user=self.user,
            name="Supermercado",
            tag=VariableCategory.Tag.ESSENTIAL,
            monthly_limit=Decimal("400.00"),
        )
        VariableExpense.objects.create(
            user=self.user,
            category=groceries,
            description="Mercado",
            amount=Decimal("345.75"),
            date=date(2026, 12, 10),
        )
        # Another month expense should not count
        VariableExpense.objects.create(
            user=self.user,
            category=groceries,
            description="Mercado Nov",
            amount=Decimal("999.00"),
            date=date(2026, 11, 10),
        )

        # Active alerts (1 unread, 1 dismissed -> dismissed excluded)
        BillAlert.objects.create(
            user=self.user,
            fixed_bill=power,
            email_message_id="<epcor-summary-1@epcor.com>",
            detected_provider="EPCOR",
            detected_total_amount=Decimal("164.50"),
            status=BillAlert.Status.UNREAD,
        )
        BillAlert.objects.create(
            user=self.user,
            fixed_bill=rent,
            email_message_id="<rent-dismissed@rentcafe.com>",
            status=BillAlert.Status.DISMISSED,
        )

        res = self.client.get("/api/dashboard/summary/?month=2026-12")
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        totals = res.data["totals"]
        self.assertEqual(res.data["period"], "2026-12")
        self.assertEqual(totals["monthly_net_income"], "4000.00")
        self.assertEqual(totals["fixed_bills_total"], "1007.25")
        self.assertEqual(totals["fixed_bills_paid"], "925.00")
        self.assertEqual(totals["variable_expenses_total"], "345.75")
        self.assertEqual(totals["total_outflows"], "1353.00")
        # 4000.00 - 1353.00 = 2647.00
        self.assertEqual(totals["available_balance"], "2647.00")
        self.assertFalse(totals["is_over_budget"])
        self.assertEqual(totals["deficit_amount"], "0.00")
        # 2647 / 4000 * 100 = 66.175 -> 66.18
        self.assertEqual(totals["savings_rate_percent"], "66.18")

        # Interactive SVG ring segments sum strictly to 100.00%
        segments = res.data["ring_segments"]
        self.assertEqual(len(segments), 3)
        self.assertEqual([s["key"] for s in segments], ["fixed", "variable", "available"])
        total_pct = sum(Decimal(s["percent"]) for s in segments)
        self.assertEqual(total_pct, Decimal("100.00"))

        # Groceries at 345.75 / 400.00 = 86.44% -> warning
        self.assertEqual(len(res.data["variable_categories"]), 1)
        self.assertEqual(res.data["variable_categories"][0]["budget_status"], "warning")
        self.assertEqual(res.data["variable_categories"][0]["usage_percent"], "86.44")

        # Alerts section
        self.assertEqual(res.data["alerts"]["unread_count"], 1)
        self.assertEqual(res.data["alerts"]["active_count"], 1)

    def test_dashboard_summary_over_budget_deficit_state(self):
        IncomeSource.objects.create(
            user=self.user,
            name="Ingreso",
            income_type=IncomeSource.IncomeType.MONTHLY_FIXED,
            base_amount=Decimal("1000.00"),
        )
        FixedBill.objects.create(
            user=self.user,
            name="Arriendo",
            total_bill_amount=Decimal("800.00"),
            my_share_percent=Decimal("100.00"),
            due_day=1,
        )
        leisure = VariableCategory.objects.create(
            user=self.user,
            name="Ocio",
            tag=VariableCategory.Tag.LEISURE,
            monthly_limit=Decimal("200.00"),
        )
        VariableExpense.objects.create(
            user=self.user,
            category=leisure,
            description="Viaje fin de semana",
            amount=Decimal("400.00"),
            date=date(2026, 12, 15),
        )

        res = self.client.get("/api/dashboard/summary/?month=2026-12")
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        totals = res.data["totals"]
        self.assertEqual(totals["available_balance"], "-200.00")
        self.assertTrue(totals["is_over_budget"])
        self.assertEqual(totals["deficit_amount"], "200.00")
        self.assertEqual(totals["savings_rate_percent"], "0.00")

        segments = {s["key"]: s for s in res.data["ring_segments"]}
        self.assertEqual(segments["available"]["amount"], "0.00")
        self.assertEqual(segments["available"]["percent"], "0.00")
        self.assertEqual(segments["variable"]["color"], "#ef4444")
        total_pct = sum(Decimal(s["percent"]) for s in segments.values())
        self.assertEqual(total_pct, Decimal("100.00"))

    def test_invalid_month_query_param_returns_400(self):
        res = self.client.get("/api/dashboard/summary/?month=2026-99")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_dashboard_fixed_bill_status_rolls_over_cleanly_across_months(self):
        bill = FixedBill.objects.create(
            user=self.user,
            name="Arriendo Mensual",
            total_bill_amount=Decimal("1000.00"),
            my_share_percent=Decimal("100.00"),
            due_day=1,
            current_month_status=FixedBill.MonthStatus.PAID,
        )
        FixedBillPayment.objects.create(
            user=self.user,
            fixed_bill=bill,
            billing_month=date(2026, 12, 1),
            amount_paid=Decimal("1000.00"),
        )

        # December 2026 has a recorded payment -> paid
        dec = self.client.get("/api/dashboard/summary/?month=2026-12")
        self.assertEqual(dec.status_code, status.HTTP_200_OK)
        self.assertEqual(dec.data["fixed_bills_summary"]["paid_count"], 1)
        self.assertEqual(
            dec.data["fixed_bills_summary"]["items"][0]["current_month_status"], "paid"
        )

        # Future month January 2027 has no payment -> automatically pending/upcoming
        jan = self.client.get("/api/dashboard/summary/?month=2027-01")
        self.assertEqual(jan.status_code, status.HTTP_200_OK)
        self.assertEqual(jan.data["fixed_bills_summary"]["paid_count"], 0)
        self.assertEqual(jan.data["fixed_bills_summary"]["pending_count"], 1)
        self.assertEqual(
            jan.data["fixed_bills_summary"]["items"][0]["current_month_status"],
            "pending",
        )
        self.assertEqual(
            jan.data["fixed_bills_summary"]["items"][0]["urgency_level"], "upcoming"
        )

    def test_dashboard_history_endpoint_6_and_12_months(self):
        IncomeSource.objects.create(
            user=self.user,
            name="Sueldo Neto",
            income_type=IncomeSource.IncomeType.MONTHLY_FIXED,
            base_amount=Decimal("3500.00"),
        )
        FixedBill.objects.create(
            user=self.user,
            name="Arriendo",
            total_bill_amount=Decimal("1000.00"),
            my_share_percent=Decimal("100.00"),
            due_day=1,
        )
        cat = VariableCategory.objects.create(
            user=self.user,
            name="Supermercado",
            tag=VariableCategory.Tag.ESSENTIAL,
            monthly_limit=Decimal("400.00"),
        )
        VariableExpense.objects.create(
            user=self.user,
            category=cat,
            description="Compra actual",
            amount=Decimal("250.00"),
            date=date.today(),
        )

        res6 = self.client.get("/api/dashboard/history/?months=6")
        self.assertEqual(res6.status_code, status.HTTP_200_OK)
        self.assertEqual(res6.data["months"], 6)
        self.assertEqual(len(res6.data["series"]), 6)
        current_point = res6.data["series"][-1]
        self.assertTrue(current_point["is_current"])
        self.assertEqual(current_point["income_net"], "3500.00")
        self.assertEqual(current_point["fixed_total"], "1000.00")
        self.assertEqual(current_point["variable_total"], "250.00")
        self.assertEqual(current_point["net_savings"], "2250.00")

        res12 = self.client.get("/api/dashboard/history/?months=12")
        self.assertEqual(res12.status_code, status.HTTP_200_OK)
        self.assertEqual(res12.data["months"], 12)
        self.assertEqual(len(res12.data["series"]), 12)

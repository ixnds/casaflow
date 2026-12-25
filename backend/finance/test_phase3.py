"""
Phase 3 mocked unit & integration tests for CasaFlow:
- Email parser (Gemini structured JSON + Regex fallback)
- Google Calendar Service Account integration (reminders + [PAGADO] + graceful fallback)
- Gmail IMAP sync service & management command `sync_gmail_bills`
- Secure webhook endpoint POST /api/bills/ingest-email/ (X-API-Key + idempotency)
- Development simulator endpoint POST /api/bills/simulate/
"""

from datetime import date
from decimal import Decimal
from email.message import EmailMessage
from io import StringIO
import json
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from finance.models import BillAlert, EmailRule, FixedBill
from finance.services.calendar_service import (
    THREE_DAYS_MINUTES,
    create_bill_reminder_event,
    mark_calendar_event_paid,
)
from finance.services.email_parser import parse_bill_email, parse_bill_with_regex
from finance.services.gmail_imap_service import (
    GmailIMAPConfigError,
    sync_gmail_bills_for_user,
)

User = get_user_model()


def _build_raw_email(*, message_id: str, sender: str, subject: str, body: str) -> bytes:
    msg = EmailMessage()
    msg["Message-ID"] = message_id
    msg["From"] = sender
    msg["To"] = "user@gmail.com"
    msg["Subject"] = subject
    msg.set_content(body)
    return msg.as_bytes()


class EmailParserTests(TestCase):
    """Test Gemini structured parsing and deterministic Regex fallback."""

    def test_regex_parser_extracts_canadian_utility_bill_in_decimal(self):
        parsed = parse_bill_with_regex(
            sender="EPCOR eBilling <ebilling@epcor.com>",
            subject="Your EPCOR Electricity & Water Bill is Ready",
            body=(
                "Hello!\n"
                "Total Amount Due: CAD $1,164.50\n"
                "Payment Due Date: December 22, 2026\n"
                "Unsubscribe: https://epcor.com/unsubscribe\n"
                "Pay now: https://myaccount.epcor.com/pay/inv-987\n"
            ),
        )
        self.assertEqual(parsed.parser_used, "regex")
        self.assertEqual(parsed.provider, "EPCOR")
        self.assertEqual(parsed.total_amount, Decimal("1164.50"))
        self.assertIsInstance(parsed.total_amount, Decimal)
        self.assertEqual(parsed.due_date, date(2026, 12, 22))
        self.assertEqual(parsed.payment_url, "https://myaccount.epcor.com/pay/inv-987")

    @override_settings(GEMINI_API_KEY="")
    def test_parse_bill_email_uses_regex_when_api_key_missing(self):
        parsed = parse_bill_email(
            sender="billing@telus.com",
            subject="Your TELUS bill",
            body="Amount due: $95.20. Due Date: 2026-12-28. https://telus.com/pay",
        )
        self.assertEqual(parsed.parser_used, "regex")
        self.assertEqual(parsed.provider, "Telus")
        self.assertEqual(parsed.total_amount, Decimal("95.20"))
        self.assertEqual(parsed.due_date, date(2026, 12, 28))

    @override_settings(GEMINI_API_KEY="fake-gemini-key", GEMINI_MODEL="gemini-4-hydrogen")
    @patch("finance.services.email_parser._call_gemini_structured")
    def test_parse_bill_email_uses_gemini_structured_json(self, mock_gemini):
        mock_gemini.return_value = json.dumps(
            {
                "provider": "Apollo Insurance",
                "total_amount": "42.75",
                "due_date": "2026-12-30",
                "payment_url": "https://portal.apollocover.com/billing",
            }
        )
        parsed = parse_bill_email(
            sender="billing@apollocover.com",
            subject="Monthly Policy Invoice",
            body="Your tenant insurance invoice is attached.",
        )
        mock_gemini.assert_called_once()
        self.assertEqual(parsed.parser_used, "gemini")
        self.assertEqual(parsed.provider, "Apollo Insurance")
        self.assertEqual(parsed.total_amount, Decimal("42.75"))
        self.assertEqual(parsed.due_date, date(2026, 12, 30))
        self.assertEqual(parsed.payment_url, "https://portal.apollocover.com/billing")

    @override_settings(GEMINI_API_KEY="fake-gemini-key")
    @patch(
        "finance.services.email_parser._call_gemini_structured",
        side_effect=RuntimeError("API timeout"),
    )
    def test_parse_bill_email_falls_back_to_regex_on_gemini_failure(self, mock_gemini):
        parsed = parse_bill_email(
            sender="notifications@rentcafe.com",
            subject="RentCafe Statement",
            body="Total a pagar: $1,850.00. Fecha límite: 2027-01-01. https://rentcafe.com/pay",
        )
        mock_gemini.assert_called_once()
        self.assertEqual(parsed.parser_used, "regex")
        self.assertEqual(parsed.provider, "RentCafe")
        self.assertEqual(parsed.total_amount, Decimal("1850.00"))
        self.assertEqual(parsed.due_date, date(2027, 1, 1))


class CalendarServiceTests(TestCase):
    """Test Google Calendar creation, [PAGADO] updates, and graceful fallback."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="cal_user",
            email="cal@casaflow.dev",
            password="StrongPassword2026!",
        )
        self.bill = FixedBill.objects.create(
            user=self.user,
            name="Luz y Agua",
            provider="EPCOR",
            total_bill_amount=Decimal("160.00"),
            my_share_percent=Decimal("50.00"),
            due_day=22,
        )
        self.alert = BillAlert.objects.create(
            user=self.user,
            fixed_bill=self.bill,
            email_message_id="<cal-test-1@epcor.com>",
            detected_provider="EPCOR",
            detected_total_amount=Decimal("160.00"),
            detected_due_date=date(2026, 12, 22),
            detected_payment_url="https://myaccount.epcor.com/pay",
            raw_subject="Your EPCOR bill",
        )

    @override_settings(GOOGLE_SERVICE_ACCOUNT_JSON="")
    def test_graceful_fallback_without_credentials(self):
        event_id = create_bill_reminder_event(self.alert)
        self.assertIsNone(event_id)
        self.alert.refresh_from_db()
        self.assertEqual(self.alert.calendar_event_id, "")
        self.assertFalse(mark_calendar_event_paid(self.alert))

    @override_settings(GOOGLE_CALENDAR_ID="casaflow-cal@group.calendar.google.com")
    @patch("finance.services.calendar_service._build_calendar_client")
    def test_create_event_with_3day_and_sameday_reminders_and_mark_paid(self, mock_build):
        mock_client = MagicMock()
        mock_build.return_value = mock_client
        mock_client.events().insert().execute.return_value = {"id": "gcal-evt-999"}

        event_id = create_bill_reminder_event(self.alert)
        self.assertEqual(event_id, "gcal-evt-999")
        self.alert.refresh_from_db()
        self.assertEqual(self.alert.calendar_event_id, "gcal-evt-999")

        # Inspect insert call arguments
        insert_kwargs = mock_client.events().insert.call_args.kwargs
        self.assertEqual(
            insert_kwargs["calendarId"],
            "casaflow-cal@group.calendar.google.com",
        )
        body = insert_kwargs["body"]
        self.assertIn("CasaFlow: Pagar Luz y Agua ($80.00)", body["summary"])
        self.assertEqual(body["start"]["date"], "2026-12-22")
        self.assertEqual(body["end"]["date"], "2026-12-23")
        overrides = body["reminders"]["overrides"]
        self.assertEqual(
            overrides,
            [
                {"method": "popup", "minutes": THREE_DAYS_MINUTES},
                {"method": "popup", "minutes": 0},
            ],
        )

        # Mark calendar event as paid -> prepends [PAGADO]
        mock_client.events().get().execute.return_value = {
            "id": "gcal-evt-999",
            "summary": "CasaFlow: Pagar Luz y Agua ($80.00)",
        }
        updated = mark_calendar_event_paid(self.alert)
        self.assertTrue(updated)
        patch_kwargs = mock_client.events().patch.call_args.kwargs
        self.assertEqual(
            patch_kwargs["body"]["summary"],
            "[PAGADO] CasaFlow: Pagar Luz y Agua ($80.00)",
        )

        # Calling again when already prefixed does not double-prefix
        mock_client.events().patch.reset_mock()
        mock_client.events().get().execute.return_value = {
            "id": "gcal-evt-999",
            "summary": "[PAGADO] CasaFlow: Pagar Luz y Agua ($80.00)",
        }
        self.assertTrue(mark_calendar_event_paid(self.alert))
        mock_client.events().patch.assert_not_called()


class GmailIMAPAndCommandTests(TestCase):
    """Test Gmail IMAP syncing and the sync_gmail_bills management command."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="imap_user",
            email="imap@casaflow.dev",
            password="StrongPassword2026!",
        )
        self.bill = FixedBill.objects.create(
            user=self.user,
            name="Luz y Agua",
            provider="EPCOR",
            total_bill_amount=Decimal("150.00"),
            my_share_percent=Decimal("50.00"),
            due_day=22,
        )
        EmailRule.objects.create(
            user=self.user,
            fixed_bill=self.bill,
            sender_pattern="epcor.com",
            keyword="bill",
        )

    @override_settings(GMAIL_IMAP_USER="", GMAIL_APP_PASSWORD="")
    def test_missing_imap_credentials_raises_clean_error(self):
        with self.assertRaises(GmailIMAPConfigError):
            sync_gmail_bills_for_user(user=self.user)

        with self.assertRaises(CommandError):
            call_command("sync_gmail_bills", username=self.user.username)

    @override_settings(
        GMAIL_IMAP_USER="myhouse@gmail.com",
        GMAIL_APP_PASSWORD="abcd efgh ijkl mnop",
        GEMINI_API_KEY="",
        GOOGLE_SERVICE_ACCOUNT_JSON="",
    )
    @patch("finance.services.gmail_imap_service.imaplib.IMAP4_SSL")
    def test_sync_gmail_bills_command_matches_rules_and_is_idempotent(self, mock_imap_cls):
        epcor_raw = _build_raw_email(
            message_id="<epcor-imap-001@epcor.com>",
            sender="EPCOR <ebilling@epcor.com>",
            subject="Your EPCOR bill is ready",
            body="Total Amount Due: $180.00\nDue Date: 2026-12-22\nhttps://myaccount.epcor.com/pay",
        )
        promo_raw = _build_raw_email(
            message_id="<promo-002@store.com>",
            sender="deals@store.com",
            subject="50% off winter sale!",
            body="Shop now for $19.99",
        )

        mock_conn = MagicMock()
        mock_imap_cls.return_value = mock_conn
        mock_conn.select.return_value = ("OK", [b"2"])
        mock_conn.search.return_value = ("OK", [b"1 2"])

        def fake_fetch(num, _spec):
            if num == b"1":
                return ("OK", [(b"1 (RFC822)", epcor_raw)])
            return ("OK", [(b"2 (RFC822)", promo_raw)])

        mock_conn.fetch.side_effect = fake_fetch

        # First sync: scans 2, matches 1, creates 1 alert
        out1 = StringIO()
        call_command("sync_gmail_bills", username=self.user.username, stdout=out1)
        self.assertIn("Escaneados: 2", out1.getvalue())
        self.assertIn("Coincidencias: 1", out1.getvalue())
        self.assertIn("Nuevas alertas: 1", out1.getvalue())

        alert = BillAlert.objects.get(email_message_id="<epcor-imap-001@epcor.com>")
        self.assertEqual(alert.fixed_bill, self.bill)
        self.assertEqual(alert.detected_total_amount, Decimal("180.00"))
        self.assertEqual(alert.detected_my_share_amount, Decimal("90.00"))

        # Second sync on same inbox: strict idempotency -> 0 new alerts, 1 duplicate skipped
        out2 = StringIO()
        call_command("sync_gmail_bills", username=self.user.username, stdout=out2)
        self.assertIn("Nuevas alertas: 0", out2.getvalue())
        self.assertIn("Duplicados omitidos: 1", out2.getvalue())
        self.assertEqual(BillAlert.objects.count(), 1)


class IngestAndSimulateAPITests(APITestCase):
    """Test POST /api/bills/ingest-email/ and POST /api/bills/simulate/."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="api_user",
            email="api@casaflow.dev",
            password="StrongPassword2026!",
        )
        self.bill = FixedBill.objects.create(
            user=self.user,
            name="Luz Depa",
            provider="EPCOR",
            total_bill_amount=Decimal("140.00"),
            my_share_percent=Decimal("50.00"),
            due_day=20,
        )
        EmailRule.objects.create(
            user=self.user,
            fixed_bill=self.bill,
            sender_pattern="epcor.com",
            keyword="epcor",
        )

    @override_settings(BILL_INGEST_API_KEY="")
    def test_ingest_email_returns_503_if_server_key_unset(self):
        res = self.client.post("/api/bills/ingest-email/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

    @override_settings(
        BILL_INGEST_API_KEY="super-secret-ingest-key",
        GEMINI_API_KEY="",
        GOOGLE_SERVICE_ACCOUNT_JSON="",
    )
    def test_ingest_email_api_key_auth_and_idempotency(self):
        payload = {
            "email_message_id": "<n8n-epcor-2026-12@epcor.com>",
            "sender": "ebilling@epcor.com",
            "subject": "EPCOR Monthly Bill",
            "body": "Amount Due: $210.00. Due Date: 2026-12-24. https://myaccount.epcor.com/pay",
            "username": self.user.username,
        }

        # Missing or wrong X-API-Key rejected with 401
        res_no_key = self.client.post("/api/bills/ingest-email/", payload, format="json")
        self.assertEqual(res_no_key.status_code, status.HTTP_401_UNAUTHORIZED)

        res_bad_key = self.client.post(
            "/api/bills/ingest-email/",
            payload,
            format="json",
            HTTP_X_API_KEY="wrong-key",
        )
        self.assertEqual(res_bad_key.status_code, status.HTTP_401_UNAUTHORIZED)

        # Valid X-API-Key creates BillAlert
        res_ok = self.client.post(
            "/api/bills/ingest-email/",
            payload,
            format="json",
            HTTP_X_API_KEY="super-secret-ingest-key",
        )
        self.assertEqual(res_ok.status_code, status.HTTP_201_CREATED)
        self.assertTrue(res_ok.data["created"])
        self.assertEqual(res_ok.data["parser_used"], "regex")
        self.assertEqual(res_ok.data["alert"]["fixed_bill"], self.bill.id)
        self.assertEqual(res_ok.data["alert"]["detected_total_amount"], "210.00")
        self.assertEqual(res_ok.data["alert"]["detected_my_share_amount"], "105.00")

        # Duplicate webhook delivery returns 200 with created=False (strict idempotency)
        res_dup = self.client.post(
            "/api/bills/ingest-email/",
            payload,
            format="json",
            HTTP_X_API_KEY="super-secret-ingest-key",
        )
        self.assertEqual(res_dup.status_code, status.HTTP_200_OK)
        self.assertFalse(res_dup.data["created"])
        self.assertEqual(res_dup.data["parser_used"], "cached")
        self.assertEqual(
            BillAlert.objects.filter(
                email_message_id="<n8n-epcor-2026-12@epcor.com>"
            ).count(),
            1,
        )

    @override_settings(GEMINI_API_KEY="", GOOGLE_SERVICE_ACCOUNT_JSON="")
    def test_simulate_bill_endpoint_and_mark_paid_calendar_hook(self):
        # Requires JWT authentication
        unauth = self.client.post("/api/bills/simulate/", {}, format="json")
        self.assertEqual(unauth.status_code, status.HTTP_401_UNAUTHORIZED)

        token = str(RefreshToken.for_user(self.user).access_token)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

        # 1-click simulation linked to user's shared EPCOR bill
        sim_res = self.client.post(
            "/api/bills/simulate/",
            {"fixed_bill_id": self.bill.id, "total_amount": "172.50"},
            format="json",
        )
        self.assertEqual(sim_res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(sim_res.data["created"])
        self.assertEqual(sim_res.data["alert"]["fixed_bill"], self.bill.id)
        self.assertEqual(sim_res.data["alert"]["detected_total_amount"], "172.50")
        self.assertEqual(sim_res.data["alert"]["detected_my_share_amount"], "86.25")
        self.assertIn("simulated_email", sim_res.data)

        # Assign a calendar_event_id and verify mark-paid calls mark_calendar_event_paid
        alert = BillAlert.objects.get(pk=sim_res.data["alert"]["id"])
        alert.calendar_event_id = "gcal-sim-evt-1"
        alert.save(update_fields=["calendar_event_id"])

        with patch(
            "finance.services.calendar_service.mark_calendar_event_paid"
        ) as mock_mark_cal:
            pay_res = self.client.post(f"/api/fixed-bills/{self.bill.id}/mark-paid/")
            self.assertEqual(pay_res.status_code, status.HTTP_200_OK)
            mock_mark_cal.assert_called_once()
            called_alert = mock_mark_cal.call_args.args[0]
            self.assertEqual(called_alert.pk, alert.pk)

    @override_settings(
        GMAIL_IMAP_USER="",
        GMAIL_APP_PASSWORD="",
        GEMINI_API_KEY="",
        GOOGLE_SERVICE_ACCOUNT_JSON="",
        BILL_INGEST_API_KEY="",
    )
    def test_integrations_status_sync_and_calendar_test_endpoints(self):
        token = str(RefreshToken.for_user(self.user).access_token)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

        status_res = self.client.get("/api/integrations/status/")
        self.assertEqual(status_res.status_code, status.HTTP_200_OK)
        self.assertFalse(status_res.data["gmail_imap"]["configured"])
        self.assertFalse(status_res.data["gemini"]["configured"])
        self.assertFalse(status_res.data["google_calendar"]["configured"])
        self.assertEqual(status_res.data["gmail_imap"]["active_rules_count"], 1)

        # Unconfigured sync-gmail returns clean 400 with Spanish guidance
        sync_res = self.client.post("/api/integrations/sync-gmail/", {}, format="json")
        self.assertEqual(sync_res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(sync_res.data["configured"])

        # Unconfigured test-calendar returns 200 with ok=False
        cal_res = self.client.post("/api/integrations/test-calendar/", {}, format="json")
        self.assertEqual(cal_res.status_code, status.HTTP_200_OK)
        self.assertFalse(cal_res.data["ok"])
        self.assertFalse(cal_res.data["configured"])

        # Never leaks secrets even when configured
        with override_settings(
            GMAIL_IMAP_USER="tomas.casaflow@gmail.com",
            GMAIL_APP_PASSWORD="secret-app-password",
            GEMINI_API_KEY="secret-gemini-key",
        ):
            masked_res = self.client.get("/api/integrations/status/")
            self.assertEqual(masked_res.status_code, status.HTTP_200_OK)
            self.assertTrue(masked_res.data["gmail_imap"]["configured"])
            self.assertIn("@gmail.com", masked_res.data["gmail_imap"]["user_masked"])
            self.assertNotIn("secret-app-password", str(masked_res.data))
            self.assertNotIn("secret-gemini-key", str(masked_res.data))

"""API URL routing for the finance app."""

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from finance.views import (
    BillAlertViewSet,
    DashboardHistoryView,
    DashboardSummaryView,
    EmailRuleViewSet,
    FixedBillViewSet,
    IncomeSourceViewSet,
    IngestEmailBillView,
    IntegrationsStatusView,
    SimulateBillArrivalView,
    SyncGmailNowView,
    TestGoogleCalendarView,
    VariableCategoryViewSet,
    VariableExpenseViewSet,
)

router = DefaultRouter()
router.register("incomes", IncomeSourceViewSet, basename="income-source")
router.register("fixed-bills", FixedBillViewSet, basename="fixed-bill")
router.register(
    "variable-categories", VariableCategoryViewSet, basename="variable-category"
)
router.register(
    "variable-expenses", VariableExpenseViewSet, basename="variable-expense"
)
router.register("email-rules", EmailRuleViewSet, basename="email-rule")
router.register("bill-alerts", BillAlertViewSet, basename="bill-alert")

urlpatterns = [
    path("dashboard/summary/", DashboardSummaryView.as_view(), name="dashboard-summary"),
    path("dashboard/history/", DashboardHistoryView.as_view(), name="dashboard-history"),
    path("bills/ingest-email/", IngestEmailBillView.as_view(), name="bills-ingest-email"),
    path("bills/simulate/", SimulateBillArrivalView.as_view(), name="bills-simulate"),
    path("integrations/status/", IntegrationsStatusView.as_view(), name="integrations-status"),
    path("integrations/sync-gmail/", SyncGmailNowView.as_view(), name="integrations-sync-gmail"),
    path("integrations/test-calendar/", TestGoogleCalendarView.as_view(), name="integrations-test-calendar"),
    path("", include(router.urls)),
]

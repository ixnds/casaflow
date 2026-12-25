from django.contrib import admin

from .models import (
    BillAlert,
    EmailRule,
    FixedBill,
    FixedBillPayment,
    IncomeSource,
    VariableCategory,
    VariableExpense,
)


@admin.register(IncomeSource)
class IncomeSourceAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "user",
        "income_type",
        "monthly_gross_amount",
        "monthly_net_amount",
        "is_active",
    )
    list_filter = ("income_type", "is_active")
    search_fields = ("name", "user__username")


@admin.register(FixedBill)
class FixedBillAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "provider",
        "user",
        "category",
        "total_bill_amount",
        "my_share_percent",
        "my_share_amount",
        "due_day",
        "current_month_status",
        "is_active",
    )
    list_filter = ("category", "current_month_status", "is_active")
    search_fields = ("name", "provider", "user__username")


@admin.register(FixedBillPayment)
class FixedBillPaymentAdmin(admin.ModelAdmin):
    list_display = ("fixed_bill", "user", "billing_month", "amount_paid", "paid_at")
    list_filter = ("billing_month",)
    search_fields = ("fixed_bill__name", "user__username")


@admin.register(VariableCategory)
class VariableCategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "user", "tag", "monthly_limit", "is_active")
    list_filter = ("tag", "is_active")
    search_fields = ("name", "user__username")


@admin.register(VariableExpense)
class VariableExpenseAdmin(admin.ModelAdmin):
    list_display = ("description", "category", "user", "amount", "date")
    list_filter = ("category", "date")
    search_fields = ("description", "notes", "user__username")


@admin.register(EmailRule)
class EmailRuleAdmin(admin.ModelAdmin):
    list_display = ("fixed_bill", "user", "sender_pattern", "keyword", "is_active")
    list_filter = ("is_active",)
    search_fields = ("sender_pattern", "keyword", "fixed_bill__name")


@admin.register(BillAlert)
class BillAlertAdmin(admin.ModelAdmin):
    list_display = (
        "email_message_id",
        "user",
        "fixed_bill",
        "detected_provider",
        "detected_total_amount",
        "detected_due_date",
        "status",
    )
    list_filter = ("status",)
    search_fields = ("email_message_id", "raw_subject", "detected_provider")

"""
Django management command to synchronize incoming bills via Gmail IMAP.

Usage:
    python manage.py sync_gmail_bills
    python manage.py sync_gmail_bills --username tomas --days 30 --limit 100
"""

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from finance.models import EmailRule
from finance.services.gmail_imap_service import (
    GmailIMAPConfigError,
    sync_gmail_bills_for_user,
)

User = get_user_model()


class Command(BaseCommand):
    help = "Sincroniza correos de facturas entrantes desde Gmail IMAP usando EmailRules activas."

    def add_arguments(self, parser):
        parser.add_argument(
            "--username",
            type=str,
            default="",
            help="Nombre de usuario específico a sincronizar (si se omite, sincroniza todos con reglas activas).",
        )
        parser.add_argument(
            "--days",
            type=int,
            default=14,
            help="Cantidad de días hacia atrás a escanear en Gmail (default: 14).",
        )
        parser.add_argument(
            "--limit",
            type=int,
            default=50,
            help="Máximo de correos recientes a analizar (default: 50).",
        )
        parser.add_argument(
            "--unseen-only",
            action="store_true",
            help="Escanear únicamente correos no leídos.",
        )

    def handle(self, *args, **options):
        username = (options["username"] or "").strip()
        days = options["days"]
        limit = options["limit"]
        unseen_only = options["unseen_only"]

        if username:
            users = list(User.objects.filter(username=username))
            if not users:
                raise CommandError(f"No se encontró el usuario '{username}'.")
        else:
            user_ids = (
                EmailRule.objects.filter(is_active=True)
                .values_list("user_id", flat=True)
                .distinct()
            )
            users = list(User.objects.filter(id__in=user_ids))

        if not users:
            self.stdout.write(
                self.style.WARNING(
                    "No hay usuarios con EmailRules activas para sincronizar."
                )
            )
            return

        for user in users:
            try:
                summary = sync_gmail_bills_for_user(
                    user=user,
                    days_back=days,
                    limit=limit,
                    unseen_only=unseen_only,
                )
            except GmailIMAPConfigError as exc:
                raise CommandError(str(exc)) from exc

            self.stdout.write(
                self.style.SUCCESS(
                    f"[{user.username}] Escaneados: {summary.scanned} | "
                    f"Coincidencias: {summary.matched} | "
                    f"Nuevas alertas: {summary.created} | "
                    f"Duplicados omitidos: {summary.skipped_duplicates} | "
                    f"Errores: {len(summary.errors)}"
                )
            )

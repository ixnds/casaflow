#!/usr/bin/env bash
set -euo pipefail

echo "[CasaFlow] Applying database migrations..."
python manage.py migrate --noinput

echo "[CasaFlow] Starting Gunicorn on port ${PORT:-8000}..."
exec gunicorn config.wsgi:application \
  --bind "0.0.0.0:${PORT:-8000}" \
  --workers "${WEB_CONCURRENCY:-2}" \
  --threads 4 \
  --timeout 120 \
  --access-logfile - \
  --error-logfile -

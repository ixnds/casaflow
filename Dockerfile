# ============================================================
# CasaFlow Unified Production Dockerfile (Multi-Stage)
# Stage 1: Build React + Vite + PWA bundle (frontend/dist)
# Stage 2: Python 3.12 + Django + DRF + WhiteNoise + Gunicorn
# ============================================================

# ---------- Stage 1: Frontend Build ----------
FROM node:22-alpine AS frontend-builder

WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# ---------- Stage 2: Python Backend Runtime ----------
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DJANGO_DEBUG=False

WORKDIR /app/backend

# Install Python dependencies
COPY backend/requirements.txt ./
RUN pip install --upgrade pip && pip install -r requirements.txt

# Copy backend source
COPY backend/ ./

# Copy compiled Vite SPA build into /app/frontend/dist (picked up by WhiteNoise & Django)
COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist

# Ensure entrypoint uses Unix line endings and is executable
RUN sed -i 's/\r$//' /app/backend/start.sh && chmod +x /app/backend/start.sh

# Pre-collect Django static assets (Admin CSS/JS) for WhiteNoise
RUN DJANGO_SECRET_KEY=build-time-placeholder \
    DJANGO_DEBUG=False \
    python manage.py collectstatic --noinput

# Run as non-root user for container security
RUN useradd --create-home --shell /bin/bash appuser && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

CMD ["/app/backend/start.sh"]

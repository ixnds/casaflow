# DepFlow

PWA de control financiero personal y gestión de departamento con aritmética exacta en `Decimal`, evolución histórica 6M/12M, modo compartido para roommates, detección automática de bills desde Gmail IMAP (parser **Gemini IA + fallback Regex**) y recordatorios en **Google Calendar**.

## Arquitectura (Monorepo Unificada)
- **`/backend`**: Django 5 + Django REST Framework + SimpleJWT + WhiteNoise + PostgreSQL (`DATABASE_URL` en Railway / SQLite en local).
- **`/frontend`**: React 18 + Vite + Tailwind CSS + Framer Motion + Lucide Icons + `vite-plugin-pwa`.
- **Producción**: Un solo servicio Docker en Railway donde Django + WhiteNoise sirven tanto `/api/*` como `frontend/dist` (cero CORS, menor costo).

## Desarrollo Local

### 1. Backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8000
```

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```

Abre `http://127.0.0.1:5173`.

### 3. Tests
```powershell
cd backend
.\.venv\Scripts\python.exe manage.py test finance -v 2
```

## Variables de Entorno (`.env` / Railway)
Copia `.env.example` a `.env` para desarrollo local, o configúralas en el panel **Variables** de Railway:

| Variable | Propósito |
|---|---|
| `DJANGO_SECRET_KEY` | Clave secreta única de producción |
| `DJANGO_DEBUG` | `False` en producción |
| `DATABASE_URL` | Inyectada por el servicio PostgreSQL en Railway |
| `BILL_INGEST_API_KEY` | Header `X-API-Key` para `POST /api/bills/ingest-email/` |
| `GMAIL_IMAP_USER` / `GMAIL_APP_PASSWORD` | Lectura IMAP con App Password (sin caducar cada 7 días) |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Extracción JSON estructurada (default `gemini-4-hydrogen`, fallback Regex) |
| `GOOGLE_SERVICE_ACCOUNT_JSON` / `GOOGLE_CALENDAR_ID` | Recordatorios automáticos y `[PAGADO]` en Google Calendar |

## Sincronización Gmail IMAP
Desde la pantalla **Conexiones** de la app, o por CLI / Cron en Railway:
```bash
python manage.py sync_gmail_bills --days 14 --limit 50
```

## Despliegue en Railway (Docker Multi-Stage)
El proyecto incluye `Dockerfile` y `railway.json`:
1. Crea un repositorio en GitHub y haz push de este proyecto.
2. En el proyecto **casaflow** de Railway, conecta tu repo de GitHub al servicio `casaflow-app`.
3. Railway detectará `Dockerfile` + `railway.json`, compilará React/Vite, correrá migraciones, servirá la PWA con WhiteNoise y expondrá `/api/health/`.

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Copy,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Webhook,
  AlertCircle,
} from "lucide-react";
import { api } from "../../lib/api";
import { useToast } from "../../context/ToastContext";

const ENV_SNIPPET = `# --- Gmail IMAP (sin vencimiento de 7 días) ---
GMAIL_IMAP_HOST=imap.gmail.com
GMAIL_IMAP_USER=tu_correo@gmail.com
GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx
GMAIL_IMAP_MAILBOX=INBOX

# --- Gemini API (opcional: si está vacío usa Regex automático) ---
GEMINI_API_KEY=tu_api_key_de_gemini
GEMINI_MODEL=gemini-4-hydrogen

# --- Google Calendar (Service Account) ---
GOOGLE_SERVICE_ACCOUNT_JSON={"type":"service_account",...}
GOOGLE_CALENDAR_ID=primary

# --- Webhook externo opcional (n8n / Make) ---
BILL_INGEST_API_KEY=una-clave-larga-secreta`;

function StatusPill({ configured, activeLabel = "Conectado", inactiveLabel = "Sin configurar" }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
        configured
          ? "border-[#e86a33]/30 bg-[#e86a33]/15 text-[#e86a33]"
          : "border-[#f59e0b]/30 bg-[#f59e0b]/12 text-[#fbbf24]"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          configured ? "bg-[#e86a33]" : "bg-[#f59e0b]"
        }`}
      />
      {configured ? activeLabel : inactiveLabel}
    </span>
  );
}

export default function IntegrationsView({ onNavigate, onRefreshAll }) {
  const { pushToast } = useToast();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [testingCal, setTestingCal] = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  const [calResult, setCalResult] = useState(null);
  const [openGuide, setOpenGuide] = useState("gmail");
  const [copied, setCopied] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getIntegrationsStatus();
      setStatus(data);
    } catch (err) {
      pushToast(err.message || "No se pudo consultar el estado de conexiones.", "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleSyncGmail = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const res = await api.syncGmailNow({ days: 14, limit: 50 });
      setSyncResult(res);
      pushToast(
        `Gmail sincronizado: ${res.created} nueva(s) alerta(s), ${res.skipped_duplicates} duplicado(s) omitido(s).`,
        "success"
      );
      await loadStatus();
      if (onRefreshAll) await onRefreshAll();
    } catch (err) {
      setSyncResult({ ok: false, detail: err.message });
      pushToast(err.message || "Configura Gmail primero para sincronizar.", "warning", 5000);
    } finally {
      setSyncing(false);
    }
  };

  const handleTestCalendar = async () => {
    setTestingCal(true);
    setCalResult(null);
    try {
      const res = await api.testGoogleCalendar();
      setCalResult(res);
      pushToast(
        res.detail,
        res.ok ? "success" : "warning",
        4500
      );
    } catch (err) {
      setCalResult({ ok: false, detail: err.message });
      pushToast(err.message || "No se pudo probar Google Calendar.", "error");
    } finally {
      setTestingCal(false);
    }
  };

  const handleCopyEnv = async () => {
    try {
      await navigator.clipboard.writeText(ENV_SNIPPET);
      setCopied(true);
      pushToast("Plantilla .env copiada al portapapeles.", "success");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast("No se pudo copiar automáticamente. Selecciona el texto manualmente.", "warning");
    }
  };

  const gmail = status?.gmail_imap || {};
  const gemini = status?.gemini || {};
  const gcal = status?.google_calendar || {};
  const webhook = status?.webhook_ingest || {};
  const workspace = status?.workspace || {};

  const flowSteps = [
    {
      label: "1. Sueldo y Depa",
      detail: `${workspace.active_incomes_count || 0} ingreso(s) · ${workspace.active_bills_count || 0} gasto(s) fijo(s)`,
      done: (workspace.active_incomes_count || 0) > 0 && (workspace.active_bills_count || 0) > 0,
      tab: (workspace.active_incomes_count || 0) === 0 ? "incomes" : "fixed-bills",
    },
    {
      label: "2. Reglas Correo",
      detail: `${workspace.active_rules_count || 0} regla(s) activa(s)`,
      done: (workspace.active_rules_count || 0) > 0,
      tab: "rules",
    },
    {
      label: "3. Gmail + Parser",
      detail: gmail.configured
        ? gemini.configured
          ? "IMAP + Gemini IA"
          : "IMAP + Regex"
        : "Pendiente .env",
      done: Boolean(gmail.configured),
      tab: null,
    },
    {
      label: "4. Google Calendar",
      detail: gcal.configured ? "Recordatorios activos" : "Fallback local limpio",
      done: Boolean(gcal.configured),
      tab: null,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header + Visual Workflow Pipeline */}
      <div className="glass-card rounded-3xl p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <span className="text-xs font-medium uppercase tracking-[0.12em] text-zinc-400">
              Centro de Automatización
            </span>
            <h2 className="mt-1 text-xl font-semibold text-zinc-50">
              Conexiones: Gmail, Gemini y Google Calendar
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-400">
              Aquí ves en tiempo real qué servicios están conectados y cómo fluye
              cada factura desde tu correo hasta tu calendario. Mientras no pongas
              credenciales en <code className="rounded bg-white/[0.07] px-1.5 py-0.5 text-zinc-200">.env</code>, la app funciona al 100% con el parser Regex y el simulador.
            </p>
          </div>
          <button
            type="button"
            onClick={loadStatus}
            disabled={loading}
            className="btn-ghost shrink-0 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Actualizar estado
          </button>
        </div>

        {/* 4-step Visual Pipeline */}
        <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {flowSteps.map((step) => {
            const clickable = Boolean(step.tab);
            const Comp = clickable ? "button" : "div";
            return (
              <Comp
                key={step.label}
                type={clickable ? "button" : undefined}
                onClick={clickable ? () => onNavigate(step.tab) : undefined}
                className={`flex items-center justify-between gap-2 rounded-2xl border p-3.5 text-left transition ${
                  step.done
                    ? "border-[#e86a33]/25 bg-[#e86a33]/[0.06]"
                    : "border-white/[0.08] bg-white/[0.02]"
                } ${clickable ? "hover:border-[#e86a33]/45" : ""}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {step.done ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#e86a33]" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#f59e0b]" />
                    )}
                    <p className="truncate text-xs font-semibold text-zinc-100">
                      {step.label}
                    </p>
                  </div>
                  <p className="mt-1 truncate text-[11px] text-zinc-400">
                    {step.detail}
                  </p>
                </div>
                {clickable && (
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                )}
              </Comp>
            );
          })}
        </div>
      </div>

      {/* Live Service Cards Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Gmail IMAP Card */}
        <motion.div layout className="glass-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#f59e0b]/12 text-[#f59e0b]">
                <Mail className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Gmail IMAP
                </h3>
                <p className="text-xs text-zinc-400">
                  {gmail.configured
                    ? `Conectado como ${gmail.user_masked}`
                    : "Lee facturas con App Password (sin caducar cada 7 días)"}
                </p>
              </div>
            </div>
            <StatusPill configured={gmail.configured} />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-white/[0.03] px-3 py-2">
              <span className="text-zinc-500">Servidor / Buzón</span>
              <p className="mt-0.5 font-medium text-zinc-200">
                {gmail.host || "imap.gmail.com"} · {gmail.mailbox || "INBOX"}
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.03] px-3 py-2">
              <span className="text-zinc-500">Reglas activas</span>
              <p className="mt-0.5 font-medium text-zinc-200">
                {gmail.active_rules_count || 0} regla(s)
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleSyncGmail}
              disabled={syncing}
              className="btn-primary py-2 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Escaneando Gmail..." : "Sincronizar Gmail ahora"}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("rules")}
              className="btn-ghost py-2 text-xs"
            >
              Gestionar reglas
            </button>
          </div>

          {syncResult && (
            <div
              className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                syncResult.ok
                  ? "border-[#e86a33]/25 bg-[#e86a33]/[0.07] text-[#fcd6bc]"
                  : "border-[#f59e0b]/25 bg-[#f59e0b]/[0.07] text-[#fde68a]"
              }`}
            >
              {syncResult.ok ? (
                <span>
                  Escaneados: <strong>{syncResult.scanned}</strong> · Coincidencias:{" "}
                  <strong>{syncResult.matched}</strong> · Nuevas alertas:{" "}
                  <strong>{syncResult.created}</strong> · Duplicados omitidos:{" "}
                  <strong>{syncResult.skipped_duplicates}</strong>
                </span>
              ) : (
                syncResult.detail
              )}
            </div>
          )}
        </motion.div>

        {/* Google Calendar Card */}
        <motion.div layout className="glass-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#e86a33]/12 text-[#e86a33]">
                <Calendar className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Google Calendar
                </h3>
                <p className="text-xs text-zinc-400">
                  Crea recordatorios (3 días antes y el mismo día) y marca [PAGADO].
                </p>
              </div>
            </div>
            <StatusPill configured={gcal.configured} />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-white/[0.03] px-3 py-2">
              <span className="text-zinc-500">Calendar ID</span>
              <p className="mt-0.5 truncate font-medium text-zinc-200">
                {gcal.calendar_id || "primary"}
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.03] px-3 py-2">
              <span className="text-zinc-500">Eventos sincronizados</span>
              <p className="mt-0.5 font-medium text-zinc-200">
                {gcal.synced_events_count || 0} evento(s)
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleTestCalendar}
              disabled={testingCal}
              className="btn-primary py-2 text-xs"
            >
              <Calendar className={`h-3.5 w-3.5 ${testingCal ? "animate-pulse" : ""}`} />
              {testingCal ? "Probando..." : "Probar conexión"}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("alerts")}
              className="btn-ghost py-2 text-xs"
            >
              Ver avisos
            </button>
          </div>

          {calResult && (
            <div
              className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                calResult.ok
                  ? "border-[#e86a33]/25 bg-[#e86a33]/[0.07] text-[#fcd6bc]"
                  : "border-[#f59e0b]/25 bg-[#f59e0b]/[0.07] text-[#fde68a]"
              }`}
            >
              {calResult.detail}
            </div>
          )}
        </motion.div>

        {/* Gemini IA Parser Card */}
        <div className="glass-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] text-zinc-100">
                <Sparkles className="h-5 w-5 text-[#e86a33]" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Parser Inteligente (Gemini + Regex)
                </h3>
                <p className="text-xs text-zinc-400">
                  Extrae proveedor, monto exacto, fecha límite y URL de pago.
                </p>
              </div>
            </div>
            <StatusPill
              configured={gemini.configured}
              activeLabel="Gemini IA activo"
              inactiveLabel="Fallback Regex"
            />
          </div>
          <p className="mt-4 rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-xs text-zinc-300">
            Modelo configurado:{" "}
            <code className="text-[#e86a33]">{gemini.model || "gemini-4-hydrogen"}</code>.
            {gemini.configured
              ? " Si la API falla en algún correo, Regex entra automáticamente."
              : " Mientras no configures GEMINI_API_KEY, el parser Regex procesa los correos sin errores."}
          </p>
        </div>

        {/* Webhook n8n Card */}
        <div className="glass-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] text-zinc-100">
                <Webhook className="h-5 w-5 text-zinc-200" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Webhook Externo (n8n / Make)
                </h3>
                <p className="text-xs text-zinc-400">
                  Alternativa a IMAP para enviar correos por HTTP en tiempo real.
                </p>
              </div>
            </div>
            <StatusPill configured={webhook.configured} />
          </div>
          <p className="mt-4 rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-xs text-zinc-300">
            Endpoint:{" "}
            <code className="text-zinc-100">
              POST {webhook.endpoint || "/api/bills/ingest-email/"}
            </code>{" "}
            con header <code className="text-[#e86a33]">X-API-Key</code>.
          </p>
        </div>
      </div>

      {/* Step-by-Step Setup Guides */}
      <div className="glass-card rounded-3xl p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-zinc-50">
              Guía paso a paso para conectar tus cuentas
            </h3>
            <p className="text-xs text-zinc-400">
              Se configura una sola vez en el archivo{" "}
              <code className="text-zinc-200">casaflow/.env</code> (copiado desde{" "}
              <code className="text-zinc-200">.env.example</code>).
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyEnv}
            className="btn-ghost py-2 text-xs"
          >
            <Copy className="h-3.5 w-3.5" />
            {copied ? "Copiado" : "Copiar plantilla .env"}
          </button>
        </div>

        <div className="space-y-2.5">
          <AccordionGuide
            id="gmail"
            openId={openGuide}
            onToggle={setOpenGuide}
            title="1. Conectar Gmail con App Password (5 minutos)"
          >
            <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-zinc-300">
              <li>
                Activa la <strong>Verificación en 2 pasos</strong> en tu cuenta de
                Google (<span className="text-zinc-400">myaccount.google.com/security</span>).
              </li>
              <li>
                Ve a <strong>Contraseñas de aplicaciones</strong> (App Passwords) y
                crea una llamada <code className="text-[#e86a33]">DepFlow</code>.
              </li>
              <li>
                Copia la clave de 16 letras y pégala en{" "}
                <code className="text-[#e86a33]">GMAIL_APP_PASSWORD</code> junto con
                tu correo en <code className="text-[#e86a33]">GMAIL_IMAP_USER</code>.
              </li>
              <li>
                Reinicia el backend y pulsa <strong>Sincronizar Gmail ahora</strong>{" "}
                arriba (o corre <code className="text-zinc-200">python manage.py sync_gmail_bills</code>).
              </li>
            </ol>
          </AccordionGuide>

          <AccordionGuide
            id="calendar"
            openId={openGuide}
            onToggle={setOpenGuide}
            title="2. Conectar Google Calendar (Service Account)"
          >
            <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-zinc-300">
              <li>
                En Google Cloud Console, crea un proyecto y habilita{" "}
                <strong>Google Calendar API</strong>.
              </li>
              <li>
                Crea una <strong>Service Account</strong>, genera una llave en
                formato JSON y copia el <code className="text-zinc-200">client_email</code>.
              </li>
              <li>
                En tu Google Calendar, abre <strong>Configuración y uso compartido</strong>{" "}
                y comparte el calendario con ese <code className="text-zinc-200">client_email</code>{" "}
                con permiso <em>Hacer cambios en eventos</em>.
              </li>
              <li>
                Pega el JSON en una sola línea en{" "}
                <code className="text-[#e86a33]">GOOGLE_SERVICE_ACCOUNT_JSON</code>{" "}
                y el ID del calendario en{" "}
                <code className="text-[#e86a33]">GOOGLE_CALENDAR_ID</code> (o{" "}
                <code className="text-zinc-200">primary</code> si compartiste un calendario secundario).
              </li>
            </ol>
          </AccordionGuide>

          <AccordionGuide
            id="env"
            openId={openGuide}
            onToggle={setOpenGuide}
            title="3. Ver plantilla de variables .env"
          >
            <pre className="overflow-x-auto rounded-2xl border border-white/[0.07] bg-black/50 p-4 text-[11px] leading-relaxed text-zinc-300">
              {ENV_SNIPPET}
            </pre>
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-zinc-500">
              <ShieldCheck className="h-3.5 w-3.5 text-[#e86a33]" />
              El archivo .env está en .gitignore: tus claves nunca se suben a GitHub ni
              se exponen en el frontend.
            </p>
          </AccordionGuide>

          <AccordionGuide
            id="cron"
            openId={openGuide}
            onToggle={setOpenGuide}
            title="4. Automatizar escaneo cada 6 horas (Railway Cron)"
          >
            <p className="text-xs leading-relaxed text-zinc-300">
              En tu proyecto de Railway puedes crear un servicio Cron apuntando al
              mismo repositorio con estas opciones:
            </p>
            <pre className="mt-2.5 overflow-x-auto rounded-2xl border border-white/[0.07] bg-black/50 p-3.5 text-[11px] text-[#e86a33]">
{`Schedule: 0 */6 * * *
Start Command: python manage.py sync_gmail_bills --days 14 --limit 50`}
            </pre>
            <p className="mt-2 text-[11px] text-zinc-500">
              Gracias a la idempotencia por email_message_id, correrlo cada 6 horas
              nunca duplica avisos ni eventos en Calendar.
            </p>
          </AccordionGuide>
        </div>
      </div>
    </div>
  );
}

function AccordionGuide({ id, openId, onToggle, title, children }) {
  const isOpen = openId === id;
  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02]">
      <button
        type="button"
        onClick={() => onToggle(isOpen ? null : id)}
        className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-zinc-100 transition hover:bg-white/[0.03]"
      >
        <span>{title}</span>
        <ChevronDown
          className={`h-4 w-4 text-zinc-400 transition-transform ${
            isOpen ? "rotate-180 text-[#e86a33]" : ""
          }`}
        />
      </button>
      {isOpen && <div className="border-t border-white/[0.06] px-4 py-3.5">{children}</div>}
    </div>
  );
}

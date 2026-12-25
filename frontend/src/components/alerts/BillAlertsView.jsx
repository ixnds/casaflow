import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Mail,
  Sparkles,
  X,
} from "lucide-react";
import SlideOverDrawer from "../ui/SlideOverDrawer";
import { api } from "../../lib/api";
import { formatMoney, formatShortDate } from "../../lib/format";
import { useToast } from "../../context/ToastContext";

const STATUS_BADGES = {
  unread: {
    label: "Nuevo",
    className: "bg-[#f59e0b]/15 text-[#f59e0b] border-[#f59e0b]/30",
  },
  confirmed: {
    label: "Confirmado",
    className: "bg-white/[0.08] text-zinc-200 border-white/15",
  },
  paid: {
    label: "Pagado",
    className: "bg-[#e86a33]/15 text-[#e86a33] border-[#e86a33]/30",
  },
  dismissed: {
    label: "Descartado",
    className: "bg-white/[0.04] text-zinc-500 border-white/[0.08]",
  },
};

export default function BillAlertsView({
  alerts = [],
  bills = [],
  onRefresh,
  onSimulateBill,
  simulating,
}) {
  const { pushToast } = useToast();
  const [filter, setFilter] = useState("active");
  const [busyId, setBusyId] = useState(null);
  const [editingAlert, setEditingAlert] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    fixed_bill: "",
    detected_total_amount: "",
    detected_due_date: "",
    detected_payment_url: "",
  });

  const openEditAlert = (alert) => {
    setEditingAlert(alert);
    setEditForm({
      fixed_bill: alert.fixed_bill ? String(alert.fixed_bill) : "",
      detected_total_amount: alert.detected_total_amount || "",
      detected_due_date: alert.detected_due_date || "",
      detected_payment_url: alert.detected_payment_url || "",
    });
  };

  const handleSaveAlert = async (e) => {
    e.preventDefault();
    if (!editingAlert) return;
    setSavingEdit(true);
    try {
      await api.updateBillAlert(editingAlert.id, {
        fixed_bill: editForm.fixed_bill ? Number(editForm.fixed_bill) : null,
        detected_total_amount: editForm.detected_total_amount || null,
        detected_due_date: editForm.detected_due_date || null,
        detected_payment_url: editForm.detected_payment_url.trim(),
      });
      pushToast("Fecha y datos del aviso actualizados.", "success");
      setEditingAlert(null);
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "No se pudo actualizar el aviso.", "error");
    } finally {
      setSavingEdit(false);
    }
  };

  const filtered = useMemo(() => {
    if (filter === "active") {
      return alerts.filter((a) => a.status === "unread" || a.status === "confirmed");
    }
    if (filter === "all") return alerts;
    return alerts.filter((a) => a.status === filter);
  }, [alerts, filter]);

  const handleAction = async (id, action) => {
    setBusyId(id);
    try {
      if (action === "confirm") {
        await api.confirmBillAlert(id, true);
        pushToast(
          "Alerta confirmada y sincronizada con tu gasto fijo.",
          "success"
        );
      } else if (action === "pay") {
        await api.markBillAlertPaid(id);
        pushToast("Bill marcado como pagado.", "success");
      } else if (action === "dismiss") {
        await api.dismissBillAlert(id);
        pushToast("Aviso descartado.", "info");
      }
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "Error al procesar la alerta.", "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Simulator CTA */}
      <div className="glass-card flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="text-xs font-medium uppercase tracking-[0.12em] text-zinc-400">
            Bandeja Inteligente (Gmail + Gemini / Regex)
          </span>
          <h2 className="mt-1 text-xl font-semibold text-zinc-50">
            Avisos de Bills Entrantes
          </h2>
          <p className="mt-1 text-xs text-zinc-400">
            Idempotencia estricta por correo, cálculo automático de tu parte y
            sincronización con Google Calendar.
          </p>
        </div>
        <button
          type="button"
          onClick={onSimulateBill}
          disabled={simulating}
          className="btn-primary shrink-0"
        >
          <Sparkles className="h-4 w-4" />
          {simulating ? "Simulando correo..." : "Simular llegada de bill"}
        </button>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "active", label: "Activas" },
          { id: "all", label: "Todas" },
          { id: "paid", label: "Pagadas" },
          { id: "dismissed", label: "Descartadas" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
              filter === tab.id
                ? "border-[#e86a33]/40 bg-[#e86a33]/15 text-[#e86a33]"
                : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Alerts List */}
      {filtered.length === 0 ? (
        <div className="glass-card flex flex-col items-center justify-center rounded-3xl px-6 py-14 text-center">
          <Bell className="h-10 w-10 text-zinc-600" />
          <h3 className="mt-3 text-base font-semibold text-zinc-200">
            Bandeja limpia
          </h3>
          <p className="mt-1 max-w-sm text-xs text-zinc-400">
            No hay avisos en esta vista. Usa el botón{" "}
            <strong className="text-zinc-200">Simular llegada de bill</strong> para
            probar el flujo completo en vivo.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <AnimatePresence mode="popLayout">
            {filtered.map((alert) => {
              const badge = STATUS_BADGES[alert.status] || STATUS_BADGES.unread;
              const isOpen =
                alert.status === "unread" || alert.status === "confirmed";
              return (
                <motion.div
                  key={alert.id}
                  layout
                  initial={{ opacity: 0, y: 12, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={{ type: "spring", stiffness: 320, damping: 28 }}
                  className={`glass-card rounded-2xl p-5 ${
                    alert.status === "unread"
                      ? "border-[#f59e0b]/30"
                      : "border-white/[0.08]"
                  }`}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-zinc-100">
                          {alert.detected_provider ||
                            alert.fixed_bill_name ||
                            "Factura entrante"}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {alert.fixed_bill_name && (
                          <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[10px] text-zinc-300">
                            Vinculado a: {alert.fixed_bill_name}
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-zinc-300">
                        <Mail className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                        <span className="truncate">
                          {alert.raw_subject || alert.email_message_id}
                        </span>
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                        <button
                          type="button"
                          onClick={() => openEditAlert(alert)}
                          className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-zinc-200 transition hover:border-[#e86a33]/40 hover:text-[#e86a33]"
                          title="Editar fecha o monto detectado"
                        >
                          <Calendar className="h-3 w-3 text-[#f59e0b]" />
                          {alert.detected_due_date
                            ? `Vence: ${formatShortDate(alert.detected_due_date)}`
                            : "Asignar fecha"}
                        </button>
                        {alert.detected_payment_url && (
                          <a
                            href={alert.detected_payment_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[#e86a33] hover:underline"
                          >
                            Portal de pago
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-start gap-3 sm:items-end">
                      <div className="sm:text-right">
                        <p className="text-[11px] text-zinc-500">Tu parte</p>
                        <p className="text-xl font-bold text-zinc-100 tabular-nums">
                          {alert.detected_my_share_amount !== null
                            ? formatMoney(alert.detected_my_share_amount)
                            : "—"}
                        </p>
                        {alert.detected_total_amount &&
                          alert.detected_my_share_amount !==
                            alert.detected_total_amount && (
                            <p className="text-[11px] text-zinc-500 tabular-nums">
                              Total factura:{" "}
                              {formatMoney(alert.detected_total_amount)}
                            </p>
                          )}
                      </div>

                      {isOpen && (
                        <div className="flex flex-wrap gap-2">
                          {alert.status === "unread" && (
                            <button
                              type="button"
                              disabled={busyId === alert.id}
                              onClick={() => handleAction(alert.id, "confirm")}
                              className="btn-ghost py-1.5 text-xs"
                            >
                              <Check className="h-3.5 w-3.5 text-[#e86a33]" />
                              Confirmar
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === alert.id}
                            onClick={() => handleAction(alert.id, "pay")}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#e86a33] px-3 py-1.5 text-xs font-semibold text-[#0f0d0b] transition hover:bg-[#f28450] disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Marcar pagado
                          </button>
                          <button
                            type="button"
                            disabled={busyId === alert.id}
                            onClick={() => openEditAlert(alert)}
                            className="rounded-xl border border-white/[0.08] p-1.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
                            title="Editar fecha o monto"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === alert.id}
                            onClick={() => handleAction(alert.id, "dismiss")}
                            className="rounded-xl border border-white/[0.08] p-1.5 text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"
                            title="Descartar aviso"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Edit Alert Date / Amount Drawer */}
      <SlideOverDrawer
        open={Boolean(editingAlert)}
        onClose={() => setEditingAlert(null)}
        title="Editar aviso de bill"
        subtitle="Corrige la fecha de vencimiento, monto o gasto fijo vinculado antes de confirmar."
      >
        <form onSubmit={handleSaveAlert} className="space-y-4">
          <div>
            <label className="label-fintech">Fecha de vencimiento</label>
            <input
              type="date"
              value={editForm.detected_due_date}
              onChange={(e) =>
                setEditForm({ ...editForm, detected_due_date: e.target.value })
              }
              className="input-fintech"
            />
          </div>
          <div>
            <label className="label-fintech">Monto total factura ($)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={editForm.detected_total_amount}
              onChange={(e) =>
                setEditForm({ ...editForm, detected_total_amount: e.target.value })
              }
              className="input-fintech tabular-nums"
            />
          </div>
          <div>
            <label className="label-fintech">Vincular a gasto fijo</label>
            <select
              value={editForm.fixed_bill}
              onChange={(e) =>
                setEditForm({ ...editForm, fixed_bill: e.target.value })
              }
              className="input-fintech bg-[#161616]"
            >
              <option value="">Sin vincular</option>
              {bills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} {b.provider ? `(${b.provider})` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-fintech">Portal de pago (URL)</label>
            <input
              type="url"
              value={editForm.detected_payment_url}
              onChange={(e) =>
                setEditForm({ ...editForm, detected_payment_url: e.target.value })
              }
              className="input-fintech"
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setEditingAlert(null)}
              className="btn-ghost flex-1"
            >
              Cancelar
            </button>
            <button type="submit" disabled={savingEdit} className="btn-primary flex-1">
              {savingEdit ? "Guardando..." : "Guardar cambios"}
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </div>
  );
}

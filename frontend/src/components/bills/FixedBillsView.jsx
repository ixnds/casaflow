import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Building2,
  Calendar,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Plus,
  RotateCcw,
  Trash2,
  Users,
} from "lucide-react";
import SlideOverDrawer from "../ui/SlideOverDrawer";
import AnimatedCounter from "../ui/AnimatedCounter";
import { api } from "../../lib/api";
import {
  BILL_CATEGORY_LABELS,
  formatMoney,
  formatShortDate,
  getUrgencyBadge,
  toNumber,
} from "../../lib/format";
import { useToast } from "../../context/ToastContext";

const EMPTY_FORM = {
  name: "",
  provider: "",
  category: "housing",
  total_bill_amount: "",
  my_share_percent: "100.00",
  due_day: "1",
  payment_url: "",
  is_active: true,
};

const BILL_PRESETS = [
  { label: "Arriendo (RentCafe)", name: "Arriendo", provider: "RentCafe", category: "housing", total_bill_amount: "1310.50", due_day: "1", my_share_percent: "100.00" },
  { label: "Luz y Agua (EPCOR)", name: "Luz y Agua", provider: "EPCOR", category: "utilities", total_bill_amount: "358.03", due_day: "24", my_share_percent: "100.00" },
  { label: "Internet (TELUS)", name: "Internet Hogar", provider: "TELUS", category: "internet", total_bill_amount: "184.28", due_day: "13", my_share_percent: "100.00" },
  { label: "Seguro Depa (Apollo)", name: "Seguro Arrendatario", provider: "Apollo", category: "insurance", total_bill_amount: "31.38", due_day: "27", my_share_percent: "100.00" },
  { label: "Seguro de Vehículo", name: "Seguro de Vehículo", provider: "", category: "vehicle_insurance", total_bill_amount: "", due_day: "15", my_share_percent: "100.00" },
  { label: "Plan Celular", name: "Plan Celular", provider: "", category: "phone", total_bill_amount: "", due_day: "15", my_share_percent: "100.00" },
  { label: "Estacionamiento", name: "Estacionamiento", provider: "", category: "parking", total_bill_amount: "", due_day: "1", my_share_percent: "100.00" },
  { label: "Auto / Gasolina", name: "Auto / Gasolina", provider: "", category: "vehicle_payment", total_bill_amount: "", due_day: "15", my_share_percent: "100.00" },
  { label: "Gimnasio / Salud", name: "Gimnasio", provider: "", category: "gym", total_bill_amount: "", due_day: "1", my_share_percent: "100.00" },
  { label: "Suscripciones", name: "Suscripciones", provider: "", category: "subscription", total_bill_amount: "", due_day: "1", my_share_percent: "100.00" },
];

export default function FixedBillsView({ bills = [], onRefresh, onMarkBillPaid }) {
  const { pushToast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [payingId, setPayingId] = useState(null);
  const [dateModalBill, setDateModalBill] = useState(null);
  const [quickDueDay, setQuickDueDay] = useState("1");
  const [savingDate, setSavingDate] = useState(false);
  const [roommateOpen, setRoommateOpen] = useState(false);
  const [copiedSplit, setCopiedSplit] = useState(false);

  const sharedBills = useMemo(
    () =>
      bills
        .filter((b) => b.is_active && toNumber(b.my_share_percent) < 100)
        .map((b) => {
          const total = toNumber(b.total_bill_amount);
          const myShare = toNumber(b.my_share_amount);
          const roommateShare = Math.max(0, total - myShare);
          const roommatePct = Math.max(0, 100 - toNumber(b.my_share_percent));
          return {
            ...b,
            roommateShare,
            roommatePct,
          };
        }),
    [bills]
  );

  const roommateTotals = useMemo(() => {
    const total = sharedBills.reduce((a, b) => a + toNumber(b.total_bill_amount), 0);
    const mine = sharedBills.reduce((a, b) => a + toNumber(b.my_share_amount), 0);
    const theirs = sharedBills.reduce((a, b) => a + b.roommateShare, 0);
    return { total, mine, theirs };
  }, [sharedBills]);

  const handleCopyRoommateSummary = async () => {
    const lines = [
      "🏠 Resumen DepFlow — Gastos Compartidos del Depa",
      "--------------------------------------------",
      ...sharedBills.map(
        (b) =>
          `• ${b.name} (${b.roommatePct.toFixed(0)}%): ${formatMoney(b.roommateShare)} (de ${formatMoney(b.total_bill_amount)})`
      ),
      "--------------------------------------------",
      `💸 Total a transferir: ${formatMoney(roommateTotals.theirs)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedSplit(true);
      pushToast("Resumen copiado para enviar por WhatsApp.", "success");
      setTimeout(() => setCopiedSplit(false), 2000);
    } catch {
      pushToast("No se pudo copiar automáticamente.", "warning");
    }
  };

  const stats = useMemo(() => {
    const active = bills.filter((b) => b.is_active);
    const total = active.reduce((a, b) => a + toNumber(b.my_share_amount), 0);
    const paid = active
      .filter((b) => b.current_month_status === "paid")
      .reduce((a, b) => a + toNumber(b.my_share_amount), 0);
    return { total, paid, pending: Math.max(0, total - paid) };
  }, [bills]);

  const previewShare = useMemo(() => {
    return (toNumber(form.total_bill_amount) * toNumber(form.my_share_percent)) / 100;
  }, [form.total_bill_amount, form.my_share_percent]);

  const openCreate = (preset = null) => {
    setEditing(null);
    if (preset) {
      setForm({
        ...EMPTY_FORM,
        name: preset.name,
        provider: preset.provider,
        category: preset.category,
        total_bill_amount: preset.total_bill_amount,
        due_day: preset.due_day,
        my_share_percent: preset.my_share_percent,
      });
    } else {
      setForm(EMPTY_FORM);
    }
    setDrawerOpen(true);
  };

  const openEdit = (bill) => {
    setEditing(bill);
    setForm({
      name: bill.name,
      provider: bill.provider || "",
      category: bill.category,
      total_bill_amount: bill.total_bill_amount,
      my_share_percent: bill.my_share_percent,
      due_day: String(bill.due_day),
      payment_url: bill.payment_url || "",
      is_active: bill.is_active,
    });
    setDrawerOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        provider: form.provider.trim(),
        category: form.category,
        total_bill_amount: form.total_bill_amount || "0.00",
        my_share_percent: form.my_share_percent || "100.00",
        due_day: Number(form.due_day) || 1,
        payment_url: form.payment_url.trim(),
        is_active: form.is_active,
      };
      if (editing) {
        await api.updateFixedBill(editing.id, payload);
        pushToast("Gasto fijo actualizado.", "success");
      } else {
        await api.createFixedBill(payload);
        pushToast("Gasto fijo agregado al departamento.", "success");
      }
      setDrawerOpen(false);
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "Error al guardar gasto fijo.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleMarkPaid = async (billId) => {
    setPayingId(billId);
    try {
      await onMarkBillPaid(billId);
    } finally {
      setPayingId(null);
    }
  };

  const handleReopen = async (bill) => {
    try {
      await api.updateFixedBill(bill.id, { current_month_status: "pending" });
      pushToast(`"${bill.name}" vuelto a estado pendiente.`, "info");
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "No se pudo actualizar.", "error");
    }
  };

  const handleDelete = async (bill) => {
    if (!window.confirm(`¿Eliminar "${bill.name}"?`)) return;
    try {
      await api.deleteFixedBill(bill.id);
      pushToast("Gasto fijo eliminado.", "info");
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "No se pudo eliminar.", "error");
    }
  };

  const openQuickDate = (bill) => {
    setDateModalBill(bill);
    setQuickDueDay(String(bill.due_day));
  };

  const handleSaveQuickDate = async (e) => {
    e.preventDefault();
    if (!dateModalBill) return;
    setSavingDate(true);
    try {
      await api.updateFixedBill(dateModalBill.id, {
        due_day: Math.min(31, Math.max(1, Number(quickDueDay) || 1)),
      });
      pushToast(
        `Fecha de "${dateModalBill.name}" actualizada al día ${quickDueDay}.`,
        "success"
      );
      setDateModalBill(null);
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "No se pudo cambiar la fecha.", "error");
    } finally {
      setSavingDate(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="glass-card flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-6">
          <div>
            <span className="text-xs font-medium uppercase tracking-[0.12em] text-zinc-400">
              Tu parte mensual
            </span>
            <div className="mt-1">
              <AnimatedCounter
                value={stats.total}
                className="text-3xl font-bold text-zinc-50"
              />
            </div>
          </div>
          <div className="border-l border-white/[0.08] pl-6">
            <span className="text-xs text-zinc-400">Pagado</span>
            <p className="mt-1 text-lg font-semibold text-[#e86a33] tabular-nums">
              {formatMoney(stats.paid)}
            </p>
          </div>
          <div className="border-l border-white/[0.08] pl-6">
            <span className="text-xs text-zinc-400">Pendiente</span>
            <p className="mt-1 text-lg font-semibold text-[#f59e0b] tabular-nums">
              {formatMoney(stats.pending)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {sharedBills.length > 0 && (
            <button
              type="button"
              onClick={() => setRoommateOpen(true)}
              className="btn-ghost shrink-0"
            >
              <Users className="h-4 w-4 text-[#e86a33]" />
              Dividir con Roommate
            </button>
          )}
          <button type="button" onClick={() => openCreate()} className="btn-primary shrink-0">
            <Plus className="h-4 w-4" />
            Nuevo gasto fijo
          </button>
        </div>
      </div>

      {/* Bills List */}
      {bills.length === 0 ? (
        <div className="glass-card flex flex-col items-center justify-center rounded-3xl px-6 py-14 text-center">
          <Building2 className="h-10 w-10 text-zinc-600" />
          <h3 className="mt-3 text-base font-semibold text-zinc-200">
            Registra los gastos de tu departamento
          </h3>
          <p className="mt-1 max-w-sm text-xs text-zinc-400">
            Arriendo, luz (EPCOR), internet (Telus), seguro (Apollo) o celular.
            Configura 50% si compartes el departamento.
          </p>
          <button type="button" onClick={() => openCreate()} className="btn-primary mt-5">
            <Plus className="h-4 w-4" />
            Agregar gasto fijo
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {bills.map((bill) => {
            const badge = getUrgencyBadge(bill.urgency_level, bill.days_until_due);
            const isPaid = bill.current_month_status === "paid";
            return (
              <motion.div
                key={bill.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className={`glass-card-hover flex flex-col gap-4 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 ${
                  !bill.is_active ? "opacity-55" : ""
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      {bill.name}
                    </h3>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    {toNumber(bill.my_share_percent) < 100 && (
                      <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-zinc-300 tabular-nums">
                        Compartido {toNumber(bill.my_share_percent)}%
                      </span>
                    )}
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-zinc-400">
                    <span>
                      {bill.provider ? `${bill.provider} · ` : ""}
                      {BILL_CATEGORY_LABELS[bill.category] || bill.category}
                    </span>
                    <button
                      type="button"
                      onClick={() => openQuickDate(bill)}
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-zinc-200 transition hover:border-[#e86a33]/40 hover:text-[#e86a33]"
                      title="Cambiar día de vencimiento"
                    >
                      <Calendar className="h-3 w-3" />
                      {bill.next_due_date
                        ? `Vence ${formatShortDate(bill.next_due_date)}`
                        : `Día ${bill.due_day}`}
                    </button>
                    {toNumber(bill.my_share_percent) < 100 && (
                      <span className="text-zinc-500">
                        (Factura total {formatMoney(bill.total_bill_amount)})
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                  <div className="text-left sm:text-right">
                    <p className="text-[11px] text-zinc-500">Tu parte</p>
                    <p className="text-lg font-bold text-zinc-100 tabular-nums">
                      {formatMoney(bill.my_share_amount)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {bill.payment_url && (
                      <a
                        href={bill.payment_url}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 text-zinc-300 transition hover:bg-white/[0.08]"
                        title="Ir al portal de pago"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}

                    {!isPaid ? (
                      <button
                        type="button"
                        disabled={payingId === bill.id}
                        onClick={() => handleMarkPaid(bill.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#e86a33] px-3.5 py-2 text-xs font-semibold text-[#0f0d0b] transition hover:bg-[#f28450] active:scale-95 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {payingId === bill.id ? "Pagando..." : "Marcar pagado"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleReopen(bill)}
                        className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-200"
                        title="Volver a pendiente"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEdit(bill)}
                      className="rounded-xl p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
                      aria-label="Editar gasto fijo"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(bill)}
                      className="rounded-xl p-2 text-zinc-500 transition hover:bg-[#ef4444]/15 hover:text-[#ef4444]"
                      aria-label="Eliminar gasto fijo"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Drawer */}
      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? "Editar gasto fijo" : "Nuevo gasto fijo del depa"}
        subtitle="Divide automáticamente los gastos compartidos con precisión Decimal."
      >
        <form onSubmit={handleSave} className="space-y-4">
          {!editing && (
            <div>
              <label className="label-fintech">Plantillas rápidas (1 clic)</label>
              <div className="flex flex-wrap gap-1.5">
                {BILL_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        name: preset.name,
                        provider: preset.provider,
                        category: preset.category,
                        total_bill_amount: preset.total_bill_amount,
                        due_day: preset.due_day,
                        my_share_percent: preset.my_share_percent,
                      }))
                    }
                    className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-[#e86a33]/50 hover:bg-[#e86a33]/10 hover:text-[#e86a33]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="label-fintech">Nombre del gasto</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Ej. Arriendo, Luz y Agua, Internet"
              className="input-fintech"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-fintech">Proveedor</label>
              <input
                type="text"
                value={form.provider}
                onChange={(e) => setForm({ ...form, provider: e.target.value })}
                placeholder="EPCOR, Telus, RentCafe"
                className="input-fintech"
              />
            </div>
            <div>
              <label className="label-fintech">Categoría</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="input-fintech bg-[#161616]"
              >
                {Object.entries(BILL_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-fintech">Monto total factura ($)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.total_bill_amount}
                onChange={(e) =>
                  setForm({ ...form, total_bill_amount: e.target.value })
                }
                placeholder="1850.00"
                className="input-fintech tabular-nums"
              />
            </div>
            <div>
              <label className="label-fintech">Día de vencimiento (1-31)</label>
              <input
                type="number"
                min="1"
                max="31"
                required
                value={form.due_day}
                onChange={(e) => setForm({ ...form, due_day: e.target.value })}
                className="input-fintech tabular-nums"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-400">
                Mi porcentaje de pago (%)
              </label>
              <div className="flex gap-1.5">
                {["50.00", "100.00"].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setForm({ ...form, my_share_percent: pct })}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold transition ${
                      toNumber(form.my_share_percent) === toNumber(pct)
                        ? "bg-[#e86a33] text-[#0f0d0b]"
                        : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]"
                    }`}
                  >
                    {toNumber(pct)}%
                  </button>
                ))}
              </div>
            </div>
            <input
              type="number"
              step="0.01"
              min="0"
              max="100"
              required
              value={form.my_share_percent}
              onChange={(e) =>
                setForm({ ...form, my_share_percent: e.target.value })
              }
              className="input-fintech tabular-nums"
            />
          </div>

          <div>
            <label className="label-fintech">URL de pago (opcional)</label>
            <input
              type="url"
              value={form.payment_url}
              onChange={(e) => setForm({ ...form, payment_url: e.target.value })}
              placeholder="https://myaccount.epcor.com/pay"
              className="input-fintech"
            />
          </div>

          {/* Live share preview */}
          <div className="rounded-2xl border border-[#e86a33]/20 bg-[#e86a33]/[0.06] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">
                Tu parte calculada ({toNumber(form.my_share_percent).toFixed(0)}%)
              </span>
              <span className="text-lg font-bold text-[#e86a33] tabular-nums">
                {formatMoney(previewShare)}
              </span>
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="btn-ghost flex-1"
            >
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="btn-primary flex-1">
              {saving ? "Guardando..." : editing ? "Guardar cambios" : "Crear gasto"}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      {/* Quick Due-Date Drawer */}
      <SlideOverDrawer
        open={Boolean(dateModalBill)}
        onClose={() => setDateModalBill(null)}
        title="Cambiar fecha de vencimiento"
        subtitle={
          dateModalBill
            ? `Ajusta el día mensual de pago para "${dateModalBill.name}".`
            : ""
        }
      >
        <form onSubmit={handleSaveQuickDate} className="space-y-5">
          <div>
            <label className="label-fintech">Días frecuentes del mes</label>
            <div className="grid grid-cols-4 gap-2">
              {[1, 5, 10, 15, 20, 22, 25, 28].map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => setQuickDueDay(String(day))}
                  className={`rounded-xl border py-2.5 text-xs font-semibold tabular-nums transition ${
                    Number(quickDueDay) === day
                      ? "border-[#e86a33]/60 bg-[#e86a33]/15 text-[#e86a33]"
                      : "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07]"
                  }`}
                >
                  Día {day}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="label-fintech">O escribe un día exacto (1 - 31)</label>
            <input
              type="number"
              min="1"
              max="31"
              required
              value={quickDueDay}
              onChange={(e) => setQuickDueDay(e.target.value)}
              className="input-fintech tabular-nums"
            />
          </div>

          <div>
            <label className="label-fintech">O elige una fecha del calendario</label>
            <input
              type="date"
              onChange={(e) => {
                if (e.target.value) {
                  const day = Number(e.target.value.split("-")[2]);
                  if (day >= 1 && day <= 31) setQuickDueDay(String(day));
                }
              }}
              className="input-fintech"
            />
            <p className="mt-1.5 text-[11px] text-zinc-500">
              Se usará ese día cada mes (ej. elegir 22 de diciembre configura vencimiento los días 22).
            </p>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setDateModalBill(null)}
              className="btn-ghost flex-1"
            >
              Cancelar
            </button>
            <button type="submit" disabled={savingDate} className="btn-primary flex-1">
              {savingDate ? "Actualizando..." : "Guardar fecha"}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      {/* Roommate Split Summary Drawer */}
      <SlideOverDrawer
        open={roommateOpen}
        onClose={() => setRoommateOpen(false)}
        title="Dividir con Roommate"
        subtitle="Resumen exacto de gastos compartidos listo para copiar y enviar por WhatsApp."
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#e86a33]/25 bg-[#e86a33]/[0.07] p-4">
            <p className="text-xs text-zinc-300">Total que te debe transferir</p>
            <p className="mt-1 text-3xl font-bold text-[#e86a33] tabular-nums">
              {formatMoney(roommateTotals.theirs)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
              Tu parte: {formatMoney(roommateTotals.mine)} · Total facturas:{" "}
              {formatMoney(roommateTotals.total)}
            </p>
          </div>

          <div className="space-y-2">
            {sharedBills.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium text-zinc-100">{b.name}</p>
                  <p className="text-xs text-zinc-500 tabular-nums">
                    {b.roommatePct.toFixed(0)}% de {formatMoney(b.total_bill_amount)}
                  </p>
                </div>
                <span className="font-semibold text-zinc-100 tabular-nums">
                  {formatMoney(b.roommateShare)}
                </span>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopyRoommateSummary}
            className="btn-primary w-full"
          >
            <Copy className="h-4 w-4" />
            {copiedSplit
              ? "¡Copiado al portapapeles!"
              : "Copiar resumen para WhatsApp"}
          </button>
        </div>
      </SlideOverDrawer>
    </div>
  );
}

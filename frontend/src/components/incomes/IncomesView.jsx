import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Briefcase, Clock, Edit3, Plus, Trash2, Wallet } from "lucide-react";
import SlideOverDrawer from "../ui/SlideOverDrawer";
import AnimatedCounter from "../ui/AnimatedCounter";
import { api } from "../../lib/api";
import { INCOME_TYPE_LABELS, formatMoney, toNumber } from "../../lib/format";
import { useToast } from "../../context/ToastContext";

const EMPTY_FORM = {
  name: "",
  income_type: "monthly_fixed",
  base_amount: "",
  hourly_rate: "",
  hours_per_day: "8.00",
  days_per_week: "5.00",
  deduction_percent: "0.00",
  fixed_deduction: "0.00",
  is_active: true,
};

function estimateMonthlyPreview(form) {
  let gross = 0;
  if (form.income_type === "monthly_fixed") {
    gross = toNumber(form.base_amount);
  } else if (form.income_type === "biweekly") {
    gross = (toNumber(form.base_amount) * 26) / 12;
  } else if (form.income_type === "hourly") {
    gross =
      (toNumber(form.hourly_rate) *
        toNumber(form.hours_per_day) *
        toNumber(form.days_per_week) *
        52) /
      12;
  }
  const pctDed = gross * (toNumber(form.deduction_percent) / 100);
  const net = Math.max(0, gross - pctDed - toNumber(form.fixed_deduction));
  return { gross, net };
}

export default function IncomesView({ incomes = [], onRefresh }) {
  const { pushToast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const totalNet = useMemo(
    () =>
      incomes
        .filter((i) => i.is_active)
        .reduce((acc, item) => acc + toNumber(item.monthly_net_amount), 0),
    [incomes]
  );

  const preview = useMemo(() => estimateMonthlyPreview(form), [form]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDrawerOpen(true);
  };

  const openEdit = (item) => {
    setEditing(item);
    setForm({
      name: item.name,
      income_type: item.income_type,
      base_amount: item.base_amount,
      hourly_rate: item.hourly_rate,
      hours_per_day: item.hours_per_day,
      days_per_week: item.days_per_week,
      deduction_percent: item.deduction_percent,
      fixed_deduction: item.fixed_deduction,
      is_active: item.is_active,
    });
    setDrawerOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        income_type: form.income_type,
        base_amount: form.base_amount || "0.00",
        hourly_rate: form.hourly_rate || "0.00",
        hours_per_day: form.hours_per_day || "8.00",
        days_per_week: form.days_per_week || "5.00",
        deduction_percent: form.deduction_percent || "0.00",
        fixed_deduction: form.fixed_deduction || "0.00",
        is_active: form.is_active,
      };
      if (editing) {
        await api.updateIncome(editing.id, payload);
        pushToast("Ingreso actualizado correctamente.", "success");
      } else {
        await api.createIncome(payload);
        pushToast("Fuente de ingreso agregada.", "success");
      }
      setDrawerOpen(false);
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "Error al guardar ingreso.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`¿Eliminar el ingreso "${item.name}"?`)) return;
    try {
      await api.deleteIncome(item.id);
      pushToast("Ingreso eliminado.", "info");
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "No se pudo eliminar.", "error");
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Summary Card */}
      <div className="glass-card flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="text-xs font-medium uppercase tracking-[0.12em] text-zinc-400">
            Ingreso Neto Mensual Total
          </span>
          <div className="mt-1">
            <AnimatedCounter
              value={totalNet}
              className="text-3xl font-bold tracking-tight text-[#e86a33]"
            />
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Soporta sueldo fijo mensual, quincenal (26 pagos/año) y por hora con
            descuentos automáticos.
          </p>
        </div>
        <button type="button" onClick={openCreate} className="btn-primary shrink-0">
          <Plus className="h-4 w-4" />
          Nuevo ingreso
        </button>
      </div>

      {/* Income List */}
      {incomes.length === 0 ? (
        <div className="glass-card flex flex-col items-center justify-center rounded-3xl px-6 py-14 text-center">
          <Wallet className="h-10 w-10 text-zinc-600" />
          <h3 className="mt-3 text-base font-semibold text-zinc-200">
            Sin fuentes de ingreso registradas
          </h3>
          <p className="mt-1 max-w-sm text-xs text-zinc-400">
            Registra tu sueldo fijo, quincenal o tarifa por hora para calcular tu
            presupuesto mensual exacto.
          </p>
          <button type="button" onClick={openCreate} className="btn-primary mt-5">
            <Plus className="h-4 w-4" />
            Agregar mi primer ingreso
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {incomes.map((item) => (
            <motion.div
              key={item.id}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className={`glass-card-hover rounded-2xl p-5 ${
                !item.is_active ? "opacity-55" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e86a33]/12 text-[#e86a33]">
                    {item.income_type === "hourly" ? (
                      <Clock className="h-5 w-5" />
                    ) : (
                      <Briefcase className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100">
                      {item.name}
                    </h3>
                    <span className="text-xs text-zinc-400">
                      {INCOME_TYPE_LABELS[item.income_type] || item.income_type}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
                    aria-label="Editar ingreso"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    className="rounded-lg p-2 text-zinc-500 transition hover:bg-[#ef4444]/15 hover:text-[#ef4444]"
                    aria-label="Eliminar ingreso"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-4 flex items-baseline justify-between border-t border-white/[0.06] pt-4">
                <div>
                  <p className="text-[11px] text-zinc-500">Neto mensual</p>
                  <p className="text-xl font-bold text-[#e86a33] tabular-nums">
                    {formatMoney(item.monthly_net_amount)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-zinc-500">Bruto estimado</p>
                  <p className="text-sm font-medium text-zinc-300 tabular-nums">
                    {formatMoney(item.monthly_gross_amount)}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-zinc-400">
                {item.income_type === "hourly" ? (
                  <span className="rounded-lg bg-white/[0.04] px-2.5 py-1 tabular-nums">
                    {formatMoney(item.hourly_rate)}/h · {item.hours_per_day}h/día ·{" "}
                    {item.days_per_week}d/sem
                  </span>
                ) : (
                  <span className="rounded-lg bg-white/[0.04] px-2.5 py-1 tabular-nums">
                    Base: {formatMoney(item.base_amount)}
                  </span>
                )}
                {toNumber(item.deduction_percent) > 0 && (
                  <span className="rounded-lg bg-[#f59e0b]/10 px-2.5 py-1 text-[#fbbf24] tabular-nums">
                    -{item.deduction_percent}% impuestos
                  </span>
                )}
                {toNumber(item.fixed_deduction) > 0 && (
                  <span className="rounded-lg bg-[#f59e0b]/10 px-2.5 py-1 text-[#fbbf24] tabular-nums">
                    -{formatMoney(item.fixed_deduction)} fijo
                  </span>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Create/Edit Drawer */}
      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? "Editar ingreso" : "Nuevo ingreso"}
        subtitle="El neto mensual se recalcula automáticamente en precisión Decimal."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="label-fintech">Nombre</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Ej. Sueldo Principal, Freelance"
              className="input-fintech"
            />
          </div>

          <div>
            <label className="label-fintech">Tipo de pago</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "monthly_fixed", label: "Mensual" },
                { id: "biweekly", label: "Quincenal" },
                { id: "hourly", label: "Por hora" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setForm({ ...form, income_type: opt.id })}
                  className={`rounded-xl border py-2.5 text-xs font-semibold transition ${
                    form.income_type === opt.id
                      ? "border-[#e86a33]/60 bg-[#e86a33]/15 text-[#e86a33]"
                      : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {form.income_type === "hourly" ? (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="label-fintech">Tarifa / hr</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.hourly_rate}
                  onChange={(e) => setForm({ ...form, hourly_rate: e.target.value })}
                  placeholder="25.00"
                  className="input-fintech tabular-nums"
                />
              </div>
              <div>
                <label className="label-fintech">Hrs / día</label>
                <input
                  type="number"
                  step="0.25"
                  min="0"
                  max="24"
                  required
                  value={form.hours_per_day}
                  onChange={(e) =>
                    setForm({ ...form, hours_per_day: e.target.value })
                  }
                  className="input-fintech tabular-nums"
                />
              </div>
              <div>
                <label className="label-fintech">Días / sem</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="7"
                  required
                  value={form.days_per_week}
                  onChange={(e) =>
                    setForm({ ...form, days_per_week: e.target.value })
                  }
                  className="input-fintech tabular-nums"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="label-fintech">
                {form.income_type === "biweekly"
                  ? "Monto bruto por pago quincenal"
                  : "Monto bruto mensual"}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.base_amount}
                onChange={(e) => setForm({ ...form, base_amount: e.target.value })}
                placeholder="3500.00"
                className="input-fintech tabular-nums"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-fintech">Impuestos / Desc. (%)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={form.deduction_percent}
                onChange={(e) =>
                  setForm({ ...form, deduction_percent: e.target.value })
                }
                className="input-fintech tabular-nums"
              />
            </div>
            <div>
              <label className="label-fintech">Descuento fijo ($)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.fixed_deduction}
                onChange={(e) =>
                  setForm({ ...form, fixed_deduction: e.target.value })
                }
                className="input-fintech tabular-nums"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              className="h-4 w-4 rounded border-white/20 bg-white/5 accent-[#e86a33]"
            />
            Incluir en el cálculo del ingreso mensual activo
          </label>

          {/* Live preview box */}
          <div className="rounded-2xl border border-[#e86a33]/20 bg-[#e86a33]/[0.06] p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Bruto mensual estimado</span>
              <span className="tabular-nums text-zinc-200">
                {formatMoney(preview.gross)}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-[#e86a33]">
                Neto mensual estimado
              </span>
              <span className="text-lg font-bold text-[#e86a33] tabular-nums">
                {formatMoney(preview.net)}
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
              {saving ? "Guardando..." : editing ? "Guardar cambios" : "Crear ingreso"}
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </div>
  );
}

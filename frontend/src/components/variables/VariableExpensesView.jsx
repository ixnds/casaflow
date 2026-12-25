import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { CreditCard, Edit3, FolderPlus, Plus, Trash2 } from "lucide-react";
import SlideOverDrawer from "../ui/SlideOverDrawer";
import AnimatedCounter from "../ui/AnimatedCounter";
import { api } from "../../lib/api";
import {
  VARIABLE_TAG_LABELS,
  formatMoney,
  formatShortDate,
  getBudgetBarColor,
  toNumber,
} from "../../lib/format";
import { useToast } from "../../context/ToastContext";

const EMPTY_CATEGORY = {
  name: "",
  tag: "essential",
  monthly_limit: "",
  color: "#e86a33",
};

function todayIso(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function VariableExpensesView({
  categories = [],
  expenses = [],
  onRefresh,
}) {
  const { pushToast } = useToast();
  const [filterCategoryId, setFilterCategoryId] = useState("all");

  // Category drawer state
  const [catDrawerOpen, setCatDrawerOpen] = useState(false);
  const [editingCat, setEditingCat] = useState(null);
  const [catForm, setCatForm] = useState(EMPTY_CATEGORY);
  const [savingCat, setSavingCat] = useState(false);

  // Expense drawer state
  const [expDrawerOpen, setExpDrawerOpen] = useState(false);
  const [editingExp, setEditingExp] = useState(null);
  const [expForm, setExpForm] = useState({
    category: "",
    description: "",
    amount: "",
    date: todayIso(),
    notes: "",
  });
  const [savingExp, setSavingExp] = useState(false);

  const totalSpent = useMemo(
    () => expenses.reduce((acc, e) => acc + toNumber(e.amount), 0),
    [expenses]
  );

  const totalLimit = useMemo(
    () =>
      categories
        .filter((c) => c.is_active)
        .reduce((acc, c) => acc + toNumber(c.monthly_limit), 0),
    [categories]
  );

  const filteredExpenses = useMemo(() => {
    if (filterCategoryId === "all") return expenses;
    return expenses.filter((e) => String(e.category) === String(filterCategoryId));
  }, [expenses, filterCategoryId]);

  const openCreateCategory = () => {
    setEditingCat(null);
    setCatForm(EMPTY_CATEGORY);
    setCatDrawerOpen(true);
  };

  const openEditCategory = (cat) => {
    setEditingCat(cat);
    setCatForm({
      name: cat.name,
      tag: cat.tag,
      monthly_limit: cat.monthly_limit,
      color: cat.color || "#e86a33",
    });
    setCatDrawerOpen(true);
  };

  const openCreateExpense = (presetCategoryId = null) => {
    setEditingExp(null);
    setExpForm({
      category: String(presetCategoryId || categories[0]?.id || ""),
      description: "",
      amount: "",
      date: todayIso(),
      notes: "",
    });
    setExpDrawerOpen(true);
  };

  const openEditExpense = (exp) => {
    setEditingExp(exp);
    setExpForm({
      category: String(exp.category),
      description: exp.description,
      amount: exp.amount,
      date: exp.date,
      notes: exp.notes || "",
    });
    setExpDrawerOpen(true);
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    setSavingCat(true);
    try {
      const payload = {
        name: catForm.name.trim(),
        tag: catForm.tag,
        monthly_limit: catForm.monthly_limit || "0.00",
        color: catForm.color,
      };
      if (editingCat) {
        await api.updateVariableCategory(editingCat.id, payload);
        pushToast("Categoría actualizada.", "success");
      } else {
        await api.createVariableCategory(payload);
        pushToast("Categoría creada.", "success");
      }
      setCatDrawerOpen(false);
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "Error al guardar categoría.", "error");
    } finally {
      setSavingCat(false);
    }
  };

  const handleDeleteCategory = async (cat) => {
    if (
      !window.confirm(
        `¿Eliminar la categoría "${cat.name}" y sus gastos asociados?`
      )
    )
      return;
    try {
      await api.deleteVariableCategory(cat.id);
      pushToast("Categoría eliminada.", "info");
      if (String(filterCategoryId) === String(cat.id)) setFilterCategoryId("all");
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "No se pudo eliminar.", "error");
    }
  };

  const handleSaveExpense = async (e) => {
    e.preventDefault();
    setSavingExp(true);
    try {
      const payload = {
        category: Number(expForm.category),
        description: expForm.description.trim(),
        amount: expForm.amount,
        date: expForm.date,
        notes: expForm.notes.trim(),
      };
      if (editingExp) {
        await api.updateVariableExpense(editingExp.id, payload);
        pushToast("Gasto actualizado.", "success");
      } else {
        await api.createVariableExpense(payload);
        pushToast("Gasto variable registrado.", "success");
      }
      setExpDrawerOpen(false);
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "Error al guardar gasto.", "error");
    } finally {
      setSavingExp(false);
    }
  };

  const handleDeleteExpense = async (exp) => {
    if (!window.confirm(`¿Eliminar "${exp.description}"?`)) return;
    try {
      await api.deleteVariableExpense(exp.id);
      pushToast("Movimiento eliminado.", "info");
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "No se pudo eliminar.", "error");
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="glass-card flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="text-xs font-medium uppercase tracking-[0.12em] text-zinc-400">
            Gastos Variables del Mes
          </span>
          <div className="mt-1 flex items-baseline gap-3">
            <AnimatedCounter
              value={totalSpent}
              className="text-3xl font-bold text-[#f59e0b]"
            />
            {totalLimit > 0 && (
              <span className="text-sm text-zinc-400 tabular-nums">
                de {formatMoney(totalLimit)} presupuestado
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={openCreateCategory}
            className="btn-ghost"
          >
            <FolderPlus className="h-4 w-4" />
            Nueva categoría
          </button>
          <button
            type="button"
            onClick={() => openCreateExpense()}
            disabled={categories.length === 0}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            Registrar gasto
          </button>
        </div>
      </div>

      {/* Categories Progress Grid */}
      <div>
        <h3 className="mb-3 text-xs font-medium uppercase tracking-[0.12em] text-zinc-400">
          Categorías y límites mensuales (alerta al 80% y 100%)
        </h3>
        {categories.length === 0 ? (
          <div className="glass-card rounded-3xl px-6 py-10 text-center">
            <p className="text-sm text-zinc-300">
              Crea tus primeras categorías variables (Supermercado, Transporte, Ocio).
            </p>
            <button
              type="button"
              onClick={openCreateCategory}
              className="btn-primary mt-4"
            >
              <FolderPlus className="h-4 w-4" />
              Crear categoría
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
            {categories.map((cat) => {
              const barColor = getBudgetBarColor(cat.budget_status);
              const pct = Math.min(100, toNumber(cat.usage_percent));
              const isSelected = String(filterCategoryId) === String(cat.id);
              return (
                <motion.div
                  key={cat.id}
                  layout
                  className={`glass-card-hover rounded-2xl p-4 ${
                    isSelected ? "border-[#e86a33]/45 bg-white/[0.05]" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setFilterCategoryId(isSelected ? "all" : String(cat.id))
                      }
                      className="text-left"
                    >
                      <h4 className="text-sm font-semibold text-zinc-100">
                        {cat.name}
                      </h4>
                      <span className="text-[11px] text-zinc-400">
                        {VARIABLE_TAG_LABELS[cat.tag] || cat.tag}
                      </span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openCreateExpense(cat.id)}
                        className="rounded-lg bg-white/[0.05] p-1.5 text-[#e86a33] transition hover:bg-[#e86a33]/20"
                        title="Agregar gasto rápido"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditCategory(cat)}
                        className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                        aria-label="Editar categoría"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat)}
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-[#ef4444]/15 hover:text-[#ef4444]"
                        aria-label="Eliminar categoría"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 flex items-baseline justify-between text-xs tabular-nums">
                    <span className="text-base font-bold" style={{ color: barColor }}>
                      {formatMoney(cat.spent_this_month)}
                    </span>
                    <span className="text-zinc-400">
                      / {formatMoney(cat.monthly_limit)}
                    </span>
                  </div>

                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.07]">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={{ type: "spring", stiffness: 120, damping: 22 }}
                      className="h-full rounded-full"
                      style={{ backgroundColor: barColor }}
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500 tabular-nums">
                    <span>{toNumber(cat.usage_percent).toFixed(0)}%</span>
                    <span>
                      {cat.budget_status === "exceeded"
                        ? "Excedido"
                        : cat.budget_status === "warning"
                          ? "Alerta 80%+"
                          : `Quedan ${formatMoney(cat.remaining_amount)}`}
                    </span>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* Transactions List */}
      <div className="glass-card rounded-3xl p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Movimientos del Mes
            </h3>
            <p className="text-xs text-zinc-400">
              {filteredExpenses.length} movimiento(s)
              {filterCategoryId !== "all" ? " en la categoría seleccionada" : ""}
            </p>
          </div>
          {filterCategoryId !== "all" && (
            <button
              type="button"
              onClick={() => setFilterCategoryId("all")}
              className="text-xs font-medium text-[#e86a33] hover:underline"
            >
              Ver todas las categorías
            </button>
          )}
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] py-10 text-center">
            <CreditCard className="h-8 w-8 text-zinc-600" />
            <p className="mt-2 text-xs text-zinc-400">
              Sin movimientos registrados para este filtro.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredExpenses.map((exp) => (
              <motion.div
                key={exp.id}
                layout
                className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 transition hover:border-white/[0.12]"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-100">
                    {exp.description}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {exp.category_name} · {formatShortDate(exp.date)}
                    {exp.notes ? ` · ${exp.notes}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-zinc-100 tabular-nums">
                    -{formatMoney(exp.amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEditExpense(exp)}
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                    aria-label="Editar movimiento"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteExpense(exp)}
                    className="rounded-lg p-1.5 text-zinc-500 hover:bg-[#ef4444]/15 hover:text-[#ef4444]"
                    aria-label="Eliminar movimiento"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {/* Category Drawer */}
      <SlideOverDrawer
        open={catDrawerOpen}
        onClose={() => setCatDrawerOpen(false)}
        title={editingCat ? "Editar categoría" : "Nueva categoría variable"}
        subtitle="Define un límite mensual para activar alertas visuales al 80% y 100%."
      >
        <form onSubmit={handleSaveCategory} className="space-y-4">
          <div>
            <label className="label-fintech">Nombre</label>
            <input
              type="text"
              required
              value={catForm.name}
              onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
              placeholder="Ej. Supermercado, Transporte, Ocio"
              className="input-fintech"
            />
          </div>
          <div>
            <label className="label-fintech">Etiqueta</label>
            <select
              value={catForm.tag}
              onChange={(e) => setCatForm({ ...catForm, tag: e.target.value })}
              className="input-fintech bg-[#161616]"
            >
              {Object.entries(VARIABLE_TAG_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-fintech">Límite mensual ($)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={catForm.monthly_limit}
              onChange={(e) =>
                setCatForm({ ...catForm, monthly_limit: e.target.value })
              }
              placeholder="400.00"
              className="input-fintech tabular-nums"
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCatDrawerOpen(false)}
              className="btn-ghost flex-1"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingCat}
              className="btn-primary flex-1"
            >
              {savingCat ? "Guardando..." : "Guardar categoría"}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      {/* Expense Drawer */}
      <SlideOverDrawer
        open={expDrawerOpen}
        onClose={() => setExpDrawerOpen(false)}
        title={editingExp ? "Editar gasto variable" : "Registrar gasto rápido"}
        subtitle="Actualiza inmediatamente las barras de presupuesto y el anillo del dashboard."
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          <div>
            <label className="label-fintech">Categoría</label>
            <select
              required
              value={expForm.category}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              className="input-fintech bg-[#161616]"
            >
              <option value="" disabled>
                Selecciona categoría
              </option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-fintech">Descripción</label>
            <input
              type="text"
              required
              value={expForm.description}
              onChange={(e) =>
                setExpForm({ ...expForm, description: e.target.value })
              }
              placeholder="Ej. Compra semanal Costco"
              className="input-fintech"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-fintech">Monto ($)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={expForm.amount}
                onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                placeholder="64.50"
                className="input-fintech tabular-nums"
              />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-zinc-400">Fecha</label>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setExpForm({ ...expForm, date: todayIso(0) })}
                    className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 hover:bg-[#e86a33]/20 hover:text-[#e86a33]"
                  >
                    Hoy
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpForm({ ...expForm, date: todayIso(-1) })}
                    className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 hover:bg-[#e86a33]/20 hover:text-[#e86a33]"
                  >
                    Ayer
                  </button>
                </div>
              </div>
              <input
                type="date"
                required
                value={expForm.date}
                onChange={(e) => setExpForm({ ...expForm, date: e.target.value })}
                className="input-fintech"
              />
            </div>
          </div>
          <div>
            <label className="label-fintech">Notas (opcional)</label>
            <input
              type="text"
              value={expForm.notes}
              onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })}
              placeholder="Detalle adicional"
              className="input-fintech"
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setExpDrawerOpen(false)}
              className="btn-ghost flex-1"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingExp}
              className="btn-primary flex-1"
            >
              {savingExp ? "Guardando..." : "Guardar gasto"}
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </div>
  );
}

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowUpRight,
  BellRing,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  HelpCircle,
  PiggyBank,
  Plug,
  Plus,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import AnimatedCounter from "../ui/AnimatedCounter";
import InteractiveRingChart from "../ui/InteractiveRingChart";
import MonthlyHistoryChart from "./MonthlyHistoryChart";
import {
  BILL_CATEGORY_LABELS,
  VARIABLE_TAG_LABELS,
  formatMoney,
  formatShortDate,
  getBudgetBarColor,
  getUrgencyBadge,
  toNumber,
} from "../../lib/format";

export default function DashboardView({
  summary,
  history,
  historyMonths = 6,
  onChangeHistoryMonths,
  loading,
  rulesCount = 0,
  integrationsStatus = null,
  onNavigate,
  onOpenGuide,
  onMarkBillPaid,
  onSimulateBill,
  simulating,
}) {
  const [selectedSegment, setSelectedSegment] = useState("all");
  const [payingBillId, setPayingBillId] = useState(null);

  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="glass-card h-28 animate-pulse rounded-2xl bg-white/[0.03]"
            />
          ))}
        </div>
        <div className="glass-card h-80 animate-pulse rounded-3xl bg-white/[0.03]" />
      </div>
    );
  }

  const totals = summary?.totals || {};
  const ringSegments = summary?.ring_segments || [];
  const fixedBills = summary?.fixed_bills_summary?.items || [];
  const fixedMeta = summary?.fixed_bills_summary || {};
  const variableCategories = summary?.variable_categories || [];
  const recentExpenses = summary?.recent_expenses || [];
  const alerts = summary?.alerts || { unread_count: 0, active_count: 0, items: [] };

  const isOverBudget = Boolean(totals.is_over_budget);
  const isEmptyAccount =
    toNumber(totals.monthly_net_income) === 0 &&
    fixedBills.length === 0 &&
    variableCategories.length === 0;

  const hasIncome = toNumber(totals.monthly_net_income) > 0;
  const hasBills = fixedBills.length > 0;
  const hasRules = rulesCount > 0;
  const hasGmail = Boolean(integrationsStatus?.gmail_imap?.configured);
  const hasCalendar = Boolean(integrationsStatus?.google_calendar?.configured);

  const workflowSteps = [
    {
      num: 1,
      label: "Sueldo",
      sub: hasIncome ? `${totals.active_income_sources_count} activa(s)` : "Configurar",
      done: hasIncome,
      tab: "incomes",
    },
    {
      num: 2,
      label: "Gastos Depa",
      sub: hasBills ? `${fixedBills.length} gasto(s)` : "Agregar",
      done: hasBills,
      tab: "fixed-bills",
    },
    {
      num: 3,
      label: "Reglas Correo",
      sub: hasRules ? `${rulesCount} regla(s)` : "Vincular",
      done: hasRules,
      tab: "rules",
    },
    {
      num: 4,
      label: "Gmail + Cal",
      sub: hasGmail && hasCalendar ? "Conectado" : "Conectar",
      done: hasGmail && hasCalendar,
      tab: "integrations",
    },
  ];

  const handlePayBill = async (billId) => {
    setPayingBillId(billId);
    try {
      await onMarkBillPaid(billId);
    } finally {
      setPayingBillId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compact Interactive Workflow Strip (Explains the whole app at a glance) */}
      <div className="glass-card rounded-2xl p-3.5 sm:p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
              Flujo de Trabajo
            </span>
            <span className="hidden text-[11px] text-zinc-500 sm:inline">
              · Toca cualquier paso para ir directo
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate("integrations")}
              className="inline-flex items-center gap-1 rounded-lg bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/[0.09] hover:text-zinc-100"
            >
              <Plug className="h-3 w-3 text-[#e86a33]" />
              Conexiones
            </button>
            {onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="inline-flex items-center gap-1 rounded-lg bg-[#e86a33]/12 px-2.5 py-1 text-[11px] font-semibold text-[#e86a33] transition hover:bg-[#e86a33]/20"
              >
                <HelpCircle className="h-3 w-3" />
                Guía completa
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {workflowSteps.map((st) => (
            <button
              key={st.num}
              type="button"
              onClick={() => onNavigate(st.tab)}
              className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                st.done
                  ? "border-[#e86a33]/25 bg-[#e86a33]/[0.06] hover:border-[#e86a33]/45"
                  : "border-white/[0.07] bg-white/[0.02] hover:border-white/[0.16]"
              }`}
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                  st.done
                    ? "bg-[#e86a33] text-[#0f0d0b]"
                    : "bg-white/[0.08] text-zinc-300"
                }`}
              >
                {st.done ? "✓" : st.num}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-zinc-100">
                  {st.label}
                </p>
                <p className="truncate text-[10px] text-zinc-400">{st.sub}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Unread Alerts Banner */}
      <AnimatePresence>
        {alerts.unread_count > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="glass-card flex flex-col gap-3 rounded-2xl border-[#f59e0b]/30 bg-gradient-to-r from-[#f59e0b]/[0.09] via-[#161311]/85 to-[#161311]/85 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f59e0b]/15 text-[#f59e0b]">
                <BellRing className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-zinc-100">
                  {alerts.unread_count === 1
                    ? "Tienes 1 aviso de bill nuevo por revisar"
                    : `Tienes ${alerts.unread_count} avisos de bills nuevos por revisar`}
                </p>
                <p className="text-xs text-zinc-400">
                  Confirma el monto detectado para actualizar tu gasto fijo y
                  sincronizar tu recordatorio.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("alerts")}
              className="btn-ghost shrink-0 border-[#f59e0b]/30 text-[#fbbf24] hover:bg-[#f59e0b]/10"
            >
              Ver bandeja
              <ArrowUpRight className="h-4 w-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Onboarding hint for fresh user */}
      {isEmptyAccount && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-card rounded-3xl border-[#e86a33]/20 p-6"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e86a33]/15 px-3 py-1 text-xs font-medium text-[#e86a33]">
                <Sparkles className="h-3.5 w-3.5" />
                Configura tu departamento en 2 minutos
              </span>
              <h2 className="mt-3 text-lg font-semibold text-zinc-50">
                Empieza agregando tu sueldo y los gastos fijos del depa
              </h2>
              <p className="mt-1 text-sm text-zinc-400">
                DepFlow calculará tu ingreso neto mensual, tu parte de los gastos
                compartidos (50% / 100%) y tu margen real de ahorro.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate("incomes")}
                className="btn-primary"
              >
                <Plus className="h-4 w-4" />
                Agregar sueldo
              </button>
              <button
                type="button"
                onClick={() => onNavigate("fixed-bills")}
                className="btn-ghost"
              >
                <Building2 className="h-4 w-4" />
                Gastos del depa
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* Hero KPI Grid */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <KpiCard
          label="Ingreso Neto"
          value={totals.monthly_net_income}
          sub={`${totals.active_income_sources_count || 0} fuente(s) activa(s)`}
          icon={Wallet}
          accent="text-zinc-100"
          iconBg="bg-white/[0.06] text-zinc-200"
          onClick={() => onNavigate("incomes")}
        />
        <KpiCard
          label="Fijos del Depa"
          value={totals.fixed_bills_total}
          sub={`${fixedMeta.paid_count || 0}/${fixedMeta.total_count || 0} pagados este mes`}
          icon={Building2}
          accent="text-zinc-100"
          iconBg="bg-white/[0.06] text-zinc-200"
          onClick={() => setSelectedSegment("fixed")}
        />
        <KpiCard
          label="Gastos Variables"
          value={totals.variable_expenses_total}
          sub={
            toNumber(totals.variable_budget_total) > 0
              ? `Límite ${formatMoney(totals.variable_budget_total)}`
              : "Sin límite definido"
          }
          icon={CreditCard}
          accent="text-[#f59e0b]"
          iconBg="bg-[#f59e0b]/12 text-[#f59e0b]"
          onClick={() => setSelectedSegment("variable")}
        />
        <KpiCard
          label={isOverBudget ? "Déficit Actual" : "Disponible / Ahorro"}
          value={isOverBudget ? totals.deficit_amount : totals.available_balance}
          prefix={isOverBudget ? "-" : ""}
          sub={
            isOverBudget
              ? "Revisa tus gastos del mes"
              : `${toNumber(totals.savings_rate_percent).toFixed(1)}% de tasa de ahorro`
          }
          icon={isOverBudget ? AlertCircle : PiggyBank}
          accent={isOverBudget ? "text-[#ef4444]" : "text-[#e86a33]"}
          iconBg={
            isOverBudget
              ? "bg-[#ef4444]/15 text-[#ef4444]"
              : "bg-[#e86a33]/15 text-[#e86a33]"
          }
          highlight={!isOverBudget ? "border-[#e86a33]/20" : "border-[#ef4444]/30"}
          onClick={() => setSelectedSegment("available")}
        />
      </div>

      {/* Main Interactive SVG Ring Card */}
      <motion.section
        layout
        className="glass-card rounded-3xl p-5 shadow-glass sm:p-7"
      >
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-50 sm:text-lg">
              Flujo Mensual Interactivo
            </h2>
            <p className="text-xs text-zinc-400">
              Toca cualquier segmento del anillo para filtrar el detalle inferior.
            </p>
          </div>
          <button
            type="button"
            onClick={onSimulateBill}
            disabled={simulating}
            className="btn-ghost text-xs"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#f59e0b]" />
            {simulating ? "Simulando..." : "Simular llegada de bill"}
          </button>
        </div>

        <InteractiveRingChart
          segments={ringSegments}
          totals={totals}
          selectedKey={selectedSegment}
          onSelectSegment={setSelectedSegment}
        />
      </motion.section>

      {/* Smooth Filtered Detail Section below the Ring */}
      <motion.div
        key={selectedSegment}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
        className="grid grid-cols-1 gap-5 lg:grid-cols-2"
      >
          {/* Fixed Bills Detail Panel */}
          {(selectedSegment === "all" || selectedSegment === "fixed") && (
            <div
              className={`glass-card rounded-3xl p-5 sm:p-6 ${
                selectedSegment === "fixed" ? "lg:col-span-2" : ""
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Gastos Fijos del Departamento
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Tu parte mensual: {formatMoney(totals.fixed_bills_total)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate("fixed-bills")}
                  className="text-xs font-medium text-[#e86a33] transition hover:underline"
                >
                  Administrar →
                </button>
              </div>

              {fixedBills.length === 0 ? (
                <EmptyMiniState
                  text="Aún no tienes gastos fijos registrados."
                  actionLabel="Agregar arriendo o servicios"
                  onAction={() => onNavigate("fixed-bills")}
                />
              ) : (
                <div className="space-y-2.5">
                  {fixedBills.map((bill) => {
                    const badge = getUrgencyBadge(
                      bill.urgency_level,
                      bill.days_until_due
                    );
                    const isPaid = bill.current_month_status === "paid";
                    return (
                      <motion.div
                        key={bill.id}
                        layout
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 transition hover:border-white/[0.12]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-medium text-zinc-100">
                              {bill.name}
                            </p>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-500">
                            <span>
                              {bill.provider || BILL_CATEGORY_LABELS[bill.category]}
                            </span>
                            <span className="inline-flex items-center gap-1 text-zinc-400">
                              <Calendar className="h-3 w-3" />
                              {bill.due_date
                                ? `Vence ${formatShortDate(bill.due_date)}`
                                : `Día ${bill.due_day}`}
                            </span>
                            {toNumber(bill.my_share_percent) < 100 && (
                              <span className="text-zinc-400">
                                ({toNumber(bill.my_share_percent)}% de{" "}
                                {formatMoney(bill.total_bill_amount)})
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-semibold text-zinc-100 tabular-nums">
                            {formatMoney(bill.my_share_amount)}
                          </span>

                          {bill.payment_url && !isPaid && (
                            <a
                              href={bill.payment_url}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-xl border border-white/[0.08] p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
                              title="Abrir link de pago"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}

                          {!isPaid ? (
                            <button
                              type="button"
                              disabled={payingBillId === bill.id}
                              onClick={() => handlePayBill(bill.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#e86a33]/15 px-3 py-1.5 text-xs font-semibold text-[#e86a33] transition hover:bg-[#e86a33]/25 active:scale-95 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {payingBillId === bill.id ? "..." : "Pagar"}
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#e86a33]">
                              <CheckCircle2 className="h-4 w-4" />
                            </span>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Variable Categories & Recent Expenses Panel */}
          {(selectedSegment === "all" || selectedSegment === "variable") && (
            <div
              className={`glass-card rounded-3xl p-5 sm:p-6 ${
                selectedSegment === "variable" ? "lg:col-span-2" : ""
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Presupuesto Variable
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Gastado: {formatMoney(totals.variable_expenses_total)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate("variables")}
                  className="text-xs font-medium text-[#e86a33] transition hover:underline"
                >
                  Registrar gasto →
                </button>
              </div>

              {variableCategories.length === 0 ? (
                <EmptyMiniState
                  text="Crea categorías como Supermercado, Transporte u Ocio."
                  actionLabel="Configurar categorías"
                  onAction={() => onNavigate("variables")}
                />
              ) : (
                <div className="space-y-3.5">
                  {variableCategories.map((cat) => {
                    const barColor = getBudgetBarColor(cat.budget_status);
                    const pct = Math.min(100, toNumber(cat.usage_percent));
                    return (
                      <div
                        key={cat.id}
                        className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-zinc-100">
                              {cat.name}
                            </span>
                            <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-zinc-400">
                              {VARIABLE_TAG_LABELS[cat.tag] || cat.tag}
                            </span>
                          </div>
                          <span className="tabular-nums text-zinc-300">
                            <strong style={{ color: barColor }}>
                              {formatMoney(cat.spent_this_month)}
                            </strong>{" "}
                            / {formatMoney(cat.monthly_limit)}
                          </span>
                        </div>
                        <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white/[0.06]">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${pct}%` }}
                            transition={{
                              type: "spring",
                              stiffness: 120,
                              damping: 22,
                            }}
                            className="h-full rounded-full"
                            style={{ backgroundColor: barColor }}
                          />
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-500">
                          <span className="tabular-nums">
                            {toNumber(cat.usage_percent).toFixed(0)}% utilizado
                          </span>
                          <span>
                            {cat.budget_status === "exceeded"
                              ? "Límite superado"
                              : cat.budget_status === "warning"
                                ? "Cerca del límite (80%+)"
                                : `Restan ${formatMoney(cat.remaining_amount)}`}
                          </span>
                        </div>
                      </div>
                    );
                  })}

                  {/* Recent variable transactions when focused */}
                  {selectedSegment === "variable" && recentExpenses.length > 0 && (
                    <div className="mt-5 border-t border-white/[0.07] pt-4">
                      <h4 className="mb-3 text-xs font-medium uppercase tracking-wider text-zinc-400">
                        Últimos movimientos del mes
                      </h4>
                      <div className="space-y-2">
                        {recentExpenses.map((exp) => (
                          <div
                            key={exp.id}
                            className="flex items-center justify-between rounded-xl bg-white/[0.02] px-3.5 py-2.5 text-sm"
                          >
                            <div>
                              <p className="font-medium text-zinc-200">
                                {exp.description}
                              </p>
                              <p className="text-xs text-zinc-500">
                                {exp.category_name} · {formatShortDate(exp.date)}
                              </p>
                            </div>
                            <span className="font-semibold text-zinc-100 tabular-nums">
                              -{formatMoney(exp.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Available / Savings Focus Card */}
          {selectedSegment === "available" && (
            <div className="glass-card rounded-3xl border-[#e86a33]/20 p-6 lg:col-span-2">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-[#e86a33]/15 px-3 py-1 text-xs font-medium text-[#e86a33]">
                    <TrendingUp className="h-3.5 w-3.5" />
                    Salud Financiera del Mes
                  </div>
                  <h3 className="mt-3 text-xl font-semibold text-zinc-50">
                    {isOverBudget
                      ? `Tu presupuesto excede tu ingreso en ${formatMoney(totals.deficit_amount)}`
                      : `Tienes ${formatMoney(totals.available_balance)} libres para ahorro o metas`}
                  </h3>
                  <p className="mt-1 text-sm text-zinc-400">
                    Ingreso neto ({formatMoney(totals.monthly_net_income)}) − Gastos
                    fijos ({formatMoney(totals.fixed_bills_total)}) − Gastos variables (
                    {formatMoney(totals.variable_expenses_total)}).
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:min-w-[260px]">
                  <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                    <p className="text-xs text-zinc-400">Tasa de ahorro</p>
                    <p className="mt-1 text-2xl font-bold text-[#e86a33] tabular-nums">
                      {toNumber(totals.savings_rate_percent).toFixed(1)}%
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                    <p className="text-xs text-zinc-400">Comprometido</p>
                    <p className="mt-1 text-2xl font-bold text-zinc-100 tabular-nums">
                      {formatMoney(totals.total_outflows)}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
      </motion.div>

      {/* 6M / 12M Historical Savings vs Outflows Chart */}
      <MonthlyHistoryChart
        history={history}
        months={historyMonths}
        onChangeMonths={onChangeHistoryMonths}
        loading={loading}
      />
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  accent,
  iconBg,
  highlight = "",
  prefix = "",
  onClick,
}) {
  return (
    <motion.button
      type="button"
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.985 }}
      onClick={onClick}
      className={`glass-card-hover ${highlight} flex flex-col justify-between rounded-2xl p-4 text-left sm:p-5`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-400">{label}</span>
        <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${iconBg}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-3">
        <AnimatedCounter
          value={value}
          prefix={prefix}
          className={`text-xl font-bold tracking-tight sm:text-2xl ${accent}`}
        />
        <p className="mt-1 truncate text-[11px] text-zinc-500">{sub}</p>
      </div>
    </motion.button>
  );
}

function EmptyMiniState({ text, actionLabel, onAction }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] bg-white/[0.015] px-4 py-8 text-center">
      <p className="text-xs text-zinc-400">{text}</p>
      <button
        type="button"
        onClick={onAction}
        className="mt-3 text-xs font-semibold text-[#e86a33] transition hover:underline"
      >
        + {actionLabel}
      </button>
    </div>
  );
}

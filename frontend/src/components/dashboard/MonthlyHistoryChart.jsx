import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { TrendingUp } from "lucide-react";
import { formatMoney, toNumber } from "../../lib/format";

/**
 * Interactive 6- or 12-month financial trend chart (Outflows vs Net Savings).
 * Renders crisp rounded vertical bars with hover/tap tooltip and zero chart bloat.
 */
export default function MonthlyHistoryChart({
  history,
  months = 6,
  onChangeMonths,
  loading = false,
}) {
  const [activeIdx, setActiveIdx] = useState(null);

  const series = useMemo(() => history?.series || [], [history]);
  const averages = history?.averages || {};

  const maxValue = useMemo(() => {
    let peak = 1;
    for (const row of series) {
      peak = Math.max(
        peak,
        toNumber(row.income_net),
        toNumber(row.total_outflows),
        Math.abs(toNumber(row.net_savings))
      );
    }
    return peak * 1.1;
  }, [series]);

  const focused =
    activeIdx !== null && series[activeIdx]
      ? series[activeIdx]
      : series[series.length - 1] || null;

  return (
    <motion.section
      layout
      className="glass-card rounded-3xl p-5 shadow-glass sm:p-6"
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[#e86a33]" />
            <h2 className="text-base font-semibold tracking-tight text-zinc-50">
              Evolución Mensual ({months}M)
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            Toca o pasa el cursor sobre un mes para comparar gastos vs ahorro neto.
          </p>
        </div>

        {/* 6M / 12M Segmented Toggle */}
        <div className="flex items-center rounded-full border border-white/[0.08] bg-white/[0.03] p-1">
          {[6, 12].map((m) => {
            const active = months === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setActiveIdx(null);
                  onChangeMonths?.(m);
                }}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  active
                    ? "bg-[#e86a33] text-[#0f0d0b]"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {m}M
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected month readout strip */}
      {focused && (
        <div className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500">
              Mes activo
            </p>
            <p className="mt-0.5 text-sm font-semibold text-zinc-100">
              {focused.label}
              {focused.is_current && (
                <span className="ml-1.5 rounded bg-[#e86a33]/15 px-1.5 py-0.5 text-[9px] text-[#e86a33]">
                  Actual
                </span>
              )}
            </p>
          </div>
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500">
              Ingreso neto
            </p>
            <p className="mt-0.5 text-sm font-semibold text-zinc-100 tabular-nums">
              {formatMoney(focused.income_net)}
            </p>
          </div>
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500">
              Gastos totales
            </p>
            <p className="mt-0.5 text-sm font-semibold text-[#f59e0b] tabular-nums">
              {formatMoney(focused.total_outflows)}
            </p>
          </div>
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500">
              Ahorro neto
            </p>
            <p
              className={`mt-0.5 text-sm font-semibold tabular-nums ${
                focused.is_over_budget ? "text-[#ef4444]" : "text-[#e86a33]"
              }`}
            >
              {formatMoney(focused.net_savings)}
            </p>
          </div>
        </div>
      )}

      {/* Bar Chart */}
      <div className="relative">
        {loading && series.length === 0 ? (
          <div className="h-44 animate-pulse rounded-2xl bg-white/[0.03]" />
        ) : (
          <div
            className={`grid items-end gap-2 pt-3 ${
              months === 12 ? "grid-cols-12" : "grid-cols-6"
            }`}
            style={{ minHeight: "172px" }}
          >
            {series.map((row, idx) => {
              const outflowH = Math.max(
                4,
                Math.min(100, (toNumber(row.total_outflows) / maxValue) * 100)
              );
              const savedVal = Math.max(0, toNumber(row.net_savings));
              const savingsH = Math.max(
                4,
                Math.min(100, (savedVal / maxValue) * 100)
              );
              const isSelected =
                activeIdx === idx ||
                (activeIdx === null && idx === series.length - 1);

              return (
                <button
                  key={row.month}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onFocus={() => setActiveIdx(idx)}
                  onClick={() => setActiveIdx(idx)}
                  className="group flex flex-col items-center gap-2 focus:outline-none"
                >
                  <div
                    className={`flex h-36 w-full items-end justify-center gap-1 rounded-xl px-0.5 pb-1 transition ${
                      isSelected ? "bg-white/[0.05]" : "hover:bg-white/[0.03]"
                    }`}
                  >
                    {/* Outflows bar */}
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: `${outflowH}%` }}
                      transition={{ type: "spring", stiffness: 120, damping: 20 }}
                      className={`w-2 rounded-t-full sm:w-2.5 ${
                        row.is_over_budget ? "bg-[#ef4444]" : "bg-[#f59e0b]/85"
                      }`}
                      title={`Gastos: ${formatMoney(row.total_outflows)}`}
                    />
                    {/* Net savings bar */}
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: `${savingsH}%` }}
                      transition={{
                        type: "spring",
                        stiffness: 120,
                        damping: 20,
                        delay: 0.04,
                      }}
                      className={`w-2 rounded-t-full sm:w-2.5 ${
                        row.is_over_budget ? "bg-white/10" : "bg-[#e86a33]"
                      }`}
                      title={`Ahorro: ${formatMoney(row.net_savings)}`}
                    />
                  </div>
                  <span
                    className={`truncate text-[10px] font-medium transition ${
                      isSelected ? "text-[#e86a33]" : "text-zinc-500"
                    }`}
                  >
                    {months === 12 ? row.label.slice(0, 3) : row.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Legend + Averages footer */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3.5 text-[11px] text-zinc-400">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#f59e0b]" />
            Gastos
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#e86a33]" />
            Ahorro
          </span>
        </div>
        <div className="tabular-nums">
          Promedio {months}M:{" "}
          <strong className="text-zinc-200">
            {formatMoney(averages.avg_outflows)}
          </strong>{" "}
          gastos ·{" "}
          <strong className="text-[#e86a33]">
            {formatMoney(averages.avg_savings)}
          </strong>{" "}
          ahorro
        </div>
      </div>
    </motion.section>
  );
}

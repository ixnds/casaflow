import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import AnimatedCounter from "./AnimatedCounter";
import { formatMoney, toNumber } from "../../lib/format";

/**
 * Interactive SVG Donut Ring showing the 100% monthly income distribution:
 * - Gastos Fijos
 * - Gastos Variables
 * - Disponible / Ahorro
 *
 * Tapping any segment smoothly highlights it and filters the detail view below.
 */
export default function InteractiveRingChart({
  segments = [],
  totals = {},
  selectedKey = "all",
  onSelectSegment,
}) {
  const [hoveredKey, setHoveredKey] = useState(null);

  const size = 248;
  const strokeWidth = 22;
  const radius = (size - strokeWidth) / 2 - 6;
  const circumference = 2 * Math.PI * radius;

  const computedArcs = useMemo(() => {
    let accumulatedPct = 0;
    const gapPct = segments.filter((s) => toNumber(s.percent) > 0).length > 1 ? 1.4 : 0;

    return segments.map((seg) => {
      const pct = Math.max(0, toNumber(seg.percent));
      const drawPct = Math.max(0, pct - (pct > gapPct ? gapPct : 0));
      const dashLength = (drawPct / 100) * circumference;
      const offset = -((accumulatedPct / 100) * circumference);
      accumulatedPct += pct;
      return {
        ...seg,
        pct,
        dashLength,
        offset,
      };
    });
  }, [segments, circumference]);

  const activeFocusKey = hoveredKey || (selectedKey !== "all" ? selectedKey : null);
  const activeSegment = computedArcs.find((s) => s.key === activeFocusKey);

  const isOverBudget = Boolean(totals.is_over_budget);
  const centerLabel = activeSegment
    ? activeSegment.label
    : isOverBudget
      ? "Déficit del Mes"
      : "Disponible / Ahorro";

  const centerAmount = activeSegment
    ? activeSegment.amount
    : isOverBudget
      ? totals.deficit_amount
      : totals.available_balance;

  const centerSubtext = activeSegment
    ? `${toNumber(activeSegment.percent).toFixed(1)}% del presupuesto`
    : isOverBudget
      ? "Excede tu ingreso neto mensual"
      : `${toNumber(totals.savings_rate_percent).toFixed(1)}% de tu ingreso neto`;

  const centerColorClass = activeSegment
    ? activeSegment.key === "available"
      ? "text-[#e86a33]"
      : activeSegment.color === "#ef4444"
        ? "text-[#ef4444]"
        : activeSegment.key === "variable"
          ? "text-[#f59e0b]"
          : "text-zinc-100"
    : isOverBudget
      ? "text-[#ef4444]"
      : "text-[#e86a33]";

  const handleToggle = (key) => {
    if (!onSelectSegment) return;
    onSelectSegment(selectedKey === key ? "all" : key);
  };

  return (
    <div className="flex flex-col items-center gap-6 lg:flex-row lg:items-center lg:justify-between">
      {/* Interactive SVG Donut */}
      <div className="relative flex items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="overflow-visible select-none"
        >
          {/* Ambient track ring */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth={strokeWidth}
          />

          {/* Segments rotated so 0 starts at 12 o'clock */}
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            {computedArcs.map((arc) => {
              if (arc.pct <= 0) return null;
              const isSelected = selectedKey === arc.key;
              const isDimmed =
                activeFocusKey !== null && activeFocusKey !== arc.key;
              return (
                <motion.circle
                  key={arc.key}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={arc.color}
                  strokeLinecap="round"
                  initial={{
                    strokeDasharray: `0 ${circumference}`,
                    strokeDashoffset: arc.offset,
                  }}
                  animate={{
                    strokeDasharray: `${arc.dashLength} ${circumference}`,
                    strokeDashoffset: arc.offset,
                    strokeWidth: isSelected || hoveredKey === arc.key ? strokeWidth + 4 : strokeWidth,
                    opacity: isDimmed ? 0.28 : 1,
                  }}
                  transition={{
                    type: "spring",
                    stiffness: 110,
                    damping: 20,
                  }}
                  style={{
                    cursor: "pointer",
                    filter:
                      isSelected || hoveredKey === arc.key
                        ? `drop-shadow(0 0 12px ${arc.color}55)`
                        : "none",
                  }}
                  onMouseEnter={() => setHoveredKey(arc.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onClick={() => handleToggle(arc.key)}
                />
              );
            })}
          </g>
        </svg>

        {/* Center Readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
          <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-400">
            {centerLabel}
          </span>
          <AnimatedCounter
            value={centerAmount}
            className={`mt-1 text-2xl font-bold tracking-tight ${centerColorClass}`}
            prefix={isOverBudget && !activeSegment ? "-" : ""}
          />
          <span className="mt-1 text-xs text-zinc-400">{centerSubtext}</span>
          {selectedKey !== "all" && (
            <span className="mt-2 rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[10px] font-medium text-zinc-300">
              Toca de nuevo para ver todo
            </span>
          )}
        </div>
      </div>

      {/* Interactive Segment Selector Pills */}
      <div className="flex w-full flex-1 flex-col gap-2.5">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-[0.12em] text-zinc-400">
            Distribución del 100%
          </span>
          {selectedKey !== "all" && (
            <button
              type="button"
              onClick={() => onSelectSegment("all")}
              className="text-xs font-medium text-[#e86a33] transition hover:underline"
            >
              Mostrar todo
            </button>
          )}
        </div>

        {computedArcs.map((seg) => {
          const isSelected = selectedKey === seg.key;
          return (
            <motion.button
              key={seg.key}
              type="button"
              layout
              whileTap={{ scale: 0.985 }}
              onMouseEnter={() => setHoveredKey(seg.key)}
              onMouseLeave={() => setHoveredKey(null)}
              onClick={() => handleToggle(seg.key)}
              className={`group flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition-all ${
                isSelected
                  ? "border-white/20 bg-white/[0.08] shadow-glass"
                  : "border-white/[0.07] bg-white/[0.02] hover:border-white/[0.14] hover:bg-white/[0.05]"
              }`}
            >
              <div className="flex items-center gap-3">
                <span
                  className="h-3 w-3 rounded-full transition-transform group-hover:scale-125"
                  style={{
                    backgroundColor: seg.color,
                    boxShadow: `0 0 12px ${seg.color}66`,
                  }}
                />
                <div>
                  <p className="text-sm font-medium text-zinc-100">
                    {seg.label}
                  </p>
                  <p className="text-xs text-zinc-400 tabular-nums">
                    {seg.pct.toFixed(1)}% del total
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold text-zinc-100 tabular-nums">
                  {formatMoney(seg.amount)}
                </p>
                <p className="text-[11px] text-zinc-500">
                  {isSelected ? "Filtrando detalle" : "Ver detalle →"}
                </p>
              </div>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}

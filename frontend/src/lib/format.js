/**
 * Currency, percentage, date, and semantic label helpers for CasaFlow.
 * Displays API Decimal strings cleanly without losing precision.
 */

const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function toNumber(decimalString) {
  const n = Number.parseFloat(decimalString ?? "0");
  return Number.isFinite(n) ? n : 0;
}

export function formatMoney(value) {
  return currencyFormatter.format(toNumber(value));
}

export function formatPercent(value, digits = 1) {
  const n = toNumber(value);
  return `${n.toFixed(digits)}%`;
}

export function getCurrentMonthKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function shiftMonthKey(monthKey, delta) {
  const [y, m] = monthKey.split("-").map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
}

const MONTHS_ES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

export function formatMonthLabel(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  return `${MONTHS_ES[(m || 1) - 1]} ${y}`;
}

export function formatShortDate(isoDate) {
  if (!isoDate) return "—";
  const parts = isoDate.slice(0, 10).split("-").map(Number);
  if (parts.length !== 3) return isoDate;
  const [, m, d] = parts;
  return `${d} ${MONTHS_ES[(m || 1) - 1].slice(0, 3)}`;
}

export const INCOME_TYPE_LABELS = {
  monthly_fixed: "Sueldo Fijo Mensual",
  biweekly: "Quincenal / Biweekly",
  hourly: "Por Hora",
};

export const BILL_CATEGORY_LABELS = {
  housing: "Arriendo / Vivienda",
  utilities: "Luz / Agua / Gas",
  insurance: "Seguro Arrendatario / Hogar",
  vehicle_insurance: "Seguro de Vehículo",
  vehicle_payment: "Auto / Cuota / Gasolina",
  parking: "Estacionamiento / Parking",
  internet: "Internet Hogar",
  phone: "Plan Celular",
  gym: "Gimnasio / Salud",
  subscription: "Suscripciones",
  other: "Otros",
};

export const VARIABLE_TAG_LABELS = {
  essential: "Esencial",
  leisure: "Ocio",
  personal_growth: "Crecimiento",
  savings: "Ahorro",
};

export function getBudgetBarColor(status) {
  if (status === "exceeded") return "#ef4444";
  if (status === "warning") return "#f59e0b";
  return "#e86a33";
}

export function getUrgencyBadge(urgency, daysUntilDue) {
  if (urgency === "paid") {
    return {
      label: "Pagado",
      className: "bg-[#e86a33]/15 text-[#e86a33] border-[#e86a33]/25",
    };
  }
  if (urgency === "overdue") {
    const overdueDays = Math.abs(daysUntilDue || 0);
    return {
      label: overdueDays > 0 ? `Vencido hace ${overdueDays}d` : "Vencido",
      className: "bg-[#ef4444]/15 text-[#ef4444] border-[#ef4444]/25",
    };
  }
  if (urgency === "due_soon") {
    return {
      label: daysUntilDue === 0 ? "Vence hoy" : `Vence en ${daysUntilDue}d`,
      className: "bg-[#f59e0b]/15 text-[#f59e0b] border-[#f59e0b]/25",
    };
  }
  return {
    label: daysUntilDue > 0 ? `En ${daysUntilDue} días` : "Próximo",
    className: "bg-white/[0.06] text-zinc-300 border-white/[0.1]",
  };
}

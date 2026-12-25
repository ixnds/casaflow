import {
  ArrowRight,
  BellRing,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  Mail,
  Plug,
  Wallet,
} from "lucide-react";
import SlideOverDrawer from "./SlideOverDrawer";

const STEPS = [
  {
    number: "1",
    tab: "incomes",
    icon: Wallet,
    title: "Configura tu sueldo",
    desc: "Elige si ganas fijo mensual, quincenal o por hora (con descuentos/impuestos). Eso define tu ingreso neto real.",
    cta: "Ir a Ingresos",
  },
  {
    number: "2",
    tab: "fixed-bills",
    icon: Building2,
    title: "Agrega los gastos fijos del depa",
    desc: "Registra arriendo, luz, internet o seguro. Si compartes el depa, toca el botón 50% y fija el día de vencimiento (editable en 1 clic).",
    cta: "Ir a Gastos Fijos",
  },
  {
    number: "3",
    tab: "variables",
    icon: CreditCard,
    title: "Controla tus variables",
    desc: "Crea categorías (Supermercado, Transporte, Ocio) con límite mensual. Las barras cambian a ámbar al 80% y rojo al 100%.",
    cta: "Ir a Variables",
  },
  {
    number: "4",
    tab: "rules",
    icon: Mail,
    title: "Reglas de correo (EPCOR, Telus…)",
    desc: "Indica qué remitentes o palabras clave corresponden a cada gasto fijo para que los correos se vinculen solos.",
    cta: "Ir a Reglas Correo",
  },
  {
    number: "5",
    tab: "integrations",
    icon: Plug,
    title: "Conecta Gmail, Gemini y Calendar",
    desc: "Activa el escaneo de Gmail IMAP con App Password, la extracción IA y los recordatorios automáticos en Google Calendar (3 días antes y el mismo día).",
    cta: "Ir a Conexiones",
  },
  {
    number: "6",
    tab: "alerts",
    icon: BellRing,
    title: "Revisa Avisos y marca Pagado",
    desc: "Cuando llega un bill (o usas Simular llegada de bill), confirmas el monto/fecha y al marcar Pagado se actualiza tu resumen y el evento con [PAGADO].",
    cta: "Ir a Avisos",
  },
];

export default function WorkflowGuideDrawer({ open, onClose, onNavigate }) {
  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title="¿Cómo funciona DepFlow?"
      subtitle="Sigue este flujo en 6 pasos para dominar tu presupuesto y automatizar los bills del depa."
    >
      <div className="space-y-3">
        {STEPS.map((step) => {
          const Icon = step.icon;
          return (
            <button
              key={step.number}
              type="button"
              onClick={() => {
                onNavigate(step.tab);
                onClose();
              }}
              className="group flex w-full items-start gap-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 text-left transition hover:border-[#e86a33]/40 hover:bg-white/[0.05]"
            >
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e86a33]/12 text-[#e86a33]">
                <Icon className="h-5 w-5" />
                <span className="absolute -left-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#e86a33] text-[10px] font-bold text-[#0f0d0b]">
                  {step.number}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-zinc-100">
                  {step.title}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  {step.desc}
                </p>
                <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#e86a33] transition group-hover:translate-x-0.5">
                  {step.cta}
                  <ArrowRight className="h-3 w-3" />
                </span>
              </div>
            </button>
          );
        })}

        <div className="mt-4 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4 text-xs text-zinc-400">
          <div className="flex items-center gap-2 font-semibold text-zinc-200">
            <Calendar className="h-4 w-4 text-[#e86a33]" />
            Sobre fechas y meses
          </div>
          <p className="mt-1.5 leading-relaxed">
            Usa el selector de mes arriba para navegar entre meses o pulsa{" "}
            <strong className="text-zinc-200">Hoy</strong> para volver al mes
            actual. Puedes cambiar la fecha de vencimiento de cualquier gasto
            fijo o alerta con el ícono de calendario.
          </p>
          <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[#e86a33]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Todos los cálculos usan aritmética Decimal exacta.
          </div>
        </div>
      </div>
    </SlideOverDrawer>
  );
}

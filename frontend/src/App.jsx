import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Bell,
  Building2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  MailCheck,
  Plug,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ToastProvider, useToast } from "./context/ToastContext";
import AuthScreen from "./components/auth/AuthScreen";
import DashboardView from "./components/dashboard/DashboardView";
import IncomesView from "./components/incomes/IncomesView";
import FixedBillsView from "./components/bills/FixedBillsView";
import VariableExpensesView from "./components/variables/VariableExpensesView";
import BillAlertsView from "./components/alerts/BillAlertsView";
import EmailRulesView from "./components/rules/EmailRulesView";
import IntegrationsView from "./components/integrations/IntegrationsView";
import WorkflowGuideDrawer from "./components/ui/WorkflowGuideDrawer";
import DepFlowLogo from "./components/ui/DepFlowLogo";
import { api } from "./lib/api";
import {
  formatMonthLabel,
  getCurrentMonthKey,
  shiftMonthKey,
} from "./lib/format";

const NAV_ITEMS = [
  {
    id: "dashboard",
    label: "Resumen",
    subtitle: "Vista general de tu dinero, vencimientos y ahorro del mes",
    icon: LayoutDashboard,
    group: "Finanzas",
    mobile: true,
  },
  {
    id: "incomes",
    label: "Ingresos",
    subtitle: "Sueldo fijo, quincenal o por hora con descuentos",
    icon: Wallet,
    group: "Finanzas",
    mobile: true,
  },
  {
    id: "fixed-bills",
    label: "Depa",
    subtitle: "Gastos fijos compartidos (50%/100%) y fechas de pago",
    icon: Building2,
    group: "Finanzas",
    mobile: true,
  },
  {
    id: "variables",
    label: "Variables",
    subtitle: "Categorías y movimientos diarios con alerta 80% / 100%",
    icon: CreditCard,
    group: "Finanzas",
    mobile: true,
  },
  {
    id: "alerts",
    label: "Avisos",
    subtitle: "Bandeja de facturas detectadas y simulador en vivo",
    icon: Bell,
    group: "Automatización",
    mobile: true,
  },
  {
    id: "rules",
    label: "Reglas Correo",
    subtitle: "Vincula remitentes (EPCOR, Telus, RentCafe) a tus gastos fijos",
    icon: MailCheck,
    group: "Automatización",
    mobile: false,
  },
  {
    id: "integrations",
    label: "Conexiones",
    subtitle: "Conecta Gmail IMAP, Gemini IA y Google Calendar",
    icon: Plug,
    group: "Automatización",
    mobile: false,
  },
];

function CasaFlowShell() {
  const { user, loading: authLoading, logout } = useAuth();
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = useState("dashboard");
  const [monthKey, setMonthKey] = useState(getCurrentMonthKey);
  const [loadingData, setLoadingData] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const [summary, setSummary] = useState(null);
  const [history, setHistory] = useState(null);
  const [historyMonths, setHistoryMonths] = useState(6);
  const [incomes, setIncomes] = useState([]);
  const [fixedBills, setFixedBills] = useState([]);
  const [variableCategories, setVariableCategories] = useState([]);
  const [variableExpenses, setVariableExpenses] = useState([]);
  const [emailRules, setEmailRules] = useState([]);
  const [billAlerts, setBillAlerts] = useState([]);
  const [integrationsStatus, setIntegrationsStatus] = useState(null);

  const refreshAll = useCallback(
    async (targetMonth = monthKey, targetHistoryMonths = historyMonths) => {
      if (!user) return;
      setLoadingData(true);
      try {
        const [sum, hist, inc, bills, cats, exps, rules, alerts, intStatus] = await Promise.all([
          api.getDashboardSummary(targetMonth),
          api.getDashboardHistory(targetHistoryMonths).catch(() => null),
          api.listIncomes(),
          api.listFixedBills(),
          api.listVariableCategories(targetMonth),
          api.listVariableExpenses({ month: targetMonth }),
          api.listEmailRules(),
          api.listBillAlerts(),
          api.getIntegrationsStatus().catch(() => null),
        ]);
        setSummary(sum);
        if (hist) setHistory(hist);
        setIncomes(inc);
        setFixedBills(bills);
        setVariableCategories(cats);
        setVariableExpenses(exps);
        setEmailRules(rules);
        setBillAlerts(alerts);
        if (intStatus) setIntegrationsStatus(intStatus);
      } catch (err) {
        pushToast(err.message || "Error al sincronizar datos.", "error");
      } finally {
        setLoadingData(false);
      }
    },
    [user, monthKey, historyMonths, pushToast]
  );

  const handleChangeHistoryMonths = useCallback(
    async (m) => {
      setHistoryMonths(m);
      try {
        const hist = await api.getDashboardHistory(m);
        setHistory(hist);
      } catch {
        // Non-blocking
      }
    },
    []
  );

  useEffect(() => {
    if (user) {
      refreshAll(monthKey);
    }
  }, [user, monthKey, refreshAll]);

  const handleMarkBillPaid = async (billId) => {
    try {
      const res = await api.markFixedBillPaid(billId, {
        billing_month: `${monthKey}-01`,
      });
      pushToast(
        `${res.fixed_bill.name} marcado como pagado (${res.payment.amount_paid}).`,
        "success"
      );
      await refreshAll(monthKey);
    } catch (err) {
      pushToast(err.message || "No se pudo marcar como pagado.", "error");
    }
  };

  const handleSimulateBill = async () => {
    setSimulating(true);
    try {
      const res = await api.simulateBillArrival({});
      const provider =
        res.alert?.detected_provider || res.alert?.fixed_bill_name || "Nuevo bill";
      const amount = res.alert?.detected_total_amount || "";
      pushToast(
        `Bill simulado recibido: ${provider} ${amount ? `($${amount})` : ""} · parser: ${res.parser_used}.`,
        "warning",
        4500
      );
      await refreshAll(monthKey);
    } catch (err) {
      pushToast(err.message || "Error al simular llegada de bill.", "error");
    } finally {
      setSimulating(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0f0d0b]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/10 border-t-[#e86a33]" />
          <span className="text-xs tracking-wider text-zinc-500">
            Cargando DepFlow...
          </span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const unreadCount = summary?.alerts?.unread_count || 0;
  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];
  const currentMonthKey = getCurrentMonthKey();
  const isCurrentMonth = monthKey === currentMonthKey;

  const renderNavGroup = (groupName) => (
    <div key={groupName} className="space-y-1">
      <p className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
        {groupName}
      </p>
      {NAV_ITEMS.filter((item) => item.group === groupName).map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`relative flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
              isActive
                ? "text-[#0f0d0b]"
                : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
            }`}
          >
            {isActive && (
              <motion.div
                layoutId="desktop-nav-pill"
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
                className="absolute inset-0 rounded-xl bg-[#e86a33]"
              />
            )}
            <span className="relative z-10 flex items-center gap-3">
              <Icon className="h-4 w-4" />
              {item.label}
            </span>
            {item.id === "alerts" && unreadCount > 0 && (
              <span
                className={`relative z-10 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                  isActive
                    ? "bg-[#0f0d0b]/20 text-[#0f0d0b]"
                    : "bg-[#f59e0b]/20 text-[#f59e0b]"
                }`}
              >
                {unreadCount}
              </span>
            )}
            {item.id === "integrations" &&
              !integrationsStatus?.gmail_imap?.configured && (
                <span
                  className={`relative z-10 h-2 w-2 rounded-full ${
                    isActive ? "bg-[#0f0d0b]/50" : "bg-[#f59e0b]"
                  }`}
                  title="Pendiente de configurar"
                />
              )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="casaflow-ambient flex min-h-screen bg-[#0f0d0b] text-zinc-100">
      {/* Desktop Sidebar Rail */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-white/[0.07] bg-[#0e0e0e]/80 p-5 backdrop-blur-xl md:sticky md:top-0 md:flex md:h-screen md:overflow-y-auto">
        <div>
          {/* Brand */}
          <div className="mb-5 px-1">
            <DepFlowLogo size={40} showWordmark subtitle="Control Financiero" />
          </div>

          {/* Grouped Nav Links */}
          <nav className="space-y-2">
            {renderNavGroup("Finanzas")}
            {renderNavGroup("Automatización")}
          </nav>

          {/* Guide button */}
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="mt-5 flex w-full items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-2.5 text-xs font-medium text-zinc-300 transition hover:border-[#e86a33]/35 hover:text-[#e86a33]"
          >
            <HelpCircle className="h-4 w-4 text-[#e86a33]" />
            ¿Cómo funciona la app?
          </button>
        </div>

        {/* User Profile Footer */}
        <div className="border-t border-white/[0.07] pt-4">
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/[0.03] px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-zinc-100">
                {user.first_name || user.username}
              </p>
              <p className="truncate text-[11px] text-zinc-500">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-100"
              title="Cerrar sesión"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Bar */}
        <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#0f0d0b]/80 backdrop-blur-xl">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="md:hidden">
                <DepFlowLogo size={32} />
              </div>
              <div>
                <h2 className="text-base font-semibold tracking-tight text-zinc-50 sm:text-lg">
                  {activeNav.label}
                </h2>
                <p className="hidden text-[11px] text-zinc-500 sm:block">
                  {activeNav.subtitle}
                </p>
              </div>
            </div>

            {/* Month Switcher + Actions */}
            <div className="flex items-center gap-2">
              {!isCurrentMonth && (
                <button
                  type="button"
                  onClick={() => setMonthKey(currentMonthKey)}
                  className="hidden rounded-full border border-[#e86a33]/35 bg-[#e86a33]/12 px-2.5 py-1 text-[11px] font-semibold text-[#e86a33] transition hover:bg-[#e86a33]/20 sm:inline-flex"
                  title="Volver al mes actual"
                >
                  Hoy
                </button>
              )}
              <div className="flex items-center rounded-full border border-white/[0.09] bg-white/[0.03] px-1 py-1">
                <button
                  type="button"
                  onClick={() => setMonthKey((m) => shiftMonthKey(m, -1))}
                  className="rounded-full p-1 text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-100"
                  aria-label="Mes anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-[100px] text-center text-xs font-medium text-zinc-200 sm:min-w-[116px]">
                  {formatMonthLabel(monthKey)}
                </span>
                <button
                  type="button"
                  onClick={() => setMonthKey((m) => shiftMonthKey(m, 1))}
                  className="rounded-full p-1 text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-100"
                  aria-label="Mes siguiente"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 text-zinc-400 transition hover:bg-white/[0.08] hover:text-[#e86a33] md:hidden"
                title="¿Cómo funciona?"
              >
                <HelpCircle className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => refreshAll(monthKey)}
                disabled={loadingData}
                className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-100"
                title="Actualizar datos"
              >
                <RefreshCw
                  className={`h-4 w-4 ${loadingData ? "animate-spin text-[#e86a33]" : ""}`}
                />
              </button>

              {/* Mobile quick access to Connections, Rules & Logout */}
              <button
                type="button"
                onClick={() => setActiveTab("integrations")}
                className={`rounded-xl border p-2 transition md:hidden ${
                  activeTab === "integrations"
                    ? "border-[#e86a33]/40 bg-[#e86a33]/15 text-[#e86a33]"
                    : "border-white/[0.08] bg-white/[0.03] text-zinc-400"
                }`}
                title="Conexiones Gmail y Calendar"
              >
                <Plug className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("rules")}
                className={`hidden rounded-xl border p-2 transition sm:inline-flex md:hidden ${
                  activeTab === "rules"
                    ? "border-[#e86a33]/40 bg-[#e86a33]/15 text-[#e86a33]"
                    : "border-white/[0.08] bg-white/[0.03] text-zinc-400"
                }`}
                title="Reglas de correo"
              >
                <MailCheck className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={logout}
                className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 text-zinc-400 md:hidden"
                title="Cerrar sesión"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Active View */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 sm:px-6 md:pb-12">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            {activeTab === "dashboard" && (
              <DashboardView
                summary={summary}
                history={history}
                historyMonths={historyMonths}
                onChangeHistoryMonths={handleChangeHistoryMonths}
                loading={loadingData}
                rulesCount={emailRules.length}
                integrationsStatus={integrationsStatus}
                onNavigate={setActiveTab}
                onOpenGuide={() => setGuideOpen(true)}
                onMarkBillPaid={handleMarkBillPaid}
                onSimulateBill={handleSimulateBill}
                simulating={simulating}
              />
            )}
            {activeTab === "incomes" && (
              <IncomesView
                incomes={incomes}
                onRefresh={() => refreshAll(monthKey)}
              />
            )}
            {activeTab === "fixed-bills" && (
              <FixedBillsView
                bills={fixedBills}
                onRefresh={() => refreshAll(monthKey)}
                onMarkBillPaid={handleMarkBillPaid}
              />
            )}
            {activeTab === "variables" && (
              <VariableExpensesView
                categories={variableCategories}
                expenses={variableExpenses}
                onRefresh={() => refreshAll(monthKey)}
              />
            )}
            {activeTab === "alerts" && (
              <BillAlertsView
                alerts={billAlerts}
                bills={fixedBills}
                onRefresh={() => refreshAll(monthKey)}
                onSimulateBill={handleSimulateBill}
                simulating={simulating}
              />
            )}
            {activeTab === "rules" && (
              <EmailRulesView
                rules={emailRules}
                bills={fixedBills}
                onRefresh={() => refreshAll(monthKey)}
              />
            )}
            {activeTab === "integrations" && (
              <IntegrationsView
                onNavigate={setActiveTab}
                onRefreshAll={() => refreshAll(monthKey)}
              />
            )}
          </motion.div>
        </main>
      </div>

      {/* Interactive Workflow Guide Drawer */}
      <WorkflowGuideDrawer
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onNavigate={setActiveTab}
      />

      {/* Mobile Floating Glass Bottom Dock (PWA safe-area aware) */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#101010]/90 px-2 pt-2 backdrop-blur-xl pb-safe md:hidden">
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
          {NAV_ITEMS.filter((i) => i.mobile).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center rounded-2xl py-2 transition ${
                  isActive ? "text-[#e86a33]" : "text-zinc-500"
                }`}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" />
                  {item.id === "alerts" && unreadCount > 0 && (
                    <span className="absolute -right-1.5 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#f59e0b] px-1 text-[9px] font-bold text-[#0f0d0b] tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </div>
                <span className="mt-1 text-[10px] font-medium">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <CasaFlowShell />
      </AuthProvider>
    </ToastProvider>
  );
}

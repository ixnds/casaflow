import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Lock, Mail, ShieldCheck, Sparkles, User } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import DepFlowLogo from "../ui/DepFlowLogo";

export default function AuthScreen() {
  const { login, register } = useAuth();
  const { pushToast } = useToast();

  const [mode, setMode] = useState("login");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    username: "",
    email: "",
    first_name: "",
    password: "",
  });

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (error) setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      if (mode === "login") {
        await login(form.username.trim(), form.password);
        pushToast("Bienvenido de vuelta a DepFlow.", "success");
      } else {
        await register({
          username: form.username.trim(),
          email: form.email.trim(),
          first_name: form.first_name.trim(),
          password: form.password,
        });
        pushToast("Cuenta creada. ¡Bienvenido a DepFlow!", "success");
      }
    } catch (err) {
      setError(err.message || "Revisa tus credenciales e intenta nuevamente.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="casaflow-ambient relative flex min-h-screen flex-col items-center justify-center bg-[#0f0d0b] px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
        className="w-full max-w-md"
      >
        {/* Brand Header */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex justify-center">
            <DepFlowLogo size={58} />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">
            Dep<span className="text-[#e86a33]">Flow</span>
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Inteligencia financiera minimalista para tu departamento.
          </p>
        </div>

        {/* Auth Glass Card */}
        <div className="glass-card rounded-3xl p-6 shadow-glass sm:p-7">
          {/* Segmented Mode Toggle */}
          <div className="mb-6 grid grid-cols-2 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-1">
            {[
              { id: "login", label: "Iniciar sesión" },
              { id: "register", label: "Crear cuenta" },
            ].map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMode(tab.id);
                    setError("");
                  }}
                  className={`relative rounded-xl py-2 text-sm font-medium transition-colors ${
                    active ? "text-[#0f0d0b]" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="auth-tab-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-[#e86a33]"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="label-fintech" htmlFor="auth-username">
                Usuario
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  id="auth-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={form.username}
                  onChange={(e) => updateField("username", e.target.value)}
                  placeholder="tomas"
                  className="input-fintech pl-10"
                />
              </div>
            </div>

            <AnimatePresence initial={false}>
              {mode === "register" && (
                <motion.div
                  key="register-extra"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-4 overflow-hidden"
                >
                  <div>
                    <label className="label-fintech" htmlFor="auth-name">
                      Nombre
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      value={form.first_name}
                      onChange={(e) => updateField("first_name", e.target.value)}
                      placeholder="Tomás"
                      className="input-fintech"
                    />
                  </div>
                  <div>
                    <label className="label-fintech" htmlFor="auth-email">
                      Correo electrónico
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                      <input
                        id="auth-email"
                        type="email"
                        required={mode === "register"}
                        autoComplete="email"
                        value={form.email}
                        onChange={(e) => updateField("email", e.target.value)}
                        placeholder="tomas@correo.com"
                        className="input-fintech pl-10"
                      />
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div>
              <label className="label-fintech" htmlFor="auth-password">
                Contraseña
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  value={form.password}
                  onChange={(e) => updateField("password", e.target.value)}
                  placeholder="••••••••"
                  className="input-fintech pl-10"
                />
              </div>
            </div>

            {error && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/10 px-3.5 py-2.5 text-xs font-medium text-[#fca5a5]"
              >
                {error}
              </motion.div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary mt-2 w-full py-3"
            >
              <span>
                {submitting
                  ? "Procesando..."
                  : mode === "login"
                    ? "Entrar a mi panel"
                    : "Crear mi cuenta"}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {/* Trust footer */}
          <div className="mt-6 flex items-center justify-between border-t border-white/[0.07] pt-4 text-[11px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#e86a33]" />
              Precisión Decimal exacta
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[#f59e0b]" />
              Alertas Gemini + Calendar
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

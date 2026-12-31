import { useState } from "react";
import { motion } from "framer-motion";
import { Edit3, MailCheck, Plus, Trash2 } from "lucide-react";
import SlideOverDrawer from "../ui/SlideOverDrawer";
import { api } from "../../lib/api";
import { useToast } from "../../context/ToastContext";

const PRESETS = [
  { label: "EPCOR (Luz/Agua)", sender: "no-reply@epcor.com", keyword: "ebill" },
  { label: "TELUS (e.Bill exacto)", sender: "telusbilling@info.telus.com", keyword: "e.Bill" },
  { label: "Apollo (Seguro Depa)", sender: "apollocover.com", keyword: "apollo" },
  { label: "RentCafe (Arriendo)", sender: "rentcafe.com", keyword: "payment" },
];

export default function EmailRulesView({ rules = [], bills = [], onRefresh }) {
  const { pushToast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    fixed_bill: "",
    sender_pattern: "",
    keyword: "",
    is_active: true,
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      fixed_bill: String(bills[0]?.id || ""),
      sender_pattern: "",
      keyword: "",
      is_active: true,
    });
    setDrawerOpen(true);
  };

  const openEdit = (rule) => {
    setEditing(rule);
    setForm({
      fixed_bill: String(rule.fixed_bill),
      sender_pattern: rule.sender_pattern || "",
      keyword: rule.keyword || "",
      is_active: rule.is_active,
    });
    setDrawerOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        fixed_bill: Number(form.fixed_bill),
        sender_pattern: form.sender_pattern.trim(),
        keyword: form.keyword.trim(),
        is_active: form.is_active,
      };
      if (editing) {
        await api.updateEmailRule(editing.id, payload);
        pushToast("Regla de correo actualizada.", "success");
      } else {
        await api.createEmailRule(payload);
        pushToast("Regla de correo creada.", "success");
      }
      setDrawerOpen(false);
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "Error al guardar regla.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rule) => {
    if (!window.confirm("¿Eliminar esta regla de detección de correos?")) return;
    try {
      await api.deleteEmailRule(rule.id);
      pushToast("Regla eliminada.", "info");
      await onRefresh();
    } catch (err) {
      pushToast(err.message || "No se pudo eliminar.", "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="text-xs font-medium uppercase tracking-[0.12em] text-zinc-400">
            Automatización Gmail IMAP & Webhooks
          </span>
          <h2 className="mt-1 text-xl font-semibold text-zinc-50">
            Reglas de Detección de Correos
          </h2>
          <p className="mt-1 text-xs text-zinc-400">
            Vincula remitentes o palabras clave (epcor, telus, apollo, rentcafe)
            con tus gastos fijos del departamento.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          disabled={bills.length === 0}
          className="btn-primary shrink-0"
        >
          <Plus className="h-4 w-4" />
          Nueva regla
        </button>
      </div>

      {rules.length === 0 ? (
        <div className="glass-card flex flex-col items-center justify-center rounded-3xl px-6 py-14 text-center">
          <MailCheck className="h-10 w-10 text-zinc-600" />
          <h3 className="mt-3 text-base font-semibold text-zinc-200">
            Sin reglas configuradas
          </h3>
          <p className="mt-1 max-w-sm text-xs text-zinc-400">
            {bills.length === 0
              ? "Primero crea al menos un Gasto Fijo del departamento para poder vincular reglas de correo."
              : "Agrega tu primera regla para que los bills entrantes se asocien automáticamente."}
          </p>
          {bills.length > 0 && (
            <button type="button" onClick={openCreate} className="btn-primary mt-5">
              <Plus className="h-4 w-4" />
              Crear primera regla
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {rules.map((rule) => (
            <motion.div
              key={rule.id}
              layout
              className="glass-card-hover flex items-start justify-between gap-3 rounded-2xl p-5"
            >
              <div className="min-w-0 flex-1">
                <span className="inline-flex items-center rounded-full bg-[#e86a33]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#e86a33]">
                  {rule.fixed_bill_name}
                </span>
                <div className="mt-3 space-y-1 text-xs text-zinc-300">
                  {rule.sender_pattern && (
                    <p>
                      <span className="text-zinc-500">Remitente:</span>{" "}
                      <code className="rounded bg-white/[0.06] px-1.5 py-0.5 text-zinc-100">
                        {rule.sender_pattern}
                      </code>
                    </p>
                  )}
                  {rule.keyword && (
                    <p>
                      <span className="text-zinc-500">Palabra clave:</span>{" "}
                      <code className="rounded bg-white/[0.06] px-1.5 py-0.5 text-zinc-100">
                        {rule.keyword}
                      </code>
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEdit(rule)}
                  className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                  aria-label="Editar regla"
                >
                  <Edit3 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(rule)}
                  className="rounded-lg p-2 text-zinc-500 hover:bg-[#ef4444]/15 hover:text-[#ef4444]"
                  aria-label="Eliminar regla"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? "Editar regla de correo" : "Nueva regla de correo"}
        subtitle="Cuando llegue un correo que coincida, CasaFlow creará un aviso vinculado a este gasto fijo."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="label-fintech">Presets rápidos</label>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      sender_pattern: p.sender,
                      keyword: p.keyword,
                    }))
                  }
                  className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-[#e86a33]/40 hover:text-[#e86a33]"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="label-fintech">Gasto fijo vinculado</label>
            <select
              required
              value={form.fixed_bill}
              onChange={(e) => setForm({ ...form, fixed_bill: e.target.value })}
              className="input-fintech bg-[#161616]"
            >
              <option value="" disabled>
                Selecciona un gasto fijo
              </option>
              {bills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} {b.provider ? `(${b.provider})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label-fintech">Patrón de remitente</label>
            <input
              type="text"
              value={form.sender_pattern}
              onChange={(e) =>
                setForm({ ...form, sender_pattern: e.target.value })
              }
              placeholder="Ej. epcor.com o billing@telus.com"
              className="input-fintech"
            />
          </div>

          <div>
            <label className="label-fintech">Palabra clave</label>
            <input
              type="text"
              value={form.keyword}
              onChange={(e) => setForm({ ...form, keyword: e.target.value })}
              placeholder="Ej. epcor, bill is ready, statement"
              className="input-fintech"
            />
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
              {saving ? "Guardando..." : "Guardar regla"}
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </div>
  );
}

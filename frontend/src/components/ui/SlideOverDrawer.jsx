import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";

/**
 * Responsive spring overlay:
 * - Desktop (md+): crisp right-aligned slide-over drawer
 * - Mobile (<md): rounded bottom sheet with subtle grab handle
 */
export default function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  children,
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-stretch md:justify-end">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />

          {/* Panel: Bottom sheet on mobile, right slide-over on desktop */}
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={{ y: "100%", x: 0, opacity: 0.9 }}
            animate={{ y: 0, x: 0, opacity: 1 }}
            exit={{ y: "100%", x: 0, opacity: 0.9 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="relative z-10 flex max-h-[92vh] w-full flex-col rounded-t-3xl border-t border-white/10 bg-[#121212]/95 shadow-2xl backdrop-blur-xl md:max-h-none md:h-full md:max-w-md md:rounded-none md:rounded-l-3xl md:border-l md:border-t-0"
          >
            {/* Mobile grab bar */}
            <div className="flex justify-center pt-3 md:hidden">
              <div className="h-1 w-10 rounded-full bg-white/15" />
            </div>

            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-6 py-4">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-zinc-50">
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-white/[0.08] bg-white/[0.04] p-2 text-zinc-400 transition hover:bg-white/[0.09] hover:text-zinc-100"
                aria-label="Cerrar panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 pb-safe">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

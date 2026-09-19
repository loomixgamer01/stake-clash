import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, ChevronDown } from "lucide-react";

/**
 * Wraps an animated preview banner with a small close button.
 * Once dismissed, only a slim "Show preview" strip remains so the user
 * can re-open it if they want.
 */
export default function CollapsiblePreview({ children, storageKey }) {
  const initial = storageKey
    ? typeof window !== "undefined" && window.localStorage?.getItem(storageKey) !== "1"
    : true;
  const [open, setOpen] = useState(initial);

  const close = () => {
    setOpen(false);
    if (storageKey) try { window.localStorage.setItem(storageKey, "1"); } catch { /* ignore */ }
  };
  const reopen = () => {
    setOpen(true);
    if (storageKey) try { window.localStorage.removeItem(storageKey); } catch { /* ignore */ }
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {open ? (
        <motion.div key="open" initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="relative">
          {children}
          <button onClick={close} data-testid="preview-close"
                  aria-label="Hide preview"
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 border border-white/20 flex items-center justify-center hover:bg-black/80 transition-colors">
            <X className="w-3.5 h-3.5 text-white" />
          </button>
        </motion.div>
      ) : (
        <motion.button key="closed" onClick={reopen} data-testid="preview-open"
                       initial={{ height: 0, opacity: 0 }}
                       animate={{ height: "auto", opacity: 1 }}
                       exit={{ height: 0, opacity: 0 }}
                       transition={{ duration: 0.2 }}
                       className="w-full flex items-center justify-center gap-1 text-xs text-slate-500 hover:text-slate-300 py-1.5 border-b border-white/5 mb-2">
          <ChevronDown className="w-3 h-3" /> Show preview
        </motion.button>
      )}
    </AnimatePresence>
  );
}

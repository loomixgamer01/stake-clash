import { useEffect, useState } from "react";
import { Bitcoin, Smartphone } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import useLiveEvents from "../hooks/useLiveEvents";

/**
 * Floating "recent recharges" pill that pops in from the bottom-left every time
 * the backend broadcasts a `fake_recharge` SSE event. Provides social proof
 * without overwhelming the UI.
 */
export default function FakeRechargeTicker() {
  const [event, setEvent] = useState(null);

  useLiveEvents((ev) => {
    if (ev.type !== "fake_recharge") return;
    setEvent({ ...ev.payload, key: Date.now() });
  });

  useEffect(() => {
    if (!event) return;
    const t = setTimeout(() => setEvent(null), 4500);
    return () => clearTimeout(t);
  }, [event]);

  const isUsdt = event?.channel === "USDT";

  return (
    <div className="fixed bottom-24 z-40 pointer-events-none" style={{left: 'calc(max(0px, (100vw - 430px) / 2) + 12px)'}} data-testid="fake-recharge-ticker">
      <AnimatePresence>
        {event && (
          <motion.div
            key={event.key}
            initial={{ opacity: 0, x: -30, y: 10 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, x: -30 }}
            transition={{ type: "spring", stiffness: 220, damping: 22 }}
            className="inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-full glass border border-white/10 shadow-lg shadow-black/40 pointer-events-auto"
          >
            <div className={`w-7 h-7 rounded-full flex items-center justify-center ${isUsdt ? "bg-emerald-500/20 text-emerald-300" : "bg-yellow-500/20 text-yellow-300"}`}>
              {isUsdt ? <Bitcoin className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
            </div>
            <div className="text-xs">
              <span className="text-slate-300">@{event.username}</span>{" "}
              <span className="text-slate-500">recharged</span>{" "}
              <span className={`font-bold ${isUsdt ? "text-emerald-300" : "text-yellow-300"}`}>
                {isUsdt ? `$${event.amount.toLocaleString()}` : `₹${event.amount.toLocaleString()}`}
              </span>{" "}
              <span className="text-[10px] uppercase tracking-widest text-slate-500">via {event.channel}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

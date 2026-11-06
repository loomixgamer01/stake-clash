import { useEffect, useState, useCallback } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Gift, Sparkles, Loader2, Check } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";

export default function DailyBonusCard() {
  const { refresh } = useAuth();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [splash, setSplash] = useState(null);

  const load = useCallback(async () => {
    try { const { data } = await api.get("/daily-bonus/status"); setStatus(data); }
    catch { /* ignore */ }
  }, []);

  useEffect(() => { load(); }, [load]);

  const claim = async () => {
    setBusy(true);
    try {
      const r = await api.post("/daily-bonus/claim");
      setSplash(r.data);
      setTimeout(() => setSplash(null), 3000);
      await refresh();
      await load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  if (!status) return null;

  const ladder = status.ladder;
  const day = status.next_day;

  return (
    <div className="card-surface rounded-xl p-5 relative overflow-hidden" data-testid="daily-bonus-card">
      <div className="absolute -top-12 -right-12 w-44 h-44 bg-yellow-500/15 blur-3xl rounded-full" />
      <div className="relative z-10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-widest text-yellow-400 font-bold font-mono inline-flex items-center gap-2">
              <Gift className="w-3.5 h-3.5" /> Daily login bonus
              {status.vip_multiplier > 1 && (
                <span className="ml-1 px-1.5 py-0.5 rounded-full text-[9px] bg-yellow-500/15 text-yellow-300 border border-yellow-500/40 normal-case">
                  {status.vip_tier_name} · {status.vip_multiplier}× VIP
                </span>
              )}
            </div>
            <div className="font-heading text-2xl font-semibold mt-1">
              {status.claimable ? <>Day {day} · <span className="text-yellow-300">+{formatINR(status.next_amount)}</span></> : "Come back tomorrow"}
            </div>
            <div className="text-xs font-mono text-slate-500 mt-1">
              Streak: {status.streak} day{status.streak === 1 ? "" : "s"} · 7-day cycle
            </div>
          </div>
          <button
            onClick={claim}
            disabled={busy || !status.claimable}
            data-testid="daily-bonus-claim"
            className="btn-gold px-5 py-2.5 rounded-md text-xs whitespace-nowrap disabled:opacity-50 inline-flex items-center gap-2"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : status.claimable ? <Sparkles className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
            {status.claimable ? "Claim" : "Claimed"}
          </button>
        </div>
        <div className="mt-4 grid grid-cols-7 gap-1.5">
          {ladder.map((amt, i) => {
            const pos = i + 1;
            const completed = pos < day || (!status.claimable && pos === day);
            const isToday = pos === day;
            return (
              <div key={i}
                   data-testid={`bonus-day-${pos}`}
                   className={`rounded-lg p-2 text-center border ${
                     completed ? "border-emerald-500/40 bg-emerald-500/10" :
                     isToday ? "border-yellow-500 bg-yellow-500/15" :
                     "border-white/5 bg-black/20"
                   }`}>
                <div className="text-[9px] uppercase font-mono text-slate-500">Day {pos}</div>
                <div className={`font-heading font-semibold text-sm mt-0.5 ${completed ? "text-emerald-300" : isToday ? "text-yellow-300" : "text-slate-300"}`}>
                  ₹{amt}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <AnimatePresence>
        {splash && (
          <motion.div
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur"
            data-testid="daily-bonus-splash"
          >
            <div className="card-surface rounded-xl p-10 text-center">
              <Sparkles className="w-12 h-12 text-yellow-400 mx-auto mb-3" />
              <div className="font-heading font-semibold text-4xl text-yellow-300">+{formatINR(splash.amount)}</div>
              <div className="mt-2 text-sm text-slate-300 font-mono">Day {splash.day} · streak {splash.streak}</div>
              <div className="text-xs text-slate-500 font-mono mt-1">credited to your wallet</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

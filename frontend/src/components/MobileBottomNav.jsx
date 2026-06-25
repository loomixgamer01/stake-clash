import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { Home, BarChart3, Gift, Crown, User, Sparkles } from "lucide-react";
import { useState, useEffect } from "react";
import api from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";

function Tab({ to, icon: Icon, label, testid }) {
  return (
    <NavLink
      to={to}
      data-testid={testid}
      className={({ isActive }) =>
        `flex flex-col items-center justify-center gap-0.5 flex-1 py-2 transition-colors ${
          isActive ? "text-yellow-400" : "text-slate-400"
        }`
      }
    >
      <Icon className="w-5 h-5" strokeWidth={2} />
      <span className="text-[10px] font-semibold">{label}</span>
    </NavLink>
  );
}

export default function MobileBottomNav() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [bonus, setBonus] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const isCenterActive = location.pathname === "/spin" || open;

  const load = async () => {
    try { const r = await api.get("/daily-bonus/status"); setBonus(r.data); }
    catch { /* ignore */ }
  };
  useEffect(() => { if (user) load(); }, [user]);

  const claim = async () => {
    if (!bonus?.claimable) return;
    setBusy(true);
    try {
      const r = await api.post("/daily-bonus/claim");
      toast.success(`+${formatINR(r.data.amount)} credited!`);
      await refresh();
      await load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Failed");
    } finally { setBusy(false); }
  };

  if (!user) return null;

  return (
    <>
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40">
        <div className="relative h-[68px]">
          {/* Background */}
          <div className="absolute inset-0 backdrop-blur-xl bg-[#0a0a0f]/95 border-t border-white/10" />

          {/* Tabs */}
          <div className="relative h-full flex items-stretch justify-around px-2">
            <Tab to="/games" icon={Home} label="Home" testid="bnav-home" />
            <Tab to="/history" icon={BarChart3} label="Activity" testid="bnav-activity" />

            {/* Center floating button */}
            <div className="flex-1 flex items-start justify-center">
              <button
                onClick={() => setOpen(true)}
                data-testid="bnav-bonus"
                className={`relative -mt-7 w-[68px] h-[68px] rounded-full shadow-2xl flex items-center justify-center transition-transform active:scale-95 ${isCenterActive ? "scale-105" : ""}`}
                style={{
                  background: "radial-gradient(circle at 30% 25%, #fde047 0%, #eab308 45%, #b45309 100%)",
                  boxShadow: "0 8px 24px rgba(234,179,8,0.45), inset 0 -3px 6px rgba(0,0,0,0.2)",
                }}
                aria-label="Daily bonus"
              >
                <div className="absolute inset-1 rounded-full border-2 border-yellow-200/50" />
                <Gift className="w-7 h-7 text-[#1a1208]" strokeWidth={2.5} />
                {bonus?.claimable && (
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-red-500 border-2 border-[#0a0a0f] animate-pulse" />
                )}
              </button>
            </div>

            <Tab to="/promotions" icon={Crown} label="Promotion" testid="bnav-promotion" />
            <Tab to="/account" icon={User} label="Account" testid="bnav-account" />
          </div>
        </div>
      </div>

      {/* Bonus / Quick actions modal */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="md:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur"
            onClick={() => setOpen(false)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25 }}
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-0 left-0 right-0 bg-[#0e0e13] rounded-t-3xl border-t border-white/10 p-6 pb-10"
              data-testid="bnav-bonus-sheet"
            >
              <div className="w-10 h-1.5 bg-white/10 rounded-full mx-auto mb-5" />

              {bonus && (
                <div className="text-center">
                  <div className="text-xs uppercase tracking-widest text-yellow-400 font-bold mb-1">Daily login bonus</div>
                  <div className="font-heading text-3xl font-black">
                    {bonus.claimable
                      ? <>Day {bonus.next_day} · <span className="text-yellow-300">+{formatINR(bonus.next_amount)}</span></>
                      : "Come back tomorrow"}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">streak {bonus.streak} day{bonus.streak === 1 ? "" : "s"} · 7-day cycle</div>

                  <div className="grid grid-cols-7 gap-1.5 mt-4">
                    {bonus.ladder.map((amt, i) => {
                      const pos = i + 1;
                      const done = pos < bonus.next_day || (!bonus.claimable && pos === bonus.next_day);
                      const today = pos === bonus.next_day;
                      return (
                        <div key={i} className={`rounded-lg p-2 border ${
                          done ? "border-emerald-500/40 bg-emerald-500/10" :
                          today ? "border-yellow-500 bg-yellow-500/15" :
                          "border-white/5 bg-black/20"
                        }`}>
                          <div className="text-[9px] uppercase text-slate-500">D{pos}</div>
                          <div className={`font-heading font-black text-xs mt-0.5 ${done ? "text-emerald-300" : today ? "text-yellow-300" : "text-slate-300"}`}>₹{amt}</div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    onClick={claim}
                    disabled={busy || !bonus.claimable}
                    data-testid="bnav-claim-btn"
                    className="btn-gold w-full mt-5 py-3 rounded-lg text-sm disabled:opacity-50"
                  >
                    {busy ? "Claiming…" : bonus.claimable ? `Claim ₹${bonus.next_amount}` : "Already claimed"}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-4 gap-3 mt-6 pt-6 border-t border-white/5">
                {[
                  { label: "Wallet", to: "/wallet", icon: Crown },
                  { label: "Friends", to: "/friends", icon: User },
                  { label: "Top", to: "/leaderboard", icon: BarChart3 },
                  { label: "Recharge", to: "/wallet", icon: Sparkles },
                ].map((q) => {
                  const Icon = q.icon;
                  return (
                    <button key={q.label} onClick={() => { setOpen(false); navigate(q.to); }}
                            data-testid={`bnav-quick-${q.label.toLowerCase()}`}
                            className="flex flex-col items-center gap-1.5 p-3 rounded-xl border border-white/5 bg-black/30">
                      <Icon className="w-4 h-4 text-yellow-400" />
                      <span className="text-[11px]">{q.label}</span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

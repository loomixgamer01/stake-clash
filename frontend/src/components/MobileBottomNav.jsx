import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { Home, BarChart3, Sparkles, Crown, User } from "lucide-react";
import { useState, useEffect } from "react";
import api from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import SpinWheel from "./SpinWheel";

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
  const [spinStatus, setSpinStatus] = useState(null);
  const [bonus, setBonus] = useState(null);
  const [open, setOpen] = useState(false);
  const [bonusBusy, setBonusBusy] = useState(false);

  const isCenterActive = open;

  const load = async () => {
    try {
      const [sp, db] = await Promise.all([
        api.get("/spin/status").catch(() => null),
        api.get("/daily-bonus/status").catch(() => null),
      ]);
      if (sp) setSpinStatus(sp.data);
      if (db) setBonus(db.data);
    } catch { /* ignore */ }
  };
  useEffect(() => { if (user) load(); }, [user]);

  const claimBonus = async () => {
    if (!bonus?.claimable) return;
    setBonusBusy(true);
    try {
      const r = await api.post("/daily-bonus/claim");
      toast.success(`+${formatINR(r.data.amount)} bonus credited!`);
      await refresh();
      await load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Failed");
    } finally { setBonusBusy(false); }
  };

  if (!user) return null;

  const spinsAvailable = spinStatus ? (spinStatus.free_spins_today + spinStatus.bonus_spins) : 0;
  const showDot = (bonus?.claimable) || (spinsAvailable > 0);

  return (
    <>
      <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-40">
        <div className="relative h-[68px]">
          <div className="absolute inset-0 backdrop-blur-xl bg-[#0a0a0f]/95 border-t border-white/10" />

          <div className="relative h-full flex items-stretch justify-around px-2">
            <Tab to="/games" icon={Home} label="Home" testid="bnav-home" />
            <Tab to="/history" icon={BarChart3} label="Activity" testid="bnav-activity" />

            <div className="flex-1 flex items-start justify-center">
              <button
                onClick={() => setOpen(true)}
                data-testid="bnav-spin"
                className={`relative -mt-7 w-[68px] h-[68px] rounded-full shadow-2xl flex items-center justify-center transition-transform active:scale-95 ${isCenterActive ? "scale-105" : ""}`}
                style={{
                  background: "radial-gradient(circle at 30% 25%, #fde047 0%, #eab308 45%, #b45309 100%)",
                  boxShadow: "0 8px 24px rgba(234,179,8,0.45), inset 0 -3px 6px rgba(0,0,0,0.2)",
                }}
                aria-label="Lucky spin"
              >
                <div className="absolute inset-1 rounded-full border-2 border-yellow-200/50" />
                <Sparkles className="w-7 h-7 text-[#1a1208]" strokeWidth={2.5} />
                <span className="absolute -bottom-3 text-[9px] uppercase font-black text-yellow-300 tracking-widest whitespace-nowrap">Spin</span>
                {showDot && (
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-red-500 border-2 border-[#0a0a0f] animate-pulse" />
                )}
              </button>
            </div>

            <Tab to="/promotions" icon={Crown} label="Promotion" testid="bnav-promotion" />
            <Tab to="/account" icon={User} label="Account" testid="bnav-account" />
          </div>
        </div>
      </div>

      {/* Spin + Quick actions modal */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur"
            onClick={() => setOpen(false)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25 }}
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-0 left-0 right-0 bg-[#0e0e13] rounded-t-3xl border-t border-white/10 p-5 pb-10 max-h-[92vh] overflow-y-auto"
              data-testid="bnav-spin-sheet"
            >
              <div className="w-10 h-1.5 bg-white/10 rounded-full mx-auto mb-5" />

              <SpinWheel onClose={() => setOpen(false)} />

              {/* Daily bonus row */}
              {bonus && (
                <div className="card-surface rounded-xl p-4 mt-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[10px] uppercase tracking-widest text-yellow-400 font-bold">Daily check-in</div>
                      <div className="text-sm mt-0.5">
                        {bonus.claimable
                          ? <>Day {bonus.next_day} · <span className="text-yellow-300 font-bold">+{formatINR(bonus.next_amount)}</span></>
                          : <span className="text-slate-400">claimed · streak {bonus.streak}</span>}
                      </div>
                    </div>
                    <button onClick={claimBonus} disabled={bonusBusy || !bonus.claimable}
                            data-testid="bnav-claim-btn"
                            className="btn-gold px-4 py-2 rounded-md text-xs disabled:opacity-50">
                      {bonusBusy ? "…" : bonus.claimable ? "Claim" : "Done"}
                    </button>
                  </div>
                </div>
              )}

              {/* Quick actions */}
              <div className="grid grid-cols-4 gap-3 mt-5">
                {[
                  { label: "Wallet", to: "/wallet" },
                  { label: "Friends", to: "/friends" },
                  { label: "History", to: "/history" },
                  { label: "Recharge", to: "/wallet" },
                ].map((q) => (
                  <button key={q.label} onClick={() => { setOpen(false); navigate(q.to); }}
                          data-testid={`bnav-quick-${q.label.toLowerCase()}`}
                          className="p-2.5 rounded-lg border border-white/5 bg-black/30 text-[11px]">
                    {q.label}
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

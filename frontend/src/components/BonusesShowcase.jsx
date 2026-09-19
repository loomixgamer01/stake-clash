import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { X, Sparkles, Loader2, Check, ChevronRight } from "lucide-react";
import SpinWheel from "./SpinWheel";

/**
 * BDG-style "Rewards" list for the Activity tab.
 *
 * Every reward channel is a horizontal card with a gold poster tile on the
 * left and a title + one-line hint + arrow on the right. Colours are locked
 * to gold-on-dark to match the app's signature.
 */
export default function RewardsList({ onSalaryStub }) {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [welcome, setWelcome] = useState(null);
  const [daily, setDaily] = useState(null);
  const [spin, setSpin] = useState(null);
  const [vip, setVip] = useState(null);
  const [promo, setPromo] = useState(null);
  const [salary, setSalary] = useState({ next_payout: "1st of next month", amount: 0, unlocked: false });
  const [spinOpen, setSpinOpen] = useState(false);
  const [claimBusy, setClaimBusy] = useState(false);

  const load = useCallback(async () => {
    const [w, d, s, v, p] = await Promise.allSettled([
      api.get("/promotions/first-deposit-bonus"),
      api.get("/daily-bonus/status"),
      api.get("/spin/status"),
      api.get("/vip/status"),
      api.get("/promotions/agency-overview"),
    ]);
    if (w.status === "fulfilled") setWelcome(w.value.data);
    if (d.status === "fulfilled") setDaily(d.value.data);
    if (s.status === "fulfilled") setSpin(s.value.data);
    if (v.status === "fulfilled") setVip(v.value.data);
    if (p.status === "fulfilled") {
      setPromo(p.value.data);
      // Compute a simple monthly "agent salary" figure — 5% of last week's commission x 4
      const monthly = Math.round((p.value.data.week?.amount || 0) * 4);
      setSalary({
        amount: monthly,
        team_size: (p.value.data.direct?.registered || 0) + (p.value.data.team?.registered || 0),
        unlocked: (p.value.data.team?.registered || 0) >= 10,
        next_payout: firstOfNextMonth(),
      });
    }
  }, []);

  useEffect(() => { if (user) load(); }, [user, load]);

  const claimDaily = async () => {
    if (!daily?.claimable) return;
    setClaimBusy(true);
    try {
      const r = await api.post("/daily-bonus/claim");
      toast.success(`+${formatINR(r.data.amount)} credited!`);
      await refresh();
      await load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setClaimBusy(false); }
  };

  return (
    <div className="space-y-2.5" data-testid="bonuses-showcase">
      {/* Welcome bonus */}
      {welcome?.enabled && !welcome.already_received && !welcome.expired && (
        <RewardCard
          testid="bonus-welcome-card"
          poster={<PosterGift />}
          title="Welcome bonus"
          amount={`+${welcome.percent}%`}
          subtitle={`Up to ₹${welcome.max_bonus.toLocaleString()} on your first recharge · min ₹${welcome.min_recharge?.toLocaleString?.() ?? "100"}`}
          badge={welcome.days_left != null ? `${welcome.days_left}d left` : "Limited"}
          onClick={() => navigate("/wallet")}
        />
      )}

      {/* Daily check-in */}
      {daily && (
        <div className="rounded-2xl border border-yellow-500/20 bg-[#141416] overflow-hidden" data-testid="bonus-daily-wrap">
          <div className="flex items-center gap-3 px-3 py-3">
            <PosterCalendar />
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-yellow-400 font-semibold">Daily check-in</div>
              <div className="text-sm text-slate-100 font-medium truncate">
                {daily.claimable ? <>Day {daily.next_day} · +{formatINR(daily.next_amount)} ready</> : <>Streak {daily.streak} days</>}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                Earn up to ₹{(daily.ladder || []).reduce((a, b) => a + b, 0).toLocaleString()} per week
              </div>
            </div>
            <button
              onClick={claimDaily}
              disabled={claimBusy || !daily.claimable}
              data-testid="bonus-daily-claim"
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1 shrink-0 ${
                daily.claimable ? "btn-gold" : "border border-white/10 text-slate-500"
              } disabled:opacity-60`}
            >
              {claimBusy ? <Loader2 className="w-3 h-3 animate-spin" /> :
               daily.claimable ? <><Sparkles className="w-3 h-3" /> Claim</> :
               <><Check className="w-3 h-3" /> Done</>}
            </button>
          </div>
          {/* 7-day ladder — monochrome yellow-on-dark */}
          {daily.ladder && (
            <div className="px-3 pb-3 grid grid-cols-7 gap-1">
              {daily.ladder.map((amt, i) => {
                const pos = i + 1;
                const completed = pos < daily.next_day || (!daily.claimable && pos === daily.next_day);
                const isToday = pos === daily.next_day;
                return (
                  <div key={i}
                    data-testid={`bonus-daily-day-${pos}`}
                    className={`rounded-md py-1 text-center border ${
                      isToday ? "border-yellow-500 bg-yellow-500/20 text-yellow-200" :
                      completed ? "border-yellow-500/40 bg-yellow-500/5 text-yellow-300/70" :
                      "border-white/5 bg-black/30 text-slate-500"
                    }`}>
                    <div className="text-[9px]">D{pos}</div>
                    <div className="text-[11px] font-semibold tabular-nums">₹{amt}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Lucky Spin — opens modal on click */}
      {spin && (
        <RewardCard
          testid="bonus-spin-card"
          poster={<PosterSpin />}
          title="Lucky spin"
          amount={(spin.free_spins_today + spin.bonus_spins) > 0 ? `${spin.free_spins_today + spin.bonus_spins} spin` : "0 spin"}
          subtitle="Win up to ₹500 · 1 free spin every 24h + bonus spins from friend recharges"
          badge={(spin.free_spins_today + spin.bonus_spins) > 0 ? "Ready" : "00:00 IST"}
          onClick={() => setSpinOpen(true)}
        />
      )}

      {/* 3-level referral */}
      <RewardCard
        testid="bonus-referral-card"
        poster={<PosterUsers />}
        title="Team commission"
        amount="0.6% / 0.2% / 0.08%"
        subtitle={promo ? `Team ${(promo.direct?.registered || 0) + (promo.team?.registered || 0)} · Lifetime ${formatINR(promo.lifetime?.amount || 0)}` : "Earn on every wager your team makes — auto credited daily at 00:00 IST"}
        badge="Lifetime"
        onClick={() => navigate("/promotions")}
      />

      {/* Agent salary — new BDG-style card */}
      <RewardCard
        testid="bonus-salary-card"
        poster={<PosterSalary />}
        title="Agent salary"
        amount={salary.unlocked ? formatINR(salary.amount) : "Locked"}
        subtitle={salary.unlocked
          ? `Team ${salary.team_size} · monthly bonus paid on ${salary.next_payout}`
          : `Grow your team to 10 members to unlock monthly salary. Current: ${salary.team_size}/10`}
        badge={salary.unlocked ? "Active" : "10 team"}
        onClick={() => (salary.unlocked ? navigate("/promotions/commission") : navigate("/promotions"))}
      />

      {/* VIP tier */}
      {vip && (
        <div className="rounded-2xl border border-yellow-500/20 bg-[#141416] overflow-hidden" data-testid="bonus-vip-card">
          <div className="flex items-center gap-3 px-3 py-3">
            <PosterCrown />
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-yellow-400 font-semibold">VIP tier</div>
              <div className="text-sm text-slate-100 font-medium truncate">
                {vip.current?.name || "Bronze"} · daily check-in ×{vip.current?.daily_bonus_multiplier || 1}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {vip.next
                  ? `Wager ${formatINR(vip.to_next)} more today → ${vip.next.name} (×${vip.next.perks?.daily_bonus_multiplier || 2})`
                  : "Top tier · resets at 00:00 IST"}
              </div>
            </div>
            <div className="text-[10px] text-slate-500 shrink-0">Daily</div>
          </div>
          {vip.progress != null && vip.next && (
            <div className="px-3 pb-3">
              <div className="h-1.5 rounded-full bg-black/50 overflow-hidden">
                <div className="h-full bg-yellow-400"
                     style={{ width: `${Math.round((vip.progress || 0) * 100)}%` }} />
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-slate-500 tabular-nums">
                <span>{formatINR(vip.daily_wagered || 0)} today</span>
                <span>{formatINR(vip.next.min_wagered)} → {vip.next.name}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Spin bottom sheet — only opens on tap */}
      <AnimatePresence>
        {spinOpen && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur"
            onClick={() => setSpinOpen(false)}
          >
            <motion.div
              initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25 }}
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] bg-[#0e0e13] rounded-t-3xl border-t border-white/10 p-4 pb-8 max-h-[92vh] overflow-y-auto"
              data-testid="rewards-spin-sheet"
            >
              <div className="w-10 h-1 bg-white/10 rounded-full mx-auto mb-4" />
              <SpinWheel onClose={() => setSpinOpen(false)} />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Uniform card ───────────────────────────────────────────────────────────
function RewardCard({ testid, poster, title, amount, subtitle, badge, onClick }) {
  return (
    <button
      onClick={onClick}
      data-testid={testid}
      className="w-full text-left rounded-2xl border border-yellow-500/20 bg-[#141416] hover:border-yellow-500/40 active:bg-[#1a1a1d] press-haptic transition-colors flex items-center gap-3 px-3 py-3"
    >
      {poster}
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-[11px] text-yellow-400 font-semibold truncate">{title}</div>
          {badge && <span className="text-[10px] text-slate-500 shrink-0">{badge}</span>}
        </div>
        <div className="text-sm text-slate-100 font-medium truncate">{amount}</div>
        <div className="text-[11px] text-slate-500 truncate">{subtitle}</div>
      </div>
      <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
    </button>
  );
}

// ── Poster tiles (monochrome gold on dark, mimic BDG icon poster look) ─────
function PosterBase({ children }) {
  return (
    <div className="w-14 h-14 rounded-xl shrink-0 flex items-center justify-center relative overflow-hidden"
         style={{ background: "linear-gradient(135deg, #2a1e08 0%, #1a1408 100%)",
                  border: "1px solid rgba(234,179,8,0.25)" }}>
      <div className="absolute inset-0 opacity-30"
           style={{ background: "radial-gradient(circle at 30% 25%, rgba(234,179,8,0.4) 0%, transparent 60%)" }} />
      <div className="relative">{children}</div>
    </div>
  );
}
function PosterGift() { return <PosterBase><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#eab308" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg></PosterBase>; }
function PosterCalendar() { return <PosterBase><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#eab308" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16l2 2 4-4"/></svg></PosterBase>; }
function PosterSpin() { return <PosterBase><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#eab308" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="3" x2="12" y2="12"/><line x1="12" y1="12" x2="18" y2="15"/><circle cx="12" cy="12" r="1.5" fill="#eab308"/></svg></PosterBase>; }
function PosterUsers() { return <PosterBase><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#eab308" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></PosterBase>; }
function PosterSalary() { return <PosterBase><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#eab308" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg></PosterBase>; }
function PosterCrown() { return <PosterBase><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#eab308" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 20h20"/><path d="M4 20L2 8l5 4 5-8 5 8 5-4-2 12"/></svg></PosterBase>; }

function firstOfNextMonth() {
  const d = new Date();
  const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return next.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

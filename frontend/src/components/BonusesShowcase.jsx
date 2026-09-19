import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Gift, Sparkles, Users, Crown, CalendarCheck2, ChevronRight, Loader2, Check, Zap } from "lucide-react";
import { toast } from "sonner";

/**
 * "Your Bonuses" showcase for the Activity tab.
 *
 * Renders every reward channel on the platform (welcome, daily check-in,
 * lucky spin, referral commission, VIP tier) as compact mobile-friendly
 * posters with real, live data.
 */
export default function BonusesShowcase() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [welcome, setWelcome] = useState(null);
  const [daily, setDaily] = useState(null);
  const [spin, setSpin] = useState(null);
  const [vip, setVip] = useState(null);
  const [promo, setPromo] = useState(null);
  const [claimBusy, setClaimBusy] = useState(false);

  const load = useCallback(async () => {
    const results = await Promise.allSettled([
      api.get("/promotions/first-deposit-bonus"),
      api.get("/daily-bonus/status"),
      api.get("/spin/status"),
      api.get("/vip/status"),
      api.get("/promotions/summary"),
    ]);
    if (results[0].status === "fulfilled") setWelcome(results[0].value.data);
    if (results[1].status === "fulfilled") setDaily(results[1].value.data);
    if (results[2].status === "fulfilled") setSpin(results[2].value.data);
    if (results[3].status === "fulfilled") setVip(results[3].value.data);
    if (results[4].status === "fulfilled") setPromo(results[4].value.data);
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
    <div className="space-y-3 mb-5" data-testid="bonuses-showcase">
      <div className="flex items-baseline justify-between">
        <div className="text-xs tracking-wide text-yellow-400 font-semibold">Your bonuses</div>
        <div className="text-[11px] text-slate-500">tap to claim / details</div>
      </div>

      {/* Welcome bonus (first recharge) */}
      {welcome?.enabled && !welcome.already_received && !welcome.expired && (
        <button
          onClick={() => navigate("/wallet")}
          data-testid="bonus-welcome-card"
          className="w-full text-left rounded-2xl p-3 border border-yellow-500/40 bg-gradient-to-r from-yellow-500/15 via-amber-500/10 to-transparent relative overflow-hidden press-haptic"
        >
          <div className="absolute -top-10 -right-10 w-32 h-32 bg-yellow-500/20 blur-3xl rounded-full" />
          <div className="relative flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-yellow-500/25 flex items-center justify-center shrink-0">
              <Gift className="w-5 h-5 text-yellow-300" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] tracking-wide text-yellow-300/80 font-semibold">Welcome bonus</div>
              <div className="text-sm font-semibold text-yellow-100 leading-tight truncate">
                +{welcome.percent}% on first recharge · up to ₹{welcome.max_bonus.toLocaleString()}
              </div>
              <div className="text-[11px] text-yellow-100/70 mt-0.5">
                {welcome.days_left != null ? `Expires in ${welcome.days_left}d` : "Limited time"} · Min ₹{welcome.min_recharge?.toLocaleString?.() ?? "100"}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-yellow-300 shrink-0" />
          </div>
        </button>
      )}

      {/* Daily check-in bonus */}
      {daily && (
        <div className="rounded-2xl p-3 border border-emerald-500/30 bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-transparent relative overflow-hidden">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0">
              <CalendarCheck2 className="w-5 h-5 text-emerald-300" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] tracking-wide text-emerald-300/80 font-semibold">Daily check-in · earn up to ₹{(daily.ladder || []).reduce((a, b) => a + b, 0)}/week</div>
              <div className="text-sm font-semibold text-emerald-100 leading-tight truncate">
                {daily.claimable ? <>Day {daily.next_day} · +{formatINR(daily.next_amount)} ready</> : <>Streak {daily.streak}d · come back tomorrow</>}
              </div>
              <div className="text-[11px] text-emerald-100/70 mt-0.5">
                Free daily coins · {daily.vip_multiplier > 1 ? `${daily.vip_tier_name} ${daily.vip_multiplier}× VIP boost active` : "higher VIP tier → bigger daily coins"}
              </div>
            </div>
            <button
              onClick={claimDaily}
              disabled={claimBusy || !daily.claimable}
              data-testid="bonus-daily-claim"
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1 shrink-0 ${
                daily.claimable ? "btn-gold" : "border border-white/10 text-slate-400"
              } disabled:opacity-60`}
            >
              {claimBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : daily.claimable ? <Sparkles className="w-3 h-3" /> : <Check className="w-3 h-3" />}
              {daily.claimable ? "Claim" : "Done"}
            </button>
          </div>
          {/* Compact 7-day ladder */}
          {daily.ladder && (
            <div className="mt-2 grid grid-cols-7 gap-1">
              {daily.ladder.map((amt, i) => {
                const pos = i + 1;
                const completed = pos < daily.next_day || (!daily.claimable && pos === daily.next_day);
                const isToday = pos === daily.next_day;
                return (
                  <div key={i}
                    data-testid={`bonus-daily-day-${pos}`}
                    className={`rounded-md py-1 text-center border ${
                      completed ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200" :
                      isToday ? "border-yellow-500 bg-yellow-500/20 text-yellow-200" :
                      "border-white/5 bg-black/20 text-slate-500"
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

      {/* Lucky Spin */}
      {spin && (
        <button
          onClick={() => {
            // Trigger the spin bottom-sheet by dispatching a nav to home; user can tap the SPIN button.
            // As a shortcut, just take them home and they can tap SPIN in the bottom nav.
            navigate("/games");
            toast("Tap the SPIN button in the bottom nav to open the wheel");
          }}
          data-testid="bonus-spin-card"
          className="w-full text-left rounded-2xl p-3 border border-fuchsia-500/30 bg-gradient-to-r from-fuchsia-500/10 via-purple-500/5 to-transparent relative overflow-hidden press-haptic"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-fuchsia-500/20 flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5 text-fuchsia-300" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] tracking-wide text-fuchsia-300/80 font-semibold">Lucky spin</div>
              <div className="text-sm font-semibold text-fuchsia-100 leading-tight truncate">
                {(spin.free_spins_today + spin.bonus_spins) > 0
                  ? <>{spin.free_spins_today + spin.bonus_spins} spin{(spin.free_spins_today + spin.bonus_spins) === 1 ? "" : "s"} available now</>
                  : <>Free spin resets at 00:00 IST</>}
              </div>
              <div className="text-[11px] text-fuchsia-100/70 mt-0.5">
                Prizes ₹5 – ₹5,000 · earn bonus spins from friend recharges
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-fuchsia-300 shrink-0" />
          </div>
        </button>
      )}

      {/* Referral commission */}
      <button
        onClick={() => navigate("/promotions")}
        data-testid="bonus-referral-card"
        className="w-full text-left rounded-2xl p-3 border border-sky-500/30 bg-gradient-to-r from-sky-500/10 via-cyan-500/5 to-transparent relative overflow-hidden press-haptic"
      >
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-sky-500/20 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5 text-sky-300" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[11px] tracking-wide text-sky-300/80 font-semibold">3-level referral · lifetime income</div>
            <div className="text-sm font-semibold text-sky-100 leading-tight truncate">
              0.6% / 0.2% / 0.08% team commission
            </div>
            <div className="text-[11px] text-sky-100/70 mt-0.5">
              {promo ? <>Team {promo.team.total} · Lifetime {formatINR(promo.lifetime_credited)}</> : "Auto-credited daily at 00:00 IST"}
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-sky-300 shrink-0" />
        </div>
      </button>

      {/* VIP tier */}
      {vip && (
        <div className="rounded-2xl p-3 border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-yellow-500/5 to-transparent relative overflow-hidden" data-testid="bonus-vip-card">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-500/20 flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5 text-amber-300" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] tracking-wide text-amber-300/80 font-semibold">VIP tier · wager reward</div>
              <div className="text-sm font-semibold text-amber-100 leading-tight truncate">
                {vip.current?.name || "Bronze"} · {vip.current?.daily_bonus_multiplier || 1}× daily bonus
              </div>
              <div className="text-[11px] text-amber-100/70 mt-0.5">
                {vip.next
                  ? <>Wager {formatINR(vip.to_next)} more today → {vip.next.name}</>
                  : "Top tier reached · resets at 00:00 IST"}
              </div>
            </div>
          </div>
          {vip.progress != null && vip.next && (
            <div className="mt-2">
              <div className="h-1.5 rounded-full bg-black/40 overflow-hidden">
                <div className="h-full bg-gradient-to-r from-amber-400 to-yellow-300"
                     style={{ width: `${Math.round((vip.progress || 0) * 100)}%` }} />
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-amber-100/60 tabular-nums">
                <span>{formatINR(vip.daily_wagered || 0)} today</span>
                <span>{formatINR(vip.next.min_wagered)} → {vip.next.name}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

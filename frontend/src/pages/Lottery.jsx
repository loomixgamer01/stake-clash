import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import useLiveEvents from "../hooks/useLiveEvents";
import { formatINR } from "../lib/format";
import { ArrowLeft, Lock, Clock, Loader2, Hash } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";

const STAKES = [10, 50, 100, 500];

export default function Lottery() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [history, setHistory] = useState(null);
  const [pick, setPick] = useState(0);
  const [stake, setStake] = useState(10);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [recentResult, setRecentResult] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/lottery/current");
      setData(data);
    } catch (e) { /* ignore */ }
  }, []);
  const loadHistory = useCallback(async () => {
    try { const { data } = await api.get("/lottery/history?limit=10"); setHistory(data); } catch { /* ignore */ }
  }, []);

  useEffect(() => { load(); loadHistory(); }, [load, loadHistory]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  useLiveEvents((ev) => {
    if (["period_open", "period_locked", "lottery_bet_placed"].includes(ev.type)) load();
    if (ev.type === "period_settled") {
      setRecentResult({ period_id: ev.payload.period_id, secret: ev.payload.secret });
      load();
      loadHistory();
      refresh();
      setTimeout(() => setRecentResult(null), 5000);
    }
  });

  if (!data) {
    return <div className="text-slate-400 font-mono">Loading lottery…</div>;
  }
  const p = data.period;
  const endsMs = new Date(p.ends_at).getTime();
  const lockMs = new Date(p.lock_at).getTime();
  const secondsLeft = Math.max(0, Math.ceil((endsMs - now) / 1000));
  const secondsToLock = Math.max(0, Math.ceil((lockMs - now) / 1000));
  const locked = now >= lockMs;

  const placeBet = async () => {
    if (stake <= 0) return toast.error("Stake must be positive");
    if (!user || user.coins < stake) return toast.error("Not enough coins");
    setBusy(true);
    try {
      await api.post("/lottery/bet", { pick: Number(pick), stake: Number(stake) });
      await refresh();
      await load();
      toast.success(`Bet placed on ${pick} for ${formatINR(stake)}`);
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-5xl mx-auto" data-testid="lottery-page">
      <button onClick={() => navigate("/games")} className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white mb-6">
        <ArrowLeft className="w-4 h-4" /> All games
      </button>

      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// lottery · 30s rounds</span>
          <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2 inline-flex items-center gap-3">
            <Hash className="w-8 h-8 text-sky-400" /> Lucky Number
          </h1>
        </div>
        <div className="text-right">
          <div className="text-xs uppercase tracking-widest text-slate-500">Balance</div>
          <div className="font-mono text-2xl text-yellow-400 font-bold mt-1">{formatINR(user?.coins ?? 0)}</div>
        </div>
      </div>

      {/* Period header */}
      <div className="card-surface rounded-2xl p-6 mb-6 relative overflow-hidden">
        <div className="absolute -top-12 -right-12 w-44 h-44 bg-sky-500/15 blur-3xl rounded-full" />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-widest text-slate-500">Period</div>
            <div className="font-mono text-2xl text-slate-100 mt-1" data-testid="period-id">{p.period_id}</div>
            <div className="text-xs text-slate-500 mt-1 font-mono">starts {new Date(p.started_at).toLocaleTimeString()}</div>
          </div>
          <div className="text-center">
            <div className="text-xs uppercase tracking-widest text-slate-500">
              {locked ? "Locked · drawing" : "Time left"}
            </div>
            <div className={`font-mono text-6xl font-black mt-1 ${locked ? "text-red-400" : secondsToLock < 5 ? "text-amber-400" : "text-yellow-400"}`} data-testid="period-countdown">
              {secondsLeft}<span className="text-2xl text-slate-500">s</span>
            </div>
            {!locked && secondsToLock <= 5 && secondsToLock > 0 && (
              <div className="text-xs text-amber-400 font-mono mt-1">locks in {secondsToLock}s</div>
            )}
          </div>
          <div className="text-right">
            <div className="text-xs uppercase tracking-widest text-slate-500">Total in pot</div>
            <div className="font-mono text-2xl text-yellow-400 mt-1">{formatINR(p.total_stake || 0)}</div>
            <div className="text-xs text-slate-500 font-mono mt-1">{p.total_bets || 0} bets placed</div>
          </div>
        </div>
      </div>

      {/* Pick a digit */}
      <div className="card-surface rounded-2xl p-6 mb-6 relative">
        {locked && (
          <div className="absolute inset-0 z-10 rounded-2xl bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center" data-testid="lottery-locked-overlay">
            <Lock className="w-10 h-10 text-red-400 mb-2" />
            <div className="font-heading text-2xl font-black">Bets locked</div>
            <div className="text-slate-400 text-sm mt-1">Drawing result in {secondsLeft}s</div>
          </div>
        )}
        <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Pick a digit (0–9)</div>
        <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 mb-5">
          {Array.from({ length: 10 }, (_, d) => {
            const info = data.picks[String(d)] || { count: 0, stake: 0 };
            const isPick = pick === d;
            return (
              <button
                key={d}
                onClick={() => setPick(d)}
                data-testid={`lottery-pick-${d}`}
                className={`relative rounded-xl border py-4 transition-all ${
                  isPick ? "border-yellow-500 bg-yellow-500/10 text-yellow-300" : "border-white/10 text-slate-200 hover:border-white/30"
                }`}
              >
                <div className="font-heading font-black text-3xl">{d}</div>
                <div className="text-[10px] uppercase font-mono tracking-widest text-slate-500 mt-1">
                  {info.count} · {formatINR(info.stake)}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between mb-2">
          <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Stake</div>
          <div className="text-xs font-mono text-slate-500">balance {formatINR(user?.coins ?? 0)}</div>
        </div>
        <input
          type="number"
          min={1}
          value={stake}
          onChange={(e) => setStake(Math.max(0, Number(e.target.value) || 0))}
          data-testid="lottery-stake"
          className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-lg outline-none focus:border-yellow-500"
        />
        <div className="flex flex-wrap gap-2 mt-3">
          {STAKES.map((amt) => (
            <button key={amt} type="button" onClick={() => setStake(amt)} className="text-xs font-mono px-3 py-1.5 rounded border border-white/10 text-slate-300 hover:bg-white/5">
              {formatINR(amt)}
            </button>
          ))}
        </div>
        <button
          onClick={placeBet}
          disabled={busy || locked}
          data-testid="lottery-bet-submit"
          className="btn-gold w-full mt-5 py-3.5 rounded-lg text-sm disabled:opacity-50 inline-flex items-center justify-center gap-2"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          Bet on {pick} for {formatINR(stake)}
        </button>
      </div>

      {/* My bets in this period */}
      {data.my_bets.length > 0 && (
        <div className="card-surface rounded-2xl p-5 mb-6">
          <div className="text-xs uppercase tracking-widest text-slate-500 mb-3">Your bets this period</div>
          <div className="flex flex-wrap gap-2" data-testid="lottery-my-bets">
            {data.my_bets.map((b, i) => (
              <div key={i} className="rounded-md border border-yellow-500/30 bg-yellow-500/5 px-3 py-1.5 text-sm font-mono inline-flex items-center gap-2">
                <span className="font-bold text-yellow-300">{b.pick}</span>
                <span className="text-slate-300">{formatINR(b.stake)}</span>
                <span className="text-[10px] text-slate-500">{new Date(b.created_at).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Past periods */}
      {history && (
        <div className="card-surface rounded-2xl p-5">
          <div className="text-xs uppercase tracking-widest text-slate-500 mb-3">Recent results</div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2" data-testid="lottery-history">
            {history.periods.map((h) => (
              <div key={h.period_id} className="rounded-lg border border-white/10 px-3 py-2.5 text-center">
                <div className="font-mono text-[10px] text-slate-500 truncate">{h.period_id}</div>
                <div className="font-heading text-3xl font-black text-yellow-400 mt-1">{h.secret}</div>
                <div className="text-[10px] text-slate-500 font-mono">{h.total_bets} bets</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Result splash */}
      <AnimatePresence>
        {recentResult && (
          <motion.div
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur"
            data-testid="lottery-result-splash"
          >
            <div className="text-center">
              <div className="text-xs uppercase tracking-[0.4em] text-yellow-400 font-mono mb-3">{recentResult.period_id}</div>
              <div className="font-heading font-black text-yellow-400 text-9xl">{recentResult.secret}</div>
              <div className="text-slate-300 mt-3 text-sm">winning digit</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

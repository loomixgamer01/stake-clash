import { useWinBurst } from "../components/game/WinBurst";
import { usePayouts } from "../lib/usePayouts";
import { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import useLiveEvents from "../hooks/useLiveEvents";
import { formatINR, formatIST } from "../lib/format";
import { ArrowLeft, Lock, Loader2, Hash, Info, History } from "lucide-react";
import { toast } from "sonner";
import { NumberPreview } from "../components/game/GamePreviews";
import CollapsiblePreview from "../components/game/CollapsiblePreview";
import { motion, AnimatePresence } from "framer-motion";
import StakeInput from "../components/StakeInput";
import { sounds } from "../lib/sound";

// (STAKES presets moved into StakeInput component)

export default function NumberLottery() {
  const fireWin = useWinBurst();
  const digitPay = usePayouts()?.number?.digit ?? 9;
  const { user, refresh, adjustCoins } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [history, setHistory] = useState(null);
  const [pick, setPick] = useState(0);
  const [stake, setStake] = useState(10);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [recentResult, setRecentResult] = useState(null);
  const [showInstructions, setShowInstructions] = useState(false);

  const load = useCallback(async () => {
    try { const { data } = await api.get("/lottery/current?game=number"); setData(data); }
    catch { /* ignore */ }
  }, []);
  const loadHistory = useCallback(async () => {
    try { const { data } = await api.get("/lottery/history?game=number&limit=20"); setHistory(data); }
    catch { /* ignore */ }
  }, []);

  useEffect(() => { load(); loadHistory(); }, [load, loadHistory]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);

  // Countdown tick sound — 1 beep per second in last 8s, intense in last 5s.
  const lastTickedRef = useRef(0);
  useEffect(() => {
    if (!data?.period) return;
    const endsMs = new Date(data.period.ends_at).getTime();
    const sec = Math.max(0, Math.ceil((endsMs - now) / 1000));
    if (sec <= 8 && sec >= 1 && sec !== lastTickedRef.current) {
      lastTickedRef.current = sec;
      sounds.tick(sec <= 5);
    }
    if (sec > 8) lastTickedRef.current = 0;
  }, [now, data?.period?.ends_at]);

  // Auto-refresh recent results strip when current period changes (even if SSE missed)
  const lastPeriodIdRef = useRef(null);
  useEffect(() => {
    const pid = data?.period?.period_id;
    if (pid && pid !== lastPeriodIdRef.current) {
      lastPeriodIdRef.current = pid;
      loadHistory();
    }
  }, [data?.period?.period_id, loadHistory]);

  // Safety-net: if the period's end-time passes and no SSE event arrives within
  // 200ms, poll /lottery/current every 800ms until the period_id changes.
  useEffect(() => {
    if (!data?.period) return;
    const endsMs = new Date(data.period.ends_at).getTime();
    const delay = Math.max(0, endsMs - Date.now() + 200);
    let pollId = null;
    const timeoutId = setTimeout(() => {
      let count = 0;
      pollId = setInterval(() => {
        count += 1;
        load();
        loadHistory();
        if (count >= 20) {
          clearInterval(pollId);
          pollId = null;
        }
      }, 800);
    }, delay);
    return () => {
      clearTimeout(timeoutId);
      if (pollId) clearInterval(pollId);
    };
  }, [data?.period?.period_id, load, loadHistory]);

  useLiveEvents((ev) => {
    if (ev.payload?.game && ev.payload.game !== "number") return;
    if (["period_open", "period_locked", "lottery_bet_placed"].includes(ev.type)) load();
    if (ev.type === "period_settled" && ev.payload.game === "number") {
      setRecentResult({ period_id: ev.payload.period_id, secret: ev.payload.secret });
      const myBets = data?.my_bets || [];
      if (myBets.length > 0) {
        const winAmt = myBets.filter((b) => Number(b.pick) === Number(ev.payload.secret)).reduce((t, b) => t + b.stake * digitPay, 0);
        if (winAmt > 0) fireWin(winAmt, digitPay); else sounds.loss();
      }
      load(); loadHistory(); refresh();
      setTimeout(() => setRecentResult(null), 2000);
    }
  });

  if (!data) return <div className="text-slate-400 font-mono">Loading…</div>;

  const p = data.period;
  const endsMs = new Date(p.ends_at).getTime();
  const lockMs = new Date(p.lock_at).getTime();
  const secondsLeft = Math.max(0, Math.ceil((endsMs - now) / 1000));
  const secondsToLock = Math.max(0, Math.ceil((lockMs - now) / 1000));
  const locked = now >= lockMs;

  const placeBet = async () => {
    if (stake <= 0) return toast.error("Stake must be positive");
    if (!user || user.coins < stake) return toast.error("Not enough balance");
    setBusy(true);
    try {
      await api.post("/lottery/bet", { game: "number", pick: String(pick), stake: Number(stake) });
      sounds.bet();
      adjustCoins(-Number(stake));
      refresh();
      load();
      toast.success(`Bet ${formatINR(stake)} on ${pick}`);
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-5xl mx-auto" data-testid="number-lottery-page">
      <button onClick={() => navigate("/games")} className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white mb-3">
        <ArrowLeft className="w-4 h-4" /> All games
      </button>

      <div className="mb-4"><CollapsiblePreview storageKey="preview-lucky"><NumberPreview /></CollapsiblePreview></div>

      <div className="flex items-end justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="font-heading text-xl font-semibold inline-flex items-center gap-2">
            <Hash className="w-5 h-5 text-sky-400" /> Lucky Number
          </h1>
          <p className="text-[11px] text-slate-400 mt-1">15-second rounds. Pick a digit for a {digitPay}× payout.</p>
        </div>
      </div>

      {/* Last 3 results strip (auto-updates on period_settled) */}
      {history && history.periods?.length > 0 && (
        <div className="card-surface rounded-xl p-4 mb-4" data-testid="number-recent-strip">
          <div className="text-[10px] uppercase tracking-[0.25em] text-slate-500 font-bold mb-2">Last 3 results</div>
          <div className="grid grid-cols-3 gap-2">
            {history.periods.slice(0, 3).map((h) => (
              <div key={h.period_id} className="px-3 py-2 rounded-lg bg-black/40 border border-white/10 flex items-center justify-between">
                <div className="text-[10px] text-slate-500 font-mono truncate">{h.period_id.slice(-4)}</div>
                <span className="font-heading text-2xl font-semibold text-sky-300">{h.secret}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Period header */}
      <div className="card-surface rounded-xl p-4 mb-5 relative overflow-hidden">
        <div className="absolute -top-12 -right-12 w-44 h-44 bg-sky-500/15 blur-3xl rounded-full" />

        {/* Inline result splash */}
        <AnimatePresence>
          {recentResult && (
            <motion.div
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.25 }}
              className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/85 backdrop-blur-sm rounded-xl"
              data-testid="number-result-splash"
            >
              <div className="text-[10px] uppercase tracking-[0.4em] text-slate-400 mb-2">{recentResult.period_id}</div>
              <div className="font-heading font-semibold text-sky-300 text-7xl">{recentResult.secret}</div>
              <div className="text-slate-300 mt-2 text-xs uppercase tracking-widest">winning digit</div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-widest text-slate-500">Period</div>
            <div className="font-mono text-sm text-slate-100 mt-0.5 break-all" data-testid="number-period-id">{p.period_id}</div>
            <div className="text-[10px] text-slate-500 mt-0.5 font-mono">{formatIST(p.started_at)}</div>
          </div>
          <div className="text-center">
            <div className="text-[10px] uppercase tracking-widest text-slate-500">
              {locked ? "Locked · drawing" : "Time left"}
            </div>
            <div className={`font-mono text-4xl font-semibold mt-0.5 ${locked ? "text-red-400" : secondsToLock < 5 ? "text-amber-400" : "text-yellow-400"}`} data-testid="number-countdown">
              {secondsLeft}<span className="text-lg text-slate-500">s</span>
            </div>
            {!locked && secondsToLock <= 5 && secondsToLock > 0 && (
              <div className="text-[10px] text-amber-400 font-mono mt-0.5">locks in {secondsToLock}s</div>
            )}
          </div>
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-widest text-slate-500">Pool</div>
            <div className="font-mono text-sm text-yellow-400 mt-0.5">{formatINR(p.total_stake || 0)}</div>
            <div className="text-[10px] text-slate-500 font-mono mt-0.5">{p.total_bets || 0} bets</div>
          </div>
        </div>
      </div>

      {/* Pick a digit */}
      <div className="card-surface rounded-xl p-6 mb-4 relative">
        {locked && (
          <div className="absolute inset-0 z-10 rounded-xl bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center" data-testid="number-locked-overlay">
            <Lock className="w-10 h-10 text-red-400 mb-2" />
            <div className="font-heading text-2xl font-semibold">Bets locked</div>
            <div className="text-slate-400 text-sm mt-1">Drawing in {secondsLeft}s</div>
          </div>
        )}
        <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Pick a digit (0–9) · {digitPay}× payout</div>
        <div className="grid grid-cols-5 gap-2 mb-5">
          {Array.from({ length: 10 }, (_, d) => {
            const info = data.picks[String(d)] || { count: 0, stake: 0 };
            const isPick = pick === d;
            return (
              <button
                key={d}
                onClick={() => setPick(d)}
                data-testid={`number-pick-${d}`}
                className={`relative rounded-xl border py-2.5 transition-all ${
                  isPick ? "border-sky-500 bg-sky-500/10 text-sky-300" : "border-white/10 text-slate-200 hover:border-white/30"
                }`}
              >
                <div className="font-heading font-semibold text-2xl leading-none">{d}</div>
                <div className="text-[9px] uppercase font-mono tracking-widest text-slate-500 mt-1 truncate px-1">
                  {info.count}·{formatINR(info.stake)}
                </div>
              </button>
            );
          })}
        </div>

        <StakeInput value={stake} onChange={setStake} max={user?.coins ?? 0} testid="number-stake" />
        <button
          onClick={placeBet}
          disabled={busy || locked}
          data-testid="number-bet-submit"
          className="btn-gold w-full mt-5 py-3.5 rounded-lg text-sm disabled:opacity-50 inline-flex items-center justify-center gap-2"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          Bet on {pick} for {formatINR(stake)}
        </button>
      </div>

      {/* My bets in this period */}
      {data.my_bets.length > 0 && (
        <div className="card-surface rounded-xl p-5 mb-4">
          <div className="text-xs uppercase tracking-widest text-slate-500 mb-3">Your bets this period</div>
          <div className="flex flex-wrap gap-2" data-testid="number-my-bets">
            {data.my_bets.map((b, i) => (
              <div key={i} className="rounded-md border border-yellow-500/30 bg-yellow-500/5 px-3 py-1.5 text-sm font-mono inline-flex items-center gap-2">
                <span className="font-bold text-yellow-300">{b.pick}</span>
                <span className="text-slate-300">{formatINR(b.stake)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live picks */}
      <div className="card-surface rounded-xl p-5 mb-6">
        <div className="text-xs uppercase tracking-widest text-slate-500 mb-3">Live picks</div>
        <div className="max-h-44 overflow-y-auto" data-testid="number-live-feed">
          {data.live_bets.length === 0 && <div className="text-xs text-slate-500 font-mono">No bets yet.</div>}
          <div className="space-y-1">
            {data.live_bets.map((b, i) => (
              <div key={i} className="grid grid-cols-3 items-center gap-2 text-xs font-mono py-1.5 border-b border-white/5">
                <span className="text-slate-400 truncate text-left">@{b.username}</span>
                <span className="font-bold text-sky-300 text-center">picked {b.pick}</span>
                <span className="text-slate-300 text-right tabular-nums">{formatINR(b.stake)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* History */}
      <div className="card-surface rounded-xl p-5 mb-6">
        <div className="text-xs uppercase tracking-widest text-slate-500 mb-3 flex items-center gap-2">
          <History className="w-3.5 h-3.5" /> Recent results
        </div>
        {history && (
          <div className="overflow-x-auto" data-testid="number-history">
            <table className="w-full text-xs font-mono">
              <thead className="text-slate-500">
                <tr><th className="text-left py-2 px-2">Period</th><th className="text-left py-2 px-2">Date / Time</th><th className="text-center py-2 px-2">Result</th><th className="text-right py-2 px-2">Bets</th></tr>
              </thead>
              <tbody>
                {history.periods.map((h) => (
                    <tr key={h.period_id} className="border-t border-white/5">
                      <td className="py-2 px-2 text-slate-300 truncate max-w-[10rem]">{h.period_id}</td>
                      <td className="py-2 px-2 text-slate-500">{formatIST(h.ended_at)}</td>
                      <td className="py-2 px-2 text-center font-semibold text-2xl text-sky-300">{h.secret}</td>
                      <td className="py-2 px-2 text-right text-slate-400">{h.total_bets}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Instructions */}
      <div className="card-surface rounded-xl p-5">
        <button onClick={() => setShowInstructions(!showInstructions)} className="flex items-center justify-between w-full" data-testid="number-toggle-instructions">
          <span className="text-xs uppercase tracking-widest text-slate-400 font-bold inline-flex items-center gap-2">
            <Info className="w-3.5 h-3.5" /> How to play
          </span>
          <span className="text-slate-500 text-xs">{showInstructions ? "Hide" : "Show"}</span>
        </button>
        {showInstructions && (
          <div className="text-sm text-slate-300 leading-relaxed mt-4 space-y-2 font-mono">
            <p>• A new round starts every <b className="text-yellow-300">15 seconds</b>. Bets close in the last <b className="text-red-300">5 seconds</b>.</p>
            <p>• Pick a digit from <b>0 to 9</b> and choose your stake.</p>
            <p>• When the timer hits zero, the system draws one digit. If it matches, you win <b className="text-yellow-300">{digitPay}× your stake</b>.</p>
            <p>• Each round is independent and fair-odds.</p>
          </div>
        )}
      </div>

      {/* Result splash is shown inline inside the period card above */}
    </div>
  );
}

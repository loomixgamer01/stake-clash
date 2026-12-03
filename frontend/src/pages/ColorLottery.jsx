import { useWinBurst } from "../components/game/WinBurst";
import { usePayouts } from "../lib/usePayouts";
import { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import useLiveEvents from "../hooks/useLiveEvents";
import { formatINR, formatIST } from "../lib/format";
import { ArrowLeft, Lock, Loader2, Sparkles, Info, History } from "lucide-react";
import { toast } from "sonner";
import { ColorPreview } from "../components/game/GamePreviews";
import CollapsiblePreview from "../components/game/CollapsiblePreview";
import { motion, AnimatePresence } from "framer-motion";
import StakeInput from "../components/StakeInput";
import { sounds } from "../lib/sound";

// (STAKES presets moved into StakeInput component)

// Wingo-style palette: 1,3,7,9=green ; 2,4,6,8=red ; 0,5=violet
const DIGIT_COLOR = (d) => {
  if (d === 0 || d === 5) return "violet";
  return d % 2 === 0 ? "red" : "green";
};

const COLOR_HEX = {
  red: "#ef4444",
  green: "#10b981",
  violet: "#a855f7",
};

const PICK_LABEL = {
  red: "Red", green: "Green", violet: "Violet",
  big: "Big (5–9)", small: "Small (0–4)",
};

function PeriodCountdown({ p, now }) {
  const endsMs = new Date(p.ends_at).getTime();
  const lockMs = new Date(p.lock_at).getTime();
  const secondsLeft = Math.max(0, Math.ceil((endsMs - now) / 1000));
  const secondsToLock = Math.max(0, Math.ceil((lockMs - now) / 1000));
  const locked = now >= lockMs;

  // Two digits big timer style
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");
  return (
    <div className="text-center">
      <div className="text-[10px] uppercase tracking-[0.3em] text-slate-500 mb-2">
        {locked ? "Drawing result…" : secondsToLock <= 5 ? "Bets locking soon" : "Place your bets"}
      </div>
      <div className={`flex items-center justify-center gap-1 font-mono font-semibold ${locked ? "text-red-400" : secondsToLock < 5 ? "text-amber-400" : "text-yellow-400"}`}
           data-testid="color-countdown">
        {[mm[0], mm[1], ":", ss[0], ss[1]].map((c, i) => (
          c === ":"
            ? <span key={i} className="text-5xl sm:text-6xl px-1">:</span>
            : <span key={i} className="text-5xl sm:text-6xl bg-black/40 rounded-md px-3 py-1 border border-white/10">{c}</span>
        ))}
      </div>
    </div>
  );
}

export default function ColorLottery() {
  const fireWin = useWinBurst();
  const pay = usePayouts()?.color || { red: 2.25, green: 2.25, violet: 4.5, big: 1.8, small: 1.8, digit: 9 };
  const { user, refresh, adjustCoins } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [history, setHistory] = useState(null);
  const [pick, setPick] = useState(null);     // string: red/green/violet/big/small/0..9
  const [stake, setStake] = useState(10);
  const [multiplier, setMultiplier] = useState(1);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [recentResult, setRecentResult] = useState(null);
  const [showInstructions, setShowInstructions] = useState(false);

  const load = useCallback(async () => {
    try { const { data } = await api.get("/lottery/current?game=color"); setData(data); }
    catch { /* ignore */ }
  }, []);
  const loadHistory = useCallback(async () => {
    try { const { data } = await api.get("/lottery/history?game=color&limit=20"); setHistory(data); }
    catch { /* ignore */ }
  }, []);

  useEffect(() => { load(); loadHistory(); }, [load, loadHistory]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);

  // Countdown tick sound — 1 beep per second in last 10s, intense in last 5s.
  const lastTickedRef = useRef(0);
  useEffect(() => {
    if (!data?.period) return;
    const endsMs = new Date(data.period.ends_at).getTime();
    const sec = Math.max(0, Math.ceil((endsMs - now) / 1000));
    if (sec <= 10 && sec >= 1 && sec !== lastTickedRef.current) {
      lastTickedRef.current = sec;
      sounds.tick(sec <= 5);
    }
    if (sec > 10) lastTickedRef.current = 0;
  }, [now, data?.period?.ends_at]);

  // When the current period changes, refresh the last-3 results history strip
  // too. This guarantees recent results auto-update even when the SSE
  // `period_settled` event is delayed or missed.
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
    if (ev.payload?.game && ev.payload.game !== "color") return;
    if (["period_open", "period_locked", "lottery_bet_placed"].includes(ev.type)) load();
    if (ev.type === "period_settled" && ev.payload.game === "color") {
      setRecentResult({ period_id: ev.payload.period_id, secret: ev.payload.secret });
      // Play win/loss sound if the current user had a bet in this round
      const myBets = data?.my_bets || [];
      const secret = ev.payload.secret;
      let winAmt = 0;
      const RED = new Set([2,4,6,8]); const GREEN = new Set([1,3,7,9]);
      for (const b of myBets) {
        const p = String(b.pick);
        const hit = (p === "red" && RED.has(secret)) || (p === "green" && GREEN.has(secret))
          || (p === "violet" && (secret === 0 || secret === 5)) || (p === "big" && secret >= 5)
          || (p === "small" && secret < 5) || (/^\d$/.test(p) && Number(p) === secret);
        if (hit) winAmt += b.stake * (/^\d$/.test(p) ? pay.digit : pay[p] || 0);
      }
      if (winAmt > 0) fireWin(winAmt);
      else if (myBets.length > 0) sounds.loss();
      load(); loadHistory(); refresh();
      setTimeout(() => setRecentResult(null), 2000);
    }
  });

  if (!data) return <div className="text-slate-400 font-mono">Loading…</div>;

  const p = data.period;
  const endsMs = new Date(p.ends_at).getTime();
  const lockMs = new Date(p.lock_at).getTime();
  const secondsLeft = Math.max(0, Math.ceil((endsMs - now) / 1000));
  const locked = now >= lockMs;

  const openPicker = (val, mult) => {
    if (locked) return toast.error("Bets are locked. Wait for the next round.");
    setPick(val);
    setMultiplier(mult);
  };

  const placeBet = async () => {
    if (!pick) return toast.error("Choose your pick first");
    if (stake <= 0) return toast.error("Stake must be positive");
    if (!user || user.coins < stake) return toast.error("Not enough balance");
    setBusy(true);
    try {
      await api.post("/lottery/bet", { game: "color", pick: String(pick), stake: Number(stake) });
      sounds.bet();
      adjustCoins(-Number(stake));
      refresh();
      load();
      toast.success(`Placed ${formatINR(stake)} on ${PICK_LABEL[pick] || pick}`);
      setPick(null);
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-5xl mx-auto aurora-stage" data-testid="color-lottery-page">
      <button onClick={() => navigate("/games")} className="press-haptic inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white mb-3">
        <ArrowLeft className="w-4 h-4" /> All games
      </button>

      <div className="mb-4"><CollapsiblePreview storageKey="preview-color"><ColorPreview /></CollapsiblePreview></div>

      <div className="flex items-end justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-semibold inline-flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#F5C518]" strokeWidth={2} /> Color Prediction
          </h1>
          <p className="text-xs text-slate-400 mt-1">30-second rounds. Fair odds.</p>
        </div>
      </div>

      {/* Last 3 results strip (auto-updates on period_settled via load()) */}
      {history && history.periods?.length > 0 && (
        <div className="aurora-card p-4 mb-4" data-testid="color-recent-strip">
          <div className="text-[10px] uppercase tracking-[0.25em] text-slate-500 font-bold mb-2">Last 3 results</div>
          <div className="grid grid-cols-3 gap-2">
            {history.periods.slice(0, 3).map((h) => (
              <div key={h.period_id} className="press-haptic px-3 py-2 rounded-lg bg-white/[0.03] border border-white/10 flex items-center justify-between backdrop-blur-md">
                <div className="min-w-0">
                  <div className="text-[10px] text-slate-500 font-mono truncate">{h.period_id.slice(-4)}</div>
                  <div className="text-[9px] text-slate-600 uppercase">{h.size}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: COLOR_HEX[h.color] }} />
                  <span className="font-heading text-xl font-semibold" style={{ color: COLOR_HEX[h.color], textShadow: `0 0 10px ${COLOR_HEX[h.color]}88` }}>{h.secret}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Period header */}
      <div className="aurora-card p-5 mb-4 relative overflow-hidden">

        {/* Inline result splash inside the prediction box */}
        <AnimatePresence>
          {recentResult && (
            <motion.div
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.25 }}
              className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/85 backdrop-blur-sm rounded-xl"
              data-testid="color-result-splash"
            >
              <div className="text-[10px] uppercase tracking-[0.4em] text-slate-400 mb-2">{recentResult.period_id}</div>
              <div
                className="font-heading font-semibold text-6xl sm:text-7xl w-24 h-24 rounded-full flex items-center justify-center"
                style={{
                  background: DIGIT_COLOR(recentResult.secret) === "violet"
                    ? `linear-gradient(135deg, ${COLOR_HEX.red}, ${COLOR_HEX.violet})`
                    : COLOR_HEX[DIGIT_COLOR(recentResult.secret)],
                  color: "white",
                }}
              >
                {recentResult.secret}
              </div>
              <div className="text-slate-300 mt-2 text-xs uppercase tracking-widest">winning number</div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
          <div>
            <div className="text-xs uppercase tracking-widest text-slate-500">Period</div>
            <div className="font-mono text-xl text-slate-100 mt-1 break-all" data-testid="color-period-id">{p.period_id}</div>
            <div className="text-xs text-slate-500 mt-1 font-mono">{formatIST(p.started_at)}</div>
          </div>
          <PeriodCountdown p={p} now={now} />
          <div className="text-right">
            <div className="text-xs uppercase tracking-widest text-slate-500">Pool</div>
            <div className="font-mono text-xl text-yellow-400 mt-1">{formatINR(p.total_stake || 0)}</div>
            <div className="text-xs text-slate-500 font-mono mt-1">{p.total_bets || 0} bets</div>
          </div>
        </div>
      </div>

      {/* Color buttons */}
      <div className="aurora-card p-4 mb-4 relative">
        {locked && (
          <div className="absolute inset-0 z-10 rounded-xl bg-[#101114]/85 backdrop-blur-sm flex flex-col items-center justify-center" data-testid="color-locked-overlay">
            <Lock className="w-10 h-10 text-red-400 mb-2" />
            <div className="font-heading text-2xl font-semibold">Bets locked</div>
            <div className="text-slate-400 text-sm mt-1">Drawing in {secondsLeft}s</div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-3 mb-5">
          {["green", "violet", "red"].map((c) => (
            <button
              key={c}
              data-testid={`color-pick-${c}`}
              onClick={() => openPicker(c, c === "violet" ? pay.violet : pay.red)}
              style={{ background: COLOR_HEX[c], color: "white" }}
              className="press-haptic rounded-lg h-14 flex flex-col items-center justify-center hover:brightness-110 transition-[filter,transform] duration-150"
            >
              <span className="text-sm font-semibold leading-none">{c[0].toUpperCase() + c.slice(1)}</span>
              <span className="text-[11px] font-mono tabular-nums opacity-85 mt-1 leading-none">{c === "violet" ? pay.violet : pay.red}×</span>
            </button>
          ))}
        </div>

        {/* Digit grid 0-9 */}
        <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 mb-5">
          {Array.from({ length: 10 }, (_, d) => {
            const dc = DIGIT_COLOR(d);
            const info = data.picks[String(d)] || { count: 0, stake: 0 };
            return (
              <button
                key={d}
                data-testid={`color-digit-${d}`}
                onClick={() => openPicker(String(d), pay.digit)}
                className="press-haptic relative rounded-lg border border-white/[0.06] bg-[#14161A] py-2.5 hover:border-white/15 transition-colors"
              >
                <div
                  className="mx-auto w-9 h-9 rounded-full flex items-center justify-center font-semibold text-lg tabular-nums"
                  style={{
                    background: dc === "violet"
                      ? `linear-gradient(135deg, ${COLOR_HEX.red}, ${COLOR_HEX.violet})`
                      : COLOR_HEX[dc],
                    color: "white",
                  }}
                >{d}</div>
                <div className="text-[10px] font-mono tabular-nums text-zinc-500 mt-1.5">
                  {info.count}·{formatINR(info.stake)}
                </div>
              </button>
            );
          })}
        </div>

        {/* Big / Small */}
        <div className="grid grid-cols-2 gap-3">
          <button
            data-testid="color-pick-big"
            onClick={() => openPicker("big", pay.big)}
            className="press-haptic rounded-lg h-14 flex flex-col items-center justify-center border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15 text-amber-300 transition-colors duration-150"
          >
            <span className="text-sm font-semibold leading-none">Big</span>
            <span className="text-[11px] font-mono tabular-nums opacity-80 mt-1 leading-none">5–9 · {pay.big}×</span>
          </button>
          <button
            data-testid="color-pick-small"
            onClick={() => openPicker("small", pay.small)}
            className="press-haptic rounded-lg h-14 flex flex-col items-center justify-center border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/15 text-sky-300 transition-colors duration-150"
          >
            <span className="text-sm font-semibold leading-none">Small</span>
            <span className="text-[11px] font-mono tabular-nums opacity-80 mt-1 leading-none">0–4 · {pay.small}×</span>
          </button>
        </div>
      </div>

      {/* My bets in this period */}
      {data.my_bets.length > 0 && (
        <div className="card-surface rounded-xl p-5 mb-4">
          <div className="text-xs uppercase tracking-widest text-slate-500 mb-3">Your bets this period</div>
          <div className="flex flex-wrap gap-2" data-testid="color-my-bets">
            {data.my_bets.map((b, i) => (
              <div key={i} className="rounded-md border border-yellow-500/30 bg-yellow-500/5 px-3 py-1.5 text-sm font-mono inline-flex items-center gap-2">
                <span className="font-bold text-yellow-300 uppercase">{PICK_LABEL[b.pick] || b.pick}</span>
                <span className="text-slate-300">{formatINR(b.stake)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live picks ticker */}
      <div className="card-surface rounded-xl p-5 mb-6">
        <div className="text-xs uppercase tracking-widest text-slate-500 mb-3 flex items-center justify-between">
          <span>Live picks</span>
          <span className="text-slate-600">real players only</span>
        </div>
        <div className="max-h-48 overflow-y-auto" data-testid="color-live-feed">
          {data.live_bets.length === 0 && <div className="text-xs text-slate-500 font-mono">No bets yet.</div>}
          <div className="space-y-1">
            {data.live_bets.map((b, i) => (
              <div key={i} className="grid grid-cols-3 items-center gap-2 text-xs font-mono py-1.5 border-b border-white/5">
                <span className="text-slate-400 truncate text-left">@{b.username}</span>
                <span className="uppercase font-bold text-center" style={{ color: ["red", "green", "violet"].includes(b.pick) ? COLOR_HEX[b.pick] : (b.pick === "big" ? "#fbbf24" : b.pick === "small" ? "#7dd3fc" : "#fde047") }}>
                  {PICK_LABEL[b.pick] || b.pick}
                </span>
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
          <div data-testid="color-history">
            <div className="grid grid-cols-[1fr_48px_72px_52px] gap-2 px-1 pb-2 text-[11px] text-zinc-500">
              <span>Period</span><span className="text-center">No.</span><span className="text-center">Color</span><span className="text-right">Size</span>
            </div>
            {history.periods.map((h) => (
              <div key={h.period_id} className="grid grid-cols-[1fr_48px_72px_52px] gap-2 items-center px-1 py-2 border-t border-white/5 text-xs">
                <span className="font-mono tabular-nums text-zinc-300 truncate">{h.period_id}</span>
                <span className="text-center font-semibold text-base tabular-nums text-zinc-100">{h.secret}</span>
                <span className="inline-flex items-center justify-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: COLOR_HEX[h.color] }} />
                  <span className="capitalize" style={{ color: COLOR_HEX[h.color] }}>{h.color}</span>
                </span>
                <span className="text-right capitalize text-zinc-400">{h.size}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Instructions */}
      <div className="card-surface rounded-xl p-5">
        <button onClick={() => setShowInstructions(!showInstructions)} className="flex items-center justify-between w-full" data-testid="color-toggle-instructions">
          <span className="text-xs uppercase tracking-widest text-slate-400 font-bold inline-flex items-center gap-2">
            <Info className="w-3.5 h-3.5" /> How to play
          </span>
          <span className="text-slate-500 text-xs">{showInstructions ? "Hide" : "Show"}</span>
        </button>
        {showInstructions && (
          <div className="text-sm text-slate-300 leading-relaxed mt-4 space-y-2 font-mono">
            <p>• A new round starts every <b className="text-yellow-300">30 seconds</b>. Bets close in the last <b className="text-red-300">5 seconds</b>.</p>
            <p>• Tap a <b>color</b>, a <b>digit 0–9</b>, or <b>Big/Small</b> to choose your bet.</p>
            <p>• The system draws one digit 0–9 at the end of the round.</p>
            <p>• <span style={{ color: COLOR_HEX.red }}>Red</span> (2,4,6,8) and <span style={{ color: COLOR_HEX.green }}>Green</span> (1,3,7,9) pay <b>{pay.red}×</b>. <span style={{ color: COLOR_HEX.violet }}>Violet</span> (0 or 5) pays <b>{pay.violet}×</b>.</p>
            <p>• Big (5–9) and Small (0–4) pay <b>{pay.big}×</b>. Matching the exact digit pays <b>{pay.digit}×</b>.</p>
            <p>• Results are 100% random — fair-odds.</p>
          </div>
        )}
      </div>

      {/* Pick modal */}
      <AnimatePresence>
        {pick && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur p-4"
            data-testid="color-bet-modal"
            onClick={() => setPick(null)}>
            <motion.div
              initial={{ scale: 0.85, y: 30 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.85 }}
              onClick={(e) => e.stopPropagation()}
              className="card-surface rounded-xl p-6 w-full max-w-md"
            >
              <div className="text-center mb-5">
                <div className="text-xs uppercase tracking-widest text-slate-500">Confirm bet</div>
                <div className="font-heading text-3xl font-semibold mt-2 uppercase"
                     style={{ color: ["red","green","violet"].includes(pick) ? COLOR_HEX[pick] : "#fde047" }}>
                  {PICK_LABEL[pick] || pick}
                </div>
                <div className="text-xs text-slate-400 font-mono mt-1">Pays {multiplier}× if you win</div>
              </div>
              <StakeInput value={stake} onChange={setStake} max={user?.coins ?? 0} testid="color-stake" />
              <button
                disabled={busy} onClick={placeBet} data-testid="color-confirm-bet"
                className="btn-gold w-full mt-5 py-3.5 rounded-lg text-sm disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Confirm — {formatINR(stake)} on {PICK_LABEL[pick] || pick}
              </button>
              <button onClick={() => setPick(null)} className="block w-full mt-2 text-xs text-slate-500 hover:text-slate-300">cancel</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Result splash is shown inline inside the period card above */}
    </div>
  );
}

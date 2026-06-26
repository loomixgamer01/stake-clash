import { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import useLiveEvents from "../hooks/useLiveEvents";
import { formatINR, formatIST } from "../lib/format";
import { ArrowLeft, Lock, Loader2, Sparkles, Info, History } from "lucide-react";
import { toast } from "sonner";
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
      <div className={`flex items-center justify-center gap-1 font-mono font-black ${locked ? "text-red-400" : secondsToLock < 5 ? "text-amber-400" : "text-yellow-400"}`}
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
  const { user, refresh } = useAuth();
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
      let won = false;
      const RED = new Set([2,4,6,8]); const GREEN = new Set([1,3,7,9]);
      for (const b of myBets) {
        const p = String(b.pick);
        if (p === "red" && RED.has(secret)) { won = true; break; }
        if (p === "green" && GREEN.has(secret)) { won = true; break; }
        if (p === "violet" && (secret === 0 || secret === 5)) { won = true; break; }
        if (p === "big" && secret >= 5) { won = true; break; }
        if (p === "small" && secret < 5) { won = true; break; }
        if (/^\d$/.test(p) && Number(p) === secret) { won = true; break; }
      }
      if (myBets.length > 0) (won ? sounds.win : sounds.loss)();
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
      await refresh();
      await load();
      toast.success(`Placed ${formatINR(stake)} on ${PICK_LABEL[pick] || pick}`);
      setPick(null);
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-5xl mx-auto aurora-stage" data-testid="color-lottery-page">
      <button onClick={() => navigate("/games")} className="press-haptic inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white mb-6">
        <ArrowLeft className="w-4 h-4" /> All games
      </button>

      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <span className="text-[10px] sm:text-xs uppercase tracking-[0.15em] sm:tracking-[0.25em] text-yellow-400 font-bold font-mono">// 30 second round · provably fair</span>
          <h1 className="font-heading text-3xl sm:text-5xl font-black mt-2 inline-flex items-center gap-3">
            <Sparkles className="w-7 h-7 sm:w-8 sm:h-8 text-violet-400" /> Color Prediction
          </h1>
        </div>
        <div className="text-right">
          <div className="text-xs uppercase tracking-widest text-slate-500">Balance</div>
          <div className="font-mono text-2xl text-yellow-400 font-bold mt-1">{formatINR(user?.coins ?? 0)}</div>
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
                  <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: COLOR_HEX[h.color], boxShadow: `0 0 12px ${COLOR_HEX[h.color]}` }} />
                  <span className="font-heading text-xl font-black" style={{ color: COLOR_HEX[h.color], textShadow: `0 0 10px ${COLOR_HEX[h.color]}88` }}>{h.secret}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Period header */}
      <div className="aurora-card p-6 mb-6 relative overflow-hidden">
        <div className="absolute -top-12 -right-12 w-44 h-44 bg-violet-500/15 blur-3xl rounded-full" />

        {/* Inline result splash inside the prediction box */}
        <AnimatePresence>
          {recentResult && (
            <motion.div
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.25 }}
              className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/85 backdrop-blur-sm rounded-2xl"
              data-testid="color-result-splash"
            >
              <div className="text-[10px] uppercase tracking-[0.4em] text-slate-400 mb-2">{recentResult.period_id}</div>
              <div
                className="font-heading font-black text-6xl sm:text-7xl w-24 h-24 rounded-full flex items-center justify-center"
                style={{
                  background: DIGIT_COLOR(recentResult.secret) === "violet"
                    ? `linear-gradient(135deg, ${COLOR_HEX.red}, ${COLOR_HEX.violet})`
                    : COLOR_HEX[DIGIT_COLOR(recentResult.secret)],
                  color: "white",
                  boxShadow: "0 18px 50px rgba(0,0,0,0.55)",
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
      <div className="aurora-card p-6 mb-4 relative">
        {locked && (
          <div className="absolute inset-0 z-10 rounded-[22px] bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center" data-testid="color-locked-overlay">
            <Lock className="w-10 h-10 text-red-400 mb-2" />
            <div className="font-heading text-2xl font-black">Bets locked</div>
            <div className="text-slate-400 text-sm mt-1">Drawing in {secondsLeft}s</div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-3 mb-5">
          {["green", "violet", "red"].map((c) => (
            <button
              key={c}
              data-testid={`color-pick-${c}`}
              onClick={() => openPicker(c, c === "violet" ? 4.5 : 2)}
              style={{ background: COLOR_HEX[c], color: "white" }}
              className="glow-chip press-haptic aurora-ring rounded-xl py-5 font-heading font-black text-xl shadow-lg hover:brightness-110 transition-all relative overflow-hidden"
              data-pulse="true"
            >
              <span className="relative">{c.toUpperCase()}</span>
              <span className="absolute right-2 bottom-1 text-[10px] opacity-80 font-mono">{c === "violet" ? "4.5×" : "2×"}</span>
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
                onClick={() => openPicker(String(d), 9)}
                className="press-haptic relative rounded-xl border border-white/10 py-3 hover:border-yellow-500/40 hover:bg-white/[0.03] transition-all group backdrop-blur-md"
              >
                <div
                  className="mx-auto w-10 h-10 rounded-full flex items-center justify-center font-heading font-black text-2xl shadow-lg"
                  style={{
                    background: dc === "violet"
                      ? `linear-gradient(135deg, ${COLOR_HEX.red}, ${COLOR_HEX.violet})`
                      : COLOR_HEX[dc],
                    color: "white",
                    boxShadow: `0 6px 16px ${dc === "violet" ? "rgba(168,85,247,0.4)" : `${COLOR_HEX[dc]}55`}`,
                  }}
                >{d}</div>
                <div className="text-[10px] uppercase font-mono tracking-widest text-slate-500 mt-2">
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
            onClick={() => openPicker("big", 2)}
            className="glow-chip press-haptic rounded-xl py-4 font-heading font-black text-amber-200 text-xl border-2 border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 transition-all"
            data-pulse="true"
            style={{ color: "#fbbf24" }}
          >
            BIG <span className="text-xs font-mono ml-2 opacity-70">5–9 · 2×</span>
          </button>
          <button
            data-testid="color-pick-small"
            onClick={() => openPicker("small", 2)}
            className="glow-chip press-haptic rounded-xl py-4 font-heading font-black text-sky-200 text-xl border-2 border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 transition-all"
            data-pulse="true"
            style={{ color: "#7dd3fc" }}
          >
            SMALL <span className="text-xs font-mono ml-2 opacity-70">0–4 · 2×</span>
          </button>
        </div>
      </div>

      {/* My bets in this period */}
      {data.my_bets.length > 0 && (
        <div className="card-surface rounded-2xl p-5 mb-4">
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
      <div className="card-surface rounded-2xl p-5 mb-6">
        <div className="text-xs uppercase tracking-widest text-slate-500 mb-3 flex items-center justify-between">
          <span>Live picks</span>
          <span className="text-slate-600">others are betting…</span>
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
      <div className="card-surface rounded-2xl p-5 mb-6">
        <div className="text-xs uppercase tracking-widest text-slate-500 mb-3 flex items-center gap-2">
          <History className="w-3.5 h-3.5" /> Recent results
        </div>
        {history && (
          <div className="overflow-x-auto" data-testid="color-history">
            <table className="w-full text-xs font-mono">
              <thead className="text-slate-500">
                <tr><th className="text-left py-2 px-2">Period</th><th className="text-left py-2 px-2">Time</th><th className="text-center py-2 px-2">Number</th><th className="text-center py-2 px-2">Color</th><th className="text-center py-2 px-2">B/S</th></tr>
              </thead>
              <tbody>
                {history.periods.map((h) => (
                  <tr key={h.period_id} className="border-t border-white/5">
                    <td className="py-2 px-2 text-slate-300 truncate max-w-[10rem]">{h.period_id}</td>
                    <td className="py-2 px-2 text-slate-500">{formatIST(h.ended_at, { showSeconds: false })}</td>
                    <td className="py-2 px-2 text-center font-black text-lg text-yellow-300">{h.secret}</td>
                    <td className="py-2 px-2 text-center">
                      <span className="inline-block w-3.5 h-3.5 rounded-full align-middle mr-1" style={{ background: COLOR_HEX[h.color] }} />
                      <span className="uppercase" style={{ color: COLOR_HEX[h.color] }}>{h.color}</span>
                    </td>
                    <td className="py-2 px-2 text-center uppercase text-slate-300">{h.size}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Instructions */}
      <div className="card-surface rounded-2xl p-5">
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
            <p>• <span style={{ color: COLOR_HEX.red }}>Red</span> (2,4,6,8) and <span style={{ color: COLOR_HEX.green }}>Green</span> (1,3,7,9) pay <b>2×</b>. <span style={{ color: COLOR_HEX.violet }}>Violet</span> (0 or 5) pays <b>4.5×</b>.</p>
            <p>• Big (5–9) and Small (0–4) pay <b>2×</b>. Matching the exact digit pays <b>9×</b>.</p>
            <p>• Results are 100% random — provably fair.</p>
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
              className="card-surface rounded-2xl p-6 w-full max-w-md"
            >
              <div className="text-center mb-5">
                <div className="text-xs uppercase tracking-widest text-slate-500">Confirm bet</div>
                <div className="font-heading text-3xl font-black mt-2 uppercase"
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

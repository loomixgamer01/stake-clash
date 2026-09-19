import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "../contexts/AuthContext";
import api, { errorText } from "../lib/api";
import { formatINR } from "../lib/format";
import { toast } from "sonner";
import { Plane, ArrowLeft, Zap } from "lucide-react";
import { Link } from "react-router-dom";

const CHIPS = [10, 50, 100, 500, 1000];
const CASHOUTS = [1.5, 2, 3, 5, 10];

export default function AviatorGame() {
  const { user, refresh } = useAuth();
  const [stake, setStake] = useState(10);
  const [autoCashout, setAutoCashout] = useState(2.0);
  const [phase, setPhase] = useState("idle"); // idle | flying | landed
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const play = async () => {
    if (busy) return;
    if (stake <= 0 || stake > (user?.coins || 0)) return toast.error("Not enough coins");
    setBusy(true);
    setPhase("flying");
    setResult(null);
    try {
      const r = await api.post("/games/aviator/play", { stake, auto_cashout: autoCashout });
      // Let the plane animate for a moment (min 1.6s), max 4s depending on crash
      const crash = r.data.crash;
      const flyMs = Math.min(4000, Math.max(1600, crash * 500));
      setTimeout(async () => {
        setPhase("landed");
        setResult(r.data);
        await refresh();
        setBusy(false);
      }, flyMs);
    } catch (e) {
      toast.error(errorText(e));
      setPhase("idle");
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto pb-24" data-testid="aviator-page">
      <Link to="/games" className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white mb-6">
        <ArrowLeft className="w-4 h-4" /> All games
      </Link>

      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <span className="text-[10px] sm:text-xs uppercase tracking-[0.15em] sm:tracking-[0.25em] text-yellow-400 font-bold font-mono">// instant · auto-cashout</span>
          <h1 className="font-heading text-3xl sm:text-5xl font-black mt-2 inline-flex items-center gap-3">
            <Plane className="w-7 h-7 sm:w-8 sm:h-8 text-emerald-400" /> Aviator
          </h1>
        </div>
        <div className="text-right">
          <div className="text-xs uppercase tracking-widest text-slate-500">Balance</div>
          <div className="font-mono text-2xl text-yellow-400 font-bold mt-1">{formatINR(user?.coins ?? 0)}</div>
        </div>
      </div>

      {/* Sky stage */}
      <div className="aurora-stage relative overflow-hidden rounded-2xl border border-emerald-500/20 h-72 sm:h-80 bg-gradient-to-b from-indigo-950 via-slate-900 to-slate-950">
        {/* Grid */}
        <svg className="absolute inset-0 w-full h-full opacity-20" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="avgrid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M40 0H0V40" fill="none" stroke="#10b981" strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#avgrid)" />
        </svg>
        {/* Stars */}
        {phase === "idle" && (
          <div className="absolute inset-0">
            {[...Array(30)].map((_, i) => (
              <div key={i} className="absolute w-0.5 h-0.5 bg-white/60 rounded-full animate-pulse"
                   style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53) % 90}%`, animationDelay: `${i * 0.13}s` }} />
            ))}
          </div>
        )}

        {/* Plane */}
        <AnimatePresence mode="wait">
          {phase === "idle" && (
            <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="absolute left-6 bottom-6 text-slate-500 font-mono text-xs">
              Ready for takeoff…
            </motion.div>
          )}
          {phase === "flying" && (
            <motion.div key="fly" className="absolute bottom-6 left-6"
                        initial={{ x: 0, y: 0, rotate: -15 }}
                        animate={{ x: "70vw", y: "-60vh", rotate: -35 }}
                        transition={{ duration: 3.2, ease: "easeIn" }}>
              <Plane className="w-14 h-14 text-emerald-400 drop-shadow-[0_0_18px_rgba(16,185,129,0.7)]" />
              <motion.div
                initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1] }}
                transition={{ duration: 0.8 }}
                className="absolute right-full top-8 h-0.5 w-20 bg-gradient-to-r from-transparent via-emerald-400/60 to-emerald-400" />
            </motion.div>
          )}
          {phase === "landed" && result && (
            <motion.div key="land" initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                        className="absolute inset-0 flex flex-col items-center justify-center">
              <div className={`font-heading text-6xl sm:text-7xl font-black ${result.won ? "text-emerald-300" : "text-rose-400"}`}>
                {result.crash.toFixed(2)}×
              </div>
              <div className={`mt-2 text-lg font-bold ${result.won ? "text-emerald-400" : "text-rose-400"}`}>
                {result.won ? `+ ${formatINR(result.payout - result.stake)}` : `− ${formatINR(result.stake)}`}
              </div>
              <div className="mt-1 text-xs text-slate-400 font-mono uppercase tracking-widest">
                {result.won ? `cashed out @ ${result.auto_cashout}×` : "crashed before your cashout"}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Auto-cashout picker */}
      <div className="mt-6">
        <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Auto cash-out at</div>
        <div className="flex flex-wrap gap-2">
          {CASHOUTS.map((c) => (
            <button key={c} onClick={() => !busy && setAutoCashout(c)} data-testid={`aviator-cashout-${c}`}
                    disabled={busy}
                    className={`px-4 py-2 rounded-md text-sm font-bold transition-colors ${autoCashout === c ? "btn-gold" : "border border-white/10 text-slate-300 hover:bg-white/5"} ${busy ? "opacity-50" : ""}`}>
              {c}×
            </button>
          ))}
          <div className="inline-flex items-center gap-1 border border-white/10 rounded-md px-2 bg-black/30">
            <input type="number" step="0.1" min="1.01" max="100" value={autoCashout}
                   onChange={(e) => setAutoCashout(Math.max(1.01, Math.min(100, Number(e.target.value) || 1.01)))}
                   disabled={busy}
                   data-testid="aviator-cashout-input"
                   className="w-16 bg-transparent outline-none text-sm font-mono text-yellow-300 py-2" />
            <span className="text-xs text-slate-500 font-mono">×</span>
          </div>
        </div>
      </div>

      {/* Stake picker */}
      <div className="mt-6">
        <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Stake</div>
        <div className="flex flex-wrap gap-2 items-center">
          {CHIPS.map((c) => (
            <button key={c} onClick={() => !busy && setStake(c)} data-testid={`aviator-chip-${c}`}
                    disabled={busy}
                    className={`px-4 py-2 rounded-md text-sm font-bold transition-colors ${stake === c ? "btn-gold" : "border border-white/10 text-slate-300 hover:bg-white/5"} ${busy ? "opacity-50" : ""}`}>
              ₹{c}
            </button>
          ))}
          <input type="number" min="1" max="100000" value={stake} onChange={(e) => setStake(Math.max(1, Number(e.target.value) || 1))}
                 disabled={busy}
                 data-testid="aviator-stake-input"
                 className="w-24 bg-black/40 border border-white/10 rounded-md px-3 py-2 text-sm font-mono outline-none focus:border-yellow-500" />
        </div>
        <div className="text-[11px] text-slate-500 mt-2 font-mono">
          Potential win: <b className="text-yellow-300">{formatINR(Math.round(stake * autoCashout))}</b>
        </div>
      </div>

      <button onClick={play} disabled={busy || phase === "flying"}
              data-testid="aviator-play-btn"
              className="w-full mt-6 btn-gold py-4 rounded-lg font-bold text-lg tracking-wide inline-flex items-center justify-center gap-2 disabled:opacity-50">
        <Zap className="w-5 h-5" />
        {phase === "flying" ? "Flying…" : phase === "landed" ? "Play again" : `Take off with ₹${stake}`}
      </button>

      <div className="mt-4 text-[11px] text-slate-500 font-mono text-center">
        Plane crashes at a random multiplier. Cash-out at your target before it crashes to win.
      </div>
    </div>
  );
}

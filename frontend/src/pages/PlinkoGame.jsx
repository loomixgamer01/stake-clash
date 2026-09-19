import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "../contexts/AuthContext";
import api, { errorText } from "../lib/api";
import { formatINR } from "../lib/format";
import { toast } from "sonner";
import { Triangle, ArrowLeft, Zap } from "lucide-react";
import { Link } from "react-router-dom";

const CHIPS = [10, 50, 100, 500, 1000];
const ROWS_OPTIONS = [8, 12, 16];
const RISK_OPTIONS = ["low", "medium", "high"];

function multiplierColor(m) {
  if (m >= 10) return "bg-rose-500 text-white";
  if (m >= 3) return "bg-orange-500 text-white";
  if (m >= 1.5) return "bg-yellow-500 text-slate-900";
  if (m >= 1.0) return "bg-emerald-500 text-slate-900";
  return "bg-slate-700 text-slate-300";
}

export default function PlinkoGame() {
  const { user, refresh } = useAuth();
  const [stake, setStake] = useState(10);
  const [rows, setRows] = useState(12);
  const [risk, setRisk] = useState("medium");
  const [table, setTable] = useState([]);
  const [balls, setBalls] = useState([]); // active animated balls
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const nextId = useRef(1);

  // Load multiplier table
  useEffect(() => {
    api.get(`/games/plinko/table?rows=${rows}&risk=${risk}`).then((r) => setTable(r.data.table)).catch(() => {});
  }, [rows, risk]);

  const play = async () => {
    if (busy) return;
    if (stake <= 0 || stake > (user?.coins || 0)) return toast.error("Not enough coins");
    setBusy(true);
    try {
      const r = await api.post("/games/plinko/play", { stake, rows, risk });
      const ballId = nextId.current++;
      // Add ball; animation runs; when done, show result
      const ballMs = 200 + rows * 110;
      setBalls((prev) => [...prev, { id: ballId, path: r.data.path, slot: r.data.slot, multiplier: r.data.multiplier }]);
      setTable(r.data.table);
      setLastResult(null);
      setTimeout(async () => {
        setBalls((prev) => prev.filter((b) => b.id !== ballId));
        setLastResult(r.data);
        await refresh();
        setBusy(false);
      }, ballMs + 300);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };

  // Compute peg positions
  const pegRows = rows;

  return (
    <div className="max-w-3xl mx-auto pb-24" data-testid="plinko-page">
      <Link to="/games" className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white mb-6">
        <ArrowLeft className="w-4 h-4" /> All games
      </Link>

      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <span className="text-[10px] sm:text-xs uppercase tracking-[0.15em] sm:tracking-[0.25em] text-yellow-400 font-bold font-mono">// drop the bead · pray for edges</span>
          <h1 className="font-heading text-3xl sm:text-5xl font-black mt-2 inline-flex items-center gap-3">
            <Triangle className="w-7 h-7 sm:w-8 sm:h-8 text-fuchsia-400" /> BeadFall
          </h1>
        </div>
        <div className="text-right">
          <div className="text-xs uppercase tracking-widest text-slate-500">Balance</div>
          <div className="font-mono text-2xl text-yellow-400 font-bold mt-1">{formatINR(user?.coins ?? 0)}</div>
        </div>
      </div>

      {/* Plinko board */}
      <div className="aurora-stage relative rounded-2xl border border-fuchsia-500/20 p-4 sm:p-6 bg-slate-950/60">
        <div className="relative w-full mx-auto" style={{ aspectRatio: "1 / 1.05", maxWidth: 520 }}>
          {/* Pegs */}
          <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full" preserveAspectRatio="none">
            {[...Array(pegRows)].map((_, r) => (
              [...Array(r + 3)].map((_, c) => {
                const x = 50 + (c - (r + 2) / 2) * (85 / (pegRows + 2));
                const y = 6 + ((r + 1) / (pegRows + 1)) * 84;
                return <circle key={`${r}-${c}`} cx={x} cy={y} r="0.7" fill="#a78bfa" opacity="0.8" />;
              })
            ))}
          </svg>

          {/* Balls */}
          <AnimatePresence>
            {balls.map((b) => {
              // Ball path: starts top-center, each step goes down + left/right
              const startX = 50;
              const stepY = 84 / (pegRows + 1);
              const stepX = 85 / (pegRows + 2);
              // Build waypoints array
              const wp = [{ x: startX, y: 6 }];
              let cur = startX - stepX * (pegRows / 2 - 0);
              // Simpler: reuse target slot idx; distribute row moves accordingly
              let px = startX;
              for (let i = 0; i < pegRows; i++) {
                const dir = b.path[i] === 1 ? 1 : -1;
                px += dir * stepX * 0.5;
                wp.push({ x: px, y: 6 + (i + 1) * stepY });
              }
              // Snap to slot bottom
              const slotSpan = 90 / (pegRows + 1);
              const slotX = (100 - 90) / 2 + b.slot * slotSpan + slotSpan / 2;
              wp.push({ x: slotX, y: 94 });
              const dur = wp.length * 0.11;
              return (
                <motion.div key={b.id}
                            initial={{ left: `${wp[0].x}%`, top: `${wp[0].y}%` }}
                            animate={{
                              left: wp.map((p) => `${p.x}%`),
                              top: wp.map((p) => `${p.y}%`),
                            }}
                            transition={{ duration: dur, times: wp.map((_, i) => i / (wp.length - 1)), ease: "linear" }}
                            className="absolute w-3 h-3 rounded-full bg-yellow-300 shadow-[0_0_12px_rgba(253,224,71,0.9)]"
                            style={{ transform: "translate(-50%, -50%)" }}
                />
              );
            })}
          </AnimatePresence>

          {/* Slot buckets at bottom */}
          <div className="absolute bottom-0 left-[5%] right-[5%] flex gap-[2px] h-[9%]">
            {table.map((m, i) => {
              const highlight = lastResult && lastResult.slot === i;
              return (
                <motion.div key={i}
                            animate={highlight ? { scale: [1, 1.2, 1] } : { scale: 1 }}
                            transition={{ duration: 0.4 }}
                            className={`flex-1 rounded-md flex items-center justify-center text-[8px] sm:text-[11px] font-black font-mono ${multiplierColor(m)}`}
                            data-testid={`plinko-slot-${i}`}>
                  {m}×
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Result banner */}
        <AnimatePresence>
          {lastResult && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                        className="mt-4 text-center">
              <div className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border font-bold text-sm
                              ${lastResult.won ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                                              : "bg-rose-500/20 border-rose-400 text-rose-300"}`}
                   data-testid="plinko-result">
                {lastResult.multiplier}× · {lastResult.won
                  ? `+${formatINR(lastResult.payout - lastResult.stake)}`
                  : `${formatINR(lastResult.payout - lastResult.stake)}`}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Controls */}
      <div className="mt-6 space-y-5">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-2">Rows</div>
            <div className="flex gap-2">
              {ROWS_OPTIONS.map((r) => (
                <button key={r} onClick={() => setRows(r)} disabled={busy}
                        data-testid={`plinko-rows-${r}`}
                        className={`flex-1 px-3 py-2 rounded-md text-sm font-bold transition-colors ${rows === r ? "btn-gold" : "border border-white/10 text-slate-300 hover:bg-white/5"}`}>
                  {r}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-2">Risk</div>
            <div className="flex gap-2">
              {RISK_OPTIONS.map((r) => (
                <button key={r} onClick={() => setRisk(r)} disabled={busy}
                        data-testid={`plinko-risk-${r}`}
                        className={`flex-1 px-2 py-2 rounded-md text-xs font-bold uppercase tracking-wider transition-colors ${risk === r ? "btn-gold" : "border border-white/10 text-slate-300 hover:bg-white/5"}`}>
                  {r}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-2">Stake</div>
          <div className="flex flex-wrap gap-2 items-center">
            {CHIPS.map((c) => (
              <button key={c} onClick={() => setStake(c)} disabled={busy}
                      data-testid={`plinko-chip-${c}`}
                      className={`px-4 py-2 rounded-md text-sm font-bold transition-colors ${stake === c ? "btn-gold" : "border border-white/10 text-slate-300 hover:bg-white/5"}`}>
                ₹{c}
              </button>
            ))}
            <input type="number" min="1" max="100000" value={stake}
                   onChange={(e) => setStake(Math.max(1, Number(e.target.value) || 1))}
                   disabled={busy}
                   data-testid="plinko-stake-input"
                   className="w-24 bg-black/40 border border-white/10 rounded-md px-3 py-2 text-sm font-mono outline-none focus:border-yellow-500" />
          </div>
        </div>

        <button onClick={play} disabled={busy}
                data-testid="plinko-drop-btn"
                className="w-full btn-gold py-4 rounded-lg font-bold text-lg tracking-wide inline-flex items-center justify-center gap-2 disabled:opacity-50">
          <Zap className="w-5 h-5" /> {busy ? "Dropping…" : `Drop bead · ₹${stake}`}
        </button>
      </div>
    </div>
  );
}

import { sounds } from "../lib/sound";
import { useState, useEffect, useRef } from "react";
import { useWinBurst } from "../components/game/WinBurst";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "../contexts/AuthContext";
import api, { errorText } from "../lib/api";
import { formatINR } from "../lib/format";
import { toast } from "sonner";
import { Triangle, ArrowLeft, Zap, History } from "lucide-react";
import { Link } from "react-router-dom";
import { BeadFallPreview } from "../components/game/GamePreviews";
import CollapsiblePreview from "../components/game/CollapsiblePreview";

const CHIPS = [10, 50, 100, 500, 1000];
const ROWS_OPTIONS = [8, 12, 16];
const RISK_OPTIONS = ["low", "medium", "high"];

function multiplierColor(m) {
  if (m >= 10) return "bg-[#F5C518] text-[#101114]";
  if (m >= 3) return "bg-[#F5C518]/70 text-[#101114]";
  if (m >= 1.5) return "bg-[#F5C518]/35 text-zinc-100";
  if (m >= 1.0) return "bg-white/[0.12] text-zinc-100";
  return "bg-white/[0.05] text-zinc-500";
}

export default function PlinkoGame() {
  const { user, refresh, adjustCoins } = useAuth();
  const fireWin = useWinBurst();
  const [stake, setStake] = useState(10);
  const [rows, setRows] = useState(12);
  const [risk, setRisk] = useState("medium");
  const [table, setTable] = useState([]);
  const [balls, setBalls] = useState([]); // active animated balls
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const [tab, setTab] = useState("play"); // play | history
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const nextId = useRef(1);

  // Load multiplier table
  useEffect(() => {
    api.get(`/games/plinko/table?rows=${rows}&risk=${risk}`).then((r) => setTable(r.data.table)).catch(() => {});
  }, [rows, risk]);

  // Load history on tab switch
  useEffect(() => {
    if (tab !== "history") return;
    setHistoryLoading(true);
    api.get("/games/history?game=plinko&limit=30")
      .then((r) => setHistory(r.data.rows || []))
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  }, [tab, lastResult]);

  const play = async () => {
    if (busy) return;
    if (stake <= 0 || stake > (user?.coins || 0)) return toast.error("Not enough balance");
    setBusy(true);
    try {
      const r = await api.post("/games/plinko/play", { stake, rows, risk });
      adjustCoins(-stake);
      setBusy(false);
      const ballId = nextId.current++;
      // Add ball; animation runs; when done, show result
      const ballMs = 200 + rows * 110;
      setBalls((prev) => [...prev, { id: ballId, path: r.data.path, slot: r.data.slot, multiplier: r.data.multiplier }]);
      setTable(r.data.table);
      setLastResult(null);
      sounds.bet();
      for (let i = 1; i <= rows; i++) setTimeout(() => sounds.peg(), 200 + i * 110);
      setTimeout(async () => {
        setBalls((prev) => prev.filter((b) => b.id !== ballId));
        if (r.data.multiplier > 1) fireWin(stake * r.data.multiplier, r.data.multiplier);
        else if (r.data.multiplier >= 1) sounds.win(); else sounds.loss();
        setLastResult(r.data);
        adjustCoins(Math.round(stake * r.data.multiplier));
        refresh();
      }, ballMs + 150);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };

  // Compute peg positions
  const pegRows = rows;

  return (
    <div className="pb-8" data-testid="plinko-page">
      <Link to="/games" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white mb-3">
        <ArrowLeft className="w-4 h-4" /> All games
      </Link>

      <div className="mb-3"><CollapsiblePreview storageKey="preview-beadfall"><BeadFallPreview /></CollapsiblePreview></div>

      <div className="flex items-end justify-between gap-3 mt-4 mb-4">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-semibold inline-flex items-center gap-2">
            <Triangle className="w-6 h-6 text-fuchsia-400" /> BeadFall
          </h1>
          <p className="text-xs text-slate-400 mt-1">Drop the bead. Multipliers up to 1000×.</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-4 bg-black/40 border border-white/10 rounded-lg p-1">
        <button onClick={() => setTab("play")} data-testid="plinko-tab-play"
                className={`flex-1 py-2 rounded-md text-sm font-medium transition-colors ${tab === "play" ? "btn-gold" : "text-slate-400 hover:text-white"}`}>
          Play
        </button>
        <button onClick={() => setTab("history")} data-testid="plinko-tab-history"
                className={`flex-1 py-2 rounded-md text-sm font-medium inline-flex items-center justify-center gap-1 transition-colors ${tab === "history" ? "btn-gold" : "text-slate-400 hover:text-white"}`}>
          <History className="w-3.5 h-3.5" /> History
        </button>
      </div>

      {tab === "history" ? (
        <div data-testid="plinko-history">
          {historyLoading ? (
            <div className="text-center text-slate-500 py-8 text-sm">Loading…</div>
          ) : history.length === 0 ? (
            <div className="text-center text-slate-500 py-8 text-sm">No plays yet. Drop your first bead!</div>
          ) : (
            <div className="space-y-2">
              {history.map((h) => (
                <div key={h.id} className="flex items-center justify-between rounded-lg bg-black/40 border border-white/5 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="font-mono text-xs text-slate-400">{new Date(h.created_at).toLocaleString()}</div>
                    <div className="text-xs mt-0.5">
                      Stake <b className="text-yellow-300">₹{h.stake}</b> · <b className="text-fuchsia-300">{h.multiplier}×</b>
                    </div>
                  </div>
                  <div className={`font-heading font-semibold text-lg ${h.net > 0 ? "text-emerald-400" : h.net < 0 ? "text-rose-400" : "text-slate-400"}`}>
                    {h.net > 0 ? "+" : h.net < 0 ? "−" : ""}{formatINR(Math.abs(h.net))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Plinko board */}
      <div className="relative rounded-xl border border-white/[0.06] p-4 sm:p-6 bg-[#14161A]">
        <div className="relative w-full mx-auto" style={{ aspectRatio: "1 / 1.05", maxWidth: 520 }}>
          {/* Pegs */}
          <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full" preserveAspectRatio="none">
            {[...Array(pegRows)].map((_, r) => (
              [...Array(r + 3)].map((_, c) => {
                const x = 50 + (c - (r + 2) / 2) * (85 / (pegRows + 2));
                const y = 6 + ((r + 1) / (pegRows + 1)) * 84;
                return <circle key={`${r}-${c}`} cx={x} cy={y} r="0.7" fill="#71717A" opacity="0.9" />;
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
                            initial={{ x: `${wp[0].x}%`, y: `${wp[0].y}%` }}
                            animate={{ x: wp.map((p) => `${p.x}%`), y: wp.map((p) => `${p.y}%`) }}
                            transition={{ duration: dur, times: wp.map((_, i) => i / (wp.length - 1)), ease: "linear" }}
                            className="absolute inset-0 pointer-events-none will-change-transform">
                  <div className="absolute left-0 top-0 w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-[#F5C518]" data-testid="plinko-ball" />
                </motion.div>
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
                            className={`flex-1 min-w-0 overflow-hidden rounded-md flex items-center justify-center text-[8px] sm:text-[11px] font-semibold font-mono tracking-tighter ${multiplierColor(m)}`}
                            data-testid={`plinko-slot-${i}`}>
                  {m}{m < 100 ? "×" : ""}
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
                  : `−${formatINR(lastResult.stake - lastResult.payout)}`}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Controls */}
      <div className="mt-6 space-y-5">
        <div className="grid grid-cols-1 gap-4">
          <div>
            <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-2">Rows</div>
            <div className="flex gap-2">
              {ROWS_OPTIONS.map((r) => (
                <button key={r} onClick={() => setRows(r)} disabled={busy}
                        data-testid={`plinko-rows-${r}`}
                        className={`flex-1 px-3 h-11 rounded-lg text-sm font-medium tabular-nums transition-colors ${rows === r ? "btn-gold" : "border border-white/10 text-slate-300 hover:bg-white/5"}`}>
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
                        className={`flex-1 px-2 h-11 rounded-lg text-sm font-medium capitalize transition-colors ${risk === r ? "btn-gold" : "border border-white/10 text-slate-300 hover:bg-white/5"}`}>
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

        {/* Winning potential summary */}
        <div className="rounded-lg bg-black/40 border border-fuchsia-500/20 px-4 py-3 grid grid-cols-3 gap-2 text-center" data-testid="beadfall-payout">
          <div>
            <div className="text-[9px] uppercase tracking-widest text-slate-500">Best case</div>
            <div className="font-heading text-lg font-semibold text-yellow-300">
              {table.length > 0 ? Math.max(...table) : "—"}×
            </div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-widest text-slate-500">Winning potential</div>
            <div className="font-heading text-lg font-semibold text-emerald-300">
              {table.length > 0 ? formatINR(Math.round(stake * Math.max(...table))) : "—"}
            </div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-widest text-slate-500">Worst case</div>
            <div className="font-heading text-lg font-semibold text-rose-300">
              {table.length > 0 ? Math.min(...table) : "—"}×
            </div>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
}

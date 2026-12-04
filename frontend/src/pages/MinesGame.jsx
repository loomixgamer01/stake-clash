import { sounds } from "../lib/sound";
import { useState, useMemo, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "../contexts/AuthContext";
import api, { errorText } from "../lib/api";
import { formatINR } from "../lib/format";
import { toast } from "sonner";
import { Bomb, ArrowLeft, Zap, Trophy, History } from "lucide-react";
import { GemArt, BombArt, Explosion } from "../components/game/MinesArt";
import { useWinBurst } from "../components/game/WinBurst";
import { Link } from "react-router-dom";
import { MinesPreview } from "../components/game/GamePreviews";
import CollapsiblePreview from "../components/game/CollapsiblePreview";

const CHIPS = [10, 50, 100, 500, 1000];
const MINE_OPTIONS = [1, 3, 5, 7, 10];
const BOARD = 25;

// Fair Stake-style multiplier: product of (25-k)/(25-k-mines) with 3% house edge.
function calcMultiplier(safePicks, mines, rtp = 0.97) {
  if (safePicks === 0) return 1;
  let m = 1;
  for (let k = 0; k < safePicks; k++) m *= (BOARD - k) / (BOARD - k - mines);
  return m * rtp;
}
function fmtMult(m) {
  return m >= 100 ? m.toFixed(0) : m >= 10 ? m.toFixed(1) : m.toFixed(2);
}

export default function MinesGame() {
  const { user, refresh, adjustCoins } = useAuth();
  const fireWin = useWinBurst();
  const [minesRtp, setMinesRtp] = useState(0.97);
  useEffect(() => { api.get("/games/payouts").then((r) => setMinesRtp(r.data.rtp.mines)).catch(() => {}); }, []);
  const [stake, setStake] = useState(50);
  const [mines, setMines] = useState(5);
  const [session, setSession] = useState(null); // { id, revealed: {index: 'gem'|'mine'}, multiplier, status }
  const [busy, setBusy] = useState(false);
  const [minePositions, setMinePositions] = useState([]); // final board reveal after end
  const [tab, setTab] = useState("play"); // play | history
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    if (tab !== "history") return;
    setHistoryLoading(true);
    api.get("/games/history?game=mines&limit=30")
      .then((r) => setHistory(r.data.rows || []))
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  }, [tab, session]);

  const start = async () => {
    if (busy) return;
    if (stake <= 0 || stake > (user?.coins || 0)) return toast.error("Not enough balance");
    setBusy(true);
    try {
      const r = await api.post("/games/mines/start", { stake, mines });
      sounds.bet();
      setSession({ id: r.data.session_id, revealed: {}, multiplier: 1.0, status: "active" });
      setMinePositions([]);
      adjustCoins(-stake);
      refresh();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  const reveal = async (idx) => {
    if (!session || session.status !== "active" || session.revealed[idx] !== undefined || busy) return;
    setBusy(true);
    try {
      const r = await api.post("/games/mines/reveal", { session_id: session.id, index: idx });
      if (r.data.safe) {
        sounds.gem(Object.keys(session.revealed).length);
        setSession({ ...session, revealed: { ...session.revealed, [idx]: "gem" }, multiplier: r.data.multiplier });
      } else {
        sounds.boom();
        setSession({ ...session, revealed: { ...session.revealed, [idx]: "mine" }, status: "busted", multiplier: 0 });
        setMinePositions(r.data.mines_positions || []);
        toast.error(`Boom! −${formatINR(r.data.stake_lost || stake)}`);
        refresh();
      }
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  const cashout = async () => {
    if (!session || session.status !== "active" || busy) return;
    setBusy(true);
    try {
      const r = await api.post(`/games/mines/cashout/${session.id}`);
      setSession({ ...session, status: "cashed_out", multiplier: r.data.multiplier });
      setMinePositions(r.data.mines_positions || []);
      fireWin(r.data.payout, r.data.multiplier);
      adjustCoins(r.data.payout || 0);
      refresh();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  const gemsPicked = useMemo(
    () => session ? Object.values(session.revealed).filter((v) => v === "gem").length : 0,
    [session]
  );
  const potential = session ? Math.round(stake * (session.multiplier || 1)) : 0;

  return (
    <div className="pb-24" data-testid="mines-page">
      <Link to="/games" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white mb-3">
        <ArrowLeft className="w-4 h-4" /> All games
      </Link>

      {/* Animated preview banner (collapsible) */}
      <div className="mb-3"><CollapsiblePreview storageKey="preview-mines"><MinesPreview /></CollapsiblePreview></div>

      <div className="flex items-end justify-between gap-3 mt-4 mb-4">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-semibold inline-flex items-center gap-2">
            <Bomb className="w-6 h-6 text-rose-400" /> Mines
          </h1>
          <p className="text-xs text-slate-400 mt-1">Reveal gems, dodge bombs. Cash out anytime.</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-4 bg-black/40 border border-white/10 rounded-lg p-1">
        <button onClick={() => setTab("play")} data-testid="mines-tab-play"
                className={`flex-1 py-2 rounded-md text-sm font-medium transition-colors ${tab === "play" ? "btn-gold" : "text-slate-400 hover:text-white"}`}>
          Play
        </button>
        <button onClick={() => setTab("history")} data-testid="mines-tab-history"
                className={`flex-1 py-2 rounded-md text-sm font-medium inline-flex items-center justify-center gap-1 transition-colors ${tab === "history" ? "btn-gold" : "text-slate-400 hover:text-white"}`}>
          <History className="w-3.5 h-3.5" /> History
        </button>
      </div>

      {tab === "history" ? (
        <div data-testid="mines-history">
          {historyLoading ? (
            <div className="text-center text-slate-500 py-8 text-sm">Loading…</div>
          ) : history.length === 0 ? (
            <div className="text-center text-slate-500 py-8 text-sm">No plays yet. Go play some rounds!</div>
          ) : (
            <div className="space-y-2">
              {history.map((h) => (
                <div key={h.id} className="flex items-center justify-between rounded-lg bg-black/40 border border-white/5 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="font-mono text-xs text-slate-400">{new Date(h.created_at).toLocaleString()}</div>
                    <div className="text-xs mt-0.5">
                      Stake <b className="text-yellow-300">₹{h.stake}</b>
                      {h.multiplier > 0 && <> · <b className="text-emerald-400">{h.multiplier}×</b></>}
                      <> · {h.status}</>
                    </div>
                  </div>
                  <div className={`font-heading font-semibold text-lg ${h.net > 0 ? "text-emerald-400" : h.net < 0 ? "text-rose-400" : "text-slate-400"}`}>
                    {h.net > 0 ? "+" : ""}{formatINR(h.net)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Multiplier bar (only visible during round) */}
      {session?.status === "active" && (
        <div className="mb-4 rounded-xl border border-white/[0.06] bg-[#1B1D21] px-4 py-3 flex items-center justify-between" data-testid="mines-status">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-slate-400">Winning so far</div>
            <div className="font-heading text-2xl font-semibold text-emerald-300">{fmtMult(session.multiplier || 1)}×</div>
            <div className="text-[10px] text-slate-500">Cash out {formatINR(potential)}</div>
          </div>
          <div className="text-slate-600 text-xl">→</div>
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-widest text-slate-400">Next pick worth</div>
            <div className="font-heading text-2xl font-semibold text-yellow-300" data-testid="mines-next-mult">
              {fmtMult(calcMultiplier(gemsPicked + 1, mines, minesRtp))}×
            </div>
            <div className="text-[10px] text-slate-500">{gemsPicked} safe · {mines} bombs</div>
          </div>
        </div>
      )}

      {/* Board 5x5 */}
      <motion.div className="relative rounded-xl border border-white/[0.06] p-3 sm:p-5 bg-[#14161A]"
                  animate={session?.status === "busted" ? { x: [0, -8, 8, -6, 6, -3, 0] } : { x: 0 }}
                  transition={{ duration: 0.45 }} data-testid="mines-board">
        <div className="grid grid-cols-5 gap-2 sm:gap-3 max-w-sm sm:max-w-md mx-auto">
          {[...Array(BOARD)].map((_, i) => {
            const rev = session?.revealed[i];
            const isMineFinal = session && session.status !== "active" && minePositions.includes(i);
            const state = rev || (isMineFinal ? "mine" : null);
            const clickable = session?.status === "active" && !rev && !busy;
            return (
              <motion.button
                key={i}
                data-testid={`mines-tile-${i}`}
                whileTap={clickable ? { scale: 0.9 } : {}}
                whileHover={clickable ? { scale: 1.05 } : {}}
                onClick={() => reveal(i)}
                disabled={!clickable}
                className={`relative overflow-hidden aspect-square rounded-lg flex items-center justify-center transition-[opacity,transform] duration-150
                  ${state === "gem" ? "mine-tile-gem gem-shine"
                    : state === "mine" ? (rev === "mine" ? "mine-tile-hit" : "mine-tile-bomb opacity-80")
                    : clickable ? "mine-tile cursor-pointer active:translate-y-[1px]"
                    : "mine-tile opacity-50"}`}
              >
                <AnimatePresence mode="wait">
                  {state === "gem" && (
                    <motion.div key="g" initial={{ scale: 0.2, rotate: -25, y: 6 }} animate={{ scale: 1, rotate: 0, y: 0 }}
                                transition={{ type: "spring", stiffness: 420, damping: 16 }}>
                      <GemArt className="w-8 h-8 sm:w-9 sm:h-9 drop-shadow-[0_2px_6px_rgba(16,185,129,0.5)]" />
                    </motion.div>
                  )}
                  {state === "mine" && (
                    <motion.div key="m" initial={{ scale: 0.2 }} animate={{ scale: rev === "mine" ? [0.2, 1.25, 1] : 1 }}
                                transition={{ duration: 0.35 }}>
                      <BombArt className={`${rev === "mine" ? "w-9 h-9" : "w-7 h-7"} sm:w-9 sm:h-9`} lit={rev === "mine"} />
                    </motion.div>
                  )}
                </AnimatePresence>
                {rev === "mine" && <Explosion />}
              </motion.button>
            );
          })}
        </div>

        {/* End state overlay */}
        {session && session.status === "cashed_out" && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                      className="mt-4 text-center">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500/20 border border-emerald-400 text-emerald-300 font-bold text-sm">
              <Trophy className="w-4 h-4" /> Won {formatINR(potential)} at {session.multiplier}×
            </div>
          </motion.div>
        )}
        {session && session.status === "busted" && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                      className="mt-4 text-center">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-500/20 border border-rose-400 text-rose-300 font-bold text-sm">
              <Bomb className="w-4 h-4" /> Busted · lost {formatINR(stake)}
            </div>
          </motion.div>
        )}
      </motion.div>

      {/* Controls */}
      {!session || session.status !== "active" ? (
        <div className="mt-6 space-y-5">
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Bombs on the board</div>
              <div className="text-[10px] text-slate-500">More bombs = bigger rewards</div>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {MINE_OPTIONS.map((m) => {
                const firstMult = calcMultiplier(1, m, minesRtp);
                const active = mines === m;
                return (
                  <button key={m} onClick={() => setMines(m)}
                          data-testid={`mines-count-${m}`}
                          className={`flex flex-col items-center rounded-md py-2 px-0 transition-colors ${active ? "btn-gold" : "border border-white/10 hover:bg-white/5 bg-black/30"}`}>
                    <span className={`font-heading text-base font-semibold leading-none ${active ? "" : "text-white"}`}>{m}</span>
                    <span className={`text-[9px] font-mono mt-1 leading-none ${active ? "opacity-80" : "text-emerald-400"}`}>
                      {fmtMult(firstMult)}×
                    </span>
                  </button>
                );
              })}
            </div>
            {/* Payout curve preview */}
            <div className="mt-3 bg-black/30 border border-white/5 rounded-lg p-3">
              <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-2">
                Winning potential · {mines} {mines === 1 ? "bomb" : "bombs"}
              </div>
              <div className="grid grid-cols-5 gap-1 text-center" data-testid="mines-curve">
                {[1, 3, 5, 8, Math.min(12, 25 - mines)].map((picks, i) => {
                  const mul = calcMultiplier(picks, mines, minesRtp);
                  const display = mul >= 10000 ? "10000×+" : fmtMult(mul) + "×";
                  return (
                    <div key={i}>
                      <div className="text-[9px] text-slate-500 font-mono">{picks} safe</div>
                      <div className="text-sm font-heading font-semibold text-emerald-300">{display}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-2">Stake</div>
            <div className="flex flex-wrap gap-2 items-center">
              {CHIPS.map((c) => (
                <button key={c} onClick={() => setStake(c)} data-testid={`mines-chip-${c}`}
                        className={`px-4 py-2 rounded-md text-sm font-bold transition-colors ${stake === c ? "btn-gold" : "border border-white/10 text-slate-300 hover:bg-white/5"}`}>
                  ₹{c}
                </button>
              ))}
              <input type="number" min="1" max="100000" value={stake}
                     onChange={(e) => setStake(Math.max(1, Number(e.target.value) || 1))}
                     data-testid="mines-stake-input"
                     className="w-24 bg-black/40 border border-white/10 rounded-md px-3 py-2 text-sm font-mono outline-none focus:border-yellow-500" />
            </div>
          </div>
          <button onClick={start} disabled={busy}
                  data-testid="mines-start-btn"
                  className="w-full btn-gold py-4 rounded-lg font-bold text-lg tracking-wide inline-flex items-center justify-center gap-2 disabled:opacity-50">
            <Zap className="w-5 h-5" /> Start · ₹{stake} · {mines} {mines === 1 ? "bomb" : "bombs"}
          </button>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button onClick={cashout}
                  disabled={busy || gemsPicked === 0}
                  data-testid="mines-cashout-btn"
                  className="btn-gold py-3 rounded-lg font-bold text-base disabled:opacity-40">
            Cash out {gemsPicked > 0 ? `${formatINR(potential)}` : "(pick a tile first)"}
          </button>
          <button onClick={() => setSession(null)}
                  disabled={busy}
                  data-testid="mines-forfeit-btn"
                  className="border-2 border-rose-500/40 py-3 rounded-lg font-bold text-base text-rose-300 hover:bg-rose-500/10">
            Give up · −{formatINR(stake)}
          </button>
        </div>
      )}
        </>
      )}
    </div>
  );
}

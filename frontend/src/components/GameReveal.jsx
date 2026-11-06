import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Coins, Trophy } from "lucide-react";
import { sounds } from "../lib/sound";
import { formatINR } from "../lib/format";

/**
 * Animated reveal of bet result with synthesized sound effects.
 * - coinflip: 3D coin flip then lands on secret side
 * - numberguess: tension count-up to the secret number
 */
export default function GameReveal({ bet, currentUserId }) {
  const [phase, setPhase] = useState("intro"); // intro -> flipping -> result
  const [displayNum, setDisplayNum] = useState(1);
  const playedRef = useRef({ outcome: false });

  useEffect(() => {
    playedRef.current = { outcome: false };
    setPhase("intro");
    const t1 = setTimeout(() => setPhase("flipping"), 350);
    const t2 = setTimeout(() => setPhase("result"), bet.game === "coinflip" ? 2400 : 2600);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [bet.id, bet.game]);

  // Outcome sound — fires once when result phase begins
  useEffect(() => {
    if (phase !== "result" || playedRef.current.outcome) return;
    playedRef.current.outcome = true;
    if (bet.game === "coinflip") sounds.coinLand();
    else sounds.numberReveal();
    const delay = bet.game === "coinflip" ? 320 : 380;
    if (bet.is_draw) setTimeout(sounds.draw, delay);
    else if (bet.winner_id === currentUserId) setTimeout(sounds.win, delay);
    else setTimeout(sounds.loss, delay);
  }, [phase, bet, currentUserId]);

  // coin flip tick sounds during flipping
  useEffect(() => {
    if (bet.game !== "coinflip" || phase !== "flipping") return;
    const intervals = [];
    // 8 ticks over ~1.8s
    [120, 260, 420, 600, 800, 1020, 1260, 1520].forEach((ms) => {
      intervals.push(setTimeout(sounds.coinTick, ms));
    });
    return () => intervals.forEach(clearTimeout);
  }, [phase, bet.game]);

  // number count-up + tick sounds
  useEffect(() => {
    if (bet.game !== "numberguess" || phase !== "flipping") return;
    const target = parseInt(bet.secret, 10);
    if (Number.isNaN(target)) return;
    let raf;
    let start;
    let lastTick = 0;
    const duration = 1800;
    const tick = (ts) => {
      if (!start) start = ts;
      const t = Math.min(1, (ts - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = Math.round(1 + (target - 1) * eased);
      const jitter = t > 0.7 && t < 0.95 ? Math.floor(Math.random() * 6) - 3 : 0;
      const next = Math.max(1, Math.min(100, v + jitter));
      setDisplayNum(next);
      if (ts - lastTick > 80) {
        sounds.numberTick();
        lastTick = ts;
      }
      if (t < 1) raf = requestAnimationFrame(tick);
      else setDisplayNum(target);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [bet.game, bet.secret, phase]);

  const youWon = !bet.is_draw && bet.winner_id === currentUserId;
  const youLost = !bet.is_draw && bet.winner_id && bet.winner_id !== currentUserId;

  return (
    <div className="rounded-xl border border-white/10 bg-black/40 p-10 text-center overflow-hidden relative" data-testid="game-reveal">
      {bet.game === "coinflip" ? (
        <CoinAnimation phase={phase} secret={bet.secret} />
      ) : (
        <NumberAnimation phase={phase} displayNum={displayNum} secret={bet.secret} />
      )}

      <AnimatePresence>
        {phase === "result" && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="mt-8"
          >
            {bet.is_draw ? (
              <div className="text-slate-200 text-lg" data-testid="reveal-draw">It is a draw — stakes refunded.</div>
            ) : youWon ? (
              <div className="space-y-2" data-testid="reveal-win">
                <div className="inline-flex items-center gap-2 text-emerald-400 font-heading font-semibold text-2xl">
                  <Trophy className="w-6 h-6" /> You won!
                </div>
                <div className="text-yellow-400 font-mono text-3xl flex items-center justify-center gap-2">
                  <Coins className="w-6 h-6" /> +{formatINR(bet.payout - bet.stake)}
                </div>
              </div>
            ) : youLost ? (
              <div className="space-y-1" data-testid="reveal-loss">
                <div className="text-red-400 font-heading font-semibold text-2xl">You lost.</div>
                <div className="text-slate-400 font-mono">−{formatINR(bet.stake)}</div>
              </div>
            ) : (
              <div className="text-slate-200" data-testid="reveal-info">
                Winner: <span className="text-yellow-400 font-semibold">@{bet.winner_username}</span>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function CoinAnimation({ phase, secret }) {
  const flips = 8;
  const endDeg = secret === "tails" ? 180 : 0;
  const totalDeg = 360 * flips + endDeg;
  return (
    <div className="h-48 flex items-center justify-center perspective-[1000px]">
      <motion.div
        className="relative w-32 h-32 coin-3d"
        initial={{ rotateY: 0, scale: 0.6, opacity: 0 }}
        animate={
          phase === "intro" ? { rotateY: 0, scale: 1, opacity: 1 } :
          phase === "flipping" ? { rotateY: totalDeg, scale: 1, opacity: 1 } :
          { rotateY: totalDeg, scale: 1.08, opacity: 1 }
        }
        transition={{
          rotateY: { duration: 2, ease: [0.22, 1, 0.36, 1] },
          scale: { duration: 0.4 },
          opacity: { duration: 0.3 },
        }}
        style={{ transformStyle: "preserve-3d" }}
      >
        <div className="absolute inset-0 rounded-full coin-face flex items-center justify-center text-3xl font-heading font-semibold text-black"
             style={{ background: "radial-gradient(circle at 30% 30%, #fde68a, #eab308 60%, #a16207)", boxShadow: "0 18px 60px rgba(234,179,8,0.45)" }}>
          H
        </div>
        <div className="absolute inset-0 rounded-full coin-face back flex items-center justify-center text-3xl font-heading font-semibold text-black"
             style={{ background: "radial-gradient(circle at 30% 30%, #fde68a, #eab308 60%, #a16207)", boxShadow: "0 18px 60px rgba(234,179,8,0.45)" }}>
          T
        </div>
      </motion.div>
    </div>
  );
}

function NumberAnimation({ phase, displayNum, secret }) {
  return (
    <div className="h-48 flex flex-col items-center justify-center">
      <div className="text-xs uppercase tracking-[0.25em] text-slate-400 font-mono">Secret number</div>
      <motion.div
        key={phase}
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: phase === "result" ? 1.05 : 1, opacity: 1 }}
        transition={{ duration: 0.45 }}
        className="font-mono font-bold text-yellow-400 text-7xl mt-2 tabular-nums"
        data-testid="reveal-secret"
      >
        {phase === "intro" ? "—" : phase === "flipping" ? displayNum : secret}
      </motion.div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import useLiveEvents from "../hooks/useLiveEvents";
import { sounds } from "../lib/sound";
import { formatINR } from "../lib/format";
import { Coins, Trophy, X, Swords, Loader2, Check, Lock, Hourglass } from "lucide-react";

/**
 * Full-screen immersive game arena with cinematic animations.
 * Opens in its own tab (window.open) so each game is a fresh experience.
 */
export default function PlayArena() {
  const { id } = useParams();
  const { user, refresh } = useAuth();
  const [bet, setBet] = useState(null);
  const [err, setErr] = useState("");
  const [number, setNumber] = useState(50);
  const [busy, setBusy] = useState(false);
  const [revealStarted, setRevealStarted] = useState(false);

  const load = async () => {
    try {
      const { data } = await api.get(`/bets/${id}`);
      setBet(data.bet);
    } catch (e) { setErr(errorText(e)); }
  };

  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useLiveEvents((ev) => {
    if (["bet_updated", "bet_settled"].includes(ev.type) && ev.payload?.id === id) {
      if (ev.type === "bet_settled") refresh();
      load();
    }
  });

  useEffect(() => {
    if (bet?.status === "completed") setRevealStarted(true);
  }, [bet?.status]);

  if (err) return <ArenaShell><div className="text-red-400 font-mono">{err}</div></ArenaShell>;
  if (!bet) return <ArenaShell><Loader2 className="w-8 h-8 text-yellow-400 animate-spin" /></ArenaShell>;

  const meId = user?.id;
  const isCreator = bet.creator_id === meId;
  const isOpponent = bet.opponent_id === meId;
  const isInvitee = !isCreator && !isOpponent && bet.invited_username?.toLowerCase() === user?.username?.toLowerCase();
  const opponentName = isCreator ? bet.opponent_username : bet.creator_username;

  const acceptBet = async () => {
    setBusy(true);
    try { await api.post(`/bets/${id}/accept`); await refresh(); load(); }
    catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };

  const submitPick = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/bets/${id}/pick`, { number: Number(number) });
      await refresh();
      setBet(data.bet);
    } catch (e) { setErr(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <ArenaShell bet={bet}>
      {/* OPEN — Numberguess waiting for accept */}
      {bet.status === "open" && bet.game === "numberguess" && isCreator && (
        <Waiting label={`Waiting for @${bet.invited_username} to accept`} subtitle="They received a notification" />
      )}
      {bet.status === "open" && bet.game === "numberguess" && isInvitee && (
        <div className="text-center max-w-md">
          <div className="text-xs uppercase tracking-[0.4em] text-yellow-400 font-mono mb-3">// invitation</div>
          <h1 className="font-heading text-5xl font-black">@{bet.creator_username}</h1>
          <p className="text-slate-300 mt-2">challenges you to a number-guess for</p>
          <div className="font-mono text-6xl text-yellow-400 font-bold mt-4">{formatINR(bet.stake)}</div>
          <button onClick={acceptBet} disabled={busy} data-testid="arena-accept" className="btn-gold mt-10 px-10 py-4 rounded-md text-sm inline-flex items-center gap-2">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Accept & lock {formatINR(bet.stake)}
          </button>
        </div>
      )}

      {/* PICKING phase */}
      {bet.status === "picking" && (isCreator || isOpponent) && (
        <PickingPhase
          bet={bet}
          isCreator={isCreator}
          number={number}
          setNumber={setNumber}
          submitPick={submitPick}
          busy={busy}
          opponentName={opponentName}
        />
      )}

      {/* COMPLETED — reveal */}
      {bet.status === "completed" && revealStarted && (
        <RevealStage bet={bet} meId={meId} />
      )}
    </ArenaShell>
  );
}

function ArenaShell({ bet, children }) {
  const navigate = useNavigate();
  return (
    <div className="fixed inset-0 z-50 bg-[#06060a] overflow-hidden flex flex-col" data-testid="play-arena">
      {/* Ambient glow */}
      <div className="absolute inset-0 pointer-events-none" aria-hidden>
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[900px] h-[900px] rounded-full"
             style={{ background: "radial-gradient(circle, rgba(234,179,8,0.18), transparent 60%)" }} />
        <div className="absolute inset-0 grid-bg opacity-30" />
      </div>

      {/* Top bar */}
      <div className="relative z-10 flex items-center justify-between px-6 py-4 border-b border-white/5">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-yellow-500 flex items-center justify-center text-black font-black">
            <Swords className="w-5 h-5" />
          </div>
          <div className="font-heading font-black tracking-tight">COIN<span className="text-yellow-400">CLASH</span></div>
          {bet && (
            <span className="ml-3 text-xs font-mono uppercase tracking-widest text-slate-500">
              {bet.game === "coinflip" ? "coin flip" : "number guess"}
              {bet.is_quickplay && " · vs bot"}
              {" · "}{formatINR(bet.stake)}
            </span>
          )}
        </div>
        <button
          onClick={() => { try { window.close(); } catch { /* noop */ } navigate("/lobby"); }}
          data-testid="arena-close"
          className="p-2 rounded-md text-slate-400 hover:text-white hover:bg-white/5"
          aria-label="Close arena"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Main stage */}
      <div className="relative z-10 flex-1 flex items-center justify-center px-6">
        {children}
      </div>
    </div>
  );
}

function Waiting({ label, subtitle }) {
  return (
    <div className="text-center" data-testid="arena-waiting">
      <Hourglass className="w-12 h-12 text-sky-400 mx-auto mb-4 animate-pulse" />
      <div className="font-heading text-3xl font-black">{label}</div>
      <div className="text-slate-400 mt-2">{subtitle}</div>
    </div>
  );
}

function PickingPhase({ bet, isCreator, number, setNumber, submitPick, busy, opponentName }) {
  const myLocked = isCreator ? bet.creator_pick_locked : bet.opponent_pick_locked;
  if (myLocked) {
    return (
      <div className="text-center" data-testid="arena-pick-locked">
        <Lock className="w-12 h-12 text-amber-400 mx-auto mb-4" />
        <div className="font-heading text-3xl font-black">Pick locked</div>
        <div className="text-slate-400 mt-2">Waiting for @{opponentName} to pick…</div>
        <div className="mt-6 font-mono text-6xl text-yellow-400 font-bold">{isCreator ? bet.creator_choice : bet.opponent_choice}</div>
      </div>
    );
  }
  return (
    <div className="w-full max-w-lg" data-testid="arena-pick-form">
      <div className="text-center mb-6">
        <div className="text-xs uppercase tracking-[0.4em] text-amber-400 font-mono mb-2">// your turn</div>
        <div className="font-heading text-3xl font-black">Pick a number 1–100</div>
      </div>
      <div className="font-mono font-bold text-yellow-400 text-9xl text-center mb-4 tabular-nums" data-testid="arena-pick-display">{number}</div>
      <input type="range" min={1} max={100} value={number} onChange={(e) => setNumber(Number(e.target.value))}
        data-testid="arena-pick-slider" className="w-full accent-yellow-500" />
      <input type="number" min={1} max={100} value={number} onChange={(e) => setNumber(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
        data-testid="arena-pick-input"
        className="mt-4 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-2xl text-center outline-none focus:border-yellow-500" />
      <button onClick={submitPick} disabled={busy} data-testid="arena-pick-submit" className="btn-gold w-full mt-6 py-4 rounded-lg text-sm inline-flex items-center justify-center gap-2">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
        Lock in {number}
      </button>
    </div>
  );
}

function RevealStage({ bet, meId }) {
  const [phase, setPhase] = useState("ready"); // ready -> spinning -> landed -> outcome
  const playedRef = useRef(false);

  useEffect(() => {
    const t1 = setTimeout(() => setPhase("spinning"), 250);
    const t2 = setTimeout(() => setPhase("landed"), bet.game === "coinflip" ? 2700 : 2900);
    const t3 = setTimeout(() => setPhase("outcome"), bet.game === "coinflip" ? 3300 : 3500);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [bet.id, bet.game]);

  useEffect(() => {
    if (phase !== "landed" || playedRef.current) return;
    playedRef.current = true;
    if (bet.game === "coinflip") sounds.coinLand();
    else sounds.numberReveal();
  }, [phase, bet.game]);

  useEffect(() => {
    if (phase !== "outcome") return;
    if (bet.is_draw) sounds.draw();
    else if (bet.winner_id === meId) sounds.win();
    else sounds.loss();
  }, [phase, bet.is_draw, bet.winner_id, meId]);

  const youWon = !bet.is_draw && bet.winner_id === meId;
  const youLost = !bet.is_draw && bet.winner_id && bet.winner_id !== meId;

  return (
    <div className="w-full max-w-2xl text-center" data-testid="arena-reveal">
      {/* Centerpiece animation */}
      <div className="relative h-72 mb-6 flex items-center justify-center">
        {bet.game === "coinflip"
          ? <CinematicCoin phase={phase} secret={bet.secret} />
          : <CinematicNumber phase={phase} secret={bet.secret} />
        }
      </div>

      {/* Player picks display */}
      <div className="grid grid-cols-2 gap-4 mb-6 max-w-md mx-auto">
        <ChoiceTile label={`@${bet.creator_username}`} value={bet.creator_choice} active={bet.winner_id === bet.creator_id} />
        <ChoiceTile label={`@${bet.opponent_username || "—"}`} value={bet.opponent_choice} active={bet.winner_id === bet.opponent_id} />
      </div>

      {/* Outcome */}
      <AnimatePresence>
        {phase === "outcome" && (
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          >
            {bet.is_draw ? (
              <div className="text-slate-200 font-heading text-3xl font-black" data-testid="reveal-draw">It is a draw — stakes refunded</div>
            ) : youWon ? (
              <div data-testid="reveal-win">
                <div className="inline-flex items-center gap-3 text-emerald-400 font-heading font-black text-5xl">
                  <Trophy className="w-10 h-10" /> You won!
                </div>
                <div className="text-yellow-400 font-mono text-4xl mt-3 flex items-center justify-center gap-2">
                  <Coins className="w-7 h-7" /> +{formatINR(bet.payout - bet.stake)}
                </div>
                <Confetti />
              </div>
            ) : youLost ? (
              <div data-testid="reveal-loss">
                <div className="text-red-400 font-heading font-black text-5xl">You lost</div>
                <div className="text-slate-400 font-mono mt-2 text-xl">−{formatINR(bet.stake)}</div>
              </div>
            ) : (
              <div className="text-slate-200 text-xl" data-testid="reveal-info">
                Winner: <span className="text-yellow-400 font-semibold">@{bet.winner_username}</span>
              </div>
            )}

            <RematchActions bet={bet} meId={meId} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ChoiceTile({ label, value, active }) {
  return (
    <div className={`rounded-xl border p-4 transition-colors ${active ? "border-yellow-500/60 bg-yellow-500/5" : "border-white/10"}`}>
      <div className="text-xs uppercase tracking-widest text-slate-500 truncate">{label}</div>
      <div className={`font-mono text-3xl font-bold mt-1 ${active ? "text-yellow-300" : "text-slate-200"}`}>{value ?? "—"}</div>
    </div>
  );
}

function CinematicCoin({ phase, secret }) {
  const flips = 12;
  const endDeg = secret === "tails" ? 180 : 0;
  const totalDeg = 360 * flips + endDeg;

  return (
    <div className="relative" style={{ perspective: "1400px" }}>
      {/* Shadow */}
      <motion.div
        className="absolute left-1/2 -translate-x-1/2 rounded-full"
        initial={{ width: 100, height: 18, opacity: 0.4 }}
        animate={
          phase === "spinning" ? { width: 60, height: 10, opacity: 0.25, y: 0 } :
          phase === "landed" || phase === "outcome" ? { width: 160, height: 22, opacity: 0.55, y: 0 } :
          { width: 100, height: 18, opacity: 0.4, y: 0 }
        }
        transition={{ duration: 2.4, ease: [0.22, 1, 0.36, 1] }}
        style={{ background: "radial-gradient(ellipse, rgba(0,0,0,0.6), transparent 60%)", top: 220, filter: "blur(6px)" }}
      />
      {/* Coin */}
      <motion.div
        className="relative w-44 h-44"
        initial={{ rotateY: 0, y: 0, scale: 0.85, opacity: 0 }}
        animate={
          phase === "ready" ? { rotateY: 0, y: 0, scale: 1, opacity: 1 } :
          phase === "spinning" ? { rotateY: totalDeg, y: [-120, -160, -120, -60, 0, -30, 0], scale: 1, opacity: 1 } :
          { rotateY: totalDeg, y: 0, scale: phase === "outcome" ? 1.18 : 1.05, opacity: 1 }
        }
        transition={{
          rotateY: { duration: 2.4, ease: [0.22, 1, 0.36, 1] },
          y: { duration: 2.4, ease: [0.22, 1, 0.36, 1] },
          scale: { duration: 0.5 },
          opacity: { duration: 0.3 },
        }}
        style={{ transformStyle: "preserve-3d" }}
      >
        <div className="absolute inset-0 rounded-full coin-face flex items-center justify-center text-6xl font-heading font-black text-amber-900"
             style={{
               background: "radial-gradient(circle at 30% 28%, #fef3c7, #f59e0b 50%, #92400e 95%)",
               boxShadow: "inset 0 0 30px rgba(120,53,15,0.5), 0 30px 80px rgba(234,179,8,0.45), 0 0 0 6px rgba(180,83,9,0.4)",
             }}>
          H
        </div>
        <div className="absolute inset-0 rounded-full coin-face back flex items-center justify-center text-6xl font-heading font-black text-amber-900"
             style={{
               background: "radial-gradient(circle at 30% 28%, #fef3c7, #f59e0b 50%, #92400e 95%)",
               boxShadow: "inset 0 0 30px rgba(120,53,15,0.5), 0 30px 80px rgba(234,179,8,0.45), 0 0 0 6px rgba(180,83,9,0.4)",
             }}>
          T
        </div>
      </motion.div>
      {/* Glow ring on landing */}
      {(phase === "landed" || phase === "outcome") && (
        <motion.div
          className="absolute inset-0 rounded-full pulse-gold pointer-events-none"
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1.3 }}
          transition={{ duration: 0.6 }}
          style={{ boxShadow: "0 0 80px 20px rgba(234,179,8,0.35)" }}
        />
      )}
    </div>
  );
}

function CinematicNumber({ phase, secret }) {
  // Slot reel: 3 digits (hundreds, tens, ones) — for 1..100, mostly tens+ones
  const digits = String(secret).padStart(3, "0").split("");
  return (
    <div className="flex items-center justify-center gap-3">
      {digits.map((d, i) => (
        <SlotReel key={i} target={parseInt(d, 10)} phase={phase} index={i} />
      ))}
    </div>
  );
}

function SlotReel({ target, phase, index }) {
  // Each reel spins through 0-9 then lands on target. Delay per reel for cascading feel.
  const baseDelay = index * 0.3;
  const list = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, target];
  const itemH = 96;
  const targetY = -(list.length - 1) * itemH;
  return (
    <div className="relative w-24 h-24 overflow-hidden rounded-xl border border-white/10 bg-black/60">
      <motion.div
        initial={{ y: 0 }}
        animate={
          phase === "spinning" || phase === "landed" || phase === "outcome"
            ? { y: targetY }
            : { y: 0 }
        }
        transition={{
          duration: 2.2,
          delay: baseDelay,
          ease: [0.22, 1, 0.36, 1],
        }}
      >
        {list.map((d, j) => (
          <div key={j} className="h-24 flex items-center justify-center font-mono font-black text-6xl text-yellow-400">{d}</div>
        ))}
      </motion.div>
      <div className="absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-black/80 to-transparent pointer-events-none" />
      <div className="absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />
    </div>
  );
}

function Confetti() {
  const particles = Array.from({ length: 30 });
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden>
      {particles.map((_, i) => {
        const colors = ["#fde047", "#facc15", "#eab308", "#fbbf24", "#34d399", "#f472b6"];
        const c = colors[i % colors.length];
        const left = `${Math.random() * 100}%`;
        const dx = (Math.random() - 0.5) * 600;
        const dy = -200 - Math.random() * 200;
        return (
          <motion.span
            key={i}
            initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
            animate={{ x: dx, y: dy, opacity: 0, rotate: 720 * (Math.random() > 0.5 ? 1 : -1) }}
            transition={{ duration: 1.6 + Math.random() * 0.6, ease: "easeOut" }}
            className="absolute bottom-0 w-2 h-3 rounded-sm"
            style={{ left, background: c }}
          />
        );
      })}
    </div>
  );
}

function RematchActions({ bet, meId }) {
  const navigate = useNavigate();
  const opponent = bet.creator_id === meId ? bet.opponent_username : bet.creator_username;
  const rematchLink = opponent ? `/create?game=${bet.game}&stake=${bet.stake}&invited=${opponent}` : null;
  return (
    <div className="mt-10 flex items-center justify-center gap-3">
      {rematchLink && (
        <button
          onClick={() => { try { window.opener?.focus(); } catch { /* noop */ } navigate(rematchLink); }}
          data-testid="arena-rematch"
          className="btn-gold px-6 py-3 rounded-md text-sm inline-flex items-center gap-2"
        >
          <Swords className="w-4 h-4" /> Rematch @{opponent}
        </button>
      )}
      <button
        onClick={() => { try { window.close(); } catch { /* noop */ } navigate("/lobby"); }}
        data-testid="arena-back"
        className="px-6 py-3 rounded-md text-sm border border-white/15 text-slate-200 hover:bg-white/5 transition-colors"
      >
        Back to lobby
      </button>
    </div>
  );
}

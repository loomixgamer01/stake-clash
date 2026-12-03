import { useState } from "react";
import { useParams, Navigate, useNavigate } from "react-router-dom";
import { useWinBurst } from "../components/game/WinBurst";
import { usePayouts } from "../lib/usePayouts";
import { motion, AnimatePresence } from "framer-motion";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { sounds } from "../lib/sound";
import { Coins, Dices, Hash, ArrowLeft, Loader2, Trophy, RotateCcw, Info } from "lucide-react";
import { toast } from "sonner";
import { CoinPreview, DicePreview, NumberGuessPreview } from "../components/game/GamePreviews";
import CollapsiblePreview from "../components/game/CollapsiblePreview";

const PREVIEWS = { coin: CoinPreview, dice: DicePreview, number: NumberGuessPreview };
const PREVIEW_KEYS = { coin: "preview-coin", dice: "preview-dice", number: "preview-number" };

const GAME_INSTRUCTIONS = {
  coin: [
    "Pick Heads or Tails, then set your stake.",
    "We flip a coin instantly — winners get the payout shown below.",
    "Pure 50/50 odds — every flip is independent and fair-odds.",
  ],
  dice: [
    "Pick High (4-6) or Low (1-3), then set your stake.",
    "A real 3D die rolls and lands on a face — if it falls in your range, you win the payout shown.",
    "Each roll is independent, no patterns.",
  ],
  number: [
    "Pick any number from 1 to 100, set your stake.",
    "We draw a secret number — whoever's pick is closer wins the pot.",
    "Closer to the secret always wins; ties refund both stakes.",
  ],
};

const GAME_META = {
  coin:   { backendId: "coinflip",    title: "Coin Flip",    icon: Coins, accent: "yellow" },
  dice:   { backendId: "dice",        title: "Dice Duel",    icon: Dices, accent: "rose" },
  number: { backendId: "numberguess", title: "Number Duel", icon: Hash,  accent: "sky" },
};

const STAKE_PRESETS = [10, 50, 100, 500, 1000];

export default function GamePlay() {
  const { gameId } = useParams();
  const meta = GAME_META[gameId];
  const { user, refresh, adjustCoins } = useAuth();
  const fireWin = useWinBurst();
  const navigate = useNavigate();
  const [stake, setStake] = useState(50);
  const [coinChoice, setCoinChoice] = useState("heads");
  const [diceChoice, setDiceChoice] = useState("high");
  const [numChoice, setNumChoice] = useState(50);
  const [phase, setPhase] = useState("setup"); // setup | playing | result
  const [bet, setBet] = useState(null);
  const [err, setErr] = useState("");

  if (!meta) return <Navigate to="/games" replace />;

  const reset = () => { setPhase("setup"); setBet(null); setErr(""); };

  const play = async () => {
    if (stake <= 0) return toast.error("Stake must be positive");
    if (!user || user.coins < stake) return toast.error("Not enough balance");
    setErr("");
    setPhase("playing");
    const choice = gameId === "coin" ? coinChoice : gameId === "dice" ? diceChoice : String(numChoice);
    try {
      const { data } = await api.post("/bets/quickplay", {
        game: meta.backendId,
        stake: Number(stake),
        choice,
      });
      adjustCoins(-Number(stake));
      setBet(data.bet);
      const animMs = gameId === "coin" ? 1550 : gameId === "dice" ? 1350 : 1550;
      setTimeout(() => {
        setPhase("result");
        refresh();
        if (data.bet?.winner_id && data.bet.winner_id === user?.id) fireWin(data.bet.payout, data.bet.payout / Number(stake));
      }, animMs);
    } catch (e) {
      setErr(errorText(e));
      toast.error(errorText(e));
      setPhase("setup");
    }
  };

  return (
    <div className="max-w-4xl mx-auto" data-testid={`game-page-${gameId}`}>
      <button onClick={() => navigate("/games")} className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white mb-6">
        <ArrowLeft className="w-4 h-4" /> All games
      </button>

      <div className="mb-4">
        {(() => { const P = PREVIEWS[gameId]; return P ? (
          <CollapsiblePreview storageKey={PREVIEW_KEYS[gameId]}><P /></CollapsiblePreview>
        ) : null; })()}
      </div>

      <div className="flex items-end justify-between gap-3 mb-6">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-semibold inline-flex items-center gap-2">
            <meta.icon className="w-6 h-6 text-yellow-400" /> {meta.title}
          </h1>
          <p className="text-xs text-slate-400 mt-1">1v1 vs the house. Instant match.</p>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {phase === "setup" && (
          <motion.div key="setup" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }}>
            <SetupCard
              gameId={gameId}
              stake={stake} setStake={setStake}
              coinChoice={coinChoice} setCoinChoice={setCoinChoice}
              diceChoice={diceChoice} setDiceChoice={setDiceChoice}
              numChoice={numChoice} setNumChoice={setNumChoice}
              onPlay={play}
              userCoins={user?.coins ?? 0}
            />
            <Instructions gameId={gameId} />
          </motion.div>
        )}
        {phase === "playing" && bet && (
          <motion.div key="playing" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.12 } }} exit={{ opacity: 0, transition: { duration: 0.08 } }}>
            <PlayingStage gameId={gameId} bet={bet} userId={user?.id} />
          </motion.div>
        )}
        {phase === "playing" && !bet && (
          <div className="card-surface rounded-xl p-20 text-center">
            <Loader2 className="w-10 h-10 text-yellow-400 mx-auto animate-spin" />
            <div className="mt-4 text-slate-400 font-mono text-sm">rolling…</div>
          </div>
        )}
        {phase === "result" && bet && (
          <motion.div key="result" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0, transition: { duration: 0.18 } }}>
            <ResultStage gameId={gameId} bet={bet} userId={user?.id} onReplay={reset} />
          </motion.div>
        )}
      </AnimatePresence>
      {err && <div className="text-red-400 font-mono text-sm mt-4">{err}</div>}
    </div>
  );
}

function SetupCard({ gameId, stake, setStake, coinChoice, setCoinChoice, diceChoice, setDiceChoice, numChoice, setNumChoice, onPlay, userCoins }) {
  const qm = usePayouts()?.quick ?? 1.96;
  return (
    <div className="card-surface rounded-xl p-8 space-y-7">
      {gameId === "coin" && (
        <div>
          <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Your pick</div>
          <div className="grid grid-cols-2 gap-3">
            {["heads", "tails"].map((s) => (
              <button key={s} type="button" onClick={() => setCoinChoice(s)} data-testid={`pick-${s}`}
                className={`py-6 rounded-xl border font-semibold capitalize text-lg transition-all ${
                  coinChoice === s ? "border-yellow-500 bg-yellow-500/5 text-yellow-300" : "border-white/10 text-slate-300 hover:border-white/20"
                }`}>{s}</button>
            ))}
          </div>
        </div>
      )}
      {gameId === "dice" && (
        <div>
          <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Your pick</div>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setDiceChoice("low")} data-testid="pick-low"
              className={`py-6 rounded-xl border transition-all ${
                diceChoice === "low" ? "border-rose-500 bg-rose-500/5 text-rose-300" : "border-white/10 text-slate-300 hover:border-white/20"
              }`}>
              <div className="font-heading font-semibold text-2xl">LOW</div>
              <div className="text-xs font-mono mt-1 opacity-70">1 · 2 · 3</div>
            </button>
            <button type="button" onClick={() => setDiceChoice("high")} data-testid="pick-high"
              className={`py-6 rounded-xl border transition-all ${
                diceChoice === "high" ? "border-rose-500 bg-rose-500/5 text-rose-300" : "border-white/10 text-slate-300 hover:border-white/20"
              }`}>
              <div className="font-heading font-semibold text-2xl">HIGH</div>
              <div className="text-xs font-mono mt-1 opacity-70">4 · 5 · 6</div>
            </button>
          </div>
        </div>
      )}
      {gameId === "number" && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Your number (1–100)</div>
            <div className="font-mono text-3xl text-yellow-400 font-bold" data-testid="num-display">{numChoice}</div>
          </div>
          <input type="range" min={1} max={100} value={numChoice} onChange={(e) => setNumChoice(Number(e.target.value))}
            data-testid="num-slider" className="w-full accent-yellow-500" />
          <input type="number" min={1} max={100} value={numChoice}
            onChange={(e) => setNumChoice(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
            data-testid="num-input"
            className="mt-3 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-lg outline-none focus:border-yellow-500" />
        </div>
      )}

      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Stake</div>
          <div className="text-xs font-mono text-slate-500">balance {formatINR(userCoins)}</div>
        </div>
        <input type="number" min={1} value={stake} onChange={(e) => setStake(Math.max(0, Number(e.target.value) || 0))}
          data-testid="stake-input"
          className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-2xl outline-none focus:border-yellow-500" />
        <div className="flex flex-wrap gap-2 mt-3">
          {STAKE_PRESETS.map((amt) => (
            <button key={amt} type="button" onClick={() => setStake(amt)} className="text-xs font-mono px-3 py-1.5 rounded border border-white/10 text-slate-300 hover:bg-white/5">
              {formatINR(amt)}
            </button>
          ))}
        </div>
      </div>

      {/* Winning potential preview (multiplier from live RTP) */}
      <div className="rounded-lg bg-black/40 border border-yellow-500/20 px-4 py-3 flex items-center justify-between" data-testid="payout-preview">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-slate-500">If you win</div>
          <div className="font-heading text-xl font-semibold text-yellow-300 mt-0.5" data-testid="payout-mult">{qm}×</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-widest text-slate-500">Winning potential</div>
          <div className="font-heading text-2xl font-semibold text-emerald-300 mt-0.5">{formatINR(Math.floor(stake * qm))}</div>
        </div>
      </div>

      <button onClick={onPlay} data-testid="play-button" className="btn-gold w-full py-4 rounded-lg text-sm">
        Play for {formatINR(stake)}
      </button>
    </div>
  );
}

function PlayingStage({ gameId, bet, userId }) {
  return (
    <div className="card-surface rounded-xl p-12 flex items-center justify-center min-h-[420px]" data-testid="playing-stage">
      {gameId === "coin" && <FlippingCoin secret={bet.secret} />}
      {gameId === "dice" && <RollingDice secret={bet.secret} />}
      {gameId === "number" && <SpinningNumber secret={bet.secret} />}
    </div>
  );
}

function ResultStage({ gameId, bet, userId, onReplay }) {
  const youWon = !bet.is_draw && bet.winner_id === userId;
  const youLost = !bet.is_draw && bet.winner_id && bet.winner_id !== userId;

  return (
    <div className="card-surface rounded-xl p-12 text-center relative overflow-hidden" data-testid="result-stage">
      {/* Settled visual */}
      <div className="mb-6 flex justify-center">
        {gameId === "coin" && <StaticCoin face={bet.secret} />}
        {gameId === "dice" && <StaticDie value={parseInt(bet.secret,10)} />}
        {gameId === "number" && <StaticNumber value={bet.secret} />}
      </div>

      {/* Player vs bot tiles */}
      <div className="grid grid-cols-2 gap-3 max-w-md mx-auto mb-6">
        <ChoiceTile label="You" value={bet.creator_choice} active={bet.winner_id === bet.creator_id} />
        <ChoiceTile label="@house" value={bet.opponent_choice} active={bet.winner_id === bet.opponent_id} />
      </div>

      {/* Outcome */}
      {bet.is_draw ? (
        <div data-testid="reveal-draw" className="text-slate-200 font-heading text-3xl font-semibold">Draw — stake refunded</div>
      ) : youWon ? (
        <div data-testid="reveal-win">
          <div className="inline-flex items-center gap-3 text-emerald-400 font-heading font-semibold text-5xl">
            <Trophy className="w-10 h-10" /> You won!
          </div>
          <div className="text-yellow-400 font-mono text-3xl mt-3 flex items-center justify-center gap-2">
            <Coins className="w-7 h-7" /> +{formatINR(bet.payout - bet.stake)}
          </div>
          <Confetti />
        </div>
      ) : youLost ? (
        <div data-testid="reveal-loss">
          <div className="text-red-400 font-heading font-semibold text-5xl">You lost</div>
          <div className="text-slate-400 font-mono mt-2 text-xl">−{formatINR(bet.stake)}</div>
        </div>
      ) : null}

      <div className="mt-10 flex items-center justify-center gap-3">
        <button onClick={onReplay} data-testid="play-again-button" className="btn-gold px-6 py-3 rounded-md text-sm inline-flex items-center gap-2">
          <RotateCcw className="w-4 h-4" /> Play again
        </button>
        <a href="/games" className="px-6 py-3 rounded-md text-sm border border-white/15 text-slate-200 hover:bg-white/5 transition-colors">All games</a>
      </div>
    </div>
  );
}

function ChoiceTile({ label, value, active }) {
  return (
    <div className={`rounded-xl border p-4 ${active ? "border-yellow-500/60 bg-yellow-500/5" : "border-white/10"}`}>
      <div className="text-xs uppercase tracking-widest text-slate-500">{label}</div>
      <div className={`font-mono text-2xl font-bold mt-1 uppercase ${active ? "text-yellow-300" : "text-slate-200"}`}>{value ?? "—"}</div>
    </div>
  );
}

function Instructions({ gameId }) {
  const steps = GAME_INSTRUCTIONS[gameId] || [];
  return (
    <div className="card-surface rounded-xl p-5 mt-6" data-testid={`instructions-${gameId}`}>
      <div className="text-xs uppercase tracking-widest text-slate-400 font-bold mb-3 inline-flex items-center gap-2">
        <Info className="w-3.5 h-3.5" /> How to play
      </div>
      <ol className="space-y-2 text-sm text-slate-300 font-mono leading-relaxed">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <span className="text-yellow-400 font-semibold">{i + 1}.</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// --- Animations -----------------------------------------------------------

function FlippingCoin({ secret }) {
  const flips = 12;
  const endDeg = secret === "tails" ? 180 : 0;
  const totalDeg = 360 * flips + endDeg;
  return (
    <div className="relative" style={{ perspective: "1400px" }}>
      <motion.div
        className="absolute left-1/2 -translate-x-1/2 rounded-full"
        initial={{ width: 100, height: 18, opacity: 0.4, top: 220 }}
        animate={{ width: [100, 50, 150], height: [18, 8, 22], opacity: [0.4, 0.2, 0.55] }}
        transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1], times: [0, 0.5, 1] }}
        style={{ background: "radial-gradient(ellipse, rgba(0,0,0,0.6), transparent 60%)", filter: "blur(6px)" }}
      />
      <motion.div
        className="relative w-44 h-44"
        initial={{ rotateY: 0, y: 0, scale: 0.85, opacity: 0 }}
        animate={{ rotateY: totalDeg, y: [-140, -180, -140, -60, 0], scale: 1, opacity: 1 }}
        transition={{
          rotateY: { duration: 1.4, ease: [0.22, 1, 0.36, 1] },
          y: { duration: 1.4, ease: [0.22, 1, 0.36, 1] },
          scale: { duration: 0.4 },
          opacity: { duration: 0.3 },
        }}
        style={{ transformStyle: "preserve-3d" }}
      >
        <CoinFace label="H" />
        <CoinFace label="T" back />
      </motion.div>
    </div>
  );
}

function CoinFace({ label, back }) {
  return (
    <div className={`absolute inset-0 rounded-full coin-face ${back ? "back" : ""} flex items-center justify-center text-6xl font-heading font-semibold text-amber-900`}
         style={{
           background: "radial-gradient(circle at 30% 28%, #fef3c7, #f59e0b 50%, #92400e 95%)",
           boxShadow: "inset 0 0 30px rgba(120,53,15,0.5), 0 12px 24px rgba(0,0,0,0.35), 0 0 0 4px rgba(180,83,9,0.35)",
         }}>
      {label}
    </div>
  );
}

function StaticCoin({ face }) {
  return (
    <div className="relative w-32 h-32" style={{ transform: face === "tails" ? "rotateY(180deg)" : undefined, transformStyle: "preserve-3d" }}>
      <CoinFace label={face === "tails" ? "T" : "H"} />
    </div>
  );
}

// Dice ---------------------------------------------------------------------
// True 3D cube. Each face is a real <div> in 3D space; rotation lands on target face.
const DIE_FACES = {
  1: [[2, 2]],
  2: [[1, 1], [3, 3]],
  3: [[1, 1], [2, 2], [3, 3]],
  4: [[1, 1], [1, 3], [3, 1], [3, 3]],
  5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]],
  6: [[1, 1], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3]],
};

function DieFaceDots({ value, size }) {
  const dots = DIE_FACES[value] || [];
  return (
    <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 p-[14%]">
      {dots.map(([r, c], i) => (
        <div key={i} className="rounded-full bg-slate-900"
          style={{
            gridColumn: c, gridRow: r,
            width: size * 0.16, height: size * 0.16,
            alignSelf: "center", justifySelf: "center",
            boxShadow: "inset 1px 1px 3px rgba(255,255,255,0.4), 0 1px 2px rgba(0,0,0,0.3)",
          }} />
      ))}
    </div>
  );
}

// Rotations (in degrees) to bring each face value to the front of the cube
// when the cube starts at rotateX(0) rotateY(0) with "1" facing camera.
const FACE_ROTATIONS = {
  1: { x: 0,    y: 0   },
  2: { x: 0,    y: -90 },  // right
  3: { x: -90,  y: 0   },  // top
  4: { x: 90,   y: 0   },  // bottom
  5: { x: 0,    y: 90  },  // left
  6: { x: 0,    y: 180 },  // back
};

function Cube3D({ value, size, animate }) {
  const half = size / 2;
  const rot = FACE_ROTATIONS[value] || FACE_ROTATIONS[1];
  // Add many full rotations on the way to the final face
  const extraX = animate ? 360 * 3 : 0;
  const extraY = animate ? 360 * 3 : 0;
  const targetX = rot.x - extraX;
  const targetY = rot.y + extraY;

  const faces = [
    { v: 1, transform: `translateZ(${half}px)` },                       // front
    { v: 6, transform: `rotateY(180deg) translateZ(${half}px)` },       // back
    { v: 5, transform: `rotateY(-90deg) translateZ(${half}px)` },       // left
    { v: 2, transform: `rotateY(90deg) translateZ(${half}px)` },        // right
    { v: 3, transform: `rotateX(90deg) translateZ(${half}px)` },        // top
    { v: 4, transform: `rotateX(-90deg) translateZ(${half}px)` },       // bottom
  ];

  return (
    <div style={{ perspective: "1000px", width: size, height: size }}>
      <motion.div
        initial={animate ? { rotateX: 0, rotateY: 0, scale: 0.7 } : false}
        animate={{ rotateX: targetX, rotateY: targetY, scale: 1 }}
        transition={animate ? {
          rotateX: { duration: 1.2, ease: [0.22, 1, 0.36, 1] },
          rotateY: { duration: 1.2, ease: [0.22, 1, 0.36, 1] },
          scale:   { duration: 0.5 },
        } : { duration: 0 }}
        style={{
          width: size, height: size,
          position: "relative",
          transformStyle: "preserve-3d",
        }}
      >
        {faces.map((f, i) => (
          <div key={i}
            style={{
              position: "absolute", width: size, height: size,
              transform: f.transform,
              background: "linear-gradient(145deg, #ffffff 0%, #e2e8f0 70%, #94a3b8 100%)",
              borderRadius: 16,
              boxShadow: "inset -8px -8px 22px rgba(15,23,42,0.18), inset 8px 8px 22px rgba(255,255,255,0.55), 0 0 0 2px rgba(0,0,0,0.08)",
            }}>
            <DieFaceDots value={f.v} size={size} />
          </div>
        ))}
      </motion.div>
    </div>
  );
}

function RollingDice({ secret }) {
  const target = parseInt(secret, 10);
  return (
    <motion.div
      animate={{ y: [0, -50, -10, -40, 0], rotate: [0, -8, 6, -4, 0] }}
      transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
      className="filter drop-shadow-[0_30px_30px_rgba(0,0,0,0.45)]"
    >
      <Cube3D value={target} size={150} animate />
    </motion.div>
  );
}

function StaticDie({ value }) {
  return <Cube3D value={value} size={120} animate={false} />;
}

// Number -------------------------------------------------------------------
function SpinningNumber({ secret }) {
  const digits = String(secret).padStart(3, "0").split("");
  return (
    <div className="flex items-center justify-center gap-3">
      {digits.map((d, i) => (
        <Reel key={i} target={parseInt(d, 10)} index={i} />
      ))}
    </div>
  );
}

function Reel({ target, index }) {
  const list = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, target];
  const itemH = 96;
  const targetY = -(list.length - 1) * itemH;
  return (
    <div className="relative w-24 h-24 overflow-hidden rounded-xl border border-white/10 bg-black/60">
      <motion.div
        initial={{ y: 0 }}
        animate={{ y: targetY }}
        transition={{ duration: 1.2, delay: index * 0.12, ease: [0.22, 1, 0.36, 1] }}
      >
        {list.map((d, j) => (
          <div key={j} className="h-24 flex items-center justify-center font-mono font-semibold text-6xl text-yellow-400">{d}</div>
        ))}
      </motion.div>
      <div className="absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-black/80 to-transparent pointer-events-none" />
      <div className="absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />
    </div>
  );
}

function StaticNumber({ value }) {
  return (
    <div className="font-mono font-semibold text-yellow-400 text-7xl tabular-nums">{value}</div>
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

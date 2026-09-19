import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Coins, Dices, Hash, Sparkles, ChevronRight, Palette, Clock, Plane, Bomb, Triangle } from "lucide-react";
import DailyBonusCard from "../components/DailyBonusCard";
import WelcomeBonusReminder from "../components/WelcomeBonusReminder";

const GAMES = [
  {
    id: "aviator",
    to: "/games/aviator",
    title: "Aviator",
    tagline: "Take off, cash out before it crashes. Up to 100× wins.",
    badge: "Hot",
    icon: Plane,
    accent: "from-emerald-500/30 to-teal-700/10",
    iconColor: "text-white",
    iconBg: "from-emerald-500 to-teal-600",
    deco: null,
  },
  {
    id: "mines",
    to: "/games/mines",
    title: "Mines",
    tagline: "Pick tiles, dodge the bombs. Cash out anytime.",
    badge: "Skill",
    icon: Bomb,
    accent: "from-rose-500/30 to-pink-700/10",
    iconColor: "text-white",
    iconBg: "from-rose-500 to-pink-600",
    deco: null,
  },
  {
    id: "plinko",
    to: "/games/plinko",
    title: "Plinko",
    tagline: "Drop the ball, pray for the edge. Up to 1000×.",
    badge: "New",
    icon: Triangle,
    accent: "from-fuchsia-500/30 to-purple-700/10",
    iconColor: "text-white",
    iconBg: "from-fuchsia-500 to-purple-600",
    deco: null,
  },
  {
    id: "color",
    to: "/games/color",
    title: "Color Prediction",
    tagline: "30s rounds · color, digit or big/small. Win up to 9×.",
    badge: "30 sec",
    icon: Palette,
    accent: "from-violet-500/30 to-fuchsia-700/10",
    iconColor: "text-white",
    iconBg: "from-violet-500 to-fuchsia-600",
    deco: ["#ef4444", "#10b981", "#a855f7"],
  },
  {
    id: "number-lottery",
    to: "/games/number-lottery",
    title: "Lucky Number",
    tagline: "15s rounds · pick a digit 0–9. Match it, win 9×.",
    badge: "15 sec",
    icon: Hash,
    accent: "from-sky-500/30 to-indigo-700/10",
    iconColor: "text-white",
    iconBg: "from-sky-500 to-indigo-600",
    deco: null,
    digits: true,
  },
  {
    id: "coin",
    to: "/games/coin",
    title: "Coin Flip",
    tagline: "Instant 1v1 vs house. Heads or tails. Pure 50/50.",
    badge: "Instant",
    icon: Coins,
    accent: "from-yellow-500/30 to-amber-700/10",
    iconColor: "text-amber-950",
    iconBg: "from-yellow-300 to-amber-500",
    deco: null,
    coinPoster: true,
  },
  {
    id: "dice",
    to: "/games/dice",
    title: "Dice Duel",
    tagline: "Roll a real 3D die. Bet High (4–6) or Low (1–3).",
    badge: "Instant",
    icon: Dices,
    accent: "from-rose-500/30 to-red-700/10",
    iconColor: "text-white",
    iconBg: "from-rose-500 to-red-600",
    deco: null,
    dicePoster: true,
  },
  {
    id: "number",
    to: "/games/number",
    title: "Number Duel",
    tagline: "Pick 1–100. Closest to the secret takes the pot.",
    badge: "Instant",
    icon: Sparkles,
    accent: "from-emerald-500/30 to-teal-700/10",
    iconColor: "text-white",
    iconBg: "from-emerald-500 to-teal-600",
    deco: null,
  },
];

export default function GamesHub() {
  const { user } = useAuth();

  return (
    <div data-testid="games-hub">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
        <div>
          <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// arena</span>
          <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2">Pick a game</h1>
          <p className="text-slate-400 mt-2 text-sm">24/7 timed rounds + instant matches. Provably fair, real money rewards.</p>
        </div>
        <div className="clay-gold px-6 py-4 min-w-[220px]">
          <div className="text-[10px] uppercase tracking-[0.3em] text-yellow-300/80 font-bold">Balance</div>
          <div className="font-heading text-3xl text-yellow-200 font-black mt-1">{formatINR(user?.coins ?? 0)}</div>
        </div>
      </div>

      <WelcomeBonusReminder />

      <div className="mb-6 hidden md:block">
        <DailyBonusCard />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 aurora-stage py-2">
        {GAMES.map((g) => {
          const Icon = g.icon;
          return (
            <Link
              key={g.id}
              to={g.to}
              data-testid={`game-tile-${g.id}`}
              className="aurora-card aurora-ring press-haptic group relative p-7 overflow-hidden hover:-translate-y-1 transition-transform"
            >
              <div className={`absolute -top-20 -right-20 w-56 h-56 rounded-full bg-gradient-to-br ${g.accent} blur-3xl opacity-60 group-hover:opacity-100 transition-opacity pointer-events-none`} />
              <div className="relative z-10">
                <div className="flex items-start justify-between">
                  <GamePoster game={g} />
                  <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-widest px-2 py-1 rounded-full bg-black/40 border border-white/10 text-slate-300">
                    <Clock className="w-3 h-3" /> {g.badge}
                  </span>
                </div>
                <h2 className="font-heading text-2xl font-black mt-4">{g.title}</h2>
                <p className="text-slate-400 text-sm mt-2">{g.tagline}</p>
                <div className="mt-6 inline-flex items-center gap-2 text-yellow-400 text-xs uppercase tracking-widest font-bold">
                  Play <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      <div className="mt-10 inline-flex items-center gap-2 text-xs text-slate-500 font-mono">
        <Sparkles className="w-3 h-3 text-yellow-400" /> Min stake ₹1 · Provably fair · Play responsibly
      </div>
    </div>
  );
}

function GamePoster({ game }) {
  const Icon = game.icon;
  // Custom poster per game for a more premium feel
  if (game.coinPoster) {
    return (
      <div className="relative w-20 h-20" style={{ perspective: "300px" }}>
        <div className="absolute inset-0 rounded-full bg-gradient-to-br from-yellow-300 via-amber-400 to-amber-700 shadow-[0_10px_30px_rgba(234,179,8,0.4),inset_0_2px_4px_rgba(255,255,255,0.5),inset_0_-3px_8px_rgba(0,0,0,0.25)]" />
        <div className="absolute inset-2 rounded-full border-2 border-amber-200/60" />
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="font-heading font-black text-3xl text-amber-950">₹</span>
        </div>
      </div>
    );
  }
  if (game.dicePoster) {
    return (
      <div className="relative w-20 h-20 flex items-center justify-center">
        <div className="absolute w-16 h-16 rounded-2xl rotate-12 bg-gradient-to-br from-rose-400 to-red-600 shadow-[0_8px_24px_rgba(244,63,94,0.5),inset_0_2px_4px_rgba(255,255,255,0.4)]" />
        <div className="absolute w-16 h-16 rounded-2xl -rotate-12 -translate-x-3 translate-y-1 bg-gradient-to-br from-rose-300 to-rose-600 shadow-[0_6px_18px_rgba(244,63,94,0.4)] opacity-70" />
        <div className="relative grid grid-cols-2 gap-1.5 z-10">
          <span className="w-1.5 h-1.5 rounded-full bg-white" />
          <span className="w-1.5 h-1.5 rounded-full bg-white" />
          <span className="w-1.5 h-1.5 rounded-full bg-white" />
          <span className="w-1.5 h-1.5 rounded-full bg-white" />
        </div>
      </div>
    );
  }
  if (game.digits) {
    return (
      <div className="relative w-20 h-20">
        <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-700 shadow-[0_10px_28px_rgba(56,189,248,0.4),inset_0_2px_4px_rgba(255,255,255,0.3)]" />
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="font-heading font-black text-3xl text-white">7</span>
        </div>
        <span className="absolute top-1 right-2 text-[10px] text-sky-200/70 font-bold">0-9</span>
      </div>
    );
  }
  if (game.deco) {
    // Color Prediction — three color dots stacked
    return (
      <div className="relative w-20 h-20">
        <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-700 shadow-[0_10px_28px_rgba(168,85,247,0.4),inset_0_2px_4px_rgba(255,255,255,0.3)]" />
        <div className="absolute inset-0 flex items-center justify-center gap-1">
          {game.deco.map((c, i) => (
            <span key={i} className="w-3 h-3 rounded-full border-2 border-white/70" style={{ background: c, boxShadow: `0 0 8px ${c}` }} />
          ))}
        </div>
        <div className="absolute bottom-1.5 left-0 right-0 text-center text-[9px] text-white/70 font-bold tracking-widest">PREDICT</div>
      </div>
    );
  }
  // Default for Number Duel (Sparkles)
  return (
    <div className="relative w-20 h-20">
      <div className={`absolute inset-0 rounded-2xl bg-gradient-to-br ${game.iconBg} shadow-[0_10px_28px_rgba(16,185,129,0.4),inset_0_2px_4px_rgba(255,255,255,0.3)]`} />
      <div className="absolute inset-0 flex items-center justify-center">
        <Icon className={`w-9 h-9 ${game.iconColor}`} strokeWidth={2} />
      </div>
    </div>
  );
}


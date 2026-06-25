import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Coins, Dices, Hash, Sparkles, ChevronRight, Palette, Clock } from "lucide-react";
import DailyBonusCard from "../components/DailyBonusCard";
import WelcomeBonusReminder from "../components/WelcomeBonusReminder";

const GAMES = [
  {
    id: "color",
    to: "/games/color",
    title: "Color Prediction",
    tagline: "30s rounds · color, digit or big/small. Win up to 9×.",
    badge: "30 sec",
    icon: Palette,
    accent: "from-violet-500/30 to-fuchsia-700/10",
    iconColor: "text-violet-300",
  },
  {
    id: "number-lottery",
    to: "/games/number-lottery",
    title: "Lucky Number",
    tagline: "15s rounds · pick a digit 0–9. Match it, win 9×.",
    badge: "15 sec",
    icon: Hash,
    accent: "from-sky-500/30 to-indigo-700/10",
    iconColor: "text-sky-400",
  },
  {
    id: "coin",
    to: "/games/coin",
    title: "Coin Flip",
    tagline: "Instant 1v1 vs house. Heads or tails. Pure 50/50.",
    badge: "Instant",
    icon: Coins,
    accent: "from-yellow-500/30 to-amber-700/10",
    iconColor: "text-yellow-400",
  },
  {
    id: "dice",
    to: "/games/dice",
    title: "Dice Duel",
    tagline: "Roll a real 3D die. Bet High (4–6) or Low (1–3).",
    badge: "Instant",
    icon: Dices,
    accent: "from-rose-500/30 to-red-700/10",
    iconColor: "text-rose-400",
  },
  {
    id: "number",
    to: "/games/number",
    title: "Number Duel",
    tagline: "Pick 1–100. Closest to the secret takes the pot.",
    badge: "Instant",
    icon: Sparkles,
    accent: "from-emerald-500/30 to-teal-700/10",
    iconColor: "text-emerald-400",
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

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {GAMES.map((g) => {
          const Icon = g.icon;
          return (
            <Link
              key={g.id}
              to={g.to}
              data-testid={`game-tile-${g.id}`}
              className="clay group relative p-7 overflow-hidden transition-transform hover:-translate-y-1 active:scale-95"
            >
              <div className={`absolute -top-20 -right-20 w-56 h-56 rounded-full bg-gradient-to-br ${g.accent} blur-3xl opacity-60 group-hover:opacity-100 transition-opacity`} />
              <div className="relative z-10">
                <div className="flex items-start justify-between">
                  <div className="clay-chip w-14 h-14 flex items-center justify-center">
                    <Icon className={`w-7 h-7 ${g.iconColor}`} strokeWidth={1.8} />
                  </div>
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

import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Coins, Dices, Hash, Sparkles, ChevronRight } from "lucide-react";

const GAMES = [
  {
    id: "coin",
    title: "Coin Flip",
    tagline: "Heads or tails. Pure 50/50.",
    icon: Coins,
    accent: "from-yellow-500/30 to-amber-700/10",
    iconColor: "text-yellow-400",
  },
  {
    id: "dice",
    title: "Dice Duel",
    tagline: "Bet high (4-6) or low (1-3).",
    icon: Dices,
    accent: "from-rose-500/30 to-red-700/10",
    iconColor: "text-rose-400",
  },
  {
    id: "number",
    title: "Lucky Number",
    tagline: "Pick 1–100, closest to the secret takes the pot.",
    icon: Hash,
    accent: "from-sky-500/30 to-indigo-700/10",
    iconColor: "text-sky-400",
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
          <p className="text-slate-400 mt-2 text-sm">Instant play vs the house. No waiting, no invites.</p>
        </div>
        <div className="text-right">
          <div className="text-xs uppercase tracking-widest text-slate-500">Balance</div>
          <div className="font-mono text-3xl text-yellow-400 font-bold mt-1">{formatINR(user?.coins ?? 0)}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {GAMES.map((g) => {
          const Icon = g.icon;
          return (
            <Link
              key={g.id}
              to={`/games/${g.id}`}
              data-testid={`game-tile-${g.id}`}
              className="group relative card-surface rounded-2xl p-7 overflow-hidden hover:border-yellow-500/40 transition-all"
            >
              <div className={`absolute -top-20 -right-20 w-56 h-56 rounded-full bg-gradient-to-br ${g.accent} blur-3xl opacity-60 group-hover:opacity-100 transition-opacity`} />
              <div className="relative z-10">
                <Icon className={`w-9 h-9 ${g.iconColor} mb-4`} strokeWidth={1.6} />
                <h2 className="font-heading text-2xl font-black">{g.title}</h2>
                <p className="text-slate-400 text-sm mt-2">{g.tagline}</p>
                <div className="mt-6 inline-flex items-center gap-2 text-yellow-400 font-mono text-xs uppercase tracking-widest">
                  Play <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      <div className="mt-10 inline-flex items-center gap-2 text-xs text-slate-500 font-mono">
        <Sparkles className="w-3 h-3 text-yellow-400" /> Min stake ₹1 · Winner gets up to 2× the pot
      </div>
    </div>
  );
}

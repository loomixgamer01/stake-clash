import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../lib/api";
import { prefetchGamePages } from "../lib/pageLoaders";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Coins, Dices, Hash, Sparkles, ChevronRight, Palette, Clock, Bomb, Triangle, Gift } from "lucide-react";
import DailyBonusCard from "../components/DailyBonusCard";
import WelcomeBonusReminder from "../components/WelcomeBonusReminder";
import {
  ColorPreview,
  NumberPreview,
  MinesPreview,
  BeadFallPreview,
  CoinPreview,
  DicePreview,
  NumberGuessPreview,
} from "../components/game/GamePreviews";

const GAME_PREVIEWS = {
  color: ColorPreview,
  "number-lottery": NumberPreview,
  mines: MinesPreview,
  beadfall: BeadFallPreview,
  coin: CoinPreview,
  dice: DicePreview,
  number: NumberGuessPreview,
};

const GAMES = [
  {
    id: "mines",
    to: "/games/mines",
    title: "Mines",
    tagline: "Reveal gems, dodge the bombs. Cash out anytime.",
    badge: "New",
    icon: Bomb,
    accent: "from-rose-500/30 to-pink-700/10",
    iconColor: "text-white",
    iconBg: "from-rose-500 to-pink-600",
    deco: null,
  },
  {
    id: "beadfall",
    to: "/games/beadfall",
    title: "BeadFall",
    tagline: "Drop the bead, pray for the edge. Up to 1000×.",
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
  const [casinoOn, setCasinoOn] = useState(false);
  useEffect(() => {
    api.get("/casino/status").then((r) => setCasinoOn(r.data.enabled)).catch(() => {});
    prefetchGamePages();
  }, []);

  return (
    <div data-testid="games-hub">
      <div className="flex items-end justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-slate-100">Pick a game</h1>
          <p className="text-slate-400 mt-0.5 text-sm">Timed rounds and instant matches. Play in seconds.</p>
        </div>
        <Link to="/bonuses" data-testid="games-hub-bonuses-btn"
              className="btn-gold px-3 h-9 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shrink-0">
          <Gift className="w-4 h-4" /> Bonuses
        </Link>
      </div>

      <WelcomeBonusReminder />

      {casinoOn && <Link to="/casino" data-testid="games-hub-casino-link"
            className="mt-3 flex items-center gap-3 p-4 rounded-xl bg-[#16181C] border border-[#F5C518]/25 active:scale-[0.98] transition-transform">
        <div className="w-10 h-10 rounded-lg bg-[#F5C518]/10 flex items-center justify-center shrink-0"><Sparkles className="w-5 h-5 text-[#F5C518]" /></div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-slate-100">Casino lobby</div>
          <div className="text-[11px] text-zinc-400 truncate">Thousands of slots, crash and live games</div>
        </div>
        <ChevronRight className="w-4 h-4 text-zinc-500" />
      </Link>}

      <div className="grid grid-cols-1 gap-3 mt-3">
        {GAMES.map((g) => {
          const Preview = GAME_PREVIEWS[g.id];
          return (
            <Link
              key={g.id}
              to={g.to}
              data-testid={`game-tile-${g.id}`}
              className="block rounded-xl overflow-hidden border border-white/[0.06] bg-[#1B1D21] press-haptic hover:border-white/15 transition-colors"
            >
              {Preview ? <Preview /> : (
                <div className={`aspect-[16/7] w-full bg-gradient-to-br ${g.accent}`} />
              )}
              <div className="p-3 flex items-center justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-100">{g.title}</h2>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/[0.06] text-zinc-300 font-medium">{g.badge}</span>
                  </div>
                  <p className="text-slate-400 text-xs mt-0.5 truncate">{g.tagline}</p>
                </div>
                <ChevronRight className="w-5 h-5 text-zinc-500 flex-shrink-0" />
              </div>
            </Link>
          );
        })}
      </div>

      <div className="mt-10 inline-flex items-center gap-2 text-xs text-slate-500 font-mono">
        <Sparkles className="w-3 h-3 text-zinc-500" /> Min stake ₹1 · Fair odds · Play responsibly
      </div>
    </div>
  );
}

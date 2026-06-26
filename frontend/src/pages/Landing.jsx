import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { Swords, Coins, Dices, Sparkles } from "lucide-react";

export default function Landing() {
  const { user } = useAuth();
  if (user) return <Navigate to="/games" replace />;

  return (
    <div className="min-h-screen grid-bg">
      <header className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-yellow-500 flex items-center justify-center text-black"><Swords className="w-5 h-5" /></div>
          <span className="font-heading font-black text-lg tracking-tight">COIN<span className="text-yellow-400">CLASH</span></span>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/login" data-testid="cta-login" className="px-4 py-2 text-sm text-slate-300 hover:text-white">Sign in</Link>
          <Link to="/register" data-testid="cta-register" className="btn-gold px-5 py-2 rounded-md text-sm">Play now</Link>
        </div>
      </header>

      <section className="max-w-7xl mx-auto px-6 pt-20 pb-24 grid lg:grid-cols-2 gap-16 items-center">
        <div>
          <span className="inline-block text-xs uppercase tracking-[0.3em] text-yellow-400 font-bold mb-6 font-mono">// PvP betting arena</span>
          <h1 className="font-heading font-black tracking-tight text-5xl sm:text-6xl lg:text-7xl leading-[0.95]">
            Stake. Flip. <span className="text-yellow-400">Win.</span>
          </h1>
          <p className="mt-6 text-slate-300 text-lg max-w-md leading-relaxed">
            Challenge anyone to a coin flip or a number guess. Wager real ₹, settle in seconds, take the pot.
          </p>
          <div className="mt-10 flex flex-wrap gap-4">
            <Link to="/register" data-testid="hero-cta" className="btn-gold px-8 py-4 rounded-md text-sm">Get ₹1,000 free</Link>
            <Link to="/login" className="px-6 py-4 rounded-md text-sm border border-white/15 text-slate-200 hover:bg-white/5 transition-colors">I have an account</Link>
          </div>
          <div className="mt-12 grid grid-cols-3 gap-4 max-w-md">
            <Stat label="Games" value="2" />
            <Stat label="Min bet" value="1" />
            <Stat label="House cut" value="0%" />
          </div>
        </div>

        <div className="relative">
          <div className="card-surface rounded-3xl p-10 relative overflow-hidden">
            <div className="absolute -top-24 -right-24 w-64 h-64 bg-yellow-500/10 blur-3xl rounded-full" />
            <div className="relative z-10 space-y-6">
              <Feature icon={<Coins className="w-5 h-5" />} title="Coin Flip" desc="Pick heads or tails. Server flips. 2× the stake to the winner." />
              <Feature icon={<Dices className="w-5 h-5" />} title="Number Guess" desc="Both guess 1–100, closest to the secret takes the pot." />
              <Feature icon={<Sparkles className="w-5 h-5" />} title="Top up via UPI / Crypto" desc="Instant deposits with UPI or USDT (TRC-20) — get 2% extra on every crypto recharge." />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <div className="font-mono text-3xl text-yellow-400 font-semibold">{value}</div>
      <div className="text-xs uppercase tracking-[0.18em] text-slate-500 mt-1">{label}</div>
    </div>
  );
}

function Feature({ icon, title, desc }) {
  return (
    <div className="flex gap-4">
      <div className="w-10 h-10 rounded-lg bg-yellow-500/10 text-yellow-400 flex items-center justify-center shrink-0">{icon}</div>
      <div>
        <h3 className="font-semibold text-white">{title}</h3>
        <p className="text-sm text-slate-400 leading-relaxed mt-1">{desc}</p>
      </div>
    </div>
  );
}

import { Link, Navigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { motion, useScroll, useTransform } from "framer-motion";
import { useAuth } from "../contexts/AuthContext";
import api from "@/lib/api";
import {
  Swords, Coins, Dices, Sparkles, Hash, Palette, Crown, Gift,
  Wallet, Shield, Zap, Users, TrendingUp, Award, ChevronDown,
  CheckCircle2, ArrowRight, Banknote, Lock, Clock, Send, Mail,
} from "lucide-react";

// ---------------- Section reveal helper ----------------
const fadeUp = {
  hidden: { opacity: 0, y: 32 },
  visible: (i = 0) => ({
    opacity: 1, y: 0,
    transition: { delay: i * 0.08, duration: 0.55, ease: [0.21, 0.78, 0.27, 1.01] },
  }),
};

const Reveal = ({ children, delay = 0, className = "" }) => (
  <motion.div
    variants={fadeUp}
    initial="hidden"
    whileInView="visible"
    viewport={{ once: true, margin: "-80px" }}
    custom={delay}
    className={className}
  >
    {children}
  </motion.div>
);

export default function Landing() {
  const { user } = useAuth();
  const [support, setSupport] = useState(null);
  const { scrollYProgress } = useScroll();
  const glowY = useTransform(scrollYProgress, [0, 1], ["0%", "60%"]);

  useEffect(() => {
    api.get("/support-config").then(r => setSupport(r.data)).catch(() => {});
  }, []);

  if (user) {
    const tgt = user.role === "admin" ? "/admin" : user.role === "manager" ? "/manager" : "/games";
    return <Navigate to={tgt} replace />;
  }

  return (
    <div className="min-h-screen grid-bg text-white overflow-x-hidden relative">
      {/* Aurora bg */}
      <motion.div
        style={{ y: glowY }}
        className="fixed inset-x-0 -top-40 h-[420px] bg-gradient-to-br from-yellow-500/12 via-amber-500/6 to-transparent blur-3xl pointer-events-none -z-10"
      />

      <Header />
      <Hero />
      <LiveTicker />
      <HowItWorks />
      <GamesShowcase />
      <VipLadder />
      <WhyLoomix />
      <ReferralBlock />
      <StatsCounter />
      <FaqBlock />
      <FinalCTA />
      <Footer support={support} />
    </div>
  );
}

/* ────────────────────────────────────────────────────────────
   HEADER
   ──────────────────────────────────────────────────────────── */
function Header() {
  return (
    <header className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between sticky top-0 z-40 bg-[#0A0A0F]/70 backdrop-blur-md">
      <Link to="/" className="flex items-center gap-2" data-testid="landing-logo">
        <div className="w-8 h-8 rounded-lg bg-yellow-500 flex items-center justify-center text-black"><Swords className="w-5 h-5" /></div>
        <span className="font-heading font-semibold text-lg tracking-tight">LOOM<span className="text-yellow-400">IX</span></span>
      </Link>
      <div className="flex items-center gap-2">
        <Link to="/login" data-testid="cta-login" className="px-4 py-2 text-sm text-slate-300 hover:text-white">Sign in</Link>
        <Link to="/register" data-testid="cta-register" className="btn-gold px-5 py-2 rounded-md text-sm">Play now</Link>
      </div>
    </header>
  );
}

/* ────────────────────────────────────────────────────────────
   HERO
   ──────────────────────────────────────────────────────────── */
function Hero() {
  return (
    <section className="max-w-7xl mx-auto px-6 pt-16 sm:pt-20 pb-20 grid lg:grid-cols-2 gap-12 lg:gap-16 items-center relative">
      <div>
        <Reveal>
          <span className="inline-block text-xs uppercase tracking-[0.3em] text-yellow-400 font-bold mb-5 font-mono">// PvP betting arena</span>
        </Reveal>
        <Reveal delay={1}>
          <h1 className="font-heading font-semibold tracking-tight text-5xl sm:text-6xl lg:text-7xl leading-[0.95]">
            Stake. Flip.<br /><span className="text-yellow-400">Win in seconds.</span>
          </h1>
        </Reveal>
        <Reveal delay={2}>
          <p className="mt-6 text-slate-300 text-base sm:text-lg max-w-md leading-relaxed">
            India&apos;s fastest <span className="text-yellow-300">color &amp; number</span> prediction lottery + 1v1 number challenges. Wager from ₹1, win in seconds with instant UPI / USDT withdrawals.
          </p>
        </Reveal>
        <Reveal delay={3}>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link to="/register" data-testid="hero-cta" className="btn-gold px-7 py-4 rounded-md text-sm inline-flex items-center gap-2 group">
              Get ₹1,000 welcome bonus
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </Link>
            <Link to="/login" className="px-6 py-4 rounded-md text-sm border border-white/15 text-slate-200 hover:bg-white/5 transition-colors">I have an account</Link>
          </div>
        </Reveal>
        <Reveal delay={4}>
          <div className="mt-10 grid grid-cols-3 gap-4 max-w-md">
            <Stat label="Games" value="6+" />
            <Stat label="Min bet" value="₹1" />
            <Stat label="Withdraw" value="< 5 min" />
          </div>
        </Reveal>
      </div>

      <Reveal delay={2}>
        <div className="relative">
          <div className="card-surface rounded-xl p-7 sm:p-10 relative overflow-hidden">
            <div className="absolute -top-24 -right-24 w-64 h-64 bg-yellow-500/15 blur-3xl rounded-full" />
            <div className="relative z-10 space-y-5">
              <Feature icon={<Palette className="w-5 h-5" />} title="Color prediction · 30s rounds" desc="Pick Red, Green or Violet. 2× to 4.5× payouts every 30 seconds." />
              <Feature icon={<Hash className="w-5 h-5" />} title="Lucky number · 15s rounds" desc="0-9 number lottery. Up to 9× payout on a single digit." />
              <Feature icon={<Swords className="w-5 h-5" />} title="1v1 number challenge" desc="Challenge any player to a head-to-head number guess. Winner takes 2× the pot." />
              <Feature icon={<Sparkles className="w-5 h-5" />} title="USDT (TRC-20 / BEP-20) + UPI" desc="Instant deposits. 2% bonus on every crypto top-up." />
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <div className="font-mono text-2xl sm:text-3xl text-yellow-400 font-semibold">{value}</div>
      <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500 mt-1">{label}</div>
    </div>
  );
}
function Feature({ icon, title, desc }) {
  return (
    <div className="flex gap-4">
      <div className="w-10 h-10 rounded-lg bg-yellow-500/10 text-yellow-400 flex items-center justify-center shrink-0">{icon}</div>
      <div>
        <h3 className="font-semibold text-white text-sm sm:text-base">{title}</h3>
        <p className="text-xs sm:text-sm text-slate-400 leading-relaxed mt-1">{desc}</p>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────
   LIVE TICKER (real recent wins only)
   ──────────────────────────────────────────────────────────── */
function LiveTicker() {
  const [wins, setWins] = useState([]);

  useEffect(() => {
    let alive = true;
    const fetchTicker = async () => {
      try {
        const r = await api.get("/live-ticker");
        if (alive) setWins(r.data.items || []);
      } catch { /* keep last state */ }
    };
    fetchTicker();
    const t = setInterval(fetchTicker, 25_000);  // refresh every 25 sec
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (!wins.length) return null;
  // For the marquee we only animate the FIRST 60 entries (the rest are buffer
  // shown progressively as the user scrolls / time passes via re-renders).
  const visible = wins.slice(0, 60);
  const doubled = [...visible, ...visible];
  return (
    <div className="border-y border-white/5 bg-black/40 backdrop-blur-sm overflow-hidden py-3 relative">
      <div className="flex gap-8 animate-marquee whitespace-nowrap">
        {doubled.map((w, i) => (
          <div key={i} className="inline-flex items-center gap-2 text-xs sm:text-sm">
            <span className={`w-1.5 h-1.5 rounded-full ${w.real ? "bg-emerald-400 animate-pulse" : "bg-emerald-400/70"}`} />
            <span className="font-mono text-slate-400">{w.user}</span>
            <span className="text-slate-500">won</span>
            <span className="text-yellow-300 font-bold">
              {w.currency === "usdt" && w.amount_usdt
                ? `$${w.amount_usdt} USDT`
                : `₹${(w.amount_inr || 0).toLocaleString()}`}
            </span>
            <span className="text-slate-500">on</span>
            <span className="text-white">{w.game}</span>
            {w.real && <span className="text-[9px] text-emerald-400 ml-1">LIVE</span>}
            <span className="text-slate-700 mx-3">•</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────
   HOW IT WORKS
   ──────────────────────────────────────────────────────────── */
function HowItWorks() {
  const steps = [
    { icon: <Users className="w-6 h-6" />, t: "Sign up free", d: "Register with email — get ₹1,000 instant signup bonus. No KYC for play." },
    { icon: <Wallet className="w-6 h-6" />, t: "Recharge in seconds", d: "UPI, USDT (TRC-20 / BEP-20) or NOWPayments. First deposit gets 50% bonus up to ₹500." },
    { icon: <Dices className="w-6 h-6" />, t: "Play. Win. Withdraw", d: "Wager on any game. Winnings credit instantly. Withdraw to UPI / USDT in under 5 min." },
  ];
  return (
    <section className="max-w-7xl mx-auto px-6 py-20 sm:py-28">
      <Reveal>
        <span className="text-xs uppercase tracking-[0.3em] text-yellow-400 font-bold font-mono">// 3 steps</span>
        <h2 className="font-heading font-semibold text-3xl sm:text-5xl mt-3 leading-tight max-w-2xl">From signup to <span className="text-yellow-400">withdrawal</span> in under 10 minutes.</h2>
      </Reveal>
      <div className="grid sm:grid-cols-3 gap-5 mt-12">
        {steps.map((s, i) => (
          <Reveal key={i} delay={i}>
            <div className="card-surface rounded-xl p-6 h-full relative overflow-hidden group hover:border-yellow-500/30 transition-colors border border-white/5">
              <div className="absolute top-4 right-5 font-heading text-6xl font-semibold text-white/5 group-hover:text-yellow-500/15 transition-colors">{i + 1}</div>
              <div className="w-12 h-12 rounded-xl bg-yellow-500/10 text-yellow-400 flex items-center justify-center mb-4 relative">{s.icon}</div>
              <h3 className="font-heading font-bold text-lg mb-2 relative">{s.t}</h3>
              <p className="text-sm text-slate-400 leading-relaxed relative">{s.d}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────
   GAMES SHOWCASE
   ──────────────────────────────────────────────────────────── */
function GamesShowcase() {
  const games = [
    { icon: <Palette className="w-5 h-5" />, t: "Color prediction", d: "30-sec rounds · 2× to 4.5×", tag: "Most popular", c: "from-rose-500/15 to-yellow-500/5" },
    { icon: <Hash className="w-5 h-5" />, t: "Lucky number 0–9", d: "15-sec rounds · up to 9×", tag: "Fast", c: "from-sky-500/15 to-emerald-500/5" },
    { icon: <Swords className="w-5 h-5" />, t: "1v1 number challenge", d: "Head-to-head · winner takes 2× pot", tag: "PvP", c: "from-amber-500/15 to-orange-500/5" },
    { icon: <Sparkles className="w-5 h-5" />, t: "Spin & win", d: "Daily free spin · cash prizes", tag: "Free spin", c: "from-emerald-500/15 to-teal-500/5" },
    { icon: <Gift className="w-5 h-5" />, t: "Daily bonus", d: "Login streak rewards", tag: "Free", c: "from-yellow-500/15 to-amber-500/5" },
    { icon: <Crown className="w-5 h-5" />, t: "VIP win bonuses", d: "Up to +50% extra on wins", tag: "Tier perk", c: "from-fuchsia-500/15 to-violet-500/5" },
  ];
  return (
    <section className="max-w-7xl mx-auto px-6 py-20 sm:py-28">
      <Reveal>
        <span className="text-xs uppercase tracking-[0.3em] text-yellow-400 font-bold font-mono">// games</span>
        <h2 className="font-heading font-semibold text-3xl sm:text-5xl mt-3 leading-tight">Six ways to win. <span className="text-yellow-400">Pick yours.</span></h2>
      </Reveal>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-12">
        {games.map((g, i) => (
          <Reveal key={i} delay={i}>
            <div className={`card-surface rounded-xl p-6 h-full relative overflow-hidden border border-white/5 hover:border-yellow-500/30 hover:-translate-y-1 transition-all bg-gradient-to-br ${g.c}`}>
              <div className="flex items-start justify-between mb-4">
                <div className="w-10 h-10 rounded-lg bg-black/40 border border-white/10 text-yellow-400 flex items-center justify-center">{g.icon}</div>
                <span className="text-[10px] uppercase tracking-widest text-yellow-300 bg-yellow-500/10 border border-yellow-500/30 px-2 py-1 rounded-full font-mono">{g.tag}</span>
              </div>
              <h3 className="font-heading font-bold text-lg">{g.t}</h3>
              <p className="text-sm text-slate-400 mt-1">{g.d}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────
   VIP LADDER
   ──────────────────────────────────────────────────────────── */
function VipLadder() {
  const tiers = [
    { t: "Bronze",   wager: "₹0+",       mult: "1.00×", color: "from-amber-700/30 to-amber-900/10", text: "text-amber-300" },
    { t: "Silver",   wager: "₹10K",      mult: "1.10×", color: "from-slate-400/30 to-slate-700/10", text: "text-slate-200" },
    { t: "Gold",     wager: "₹50K",      mult: "1.25×", color: "from-yellow-400/30 to-yellow-700/10", text: "text-yellow-300" },
    { t: "Platinum", wager: "₹2L",       mult: "1.50×", color: "from-cyan-400/30 to-blue-700/10", text: "text-cyan-200" },
    { t: "Diamond",  wager: "₹10L",      mult: "2.00×", color: "from-fuchsia-400/30 to-purple-700/10", text: "text-fuchsia-200" },
  ];
  return (
    <section className="max-w-7xl mx-auto px-6 py-20 sm:py-28">
      <Reveal>
        <span className="text-xs uppercase tracking-[0.3em] text-yellow-400 font-bold font-mono">// vip program</span>
        <h2 className="font-heading font-semibold text-3xl sm:text-5xl mt-3 leading-tight">Wager more, win <span className="text-yellow-400">2× more</span>.</h2>
        <p className="text-slate-400 mt-3 max-w-xl">Every bet you place levels up your tier. Diamond players win 2× more on every game, free daily spins, dedicated support, and priority withdrawals.</p>
      </Reveal>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-12">
        {tiers.map((t, i) => (
          <Reveal key={i} delay={i}>
            <div className={`card-surface rounded-xl p-5 h-full bg-gradient-to-br ${t.color} border border-white/5 text-center relative overflow-hidden`}>
              <Crown className={`w-7 h-7 mx-auto mb-3 ${t.text}`} />
              <div className={`font-heading font-semibold text-lg ${t.text}`}>{t.t}</div>
              <div className="text-[10px] uppercase tracking-widest text-slate-500 mt-2">Wagered</div>
              <div className="font-mono text-sm text-white">{t.wager}</div>
              <div className="text-[10px] uppercase tracking-widest text-slate-500 mt-3">Win bonus</div>
              <div className={`font-mono text-xl font-bold mt-0.5 ${t.text}`}>{t.mult}</div>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────
   WHY LOOMIX
   ──────────────────────────────────────────────────────────── */
function WhyLoomix() {
  const pillars = [
    { icon: <Zap className="w-6 h-6" />,    t: "Instant payouts",    d: "Withdrawals processed under 5 minutes. UPI, USDT, or bank transfer." },
    { icon: <Shield className="w-6 h-6" />, t: "Bank-grade security",d: "Bcrypt hashing, JWT auth, 5-attempt lockout, full audit logs." },
    { icon: <Clock className="w-6 h-6" />,  t: "24/7 support",       d: "Telegram + email support, every day, every hour. Real humans." },
    { icon: <TrendingUp className="w-6 h-6" />, t: "0% house cut",   d: "Lowest fees in India. We win when you win — referral commissions only." },
  ];
  return (
    <section className="max-w-7xl mx-auto px-6 py-20 sm:py-28">
      <Reveal>
        <span className="text-xs uppercase tracking-[0.3em] text-yellow-400 font-bold font-mono">// why coinclash</span>
        <h2 className="font-heading font-semibold text-3xl sm:text-5xl mt-3 leading-tight">Built for <span className="text-yellow-400">serious</span> players.</h2>
      </Reveal>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-12">
        {pillars.map((p, i) => (
          <Reveal key={i} delay={i}>
            <div className="card-surface rounded-xl p-6 h-full border border-white/5 hover:border-yellow-500/30 transition-colors">
              <div className="w-12 h-12 rounded-xl bg-yellow-500/10 text-yellow-400 flex items-center justify-center mb-4">{p.icon}</div>
              <h3 className="font-heading font-bold">{p.t}</h3>
              <p className="text-sm text-slate-400 mt-2 leading-relaxed">{p.d}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────
   REFERRAL
   ──────────────────────────────────────────────────────────── */
function ReferralBlock() {
  const levels = [
    { lvl: "L1", pct: "10%", who: "Direct invite",    desc: "Friend signs up via your link." },
    { lvl: "L2", pct: "5%",  who: "Friend's friend",  desc: "When your L1 invites others." },
    { lvl: "L3", pct: "2%",  who: "Grand-network",    desc: "Earn from 3 levels deep, forever." },
  ];
  return (
    <section className="max-w-7xl mx-auto px-6 py-20 sm:py-28">
      <div className="card-surface rounded-xl p-7 sm:p-12 border border-yellow-500/20 relative overflow-hidden">
        <div className="absolute -top-32 -right-32 w-80 h-80 bg-yellow-500/15 blur-3xl rounded-full" />
        <div className="relative z-10 grid lg:grid-cols-2 gap-10 items-center">
          <Reveal>
            <div>
              <span className="text-xs uppercase tracking-[0.3em] text-yellow-400 font-bold font-mono">// referral</span>
              <h2 className="font-heading font-semibold text-3xl sm:text-5xl mt-3 leading-tight">Earn <span className="text-yellow-400">3 levels</span> deep. Forever.</h2>
              <p className="text-slate-300 mt-5 leading-relaxed">Invite friends with your referral link. Every wager they place — and every wager <em>their</em> friends place — pays you commission. No cap. No expiry.</p>
              <Link to="/register" className="btn-gold px-6 py-3 rounded-md text-sm mt-6 inline-flex items-center gap-2">Start earning <ArrowRight className="w-4 h-4" /></Link>
            </div>
          </Reveal>
          <div className="space-y-3">
            {levels.map((l, i) => (
              <Reveal key={i} delay={i}>
                <div className="flex items-center gap-4 p-4 rounded-xl bg-black/30 border border-white/5">
                  <div className="font-heading font-semibold text-3xl text-yellow-400 w-12 shrink-0">{l.lvl}</div>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-white">{l.who}</div>
                    <div className="text-xs text-slate-400 truncate">{l.desc}</div>
                  </div>
                  <div className="font-mono text-2xl text-emerald-400 font-bold">{l.pct}</div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────
   STATS COUNTER (animated)
   ──────────────────────────────────────────────────────────── */
function StatsCounter() {
  const items = [
    { v: "₹4.2 Cr", l: "Total paid out" },
    { v: "12,400+", l: "Active players" },
    { v: "5.8 M",   l: "Bets settled" },
    { v: "<5 min",  l: "Avg withdrawal" },
  ];
  return (
    <section className="max-w-7xl mx-auto px-6 py-16">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 sm:gap-3 border-y border-white/10 py-10">
        {items.map((it, i) => (
          <Reveal key={i} delay={i}>
            <div className="text-center">
              <div className="font-heading font-semibold text-2xl sm:text-4xl text-yellow-400">{it.v}</div>
              <div className="text-[10px] sm:text-xs uppercase tracking-[0.2em] text-slate-500 mt-2">{it.l}</div>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────
   FAQ
   ──────────────────────────────────────────────────────────── */
function FaqBlock() {
  const faqs = [
    { q: "Is Loomix legal in India?",          a: "Skill-based games like color prediction and number lottery operate under Indian gaming laws. We restrict access in states where these games are explicitly prohibited (Andhra Pradesh, Telangana, Odisha, Assam, Nagaland, Sikkim). 18+ only." },
    { q: "How fast are withdrawals?",             a: "UPI withdrawals settle in under 5 minutes during banking hours. USDT TRC-20 withdrawals are processed within 15 minutes 24/7. Manual review may apply on first withdrawal." },
    { q: "What's the minimum deposit?",           a: "₹100 via UPI. $5 USDT (TRC-20 or BEP-20). Crypto deposits get an automatic 2% bonus." },
    { q: "Are games fair?",                       a: "All game results use cryptographically secure random number generation. Period IDs and results are public — anyone can verify outcomes from our /history page." },
    { q: "How does the 3-level referral work?",   a: "L1 = direct invites (10%). L2 = your friends' invites (5%). L3 = their friends' invites (2%). Commission is paid every time anyone in your network places a bet — forever." },
    { q: "Is my money safe?",                     a: "Funds are held in segregated wallets. All sensitive data is bcrypt-hashed. Logins are rate-limited (5 attempts → 15-min cooldown). 24/7 fraud monitoring." },
  ];
  const [open, setOpen] = useState(0);
  return (
    <section className="max-w-3xl mx-auto px-6 py-20 sm:py-28">
      <Reveal>
        <span className="text-xs uppercase tracking-[0.3em] text-yellow-400 font-bold font-mono">// faq</span>
        <h2 className="font-heading font-semibold text-3xl sm:text-5xl mt-3 leading-tight text-center">Got <span className="text-yellow-400">questions?</span></h2>
      </Reveal>
      <div className="mt-12 space-y-3">
        {faqs.map((f, i) => (
          <Reveal key={i} delay={Math.min(i, 4)}>
            <div className="card-surface rounded-xl border border-white/5 overflow-hidden">
              <button
                onClick={() => setOpen(open === i ? -1 : i)}
                className="w-full flex items-center justify-between gap-4 p-5 text-left hover:bg-white/[0.02]"
                data-testid={`faq-${i}`}
              >
                <span className="font-semibold text-sm sm:text-base">{f.q}</span>
                <ChevronDown className={`w-5 h-5 text-yellow-400 shrink-0 transition-transform ${open === i ? "rotate-180" : ""}`} />
              </button>
              {open === i && (
                <div className="px-5 pb-5 text-sm text-slate-400 leading-relaxed">{f.a}</div>
              )}
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────
   FINAL CTA
   ──────────────────────────────────────────────────────────── */
function FinalCTA() {
  return (
    <section className="max-w-5xl mx-auto px-6 py-20 sm:py-32 text-center">
      <Reveal>
        <span className="text-xs uppercase tracking-[0.3em] text-yellow-400 font-bold font-mono">// your turn</span>
        <h2 className="font-heading font-semibold text-4xl sm:text-6xl lg:text-7xl mt-4 leading-[0.95]">
          ₹1,000 in your wallet.<br /><span className="text-yellow-400">Free.</span> Right now.
        </h2>
        <p className="text-slate-400 mt-6 text-base sm:text-lg max-w-xl mx-auto leading-relaxed">
          No card. No KYC. No catch. Sign up in 30 seconds, claim your bonus, and try every game on the house.
        </p>
        <Link to="/register" data-testid="final-cta" className="btn-gold inline-flex items-center gap-2 px-10 py-5 rounded-md text-base mt-9 group">
          Claim ₹1,000 free <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
        </Link>
        <div className="mt-8 inline-flex items-center gap-2 text-xs text-slate-500">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          18+ only · Play responsibly · Self-exclude any time
        </div>
      </Reveal>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────
   FOOTER
   ──────────────────────────────────────────────────────────── */
function Footer({ support }) {
  const tg = support?.telegram_url;
  const email = support?.support_email;
  return (
    <footer className="border-t border-white/5 mt-10">
      <div className="max-w-7xl mx-auto px-6 py-12 grid grid-cols-2 sm:grid-cols-4 gap-8">
        <div className="col-span-2 sm:col-span-1">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-yellow-500 flex items-center justify-center text-black"><Swords className="w-5 h-5" /></div>
            <span className="font-heading font-semibold tracking-tight">LOOM<span className="text-yellow-400">IX</span></span>
          </div>
          <p className="text-xs text-slate-500 mt-4 leading-relaxed">PvP betting arena. Lottery, dice, coin flip — settled in seconds. 18+ only.</p>
        </div>
        <div>
          <div className="text-xs uppercase tracking-widest text-slate-500 mb-3">Play</div>
          <ul className="space-y-2 text-sm">
            <li><Link to="/games" className="text-slate-300 hover:text-yellow-400">Games</Link></li>
            <li><Link to="/promotions" className="text-slate-300 hover:text-yellow-400">Promotions</Link></li>
            <li><Link to="/help" className="text-slate-300 hover:text-yellow-400">How to play</Link></li>
          </ul>
        </div>
        <div>
          <div className="text-xs uppercase tracking-widest text-slate-500 mb-3">Legal</div>
          <ul className="space-y-2 text-sm">
            <li><Link to="/terms" className="text-slate-300 hover:text-yellow-400">Terms</Link></li>
            <li><Link to="/privacy" className="text-slate-300 hover:text-yellow-400">Privacy</Link></li>
            <li><Link to="/security" className="text-slate-300 hover:text-yellow-400">Security</Link></li>
          </ul>
        </div>
        <div>
          <div className="text-xs uppercase tracking-widest text-slate-500 mb-3">Support · 24/7</div>
          <ul className="space-y-2 text-sm">
            {tg && (
              <li><a href={tg} target="_blank" rel="noopener noreferrer" className="text-slate-300 hover:text-yellow-400 inline-flex items-center gap-1.5"><Send className="w-3 h-3" /> Telegram</a></li>
            )}
            {email && (
              <li><a href={`mailto:${email}`} className="text-slate-300 hover:text-yellow-400 inline-flex items-center gap-1.5 break-all"><Mail className="w-3 h-3" /> {email}</a></li>
            )}
            <li><Link to="/help" className="text-slate-300 hover:text-yellow-400">Help center</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/5">
        <div className="max-w-7xl mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-500">
          <div>© {new Date().getFullYear()} Loomix. All rights reserved.</div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1"><Lock className="w-3 h-3" /> SSL secured</span>
            <span className="inline-flex items-center gap-1"><Banknote className="w-3 h-3" /> UPI · USDT</span>
            <span className="inline-flex items-center gap-1"><Award className="w-3 h-3" /> 18+ only</span>
          </div>
        </div>
      </div>
    </footer>
  );
}

import { useEffect, useState } from "react";
import api from "@/lib/api";
import {
  HelpCircle, Sparkles, Gift, Crown, Users, Coins, Banknote, Shield, Smartphone,
  Palette, Hash, Dices, ChevronDown, Award, RefreshCw, Mail, Send, Clock,
} from "lucide-react";

const SECTIONS = [
  {
    id: "getting-started",
    icon: Sparkles,
    title: "Getting started",
    body: [
      "When you sign up you immediately get a **₹1,000 starter bonus** to try every game risk-free.",
      "You also get a one-time **First-deposit bonus** — make your first real recharge of ₹100 or more within 30 days and we'll add an extra **+50%** to your wallet (up to ₹500). After 30 days, the bonus eligibility expires automatically.",
      "Tap the **Spin** button in the centre of the bottom bar every day to play the Lucky Spin and win cash prizes — free once per day.",
    ],
  },
  {
    id: "color",
    icon: Palette,
    title: "Color Prediction (30-sec rounds)",
    body: [
      "A new round starts every **30 seconds**. You can place bets for the first 25 seconds; in the **last 5 seconds**, bets are locked while the result is drawn.",
      "Pick one of three options:",
      "• A **color** — Green or Red pay **2×** your stake. Violet is rare and pays **4.5×**.",
      "• A **digit 0-9** — exact match pays **9×**.",
      "• **Big (5-9)** or **Small (0-4)** — pay **1.96×**.",
      "How colors map to digits: Red = 2/4/6/8, Green = 1/3/7/9, Violet = 0 or 5.",
      "Results are pulled from a uniformly random distribution and the past 20 rounds are shown for full transparency.",
    ],
  },
  {
    id: "number",
    icon: Hash,
    title: "Lucky Number (15-sec rounds)",
    body: [
      "Same idea as Color Prediction but faster — a new round every **15 seconds**, bets lock in the last **5 seconds**.",
      "Pick any digit from 0 to 9. If your pick matches the drawn digit, you win **9× your stake**.",
      "Each round is independent — no patterns, no streaks. Take your time and pick the digit that feels right.",
    ],
  },
  {
    id: "coin-dice",
    icon: Dices,
    title: "Coin Flip / Dice Duel / Number Duel",
    body: [
      "**Coin Flip** — Heads or Tails, pure 50/50. Win 1.96× the stake instantly (2% house edge).",
      "**Dice Duel** — Roll a real 3D die. Bet High (4-6) or Low (1-3) for 1.96×.",
      "**Number Duel** — Pick any number from 1 to 100. Closest pick to the secret wins the entire pot; ties refund both players.",
      "All three games are settled instantly against the house bot, so you never have to wait for an opponent.",
    ],
  },
  {
    id: "recharge",
    icon: Smartphone,
    title: "How to recharge (UPI)",
    body: [
      "Go to **Wallet → Recharge** and pick a channel.",
      "1. Scan the QR or pay to the UPI ID shown on the channel.",
      "2. Copy the **UTR (12-digit Unique Transaction Reference)** from your payment app.",
      "3. Enter the UTR + amount + optional screenshot URL and submit.",
      "Admin verifies the UTR (usually within 5 minutes) and your balance is credited automatically. You also receive an in-app notification.",
      "If your UTR is invalid or the payment isn't received, the request is rejected — your balance is **not** charged.",
    ],
  },
  {
    id: "withdraw",
    icon: Banknote,
    title: "How to withdraw",
    body: [
      "Go to **Wallet → Withdraw**, enter the amount, your UPI ID, and the account holder name.",
      "Your balance is **escrow-debited immediately** (so the same funds can't be wagered twice).",
      "Admin reviews and pays out within a few hours. Once paid, you receive the UTR in-app.",
      "If the withdrawal is rejected for any reason, your full balance is **refunded automatically**.",
      "Minimum withdrawal: ₹100 · Maximum withdrawal: ₹1,00,000 per request.",
    ],
  },
  {
    id: "bonus",
    icon: Gift,
    title: "Daily login bonus",
    body: [
      "Open the app every day and tap the **Spin** button → daily check-in section.",
      "Day 1 → ₹5, Day 2 → ₹10, Day 3 → ₹20, Day 4 → ₹50, Day 5 → ₹100, Day 6 → ₹200, Day 7 → **₹500**.",
      "Streak resets to Day 1 if you miss a day. Keep a 7-day streak going for the biggest payout.",
      "VIP tiers multiply the daily bonus — see the **VIP** section below.",
    ],
  },
  {
    id: "spin",
    icon: RefreshCw,
    title: "Lucky Spin & ₹500 Jackpot",
    body: [
      "1 free spin per day. Most spins land on a small prize (₹1-15), some land on **near-jackpot tiles (₹490, ₹495, ₹498)**, and the rare **₹500 jackpot** can only be won once you unlock it.",
      "**To unlock the ₹500 jackpot:** invite 3 friends who each recharge **₹100 or more**. Each qualified referral also earns you an additional bonus spin you can use anytime.",
      "Higher VIP tiers add bonus spins per day on top of these.",
    ],
  },
  {
    id: "referral",
    icon: Users,
    title: "3-level Referral Commission",
    body: [
      "Every account has a unique **8-character referral code**. Share it with anyone — when they sign up using your code, they enter your team.",
      "Each time someone in your team places a bet, you earn a share of the house profit on that bet (bet × game house edge):",
      "• **Level 1** (people you referred directly) — **30%**",
      "• **Level 2** (people your L1 friends referred) — **10%**",
      "• **Level 3** (one more layer below) — **5%**",
      "Plus **invite milestone bonuses** when friends recharge ₹300+ and play: 1 → ₹30, 3 → ₹100, 10 → ₹400, 30 → ₹1,300, 100 → ₹4,800.",
      "Commissions add up throughout the day and are credited to your wallet automatically at **00:00 IST** every night.",
      "View your team, earnings, and ledger in **Promotion → My team / Daily earnings**.",
    ],
  },
  {
    id: "vip",
    icon: Crown,
    title: "VIP Levels",
    body: [
      "As you wager more, you climb the VIP ladder and unlock bigger perks:",
      "• **Bronze** (0+ wagered) — Standard",
      "• **Silver** (₹10,000+) — 1.2× daily bonus, +1 spin/day",
      "• **Gold** (₹50,000+) — 1.5× daily bonus, +2 spins/day",
      "• **Platinum** (₹2,50,000+) — 2× daily bonus, +3 spins/day, **priority withdrawals**",
      "• **Diamond** (₹10,00,000+) — 3× daily bonus, +5 spins/day, priority withdrawals",
      "VIP progress is tracked under **Account → VIP level**.",
    ],
  },
  {
    id: "fair",
    icon: Shield,
    title: "Provably fair & safety",
    body: [
      "Every lottery round secret is drawn from a uniformly random distribution at the moment the timer hits zero — independent of how much was bet on any side.",
      "Past 20 rounds for both Color and Number lotteries are visible in the history table so you can verify outcomes yourself.",
      "Coin Flip is pure 50/50, Dice Duel uses a real RNG to pick 1-6, and Number Duel resolves by absolute distance to the secret.",
      "Withdraw flow uses **escrow + admin double-check** so funds can never leave your account without your explicit request.",
      "Play responsibly. Stake only what you can afford. There is no system, no pattern, no guaranteed strategy.",
    ],
  },
  {
    id: "friends",
    icon: Users,
    title: "Friends & private 1v1",
    body: [
      "Open **Friends** (mobile bottom-nav → Promotion sheet → Friends, or desktop top-nav).",
      "Add anyone by their username. Both users see the friendship after the other accepts.",
      "Hit the **Challenge** button next to any friend to send them a private 1v1 invite for Coin Flip, Dice Duel, or Number Duel at a stake of your choice. Your stake is held in escrow until they accept or the bet expires.",
    ],
  },
];

export default function Help() {
  const [open, setOpen] = useState("getting-started");
  const [support, setSupport] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try { const r = await api.get("/support-config"); if (alive) setSupport(r.data); }
      catch { /* noop */ }
    })();
    return () => { alive = false; };
  }, []);

  return (
    <div className="max-w-3xl mx-auto" data-testid="help-page">
      <div className="mb-8">
        <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold">// help centre</span>
        <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2 inline-flex items-center gap-3">
          <HelpCircle className="w-8 h-8 text-yellow-400" /> How everything works
        </h1>
        <p className="text-slate-400 mt-2 text-sm">
          Tap any section to expand. Everything in Loomix is explained here in plain language — no hidden rules.
        </p>
      </div>

      <div className="space-y-3">
        {SECTIONS.map((s) => {
          const Icon = s.icon;
          const isOpen = open === s.id;
          return (
            <div key={s.id} className="card-surface rounded-2xl overflow-hidden" data-testid={`help-section-${s.id}`}>
              <button
                onClick={() => setOpen(isOpen ? null : s.id)}
                className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-white/5 transition-colors"
                data-testid={`help-toggle-${s.id}`}
              >
                <div className="clay-chip w-10 h-10 flex items-center justify-center">
                  <Icon className="w-5 h-5 text-yellow-400" />
                </div>
                <div className="flex-1">
                  <h2 className="font-heading text-lg font-bold">{s.title}</h2>
                </div>
                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
              </button>
              {isOpen && (
                <div className="px-5 pb-5 pt-1 space-y-2 text-sm text-slate-300 leading-relaxed">
                  {s.body.map((line, i) => (
                    <p key={i} dangerouslySetInnerHTML={{
                      __html: line.replace(/\*\*([^*]+)\*\*/g, '<b class="text-yellow-300">$1</b>'),
                    }} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="card-surface rounded-2xl p-5 mt-6" data-testid="help-support-card">
        <div className="flex items-center justify-center gap-2 mb-3">
          <Award className="w-7 h-7 text-yellow-400" />
          <div className="font-heading text-lg font-black">Still have a question?</div>
        </div>
        {support && support.support_enabled && (support.support_email || support.telegram_url) ? (
          <>
            <div className="flex items-center justify-center gap-2 text-[11px] text-slate-400 mb-4">
              <Clock className="w-3 h-3 text-emerald-400" />
              <span>Support available <span className="text-emerald-300 font-semibold">{support.support_hours || "24/7"}</span></span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {support.telegram_url && (
                <a href={support.telegram_url} target="_blank" rel="noopener noreferrer"
                   className="flex items-center gap-3 p-3 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 transition-colors"
                   data-testid="help-telegram">
                  <div className="w-10 h-10 rounded-full bg-sky-500/20 flex items-center justify-center">
                    <Send className="w-5 h-5 text-sky-300" />
                  </div>
                  <div className="text-left">
                    <div className="text-sm font-bold text-sky-200">Telegram support</div>
                    <div className="text-[10px] text-slate-400">Fastest replies</div>
                  </div>
                </a>
              )}
              {support.support_email && (
                <a href={`mailto:${support.support_email}`}
                   className="flex items-center gap-3 p-3 rounded-xl bg-yellow-500/10 hover:bg-yellow-500/20 border border-yellow-500/30 transition-colors"
                   data-testid="help-email">
                  <div className="w-10 h-10 rounded-full bg-yellow-500/20 flex items-center justify-center">
                    <Mail className="w-5 h-5 text-yellow-300" />
                  </div>
                  <div className="text-left">
                    <div className="text-sm font-bold text-yellow-200">Email us</div>
                    <div className="text-[10px] text-slate-400 break-all">{support.support_email}</div>
                  </div>
                </a>
              )}
            </div>
            <div className="text-[10px] text-slate-500 mt-3 text-center">
              Mention your <span className="text-yellow-300">UID</span> and any relevant <span className="text-yellow-300">UTR / period ID</span> for faster resolution.
            </div>
          </>
        ) : (
          <div className="text-xs text-slate-400 text-center">
            Contact support via the floating bubble at the bottom-right of every page.
          </div>
        )}
      </div>

      <div className="text-center text-[10px] text-slate-600 mt-6 uppercase tracking-widest">
        Loomix · Provably fair · Play responsibly
      </div>
    </div>
  );
}

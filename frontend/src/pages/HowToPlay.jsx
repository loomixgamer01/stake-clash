import { Link } from "react-router-dom";
import { ArrowLeft, BookOpen, Circle, Dice5, Hash, Coins } from "lucide-react";

export default function HowToPlay() {
  return (
    <div className="max-w-3xl mx-auto pb-12" data-testid="howto-page">
      <Link to="/account" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-yellow-300 mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back
      </Link>
      <div className="mb-6">
        <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// game rules</span>
        <h1 className="font-heading text-3xl sm:text-4xl font-black mt-2 inline-flex items-center gap-3">
          <BookOpen className="w-7 h-7 text-yellow-300" /> How to play
        </h1>
        <p className="text-slate-400 text-sm mt-2">Pick a game and read the rules carefully. Every round is settled instantly using a provably fair RNG.</p>
      </div>

      <Game icon={Circle} title="Color Prediction" badge="30 second round">
        <p>Every 30 seconds the engine reveals a single digit between 0 and 9. Before the lock window closes, place your bet on:</p>
        <ul className="list-disc list-inside text-slate-400 ml-1 space-y-1">
          <li><b className="text-red-300">RED</b> — pays 2× if the digit is odd (1, 3, 5, 7, 9)</li>
          <li><b className="text-emerald-300">GREEN</b> — pays 2× if the digit is even (0, 2, 4, 6, 8)</li>
          <li><b className="text-violet-300">VIOLET</b> — pays 4.5× if the digit is 0 or 5</li>
          <li><b>BIG</b> — pays 2× if the digit is 5–9</li>
          <li><b>SMALL</b> — pays 2× if the digit is 0–4</li>
          <li><b>Exact digit (0–9)</b> — pays up to 9× when you nail the right number</li>
        </ul>
        <p className="text-[11px] text-slate-500 mt-3">Period ID format: <span className="font-mono text-yellow-300">CYYYYMMDDxxxx</span> — sequence resets at 00:00 IST daily.</p>
      </Game>

      <Game icon={Hash} title="Number Prediction" badge="15 second round">
        <p>A faster sibling of Color Prediction with 15-second rounds. You pick a single digit 0–9.</p>
        <ul className="list-disc list-inside text-slate-400 ml-1 space-y-1">
          <li><b>Exact digit</b> — pays 9× if your number matches.</li>
          <li>All other bets lose their stake.</li>
        </ul>
        <p className="text-[11px] text-slate-500 mt-3">Tip: track the live picks ticker to see what other players are choosing.</p>
      </Game>

      <Game icon={Coins} title="Coin Flip (instant)" badge="Quick play">
        <p>Bet on heads or tails. Win 2× your stake instantly if the flip matches.</p>
        <ul className="list-disc list-inside text-slate-400 ml-1 space-y-1">
          <li>Min stake: ₹10 · Max stake: ₹50,000</li>
          <li>Outcome shown via a 3D coin animation. Settled instantly to your wallet.</li>
        </ul>
      </Game>

      <Game icon={Dice5} title="Dice Duel (instant)" badge="Quick play">
        <p>Pick a number 1–6. If the dice lands on your pick you win 6× your stake (minus configured RTP).</p>
        <ul className="list-disc list-inside text-slate-400 ml-1 space-y-1">
          <li>Realistic 3-dimensional rolling animation</li>
          <li>House edge is shown openly in the wallet</li>
        </ul>
      </Game>

      <div className="card-surface rounded-2xl p-5 mt-6">
        <div className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold mb-2">Provably fair</div>
        <p className="text-sm text-slate-300 leading-relaxed">
          Every settled round writes its resulting secret digit (or coin / dice face) into the database alongside the period ID.
          You can verify any historical result via the in-app <b>History</b> page. Bets are locked at the lock window so no one
          — including the platform — can edit a bet after seeing the outcome.
        </p>
      </div>

      <div className="card-surface rounded-2xl p-5 mt-4 border border-red-500/20 bg-red-500/5">
        <div className="text-xs uppercase tracking-[0.25em] text-red-300 font-bold mb-1">Responsible play</div>
        <p className="text-sm text-red-200/80 leading-relaxed">
          Only wager what you can comfortably lose. Strictly 18+. If gaming is affecting your life or
          finances, set a daily limit from your account settings or reach out to support.
        </p>
      </div>
    </div>
  );
}

function Game({ icon: Icon, title, badge, children }) {
  return (
    <div className="card-surface rounded-2xl p-5 mb-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-yellow-500/15 text-yellow-300 flex items-center justify-center">
            <Icon className="w-5 h-5" />
          </div>
          <h2 className="font-heading font-bold text-xl">{title}</h2>
        </div>
        {badge && <span className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">{badge}</span>}
      </div>
      <div className="text-sm text-slate-300 leading-relaxed space-y-2">{children}</div>
    </div>
  );
}

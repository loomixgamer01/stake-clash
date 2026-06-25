import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { Coins, Dices } from "lucide-react";
import { toast } from "sonner";

export default function CreateBet() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [game, setGame] = useState(params.get("game") === "numberguess" ? "numberguess" : "coinflip");
  const [stake, setStake] = useState(Number(params.get("stake")) || 50);
  const [coinChoice, setCoinChoice] = useState("heads");
  const [numChoice, setNumChoice] = useState(50);
  const [invited, setInvited] = useState(params.get("invited") || "");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (stake <= 0) return toast.error("Stake must be positive");
    if (user.coins < stake) return toast.error("Not enough coins");
    setBusy(true);
    try {
      await api.post("/bets", {
        game,
        stake: Number(stake),
        creator_choice: game === "coinflip" ? coinChoice : String(numChoice),
        invited_username: invited.trim() || null,
      });
      await refresh();
      toast.success("Bet created");
      navigate("/lobby");
    } catch (e) {
      toast.error(errorText(e));
    } finally { setBusy(false); }
  };

  return (
    <div className="max-w-2xl mx-auto">
      <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// new bet</span>
      <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2 mb-2">Create</h1>
      <p className="text-slate-400 mb-8 text-sm">Stakes are locked in escrow until the bet settles.</p>

      <form onSubmit={submit} className="card-surface rounded-2xl p-8 space-y-7">
        <div>
          <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Game</div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setGame("coinflip")}
              data-testid="game-coinflip"
              className={`p-5 rounded-xl border text-left transition-all ${
                game === "coinflip" ? "border-yellow-500 bg-yellow-500/5" : "border-white/10 hover:border-white/20"
              }`}
            >
              <Coins className="w-5 h-5 text-yellow-400 mb-2" />
              <div className="font-semibold">Coin flip</div>
              <div className="text-xs text-slate-400 mt-1">Heads or tails. 50/50.</div>
            </button>
            <button
              type="button"
              onClick={() => setGame("numberguess")}
              data-testid="game-numberguess"
              className={`p-5 rounded-xl border text-left transition-all ${
                game === "numberguess" ? "border-yellow-500 bg-yellow-500/5" : "border-white/10 hover:border-white/20"
              }`}
            >
              <Dices className="w-5 h-5 text-yellow-400 mb-2" />
              <div className="font-semibold">Number guess</div>
              <div className="text-xs text-slate-400 mt-1">Closest to secret 1–100 wins.</div>
            </button>
          </div>
        </div>

        {game === "coinflip" && (
          <div>
            <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Your pick</div>
            <div className="grid grid-cols-2 gap-3">
              {["heads", "tails"].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setCoinChoice(s)}
                  data-testid={`pick-${s}`}
                  className={`py-4 rounded-xl border font-semibold capitalize transition-all ${
                    coinChoice === s ? "border-yellow-500 bg-yellow-500/5 text-yellow-300" : "border-white/10 text-slate-300 hover:border-white/20"
                  }`}
                >{s}</button>
              ))}
            </div>
          </div>
        )}

        {game === "numberguess" && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Your number (1-100)</div>
              <div className="font-mono text-2xl text-yellow-400" data-testid="num-display">{numChoice}</div>
            </div>
            <input
              type="range"
              min={1}
              max={100}
              value={numChoice}
              onChange={(e) => setNumChoice(Number(e.target.value))}
              data-testid="num-slider"
              className="w-full accent-yellow-500"
            />
            <input
              type="number"
              min={1}
              max={100}
              value={numChoice}
              onChange={(e) => setNumChoice(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
              data-testid="num-input"
              className="mt-3 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500"
            />
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Stake</div>
            <div className="text-xs font-mono text-slate-500">balance: {user.coins.toLocaleString()}</div>
          </div>
          <input
            type="number"
            min={1}
            value={stake}
            onChange={(e) => setStake(Math.max(0, Number(e.target.value) || 0))}
            data-testid="stake-input"
            className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-lg outline-none focus:border-yellow-500"
          />
          <div className="flex gap-2 mt-3">
            {[10, 50, 100, 500].map((amt) => (
              <button key={amt} type="button" onClick={() => setStake(amt)} className="text-xs font-mono px-3 py-1.5 rounded border border-white/10 text-slate-300 hover:bg-white/5">
                {amt}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Invite a specific user (optional)</div>
          <input
            type="text"
            value={invited}
            onChange={(e) => setInvited(e.target.value)}
            data-testid="invite-input"
            placeholder="username (leave empty for public lobby)"
            className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500"
          />
        </div>

        <button type="submit" disabled={busy} data-testid="create-bet-submit" className="btn-gold w-full py-3.5 rounded-lg text-sm">
          {busy ? "Creating..." : `Lock in ${stake} coins`}
        </button>
      </form>
    </div>
  );
}

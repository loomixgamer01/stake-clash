import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Coins, Dices, Info } from "lucide-react";
import { toast } from "sonner";

export default function CreateBet() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [game, setGame] = useState(params.get("game") === "numberguess" ? "numberguess" : "coinflip");
  const [stake, setStake] = useState(Number(params.get("stake")) || 50);
  const [coinChoice, setCoinChoice] = useState("heads");
  const [invited, setInvited] = useState(params.get("invited") || "");
  const [busy, setBusy] = useState(false);

  const isNumber = game === "numberguess";

  const submit = async (e) => {
    e.preventDefault();
    if (stake <= 0) return toast.error("Stake must be positive");
    if (user.coins < stake) return toast.error("Not enough balance");
    if (isNumber && !invited.trim()) return toast.error("Number Guess requires inviting a specific player");
    setBusy(true);
    try {
      const body = {
        game,
        stake: Number(stake),
        invited_username: invited.trim() || null,
      };
      if (!isNumber) body.creator_choice = coinChoice;
      const { data } = await api.post("/bets", body);
      await refresh();
      if (isNumber) {
        toast.success("Invitation sent — opening arena");
        window.open(`/play/${data.bet.id}`, "_blank");
      } else {
        toast.success("Bet posted to lobby");
      }
      navigate("/lobby");
    } catch (e) {
      toast.error(errorText(e));
    } finally { setBusy(false); }
  };

  return (
    <div className="max-w-2xl mx-auto">
      <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// new bet</span>
      <h1 className="font-heading text-4xl sm:text-5xl font-semibold mt-2 mb-2">Bet</h1>
      <p className="text-slate-400 mb-8 text-sm">Stakes are locked in escrow until the bet settles.</p>

      <form onSubmit={submit} className="card-surface rounded-xl p-8 space-y-7">
        <div>
          <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Game</div>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setGame("coinflip")} data-testid="game-coinflip"
              className={`p-5 rounded-xl border text-left transition-all ${
                game === "coinflip" ? "border-yellow-500 bg-yellow-500/5" : "border-white/10 hover:border-white/20"
              }`}>
              <Coins className="w-5 h-5 text-yellow-400 mb-2" />
              <div className="font-semibold">Coin flip</div>
              <div className="text-xs text-slate-400 mt-1">Open or private. Instant settle.</div>
            </button>
            <button type="button" onClick={() => setGame("numberguess")} data-testid="game-numberguess"
              className={`p-5 rounded-xl border text-left transition-all ${
                game === "numberguess" ? "border-yellow-500 bg-yellow-500/5" : "border-white/10 hover:border-white/20"
              }`}>
              <Dices className="w-5 h-5 text-yellow-400 mb-2" />
              <div className="font-semibold">Number guess</div>
              <div className="text-xs text-slate-400 mt-1">Invite-only. Both pick after accept.</div>
            </button>
          </div>
        </div>

        {!isNumber && (
          <div>
            <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">Your pick</div>
            <div className="grid grid-cols-2 gap-3">
              {["heads", "tails"].map((s) => (
                <button key={s} type="button" onClick={() => setCoinChoice(s)} data-testid={`pick-${s}`}
                  className={`py-4 rounded-xl border font-semibold capitalize transition-all ${
                    coinChoice === s ? "border-yellow-500 bg-yellow-500/5 text-yellow-300" : "border-white/10 text-slate-300 hover:border-white/20"
                  }`}>{s}</button>
              ))}
            </div>
          </div>
        )}

        {isNumber && (
          <div className="rounded-lg border border-sky-500/20 bg-sky-500/5 p-4 text-sm text-sky-200 flex gap-3" data-testid="numberguess-info">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">How number guess works</div>
              <div className="text-sky-200/80 mt-1 text-xs leading-relaxed">
                Invite a specific player. Once they accept, both of you lock in a number 1–100. The server reveals a secret number and whoever was closest wins the pot.
              </div>
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Stake</div>
            <div className="text-xs font-mono text-slate-500">balance: {formatINR(user.coins)}</div>
          </div>
          <input type="number" min={1} value={stake} onChange={(e) => setStake(Math.max(0, Number(e.target.value) || 0))}
            data-testid="stake-input"
            className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-lg outline-none focus:border-yellow-500" />
          <div className="flex gap-2 mt-3">
            {[10, 50, 100, 500].map((amt) => (
              <button key={amt} type="button" onClick={() => setStake(amt)} className="text-xs font-mono px-3 py-1.5 rounded border border-white/10 text-slate-300 hover:bg-white/5">
                {formatINR(amt)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-3">
            {isNumber ? "Invite player (required)" : "Invite a specific user (optional)"}
          </div>
          <input
            type="text"
            value={invited}
            onChange={(e) => setInvited(e.target.value)}
            data-testid="invite-input"
            placeholder={isNumber ? "username" : "username (leave empty for public lobby)"}
            required={isNumber}
            className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500"
          />
        </div>

        <button type="submit" disabled={busy} data-testid="create-bet-submit" className="btn-gold w-full py-3.5 rounded-lg text-sm">
          {busy ? "Creating..." : `Lock in ${formatINR(stake)}`}
        </button>
      </form>
    </div>
  );
}

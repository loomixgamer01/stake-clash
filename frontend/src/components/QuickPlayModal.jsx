import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";
import { Coins, Dices, Loader2, Sparkles } from "lucide-react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { toast } from "sonner";

export default function QuickPlayModal({ open, onOpenChange }) {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [game, setGame] = useState("coinflip");
  const [stake, setStake] = useState(50);
  const [coinChoice, setCoinChoice] = useState("heads");
  const [numChoice, setNumChoice] = useState(50);
  const [busy, setBusy] = useState(false);

  const play = async () => {
    if (stake <= 0) return toast.error("Stake must be positive");
    if (!user || user.coins < stake) return toast.error("Not enough balance");
    setBusy(true);
    try {
      const choice = game === "coinflip" ? coinChoice : String(numChoice);
      const { data } = await api.post("/bets/quickplay", { game, stake: Number(stake), choice });
      await refresh();
      onOpenChange(false);
      // Open game in a new tab for fresh, immersive experience
      window.open(`/play/${data.bet.id}`, "_blank");
    } catch (e) {
      toast.error(errorText(e));
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="quickplay-modal" className="bg-[#0e0e13] border-white/10 max-w-md">
        <DialogHeader>
          <DialogTitle className="font-heading text-2xl font-semibold inline-flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-yellow-400" /> Quick Play <span className="text-xs font-mono uppercase tracking-widest text-slate-400 ml-2">vs house bot</span>
          </DialogTitle>
          <DialogDescription className="text-slate-400 text-sm">
            Instant solo game. No invite, no wait.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 mt-2">
          <div>
            <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-2">Game</div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setGame("coinflip")} data-testid="qp-game-coinflip"
                className={`p-3 rounded-lg border text-left transition-all ${
                  game === "coinflip" ? "border-yellow-500 bg-yellow-500/5" : "border-white/10 hover:border-white/20"
                }`}>
                <Coins className="w-4 h-4 text-yellow-400 mb-1" />
                <div className="font-semibold text-sm">Coin flip</div>
              </button>
              <button type="button" onClick={() => setGame("numberguess")} data-testid="qp-game-numberguess"
                className={`p-3 rounded-lg border text-left transition-all ${
                  game === "numberguess" ? "border-yellow-500 bg-yellow-500/5" : "border-white/10 hover:border-white/20"
                }`}>
                <Dices className="w-4 h-4 text-yellow-400 mb-1" />
                <div className="font-semibold text-sm">Number guess</div>
              </button>
            </div>
          </div>

          {game === "coinflip" ? (
            <div>
              <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-2">Your pick</div>
              <div className="grid grid-cols-2 gap-2">
                {["heads", "tails"].map((s) => (
                  <button key={s} type="button" onClick={() => setCoinChoice(s)} data-testid={`qp-pick-${s}`}
                    className={`py-3 rounded-lg border font-semibold capitalize transition-all ${
                      coinChoice === s ? "border-yellow-500 bg-yellow-500/5 text-yellow-300" : "border-white/10 text-slate-300 hover:border-white/20"
                    }`}>{s}</button>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Your number</div>
                <div className="font-mono text-xl text-yellow-400" data-testid="qp-num-display">{numChoice}</div>
              </div>
              <input type="range" min={1} max={100} value={numChoice} onChange={(e)=>setNumChoice(Number(e.target.value))}
                data-testid="qp-num-slider" className="w-full accent-yellow-500" />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Stake</div>
              <div className="text-xs font-mono text-slate-500">balance: {formatINR(user?.coins ?? 0)}</div>
            </div>
            <input type="number" min={1} value={stake} onChange={(e)=>setStake(Math.max(0, Number(e.target.value) || 0))}
              data-testid="qp-stake" className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-2.5 font-mono text-lg outline-none focus:border-yellow-500" />
            <div className="flex gap-2 mt-2">
              {[10, 50, 100, 500].map((amt) => (
                <button key={amt} type="button" onClick={()=>setStake(amt)} className="text-xs font-mono px-3 py-1 rounded border border-white/10 text-slate-300 hover:bg-white/5">
                  {formatINR(amt)}
                </button>
              ))}
            </div>
          </div>

          <button onClick={play} disabled={busy} data-testid="qp-play"
            className="btn-gold w-full py-3 rounded-lg text-sm inline-flex items-center justify-center gap-2">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Play for {formatINR(stake)}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

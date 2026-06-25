import { useEffect, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import GameReveal from "../components/GameReveal";
import { Coins, Dices, ArrowLeft, Swords } from "lucide-react";

export default function BetDetail() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const [bet, setBet] = useState(null);
  const [err, setErr] = useState("");
  const reveal = params.get("reveal") === "1";

  useEffect(() => {
    api.get(`/bets/${id}`).then(r => setBet(r.data.bet)).catch(e => setErr(errorText(e)));
  }, [id]);

  if (err) return <div className="text-red-400 font-mono">{err}</div>;
  if (!bet) return <div className="text-slate-400 font-mono">Loading…</div>;

  const isCoin = bet.game === "coinflip";
  const completed = bet.status === "completed";
  const meId = user?.id;
  const opponent = bet.creator_id === meId ? bet.opponent_username : bet.creator_username;
  const rematchLink = opponent ? `/create?game=${bet.game}&stake=${bet.stake}&invited=${opponent}` : null;

  return (
    <div className="max-w-2xl mx-auto">
      <Link to="/lobby" className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white mb-6"><ArrowLeft className="w-4 h-4" /> Back to lobby</Link>

      {completed && reveal && (
        <div className="mb-6">
          <GameReveal bet={bet} currentUserId={meId} />
        </div>
      )}

      <div className="card-surface rounded-2xl p-8">
        <div className="flex items-center justify-between mb-6">
          <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-widest font-bold px-2 py-1 rounded bg-white/5 text-slate-300">
            {isCoin ? <Coins className="w-3 h-3" /> : <Dices className="w-3 h-3" />}
            {isCoin ? "Coin flip" : "Number guess"}
          </span>
          <span className={`text-xs font-mono uppercase ${bet.status==="open"?"text-sky-400":bet.status==="completed"?"text-slate-500":"text-red-400"}`}>{bet.status}</span>
        </div>
        <div className="text-xs uppercase tracking-widest text-slate-500">Stake</div>
        <div className="font-mono text-5xl text-yellow-400 font-semibold flex items-center gap-3 mt-1"><Coins className="w-7 h-7" /> {bet.stake}</div>

        <div className="grid grid-cols-2 gap-4 mt-8 text-sm">
          <div className="rounded-lg border border-white/10 p-4">
            <div className="text-xs uppercase tracking-widest text-slate-500">Host</div>
            <div className="mt-1 font-semibold">@{bet.creator_username}</div>
            <div className="font-mono text-yellow-400 mt-1">{bet.creator_choice}</div>
          </div>
          <div className="rounded-lg border border-white/10 p-4">
            <div className="text-xs uppercase tracking-widest text-slate-500">Opponent</div>
            <div className="mt-1 font-semibold">{bet.opponent_username ? `@${bet.opponent_username}` : "—"}</div>
            <div className="font-mono text-yellow-400 mt-1">{bet.opponent_choice || "—"}</div>
          </div>
        </div>

        {completed && !reveal && (
          <div className="mt-8 rounded-xl bg-yellow-500/5 border border-yellow-500/20 p-6 text-center">
            <div className="text-xs uppercase tracking-widest text-slate-400">Secret</div>
            <div className="font-mono text-4xl text-yellow-300 font-bold my-2" data-testid="static-secret">{bet.secret}</div>
            {bet.is_draw ? (
              <div className="text-slate-200">Draw — stakes refunded.</div>
            ) : (
              <div className="text-slate-200">Winner: <span className="text-yellow-400 font-semibold">@{bet.winner_username}</span> · payout <span className="font-mono">{bet.payout}</span></div>
            )}
          </div>
        )}

        {completed && rematchLink && (
          <Link
            to={rematchLink}
            data-testid="rematch-button"
            className="btn-gold inline-flex items-center gap-2 mt-8 px-6 py-3 rounded-md text-sm"
          >
            <Swords className="w-4 h-4" /> Rematch @{opponent}
          </Link>
        )}
      </div>
    </div>
  );
}

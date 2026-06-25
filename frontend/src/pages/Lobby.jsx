import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { Coins, Dices, Plus, Lock, Loader2 } from "lucide-react";
import { toast } from "sonner";

const TABS = [
  { id: "open", label: "Open" },
  { id: "invites", label: "Invites" },
  { id: "mine", label: "Mine" },
];

export default function Lobby() {
  const { user, refresh } = useAuth();
  const [tab, setTab] = useState("open");
  const [bets, setBets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get(`/bets?scope=${tab}`);
      setBets(data.bets);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => { load(); }, [load]);

  const joinBet = async (bet) => {
    if (bet.game === "numberguess") {
      const guess = window.prompt("Guess a number 1-100 (must differ from creator's pick):");
      if (!guess) return;
      setJoining(bet.id);
      try {
        const { data } = await api.post(`/bets/${bet.id}/join`, { opponent_choice: guess });
        await refresh();
        showResult(data.bet);
        load();
      } catch (e) {
        toast.error(errorText(e));
      } finally { setJoining(null); }
    } else {
      setJoining(bet.id);
      try {
        const { data } = await api.post(`/bets/${bet.id}/join`, {});
        await refresh();
        showResult(data.bet);
        load();
      } catch (e) {
        toast.error(errorText(e));
      } finally { setJoining(null); }
    }
  };

  const showResult = (bet) => {
    const youWon = bet.winner_username === user.username;
    if (bet.is_draw) toast("Draw! Stakes refunded.", { description: `Secret: ${bet.secret}` });
    else if (youWon) toast.success(`You won ${bet.payout} coins!`, { description: `Secret: ${bet.secret}` });
    else toast.error(`You lost ${bet.stake} coins`, { description: `Secret: ${bet.secret}` });
  };

  const cancelBet = async (bet) => {
    if (!window.confirm("Cancel this bet and refund your stake?")) return;
    try {
      await api.post(`/bets/${bet.id}/cancel`);
      await refresh();
      load();
      toast.success("Bet cancelled, stake refunded");
    } catch (e) { toast.error(errorText(e)); }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// arena</span>
          <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2">Lobby</h1>
          <p className="text-slate-400 mt-2 text-sm">Join an open bet or create your own.</p>
        </div>
        <Link to="/create" data-testid="lobby-create-btn" className="btn-gold px-6 py-3 rounded-md text-sm inline-flex items-center gap-2">
          <Plus className="w-4 h-4" /> New bet
        </Link>
      </div>

      <div className="flex gap-1 mb-6 border-b border-white/5">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            data-testid={`tab-${t.id}`}
            className={`px-5 py-3 text-sm font-medium transition-colors border-b-2 -mb-px ${
              tab === t.id ? "border-yellow-400 text-yellow-400" : "border-transparent text-slate-400 hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-slate-400 font-mono text-sm py-12 text-center">Loading…</div>
      ) : bets.length === 0 ? (
        <div className="card-surface rounded-2xl p-12 text-center" data-testid="lobby-empty">
          <Dices className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <p className="text-slate-400">No bets here yet.</p>
          <Link to="/create" className="mt-4 inline-block text-yellow-400 hover:underline text-sm font-medium">Create the first one →</Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5" data-testid="lobby-bets">
          {bets.map((bet) => {
            const isMine = bet.creator_id === user.id;
            const canCancel = isMine && bet.status === "open";
            const canJoin = !isMine && bet.status === "open";
            return (
              <div key={bet.id} className="card-surface rounded-xl p-6 group hover:border-yellow-500/30 transition-colors" data-testid={`bet-card-${bet.id}`}>
                <div className="flex items-center justify-between mb-4">
                  <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-widest font-bold px-2 py-1 rounded bg-white/5 text-slate-300">
                    {bet.game === "coinflip" ? <Coins className="w-3 h-3" /> : <Dices className="w-3 h-3" />}
                    {bet.game === "coinflip" ? "Coin flip" : "Number"}
                  </span>
                  <span className={`text-xs font-mono uppercase ${
                    bet.status === "open" ? "text-sky-400" :
                    bet.status === "completed" ? "text-slate-500" : "text-red-400"
                  }`}>{bet.status}</span>
                </div>
                <div className="mb-4">
                  <div className="text-xs uppercase tracking-widest text-slate-500">Stake</div>
                  <div className="font-mono text-3xl text-yellow-400 font-semibold flex items-center gap-2 mt-1">
                    <Coins className="w-5 h-5" /> {bet.stake}
                  </div>
                </div>
                <div className="text-sm text-slate-400 space-y-1">
                  <div><span className="text-slate-500">Host:</span> <span className="text-slate-200 font-medium">@{bet.creator_username}</span></div>
                  {bet.invited_username && (
                    <div className="flex items-center gap-1.5">
                      <Lock className="w-3 h-3 text-slate-500" />
                      <span className="text-slate-500">Private to</span> <span className="text-slate-200 font-medium">@{bet.invited_username}</span>
                    </div>
                  )}
                  {bet.status === "completed" && (
                    <div className="pt-2 border-t border-white/5 mt-3">
                      {bet.is_draw ? (
                        <div className="text-slate-300">Draw · secret <span className="font-mono">{bet.secret}</span></div>
                      ) : (
                        <div>Winner: <span className="text-yellow-400 font-medium">@{bet.winner_username}</span> · <span className="font-mono">{bet.payout}</span></div>
                      )}
                    </div>
                  )}
                </div>
                <div className="mt-5 flex gap-2">
                  {canJoin && (
                    <button
                      onClick={() => joinBet(bet)}
                      disabled={joining === bet.id || user.coins < bet.stake}
                      data-testid={`join-bet-${bet.id}`}
                      className="btn-gold flex-1 py-2.5 rounded-md text-sm disabled:opacity-50 inline-flex items-center justify-center gap-2"
                    >
                      {joining === bet.id ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                      {user.coins < bet.stake ? "Insufficient coins" : "Join & play"}
                    </button>
                  )}
                  {canCancel && (
                    <button onClick={() => cancelBet(bet)} data-testid={`cancel-bet-${bet.id}`} className="flex-1 py-2.5 rounded-md text-sm border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-colors">
                      Cancel
                    </button>
                  )}
                  {!canJoin && !canCancel && (
                    <Link to={`/bet/${bet.id}`} className="flex-1 py-2.5 text-center rounded-md text-sm border border-white/10 text-slate-300 hover:bg-white/5 transition-colors">
                      Details
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

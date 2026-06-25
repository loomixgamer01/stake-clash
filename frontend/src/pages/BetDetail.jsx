import { useEffect, useState, useCallback } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import useLiveEvents from "../hooks/useLiveEvents";
import GameReveal from "../components/GameReveal";
import { formatINR } from "../lib/format";
import { Coins, Dices, ArrowLeft, Swords, Lock, Loader2, Check, Hourglass } from "lucide-react";
import { toast } from "sonner";

export default function BetDetail() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user, refresh } = useAuth();
  const [bet, setBet] = useState(null);
  const [err, setErr] = useState("");
  const [number, setNumber] = useState(50);
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState(params.get("reveal") === "1");

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/bets/${id}`);
      setBet(data.bet);
    } catch (e) { setErr(errorText(e)); }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  useLiveEvents((ev) => {
    if (["bet_updated", "bet_settled"].includes(ev.type) && ev.payload?.id === id) {
      if (ev.type === "bet_settled" && ev.payload?.status === "completed") {
        setReveal(true);
        window.history.replaceState(null, "", `/bet/${id}?reveal=1`);
        refresh();
      }
      load();
    }
  });

  if (err) return <div className="text-red-400 font-mono">{err}</div>;
  if (!bet) return <div className="text-slate-400 font-mono">Loading…</div>;

  const isCoin = bet.game === "coinflip";
  const completed = bet.status === "completed";
  const meId = user?.id;
  const isCreator = bet.creator_id === meId;
  const isOpponent = bet.opponent_id === meId;
  const isInvitee = !isCreator && !isOpponent && bet.invited_username?.toLowerCase() === user?.username.toLowerCase();
  const opponentName = isCreator ? bet.opponent_username : bet.creator_username;
  const rematchLink = opponentName ? `/create?game=${bet.game}&stake=${bet.stake}&invited=${opponentName}` : null;

  const acceptBet = async () => {
    setBusy(true);
    try {
      await api.post(`/bets/${id}/accept`);
      await refresh();
      load();
      toast.success("Accepted — now pick your number");
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  const cancelBet = async () => {
    if (!window.confirm("Cancel this bet and refund your stake?")) return;
    setBusy(true);
    try {
      await api.post(`/bets/${id}/cancel`);
      await refresh();
      load();
      toast.success("Cancelled");
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  const submitPick = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/bets/${id}/pick`, { number: Number(number) });
      await refresh();
      setBet(data.bet);
      if (data.bet.status === "completed") {
        setReveal(true);
        window.history.replaceState(null, "", `/bet/${id}?reveal=1`);
      } else {
        toast.success("Pick locked in — waiting for opponent");
      }
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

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
            {bet.is_quickplay && <span className="ml-1 text-yellow-400">· vs bot</span>}
          </span>
          <span data-testid="bet-status" className={`text-xs font-mono uppercase ${
            bet.status === "open" ? "text-sky-400" :
            bet.status === "picking" ? "text-amber-400" :
            bet.status === "completed" ? "text-slate-500" : "text-red-400"
          }`}>{bet.status}</span>
        </div>

        <div className="text-xs uppercase tracking-widest text-slate-500">Stake</div>
        <div className="font-mono text-5xl text-yellow-400 font-semibold flex items-center gap-3 mt-1"><Coins className="w-7 h-7" /> {formatINR(bet.stake)}</div>
        {bet.rtp && <div className="text-xs text-slate-500 mt-1 font-mono">winner gets {formatINR(Math.floor(bet.stake * 2 * bet.rtp))} ({(bet.rtp*100).toFixed(0)}% RTP)</div>}

        <div className="grid grid-cols-2 gap-4 mt-8 text-sm">
          <div className="rounded-lg border border-white/10 p-4">
            <div className="text-xs uppercase tracking-widest text-slate-500">Host</div>
            <div className="mt-1 font-semibold">@{bet.creator_username}</div>
            <div className="font-mono text-yellow-400 mt-1">
              {bet.status === "picking" && !isCreator
                ? (bet.creator_pick_locked ? <Lock className="w-3 h-3 inline" /> : <Hourglass className="w-3 h-3 inline animate-pulse" />)
                : (bet.creator_choice || "—")}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 p-4">
            <div className="text-xs uppercase tracking-widest text-slate-500">Opponent</div>
            <div className="mt-1 font-semibold">
              {bet.opponent_username ? `@${bet.opponent_username}` : (bet.invited_username ? `@${bet.invited_username} (invited)` : "—")}
            </div>
            <div className="font-mono text-yellow-400 mt-1">
              {bet.status === "picking" && !isOpponent
                ? (bet.opponent_pick_locked ? <Lock className="w-3 h-3 inline" /> : <Hourglass className="w-3 h-3 inline animate-pulse" />)
                : (bet.opponent_choice || "—")}
            </div>
          </div>
        </div>

        {/* Picking phase UI for participants */}
        {bet.status === "picking" && (isCreator || isOpponent) && (
          <div className="mt-8 rounded-xl bg-amber-500/5 border border-amber-500/20 p-6" data-testid="picking-panel">
            {(isCreator ? bet.creator_pick_locked : bet.opponent_pick_locked) ? (
              <div className="text-center" data-testid="pick-locked">
                <Lock className="w-8 h-8 text-amber-400 mx-auto mb-2" />
                <div className="font-heading text-lg font-bold">Pick locked in</div>
                <div className="text-sm text-slate-400 mt-1">Waiting for @{opponentName} to pick…</div>
              </div>
            ) : (
              <div>
                <div className="text-xs uppercase tracking-widest text-amber-300 font-bold mb-3">Pick your number (1–100)</div>
                <div className="flex items-center justify-between mb-2">
                  <input
                    type="range"
                    min={1}
                    max={100}
                    value={number}
                    onChange={(e) => setNumber(Number(e.target.value))}
                    data-testid="pick-slider"
                    className="flex-1 accent-yellow-500 mr-4"
                  />
                  <div className="font-mono text-3xl text-yellow-400 font-bold w-16 text-right" data-testid="pick-display">{number}</div>
                </div>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={number}
                  onChange={(e) => setNumber(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                  data-testid="pick-input"
                  className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-2.5 font-mono text-lg outline-none focus:border-yellow-500"
                />
                <button onClick={submitPick} disabled={busy} data-testid="pick-submit" className="btn-gold w-full mt-4 py-3 rounded-lg text-sm inline-flex items-center justify-center gap-2">
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  Lock in {number}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Open numberguess waiting for invitee */}
        {bet.status === "open" && bet.game === "numberguess" && isCreator && (
          <div className="mt-8 rounded-xl bg-sky-500/5 border border-sky-500/20 p-6 text-center" data-testid="awaiting-accept">
            <Hourglass className="w-8 h-8 text-sky-400 mx-auto mb-2 animate-pulse" />
            <div className="font-heading text-lg font-bold">Waiting for @{bet.invited_username}</div>
            <div className="text-sm text-slate-400 mt-1">They will get a notification to accept.</div>
          </div>
        )}

        {/* Accept button for invitee */}
        {bet.status === "open" && bet.game === "numberguess" && isInvitee && (
          <button onClick={acceptBet} disabled={busy} data-testid="accept-button" className="btn-gold w-full mt-8 py-3.5 rounded-lg text-sm inline-flex items-center justify-center gap-2">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Accept invite & lock {formatINR(bet.stake)}
          </button>
        )}

        {/* Cancel for creator on open */}
        {bet.status === "open" && isCreator && (
          <button onClick={cancelBet} disabled={busy} data-testid="bet-cancel-button" className="mt-4 w-full py-2.5 rounded-md text-sm border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-colors">
            Cancel & refund my stake
          </button>
        )}

        {completed && !reveal && (
          <div className="mt-8 rounded-xl bg-yellow-500/5 border border-yellow-500/20 p-6 text-center">
            <div className="text-xs uppercase tracking-widest text-slate-400">Secret</div>
            <div className="font-mono text-4xl text-yellow-300 font-bold my-2" data-testid="static-secret">{bet.secret}</div>
            {bet.is_draw ? (
              <div className="text-slate-200">Draw — stakes refunded.</div>
            ) : (
              <div className="text-slate-200">Winner: <span className="text-yellow-400 font-semibold">@{bet.winner_username}</span> · payout <span className="font-mono">{formatINR(bet.payout)}</span></div>
            )}
          </div>
        )}

        {completed && rematchLink && (
          <Link to={rematchLink} data-testid="rematch-button"
            className="btn-gold inline-flex items-center gap-2 mt-8 px-6 py-3 rounded-md text-sm">
            <Swords className="w-4 h-4" /> Rematch @{opponentName}
          </Link>
        )}
      </div>
    </div>
  );
}

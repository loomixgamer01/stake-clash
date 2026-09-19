import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Coins, Dices, Trophy, Swords, Loader2, Hash, Sparkles } from "lucide-react";
import BonusesShowcase from "../components/BonusesShowcase";

const PAGE_SIZE = 15;

export default function History() {
  const { user } = useAuth();
  const [items, setItems] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.get(`/bets?scope=history&skip=0&limit=${PAGE_SIZE}`)
      .then((r) => { setItems(r.data.bets); setHasMore(r.data.has_more); })
      .catch((e) => setErr(errorText(e)));
  }, []);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const { data } = await api.get(`/bets?scope=history&skip=${items.length}&limit=${PAGE_SIZE}`);
      setItems((prev) => {
        const seen = new Set(prev.map((b) => b.id));
        return [...prev, ...data.bets.filter((b) => !seen.has(b.id))];
      });
      setHasMore(data.has_more);
    } catch (e) {
      setErr(errorText(e));
    } finally { setLoadingMore(false); }
  };

  // Only surface wins on the Activity tab — losses live in the game-specific
  // history pages and in the wallet transaction log.
  const wins = items ? items.filter((b) => !b.is_draw && b.winner_id === user.id) : null;

  return (
    <div data-testid="activity-page">
      <h1 className="text-xl font-semibold text-slate-100 mb-4">Rewards & recent wins</h1>

      <BonusesShowcase />

      <div className="flex items-baseline justify-between mb-2">
        <div className="text-xs tracking-wide text-slate-400 font-semibold">Recent wins</div>
        <Link to="/wallet" className="text-[11px] text-yellow-400 hover:text-yellow-300">Transaction log →</Link>
      </div>
      {err && <div className="text-red-400 text-sm">{err}</div>}
      {!items ? <div className="text-slate-400 text-sm">Loading…</div> :
        wins.length === 0 ? (
          <div className="card-surface rounded-2xl p-6 text-center text-slate-400 text-sm">
            No wins yet — <Link to="/games" className="text-yellow-400 underline underline-offset-2">pick a game</Link> and grab your first prize.
          </div>
        ) : (
          <>
            <div className="card-surface rounded-2xl divide-y divide-white/5 overflow-hidden" data-testid="history-list">
              {wins.map((b) => {
                const opponent = b.creator_id === user.id ? b.opponent_username : b.creator_username;
                const rematchLink = `/create?game=${b.game}&stake=${b.stake}&invited=${opponent || ""}`;
                const gain = b.payout - b.stake;
                return (
                  <div key={b.id} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02]">
                    <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                      {b.game === "coinflip" ? <Coins className="w-4 h-4 text-emerald-300" /> :
                       b.game === "dice" ? <Dices className="w-4 h-4 text-emerald-300" /> :
                       <Sparkles className="w-4 h-4 text-emerald-300" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate text-slate-100">
                        Won vs @{opponent || "house"}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">Stake {formatINR(b.stake)} · payout {formatINR(b.payout)}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="inline-flex items-center gap-1 text-emerald-300 font-semibold text-sm">
                        <Trophy className="w-3.5 h-3.5" /> +{formatINR(gain)}
                      </div>
                      {opponent && (
                        <Link
                          to={rematchLink}
                          data-testid={`rematch-${b.id}`}
                          className="mt-1 block text-[10px] text-yellow-400 hover:text-yellow-300"
                        >
                          Rematch →
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {hasMore && (
              <div className="mt-5 text-center">
                <button
                  onClick={loadMore}
                  disabled={loadingMore}
                  data-testid="history-load-more"
                  className="px-5 py-2 rounded-md text-sm border border-white/10 text-slate-300 hover:bg-white/5 transition-colors inline-flex items-center gap-2"
                >
                  {loadingMore ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Load more
                </button>
              </div>
            )}
          </>
        )
      }
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Coins, Dices, Trophy, Swords, Loader2 } from "lucide-react";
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

  return (
    <div data-testid="activity-page">
      <span className="text-[10px] uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// activity</span>
      <h1 className="font-heading text-xl font-black mt-1 mb-4">Your rewards & clashes</h1>

      <BonusesShowcase />

      <div className="flex items-baseline justify-between mb-2">
        <div className="text-[10px] uppercase tracking-[0.25em] text-slate-400 font-bold font-mono">// past clashes</div>
      </div>
      {err && <div className="text-red-400 font-mono">{err}</div>}
      {!items ? <div className="text-slate-400 font-mono text-xs">Loading…</div> :
        items.length === 0 ? (
          <div className="card-surface rounded-2xl p-6 text-center text-slate-400 text-sm">No completed bets yet.</div>
        ) : (
          <>
            <div className="card-surface rounded-2xl divide-y divide-white/5 overflow-hidden" data-testid="history-list">
              {items.map((b) => {
                const won = b.winner_id === user.id;
                const opponent = b.creator_id === user.id ? b.opponent_username : b.creator_username;
                const rematchLink = `/create?game=${b.game}&stake=${b.stake}&invited=${opponent || ""}`;
                return (
                  <div key={b.id} className="flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02]">
                    <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center">
                      {b.game === "coinflip" ? <Coins className="w-5 h-5 text-yellow-400" /> : <Dices className="w-5 h-5 text-yellow-400" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">
                        @{b.creator_username} <span className="text-slate-500">vs</span> @{b.opponent_username || "—"}
                      </div>
                      <div className="text-xs text-slate-500 font-mono mt-0.5">secret {b.secret} · stake {formatINR(b.stake)}</div>
                    </div>
                    <div className="text-right min-w-[80px]">
                      {b.is_draw ? (
                        <span className="text-sm text-slate-400">Draw</span>
                      ) : won ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-mono font-semibold text-sm">
                          <Trophy className="w-4 h-4" /> +{formatINR(b.payout - b.stake)}
                        </span>
                      ) : (
                        <span className="text-red-400 font-mono font-semibold text-sm">−{formatINR(b.stake)}</span>
                      )}
                    </div>
                    {opponent && (
                      <Link
                        to={rematchLink}
                        data-testid={`rematch-${b.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase tracking-widest rounded-md border border-yellow-500/30 text-yellow-400 hover:bg-yellow-500/10 transition-colors"
                      >
                        <Swords className="w-3 h-3" /> Rematch
                      </Link>
                    )}
                  </div>
                );
              })}
            </div>
            {hasMore && (
              <div className="mt-6 text-center">
                <button
                  onClick={loadMore}
                  disabled={loadingMore}
                  data-testid="history-load-more"
                  className="px-6 py-3 rounded-md text-sm border border-white/10 text-slate-300 hover:bg-white/5 transition-colors inline-flex items-center gap-2"
                >
                  {loadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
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

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Coins, Dices, Trophy, Loader2, Sparkles, Gift, UserPlus, Percent, Crown, CalendarCheck } from "lucide-react";
import { TileLink } from "../components/IconTile";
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
      <div className="-mx-4 -mt-5 px-4 pt-5 pb-5 mb-4 bg-[#1B1D21] border-b border-white/5 text-center">
        <h1 className="font-heading text-lg font-semibold text-[#F5C518] tracking-wide">ACTIVITY</h1>
        <p className="text-xs text-zinc-400 mt-1">All your rewards and bonuses in one place</p>
        <Link to="/bonuses" data-testid="activity-bonus-details"
              className="mt-3 inline-flex items-center justify-center h-10 px-7 rounded-full border border-[#F5C518]/60 text-[#F5C518] text-sm">Bonus details</Link>
      </div>
      <div className="grid grid-cols-4 gap-1 mb-5" data-testid="activity-tiles">
        <TileLink onClick={() => document.querySelector('[data-testid="bonuses-showcase"]')?.scrollIntoView({ behavior: "smooth" })} icon={CalendarCheck} tone="coral" label="Daily check-in" testid="activity-tile-daily" />
        <TileLink to="/invitation-bonus" icon={UserPlus} tone="blue" label="Invitation bonus" testid="activity-tile-invite" />
        <TileLink to="/promotions/rebate" icon={Percent} tone="orange" label="Team rebate" testid="activity-tile-rebate" />
        <TileLink to="/vip" icon={Crown} tone="green" label="VIP levels" testid="activity-tile-vip" />
      </div>
      <div className="grid grid-cols-2 gap-3 mb-5">
        <Link to="/bonuses" data-testid="activity-card-bonuses" className="rounded-xl overflow-hidden bg-[#1B1D21] border border-white/5 active:opacity-80 transition-opacity">
          <div className="h-20 flex items-center justify-center" style={{ background: "linear-gradient(135deg,#FF9A8B,#E8483A)" }}><Gift className="w-9 h-9 text-white" /></div>
          <div className="p-3"><div className="text-[15px] font-semibold text-zinc-100">Bonuses</div><div className="text-xs text-zinc-500 mt-0.5">Every bonus and how it is paid</div></div>
        </Link>
        <Link to="/invitation-bonus" data-testid="activity-card-invite" className="rounded-xl overflow-hidden bg-[#1B1D21] border border-white/5 active:opacity-80 transition-opacity">
          <div className="h-20 flex items-center justify-center" style={{ background: "linear-gradient(135deg,#F7D774,#C8922A)" }}><UserPlus className="w-9 h-9 text-white" /></div>
          <div className="p-3"><div className="text-[15px] font-semibold text-zinc-100">Invite friends</div><div className="text-xs text-zinc-500 mt-0.5">Share your link and earn rewards</div></div>
        </Link>
      </div>

      <BonusesShowcase />

      <div className="flex items-baseline justify-between mb-2">
        <div className="text-xs tracking-wide text-slate-400 font-semibold">Recent wins</div>
        <Link to="/wallet" className="text-[11px] text-yellow-400 hover:text-yellow-300">Transaction log →</Link>
      </div>
      {err && <div className="text-red-400 text-sm">{err}</div>}
      {!items ? <div className="text-slate-400 text-sm">Loading…</div> :
        wins.length === 0 ? (
          <div className="card-surface rounded-xl p-6 text-center text-slate-400 text-sm">
            No wins yet — <Link to="/games" className="text-yellow-400 underline underline-offset-2">pick a game</Link> and grab your first prize.
          </div>
        ) : (
          <>
            <div className="card-surface rounded-xl divide-y divide-white/5 overflow-hidden" data-testid="history-list">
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

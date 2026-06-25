import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { Coins, Dices, Trophy, Swords } from "lucide-react";

export default function History() {
  const { user } = useAuth();
  const [items, setItems] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.get("/bets?scope=history").then(r => setItems(r.data.bets)).catch(e => setErr(errorText(e)));
  }, []);

  return (
    <div>
      <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// history</span>
      <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2 mb-8">Past clashes</h1>
      {err && <div className="text-red-400 font-mono">{err}</div>}
      {!items ? <div className="text-slate-400 font-mono">Loading…</div> :
        items.length === 0 ? (
          <div className="card-surface rounded-2xl p-12 text-center text-slate-400">No completed bets yet.</div>
        ) : (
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
                    <div className="text-xs text-slate-500 font-mono mt-0.5">secret {b.secret} · stake {b.stake}</div>
                  </div>
                  <div className="text-right min-w-[80px]">
                    {b.is_draw ? (
                      <span className="text-sm text-slate-400">Draw</span>
                    ) : won ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-mono font-semibold text-sm">
                        <Trophy className="w-4 h-4" /> +{b.payout - b.stake}
                      </span>
                    ) : (
                      <span className="text-red-400 font-mono font-semibold text-sm">−{b.stake}</span>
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
        )
      }
    </div>
  );
}

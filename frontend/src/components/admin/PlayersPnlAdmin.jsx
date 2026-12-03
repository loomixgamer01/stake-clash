import { useEffect, useState } from "react";
import { Loader2, TrendingUp, TrendingDown } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";

const inr = (v) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

function List({ title, icon, rows, total, tone, testid }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden" data-testid={testid}>
      <div className={`px-4 py-3 flex items-center gap-2 font-semibold text-sm ${tone}`}>{icon}{title} <span className="ml-auto text-xs text-slate-500">{rows.length < total ? `top ${rows.length} of ${total}` : total}</span></div>
      <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
        {rows.length === 0 && <div className="px-4 py-6 text-sm text-slate-500">No players</div>}
        {rows.map((p, i) => (
          <div key={p.id} className="px-4 py-2.5 flex items-center gap-3 text-sm" data-testid={`${testid}-row-${i}`}>
            <span className="w-5 text-xs text-slate-400">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="font-medium text-slate-900 truncate">@{p.username} <span className="text-[10px] text-slate-400 font-mono">{p.uid}</span></div>
              <div className="text-[11px] text-slate-500">wagered {inr(p.wagered)} · in {inr(p.deposits)} · out {inr(p.withdrawals)}</div>
            </div>
            <span className={`font-mono font-semibold ${p.net > 0 ? "text-emerald-700" : "text-red-700"}`}>{p.net > 0 ? "+" : ""}{inr(p.net)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export const PlayersPnlAdmin = () => {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    api.get(`/admin/players/pnl?days=${days}&limit=50`).then((r) => setData(r.data)).catch((e) => toast.error(errorText(e)));
  }, [days]);
  return (
    <div className="space-y-4 max-w-5xl" data-testid="admin-pnl-section">
      <div className="flex flex-wrap items-center gap-2">
        {[[1, "Today"], [7, "7 days"], [30, "30 days"], [0, "All time"]].map(([d, l]) => (
          <button key={d} type="button" onClick={() => setDays(d)} data-testid={`pnl-days-${d}`}
                  className={`px-3 py-1.5 rounded-lg text-xs ${days === d ? "bg-amber-400 text-slate-900 font-semibold" : "bg-white border border-slate-300 text-slate-600"}`}>{l}</button>
        ))}
        {data && (
          <span className="ml-auto text-sm text-slate-700" data-testid="pnl-platform-profit">
            Platform game profit: <b className={data.platform_game_profit >= 0 ? "text-emerald-700" : "text-red-700"}>{inr(data.platform_game_profit)}</b>
            <span className="text-xs text-slate-500"> · {data.players_down} players down, {data.players_up} up</span>
          </span>
        )}
      </div>
      {!data ? <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div> : (
        <div className="grid lg:grid-cols-2 gap-4">
          <List title="Players in profit (platform paid out)" icon={<TrendingUp className="w-4 h-4" />} rows={data.winners} total={data.players_up} tone="text-emerald-700 bg-emerald-50" testid="pnl-winners" />
          <List title="Players in loss (platform earned)" icon={<TrendingDown className="w-4 h-4" />} rows={data.losers} total={data.players_down} tone="text-red-700 bg-red-50" testid="pnl-losers" />
        </div>
      )}
      <p className="text-[11px] text-slate-500">Game results only (bets minus wins) across all games. Demo accounts are excluded. Outcomes stay random for every player; use this to understand your business, not to change odds for anyone.</p>
    </div>
  );
};

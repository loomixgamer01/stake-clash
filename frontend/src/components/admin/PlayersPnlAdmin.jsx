import { useEffect, useState } from "react";
import { Loader2, TrendingUp, TrendingDown } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";

const inr = (v) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

function List({ title, icon, rows, total, tone, testid }) {
  const sum = (k) => rows.reduce((t, p) => t + (p[k] || 0), 0);
  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden" data-testid={testid}>
      <div className={`px-4 py-3 flex items-center gap-2 font-semibold text-sm ${tone}`}>{icon}{title} <span className="ml-auto text-xs text-slate-500">{rows.length < total ? `top ${rows.length} of ${total}` : total}</span></div>
      <div className="max-h-[520px] overflow-auto">
        <table className="w-full text-xs" data-sheet={title.slice(0, 28)}>
          <thead><tr><th>#</th><th>Player</th><th>UID</th><th>Wagered (₹)</th><th>Deposits (₹)</th><th>Withdrawals (₹)</th><th>Net (₹)</th></tr></thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.id} data-testid={`${testid}-row-${i}`}>
                <td>{i + 1}</td><td>@{p.username}</td><td className="font-mono">{p.uid}</td>
                <td className="num" data-v={Math.round(p.wagered || 0)}>{inr(p.wagered)}</td>
                <td className="num" data-v={Math.round(p.deposits || 0)}>{inr(p.deposits)}</td>
                <td className="num" data-v={Math.round(p.withdrawals || 0)}>{inr(p.withdrawals)}</td>
                <td className={`num font-semibold ${p.net > 0 ? "text-emerald-700" : "text-red-700"}`} data-v={Math.round(p.net || 0)}>{p.net > 0 ? "+" : ""}{inr(p.net)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="text-center text-slate-500 py-6">No players</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot><tr><td colSpan={3}>TOTAL</td><td className="num">{inr(sum("wagered"))}</td><td className="num">{inr(sum("deposits"))}</td><td className="num">{inr(sum("withdrawals"))}</td><td className="num">{inr(sum("net"))}</td></tr></tfoot>
          )}
        </table>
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
    <div className="space-y-4" data-testid="admin-pnl-section">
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
        <div className="grid gap-4">
          <List title="Players in profit (platform paid out)" icon={<TrendingUp className="w-4 h-4" />} rows={data.winners} total={data.players_up} tone="text-emerald-700 bg-emerald-50" testid="pnl-winners" />
          <List title="Players in loss (platform earned)" icon={<TrendingDown className="w-4 h-4" />} rows={data.losers} total={data.players_down} tone="text-red-700 bg-red-50" testid="pnl-losers" />
        </div>
      )}
      <p className="text-[11px] text-slate-500">Game results only (bets minus wins) across all games. Demo accounts are excluded. Outcomes stay random for every player; use this to understand your business, not to change odds for anyone.</p>
    </div>
  );
};

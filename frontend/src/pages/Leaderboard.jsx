import { useEffect, useState } from "react";
import api, { errorText } from "../lib/api";
import { Trophy } from "lucide-react";

export default function Leaderboard() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.get("/leaderboard").then(r => setRows(r.data.leaderboard)).catch(e => setErr(errorText(e)));
  }, []);

  return (
    <div>
      <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// rankings</span>
      <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2 mb-8">Leaderboard</h1>
      {err && <div className="text-red-400 font-mono">{err}</div>}
      {!rows ? <div className="text-slate-400 font-mono">Loading…</div> :
        <div className="card-surface rounded-2xl overflow-hidden" data-testid="leaderboard-list">
          <div className="grid grid-cols-12 px-5 py-3 text-xs uppercase tracking-widest text-slate-500 font-bold border-b border-white/5">
            <div className="col-span-1">#</div>
            <div className="col-span-5">Player</div>
            <div className="col-span-2 text-right">Wins</div>
            <div className="col-span-2 text-right">Losses</div>
            <div className="col-span-2 text-right">Balance</div>
          </div>
          {rows.map((r, i) => (
            <div key={r.username} className="grid grid-cols-12 px-5 py-3.5 items-center text-sm border-b border-white/5 last:border-0 hover:bg-white/[0.02]">
              <div className={`col-span-1 font-mono ${i<3?"text-yellow-400 font-bold":"text-slate-500"}`}>{i+1}</div>
              <div className="col-span-5 font-medium truncate">@{r.username}</div>
              <div className="col-span-2 text-right font-mono text-emerald-400">{r.wins}</div>
              <div className="col-span-2 text-right font-mono text-red-400">{r.losses}</div>
              <div className="col-span-2 text-right font-mono text-yellow-300">{r.coins.toLocaleString()}</div>
            </div>
          ))}
          {rows.length === 0 && <div className="px-5 py-10 text-center text-slate-400">No players yet.</div>}
        </div>
      }
    </div>
  );
}

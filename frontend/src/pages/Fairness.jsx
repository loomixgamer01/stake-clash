import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Scale, Loader2 } from "lucide-react";
import api from "../lib/api";

export default function Fairness() {
  const [data, setData] = useState(null);
  useEffect(() => { api.get("/fairness").then((r) => setData(r.data)).catch(() => setData({ games: [] })); }, []);

  return (
    <div className="pb-12" data-testid="fairness-page">
      <Link to="/account" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-yellow-300 mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back
      </Link>
      <h1 className="font-heading text-3xl font-semibold inline-flex items-center gap-3">
        <Scale className="w-7 h-7 text-yellow-300" /> Fairness &amp; odds
      </h1>
      <p className="text-sm text-slate-400 mt-3 leading-relaxed" data-testid="fairness-rng">
        {data?.rng || "Loading…"}
      </p>
      <p className="text-xs text-slate-500 mt-2 leading-relaxed">
        RTP (return to player) is the long-run share of stakes paid back. The difference to 100% is the house edge.
      </p>

      {!data ? (
        <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-yellow-400" /></div>
      ) : (
        <div className="mt-6 space-y-2" data-testid="fairness-table">
          {data.games.map((g, i) => <GameRow key={g.game} g={g} i={i} />)}
          {data.spin_wheel && <SpinRow s={data.spin_wheel} />}
        </div>
      )}
    </div>
  );
}

function GameRow({ g, i }) {
  return (
    <div className="card-surface rounded-xl px-4 py-3 flex items-center justify-between gap-3" data-testid={`fairness-row-${i}`}>
      <div className="min-w-0">
        <div className="text-sm text-slate-100 font-medium">{g.game}</div>
        <div className="text-[11px] text-slate-500 mt-0.5">
          {g.win_chance_pct != null ? `${g.win_chance_pct}% win chance · ` : ""}pays {g.payout}
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="text-yellow-300 font-mono text-sm font-semibold">{g.rtp_pct}%</div>
        <div className="text-[10px] text-slate-500">edge {(100 - g.rtp_pct).toFixed(2)}%</div>
      </div>
    </div>
  );
}

function SpinRow({ s }) {
  return (
    <div className="card-surface rounded-xl px-4 py-3" data-testid="fairness-spin">
      <div className="text-sm text-slate-100 font-medium">Daily Spin &amp; Win (free)</div>
      <div className="text-[11px] text-slate-400 mt-1">
        ₹1–₹15: {s.small_1_15_pct}% · ₹490–₹498: {s.near_490_498_pct}% · ₹500: {s.jackpot_500_pct}%
      </div>
      <div className="text-[10px] text-slate-500 mt-1">{s.note}</div>
    </div>
  );
}

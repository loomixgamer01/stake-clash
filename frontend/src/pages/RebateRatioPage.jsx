import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../lib/api";
import { ArrowLeft, Percent } from "lucide-react";

export default function RebateRatioPage() {
  const [data, setData] = useState(null);

  useEffect(() => { api.get("/promotions/rebate-ratios").then((r) => setData(r.data)).catch(() => {}); }, []);

  if (!data) return <div className="text-slate-400 font-mono text-xs">Loading…</div>;

  const colors = {
    1: { border: "border-emerald-500/40", bg: "from-emerald-500/15 to-transparent", accent: "text-emerald-300" },
    2: { border: "border-sky-500/40", bg: "from-sky-500/15 to-transparent", accent: "text-sky-300" },
    3: { border: "border-violet-500/40", bg: "from-violet-500/15 to-transparent", accent: "text-violet-300" },
  };

  return (
    <div data-testid="rebate-ratio-page">
      <Link to="/promotions" className="inline-flex items-center gap-1.5 text-xs text-slate-400 mb-3">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Agency
      </Link>
      <div className="flex items-center gap-2 mb-4">
        <Percent className="w-5 h-5 text-yellow-400" />
        <h1 className="font-heading text-xl font-black">Rebate ratio</h1>
      </div>

      <div className="space-y-3 mb-4">
        {data.levels.map((lv) => {
          const c = colors[lv.level] || colors[1];
          return (
            <div key={lv.level}
                 data-testid={`rebate-level-${lv.level}`}
                 className={`rounded-2xl p-4 border ${c.border} bg-gradient-to-br ${c.bg}`}>
              <div className="flex items-center justify-between mb-1">
                <div className="text-[10px] uppercase tracking-widest text-slate-400 font-bold">Level {lv.level}</div>
                <div className={`font-heading text-3xl font-black ${c.accent} tabular-nums`}>{lv.rate}</div>
              </div>
              <div className="text-sm font-semibold text-slate-100">{lv.label}</div>
              <div className="text-xs text-slate-400 mt-1 leading-relaxed">{lv.hint}</div>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-yellow-500/20 bg-yellow-500/5 p-3">
        <div className="text-[11px] uppercase tracking-widest text-yellow-400 font-bold mb-1">Auto-credit</div>
        <p className="text-xs text-slate-300 leading-relaxed">{data.note}</p>
      </div>

      {/* Example */}
      <div className="mt-4 card-surface rounded-xl p-4">
        <div className="text-[11px] uppercase tracking-widest text-slate-400 font-bold mb-2">Example</div>
        <p className="text-xs text-slate-300 leading-relaxed">
          If your L1 friend wagers <b className="text-yellow-300">₹10,000</b>, you earn <b className="text-emerald-300">₹60</b> (0.6%).
          If that friend refers someone who wagers <b className="text-yellow-300">₹10,000</b> (your L2), you earn <b className="text-sky-300">₹20</b> (0.2%).
          Their L1 referrals become your L3 — you still earn <b className="text-violet-300">₹8</b> (0.08%).
        </p>
      </div>
    </div>
  );
}

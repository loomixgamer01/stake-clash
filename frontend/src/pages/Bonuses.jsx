import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Gift, ChevronRight, Loader2 } from "lucide-react";
import api from "../lib/api";

const Chart = ({ c }) => (
  <div className="rounded-xl border border-yellow-500/20 bg-[#141416] p-4" data-testid={`bonus-chart-${c.id}`}>
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="text-sm font-semibold text-slate-100">{c.title}</h2>
      <span className="text-base font-semibold text-yellow-300 tabular-nums shrink-0" data-testid={`bonus-chart-${c.id}-headline`}>{c.headline}</span>
    </div>
    <p className="text-xs text-slate-400 mt-1 leading-relaxed">{c.note}</p>
    {c.rows.length > 0 && (
      <div className="mt-3 rounded-lg overflow-hidden border border-white/5">
        {c.rows.map(([k, v], i) => (
          <div key={k} className={`flex justify-between gap-3 px-3 py-2 text-xs ${i % 2 ? "bg-black/20" : "bg-black/40"}`}>
            <span className="text-slate-400">{k}</span>
            <span className="text-slate-100 tabular-nums text-right">{v}</span>
          </div>
        ))}
      </div>
    )}
    {c.to && (
      <Link to={c.to} data-testid={`bonus-chart-${c.id}-link`} className="mt-3 inline-flex items-center gap-1 text-xs text-yellow-400 hover:underline">
        Open <ChevronRight className="w-3.5 h-3.5" />
      </Link>
    )}
  </div>
);

export default function Bonuses() {
  const [data, setData] = useState(null);
  useEffect(() => { api.get("/bonuses").then((r) => setData(r.data)).catch(() => setData({ charts: [], terms: "" })); }, []);

  return (
    <div className="pb-12" data-testid="bonuses-page">
      <Link to="/games" data-testid="bonuses-back" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-yellow-300 mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back
      </Link>
      <h1 className="font-heading text-3xl font-semibold inline-flex items-center gap-3">
        <Gift className="w-7 h-7 text-yellow-300" /> Bonuses
      </h1>
      <p className="text-sm text-slate-400 mt-2" data-testid="bonuses-terms">{data?.terms}</p>
      {!data && <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-yellow-400" /></div>}
      <div className="space-y-3 mt-5">
        {data?.charts.map((c) => <Chart key={c.id} c={c} />)}
      </div>
    </div>
  );
}

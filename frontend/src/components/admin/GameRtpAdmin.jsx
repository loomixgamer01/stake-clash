import { useEffect, useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";

export const GameRtpAdmin = () => {
  const [cfg, setCfg] = useState(null);
  const [vals, setVals] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get("/admin/game-rtp").then((r) => {
      setCfg(r.data);
      setVals(Object.fromEntries(Object.entries(r.data.values).map(([k, v]) => [k, Math.round(v * 1000) / 10])));
    }).catch((e) => toast.error(errorText(e)));
  }, []);
  if (!cfg) return <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>;

  const save = async () => {
    const out = {};
    for (const [k, v] of Object.entries(vals)) {
      const n = Number(v);
      if (!(n >= 70 && n <= 99)) return toast.error(`${cfg.labels[k]}: RTP must be 70-99%`);
      out[k] = n / 100;
    }
    setBusy(true);
    try { await api.put("/admin/game-rtp", { values: out }); toast.success("RTP saved. New rounds use it right away"); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="card-surface rounded-xl p-5 max-w-2xl space-y-4" data-testid="admin-rtp-section">
      <p className="text-xs text-slate-500">
        RTP = share of all bets paid back to players over time. Platform edge = 100% − RTP. One setting per game for every player,
        always shown on the public Fairness page. Allowed range 70% to 99%.
      </p>
      {Object.keys(cfg.values).map((k) => (
        <div key={k} className="flex items-center gap-3" data-testid={`rtp-row-${k}`}>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-slate-900">{cfg.labels[k]}</div>
            <div className="text-[11px] text-slate-500">Edge {(100 - Number(vals[k] || 0)).toFixed(1)}% · default {Math.round(cfg.defaults[k] * 1000) / 10}%</div>
          </div>
          <input type="range" min={70} max={99} step={0.5} value={vals[k]} onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))}
                 data-testid={`rtp-slider-${k}`} className="w-28 sm:w-40 accent-amber-500" />
          <div className="relative">
            <input type="number" min={70} max={99} step={0.5} value={vals[k]} onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))}
                   data-testid={`rtp-input-${k}`} className="w-20 bg-white border border-slate-300 rounded-md pl-2 pr-6 py-1.5 text-sm font-mono text-slate-900 outline-none focus:border-amber-500" />
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
          </div>
        </div>
      ))}
      <div className="flex gap-2 pt-2">
        <button type="button" onClick={save} disabled={busy} data-testid="rtp-save" className="btn-gold px-5 py-2.5 rounded-lg text-sm">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save RTP"}
        </button>
        <button type="button" data-testid="rtp-reset" onClick={() => setVals(Object.fromEntries(Object.entries(cfg.defaults).map(([k, v]) => [k, Math.round(v * 1000) / 10])))}
                className="px-4 py-2.5 rounded-lg text-sm border border-slate-300 text-slate-700 inline-flex items-center gap-1.5"><RotateCcw className="w-3.5 h-3.5" /> Defaults</button>
      </div>
    </div>
  );
};

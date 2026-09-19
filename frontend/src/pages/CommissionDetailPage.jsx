import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { formatINR, formatIST } from "../lib/format";
import { ArrowLeft, ScrollText, Loader2 } from "lucide-react";
import { toast } from "sonner";

const LEVEL_META = {
  1: { label: "L1 · 0.6%", color: "text-emerald-300", bg: "bg-emerald-500/10", border: "border-emerald-500/30" },
  2: { label: "L2 · 0.2%", color: "text-sky-300", bg: "bg-sky-500/10", border: "border-sky-500/30" },
  3: { label: "L3 · 0.08%", color: "text-violet-300", bg: "bg-violet-500/10", border: "border-violet-500/30" },
};

const PAGE_SIZE = 30;

export default function CommissionDetailPage() {
  const [level, setLevel] = useState(0);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [skip, setSkip] = useState(0);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (opts = {}) => {
    setBusy(true);
    try {
      const lv = opts.level ?? level;
      const sk = opts.skip ?? 0;
      const { data } = await api.get(`/promotions/commission-detail?level=${lv}&skip=${sk}&limit=${PAGE_SIZE}`);
      if (opts.append) setRows((r) => [...r, ...data.items]);
      else setRows(data.items);
      setTotal(data.total);
      setSkip(sk + data.items.length);
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  }, [level]);

  useEffect(() => { load({ level, skip: 0 }); }, [level, load]);

  const totalAmount = rows.reduce((s, r) => s + (r.amount || 0), 0);

  return (
    <div data-testid="commission-detail-page">
      <Link to="/promotions" className="inline-flex items-center gap-1.5 text-xs text-slate-400 mb-3">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Agency
      </Link>
      <div className="flex items-center gap-2 mb-3">
        <ScrollText className="w-5 h-5 text-yellow-400" />
        <h1 className="font-heading text-xl font-black">Commission detail</h1>
      </div>

      {/* Filter tabs */}
      <div className="grid grid-cols-4 gap-1.5 mb-3">
        {[
          { id: 0, label: "All" },
          { id: 1, label: "L1" },
          { id: 2, label: "L2" },
          { id: 3, label: "L3" },
        ].map((t) => (
          <button key={t.id} onClick={() => setLevel(t.id)} data-testid={`comm-level-${t.id}`}
                  className={`py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-widest border transition-colors ${
                    level === t.id ? "border-yellow-500 bg-yellow-500/15 text-yellow-300"
                                   : "border-white/10 text-slate-400 hover:text-slate-200"}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 mb-3">
        <div className="rounded-lg bg-black/40 border border-white/5 p-2.5 text-center">
          <div className="text-[9px] uppercase tracking-widest text-slate-500">Entries shown</div>
          <div className="font-mono text-lg font-bold text-slate-100">{rows.length} <span className="text-[10px] text-slate-500">/ {total}</span></div>
        </div>
        <div className="rounded-lg bg-black/40 border border-yellow-500/20 p-2.5 text-center">
          <div className="text-[9px] uppercase tracking-widest text-yellow-400/70">Sum shown</div>
          <div className="font-mono text-lg font-bold text-yellow-300 tabular-nums">{formatINR(totalAmount)}</div>
        </div>
      </div>

      {/* List */}
      {busy && rows.length === 0 ? (
        <div className="flex items-center justify-center py-10 text-slate-400 font-mono text-xs">
          <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading…
        </div>
      ) : rows.length === 0 ? (
        <div className="card-surface rounded-xl p-6 text-center text-slate-500 text-sm">
          No commission entries yet.
        </div>
      ) : (
        <div className="card-surface rounded-xl overflow-hidden divide-y divide-white/5" data-testid="comm-list">
          {rows.map((r, i) => {
            const meta = LEVEL_META[r.level] || LEVEL_META[1];
            return (
              <div key={i} className="px-3 py-2.5 flex items-center gap-2">
                <span className={`text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded ${meta.bg} ${meta.color} border ${meta.border} shrink-0`}>
                  {meta.label}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-xs truncate">@{r.from_username}</div>
                  <div className="text-[10px] font-mono text-slate-500 truncate">
                    {r.source} · wager {formatINR(r.wager)} · {r.date_key}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono text-sm font-bold text-yellow-300 tabular-nums">+{formatINR(r.amount)}</div>
                  <div className="text-[9px] font-mono text-slate-500 uppercase">{r.credited ? "credited" : "pending"}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {rows.length < total && (
        <div className="mt-4 text-center">
          <button onClick={() => load({ level, skip, append: true })}
                  disabled={busy}
                  data-testid="comm-load-more"
                  className="px-5 py-2 rounded-md text-xs border border-white/10 text-slate-300 hover:bg-white/5 inline-flex items-center gap-2">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            Load more
          </button>
        </div>
      )}
    </div>
  );
}

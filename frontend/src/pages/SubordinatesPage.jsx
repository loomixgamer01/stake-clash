import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { formatINR } from "../lib/format";
import { ArrowLeft, Users, Loader2, Search, Wallet } from "lucide-react";
import { toast } from "sonner";

const LEVEL_META = {
  1: { label: "L1", color: "text-emerald-300", bg: "bg-emerald-500/15", border: "border-emerald-500/40" },
  2: { label: "L2", color: "text-sky-300", bg: "bg-sky-500/15", border: "border-sky-500/40" },
  3: { label: "L3", color: "text-violet-300", bg: "bg-violet-500/15", border: "border-violet-500/40" },
};

const PAGE_SIZE = 20;

export default function SubordinatesPage() {
  const [scope, setScope] = useState("direct"); // direct | team | all
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [skip, setSkip] = useState(0);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");

  const load = useCallback(async (opts = {}) => {
    setBusy(true);
    try {
      const s = opts.scope ?? scope;
      const sk = opts.skip ?? 0;
      const { data } = await api.get(`/promotions/subordinates?scope=${s}&skip=${sk}&limit=${PAGE_SIZE}`);
      if (opts.append) setRows((r) => [...r, ...data.items]);
      else setRows(data.items);
      setTotal(data.total);
      setSkip(sk + data.items.length);
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  }, [scope]);

  useEffect(() => { load({ scope, skip: 0 }); }, [scope, load]);

  const filtered = search
    ? rows.filter((r) => r.username?.toLowerCase().includes(search.toLowerCase()))
    : rows;

  return (
    <div data-testid="subordinates-page">
      <Link to="/promotions" className="inline-flex items-center gap-1.5 text-xs text-slate-400 mb-3">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Agency
      </Link>
      <div className="flex items-center gap-2 mb-3">
        <Users className="w-5 h-5 text-yellow-400" />
        <h1 className="font-heading text-xl font-black">Subordinate data</h1>
      </div>

      {/* Scope tabs */}
      <div className="grid grid-cols-3 gap-1.5 mb-3">
        {[
          { id: "direct", label: "Direct (L1)" },
          { id: "team", label: "Team (L2+L3)" },
          { id: "all", label: "All levels" },
        ].map((t) => (
          <button key={t.id} onClick={() => setScope(t.id)} data-testid={`sub-scope-${t.id}`}
                  className={`py-2 rounded-lg text-[11px] font-bold uppercase tracking-widest border transition-colors ${
                    scope === t.id ? "border-yellow-500 bg-yellow-500/15 text-yellow-300"
                                    : "border-white/10 text-slate-400 hover:text-slate-200"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="relative mb-3">
        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input value={search} onChange={(e) => setSearch(e.target.value)}
               placeholder="Search username…"
               data-testid="sub-search"
               className="w-full bg-black/40 border border-white/10 rounded-lg pl-8 pr-3 py-2 text-xs font-mono outline-none focus:border-yellow-500/50" />
      </div>

      {/* Totals bar */}
      <div className="text-[10px] font-mono text-slate-500 mb-2 flex justify-between">
        <span>Total: <span className="text-yellow-300">{total}</span></span>
        <span>Showing: {filtered.length}</span>
      </div>

      {/* List */}
      {busy && rows.length === 0 ? (
        <div className="flex items-center justify-center py-10 text-slate-400 font-mono text-xs">
          <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading…
        </div>
      ) : filtered.length === 0 ? (
        <div className="card-surface rounded-xl p-6 text-center text-slate-500 text-sm">
          No subordinates yet. Share your invitation code to build your team.
        </div>
      ) : (
        <div className="space-y-2" data-testid="sub-list">
          {filtered.map((r) => {
            const meta = LEVEL_META[r.level] || LEVEL_META[1];
            return (
              <div key={r.id} className="rounded-xl border border-white/5 bg-black/30 p-3">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded ${meta.bg} ${meta.color} border ${meta.border}`}>
                      {meta.label}
                    </span>
                    <span className="text-sm font-semibold truncate">@{r.username}</span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500 shrink-0">
                    {new Date(r.joined_at).toLocaleDateString()}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                  <MetricPill label="Turnover" value={formatINR(r.total_wagered)} accent="text-yellow-300" />
                  <MetricPill label="Recharge" value={formatINR(r.total_recharge)} accent="text-emerald-300" />
                  <MetricPill label="Bets" value={r.bets_played} accent="text-slate-100" />
                  <MetricPill label="You earned" value={formatINR(r.commission_from)} accent="text-fuchsia-300" />
                </div>
                {r.first_deposit_received && (
                  <div className="mt-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[9px] font-bold text-emerald-300 uppercase tracking-widest">
                    <Wallet className="w-2.5 h-2.5" /> First deposit done
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Load more */}
      {rows.length < total && (
        <div className="mt-4 text-center">
          <button onClick={() => load({ scope, skip, append: true })}
                  disabled={busy}
                  data-testid="sub-load-more"
                  className="px-5 py-2 rounded-md text-xs border border-white/10 text-slate-300 hover:bg-white/5 inline-flex items-center gap-2">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            Load more
          </button>
        </div>
      )}
    </div>
  );
}

function MetricPill({ label, value, accent }) {
  return (
    <div className="rounded-lg bg-black/40 border border-white/5 px-2 py-1.5">
      <div className="text-[9px] uppercase tracking-widest text-slate-500">{label}</div>
      <div className={`font-mono text-sm font-bold ${accent} tabular-nums truncate`}>{value}</div>
    </div>
  );
}

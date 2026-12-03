import { useEffect, useState } from "react";
import { Search, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";

const inr = (v) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

function Row({ k, v, tone, testid }) {
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0 text-sm">
      <span className="text-slate-500">{k}</span>
      <span className={`font-mono font-semibold ${tone || "text-slate-900"}`} data-testid={testid}>{v}</span>
    </div>
  );
}

function PlayerCard({ p }) {
  const net = (v) => (v > 0 ? "text-emerald-700" : v < 0 ? "text-red-700" : "text-slate-900");
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4" data-testid={`lookup-card-${p.uid}`}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <div className="font-semibold text-slate-900 truncate">@{p.username}</div>
          <div className="text-xs text-slate-500 truncate">UID {p.uid} · {p.email}</div>
        </div>
        <div className="flex gap-1 flex-wrap justify-end">
          <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">{p.role || "player"}</span>
          {p.is_demo && <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-sky-100 text-sky-700">demo</span>}
          {p.banned && <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-red-100 text-red-700">banned</span>}
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-x-6">
        <div>
          <Row k="Balance" v={inr(p.balance)} testid="lookup-balance" />
          <Row k={`Total recharge (${p.deposit_count})`} v={inr(p.deposits)} tone="text-emerald-700" testid="lookup-deposits" />
          <Row k="Total withdrawn" v={inr(p.withdrawals)} tone="text-red-700" testid="lookup-withdrawals" />
          <Row k="Withdrawal pending" v={inr(p.withdraw_pending)} testid="lookup-wd-pending" />
          <Row k="Recharge − withdrawn" v={inr(p.cash_net)} tone={net(p.cash_net)} testid="lookup-cash-net" />
        </div>
        <div>
          <Row k={`Wagered (${p.plays.toLocaleString()} plays)`} v={inr(p.wagered)} testid="lookup-wagered" />
          <Row k="Game result for player" v={`${p.game_net > 0 ? "+" : ""}${inr(p.game_net)}`} tone={net(p.game_net)} testid="lookup-game-net" />
          <Row k="Turnover done / needed" v={`${inr(p.turnover_done)} / ${inr(p.turnover_required)}`} />
          <Row k="Invited by" v={p.referred_by ? `@${p.referred_by}` : "—"} />
          <Row k="Direct invites" v={p.direct_referrals} />
        </div>
      </div>
      <div className="text-[10px] text-slate-400 mt-2">Joined {p.created_at ? new Date(p.created_at).toLocaleDateString() : "—"}</div>
    </div>
  );
}

export const PlayerLookupAdmin = () => {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(null);

  useEffect(() => {
    if (!term) return undefined;
    let alive = true;
    const load = async (first) => {
      if (first) setBusy(true);
      try {
        const r = await api.get(`/admin/players/lookup?q=${encodeURIComponent(term)}`);
        if (alive) { setItems(r.data.items); setAt(new Date()); }
      } catch (e) { if (first) toast.error(errorText(e)); }
      finally { if (first && alive) setBusy(false); }
    };
    load(true);
    const t = setInterval(() => load(false), 10000);
    return () => { alive = false; clearInterval(t); };
  }, [term]);

  return (
    <div className="space-y-4 max-w-4xl" data-testid="admin-lookup-section">
      <form onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="UID (e.g. 9DD97C89), username or email"
                 data-testid="lookup-input" className="w-full bg-white border border-slate-300 rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-900 outline-none focus:border-amber-500" />
        </div>
        <button type="submit" data-testid="lookup-submit" className="btn-gold px-5 rounded-lg text-sm">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Search"}
        </button>
      </form>
      {at && (
        <div className="text-[11px] text-slate-500 inline-flex items-center gap-1" data-testid="lookup-live">
          <RefreshCw className="w-3 h-3" /> Live, updates every 10s · {at.toLocaleTimeString()}
        </div>
      )}
      {items && items.length === 0 && <div className="text-sm text-slate-500" data-testid="lookup-empty">No player found</div>}
      {items?.map((p) => <PlayerCard key={p.id} p={p} />)}
    </div>
  );
};

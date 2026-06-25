import { useEffect, useState } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { Navigate } from "react-router-dom";
import { formatINR } from "../lib/format";
import { Settings, Coins, TrendingUp, Users, Dices, Shield, CreditCard, CheckCircle2, AlertCircle, Search, Network, Gift } from "lucide-react";
import { toast } from "sonner";

export default function Admin() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(null);
  const [rtpInput, setRtpInput] = useState("");
  const [stripeKey, setStripeKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [savingStripe, setSavingStripe] = useState(false);

  const load = async () => {
    try {
      const [s, st] = await Promise.all([
        api.get("/admin/settings"),
        api.get("/admin/stats"),
      ]);
      setSettings(s.data);
      setRtpInput(String(s.data.rtp));
      setData(st.data);
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  useEffect(() => { if (user?.role === "admin") load(); }, [user]);

  if (user && user.role !== "admin") return <Navigate to="/games" replace />;

  const save = async () => {
    const v = parseFloat(rtpInput);
    if (isNaN(v) || v < 0.80 || v > 1.00) return toast.error("Payout factor must be between 0.80 and 1.00");
    setSaving(true);
    try {
      await api.put("/admin/settings", { rtp: v });
      toast.success(`Payout factor updated to ${v}`);
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setSaving(false); }
  };

  const saveStripe = async () => {
    if (stripeKey.trim().length < 10) return toast.error("Enter a valid Stripe secret key (sk_...)");
    setSavingStripe(true);
    try {
      await api.put("/admin/stripe-key", { stripe_api_key: stripeKey.trim() });
      toast.success("Stripe key saved. Payments are now live.");
      setStripeKey("");
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setSavingStripe(false); }
  };

  const seed = async () => {
    try {
      await api.post("/admin/seed-demos");
      toast.success("Demo bets ensured");
      load();
    } catch (e) { toast.error(errorText(e)); }
  };

  if (!data || !settings) return <div className="text-slate-400 font-mono">Loading admin…</div>;

  const s = data.stats;

  return (
    <div>
      <div className="flex items-end justify-between gap-4 mb-8">
        <div>
          <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// admin · private</span>
          <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2 inline-flex items-center gap-3">
            <Shield className="w-8 h-8 text-yellow-400" /> Control panel
          </h1>
        </div>
        <button onClick={seed} data-testid="admin-seed-btn" className="px-4 py-2 rounded-md text-xs font-semibold uppercase tracking-widest border border-white/10 text-slate-300 hover:bg-white/5">
          Seed demos
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
        <StatCard icon={<Users className="w-5 h-5" />} label="Users" value={s.users} testid="stat-users" />
        <StatCard icon={<Dices className="w-5 h-5" />} label="Bets total" value={s.bets_total} testid="stat-bets" />
        <StatCard icon={<TrendingUp className="w-5 h-5" />} label="House rake" value={formatINR(s.house_rake_total)} testid="stat-rake" />
        <StatCard icon={<Coins className="w-5 h-5" />} label="Coins in play" value={formatINR(s.coins_in_circulation)} testid="stat-coins" />
        <StatCard label="Open" value={s.bets_open} />
        <StatCard label="Picking" value={s.bets_picking} />
        <StatCard label="Completed" value={s.bets_completed} />
        <StatCard label="Quickplay" value={s.bets_quickplay} />
      </div>

      {/* Stripe key */}
      <div className="card-surface rounded-2xl p-6 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <CreditCard className="w-4 h-4 text-yellow-400" />
          <h2 className="font-heading font-bold text-lg">Stripe payments</h2>
          {settings.stripe_configured ? (
            <span className="ml-auto inline-flex items-center gap-1 text-xs text-emerald-400 font-mono">
              <CheckCircle2 className="w-3.5 h-3.5" /> Configured · {settings.stripe_key_masked}
            </span>
          ) : (
            <span className="ml-auto inline-flex items-center gap-1 text-xs text-amber-400 font-mono">
              <AlertCircle className="w-3.5 h-3.5" /> Not configured
            </span>
          )}
        </div>
        <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Stripe secret key</label>
        <div className="mt-2 flex gap-3">
          <input
            type="password"
            placeholder="sk_live_… or sk_test_…"
            value={stripeKey}
            onChange={(e) => setStripeKey(e.target.value)}
            data-testid="admin-stripe-key"
            className="flex-1 bg-black/40 border border-white/10 rounded-lg px-4 py-2 font-mono text-sm outline-none focus:border-yellow-500"
          />
          <button onClick={saveStripe} disabled={savingStripe} data-testid="admin-stripe-save"
                  className="btn-gold px-6 py-2.5 rounded-md text-sm">
            {savingStripe ? "Saving…" : "Save"}
          </button>
        </div>
        <p className="text-xs text-slate-500 mt-3 font-mono">
          Used for INR top-ups. Stored encrypted at rest. Get yours at dashboard.stripe.com/apikeys.
        </p>
      </div>

      {/* Payout factor */}
      <div className="card-surface rounded-2xl p-6 mb-10">
        <div className="flex items-center gap-2 mb-4">
          <Settings className="w-4 h-4 text-yellow-400" />
          <h2 className="font-heading font-bold text-lg">Payout factor</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
          <div>
            <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Multiplier (0.80–1.00)</label>
            <div className="mt-2 flex items-center gap-3">
              <input
                type="number"
                step="0.01"
                min="0.80"
                max="1.00"
                value={rtpInput}
                onChange={(e) => setRtpInput(e.target.value)}
                data-testid="admin-rtp-input"
                className="bg-black/40 border border-white/10 rounded-lg px-4 py-2 font-mono text-lg w-32 outline-none focus:border-yellow-500"
              />
              <span className="text-slate-500 text-sm font-mono">winner gets {(parseFloat(rtpInput || 0) * 2 * 100).toFixed(0)}% of pot</span>
            </div>
          </div>
          <button onClick={save} disabled={saving} data-testid="admin-rtp-save" className="btn-gold px-6 py-2.5 rounded-md text-sm">
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
        <p className="text-xs text-slate-500 mt-4 font-mono">Default: {settings.default_rtp} · Currency: {settings.currency.toUpperCase()}</p>
      </div>

      <div className="card-surface rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/5 flex items-center justify-between">
          <h2 className="font-heading font-bold text-lg">Recent bets</h2>
        </div>
        {data.recent_bets.length === 0 ? (
          <div className="px-6 py-10 text-center text-slate-400 text-sm">No bets yet.</div>
        ) : (
          <div className="divide-y divide-white/5" data-testid="admin-recent-bets">
            {data.recent_bets.map((b) => (
              <div key={b.id} className="grid grid-cols-12 px-6 py-3 items-center text-sm gap-4">
                <div className="col-span-2 font-mono text-xs text-slate-500 truncate">{b.id.slice(-8)}</div>
                <div className="col-span-2 capitalize">{b.game}</div>
                <div className="col-span-3 truncate">@{b.creator}{b.opponent ? ` vs @${b.opponent}` : ""}</div>
                <div className="col-span-2 font-mono">{formatINR(b.stake)}</div>
                <div className="col-span-2 font-mono text-emerald-400">{b.house_rake != null ? formatINR(b.house_rake) : "—"}</div>
                <div className="col-span-1 text-xs font-mono uppercase text-right text-slate-400">{b.status}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <InviteTreeBrowser />
    </div>
  );
}

function InviteTreeBrowser() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [tree, setTree] = useState(null);
  const [crediting, setCrediting] = useState(false);

  const search = async () => {
    if (q.trim().length < 1) return;
    try {
      const r = await api.get(`/admin/users/search?q=${encodeURIComponent(q.trim())}`);
      setResults(r.data.users);
    } catch (e) { toast.error(errorText(e)); }
  };

  const open = async (uid) => {
    try {
      const r = await api.get(`/admin/users/${uid}/tree`);
      setTree(r.data);
    } catch (e) { toast.error(errorText(e)); }
  };

  const creditNow = async () => {
    setCrediting(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const r = await api.post("/admin/commissions/credit-now", { date_key: today });
      toast.success(`Paid ₹${r.data.total_credited} to ${r.data.users_paid} users`);
    } catch (e) { toast.error(errorText(e)); }
    finally { setCrediting(false); }
  };

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-invite-tree">
      <div className="flex items-center gap-2 mb-4">
        <Network className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Invite tree & commissions</h2>
        <button onClick={creditNow} disabled={crediting} data-testid="admin-credit-now"
                className="ml-auto px-4 py-1.5 rounded-md text-xs border border-yellow-500/40 bg-yellow-500/10 text-yellow-300 hover:bg-yellow-500/20 inline-flex items-center gap-1.5">
          <Gift className="w-3.5 h-3.5" /> {crediting ? "Crediting…" : "Credit pending now"}
        </button>
      </div>

      <div className="flex gap-2 mb-4">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
          placeholder="Search by username / email / referral code"
          data-testid="admin-tree-search"
          className="flex-1 bg-black/40 border border-white/10 rounded-lg px-4 py-2 font-mono text-sm outline-none focus:border-yellow-500"
        />
        <button onClick={search} data-testid="admin-tree-search-btn" className="px-4 py-2 rounded-md text-xs border border-white/10 text-slate-300 hover:bg-white/5 inline-flex items-center gap-2">
          <Search className="w-3.5 h-3.5" /> Search
        </button>
      </div>

      {results.length > 0 && (
        <div className="space-y-1 mb-4">
          {results.map((u) => (
            <button key={u.id} onClick={() => open(u.id)} className="w-full text-left p-2 rounded-md border border-white/5 hover:bg-white/5 flex items-center justify-between text-sm">
              <span>@{u.username} · {u.email}</span>
              <span className="font-mono text-xs text-yellow-300">{u.referral_code}</span>
            </button>
          ))}
        </div>
      )}

      {tree && (
        <div className="space-y-4 mt-4" data-testid="admin-tree-view">
          <div className="p-4 rounded-lg bg-black/30 border border-yellow-500/20">
            <div className="text-xs uppercase tracking-widest text-slate-400">User</div>
            <div className="font-heading text-xl font-bold mt-1">@{tree.user.username}</div>
            <div className="text-xs font-mono text-slate-500 mt-1">
              code <span className="text-yellow-300">{tree.user.referral_code}</span>
              {tree.user.referred_by ? <> · referred by @{tree.user.referred_by}</> : null}
              {" · lifetime commission "}
              <span className="text-emerald-300">{formatINR(tree.user.commission_earned_total)}</span>
            </div>
          </div>
          {[1, 2, 3].map((lvl) => {
            const list = lvl === 1 ? tree.l1 : lvl === 2 ? tree.l2 : tree.l3;
            const colors = { 1: "emerald", 2: "sky", 3: "violet" }[lvl];
            return (
              <div key={lvl} className="p-4 rounded-lg bg-black/20 border border-white/5">
                <div className={`text-xs uppercase tracking-widest mb-3 font-mono text-${colors}-300`}>
                  Level {lvl} · {list.length} members
                </div>
                {list.length === 0 && <div className="text-xs font-mono text-slate-500">none</div>}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {list.map((m) => (
                    <div key={m.id} className="text-xs p-2 rounded-md border border-white/5">
                      <div>@{m.username}</div>
                      <div className="text-slate-500 font-mono text-[10px]">
                        {m.bets_played || 0} bets · {formatINR(m.total_wagered || 0)} wagered
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StatCard({ icon, label, value, testid }) {
  return (
    <div className="card-surface rounded-xl p-5" data-testid={testid}>
      {icon && <div className="text-yellow-400 mb-2">{icon}</div>}
      <div className="text-xs uppercase tracking-widest text-slate-500">{label}</div>
      <div className="font-mono text-2xl text-slate-100 mt-1 font-semibold">{value}</div>
    </div>
  );
}

import { useEffect, useState } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { Navigate } from "react-router-dom";
import { formatINR } from "../lib/format";
import { Settings, Coins, TrendingUp, Users, Dices, Shield, CreditCard, CheckCircle2, AlertCircle, Search, Network, Gift, Wallet as WalletIcon, Smartphone, XCircle, Trash2, Plus, Edit, Clock, Image as ImageIcon, Banknote, FileText, Mail, UserCog, BarChart3, KeyRound, Headphones, Send, Award, Copy, ArrowDownToLine, ArrowUpFromLine, Menu, X } from "lucide-react";
import { toast } from "sonner";
import ReferralTreeAdmin from "../components/admin/ReferralTreeAdmin";

// Admin sidebar menu — each entry is a section name + component group
const ADMIN_SECTIONS = [
  { id: "dashboard", label: "Dashboard",  iconName: "BarChart3" },
  { id: "live",      label: "Live games", iconName: "Dices" },
  { id: "recharge",  label: "Recharges",  iconName: "ArrowDownToLine" },
  { id: "withdraw",  label: "Withdrawals", iconName: "ArrowUpFromLine" },
  { id: "users",     label: "Users",      iconName: "Users" },
  { id: "wager",     label: "Wager points", iconName: "Award" },
  { id: "referral",  label: "Referral tree", iconName: "Network" },
  { id: "settings",  label: "Settings",   iconName: "Settings" },
  { id: "audit",     label: "Audit logs", iconName: "FileText" },
];

export default function Admin() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(null);
  const [rtpInput, setRtpInput] = useState("");
  const [stripeKey, setStripeKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [savingStripe, setSavingStripe] = useState(false);
  const [section, setSection] = useState(() => {
    const h = (typeof window !== "undefined" && window.location.hash || "").replace("#", "");
    return ADMIN_SECTIONS.find((s) => s.id === h) ? h : "dashboard";
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") window.location.hash = section;
  }, [section]);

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
  const ICON_MAP = { BarChart3, Dices, ArrowDownToLine, ArrowUpFromLine, Users, Award, Network, Settings, FileText };

  return (
    <div className="flex min-h-screen relative bg-slate-50 text-slate-900" data-testid="admin-root">
      {/* Mobile menu toggle */}
      <button
        onClick={() => setSidebarOpen((v) => !v)}
        className="lg:hidden fixed top-3 left-3 z-50 w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-lg"
        data-testid="admin-sidebar-toggle"
      >
        {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
      </button>

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 h-screen w-64 bg-white border-r border-slate-200 z-40 overflow-y-auto transition-transform shadow-sm ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
        data-testid="admin-sidebar"
      >
        <div className="p-5 border-b border-slate-200 flex items-center gap-2">
          <div className="w-8 h-8 rounded-md bg-slate-900 text-white flex items-center justify-center">
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.3em] text-slate-500 font-bold">// admin</div>
            <div className="font-bold text-base leading-none mt-0.5">CoinClash</div>
          </div>
        </div>
        <nav className="p-3 space-y-1">
          {ADMIN_SECTIONS.map((sec) => {
            const Icon = ICON_MAP[sec.iconName] || Settings;
            const active = section === sec.id;
            return (
              <button
                key={sec.id}
                onClick={() => { setSection(sec.id); setSidebarOpen(false); }}
                data-testid={`admin-nav-${sec.id}`}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  active
                    ? "bg-slate-900 text-white font-semibold"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="p-3 mt-2 border-t border-slate-200">
          <button onClick={seed} data-testid="admin-seed-btn"
                  className="w-full px-3 py-2 rounded-md text-[10px] uppercase tracking-widest border border-slate-200 text-slate-500 hover:bg-slate-100">
            Seed demos
          </button>
        </div>
      </aside>

      {sidebarOpen && (
        <div onClick={() => setSidebarOpen(false)}
             className="lg:hidden fixed inset-0 bg-black/30 backdrop-blur-sm z-30"
             data-testid="admin-sidebar-overlay" />
      )}

      {/* Main content */}
      <main className="flex-1 px-4 sm:px-8 py-6 lg:py-10 max-w-7xl mx-auto w-full" data-testid="admin-main">
        <div className="flex items-end justify-between gap-4 mb-8 pl-12 lg:pl-0">
          <div>
            <span className="text-xs uppercase tracking-[0.25em] text-slate-500 font-bold font-mono">// admin · private</span>
            <h1 className="text-2xl sm:text-3xl font-black mt-2 capitalize text-slate-900" data-testid="admin-section-title">
              {ADMIN_SECTIONS.find((x) => x.id === section)?.label || "Dashboard"}
            </h1>
          </div>
        </div>

        {section === "dashboard" && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-10" data-testid="admin-dashboard-stats">
            <StatCard icon={<Users className="w-5 h-5" />} label="Users" value={s.users} testid="stat-users" />
            <StatCard icon={<Dices className="w-5 h-5" />} label="Bets total" value={s.bets_total} testid="stat-bets" />
            <StatCard icon={<TrendingUp className="w-5 h-5" />} label="House rake" value={formatINR(s.house_rake_total)} testid="stat-rake" />
            <StatCard icon={<Coins className="w-5 h-5" />} label="Coins in play" value={formatINR(s.coins_in_circulation)} testid="stat-coins" />
            <StatCard label="Open" value={s.bets_open} />
            <StatCard label="Picking" value={s.bets_picking} />
            <StatCard label="Completed" value={s.bets_completed} />
            <StatCard label="Quickplay" value={s.bets_quickplay} />
          </div>
        )}


      {section === "dashboard" && (
        <>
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
              <input type="password" placeholder="sk_live_… or sk_test_…" value={stripeKey}
                     onChange={(e) => setStripeKey(e.target.value)} data-testid="admin-stripe-key"
                     className="flex-1 bg-black/40 border border-white/10 rounded-lg px-4 py-2 font-mono text-sm outline-none focus:border-yellow-500" />
              <button onClick={saveStripe} disabled={savingStripe} data-testid="admin-stripe-save"
                      className="btn-gold px-6 py-2.5 rounded-md text-sm">
                {savingStripe ? "Saving…" : "Save"}
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-3 font-mono">Used for INR top-ups. Stored encrypted at rest. Get yours at dashboard.stripe.com/apikeys.</p>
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
                  <input type="number" step="0.01" min="0.80" max="1.00" value={rtpInput}
                         onChange={(e) => setRtpInput(e.target.value)} data-testid="admin-rtp-input"
                         className="bg-black/40 border border-white/10 rounded-lg px-4 py-2 font-mono text-lg w-32 outline-none focus:border-yellow-500" />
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
        </>
      )}

      {section === "live" && (
        <div className="space-y-6">
          <GameProbabilityPanel />
          <LiveBettingPanel />
          <LiveOverridePanel />
          <BotInflationPanel />
        </div>
      )}

      {section === "recharge" && (
        <div className="space-y-6">
          <PaymentChannelsAdmin />
          <ManualPaymentsAdmin />
          <FirstDepositBonusAdmin />
        </div>
      )}

      {section === "withdraw" && <WithdrawalsAdmin />}

      {section === "users" && (
        <div className="space-y-6">
          <AllUsersAdmin />
          <UserEditorAdmin />
        </div>
      )}

      {section === "wager" && <WagerPointsAdmin />}

      {section === "referral" && (
        <div className="space-y-6">
          <ReferralTreeAdmin />
          <InviteTreeBrowser />
        </div>
      )}

      {section === "settings" && (
        <div className="space-y-6">
          <EmailSettingsAdmin />
          <SupportConfigAdmin />
          <ManagerCommissionAdmin />
        </div>
      )}

      {section === "audit" && <AuditLogsAdmin />}
      </main>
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


function PaymentChannelsAdmin() {
  const [channels, setChannels] = useState([]);
  const [editing, setEditing] = useState(null); // channel object or 'new'

  const load = async () => {
    try { const r = await api.get("/admin/payment-channels"); setChannels(r.data.channels); }
    catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => { load(); }, []);

  const del = async (id) => {
    if (!window.confirm("Delete this channel?")) return;
    try { await api.delete(`/admin/payment-channels/${id}`); toast.success("Deleted"); load(); }
    catch (e) { toast.error(errorText(e)); }
  };

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-channels">
      <div className="flex items-center gap-2 mb-4">
        <Smartphone className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Payment channels</h2>
        <button onClick={() => setEditing({})} data-testid="admin-channel-new"
                className="ml-auto px-4 py-1.5 rounded-md text-xs border border-yellow-500/40 bg-yellow-500/10 text-yellow-300 hover:bg-yellow-500/20 inline-flex items-center gap-1.5">
          <Plus className="w-3.5 h-3.5" /> New channel
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs uppercase tracking-widest text-slate-500 font-mono">
            <tr><th className="text-left py-2 px-3">Name</th><th className="text-left py-2 px-3">Type</th><th className="text-left py-2 px-3">UPI / Account</th><th className="text-right py-2 px-3">Min – Max</th><th className="text-center py-2 px-3">Status</th><th></th></tr>
          </thead>
          <tbody>
            {channels.length === 0 && (
              <tr><td colSpan={6} className="py-6 text-center text-slate-500 text-sm font-mono">No channels yet — click "New channel" to add the first one.</td></tr>
            )}
            {channels.map((c) => (
              <tr key={c.id} className="border-t border-white/5" data-testid={`admin-channel-row-${c.id}`}>
                <td className="py-3 px-3 font-medium">{c.name}</td>
                <td className="py-3 px-3 text-xs font-mono text-slate-400 uppercase">{c.type}</td>
                <td className="py-3 px-3 text-xs font-mono text-slate-400">{c.upi_id || "—"}</td>
                <td className="py-3 px-3 text-right text-xs font-mono">₹{c.min_amount.toLocaleString()} – ₹{c.max_amount.toLocaleString()}</td>
                <td className="py-3 px-3 text-center">
                  {c.enabled
                    ? <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">enabled</span>
                    : <span className="text-xs px-2 py-0.5 rounded-full bg-slate-500/15 text-slate-300 border border-slate-500/30">disabled</span>
                  }
                </td>
                <td className="py-3 px-3 text-right">
                  <button onClick={() => setEditing(c)} className="text-slate-300 hover:text-yellow-300 p-1" title="Edit" data-testid={`admin-channel-edit-${c.id}`}><Edit className="w-4 h-4" /></button>
                  <button onClick={() => del(c.id)} className="text-slate-300 hover:text-red-400 p-1 ml-2" title="Delete"><Trash2 className="w-4 h-4" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing !== null && (
        <ChannelEditModal channel={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
    </div>
  );
}

function ChannelEditModal({ channel, onClose, onSaved }) {
  const isNew = !channel.id;
  const [form, setForm] = useState({
    name: channel.name || "",
    type: channel.type || "manual_upi",
    enabled: channel.enabled !== false,
    display_order: channel.display_order || 0,
    qr_image_url: channel.qr_image_url || "",
    upi_id: channel.upi_id || "",
    account_name: channel.account_name || "",
    instructions: channel.instructions || "",
    min_amount: channel.min_amount || 100,
    max_amount: channel.max_amount || 100000,
    fixed_amounts: (channel.fixed_amounts || [100, 500, 1000, 2000, 5000]).join(","),
  });
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        ...form,
        min_amount: Number(form.min_amount) || 1,
        max_amount: Number(form.max_amount) || 100000,
        fixed_amounts: form.fixed_amounts.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => n > 0),
      };
      if (isNew) await api.post("/admin/payment-channels", payload);
      else await api.put(`/admin/payment-channels/${channel.id}`, payload);
      toast.success(isNew ? "Channel created" : "Channel updated");
      onSaved();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur flex items-center justify-center p-4" onClick={onClose}>
      <form onSubmit={save} onClick={(e) => e.stopPropagation()} data-testid="channel-edit-modal"
            className="card-surface rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-3">
        <h3 className="font-heading text-xl font-black mb-2">{isNew ? "New channel" : `Edit ${form.name}`}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} testid="ch-name" />
          <SelectField label="Type" value={form.type} onChange={(v) => setForm({ ...form, type: v })}
                      options={[["manual_upi", "UPI / Bank"], ["manual_usdt", "USDT TRC-20 (manual)"], ["nowpayments", "NOWPayments (crypto auto)"], ["razorpay", "Razorpay (coming soon)"], ["stripe", "Stripe"], ["custom", "Custom gateway"]]} testid="ch-type" />
          <Field label="UPI ID" value={form.upi_id} onChange={(v) => setForm({ ...form, upi_id: v })} testid="ch-upi" />
          <Field label="Account name" value={form.account_name} onChange={(v) => setForm({ ...form, account_name: v })} testid="ch-account" />
          <Field label="QR image URL" value={form.qr_image_url} onChange={(v) => setForm({ ...form, qr_image_url: v })} className="sm:col-span-2" testid="ch-qr" />
          <Field label="Min amount (₹)" type="number" value={form.min_amount} onChange={(v) => setForm({ ...form, min_amount: v })} testid="ch-min" />
          <Field label="Max amount (₹)" type="number" value={form.max_amount} onChange={(v) => setForm({ ...form, max_amount: v })} testid="ch-max" />
          <Field label="Fixed amounts (comma-separated)" value={form.fixed_amounts} onChange={(v) => setForm({ ...form, fixed_amounts: v })} className="sm:col-span-2" testid="ch-fixed" />
          <Field label="Display order" type="number" value={form.display_order} onChange={(v) => setForm({ ...form, display_order: v })} testid="ch-order" />
          <div className="flex items-end">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                     className="w-4 h-4" data-testid="ch-enabled" />
              <span>Enabled (visible to users)</span>
            </label>
          </div>
        </div>
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Instructions</label>
          <textarea value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} rows={3}
                    className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 font-mono text-sm outline-none focus:border-yellow-500"
                    data-testid="ch-instructions" />
        </div>
        <div className="flex gap-2 pt-2">
          <button type="submit" disabled={busy} data-testid="ch-save" className="btn-gold px-6 py-2 rounded-md text-sm">{busy ? "Saving…" : "Save"}</button>
          <button type="button" onClick={onClose} className="px-6 py-2 rounded-md border border-white/10 text-sm text-slate-300 hover:bg-white/5">Cancel</button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, value, onChange, type = "text", className = "", testid }) {
  return (
    <div className={className}>
      <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">{label}</label>
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)}
             data-testid={testid}
             className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 font-mono text-sm outline-none focus:border-yellow-500" />
    </div>
  );
}

function SelectField({ label, value, onChange, options, testid }) {
  return (
    <div>
      <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">{label}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)} data-testid={testid}
              className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 font-mono text-sm outline-none focus:border-yellow-500">
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

function ManualPaymentsAdmin() {
  const [data, setData] = useState({ items: [], counts: { pending: 0, approved: 0, rejected: 0 } });
  const [tab, setTab] = useState("pending");
  const [busy, setBusy] = useState(null);

  const load = async (status = tab) => {
    try { const r = await api.get(`/admin/payments/manual?status=${status}&limit=100`); setData(r.data); }
    catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => { load(tab); /* eslint-disable-next-line */ }, [tab]);

  const approve = async (id) => {
    setBusy(id);
    try { await api.post(`/admin/payments/manual/${id}/approve`, { note: null }); toast.success("Approved & coins credited"); load(); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(null); }
  };

  const reject = async (id) => {
    const reason = window.prompt("Reject reason (optional):", "UTR not found");
    if (reason === null) return;
    setBusy(id);
    try { await api.post(`/admin/payments/manual/${id}/reject`, { note: reason }); toast.success("Rejected"); load(); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(null); }
  };

  const statusMeta = {
    pending: { icon: <Clock className="w-3.5 h-3.5" />, color: "text-amber-300" },
    approved: { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "text-emerald-300" },
    rejected: { icon: <XCircle className="w-3.5 h-3.5" />, color: "text-red-300" },
  };

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-manual-payments">
      <div className="flex items-center gap-2 mb-4">
        <WalletIcon className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Recharge approvals</h2>
        <span className="ml-auto text-xs font-mono text-slate-500">
          pending {data.counts.pending} · approved {data.counts.approved} · rejected {data.counts.rejected}
        </span>
      </div>

      <div className="flex gap-2 border-b border-white/5 mb-4">
        {["pending", "approved", "rejected", "all"].map((t) => (
          <button key={t} onClick={() => setTab(t)} data-testid={`mp-tab-${t}`}
                  className={`px-4 py-2 text-xs font-mono uppercase tracking-widest border-b-2 transition-colors ${tab === t ? "border-yellow-500 text-yellow-300" : "border-transparent text-slate-400"}`}>
            {t}{t !== "all" ? ` (${data.counts[t]})` : ""}
          </button>
        ))}
      </div>

      {data.items.length === 0 && (
        <div className="py-10 text-center text-slate-500 text-sm font-mono">No payments in this tab.</div>
      )}

      <div className="space-y-2">
        {data.items.map((p) => {
          const sm = statusMeta[p.status] || statusMeta.pending;
          return (
            <div key={p.id} className="grid grid-cols-12 gap-3 items-center p-3 rounded-lg border border-white/5 bg-black/20" data-testid={`mp-row-${p.id}`}>
              <div className="col-span-12 sm:col-span-3">
                <div className="font-medium">@{p.username}</div>
                <div className="text-[10px] font-mono text-slate-500">{p.channel_name} · {new Date(p.created_at).toLocaleString()}</div>
              </div>
              <div className="col-span-6 sm:col-span-2 font-mono text-xl text-yellow-300">₹{p.amount.toLocaleString()}</div>
              <div className="col-span-6 sm:col-span-3 text-xs">
                <div className="text-[10px] uppercase text-slate-500">UTR</div>
                <div className="font-mono break-all">{p.utr}</div>
                {p.note && <div className="text-[10px] text-slate-500 mt-1">note: {p.note}</div>}
              </div>
              <div className="col-span-6 sm:col-span-1">
                {p.screenshot_url && (
                  <a href={p.screenshot_url} target="_blank" rel="noreferrer" className="text-xs text-sky-300 inline-flex items-center gap-1 hover:underline">
                    <ImageIcon className="w-3.5 h-3.5" /> Proof
                  </a>
                )}
              </div>
              <div className="col-span-6 sm:col-span-1">
                <span className={`inline-flex items-center gap-1.5 text-xs font-mono uppercase ${sm.color}`}>{sm.icon} {p.status}</span>
              </div>
              <div className="col-span-12 sm:col-span-2 text-right">
                {p.status === "pending" ? (
                  <div className="inline-flex gap-2">
                    <button onClick={() => approve(p.id)} disabled={busy === p.id} data-testid={`mp-approve-${p.id}`}
                            className="px-3 py-1.5 rounded-md text-xs bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button onClick={() => reject(p.id)} disabled={busy === p.id} data-testid={`mp-reject-${p.id}`}
                            className="px-3 py-1.5 rounded-md text-xs bg-red-500/15 text-red-300 border border-red-500/30 hover:bg-red-500/25 inline-flex items-center gap-1.5">
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                ) : p.review_note ? (
                  <div className="text-[10px] font-mono text-slate-500">"{p.review_note}"</div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}


function WithdrawalsAdmin() {
  const [data, setData] = useState({ items: [], counts: { pending: 0, approved: 0, rejected: 0 } });
  const [tab, setTab] = useState("pending");
  const [busy, setBusy] = useState(null);

  const load = async (status = tab) => {
    try { const r = await api.get(`/admin/withdrawals?status=${status}&limit=100`); setData(r.data); }
    catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => { load(tab); /* eslint-disable-next-line */ }, [tab]);

  const approve = async (id) => {
    const utr = window.prompt("UTR / Reference of the payout (optional):", "");
    if (utr === null) return;
    setBusy(id);
    try { await api.post(`/admin/withdrawals/${id}/approve`, { paid_utr: utr || null, note: null }); toast.success("Approved — payout confirmed"); load(); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(null); }
  };
  const reject = async (id) => {
    const reason = window.prompt("Reject reason:", "Could not process");
    if (reason === null) return;
    setBusy(id);
    try { await api.post(`/admin/withdrawals/${id}/reject`, { note: reason }); toast.success("Rejected — coins refunded"); load(); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(null); }
  };

  const statusMeta = {
    pending: { icon: <Clock className="w-3.5 h-3.5" />, color: "text-amber-300" },
    approved: { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "text-emerald-300" },
    rejected: { icon: <XCircle className="w-3.5 h-3.5" />, color: "text-red-300" },
  };

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-withdrawals">
      <div className="flex items-center gap-2 mb-4">
        <Banknote className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Withdrawal approvals</h2>
        <span className="ml-auto text-xs text-slate-500">pending {data.counts.pending} · approved {data.counts.approved} · rejected {data.counts.rejected}</span>
      </div>
      <div className="flex gap-2 border-b border-white/5 mb-4">
        {["pending", "approved", "rejected", "all"].map((t) => (
          <button key={t} onClick={() => setTab(t)} data-testid={`wd-tab-${t}`}
                  className={`px-4 py-2 text-xs uppercase tracking-widest border-b-2 transition-colors ${tab === t ? "border-yellow-500 text-yellow-300" : "border-transparent text-slate-400"}`}>
            {t}{t !== "all" ? ` (${data.counts[t]})` : ""}
          </button>
        ))}
      </div>
      {data.items.length === 0 && (
        <div className="py-10 text-center text-slate-500 text-sm">No withdrawals in this tab.</div>
      )}
      <div className="space-y-2">
        {data.items.map((w) => {
          const sm = statusMeta[w.status] || statusMeta.pending;
          return (
            <div key={w.id} className="grid grid-cols-12 gap-3 items-center p-3 rounded-lg border border-white/5 bg-black/20" data-testid={`wd-row-${w.id}`}>
              <div className="col-span-12 sm:col-span-3">
                <div className="font-medium">@{w.username}</div>
                <div className="text-[10px] text-slate-500">{new Date(w.created_at).toLocaleString()}</div>
              </div>
              <div className="col-span-6 sm:col-span-2 text-xl text-yellow-300">₹{w.amount.toLocaleString()}</div>
              <div className="col-span-6 sm:col-span-3 text-xs">
                <div className="text-[10px] uppercase text-slate-500">UPI</div>
                <div className="break-all">{w.upi_id}</div>
                <div className="text-[10px] text-slate-500 mt-0.5">{w.account_name}</div>
              </div>
              <div className="col-span-6 sm:col-span-2 text-xs text-slate-400">
                {w.review_note && <div>note: {w.review_note}</div>}
                {w.paid_utr && <div className="text-emerald-300">UTR: {w.paid_utr}</div>}
              </div>
              <div className="col-span-6 sm:col-span-2 text-right">
                {w.status === "pending" ? (
                  <div className="inline-flex gap-2">
                    <button onClick={() => approve(w.id)} disabled={busy === w.id} data-testid={`wd-approve-${w.id}`}
                            className="px-3 py-1.5 rounded-md text-xs bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Paid
                    </button>
                    <button onClick={() => reject(w.id)} disabled={busy === w.id} data-testid={`wd-reject-${w.id}`}
                            className="px-3 py-1.5 rounded-md text-xs bg-red-500/15 text-red-300 border border-red-500/30 hover:bg-red-500/25 inline-flex items-center gap-1.5">
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                ) : (
                  <span className={`inline-flex items-center gap-1.5 text-xs uppercase ${sm.color}`}>{sm.icon} {w.status}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AuditLogsAdmin() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    (async () => {
      try { const r = await api.get("/admin/audit-logs?limit=50"); setItems(r.data.items); }
      catch (e) { toast.error(errorText(e)); }
    })();
  }, []);
  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-audit-logs">
      <div className="flex items-center gap-2 mb-4">
        <FileText className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Audit log</h2>
        <span className="ml-auto text-xs text-slate-500">{items.length} recent actions</span>
      </div>
      {items.length === 0 && (
        <div className="py-6 text-center text-slate-500 text-sm">No admin actions logged yet.</div>
      )}
      <div className="space-y-1">
        {items.map((r) => (
          <div key={r.id} className="grid grid-cols-12 gap-2 text-xs px-3 py-2 rounded border border-white/5 bg-black/20">
            <div className="col-span-3 text-slate-500">{new Date(r.created_at).toLocaleString()}</div>
            <div className="col-span-2">@{r.actor_username}</div>
            <div className="col-span-3 text-yellow-300 uppercase">{r.action}</div>
            <div className="col-span-3 text-slate-400 break-all">{JSON.stringify(r.target)}</div>
            <div className="col-span-1 text-slate-500">{r.ip}</div>
          </div>
        ))}
      </div>
    </div>
  );
}


function FirstDepositBonusAdmin() {
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try { const r = await api.get("/admin/first-deposit-bonus"); setCfg(r.data); }
    catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => { load(); }, []);
  const save = async () => {
    setBusy(true);
    try {
      await api.put("/admin/first-deposit-bonus", {
        enabled: cfg.enabled,
        percent: Number(cfg.percent),
        min_deposit: Number(cfg.min_deposit),
        max_bonus: Number(cfg.max_bonus),
      });
      toast.success("First-deposit bonus updated");
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  if (!cfg) return null;
  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-first-deposit-bonus">
      <div className="flex items-center gap-2 mb-4">
        <Gift className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">First-deposit bonus</h2>
        <span className="ml-auto text-xs">
          {cfg.enabled
            ? <span className="text-emerald-300">enabled</span>
            : <span className="text-slate-400">disabled</span>}
        </span>
      </div>
      <p className="text-xs text-slate-400 mb-4">
        Applied automatically when an admin approves the user's <b>first manual recharge</b>.
        Formula: <code className="text-yellow-300">bonus = min(amount × percent%, max_bonus)</code>.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Bonus %</label>
          <input type="number" min="0" max="500" value={cfg.percent}
                 onChange={(e) => setCfg({ ...cfg, percent: e.target.value })}
                 data-testid="fdb-percent"
                 className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 outline-none focus:border-yellow-500" />
        </div>
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Min deposit (₹)</label>
          <input type="number" min="1" value={cfg.min_deposit}
                 onChange={(e) => setCfg({ ...cfg, min_deposit: e.target.value })}
                 data-testid="fdb-min"
                 className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 outline-none focus:border-yellow-500" />
        </div>
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Max bonus (₹)</label>
          <input type="number" min="1" value={cfg.max_bonus}
                 onChange={(e) => setCfg({ ...cfg, max_bonus: e.target.value })}
                 data-testid="fdb-max"
                 className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 outline-none focus:border-yellow-500" />
        </div>
        <div className="flex items-end">
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={cfg.enabled}
                   onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })}
                   data-testid="fdb-enabled"
                   className="w-4 h-4" />
            <span>Enabled</span>
          </label>
        </div>
      </div>
      <div className="mt-4 p-3 rounded-lg bg-black/30 border border-yellow-500/20 text-xs">
        Preview: A user who deposits <b className="text-yellow-300">₹500</b> will receive{" "}
        <b className="text-emerald-300">
          ₹{Math.min(Math.round(500 * Number(cfg.percent || 0) / 100), Number(cfg.max_bonus || 0)).toLocaleString()}
        </b>{" "}
        bonus.
      </div>
      <button onClick={save} disabled={busy} data-testid="fdb-save"
              className="btn-gold mt-4 px-6 py-2 rounded-md text-sm">{busy ? "Saving…" : "Save"}</button>
    </div>
  );
}


function EmailSettingsAdmin() {
  const [cfg, setCfg] = useState(null);
  const [pwd, setPwd] = useState("");
  const [resendKey, setResendKey] = useState("");
  const [test, setTest] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try { const r = await api.get("/admin/email-settings"); setCfg(r.data); }
    catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => { load(); }, []);
  const save = async () => {
    if (!cfg) return;
    setBusy(true);
    try {
      await api.put("/admin/email-settings", {
        enabled: !!cfg.enabled,
        provider: cfg.provider || "smtp",
        smtp_host: cfg.smtp_host || "",
        smtp_port: Number(cfg.smtp_port) || 587,
        smtp_user: cfg.smtp_user || "",
        smtp_pass: pwd, // empty means keep existing
        use_tls: cfg.use_tls !== false,
        resend_api_key: resendKey, // empty means keep existing
        from_addr: cfg.from_addr,
        from_name: cfg.from_name || "CoinClash",
      });
      toast.success("Email settings saved");
      setPwd(""); setResendKey(""); load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  const sendTest = async () => {
    if (!test.trim()) return toast.error("Enter a recipient");
    try { await api.post("/admin/email-test", { to: test.trim() }); toast.success("Test email sent"); }
    catch (e) { toast.error(errorText(e)); }
  };
  if (!cfg) return null;
  const provider = cfg.provider || "smtp";
  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-email-settings">
      <div className="flex items-center gap-2 mb-4">
        <Mail className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Email notifications</h2>
        <span className="ml-auto text-xs">
          {cfg.enabled
            ? <span className="text-emerald-300">enabled · {provider}</span>
            : <span className="text-slate-400">disabled</span>}
        </span>
      </div>
      <p className="text-xs text-slate-400 mb-4">
        Used for: forgot-password OTP, recharge approved, withdrawal paid, VIP tier upgrade. Choose Resend (HTTP API, recommended) or any SMTP provider.
      </p>

      {/* Provider toggle */}
      <div className="flex gap-2 mb-5">
        {[{id:"resend",label:"Resend (HTTP)"},{id:"smtp",label:"SMTP"}].map(p => (
          <button key={p.id} type="button" onClick={() => setCfg({ ...cfg, provider: p.id })}
                  data-testid={`email-provider-${p.id}`}
                  className={`px-4 py-2 rounded-md text-sm border transition-colors ${provider === p.id ? "btn-gold border-transparent" : "border-white/10 text-slate-300 hover:bg-white/5"}`}>
            {p.label}
          </button>
        ))}
      </div>

      {provider === "resend" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">
              Resend API key {cfg.resend_api_key_set && <span className="text-emerald-400 normal-case">· stored</span>}
            </label>
            <input type="password" value={resendKey} onChange={(e) => setResendKey(e.target.value)}
                   placeholder={cfg.resend_api_key_set ? "•••••••• (leave blank to keep)" : "re_..."}
                   data-testid="email-resend-key"
                   className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 outline-none focus:border-yellow-500 font-mono text-sm" />
            <div className="text-[10px] text-slate-500 mt-1">
              Get a free key at <span className="text-yellow-300">resend.com → API Keys</span>. Free tier: 3,000 emails/month, 100/day.
            </div>
          </div>
          <Field label="From address" value={cfg.from_addr} onChange={(v) => setCfg({ ...cfg, from_addr: v })} testid="email-from" />
          <Field label="From name" value={cfg.from_name} onChange={(v) => setCfg({ ...cfg, from_name: v })} testid="email-from-name" />
          <div className="sm:col-span-2 text-[11px] text-slate-400 bg-black/30 border border-yellow-500/20 rounded-lg p-3">
            <b className="text-yellow-300">From address tip:</b> Use <code className="text-yellow-200">onboarding@resend.dev</code> for instant testing (delivers only to your verified email). For production, verify your domain at <span className="text-yellow-300">resend.com → Domains</span> and use e.g. <code className="text-yellow-200">no-reply@yourdomain.com</code>.
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="SMTP host" value={cfg.smtp_host} onChange={(v) => setCfg({ ...cfg, smtp_host: v })} testid="email-host" />
          <Field label="SMTP port" type="number" value={cfg.smtp_port} onChange={(v) => setCfg({ ...cfg, smtp_port: v })} testid="email-port" />
          <Field label="SMTP user" value={cfg.smtp_user} onChange={(v) => setCfg({ ...cfg, smtp_user: v })} testid="email-user" />
          <div>
            <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">
              SMTP password {cfg.smtp_pass_set && <span className="text-emerald-400 normal-case">· stored</span>}
            </label>
            <input type="password" value={pwd} onChange={(e) => setPwd(e.target.value)}
                   placeholder={cfg.smtp_pass_set ? "•••••••• (leave blank to keep)" : ""}
                   data-testid="email-pass"
                   className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 outline-none focus:border-yellow-500" />
          </div>
          <Field label="From address" value={cfg.from_addr} onChange={(v) => setCfg({ ...cfg, from_addr: v })} testid="email-from" />
          <Field label="From name" value={cfg.from_name} onChange={(v) => setCfg({ ...cfg, from_name: v })} testid="email-from-name" />
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer mt-2">
            <input type="checkbox" checked={cfg.use_tls !== false} onChange={(e) => setCfg({ ...cfg, use_tls: e.target.checked })} data-testid="email-tls" className="w-4 h-4" />
            <span>STARTTLS (port 587)</span>
          </label>
        </div>
      )}

      <label className="inline-flex items-center gap-2 text-sm cursor-pointer mt-4">
        <input type="checkbox" checked={!!cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} data-testid="email-enabled" className="w-4 h-4" />
        <span>Enabled (turn on after saving credentials)</span>
      </label>

      <div className="flex flex-wrap items-center gap-2 mt-5">
        <button onClick={save} disabled={busy} data-testid="email-save" className="btn-gold px-6 py-2 rounded-md text-sm">{busy ? "Saving…" : "Save settings"}</button>
        <input type="email" value={test} onChange={(e) => setTest(e.target.value)} placeholder="test@email.com"
               data-testid="email-test-input"
               className="bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm outline-none focus:border-yellow-500" />
        <button onClick={sendTest} data-testid="email-test-btn" className="px-4 py-2 rounded-md border border-white/10 text-sm text-slate-300 hover:bg-white/5">Send test</button>
      </div>
    </div>
  );
}

function ManagerCommissionAdmin() {
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try { const r = await api.get("/admin/manager-commission"); setCfg(r.data); }
    catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => { load(); }, []);
  const save = async () => {
    if (!cfg) return;
    const pct = Number(cfg.percent);
    if (isNaN(pct) || pct < 0 || pct > 20) {
      return toast.error("Percent must be between 0 and 20");
    }
    setBusy(true);
    try {
      await api.put("/admin/manager-commission", { enabled: !!cfg.enabled, percent: pct });
      toast.success("Manager commission saved");
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  if (!cfg) return null;
  return (
    <div className="card-surface rounded-2xl p-6" data-testid="admin-manager-commission">
      <div className="flex items-center gap-2 mb-3">
        <Shield className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Manager commission</h2>
        <span className="ml-auto text-xs">
          {cfg.enabled
            ? <span className="text-emerald-300">{cfg.percent}% on every team recharge</span>
            : <span className="text-slate-400">disabled</span>}
        </span>
      </div>
      <p className="text-xs text-slate-400 mb-4">
        When a non-root manager approves a recharge for a team member, this percent is credited to
        the manager&apos;s wallet as commission. Root manager (000000009) is excluded.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Commission %</label>
          <input
            type="number" step="0.1" min="0" max="20"
            value={cfg.percent}
            onChange={(e) => setCfg({ ...cfg, percent: e.target.value })}
            data-testid="manager-commission-percent"
            className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 outline-none focus:border-yellow-500 font-mono"
          />
          <div className="text-[10px] text-slate-500 mt-1">Allowed: 0.0 – 20.0 %</div>
        </div>
        <label className="inline-flex items-center gap-2 text-sm cursor-pointer mt-7">
          <input type="checkbox" checked={!!cfg.enabled}
                 onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })}
                 data-testid="manager-commission-enabled"
                 className="w-4 h-4" />
          <span>Enabled</span>
        </label>
      </div>
      <div className="flex items-center gap-2 mt-5">
        <button onClick={save} disabled={busy}
                data-testid="manager-commission-save"
                className="btn-gold px-6 py-2 rounded-md text-sm">
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}


function SupportConfigAdmin() {
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try { const r = await api.get("/admin/support-config"); setCfg(r.data); }
    catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!cfg) return;
    setBusy(true);
    try {
      await api.put("/admin/support-config", {
        support_email: cfg.support_email || "",
        support_telegram: cfg.support_telegram || "",
        support_hours: cfg.support_hours || "24/7",
        support_enabled: !!cfg.support_enabled,
      });
      toast.success("Support contacts saved · live to all users");
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  if (!cfg) return null;
  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-support-config">
      <div className="flex items-center gap-2 mb-4">
        <Headphones className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Customer support contacts</h2>
        <span className="ml-auto text-xs">
          {cfg.support_enabled
            ? <span className="text-emerald-300">visible to users</span>
            : <span className="text-slate-400">hidden</span>}
        </span>
      </div>
      <p className="text-xs text-slate-400 mb-4">
        Shown in the floating support widget (bottom-right of every page) and the Help page.
        Set <span className="text-yellow-300">Telegram</span> as either a full URL (<span className="font-mono">https://t.me/...</span>),
        a handle (<span className="font-mono">@yourname</span>), or just the username.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Support email" value={cfg.support_email || ""} onChange={(v) => setCfg({ ...cfg, support_email: v })} testid="support-email" />
        <Field label="Telegram (URL / @handle / username)" value={cfg.support_telegram || ""} onChange={(v) => setCfg({ ...cfg, support_telegram: v })} testid="support-telegram" />
        <Field label="Business hours" value={cfg.support_hours || ""} onChange={(v) => setCfg({ ...cfg, support_hours: v })} testid="support-hours" />
        <label className="inline-flex items-center gap-2 text-sm cursor-pointer mt-2">
          <input type="checkbox" checked={!!cfg.support_enabled}
                 onChange={(e) => setCfg({ ...cfg, support_enabled: e.target.checked })}
                 data-testid="support-enabled" className="w-4 h-4" />
          <span>Show floating support widget</span>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-5">
        <button onClick={save} disabled={busy} data-testid="support-save" className="btn-gold px-6 py-2 rounded-md text-sm">
          {busy ? "Saving…" : "Save contacts"}
        </button>
        {cfg.support_telegram && (
          <a href={(cfg.support_telegram.startsWith("http") ? cfg.support_telegram : `https://t.me/${cfg.support_telegram.replace(/^@/, "")}`)}
             target="_blank" rel="noopener noreferrer"
             className="px-4 py-2 rounded-md border border-sky-500/40 text-xs text-sky-200 hover:bg-sky-500/10 inline-flex items-center gap-2">
            <Send className="w-3 h-3" /> Preview Telegram
          </a>
        )}
        {cfg.support_email && (
          <a href={`mailto:${cfg.support_email}`}
             className="px-4 py-2 rounded-md border border-yellow-500/40 text-xs text-yellow-200 hover:bg-yellow-500/10 inline-flex items-center gap-2">
            <Mail className="w-3 h-3" /> Preview email
          </a>
        )}
      </div>
    </div>
  );
}

function WagerPointsAdmin() {
  const [rows, setRows] = useState([]);
  const [sort, setSort] = useState("daily");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [todayIST, setTodayIST] = useState("");
  const [tiers, setTiers] = useState([]);

  const load = async () => {
    setBusy(true);
    try {
      const r = await api.get(`/admin/wager-points?sort=${sort}&limit=200${q ? `&q=${encodeURIComponent(q)}` : ""}`);
      setRows(r.data.rows || []);
      setTodayIST(r.data.today_ist || "");
      setTiers(r.data.vip_tiers || []);
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [sort]);

  const override = async (uid, body) => {
    try {
      await api.post(`/admin/wager-points/${uid}/override`, body);
      toast.success("Override applied");
      load();
    } catch (e) { toast.error(errorText(e)); }
  };

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-wager-points">
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        <Award className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">User Wager Points</h2>
        <span className="text-xs text-slate-500 ml-auto">{todayIST && <>Daily reset · today IST: <span className="font-mono">{todayIST}</span></>}</span>
      </div>
      <p className="text-xs text-slate-400 mb-4">
        Daily wager resets at midnight IST. VIP win-bonus tier is calculated from <b>today&apos;s</b> wager.
        <span className="text-yellow-300"> Hedge bets</span> (Red+Green / Big+Small / Heads+Tails in same period) do <b>NOT</b> count toward withdrawal turnover.
        Signup bonus must be wagered <b>2× (₹2000)</b> before withdrawals are allowed.
      </p>

      {/* VIP tier ladder reminder */}
      <div className="flex flex-wrap gap-2 mb-4">
        {tiers.map((t) => (
          <div key={t.level} className="px-3 py-1.5 rounded-md bg-black/40 border border-white/10 text-[11px] flex items-center gap-2">
            <span className="font-mono text-yellow-300">{t.name}</span>
            <span className="text-slate-500">₹{t.min_wagered.toLocaleString()}+ today</span>
            <span className="text-emerald-300 font-bold">+{t.perks?.win_bonus_pct || 0}%</span>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <input value={q} onChange={(e) => setQ(e.target.value)}
               onKeyDown={(e) => { if (e.key === "Enter") load(); }}
               placeholder="search by username or email…"
               data-testid="wp-search"
               className="bg-black/40 border border-white/10 rounded px-3 py-1.5 text-xs flex-1 min-w-[180px]" />
        <select value={sort} onChange={(e) => setSort(e.target.value)} data-testid="wp-sort"
                className="bg-black/40 border border-white/10 rounded px-3 py-1.5 text-xs">
          <option value="daily">Sort · daily wager</option>
          <option value="lifetime">Sort · lifetime wager</option>
          <option value="hedge">Sort · hedge bets</option>
          <option value="progress">Sort · wager progress</option>
        </select>
        <button onClick={load} disabled={busy} className="btn-gold px-4 py-1.5 rounded text-xs" data-testid="wp-refresh">
          {busy ? "…" : "Refresh"}
        </button>
      </div>

      <div className="overflow-x-auto -mx-2">
        <table className="w-full text-xs" data-testid="wp-table">
          <thead>
            <tr className="text-slate-500 text-[10px] uppercase tracking-widest border-b border-white/10">
              <th className="text-left p-2">User</th>
              <th className="text-right p-2">Today</th>
              <th className="text-right p-2">Lifetime</th>
              <th className="text-right p-2">Hedge</th>
              <th className="text-right p-2">Lock progress</th>
              <th className="text-center p-2">VIP</th>
              <th className="text-center p-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const pct = r.withdraw_unlock_required > 0
                ? Math.min(100, Math.round((r.wager_progress / r.withdraw_unlock_required) * 100))
                : 100;
              return (
                <tr key={r.user_id} className="border-b border-white/5 hover:bg-white/5" data-testid={`wp-row-${r.user_id}`}>
                  <td className="p-2">
                    <div className="font-semibold">@{r.username}</div>
                    <div className="text-[10px] text-slate-500 truncate max-w-[200px]">{r.email}</div>
                  </td>
                  <td className="p-2 text-right font-mono text-yellow-300">₹{r.daily_wagered.toLocaleString()}</td>
                  <td className="p-2 text-right font-mono text-slate-300">₹{r.lifetime_wagered.toLocaleString()}</td>
                  <td className="p-2 text-right">
                    {r.hedge_bet_count > 0 ? (
                      <span className="text-red-300" title={`₹${r.hedge_wager_total} hedged`}>
                        {r.hedge_bet_count} · <span className="text-[10px]">₹{r.hedge_wager_total}</span>
                      </span>
                    ) : <span className="text-slate-600">—</span>}
                  </td>
                  <td className="p-2 text-right">
                    <div className="font-mono text-[11px]">
                      ₹{r.wager_progress.toLocaleString()} / ₹{r.withdraw_unlock_required.toLocaleString()}
                    </div>
                    <div className="w-24 h-1 bg-black/40 rounded ml-auto mt-1">
                      <div className={`h-full rounded ${r.withdraw_unlocked ? "bg-emerald-400" : "bg-yellow-500"}`} style={{ width: `${pct}%` }} />
                    </div>
                  </td>
                  <td className="p-2 text-center">
                    <span className="font-mono text-[11px] text-yellow-300">{r.vip_tier}</span>
                    {r.vip_win_bonus_pct > 0 && (
                      <div className="text-[10px] text-emerald-300">+{r.vip_win_bonus_pct}%</div>
                    )}
                  </td>
                  <td className="p-2 text-center whitespace-nowrap">
                    <button
                      onClick={() => {
                        const v = prompt(`Set wager_progress for @${r.username}`, String(r.wager_progress));
                        if (v !== null) override(r.user_id, { set_progress: Number(v) });
                      }}
                      data-testid={`wp-set-progress-${r.user_id}`}
                      className="px-2 py-1 rounded bg-yellow-500/10 border border-yellow-500/30 text-yellow-200 text-[10px] mr-1">
                      Set prog
                    </button>
                    {r.hedge_bet_count > 0 && (
                      <button
                        onClick={() => override(r.user_id, { reset_hedge: true })}
                        data-testid={`wp-reset-hedge-${r.user_id}`}
                        className="px-2 py-1 rounded bg-red-500/10 border border-red-500/30 text-red-200 text-[10px]">
                        Clear hedge
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr><td colSpan={7} className="text-center text-slate-500 py-6 text-sm">No users found</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}




function UserEditorAdmin() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [editing, setEditing] = useState(null);

  const search = async () => {
    if (!q.trim()) return;
    try { const r = await api.get(`/admin/users/search?q=${encodeURIComponent(q.trim())}`); setResults(r.data.users); }
    catch (e) { toast.error(errorText(e)); }
  };
  const open = async (uid) => {
    try { const r = await api.get(`/admin/users/${uid}`); setEditing(r.data); }
    catch (e) { toast.error(errorText(e)); }
  };

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-user-editor">
      <div className="flex items-center gap-2 mb-4">
        <UserCog className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">User accounts</h2>
      </div>
      <div className="flex gap-2 mb-4">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()}
               placeholder="search by username / email / referral code"
               data-testid="ue-search"
               className="flex-1 bg-black/40 border border-white/10 rounded-lg px-4 py-2 text-sm outline-none focus:border-yellow-500" />
        <button onClick={search} data-testid="ue-search-btn" className="px-4 py-2 rounded-md text-xs border border-white/10 text-slate-300 hover:bg-white/5 inline-flex items-center gap-2">
          <Search className="w-3.5 h-3.5" /> Search
        </button>
      </div>
      {results.length > 0 && (
        <div className="space-y-1 mb-4">
          {results.map((u) => (
            <button key={u.id} onClick={() => open(u.id)} className="w-full text-left p-2 rounded-md border border-white/5 hover:bg-white/5 flex items-center justify-between text-sm">
              <span>@{u.username} · {u.email}</span>
              <span className="text-xs text-yellow-300">{u.referral_code}</span>
            </button>
          ))}
        </div>
      )}
      {editing && <UserEditorModal user={editing} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />}
    </div>
  );
}

function UserEditorModal({ user, onClose, onSaved }) {
  const [coinsDelta, setCoinsDelta] = useState(0);
  const [reason, setReason] = useState("");
  const [role, setRole] = useState(user.role);
  const [banned, setBanned] = useState(user.banned);
  const [notes, setNotes] = useState(user.notes || "");
  const [busy, setBusy] = useState(false);
  const [pwModal, setPwModal] = useState(false);
  const [pwInput, setPwInput] = useState("");
  const [pwReason, setPwReason] = useState("");
  const [pwResult, setPwResult] = useState(null);
  const [pwBusy, setPwBusy] = useState(false);

  const resetPassword = async () => {
    setPwBusy(true);
    try {
      const r = await api.post(`/admin/users/${user.id}/reset-password`, {
        new_password: pwInput || null,
        reason: pwReason || null,
      });
      setPwResult(r.data);
      toast.success("Password reset · share with user securely");
    } catch (e) { toast.error(errorText(e)); }
    finally { setPwBusy(false); }
  };

  const promoteManager = async () => {
    if (!window.confirm(`Promote @${user.username} to Manager?\n\nManagers can approve recharges & withdrawals for users in their referral team.`)) return;
    try {
      await api.post(`/admin/users/${user.id}/promote-manager`);
      toast.success(`@${user.username} is now a Manager`);
      onSaved && onSaved();
    } catch (e) { toast.error(errorText(e)); }
  };
  const demoteManager = async () => {
    if (!window.confirm(`Remove Manager role from @${user.username}?`)) return;
    try {
      await api.post(`/admin/users/${user.id}/demote-manager`);
      toast.success(`@${user.username} is now a regular user`);
      onSaved && onSaved();
    } catch (e) { toast.error(errorText(e)); }
  };

  const copyPw = async () => {
    try {
      await navigator.clipboard.writeText(pwResult.new_password);
      toast.success("Copied to clipboard");
    } catch { toast.error("Copy failed"); }
  };

  const closePwModal = () => {
    setPwModal(false);
    setPwInput("");
    setPwReason("");
    setPwResult(null);
  };

  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/admin/users/${user.id}`, {
        coins_delta: coinsDelta ? Number(coinsDelta) : null,
        role: role !== user.role ? role : null,
        banned: banned !== user.banned ? banned : null,
        notes,
        reason: reason || null,
      });
      toast.success("User updated");
      onSaved();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="card-surface rounded-2xl p-6 w-full max-w-2xl max-h-[92vh] overflow-y-auto" data-testid="ue-modal">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <div className="text-[10px] uppercase tracking-[0.3em] text-slate-500">User</div>
            <h3 className="font-heading text-2xl font-black mt-0.5">@{user.username}</h3>
            <div className="text-xs text-slate-400 mt-0.5">{user.email} · UID {user.id.slice(-6).toUpperCase()}</div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><XCircle className="w-5 h-5" /></button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-5">
          <Stat label="Balance" value={`₹${user.coins.toLocaleString()}`} accent="text-yellow-300" />
          <Stat label="Wagered" value={`₹${user.total_wagered.toLocaleString()}`} />
          <Stat label="Bets" value={user.bets_played} />
          <Stat label="Wins / Losses" value={`${user.wins} / ${user.losses}`} />
          <Stat label="Recharges" value={user.recharges_count} />
          <Stat label="Withdraws" value={user.withdrawals_count} />
          <Stat label="Referral code" value={user.referral_code || "—"} />
          <Stat label="Referred by" value={user.referred_by || "—"} />
          <Stat label="Qualified ref" value={user.qualified_referrals_count} />
          <Stat label="Commission" value={`₹${user.commission_earned_total.toLocaleString()}`} />
          <Stat label="First-dep bonus" value={user.first_deposit_bonus_received ? `received ₹${user.first_deposit_bonus_amount}` : user.first_deposit_bonus_expired ? "expired" : "eligible"} />
          <Stat label="Joined" value={new Date(user.created_at).toLocaleDateString()} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Adjust balance (₹)" type="number" value={coinsDelta} onChange={(v) => setCoinsDelta(v)} testid="ue-coins-delta" />
          <Field label="Reason (shown in notification)" value={reason} onChange={(v) => setReason(v)} testid="ue-reason" />
          <SelectField label="Role" value={role} onChange={setRole}
                       options={[["user", "User"], ["admin", "Admin"]]} testid="ue-role" />
          <div className="flex items-end">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={banned} onChange={(e) => setBanned(e.target.checked)} data-testid="ue-banned" className="w-4 h-4" />
              <span className="text-red-300">Suspended (banned)</span>
            </label>
          </div>
        </div>

        <div className="mt-4">
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Admin notes</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
                    data-testid="ue-notes"
                    className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm outline-none focus:border-yellow-500" />
        </div>

        <div className="flex gap-2 mt-5 flex-wrap">
          <button onClick={save} disabled={busy} data-testid="ue-save" className="btn-gold px-6 py-2 rounded-md text-sm">{busy ? "Saving…" : "Save changes"}</button>
          <button onClick={() => setPwModal(true)} data-testid="ue-reset-pw-btn" className="px-6 py-2 rounded-md border border-red-500/40 text-sm text-red-200 hover:bg-red-500/10 inline-flex items-center gap-2">
            <KeyRound className="w-3.5 h-3.5" /> Reset password
          </button>
          {user.role === "manager" ? (
            <button onClick={demoteManager} data-testid="ue-demote-mgr-btn"
                    className="px-6 py-2 rounded-md border border-slate-400/40 text-sm text-slate-200 hover:bg-slate-500/10 inline-flex items-center gap-2">
              <Users className="w-3.5 h-3.5" /> Demote from Manager
            </button>
          ) : user.role !== "admin" ? (
            <button onClick={promoteManager} data-testid="ue-promote-mgr-btn"
                    className="px-6 py-2 rounded-md border border-emerald-500/40 text-sm text-emerald-200 hover:bg-emerald-500/10 inline-flex items-center gap-2">
              <Users className="w-3.5 h-3.5" /> Promote to Manager
            </button>
          ) : null}
          <button onClick={onClose} className="px-6 py-2 rounded-md border border-white/10 text-sm text-slate-300 hover:bg-white/5">Cancel</button>
        </div>
      </div>
      {pwModal && (
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur flex items-center justify-center p-4" onClick={closePwModal}>
          <div onClick={(e) => e.stopPropagation()} className="card-surface rounded-2xl p-6 w-full max-w-md" data-testid="ue-reset-pw-modal">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <div className="text-[10px] uppercase tracking-[0.3em] text-red-300">Force reset</div>
                <h3 className="font-heading text-xl font-black mt-0.5">Reset @{user.username}&apos;s password</h3>
              </div>
              <button onClick={closePwModal} className="text-slate-400 hover:text-white"><XCircle className="w-5 h-5" /></button>
            </div>

            {!pwResult ? (
              <>
                <div className="text-xs text-slate-400 mb-3">
                  Passwords are bcrypt-hashed (one-way). The old password cannot be retrieved.
                  Set a new one below — or leave blank to auto-generate. The new password
                  will be shown <span className="text-yellow-300">ONCE</span>.
                </div>
                <Field label="New password (optional · leave blank = auto-generate 12 chars)"
                       value={pwInput} onChange={setPwInput} testid="ue-pw-input" />
                <div className="mt-3">
                  <Field label="Reason (audit log)" value={pwReason} onChange={setPwReason} testid="ue-pw-reason" />
                </div>
                <div className="flex gap-2 mt-5">
                  <button onClick={resetPassword} disabled={pwBusy} data-testid="ue-pw-confirm"
                          className="px-6 py-2 rounded-md text-sm bg-red-500/90 hover:bg-red-500 text-white font-bold">
                    {pwBusy ? "Resetting…" : "Confirm reset"}
                  </button>
                  <button onClick={closePwModal} className="px-6 py-2 rounded-md border border-white/10 text-sm text-slate-300 hover:bg-white/5">Cancel</button>
                </div>
              </>
            ) : (
              <>
                <div className="p-4 rounded-lg bg-yellow-500/10 border border-yellow-500/40 mb-3">
                  <div className="text-[10px] uppercase tracking-widest text-yellow-300 font-bold mb-1">New password (shown once)</div>
                  <div className="font-mono text-2xl text-yellow-200 break-all" data-testid="ue-pw-result">{pwResult.new_password}</div>
                </div>
                <div className="text-[11px] text-red-300 mb-4">
                  ⚠ {pwResult.warning}
                </div>
                <div className="flex gap-2">
                  <button onClick={copyPw} data-testid="ue-pw-copy" className="btn-gold px-6 py-2 rounded-md text-sm">Copy password</button>
                  <button onClick={closePwModal} className="px-6 py-2 rounded-md border border-white/10 text-sm text-slate-300 hover:bg-white/5">Done</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, accent }) {
  return (
    <div className="p-3 rounded-lg bg-black/30 border border-white/5">
      <div className="text-[9px] uppercase tracking-widest text-slate-500">{label}</div>
      <div className={`text-sm font-bold mt-0.5 ${accent || "text-slate-100"}`}>{value}</div>
    </div>
  );
}


function AllUsersAdmin() {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [limit] = useState(25);
  const [sort, setSort] = useState("net_profit");
  const [order, setOrder] = useState("desc");
  const [q, setQ] = useState("");
  const [highOnly, setHighOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [flagBusy, setFlagBusy] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.get(`/admin/users/all`, {
        params: { sort, order, page, limit, q, high_winners_only: highOnly },
      });
      setData(r.data);
    } catch (e) { toast.error(errorText(e)); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    const t = setTimeout(load, q ? 350 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line
  }, [sort, order, page, highOnly, q]);

  const toggleSort = (key) => {
    if (sort === key) setOrder(order === "desc" ? "asc" : "desc");
    else { setSort(key); setOrder("desc"); }
    setPage(1);
  };

  const flag = async (uid, flagged) => {
    setFlagBusy(uid);
    try {
      await api.post(`/admin/users/${uid}/flag`, { flagged });
      toast.success(flagged ? "User flagged" : "Flag removed");
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setFlagBusy(null); }
  };

  const sortIcon = (key) => sort === key ? (order === "desc" ? " ↓" : " ↑") : "";

  const totalPages = data ? Math.max(1, Math.ceil(data.filtered / limit)) : 1;

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-all-users">
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <Users className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">All users · high winners</h2>
        {data?.summary && (
          <span className="ml-auto text-xs font-mono text-slate-500">
            {data.total} users · {data.summary.high_winner_count} flagged · house net{" "}
            <span className={data.summary.house_net >= 0 ? "text-emerald-300" : "text-red-300"}>
              {formatINR(data.summary.house_net)}
            </span>
          </span>
        )}
      </div>

      {data?.summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
          <SmallStat label="Total deposited" value={formatINR(data.summary.total_deposited)} accent="text-emerald-300" />
          <SmallStat label="Total withdrawn" value={formatINR(data.summary.total_withdrawn)} accent="text-amber-300" />
          <SmallStat label="Active balances" value={formatINR(data.summary.total_balances)} accent="text-slate-200" />
          <SmallStat label="High winners" value={data.summary.high_winner_count} accent="text-red-300" />
        </div>
      )}

      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
          placeholder="search username / email / referral code"
          data-testid="au-search"
          className="flex-1 min-w-[200px] bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm outline-none focus:border-yellow-500"
        />
        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input type="checkbox" checked={highOnly} onChange={(e) => { setHighOnly(e.target.checked); setPage(1); }}
                 data-testid="au-high-only" className="w-4 h-4" />
          <span>High winners only</span>
        </label>
        <span className="text-[10px] font-mono text-slate-500">
          threshold ₹{data?.high_winner_threshold?.toLocaleString() || "—"}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs" data-testid="au-table">
          <thead className="text-[10px] uppercase tracking-widest text-slate-500 font-mono">
            <tr className="border-b border-white/5">
              <th className="text-left py-2 px-2">User</th>
              <th className="text-right py-2 px-2 cursor-pointer hover:text-yellow-300" onClick={() => toggleSort("coins")}>Balance{sortIcon("coins")}</th>
              <th className="text-right py-2 px-2 cursor-pointer hover:text-yellow-300" onClick={() => toggleSort("deposited")}>Deposit{sortIcon("deposited")}</th>
              <th className="text-right py-2 px-2 cursor-pointer hover:text-yellow-300" onClick={() => toggleSort("withdrawn")}>Withdraw{sortIcon("withdrawn")}</th>
              <th className="text-right py-2 px-2 cursor-pointer hover:text-yellow-300" onClick={() => toggleSort("net_profit")}>Net P/L{sortIcon("net_profit")}</th>
              <th className="text-right py-2 px-2 cursor-pointer hover:text-yellow-300" onClick={() => toggleSort("total_wagered")}>Wagered{sortIcon("total_wagered")}</th>
              <th className="text-right py-2 px-2 cursor-pointer hover:text-yellow-300" onClick={() => toggleSort("wins")}>W/L{sortIcon("wins")}</th>
              <th className="text-center py-2 px-2">VIP</th>
              <th className="text-center py-2 px-2">Flag</th>
            </tr>
          </thead>
          <tbody>
            {loading && (!data || data.items.length === 0) && (
              <tr><td colSpan={9} className="py-8 text-center text-slate-500 font-mono">Loading…</td></tr>
            )}
            {data?.items?.length === 0 && !loading && (
              <tr><td colSpan={9} className="py-8 text-center text-slate-500 font-mono">No users match this filter.</td></tr>
            )}
            {data?.items?.map((u) => (
              <tr key={u.id} className="border-b border-white/5 hover:bg-white/[0.02]" data-testid={`au-row-${u.id}`}>
                <td className="py-2 px-2">
                  <div className="flex items-center gap-2">
                    {u.high_winner && <span title="High winner" className="inline-block w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />}
                    <div>
                      <div className="font-medium">@{u.username}</div>
                      <div className="text-[10px] text-slate-500 font-mono">{u.email}</div>
                    </div>
                  </div>
                </td>
                <td className="py-2 px-2 text-right font-mono text-yellow-300">{formatINR(u.coins)}</td>
                <td className="py-2 px-2 text-right font-mono text-emerald-300">{formatINR(u.deposited)}</td>
                <td className="py-2 px-2 text-right font-mono text-amber-300">{formatINR(u.withdrawn)}</td>
                <td className={`py-2 px-2 text-right font-mono font-bold ${u.net_profit > 0 ? "text-red-300" : u.net_profit < 0 ? "text-emerald-400" : "text-slate-300"}`}>
                  {u.net_profit > 0 ? "+" : ""}{formatINR(u.net_profit)}
                </td>
                <td className="py-2 px-2 text-right font-mono text-slate-300">{formatINR(u.total_wagered)}</td>
                <td className="py-2 px-2 text-right font-mono text-slate-400 whitespace-nowrap">{u.wins}/{u.losses}</td>
                <td className="py-2 px-2 text-center">
                  <span className="text-[10px] uppercase px-1.5 py-0.5 rounded border border-white/10 font-mono">{u.vip_tier}</span>
                </td>
                <td className="py-2 px-2 text-center">
                  <button
                    onClick={() => flag(u.id, !u.high_winner_manual)}
                    disabled={flagBusy === u.id}
                    data-testid={`au-flag-${u.id}`}
                    className={`text-[10px] uppercase px-2 py-1 rounded border ${u.high_winner_manual
                      ? "border-red-500/50 bg-red-500/15 text-red-300"
                      : u.high_winner
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                        : "border-white/10 text-slate-400 hover:text-yellow-300 hover:border-yellow-500/40"
                    }`}
                  >
                    {u.high_winner_manual ? "Flagged" : (u.high_winner ? "Auto" : "Flag")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between mt-4 text-xs text-slate-400 font-mono">
        <div>Page {page} of {totalPages} · {data?.filtered || 0} match</div>
        <div className="inline-flex gap-2">
          <button onClick={() => setPage(Math.max(1, page - 1))} disabled={page <= 1}
                  className="px-3 py-1 rounded border border-white/10 hover:bg-white/5 disabled:opacity-50" data-testid="au-prev">Prev</button>
          <button onClick={() => setPage(Math.min(totalPages, page + 1))} disabled={page >= totalPages}
                  className="px-3 py-1 rounded border border-white/10 hover:bg-white/5 disabled:opacity-50" data-testid="au-next">Next</button>
        </div>
      </div>
    </div>
  );
}

function SmallStat({ label, value, accent }) {
  return (
    <div className="p-3 rounded-lg bg-black/30 border border-white/5">
      <div className="text-[9px] uppercase tracking-widest text-slate-500">{label}</div>
      <div className={`text-base font-bold mt-0.5 ${accent || "text-slate-100"}`}>{value}</div>
    </div>
  );
}


function GameProbabilityPanel() {
  const [cfg, setCfg] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try { const r = await api.get("/admin/game-config"); setCfg(r.data); }
    catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    setSaving(true);
    try { await api.put("/admin/game-config", cfg); toast.success("Game probabilities saved"); }
    catch (e) { toast.error(errorText(e)); }
    finally { setSaving(false); }
  };

  if (!cfg) return null;
  const games = [
    { key: "color", label: "Color Prediction (30s)" },
    { key: "number", label: "Number Prediction (15s)" },
    { key: "coinflip", label: "Coin Flip (instant)" },
    { key: "numberguess", label: "Number Guess (PvP)" },
  ];

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-game-config">
      <div className="flex items-center gap-2 mb-4">
        <Dices className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Game probability · house edge</h2>
        <span className="ml-2 text-[10px] font-mono text-slate-500">lower = house wins more · higher = more player wins</span>
      </div>
      <div className="space-y-4">
        {games.map((g) => {
          const v = cfg[g.key] || { player_bias: 0.35, high_winner_penalty: 0.85 };
          return (
            <div key={g.key} className="p-4 rounded-xl bg-black/30 border border-white/5">
              <div className="flex items-center justify-between mb-3">
                <div className="font-medium text-sm">{g.label}</div>
                <span className="text-[10px] uppercase text-slate-500 tracking-widest font-mono">
                  effective RTP ~{Math.round(v.player_bias * 200)}%
                </span>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">Player win bias</label>
                    <span className="text-xs font-mono text-yellow-300">{Math.round(v.player_bias * 100)}%</span>
                  </div>
                  <input type="range" min={0} max={100} value={Math.round(v.player_bias * 100)}
                         onChange={(e) => setCfg({ ...cfg, [g.key]: { ...v, player_bias: Number(e.target.value) / 100 } })}
                         data-testid={`pb-${g.key}`}
                         className="w-full accent-yellow-500" />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">High-winner penalty</label>
                    <span className="text-xs font-mono text-red-300">{Math.round(v.high_winner_penalty * 100)}%</span>
                  </div>
                  <input type="range" min={0} max={100} value={Math.round(v.high_winner_penalty * 100)}
                         onChange={(e) => setCfg({ ...cfg, [g.key]: { ...v, high_winner_penalty: Number(e.target.value) / 100 } })}
                         data-testid={`hp-${g.key}`}
                         className="w-full accent-red-500" />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <button onClick={save} disabled={saving} data-testid="gc-save"
              className="btn-gold mt-4 px-5 py-2 rounded-md text-xs uppercase tracking-widest">
        {saving ? "Saving…" : "Save probabilities"}
      </button>
    </div>
  );
}


function LiveBettingPanel() {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(null);

  const load = async () => {
    try { const r = await api.get("/admin/lottery/live"); setItems(r.data.items || []); }
    catch (e) { /* fail silently to avoid spam */ }
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, []);

  const apply = async (period_id, secret) => {
    setBusy(period_id);
    try {
      await api.post("/admin/lottery/override", { period_id, secret });
      toast.success(secret === "" || secret === null ? "Override cleared" : `Locked to ${secret}`);
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(null); }
  };

  // Aliases for known picks ordered nicely
  const PICK_GROUPS = {
    color: [
      ["red","RED"],["green","GREEN"],["violet","VIOLET"],
      ["big","BIG"],["small","SMALL"],
    ],
    number: [],
  };

  if (items.length === 0) {
    return (
      <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-live-betting">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-yellow-400" />
          <h2 className="font-heading font-bold text-lg">Live betting · per-period dashboard</h2>
        </div>
        <div className="text-xs text-slate-500 mt-3 font-mono">No active periods.</div>
      </div>
    );
  }

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-live-betting">
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <BarChart3 className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Live betting · per-period dashboard</h2>
        <span className="ml-2 text-[10px] font-mono text-slate-500">refresh every 1.5s · real users only · bots excluded</span>
      </div>
      <div className="space-y-4">
        {items.map((p) => {
          const groups = PICK_GROUPS[p.game] || [];
          const digits = [0,1,2,3,4,5,6,7,8,9];
          const realStake = p.totals.real_stake || 0;
          // Choose best/worst outcome for highlighting
          let best = null, worst = null;
          for (const o of p.outcomes) {
            if (best === null || o.house_pl > best.house_pl) best = o;
            if (worst === null || o.house_pl < worst.house_pl) worst = o;
          }
          return (
            <div key={p.period_id} className="p-4 rounded-xl bg-black/30 border border-white/5" data-testid={`lbp-${p.game}`}>
              <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                <div>
                  <div className="font-medium text-sm uppercase">{p.game} · {p.period_id}</div>
                  <div className="text-[10px] font-mono text-slate-500">
                    status {p.status} · {p.totals.real_bets} real bets · {p.totals.bot_bets} bot bets
                    · real pool {formatINR(realStake)} · pool total {formatINR(p.totals.total_stake)}
                  </div>
                </div>
                <div className={`text-xl font-mono font-black ${p.seconds_left <= 5 ? "text-red-400" : p.seconds_left <= 10 ? "text-amber-400" : "text-yellow-300"}`}>
                  {String(Math.floor(p.seconds_left / 60)).padStart(2,"0")}:{String(p.seconds_left % 60).padStart(2,"0")}
                </div>
              </div>

              {/* Pick totals (for color: groups + digits, for number: digits only) */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-4">
                {groups.map(([key, label]) => {
                  const data = p.totals.by_pick[key] || { count: 0, real_stake: 0, stake: 0 };
                  return (
                    <div key={key} className="p-2 rounded-lg bg-black/40 border border-white/5">
                      <div className="text-[10px] uppercase font-mono text-slate-500">{label}</div>
                      <div className="font-mono text-sm font-bold mt-1">{formatINR(data.real_stake || 0)}</div>
                      <div className="text-[9px] text-slate-600 font-mono">{data.count} bets</div>
                    </div>
                  );
                })}
              </div>

              {/* Per-digit P/L grid */}
              <div className="text-[10px] uppercase tracking-widest text-slate-500 font-bold mb-2">If result = digit X · house P/L · click to force</div>
              <div className="grid grid-cols-5 md:grid-cols-10 gap-1.5">
                {digits.map((d) => {
                  const o = p.outcomes.find((x) => x.digit === d);
                  const digitStake = (p.totals.by_pick[String(d)] || {}).real_stake || 0;
                  const isLocked = p.override_secret === d;
                  const isBest = best && o && o.house_pl === best.house_pl;
                  const isWorst = worst && o && o.house_pl === worst.house_pl && o.house_pl < 0;
                  return (
                    <button
                      key={d}
                      onClick={() => apply(p.period_id, d)}
                      disabled={busy === p.period_id}
                      data-testid={`lbp-${p.game}-d${d}`}
                      className={`p-2 rounded-lg border text-left transition ${
                        isLocked ? "border-red-500/60 bg-red-500/15"
                          : isBest ? "border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20"
                          : isWorst ? "border-red-500/30 bg-red-500/5 hover:bg-red-500/10"
                          : "border-white/10 bg-black/40 hover:border-yellow-500/40"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-heading text-base font-black">{d}</span>
                        <span className={`text-[8px] uppercase font-mono ${o?.color === "red" ? "text-red-300" : o?.color === "green" ? "text-emerald-300" : "text-violet-300"}`}>
                          {o?.color?.slice(0,1).toUpperCase()}{o?.size === "big" ? "·B" : "·S"}
                        </span>
                      </div>
                      <div className={`text-[11px] font-mono font-bold mt-1 ${
                        o?.house_pl > 0 ? "text-emerald-300" : o?.house_pl < 0 ? "text-red-300" : "text-slate-400"
                      }`}>
                        {o?.house_pl > 0 ? "+" : ""}{formatINR(o?.house_pl ?? 0)}
                      </div>
                      <div className="text-[9px] text-slate-600 font-mono mt-0.5">
                        {formatINR(digitStake)} on digit
                      </div>
                    </button>
                  );
                })}
              </div>
              {p.override_secret !== null && (
                <div className="mt-2 flex justify-end">
                  <button onClick={() => apply(p.period_id, "")} disabled={busy === p.period_id}
                          data-testid={`lbp-${p.game}-clear`}
                          className="px-3 py-1 rounded-lg text-[10px] uppercase tracking-widest bg-black/40 text-slate-400 border border-white/10 hover:text-yellow-300 hover:border-yellow-500/40">
                    Clear override
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}


function LiveOverridePanel() {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(null);

  const load = async () => {
    try { const r = await api.get("/admin/lottery/upcoming"); setItems(r.data.items || []); }
    catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, []);

  const apply = async (period_id, secret) => {
    setBusy(period_id);
    try {
      await api.post("/admin/lottery/override", { period_id, secret });
      toast.success(secret === null || secret === "" ? "Override cleared" : `Locked to ${secret}`);
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(null); }
  };

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-live-override">
      <div className="flex items-center gap-2 mb-4">
        <AlertCircle className="w-4 h-4 text-red-400" />
        <h2 className="font-heading font-bold text-lg">Live result override</h2>
        <span className="ml-2 text-[10px] font-mono text-slate-500">force the secret digit for the current open period</span>
      </div>
      {items.length === 0 && <div className="text-xs text-slate-500 font-mono">No open periods.</div>}
      <div className="space-y-3">
        {items.map((p) => (
          <div key={p.period_id} className="p-4 rounded-xl bg-black/30 border border-white/5" data-testid={`lo-row-${p.game}`}>
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <div>
                <div className="font-medium text-sm uppercase">{p.game}</div>
                <div className="text-[10px] font-mono text-slate-500">{p.period_id} · status {p.status} · {p.total_bets} bets · ₹{p.total_stake}</div>
              </div>
              {p.override_secret !== null && (
                <span className="text-[10px] uppercase tracking-widest text-red-300 bg-red-500/10 border border-red-500/30 px-2 py-1 rounded-full">
                  Locked → {p.override_secret}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[0,1,2,3,4,5,6,7,8,9].map((d) => (
                <button key={d} onClick={() => apply(p.period_id, d)} disabled={busy === p.period_id}
                        data-testid={`lo-${p.game}-${d}`}
                        className={`w-9 h-9 rounded-lg text-sm font-bold ${
                          p.override_secret === d ? "bg-red-500/30 text-red-200 border border-red-500/50"
                            : "bg-black/40 text-slate-300 border border-white/10 hover:border-yellow-500/40"
                        }`}>
                  {d}
                </button>
              ))}
              <button onClick={() => apply(p.period_id, "")} disabled={busy === p.period_id}
                      data-testid={`lo-${p.game}-clear`}
                      className="px-3 h-9 rounded-lg text-[11px] uppercase tracking-widest bg-black/40 text-slate-400 border border-white/10 hover:text-yellow-300 hover:border-yellow-500/40">
                Clear
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}


function BotInflationPanel() {
  const [cfg, setCfg] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try { const r = await api.get("/admin/bot-inflation"); setCfg(r.data); }
    catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    setSaving(true);
    try { await api.put("/admin/bot-inflation", cfg); toast.success("Bot inflation saved"); }
    catch (e) { toast.error(errorText(e)); }
    finally { setSaving(false); }
  };

  if (!cfg) return null;

  const update = (k, v) => setCfg({ ...cfg, [k]: v });

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-bot-inflation">
      <div className="flex items-center gap-2 mb-4">
        <Users className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Bot inflation · social proof</h2>
        <label className="ml-auto inline-flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => update("enabled", e.target.checked)}
                 data-testid="bi-enabled" className="w-4 h-4" />
          Enabled
        </label>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <NumField label="Online min" value={cfg.online_min} onChange={(v) => update("online_min", v)} testid="bi-online-min" />
        <NumField label="Online max" value={cfg.online_max} onChange={(v) => update("online_max", v)} testid="bi-online-max" />
        <div />
        <NumField label="Ticker min (sec)" value={cfg.ticker_min_seconds} onChange={(v) => update("ticker_min_seconds", v)} testid="bi-tmin" />
        <NumField label="Ticker max (sec)" value={cfg.ticker_max_seconds} onChange={(v) => update("ticker_max_seconds", v)} testid="bi-tmax" />
        <div />
        <NumField label="Fake recharge min (₹)" value={cfg.recharge_min} onChange={(v) => update("recharge_min", v)} testid="bi-rmin" />
        <NumField label="Fake recharge max (₹)" value={cfg.recharge_max} onChange={(v) => update("recharge_max", v)} testid="bi-rmax" />
      </div>
      <button onClick={save} disabled={saving} data-testid="bi-save"
              className="btn-gold mt-5 px-5 py-2 rounded-md text-xs uppercase tracking-widest">
        {saving ? "Saving…" : "Save bot settings"}
      </button>
    </div>
  );
}


function NumField({ label, value, onChange, testid }) {
  return (
    <div>
      <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold mb-1 block">{label}</label>
      <input type="number" value={value || 0} onChange={(e) => onChange(Number(e.target.value) || 0)}
             data-testid={testid}
             className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm font-mono outline-none focus:border-yellow-500" />
    </div>
  );
}



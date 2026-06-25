import { useEffect, useState } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { Navigate } from "react-router-dom";
import { formatINR } from "../lib/format";
import { Settings, Coins, TrendingUp, Users, Dices, Shield } from "lucide-react";
import { toast } from "sonner";

export default function Admin() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(null);
  const [rtpInput, setRtpInput] = useState("");
  const [saving, setSaving] = useState(false);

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

  if (user && user.role !== "admin") return <Navigate to="/lobby" replace />;

  const save = async () => {
    const v = parseFloat(rtpInput);
    if (isNaN(v) || v < 0.80 || v > 1.00) return toast.error("RTP must be between 0.80 and 1.00");
    setSaving(true);
    try {
      await api.put("/admin/settings", { rtp: v });
      toast.success(`RTP updated to ${v}`);
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setSaving(false); }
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
          <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// admin</span>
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

      <div className="card-surface rounded-2xl p-6 mb-10">
        <div className="flex items-center gap-2 mb-4">
          <Settings className="w-4 h-4 text-yellow-400" />
          <h2 className="font-heading font-bold text-lg">Game settings</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
          <div>
            <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">RTP (Return To Player)</label>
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
              <span className="text-slate-500 text-sm font-mono">({(parseFloat(rtpInput || 0) * 100).toFixed(1)}% RTP · house edge {((1 - parseFloat(rtpInput || 0)) * 100).toFixed(1)}%)</span>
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

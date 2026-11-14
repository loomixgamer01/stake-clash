import { useEffect, useState } from "react";
import { Loader2, Lock, Unlock } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";

function Stat({ label, value, testid }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="text-[10px] uppercase tracking-widest text-slate-500">{label}</div>
      <div className="font-mono text-lg font-semibold text-slate-900 mt-0.5" data-testid={testid}>{value}</div>
    </div>
  );
}

export const CasinoAdmin = () => {
  const [cfg, setCfg] = useState(null);
  const [sum, setSum] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => {
    api.get("/admin/casino/settings").then((r) => setCfg(r.data)).catch((e) => toast.error(errorText(e)));
    api.get("/admin/casino/summary").then((r) => setSum(r.data)).catch(() => {});
  };
  useEffect(load, []);

  const toggle = async () => {
    setBusy(true);
    try {
      const r = await api.put("/admin/casino/settings", { enabled: !cfg.enabled });
      setCfg((c) => ({ ...c, enabled: r.data.enabled }));
      toast.success(r.data.enabled ? "Casino unlocked for players" : "Casino locked");
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  if (!cfg) return <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>;
  return (
    <div className="space-y-4 max-w-3xl" data-testid="admin-casino-section">
      <div className="card-surface rounded-xl p-5 flex items-center gap-4">
        <div className={`w-11 h-11 rounded-lg flex items-center justify-center shrink-0 ${cfg.enabled ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
          {cfg.enabled ? <Unlock className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-slate-900" data-testid="casino-admin-state">Casino is {cfg.enabled ? "open" : "locked"}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            {cfg.enabled ? "Players can see the lobby and start games." : "Lobby is hidden and new games are blocked. Open games finish normally."}
            {" "}Mode: {cfg.mode}. Players in a game now: <span data-testid="casino-admin-open-sessions">{cfg.open_sessions}</span>.
          </div>
        </div>
        <button type="button" onClick={toggle} disabled={busy} data-testid="casino-admin-toggle" style={{ color: "#fff" }}
                className={`shrink-0 px-4 py-2 rounded-lg text-sm font-semibold active:scale-95 transition-transform ${cfg.enabled ? "bg-red-600 text-white" : "bg-emerald-600 text-white"}`}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : cfg.enabled ? "Lock" : "Unlock"}
        </button>
      </div>
      {sum && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3" data-testid="casino-admin-summary">
          <Stat label="Rounds (7d)" value={sum.rounds_7d.toLocaleString()} testid="casino-sum-rounds" />
          <Stat label="Bets (7d)" value={`₹${Math.round(sum.bets_7d).toLocaleString()}`} testid="casino-sum-bets" />
          <Stat label="Wins (7d)" value={`₹${Math.round(sum.wins_7d).toLocaleString()}`} testid="casino-sum-wins" />
          <Stat label="GGR (7d)" value={`₹${Math.round(sum.ggr_7d).toLocaleString()}`} testid="casino-sum-ggr" />
          <Stat label="Game starts (7d)" value={sum.launches_7d.toLocaleString()} testid="casino-sum-launches" />
          <Stat label="Failed starts (7d)" value={sum.failed_launches_7d.toLocaleString()} testid="casino-sum-failed" />
        </div>
      )}
    </div>
  );
};

import { useEffect, useState } from "react";
import { Network, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../lib/api";

const INPUT = "mt-1 w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 outline-none focus:border-yellow-500 font-mono text-sm";

export default function ReferralProgramAdmin() {
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/admin/referral-program").then((r) => setCfg(r.data)).catch((e) => toast.error(errorText(e))); }, []);
  if (!cfg) return null;

  const setShare = (lv, v) => setCfg({ ...cfg, commission_pct: { ...cfg.commission_pct, [lv]: v } });
  const setMs = (i, k, v) => setCfg({ ...cfg, milestones: cfg.milestones.map((m, j) => (j === i ? { ...m, [k]: v } : m)) });
  const save = async () => {
    setBusy(true);
    try {
      const body = {
        ...cfg,
        commission_pct: Object.fromEntries(Object.entries(cfg.commission_pct).map(([k, v]) => [k, Number(v) || 0])),
        milestones: cfg.milestones.map((m) => ({ friends: Number(m.friends) || 0, reward: Number(m.reward) || 0 })).filter((m) => m.friends > 0),
        valid_min_deposit: Number(cfg.valid_min_deposit) || 0,
        valid_min_edge: Number(cfg.valid_min_edge) || 1,
        withdraw_min_deposit: Number(cfg.withdraw_min_deposit) || 0,
        bonus_edge_factor: cfg.bonus_edge_factor === "" || cfg.bonus_edge_factor == null ? 1 : Number(cfg.bonus_edge_factor),
      };
      const r = await api.put("/admin/referral-program", body);
      setCfg(r.data);
      toast.success("Referral program saved");
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="card-surface rounded-xl p-6" data-testid="admin-referral-program">
      <div className="flex items-center gap-2 mb-2">
        <Network className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Referral program</h2>
      </div>
      <p className="text-xs text-slate-400 mb-4">
        Commission = each level % of your team members total bets (turnover). Per-member overrides can be set from the user editor. Milestones must have increasing friend counts.
      </p>
      <div className="grid grid-cols-3 gap-3 mb-4">
        {["1", "2", "3"].map((lv) => (
          <label key={lv} className="text-xs text-slate-400">L{lv} % of turnover
            <input type="number" step="0.1" value={cfg.commission_pct[lv] ?? 0} onChange={(e) => setShare(lv, e.target.value)}
                   data-testid={`rp-share-${lv}`} className={INPUT} />
          </label>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3 mb-4">
        <label className="text-xs text-slate-400">Valid: min deposit ₹
          <input type="number" value={cfg.valid_min_deposit} onChange={(e) => setCfg({ ...cfg, valid_min_deposit: e.target.value })} data-testid="rp-valid-deposit" className={INPUT} />
        </label>
        <label className="text-xs text-slate-400">Valid: min house edge ₹
          <input type="number" value={cfg.valid_min_edge} onChange={(e) => setCfg({ ...cfg, valid_min_edge: e.target.value })} data-testid="rp-valid-edge" className={INPUT} />
        </label>
        <label className="text-xs text-slate-400">Withdraw: min deposit ₹
          <input type="number" value={cfg.withdraw_min_deposit} onChange={(e) => setCfg({ ...cfg, withdraw_min_deposit: e.target.value })} data-testid="rp-withdraw-deposit" className={INPUT} />
        </label>
        <label className="text-xs text-slate-400">Bonus play-through factor
          <input type="number" step="0.1" value={cfg.bonus_edge_factor ?? 1} onChange={(e) => setCfg({ ...cfg, bonus_edge_factor: e.target.value })} data-testid="rp-bonus-factor" className={INPUT} />
        </label>
      </div>
      <div className="text-xs text-slate-400 mb-2">Invite milestones (valid friends → reward ₹)</div>
      <div className="space-y-2">
        {cfg.milestones.map((m, i) => (
          <div key={i} className="flex gap-2 items-center">
            <input type="number" value={m.friends} onChange={(e) => setMs(i, "friends", e.target.value)} data-testid={`rp-ms-friends-${i}`} className={INPUT} />
            <input type="number" value={m.reward} onChange={(e) => setMs(i, "reward", e.target.value)} data-testid={`rp-ms-reward-${i}`} className={INPUT} />
            <button onClick={() => setCfg({ ...cfg, milestones: cfg.milestones.filter((_, j) => j !== i) })}
                    data-testid={`rp-ms-del-${i}`} className="p-2 text-red-300 hover:bg-red-500/10 rounded-md"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
      </div>
      <div className="flex gap-2 mt-4">
        <button onClick={() => setCfg({ ...cfg, milestones: [...cfg.milestones, { friends: "", reward: "" }] })}
                data-testid="rp-ms-add" className="px-4 py-2 rounded-md text-xs border border-white/10 inline-flex items-center gap-1.5">
          <Plus className="w-3.5 h-3.5" /> Milestone
        </button>
        <button onClick={save} disabled={busy} data-testid="rp-save" className="btn-gold px-6 py-2 rounded-md text-sm">{busy ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

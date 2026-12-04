import { useEffect, useState } from "react";
import { Loader2, KeyRound } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";

const inputCls = "w-full bg-white border border-slate-300 rounded-md px-3 py-2 text-sm font-mono text-slate-900 outline-none focus:border-amber-500";

const NumberRow = ({ n, value, onChange }) => (
  <label className="block" data-testid={`setting-row-${n.key}`}>
    <span className="text-sm font-medium text-slate-900">{n.label}</span>
    <span className="block text-[11px] text-slate-500 mb-1">Allowed {n.min} to {n.max}</span>
    <input type="number" min={n.min} max={n.max} step={n.integer ? 1 : 0.01} value={value}
           onChange={(e) => onChange(e.target.value)} data-testid={`setting-input-${n.key}`} className={inputCls} />
  </label>
);

const KeyRow = ({ k, value, onChange }) => (
  <label className="block" data-testid={`key-row-${k.key}`}>
    <span className="text-sm font-medium text-slate-900">{k.label}</span>
    <span className="block text-[11px] text-slate-500 mb-1" data-testid={`key-status-${k.key}`}>
      {k.set ? `Set · ends in …${k.last4} · ${k.source === "admin" ? "saved from admin panel" : "from server file"}` : "Not set"}
    </span>
    <input type="password" autoComplete="new-password" placeholder="Paste a new key to replace" value={value}
           onChange={(e) => onChange(e.target.value)} data-testid={`key-input-${k.key}`} className={inputCls} />
  </label>
);

export const AppSettingsAdmin = () => {
  const [cfg, setCfg] = useState(null);
  const [nums, setNums] = useState({});
  const [keys, setKeys] = useState({});
  const [domains, setDomains] = useState("");
  const [busy, setBusy] = useState(false);

  const apply = (data) => {
    setCfg(data);
    setNums(Object.fromEntries(data.numbers.map((n) => [n.key, n.value])));
    setKeys({});
    setDomains((data.referral_domains || []).join("\n"));
  };
  useEffect(() => { api.get("/admin/app-settings").then((r) => apply(r.data)).catch((e) => toast.error(errorText(e))); }, []);
  if (!cfg) return <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>;

  const save = async () => {
    const numbers = {};
    for (const n of cfg.numbers) {
      const v = Number(nums[n.key]);
      if (!(v >= n.min && v <= n.max)) return toast.error(`${n.label}: must be ${n.min} to ${n.max}`);
      numbers[n.key] = v;
    }
    const changed = Object.fromEntries(Object.entries(keys).filter(([, v]) => v.trim()));
    setBusy(true);
    try {
      const r = await api.put("/admin/app-settings", { numbers, keys: changed, referral_domains: domains.split(/[\s,]+/).filter(Boolean) });
      apply(r.data);
      toast.success("Settings saved. They apply right away");
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-5 max-w-2xl" data-testid="admin-app-settings-section">
      <div className="card-surface rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">Money limits & rates</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          {cfg.numbers.map((n) => <NumberRow key={n.key} n={n} value={nums[n.key]} onChange={(v) => setNums((s) => ({ ...s, [n.key]: v }))} />)}
        </div>
      </div>
      <div className="card-surface rounded-xl p-5 space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">Referral link domains</h3>
        <p className="text-xs text-slate-500">One domain per line, e.g. loomixgame.com. Each referral link uses one of these at random. Only add domains where the game is already running. Leave empty to use the domain the player is on.</p>
        <textarea rows={4} value={domains} onChange={(e) => setDomains(e.target.value)} data-testid="referral-domains-input" className={inputCls} placeholder="loomixgame.com" />
      </div>
      <div className="card-surface rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5"><KeyRound className="w-4 h-4" /> API keys</h3>
        <p className="text-xs text-slate-500">Keys are never shown in full. Leave a box empty to keep the current key. USDT addresses are managed in Recharges.</p>
        {cfg.keys.map((k) => <KeyRow key={k.key} k={k} value={keys[k.key] || ""} onChange={(v) => setKeys((s) => ({ ...s, [k.key]: v }))} />)}
      </div>
      <button type="button" onClick={save} disabled={busy} data-testid="app-settings-save" className="btn-gold px-5 py-2.5 rounded-lg text-sm">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save settings"}
      </button>
    </div>
  );
};

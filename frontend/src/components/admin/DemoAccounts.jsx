import { useCallback, useEffect, useState } from "react";
import { Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";

const inputCls = "w-full bg-white border border-slate-300 rounded-md px-3 py-2 text-sm text-slate-900 outline-none focus:border-amber-500";

export const DemoAccounts = () => {
  const [items, setItems] = useState([]);
  const [balance, setBalance] = useState(10000);
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  const load = useCallback(() => api.get("/demo-accounts").then((r) => setItems(r.data.items)).catch((e) => toast.error(errorText(e))), []);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setBusy(true);
    try {
      const r = await api.post("/demo-accounts", { balance: Number(balance) || 0, ...(username.trim() ? { username: username.trim() } : {}) });
      setCreated(r.data);
      setUsername("");
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  const remove = async (d) => {
    if (!window.confirm(`Delete demo account @${d.username}?`)) return;
    try { await api.delete(`/demo-accounts/${d.id}`); load(); } catch (e) { toast.error(errorText(e)); }
  };
  const copy = () => navigator.clipboard.writeText(`Login: ${created.email}\nPassword: ${created.password}`).then(() => toast.success("Login details copied"));

  return (
    <div className="space-y-4" data-testid="demo-accounts-section">
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <p className="text-xs text-slate-500 mb-3">
          Demo accounts play with demo balance only. They carry a visible “Demo” label, their withdrawals never pay real money,
          and they are left out of commission, reports, the winners ticker and the leaderboard.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block w-40">
            <span className="text-xs font-medium text-slate-700">Demo balance (₹)</span>
            <input type="number" min={0} value={balance} onChange={(e) => setBalance(e.target.value)} data-testid="demo-balance-input" className={inputCls} />
          </label>
          <label className="block w-52">
            <span className="text-xs font-medium text-slate-700">Username (optional)</span>
            <input value={username} onChange={(e) => setUsername(e.target.value)} maxLength={24} placeholder="auto" data-testid="demo-username-input" className={inputCls} />
          </label>
          <button type="button" onClick={create} disabled={busy} data-testid="demo-create-btn"
                  className="h-10 px-4 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 bg-amber-400 text-slate-900 hover:bg-amber-500 transition-colors disabled:opacity-60">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Create demo account
          </button>
        </div>
        {created && (
          <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-slate-900" data-testid="demo-created-box">
            <div className="font-semibold">Demo account ready. The password is shown only once.</div>
            <div className="font-mono text-xs mt-1" data-testid="demo-created-login">Login: {created.email}</div>
            <div className="font-mono text-xs" data-testid="demo-created-password">Password: {created.password}</div>
            <button type="button" onClick={copy} data-testid="demo-copy-btn" className="mt-2 inline-flex items-center gap-1 text-xs text-emerald-800 hover:underline">
              <Copy className="w-3.5 h-3.5" /> Copy login details
            </button>
          </div>
        )}
      </div>
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm" data-sheet="Demo accounts" data-testid="demo-accounts-table">
          <thead><tr><th>#</th><th>Username</th><th>Login email</th><th>Balance (₹)</th><th>Created by</th><th>Created</th><th>Action</th></tr></thead>
          <tbody>
            {items.map((d, i) => (
              <tr key={d.id} data-testid={`demo-row-${d.id}`}>
                <td>{i + 1}</td><td>@{d.username}</td><td>{d.email}</td>
                <td className="num" data-v={d.balance}>₹{d.balance.toLocaleString("en-IN")}</td>
                <td>{d.created_by ? `@${d.created_by}` : "—"}</td>
                <td>{d.created_at ? new Date(d.created_at).toLocaleString() : "—"}</td>
                <td><button type="button" onClick={() => remove(d)} data-testid={`demo-delete-${d.id}`} className="text-red-700 inline-flex items-center gap-1 text-xs hover:underline"><Trash2 className="w-3.5 h-3.5" /> Delete</button></td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={7} className="text-center text-slate-500 py-6">No demo accounts yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
};

import { useCallback, useEffect, useState } from "react";
import { Link2, Copy, Trash2, Check, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";
import { useInviteBase } from "../../lib/referral";
import { safeCopy as copyToClipboard } from "../../lib/clipboard";
import TeamStats from "./TeamStats";

const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
const BTN = "h-10 px-4 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50";

export default function ManagersAdmin() {
  const base = useInviteBase();
  const [viewing, setViewing] = useState(null);
  return (
    <div className="space-y-6" data-testid="admin-managers">
      <InvitePanel />
      <SalaryPanel onView={setViewing} />
      {viewing && (
        <div className="card-surface rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold">Team of @{viewing.manager_username}</h3>
            <button onClick={() => setViewing(null)} className="text-sm text-slate-500 hover:text-slate-900" data-testid="mgr-team-close">Close</button>
          </div>
          <TeamStats managerId={viewing.manager_id} />
        </div>
      )}
    </div>
  );
}

function InvitePanel() {
  const [pct, setPct] = useState(10);
  const [note, setNote] = useState("");
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get("/admin/manager-invites").then((r) => setItems(r.data.items)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const linkOf = (code) => `${base}/register?mgr=${code}`;

  const create = async () => {
    setBusy(true);
    try {
      const r = await api.post("/admin/manager-invites", { salary_pct: Number(pct) || 0, note: note || null });
      await copyToClipboard(linkOf(r.data.code));
      toast.success("Manager invite link created & copied");
      setNote(""); load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  const remove = async (code) => {
    try { await api.delete(`/admin/manager-invites/${code}`); load(); } catch (e) { toast.error(errorText(e)); }
  };

  return (
    <div className="card-surface rounded-xl p-5" data-testid="mgr-invite-panel">
      <h2 className="font-semibold text-lg inline-flex items-center gap-2"><Link2 className="w-4 h-4" /> Manager invite links</h2>
      <p className="text-xs text-slate-500 mt-1 mb-4">Each link can be used once. Whoever signs up with it becomes a manager with this monthly salary %.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-slate-500">Salary % of team net cash
          <input type="number" step="0.5" value={pct} onChange={(e) => setPct(e.target.value)} data-testid="mgr-invite-pct"
                 className="mt-1 block w-32 h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm" />
        </label>
        <label className="text-xs text-slate-500 flex-1 min-w-[160px]">Note (optional)
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Rahul — Delhi" data-testid="mgr-invite-note"
                 className="mt-1 block w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm" />
        </label>
        <button onClick={create} disabled={busy} data-testid="mgr-invite-create" className={`${BTN} btn-gold`}>
          <Link2 className="w-4 h-4" /> Generate link
        </button>
      </div>
      <div className="mt-4 divide-y divide-slate-100">
        {items.map((it) => (
          <div key={it.code} className="py-2.5 flex items-center gap-3 text-sm" data-testid={`mgr-invite-${it.code}`}>
            <span className="font-mono text-xs text-slate-600 truncate flex-1">{linkOf(it.code)}</span>
            <span className="text-xs text-slate-500 w-16 text-right">{it.salary_pct}%</span>
            <span className="text-xs text-slate-500 w-28 truncate">{it.note || "—"}</span>
            {it.used ? (
              <span className="text-xs text-emerald-700 inline-flex items-center gap-1 w-28"><Check className="w-3.5 h-3.5" /> @{it.used_by_username}</span>
            ) : (
              <span className="inline-flex gap-1 w-28 justify-end">
                <button onClick={() => copyToClipboard(linkOf(it.code)).then(() => toast.success("Copied"))} className="p-2 rounded-md hover:bg-slate-100" aria-label="Copy"><Copy className="w-4 h-4" /></button>
                <button onClick={() => remove(it.code)} className="p-2 rounded-md hover:bg-rose-50 text-rose-600" aria-label="Delete"><Trash2 className="w-4 h-4" /></button>
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function SalaryPanel({ onView }) {
  const [month, setMonth] = useState(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7));
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState("");
  const load = useCallback(() => api.get("/admin/manager-salaries", { params: { month } }).then((r) => setD(r.data)).catch((e) => toast.error(errorText(e))), [month]);
  useEffect(() => { load(); }, [load]);

  const pay = async (r) => {
    if (!window.confirm(`Pay ${inr(r.salary)} salary to @${r.manager_username} for ${month}?`)) return;
    setBusy(r.manager_id);
    try { await api.post("/admin/manager-salaries/pay", { manager_id: r.manager_id, month }); toast.success("Salary paid"); load(); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(""); }
  };
  const setPct = async (r) => {
    const v = window.prompt(`Salary % for @${r.manager_username}`, r.salary_pct);
    if (v === null) return;
    try { await api.put(`/admin/managers/${r.manager_id}/salary`, { salary_pct: Number(v) }); load(); }
    catch (e) { toast.error(errorText(e)); }
  };

  return (
    <div className="card-surface rounded-xl p-5" data-testid="mgr-salary-panel">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h2 className="font-semibold text-lg mr-auto">Monthly manager salaries</h2>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} data-testid="mgr-salary-month"
               className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm" />
        <button onClick={load} className={`${BTN} border border-slate-200 bg-white hover:bg-slate-50`}><RefreshCw className="w-4 h-4" /></button>
      </div>
      {d && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="text-left py-2 font-medium">Manager</th><th className="text-right py-2 font-medium">Team</th>
                <th className="text-right py-2 font-medium">Deposits</th><th className="text-right py-2 font-medium">Withdrawals</th>
                <th className="text-right py-2 font-medium">Net cash</th><th className="text-right py-2 font-medium">%</th>
                <th className="text-right py-2 font-medium">Salary</th><th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {d.items.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-slate-400">No managers yet. Generate an invite link above.</td></tr>}
              {d.items.map((r) => (
                <tr key={r.manager_id} className="border-t border-slate-100" data-testid={`mgr-row-${r.manager_username}`}>
                  <td className="py-2.5"><button onClick={() => onView(r)} className="font-medium hover:underline">@{r.manager_username}</button></td>
                  <td className="py-2.5 text-right">{r.team_size}</td>
                  <td className="py-2.5 text-right">{inr(r.deposits)}</td>
                  <td className="py-2.5 text-right">{inr(r.withdrawals)}</td>
                  <td className={`py-2.5 text-right font-medium ${r.net_cash >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{inr(r.net_cash)}</td>
                  <td className="py-2.5 text-right"><button onClick={() => setPct(r)} className="hover:underline" data-testid={`mgr-pct-${r.manager_username}`}>{r.salary_pct}%</button></td>
                  <td className="py-2.5 text-right font-semibold">{inr(r.salary)}</td>
                  <td className="py-2.5 text-right pl-3">
                    {r.paid ? <span className="text-xs text-emerald-700">Paid</span> : (
                      <button onClick={() => pay(r)} disabled={busy === r.manager_id || r.salary <= 0} data-testid={`mgr-pay-${r.manager_username}`}
                              className={`${BTN} h-8 px-3 btn-gold`}>Pay</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-xs text-slate-500 mt-3">Unpaid total for {d.month}: <b className="text-slate-900">{inr(d.total_salary)}</b></div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { Loader2, Check } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";

const inr = (v) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

export const PerformingAgentsAdmin = () => {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const load = () => api.get("/admin/agents/performing").then((r) => setData(r.data)).catch((e) => toast.error(errorText(e)));
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, []);

  const approve = async (w) => {
    setBusy(w.id);
    try {
      await api.post(`/admin/withdrawals/${w.id}/approve`, { note: "Fast-track: performing agent" });
      toast.success(`Approved ${inr(w.amount)}`);
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(null); }
  };

  if (!data) return <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>;
  return (
    <div className="space-y-3" data-testid="admin-agents-section">
      <p className="text-xs text-slate-500">
        Agents and managers with at least one member who recharged today ({data.date}, IST). Even a small first recharge counts.
        Their pending withdrawals can be approved right here, without waiting in the main queue.
      </p>
      {data.items.length === 0 && <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500" data-testid="agents-empty">No performing agents yet today.</div>}
      {data.items.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm" data-sheet="Performing agents" data-testid="agents-table">
            <thead><tr><th>#</th><th>Agent</th><th>UID</th><th>Role</th><th>Members recharged</th><th>First recharges</th><th>Team recharge today (₹)</th><th>Pending withdrawals (₹)</th><th>Action</th></tr></thead>
            <tbody>
              {data.items.map((a, i) => (
                <tr key={a.id} data-testid={`agent-${a.uid}`}>
                  <td>{i + 1}</td><td>@{a.username}</td><td className="font-mono">{a.uid}</td><td className="uppercase text-xs">{a.role}</td>
                  <td className="num">{a.depositing_members}</td><td className="num">{a.first_deposits}</td>
                  <td className="num" data-v={Math.round(a.team_deposits_today || 0)}>{inr(a.team_deposits_today)}</td>
                  <td className="num" data-v={a.pending_withdrawals.reduce((t, w) => t + w.amount, 0)}>{inr(a.pending_withdrawals.reduce((t, w) => t + w.amount, 0))}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {a.pending_withdrawals.map((w) => (
                        <button key={w.id} type="button" onClick={() => approve(w)} disabled={busy === w.id} data-testid={`agent-approve-${w.id}`}
                                style={{ color: "#fff" }} className="px-2.5 py-1 rounded text-xs bg-emerald-600 inline-flex items-center gap-1">
                          {busy === w.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Approve {inr(w.amount)}
                        </button>
                      ))}
                      {a.pending_withdrawals.length === 0 && "—"}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

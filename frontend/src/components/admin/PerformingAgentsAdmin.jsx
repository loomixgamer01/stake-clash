import { useEffect, useState } from "react";
import { Loader2, Check, Award } from "lucide-react";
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
    <div className="space-y-3 max-w-4xl" data-testid="admin-agents-section">
      <p className="text-xs text-slate-500">
        Agents and managers with at least one member who recharged today ({data.date}, IST). Even a small first recharge counts.
        Their pending withdrawals can be approved right here, without waiting in the main queue.
      </p>
      {data.items.length === 0 && <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500" data-testid="agents-empty">No performing agents yet today.</div>}
      {data.items.map((a) => (
        <div key={a.id} className="rounded-xl border border-slate-200 bg-white p-4" data-testid={`agent-${a.uid}`}>
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0"><Award className="w-4 h-4" /></div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-slate-900">@{a.username} <span className="text-[10px] font-mono text-slate-400">UID {a.uid}</span>
                <span className="ml-2 text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{a.role}</span></div>
              <div className="text-xs text-slate-600 mt-0.5">
                {a.depositing_members} {a.depositing_members === 1 ? "member" : "members"} recharged · {a.first_deposits} first {a.first_deposits === 1 ? "recharge" : "recharges"} · {inr(a.team_deposits_today)} today
              </div>
            </div>
          </div>
          {a.pending_withdrawals.length > 0 && (
            <div className="mt-3 space-y-2">
              {a.pending_withdrawals.map((w) => (
                <div key={w.id} className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <span className="text-sm text-slate-800">Withdrawal <b className="font-mono">{inr(w.amount)}</b></span>
                  <button type="button" onClick={() => approve(w)} disabled={busy === w.id} data-testid={`agent-approve-${w.id}`}
                          style={{ color: "#fff" }} className="px-3 py-1.5 rounded-md text-xs bg-emerald-600 inline-flex items-center gap-1 active:scale-95 transition-transform">
                    {busy === w.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Approve now
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

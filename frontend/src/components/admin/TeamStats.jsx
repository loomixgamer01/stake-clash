import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Users, ArrowDownToLine, ArrowUpFromLine, Wallet, Copy } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";
import { useInviteBase } from "../../lib/referral";
import { safeCopy as copyToClipboard } from "../../lib/clipboard";

const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);

export default function TeamStats({ managerId = "" }) {
  const base = useInviteBase();
  const [month, setMonth] = useState(thisMonth());
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const r = await api.get("/manager/team-stats", { params: { month, manager_id: managerId } });
      setD(r.data);
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  }, [month, managerId]);
  useEffect(() => { load(); }, [load]);

  const link = d?.invite_link_code ? `${base}/register?ref=${d.invite_link_code}` : "";

  return (
    <div className="space-y-4" data-testid="team-stats">
      <div className="flex flex-wrap items-center gap-2">
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} data-testid="team-stats-month"
               className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm" />
        <button onClick={load} disabled={busy} data-testid="team-stats-refresh"
                className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm inline-flex items-center gap-1.5 hover:bg-slate-50">
          <RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} /> Refresh
        </button>
        {link && !managerId && (
          <button onClick={() => copyToClipboard(link).then(() => toast.success("Team invite link copied"))} data-testid="team-copy-link"
                  className="h-10 px-3 rounded-lg bg-slate-900 text-white text-sm inline-flex items-center gap-1.5 ml-auto">
            <Copy className="w-4 h-4" /> Copy team invite link
          </button>
        )}
      </div>

      {d && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Stat icon={Users} label="Team members" value={d.team_size} testid="ts-size" />
            <Stat icon={ArrowDownToLine} label="Deposits" value={inr(d.deposits)} testid="ts-deposits" />
            <Stat icon={ArrowUpFromLine} label="Withdrawals" value={inr(d.withdrawals)} testid="ts-withdrawals" />
            <Stat icon={Wallet} label="Net cash" value={inr(d.net_cash)} tone={d.net_cash >= 0 ? "text-emerald-700" : "text-rose-700"} testid="ts-net" />
            <Stat icon={Wallet} label={`Salary · ${d.salary_pct}%`} value={inr(d.salary)}
                  sub={d.paid ? `Paid ${inr(d.paid_amount)}` : "Pending admin payout"} tone="text-amber-700" testid="ts-salary" />
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="ts-members">
                <thead className="bg-slate-50 text-slate-500 text-xs">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Player</th>
                    <th className="text-left px-4 py-2.5 font-medium">Invited by</th>
                    <th className="text-right px-4 py-2.5 font-medium">Deposits</th>
                    <th className="text-right px-4 py-2.5 font-medium">Withdrawals</th>
                    <th className="text-right px-4 py-2.5 font-medium">Net</th>
                    <th className="text-right px-4 py-2.5 font-medium">Turnover</th>
                    <th className="text-right px-4 py-2.5 font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {d.members.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No team members yet.</td></tr>
                  )}
                  {d.members.map((m) => (
                    <tr key={m.user_id} className="border-t border-slate-100">
                      <td className="px-4 py-2.5 font-medium text-slate-900">@{m.username}</td>
                      <td className="px-4 py-2.5 text-slate-500">{m.invited_by ? `@${m.invited_by}` : "—"}</td>
                      <td className="px-4 py-2.5 text-right">{inr(m.deposits)}</td>
                      <td className="px-4 py-2.5 text-right">{inr(m.withdrawals)}</td>
                      <td className={`px-4 py-2.5 text-right font-medium ${m.net >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{inr(m.net)}</td>
                      <td className="px-4 py-2.5 text-right text-slate-600">{inr(m.total_wagered)}</td>
                      <td className="px-4 py-2.5 text-right text-slate-600">{inr(m.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value, sub, tone = "text-slate-900", testid }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4" data-testid={testid}>
      <div className="flex items-center gap-1.5 text-xs text-slate-500"><Icon className="w-3.5 h-3.5" />{label}</div>
      <div className={`text-lg font-semibold mt-1 tabular-nums ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-400 mt-0.5">{sub}</div>}
    </div>
  );
}

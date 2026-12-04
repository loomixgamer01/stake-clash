import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { toast } from "sonner";
import TeamStats from "../components/admin/TeamStats";
import { DemoAccounts } from "../components/admin/DemoAccounts";
import { ExportExcelButton } from "../components/admin/ExportExcelButton";
import api, { errorText } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import {
  ArrowDownToLine, ArrowUpFromLine, Users, RefreshCw, CheckCircle2, XCircle, LogOut, Shield,
} from "lucide-react";

/**
 * Manager dashboard — light-themed pure-control surface.
 * Visible only to users with role=manager (admin sees the full /admin panel instead).
 * Manager can approve/reject recharges + withdrawals for users in their referral team.
 */
export default function Manager() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState("team");
  const [scope, setScope] = useState(null);
  const [recharges, setRecharges] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [earnings, setEarnings] = useState({ total: 0, count: 0 });
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.get("/manager/scope").then((r) => setScope(r.data)).catch(() => {}); }, []);
  useEffect(() => { api.get("/manager/earnings").then((r) => setEarnings({ total: r.data.total, count: r.data.count })).catch(() => {}); }, []);

  const loadRecharges = async () => {
    setBusy(true);
    try { const r = await api.get("/manager/recharges"); setRecharges(r.data.rows || []); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  const loadWithdrawals = async () => {
    setBusy(true);
    try { const r = await api.get("/manager/withdrawals"); setWithdrawals(r.data.rows || []); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (tab === "recharges") loadRecharges(); else loadWithdrawals();
    // eslint-disable-next-line
  }, [tab]);

  const decideRecharge = async (id, action, reason = "") => {
    try {
      await api.post(`/manager/recharges/${id}/${action}`, { note: reason });
      toast.success(action === "approve" ? "Recharge approved" : "Recharge rejected");
      loadRecharges();
    } catch (e) { toast.error(errorText(e)); }
  };
  const decideWithdrawal = async (id, action, reason = "") => {
    try {
      await api.post(`/manager/withdrawals/${id}/${action}`, { note: reason });
      toast.success(action === "approve" ? "Withdrawal approved" : "Withdrawal rejected");
      loadWithdrawals();
    } catch (e) { toast.error(errorText(e)); }
  };

  if (!user) return null;
  if (user.role !== "manager" && user.role !== "admin") return <Navigate to="/games" replace />;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900" data-testid="manager-root">
      {/* Top bar */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-8 h-14 flex items-center sticky top-0 z-30">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-md bg-slate-900 text-white flex items-center justify-center">
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.3em] text-slate-500 font-bold">manager</div>
            <div className="font-bold text-sm leading-none mt-0.5">Loomix control</div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-3 text-xs text-slate-500">
          <span>@<b className="text-slate-900">{user.username}</b></span>
          {scope && scope.role === "manager" && (
            <span className="hidden sm:inline-flex items-center gap-1 bg-slate-100 px-2.5 py-1 rounded-md text-slate-700">
              <Users className="w-3 h-3" /> {scope.team_count} in team
            </span>
          )}
          <button onClick={logout} data-testid="manager-logout"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-700">
            <LogOut className="w-3.5 h-3.5" /> Sign out
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-8">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight" data-testid="manager-title">
          {tab === "team" ? "Team & salary" : tab === "recharges" ? "Team recharges" : "Team withdrawals"}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          {user.role === "admin"
            ? "Admin · seeing all teams across all users."
            : `Manager · your ${scope?.team_count || 0}-member team: stats, salary, recharge & withdrawal approvals.`}
        </p>

        {false && (
          <div className="mt-4 inline-flex items-center gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3" data-testid="manager-earnings-pill">
            <div className="w-8 h-8 rounded-md bg-amber-100 text-amber-700 flex items-center justify-center font-bold">₹</div>
            <div className="leading-tight">
              <div className="text-[10px] uppercase tracking-[0.2em] text-slate-500 font-bold">Commission earned</div>
              <div className="text-sm">
                <b className="text-slate-900">₹{(earnings.total || 0).toLocaleString("en-IN")}</b>
                <span className="text-slate-500"> · {earnings.count} approvals</span>
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center gap-2 flex-wrap">
          <button onClick={() => setTab("team")} data-testid="manager-tab-team"
                  className={"px-4 py-2 rounded-md text-sm font-semibold inline-flex items-center gap-2 " +
                    (tab === "team" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100")}>
            Team &amp; salary
          </button>
          <button onClick={() => setTab("recharges")} data-testid="manager-tab-recharges"
                  className={"px-4 py-2 rounded-md text-sm font-semibold inline-flex items-center gap-2 " +
                    (tab === "recharges" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100")}>
            <ArrowDownToLine className="w-4 h-4" /> Recharges
          </button>
          <button onClick={() => setTab("withdrawals")} data-testid="manager-tab-withdrawals"
                  className={"px-4 py-2 rounded-md text-sm font-semibold inline-flex items-center gap-2 " +
                    (tab === "withdrawals" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100")}>
            <ArrowUpFromLine className="w-4 h-4" /> Withdrawals
          </button>
          <button onClick={() => setTab("demo")} data-testid="manager-tab-demo"
                  className={"px-4 py-2 rounded-md text-sm font-semibold inline-flex items-center gap-2 " +
                    (tab === "demo" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100")}>
            <Users className="w-4 h-4" /> Demo accounts
          </button>
          <div className="ml-auto"><ExportExcelButton rootSelector='[data-testid="manager-root"]' fileName={`loomix-manager-${tab}`} /></div>
          <button onClick={() => tab === "recharges" ? loadRecharges() : loadWithdrawals()}
                  disabled={busy} data-testid="manager-refresh" hidden={tab === "team" || tab === "demo"}
                  className=" inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs border border-slate-200 hover:bg-slate-100">
            <RefreshCw className={"w-3.5 h-3.5 " + (busy ? "animate-spin" : "")} /> Refresh
          </button>
        </div>

        {tab === "team" && <div className="mt-5"><TeamStats /></div>}
        {tab === "demo" && <div className="mt-5"><DemoAccounts /></div>}

        {tab === "recharges" && (
          <div className="mt-5 bg-white border border-slate-200 rounded-xl overflow-hidden" data-testid="manager-recharges-table">
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-sheet="Recharges">
                <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase tracking-widest">
                  <tr>
                    <th className="text-left p-3">User</th>
                    <th className="text-right p-3">Amount</th>
                    <th className="text-left p-3">Channel</th>
                    <th className="text-left p-3">UTR / TXID</th>
                    <th className="text-left p-3">Status</th>
                    <th className="text-center p-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recharges.map((r) => (
                    <tr key={r.id} data-testid={`recharge-row-${r.id}`}>
                      <td className="p-3">
                        <div className="font-semibold">@{r.username}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{r.user_id?.slice(-8)}</div>
                      </td>
                      <td className="p-3 text-right font-mono font-bold">{r.currency === "usdt" ? "$" : "₹"}{r.amount}</td>
                      <td className="p-3 text-slate-600">{r.channel || "—"}</td>
                      <td className="p-3 text-[11px] font-mono text-slate-600 break-all max-w-[180px]">{r.utr || "—"}</td>
                      <td className="p-3"><StatusPill v={r.status} /></td>
                      <td className="p-3 text-center whitespace-nowrap">
                        {r.status === "pending" ? (
                          <>
                            <button onClick={() => decideRecharge(r.id, "approve")}
                                    data-testid={`recharge-approve-${r.id}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] mr-1 hover:bg-emerald-700">
                              <CheckCircle2 className="w-3 h-3" /> Approve
                            </button>
                            <button onClick={() => decideRecharge(r.id, "reject", prompt("Reason?") || "")}
                                    data-testid={`recharge-reject-${r.id}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] hover:bg-rose-700">
                              <XCircle className="w-3 h-3" /> Reject
                            </button>
                          </>
                        ) : <span className="text-slate-400 text-[11px]">—</span>}
                      </td>
                    </tr>
                  ))}
                  {!recharges.length && !busy && (
                    <tr><td colSpan={6} className="text-center text-slate-400 py-10">No recharges yet</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "withdrawals" && (
          <div className="mt-5 bg-white border border-slate-200 rounded-xl overflow-hidden" data-testid="manager-withdrawals-table">
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-sheet="Withdrawals">
                <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase tracking-widest">
                  <tr>
                    <th className="text-left p-3">User</th>
                    <th className="text-right p-3">Amount</th>
                    <th className="text-left p-3">Method</th>
                    <th className="text-left p-3">Destination</th>
                    <th className="text-left p-3">Status</th>
                    <th className="text-center p-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {withdrawals.map((w) => (
                    <tr key={w.id} data-testid={`withdrawal-row-${w.id}`}>
                      <td className="p-3">
                        <div className="font-semibold">@{w.username}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{w.user_id?.slice(-8)}</div>
                      </td>
                      <td className="p-3 text-right font-mono font-bold">{w.currency === "usdt" ? "$" : "₹"}{w.amount}</td>
                      <td className="p-3 text-slate-600 uppercase text-xs">{w.method}</td>
                      <td className="p-3 text-[11px] text-slate-600 break-all max-w-[200px]">
                        {w.upi_id || w.usdt_address || "—"}
                      </td>
                      <td className="p-3"><StatusPill v={w.status} /></td>
                      <td className="p-3 text-center whitespace-nowrap">
                        {w.status === "pending" ? (
                          <>
                            <button onClick={() => decideWithdrawal(w.id, "approve")}
                                    data-testid={`withdrawal-approve-${w.id}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] mr-1 hover:bg-emerald-700">
                              <CheckCircle2 className="w-3 h-3" /> Approve
                            </button>
                            <button onClick={() => decideWithdrawal(w.id, "reject", prompt("Reason?") || "")}
                                    data-testid={`withdrawal-reject-${w.id}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] hover:bg-rose-700">
                              <XCircle className="w-3 h-3" /> Reject
                            </button>
                          </>
                        ) : <span className="text-slate-400 text-[11px]">—</span>}
                      </td>
                    </tr>
                  ))}
                  {!withdrawals.length && !busy && (
                    <tr><td colSpan={6} className="text-center text-slate-400 py-10">No withdrawals yet</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function StatusPill({ v }) {
  const c = v === "approved" ? "bg-emerald-100 text-emerald-700"
          : v === "rejected" ? "bg-rose-100 text-rose-700"
          : v === "pending"  ? "bg-amber-100 text-amber-700"
          : "bg-slate-100 text-slate-600";
  return <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${c}`}>{v || "—"}</span>;
}

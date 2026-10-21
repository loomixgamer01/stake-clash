import { useEffect, useState } from "react";
import { Gift, Check, Lock } from "lucide-react";
import api from "../lib/api";
import { formatINR } from "../lib/format";

export default function InviteMilestones() {
  const [p, setP] = useState(null);
  useEffect(() => { api.get("/promotions/program").then((r) => setP(r.data)).catch(() => {}); }, []);
  if (!p) return null;

  const next = p.milestones.find((m) => !m.reached);
  const pct = next ? Math.min(100, Math.round((p.valid_referrals / next.friends) * 100)) : 100;

  return (
    <div className="rounded-2xl border border-yellow-500/25 bg-black/40 p-4 mb-4" data-testid="invite-milestones">
      <div className="flex items-center gap-2 mb-1">
        <Gift className="w-4 h-4 text-yellow-400" />
        <div className="text-sm font-semibold text-slate-100">Invite bonus</div>
        <div className="ml-auto text-xs text-yellow-300 tabular-nums" data-testid="invite-valid-count">
          {p.valid_referrals} valid{p.pending_referrals > 0 ? ` · ${p.pending_referrals} pending` : ""}
        </div>
      </div>
      <div className="text-[11px] text-slate-400 mb-3 leading-relaxed">
        A friend counts once they recharge {formatINR(p.valid_min_deposit)}+ and play. Plus {p.commission_pct?.["1"] ?? 0.7}% of their total bets, for life.
      </div>
      <div className="h-1.5 rounded-full bg-white/5 overflow-hidden mb-3">
        <div className="h-full bg-gradient-to-r from-yellow-400 to-amber-500 transition-[width] duration-700" style={{ width: `${pct}%` }} />
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {p.milestones.map((m) => <Tier key={m.friends} m={m} />)}
      </div>
    </div>
  );
}

function Tier({ m }) {
  const done = m.paid || m.reached;
  return (
    <div data-testid={`invite-tier-${m.friends}`}
         className={`rounded-lg px-1 py-2 text-center border ${done ? "border-emerald-500/40 bg-emerald-500/10" : "border-white/5 bg-white/[0.02]"}`}>
      <div className="text-[10px] text-slate-400">{m.friends} {m.friends === 1 ? "friend" : "friends"}</div>
      <div className={`text-xs font-semibold tabular-nums mt-0.5 ${done ? "text-emerald-300" : "text-yellow-300"}`}>₹{m.reward.toLocaleString("en-IN")}</div>
      <div className="flex justify-center mt-1">
        {done ? <Check className="w-3 h-3 text-emerald-400" /> : <Lock className="w-3 h-3 text-slate-600" />}
      </div>
    </div>
  );
}

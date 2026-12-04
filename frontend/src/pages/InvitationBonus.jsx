import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, X, ScrollText, Users, Loader2 } from "lucide-react";
import api from "../lib/api";
import { formatINR } from "../lib/format";
import { PageHeader } from "../components/PageHeader";
import { IconTile } from "../components/IconTile";

function BonusCard({ m, n, p }) {
  const invited = Math.min(p.invited, m.friends);
  const deposited = Math.min(p.valid_referrals, m.friends);
  const label = m.paid ? "Received" : m.reached ? "Being credited" : "Unfinished";
  return (
    <div className="rounded-xl bg-[#1B1D21] border border-white/5 overflow-hidden" data-testid={`invite-bonus-${m.friends}`}>
      <div className="flex items-center justify-between pr-4">
        <div className={`flex items-center gap-2 pl-4 pr-5 h-11 rounded-br-2xl text-white text-sm ${m.paid ? "bg-[#17B15E]" : "bg-[#3A3D45]"}`}>
          Bonus <span className="w-5 h-5 rounded-full bg-white text-[#17B15E] text-xs flex items-center justify-center">{n}</span>
          <span className="ml-3 w-5 h-5 rounded-full bg-white flex items-center justify-center">
            {m.paid ? <Check className="w-3.5 h-3.5 text-[#17B15E]" strokeWidth={3} /> : <X className="w-3.5 h-3.5 text-zinc-400" strokeWidth={3} />}
          </span>
        </div>
        <div className="text-[#F5A623] font-semibold tabular-nums" data-testid={`invite-bonus-${m.friends}-reward`}>{formatINR(m.reward)}</div>
      </div>
      <div className="p-4 space-y-2">
        <div className="flex justify-between px-3 py-2 rounded bg-[#2A2D34] text-sm"><span className="text-zinc-200">Number of invitees</span><span className="text-white tabular-nums">{m.friends}</span></div>
        <div className="flex justify-between px-3 py-2 rounded bg-[#2A2D34] text-sm"><span className="text-zinc-200">Recharge per person</span><span className="text-[#FF5C6C] tabular-nums">{formatINR(p.valid_min_deposit)}</span></div>
        <div className="grid grid-cols-2 divide-x divide-white/10 border-t border-dashed border-white/10 pt-4 mt-3 text-center">
          <div><div className="text-lg text-[#F5A623] tabular-nums">{invited} / {m.friends}</div><div className="text-xs text-zinc-400 mt-0.5">Number of invitees</div></div>
          <div><div className="text-lg text-[#FF5C6C] tabular-nums">{deposited} / {m.friends}</div><div className="text-xs text-zinc-400 mt-0.5">Deposit number</div></div>
        </div>
        <div className={`mt-3 h-11 rounded-full flex items-center justify-center text-[15px] font-semibold ${m.paid ? "bg-[#17B15E] text-white" : "bg-[#6B7285] text-white"}`}
             data-testid={`invite-bonus-${m.friends}-status`}>{label}</div>
      </div>
    </div>
  );
}

export default function InvitationBonus() {
  const [p, setP] = useState(null);
  useEffect(() => { api.get("/promotions/program").then((r) => setP(r.data)).catch(() => setP(false)); }, []);

  return (
    <div className="pb-8" data-testid="invitation-bonus-page">
      <PageHeader title="Invitation bonus" />
      <div className="-mx-4 -mt-4 px-4 pt-5 pb-12" style={{ background: "linear-gradient(120deg,#FFB347 0%,#F5761A 100%)" }}>
        <div className="text-xl text-white font-semibold">Invite friends and deposit</div>
        <div className="text-sm text-white/90 mt-1">Invite friends to register and recharge to receive rewards.</div>
        <div className="text-xs text-white/90 mt-2">Each bonus is paid once per account, for life.</div>
      </div>
      <div className="-mt-8 rounded-xl bg-[#1B1D21] border border-white/5 grid grid-cols-2 py-4 mb-4">
        <Link to="/promotions/rules" data-testid="invite-bonus-rules" className="flex flex-col items-center gap-2 text-sm text-zinc-300">
          <IconTile icon={ScrollText} tone="blue" /> Invitation reward rules
        </Link>
        <Link to="/promotions/subordinates" data-testid="invite-bonus-record" className="flex flex-col items-center gap-2 text-sm text-zinc-300">
          <IconTile icon={Users} tone="green" /> Invitation record
        </Link>
      </div>
      {p === null && <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#F5C518]" /></div>}
      {p === false && <div className="text-center text-sm text-zinc-400 py-10">Could not load. Pull down to refresh.</div>}
      {p && (
        <>
          <div className="text-xs text-zinc-400 mb-3" data-testid="invite-bonus-summary">
            Invited {p.invited} · Deposited {p.valid_referrals} · Earned {formatINR(p.milestone_earned)}. A friend counts once they recharge {formatINR(p.valid_min_deposit)} or more and play. The bonus is added to your balance automatically.
          </div>
          <div className="space-y-3">{p.milestones.map((m, i) => <BonusCard key={m.friends} m={m} n={i + 1} p={p} />)}</div>
        </>
      )}
    </div>
  );
}

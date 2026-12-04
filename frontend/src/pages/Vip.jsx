import { useEffect, useState } from "react";
import { Crown, Lock, Zap, BadgeCheck, Loader2 } from "lucide-react";
import api from "../lib/api";
import { formatINR } from "../lib/format";
import { PageHeader } from "../components/PageHeader";
import { IconTile } from "../components/IconTile";

const BenefitRow = ({ icon, title, sub, value }) => (
  <div className="flex items-center gap-3 py-3">
    <IconTile icon={icon} tone="gold" size={40} />
    <div className="flex-1 min-w-0">
      <div className="text-[15px] text-zinc-100">{title}</div>
      <div className="text-xs text-zinc-400 mt-0.5">{sub}</div>
    </div>
    <span className="px-3 h-8 rounded-md border border-[#F5C518]/50 text-[#F5C518] text-sm inline-flex items-center">{value}</span>
  </div>
);

export default function Vip() {
  const [d, setD] = useState(null);
  const [sel, setSel] = useState(null);
  const [tab, setTab] = useState("levels");
  useEffect(() => { api.get("/vip/status").then((r) => { setD(r.data); setSel(r.data.current.level); }).catch(() => {}); }, []);
  if (!d) return (<div data-testid="vip-page"><PageHeader title="VIP" /><div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#F5C518]" /></div></div>);

  const played = d.daily_wagered;
  const tier = d.tiers.find((t) => t.level === sel) || d.current;
  const open = played >= tier.min_wagered;

  return (
    <div className="pb-8" data-testid="vip-page">
      <PageHeader title="VIP" />
      <div className="grid grid-cols-2 gap-3 mb-3">
        <div className="rounded-lg bg-[#1B1D21] border border-white/5 py-3 text-center">
          <div className="text-lg text-[#F5C518] tabular-nums" data-testid="vip-played">{formatINR(played)}</div>
          <div className="text-xs text-zinc-400 mt-0.5">Played today</div>
        </div>
        <div className="rounded-lg bg-[#1B1D21] border border-white/5 py-3 text-center">
          <div className="text-lg text-white" data-testid="vip-current">{d.current.name}</div>
          <div className="text-xs text-zinc-400 mt-0.5">My level today</div>
        </div>
      </div>
      <div className="rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-400 mb-3">Your VIP level is based on how much you play each day and restarts at 00:00 IST.</div>

      <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 snap-x">
        {d.tiers.map((t) => {
          const reached = played >= t.min_wagered;
          const pct = t.min_wagered ? Math.min(100, Math.round((played / t.min_wagered) * 100)) : 100;
          return (
            <button key={t.level} type="button" onClick={() => setSel(t.level)} data-testid={`vip-tier-${t.name.toLowerCase()}`}
                    className={`snap-start shrink-0 w-[78%] rounded-xl p-4 text-left text-white border-2 ${sel === t.level ? "border-white/70" : "border-transparent"}`}
                    style={{ background: `linear-gradient(135deg, ${t.perks.badge_color} 0%, #2A2D34 130%)` }}>
              <div className="flex items-center gap-2">
                <Crown className="w-5 h-5" />
                <span className="text-xl font-semibold">{t.name}</span>
                <span className="ml-auto text-xs inline-flex items-center gap-1">{reached ? <><BadgeCheck className="w-4 h-4" /> Reached</> : <><Lock className="w-3.5 h-3.5" /> Not open yet</>}</span>
              </div>
              <div className="text-xs mt-2 opacity-90">{reached ? "You have reached this level today" : `Play ${formatINR(t.min_wagered - played)} more today to reach ${t.name}`}</div>
              <div className="h-1.5 rounded-full bg-black/30 mt-4 overflow-hidden"><div className="h-full bg-[#F5C518]" style={{ width: `${pct}%` }} /></div>
              <div className="flex justify-between text-[11px] mt-1.5 opacity-90 tabular-nums"><span>{formatINR(Math.min(played, t.min_wagered))} / {formatINR(t.min_wagered)}</span><span>₹1 played = ₹1 progress</span></div>
            </button>
          );
        })}
      </div>

      <div className="rounded-xl bg-[#1B1D21] border border-white/5 px-4 mt-3">
        <div className="flex items-center gap-2 py-3 border-b border-white/5 text-[15px] text-zinc-100"><Crown className="w-4 h-4 text-[#F5C518]" /> {tier.name} benefits {!open && <span className="text-xs text-zinc-500">(locked)</span>}</div>
        <BenefitRow icon={BadgeCheck} title="Level badge" sub="Shown on your profile" value={tier.name} />
        <BenefitRow icon={Zap} title="Withdrawals" sub="How fast your withdrawal is reviewed" value={tier.perks.withdraw_priority ? "Priority" : "Standard"} />
      </div>

      <div className="grid grid-cols-2 mt-4 rounded-t-xl overflow-hidden">
        {[["levels", "Levels"], ["rules", "Rules"]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} data-testid={`vip-tab-${k}`}
                  className={`h-11 text-[15px] bg-[#1B1D21] border-b-2 ${tab === k ? "text-[#F5C518] border-[#F5C518]" : "text-zinc-400 border-transparent"}`}>{l}</button>
        ))}
      </div>
      <div className="rounded-b-xl bg-[#1B1D21] border border-t-0 border-white/5 p-4 text-sm">
        {tab === "levels" ? d.tiers.map((t) => (
          <div key={t.level} className="flex justify-between py-2 border-b border-white/5 last:border-0">
            <span className="text-zinc-100">{t.name}</span><span className="text-zinc-400 tabular-nums">{formatINR(t.min_wagered)} played in a day</span>
          </div>
        )) : (
          <ul className="space-y-2 text-zinc-300 list-disc pl-4">
            <li>Every ₹1 you play in any game counts ₹1 towards your level.</li>
            <li>Your level is worked out from today's play and restarts at 00:00 IST.</li>
            <li>VIP is a status level. It gives a badge, and Platinum and above get priority withdrawals.</li>
          </ul>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import api from "../lib/api";
import { Crown, ChevronUp, Lock } from "lucide-react";
import { formatINR } from "../lib/format";

export default function VipCard() {
  const [data, setData] = useState(null);
  useEffect(() => {
    (async () => {
      try { const r = await api.get("/vip/status"); setData(r.data); }
      catch { /* ignore */ }
    })();
  }, []);
  if (!data) return null;
  const cur = data.current;
  const next = data.next;
  return (
    <div className="clay p-6 mb-5" data-testid="vip-card">
      <div className="flex items-center gap-2 mb-3">
        <Crown className="w-4 h-4" style={{ color: cur.perks.badge_color }} />
        <div className="text-[10px] uppercase tracking-[0.3em] text-slate-400 font-bold">VIP level</div>
        <span className="ml-auto text-[10px] uppercase tracking-widest text-slate-500">total wagered ₹{data.total_wagered.toLocaleString()}</span>
      </div>
      <div className="flex items-center gap-3">
        <div className="clay-chip w-14 h-14 flex items-center justify-center" style={{ color: cur.perks.badge_color }}>
          <Crown className="w-7 h-7" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-heading text-2xl font-semibold" style={{ color: cur.perks.badge_color }}>{cur.name}</div>
          {next ? (
            <div className="text-xs text-slate-400 mt-0.5">
              {formatINR(data.to_next)} more to <b className="text-yellow-300">{next.name}</b>
            </div>
          ) : (
            <div className="text-xs text-yellow-300 mt-0.5">Top tier reached</div>
          )}
        </div>
      </div>

      {next && (
        <div className="mt-4">
          <div className="h-2 rounded-full bg-black/40 overflow-hidden">
            <div className="h-full rounded-full"
                 style={{ width: `${Math.round((data.progress || 0) * 100)}%`,
                          background: `linear-gradient(90deg, ${cur.perks.badge_color}, ${next.perks.badge_color})` }} />
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 mt-4">
        <Perk label="Daily bonus" value={`${cur.perks.daily_bonus_multiplier}×`} />
        <Perk label="Extra spins" value={`+${cur.perks.spin_extra_per_day}/day`} />
        <Perk label="Withdraw" value={cur.perks.withdraw_priority ? "Priority" : "Standard"} />
      </div>

      <div className="mt-5 pt-4 border-t border-white/5">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-2">All tiers</div>
        <div className="space-y-1.5">
          {data.tiers.map((t) => {
            const reached = data.total_wagered >= t.min_wagered;
            const isCurrent = t.level === cur.level;
            return (
              <div key={t.level}
                   className={`flex items-center justify-between p-2 rounded-lg ${isCurrent ? "bg-yellow-500/10 border border-yellow-500/30" : "bg-black/20"}`}
                   data-testid={`vip-tier-${t.name.toLowerCase()}`}>
                <div className="flex items-center gap-2">
                  {reached
                    ? <ChevronUp className="w-3.5 h-3.5" style={{ color: t.perks.badge_color }} />
                    : <Lock className="w-3.5 h-3.5 text-slate-600" />}
                  <span className={`text-sm ${reached ? "" : "text-slate-500"}`} style={reached ? { color: t.perks.badge_color } : {}}>{t.name}</span>
                </div>
                <div className="text-xs text-slate-500">₹{t.min_wagered.toLocaleString()} wagered</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Perk({ label, value }) {
  return (
    <div className="clay-chip p-3 text-center">
      <div className="text-[9px] uppercase tracking-widest text-slate-500">{label}</div>
      <div className="text-sm font-bold mt-0.5">{value}</div>
    </div>
  );
}

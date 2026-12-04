import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useInviteBase } from "../lib/referral";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import {
  Copy, Check, Share2, ChevronRight, Users, ScrollText, Percent,
  BookOpen, HeadphonesIcon, Wallet, TrendingUp, Award, Loader2,
} from "lucide-react";
import { toast } from "sonner";

/**
 * BDG-style "Agency" dashboard.
 *
 * - Gold hero: yesterday's total commission
 * - Direct vs Team stat split (register / deposit count / amount / first-deposits)
 * - Big gold INVITATION LINK CTA
 * - Menu rows to sub-pages: Subordinates, Commission detail, Invitation rules, Rebate ratio
 * - Promotion data footer (This Week / Total / Direct / Team)
 */
export default function Promotions() {
  const base = useInviteBase();
  const { user } = useAuth();
  const [ov, setOv] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/promotions/agency-overview");
      setOv(data);
    } catch (e) { toast.error(errorText(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!ov) return (
    <div className="flex items-center justify-center py-16 text-slate-400 font-mono text-xs">
      <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading agency…
    </div>
  );

  const code = ov.referral_code;
  const shareUrl = `${base}/register?ref=${code}`;

  const copy = async (text, label = "code") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
      toast.success(`${label} copied`);
    } catch { toast.error("Copy failed"); }
  };

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: "Join Loomix", text: `Use my code ${code} for ₹1,000 bonus!`, url: shareUrl });
      } else {
        await copy(shareUrl, "Invitation link");
      }
    } catch { /* user cancelled */ }
  };

  return (
    <div data-testid="promotions-page" className="pb-4">
      {/* Gold hero — Yesterday's total commission */}
      <div className="relative rounded-xl overflow-hidden mb-4"
           style={{ background: "linear-gradient(135deg, #f6c341 0%, #d99a1e 45%, #a86a0f 100%)" }}
           data-testid="agency-hero">
        <div className="absolute inset-0 opacity-30 pointer-events-none"
             style={{ background: "radial-gradient(circle at 80% 0%, rgba(255,255,255,0.45) 0%, transparent 60%)" }} />
        <div className="relative px-5 py-5 text-center text-[#2a1a05]">
          <div className="text-3xl font-bold tabular-nums tracking-tight">
            {formatINR(ov.yesterday.amount)}
          </div>
          <div className="inline-block mt-1.5 px-3 py-0.5 rounded-full bg-black/40 text-yellow-200 text-[10px] font-semibold uppercase tracking-wider">
            Yesterday's total commission
          </div>
          <div className="text-[10px] mt-1 text-[#3a2408]/80 font-medium">
            Upgrade the level to increase commission income
          </div>
        </div>

        {/* Stats split: Direct | Team */}
        <div className="grid grid-cols-2 divide-x divide-white/10 bg-black/85 text-slate-100">
          <StatColumn
            title="Direct subordinates"
            testid="agency-direct"
            rows={[
              ["Number of register", ov.direct.registered],
              ["Deposit number", ov.direct.deposit_count],
              ["Deposit amount", formatINR(ov.direct.deposit_amount), "text-yellow-300"],
              ["First deposit", ov.direct.first_deposit_count, "text-emerald-300"],
            ]}
          />
          <StatColumn
            title="Team subordinates"
            testid="agency-team"
            rows={[
              ["Number of register", ov.team.registered],
              ["Deposit number", ov.team.deposit_count],
              ["Deposit amount", formatINR(ov.team.deposit_amount), "text-yellow-300"],
              ["First deposit", ov.team.first_deposit_count, "text-emerald-300"],
            ]}
          />
        </div>
      </div>

      {/* Invitation link CTA */}
      <button
        onClick={() => copy(shareUrl, "Invitation link")}
        data-testid="agency-invite-cta"
        className="w-full py-3 rounded-xl text-sm font-bold tracking-wide uppercase text-[#2a1a05] mb-3 press-haptic inline-flex items-center justify-center gap-2"
        style={{ background: "linear-gradient(90deg, #e6b53a 0%, #f6d366 50%, #b98524 100%)",
                 boxShadow: "0 4px 14px rgba(217,154,30,0.35), inset 0 -2px 4px rgba(0,0,0,0.15)" }}
      >
        {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
        {copied ? "Link copied!" : "Copy invitation link"}
      </button>

      {/* Secondary share row */}
      <div className="grid grid-cols-2 gap-2 mb-3">
        <button onClick={() => copy(code, "Code")} data-testid="agency-code-copy"
                className="py-2 rounded-lg text-[11px] font-semibold border border-yellow-500/40 bg-yellow-500/10 text-yellow-300 inline-flex items-center justify-center gap-1.5">
          <Copy className="w-3.5 h-3.5" /> Copy code · {code}
        </button>
        <button onClick={share} data-testid="agency-share-btn"
                className="py-2 rounded-lg text-[11px] font-semibold border border-white/10 bg-black/40 text-slate-200 inline-flex items-center justify-center gap-1.5">
          <Share2 className="w-3.5 h-3.5" /> Share to friends
        </button>
      </div>

      {/* Menu rows */}
      <div className="space-y-2 mb-4">
        <MenuRow to="/invitation-bonus" icon={Award} label="Invitation bonus" hint="One-time rewards for inviting friends" testid="agency-menu-invite-bonus" />
        <MenuRow to="/promotions/subordinates" icon={Users} label="Subordinate data" hint={`${ov.direct.registered + ov.team.registered} members`} testid="agency-menu-subordinates" />
        <MenuRow to="/promotions/commission" icon={ScrollText} label="Commission detail" hint={`${ov.week.entries} entries this week`} testid="agency-menu-commission" />
        <MenuRow to="/promotions/rules" icon={BookOpen} label="Invitation rules" hint="How referral works" testid="agency-menu-rules" />
        <MenuRow to="/promotions/rebate" icon={Percent} label="Rebate ratio" hint="0.7% / 0.5% / 0.3% of turnover" testid="agency-menu-rebate" />
        <MenuRow to="/help" icon={HeadphonesIcon} label="Agent line customer service" hint="Contact support" testid="agency-menu-support" />
      </div>

      {/* Promotion data footer */}
      <div className="rounded-xl border border-white/5 bg-[#1B1D21] p-3" data-testid="agency-footer">
        <div className="flex items-center gap-2 mb-2">
          <Award className="w-3.5 h-3.5 text-yellow-400" />
          <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-300">Promotion data</div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <FooterStat label="This week" value={formatINR(ov.week.amount)} />
          <FooterStat label="Total commission" value={formatINR(ov.lifetime.amount)} />
          <FooterStat label="Direct subordinate" value={ov.direct.registered} />
          <FooterStat label="Team subordinates" value={ov.team.registered} />
        </div>
      </div>
    </div>
  );
}

function StatColumn({ title, testid, rows }) {
  return (
    <div className="px-3 py-3" data-testid={testid}>
      <div className="text-[11px] tracking-wide text-yellow-400 font-semibold text-center mb-2.5 pb-2 border-b border-white/5">{title}</div>
      <div className="space-y-1.5">
        {rows.map(([label, value, color]) => (
          <div key={label} className="flex items-center justify-between gap-2">
            <div className="text-[11px] text-slate-400 leading-tight truncate">{label}</div>
            <div className={`text-sm font-semibold ${color || "text-slate-100"} tabular-nums shrink-0`}>{value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MenuRow({ to, icon: Icon, label, hint, testid }) {
  return (
    <Link to={to} data-testid={testid}
          className="flex items-center gap-3 rounded-xl px-3 py-3 bg-[#1B1D21] border border-white/5 active:opacity-80">
      <div className="w-9 h-9 rounded-lg bg-yellow-500/15 flex items-center justify-center shrink-0">
        <Icon className="w-4.5 h-4.5 text-yellow-300" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-slate-100 truncate">{label}</div>
        {hint && <div className="text-[11px] text-slate-500 truncate">{hint}</div>}
      </div>
      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
    </Link>
  );
}

function FooterStat({ label, value }) {
  return (
    <div className="rounded-lg bg-black/40 border border-white/5 px-2 py-2 text-center">
      <div className="text-base font-semibold text-yellow-300 tabular-nums truncate">{value}</div>
      <div className="text-[10px] text-slate-400 tracking-wide">{label}</div>
    </div>
  );
}

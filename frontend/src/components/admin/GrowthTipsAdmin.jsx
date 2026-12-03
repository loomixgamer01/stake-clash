import { useEffect, useState } from "react";
import { Copy, CheckSquare, Square } from "lucide-react";
import { toast } from "sonner";
import api from "../../lib/api";
import { safeCopy } from "../../lib/clipboard";

const TIPS = [
  ["Sign-ups", "Share your admin invite link in your Telegram/WhatsApp channels every day with a clear first-recharge offer."],
  ["Sign-ups", "Give each manager a target of new members per week and review it on the Managers page."],
  ["Sign-ups", "Keep the welcome bonus simple: one number, one rule, shown on the home screen."],
  ["Sign-ups", "Post real winner screenshots (with permission) instead of made-up numbers; trust brings referrals."],
  ["First recharge", "Watch Performing agents daily and fast-track withdrawals for agents bringing real first recharges."],
  ["First recharge", "Make USDT TRC-20 the default deposit: it credits automatically in about a minute."],
  ["First recharge", "Answer stuck-deposit alerts within 30 minutes; slow deposits are the top reason players leave."],
  ["Daily activity", "Run a daily Spin and small check-in rewards so players open the app every day."],
  ["Daily activity", "Announce one short promotion per day with the AI copy writer and change it daily."],
  ["Daily activity", "Use flat turnover commissions (L1/L2/L3) so referrers earn from steady play, not big losses."],
  ["Steady profit", "Keep RTP stable and published; frequent changes look suspicious and hurt retention."],
  ["Steady profit", "Check Winners & losers weekly: a few large winners are normal, look for abuse patterns like multi-accounts."],
  ["Steady profit", "Approve withdrawals quickly; fast payouts are the best advertising a gaming app has."],
  ["Steady profit", "Set clear wagering rules on bonuses and keep them visible in the Wallet."],
  ["Responsible play", "Offer deposit limits and a self-exclusion option; it protects players and your reputation."],
];

export const GrowthTipsAdmin = () => {
  const [link, setLink] = useState(null);
  const [done, setDone] = useState(() => JSON.parse(localStorage.getItem("growth-tips-done") || "[]"));
  useEffect(() => { api.get("/admin/invite-link").then((r) => setLink(r.data)).catch(() => {}); }, []);
  const toggle = (i) => setDone((d) => {
    const n = d.includes(i) ? d.filter((x) => x !== i) : [...d, i];
    localStorage.setItem("growth-tips-done", JSON.stringify(n));
    return n;
  });
  return (
    <div className="space-y-4 max-w-3xl" data-testid="admin-growth-section">
      <div className="card-surface rounded-xl p-5" data-testid="admin-invite-card">
        <div className="text-sm font-semibold text-slate-900">Your admin invite link</div>
        <div className="text-xs text-slate-500 mt-0.5">Anyone can register with it. {link ? `${link.signups} sign-ups so far.` : ""}</div>
        {link?.url && (
          <div className="flex gap-2 mt-3">
            <input readOnly value={link.url} data-testid="admin-invite-url" className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono text-slate-900" />
            <button type="button" data-testid="admin-invite-copy" onClick={async () => ((await safeCopy(link.url)) ? toast.success("Link copied") : toast.error("Copy failed"))}
                    className="btn-gold px-4 rounded-lg text-xs inline-flex items-center gap-1.5"><Copy className="w-3.5 h-3.5" /> Copy</button>
          </div>
        )}
      </div>
      <div className="card-surface rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="text-sm font-semibold text-slate-900">Growth checklist</div>
          <span className="text-xs text-slate-500" data-testid="growth-progress">{done.length}/{TIPS.length} done</span>
        </div>
        <div className="space-y-1">
          {TIPS.map(([cat, t], i) => (
            <button key={i} type="button" onClick={() => toggle(i)} data-testid={`growth-tip-${i}`}
                    className="w-full text-left flex items-start gap-3 px-2 py-2 rounded-lg hover:bg-slate-50 transition-colors">
              {done.includes(i) ? <CheckSquare className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" /> : <Square className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />}
              <span className={`text-sm ${done.includes(i) ? "text-slate-400 line-through" : "text-slate-800"}`}>
                <span className="text-[10px] uppercase tracking-wider text-amber-700 font-semibold mr-2">{cat}</span>{t}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

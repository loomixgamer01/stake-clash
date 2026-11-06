import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import {
  User, Wallet as WalletIcon, History, Users as UsersIcon, Crown, Trophy, Shield, LogOut,
  Copy, Check, ChevronRight, Banknote, FileText, ShieldCheck, BookOpen, KeyRound, Mail,
  ArrowDownToLine, ArrowUpFromLine, Bitcoin, Send,
} from "lucide-react";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import api from "../lib/api";
import { safeCopy } from "../lib/clipboard";
import VipCard from "../components/VipCard";

function Row({ to, onClick, icon: Icon, label, hint, danger, testid, accent }) {
  const inner = (
    <div className="flex items-center justify-between gap-3 px-4 py-4 rounded-xl bg-black/30 border border-white/5 active:bg-white/5 hover:bg-white/[0.03]"
         data-testid={testid}>
      <div className="flex items-center gap-3">
        <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${
          danger ? "bg-red-500/15 text-red-300"
          : accent === "emerald" ? "bg-emerald-500/15 text-emerald-300"
          : accent === "sky" ? "bg-sky-500/15 text-sky-300"
          : accent === "violet" ? "bg-violet-500/15 text-violet-300"
          : "bg-yellow-500/15 text-yellow-300"
        }`}>
          <Icon className="w-4 h-4" />
        </div>
        <div>
          <div className={`text-sm ${danger ? "text-red-300" : "text-slate-100"}`}>{label}</div>
          {hint && <div className="text-[11px] text-slate-500">{hint}</div>}
        </div>
      </div>
      <ChevronRight className="w-4 h-4 text-slate-500" />
    </div>
  );
  if (to) return <Link to={to}>{inner}</Link>;
  return <button onClick={onClick} className="w-full text-left">{inner}</button>;
}

function SectionTitle({ children }) {
  return (
    <div className="text-[10px] uppercase tracking-[0.25em] text-slate-500 font-bold font-mono mt-6 mb-2 px-1">{children}</div>
  );
}

export default function Account() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const [tg, setTg] = useState(user?.telegram_username || "");
  const [tgBusy, setTgBusy] = useState(false);

  useEffect(() => { setTg(user?.telegram_username || ""); }, [user]);

  if (!user) return null;

  const saveTelegram = async () => {
    setTgBusy(true);
    try {
      const r = await api.put("/users/me/profile", { telegram_username: tg });
      toast.success(r.data.telegram_username
        ? `Telegram saved: @${r.data.telegram_username}`
        : "Telegram username removed");
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Couldn't save");
    } finally { setTgBusy(false); }
  };

  const copyCode = async () => {
    const ok = await safeCopy(user.referral_code || "");
    if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1500); }
    else toast.error("Copy failed — long-press to copy");
  };

  const doLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="max-w-2xl mx-auto pb-8" data-testid="account-page">
      {/* Profile header */}
      <div className="aurora-stage py-1 mb-5">
        <div className="aurora-card p-6 relative overflow-hidden">
        <div className="absolute -top-16 -right-16 w-52 h-52 rounded-full bg-yellow-500/15 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-yellow-400 to-amber-700 flex items-center justify-center font-heading font-semibold text-2xl text-[#1a1208]">
            {user.username.slice(0, 2).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-xs uppercase tracking-widest text-yellow-400">@{user.username}</div>
            <div className="font-heading text-xl font-semibold mt-0.5 truncate">{user.email}</div>
            <div className="text-[11px] text-slate-500 mt-1">UID · {user.id.slice(-8).toUpperCase()}</div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 mt-5">
          <div className="text-center p-3 rounded-xl bg-black/30 border border-white/5">
            <div className="text-[10px] uppercase tracking-widest text-slate-500">Balance</div>
            <div className="font-heading text-xl text-yellow-300 font-semibold mt-1" data-testid="account-balance">{formatINR(user.coins)}</div>
          </div>
          <div className="text-center p-3 rounded-xl bg-black/30 border border-white/5">
            <div className="text-[10px] uppercase tracking-widest text-slate-500">Wins</div>
            <div className="font-heading text-xl text-emerald-300 font-semibold mt-1">{user.wins}</div>
          </div>
          <div className="text-center p-3 rounded-xl bg-black/30 border border-white/5">
            <div className="text-[10px] uppercase tracking-widest text-slate-500">Losses</div>
            <div className="font-heading text-xl text-red-300 font-semibold mt-1">{user.losses}</div>
          </div>
        </div>
        </div>
      </div>

      <VipCard />

      {/* Referral code */}
      <div className="card-surface rounded-xl p-5 mb-5">
        <div className="text-xs uppercase tracking-widest text-slate-400 font-bold mb-2">My referral code</div>
        <div className="flex items-center justify-between gap-3">
          <div className="font-heading font-semibold text-3xl text-yellow-300 tracking-widest" data-testid="account-referral-code">
            {user.referral_code || "—"}
          </div>
          <button onClick={copyCode} data-testid="account-copy-code"
                  className="px-4 py-2 rounded-md text-xs border border-yellow-500/40 bg-yellow-500/10 text-yellow-300 inline-flex items-center gap-1.5">
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <div className="text-[11px] text-slate-500 mt-2">Earn 0.7% / 0.5% / 0.3% of every bet your team makes.</div>
      </div>

      {/* Telegram username — for agents / top referrers so admin can reach you */}
      <div className="card-surface rounded-xl p-5 mb-5" data-testid="account-telegram-card">
        <div className="flex items-center gap-2 mb-2">
          <Send className="w-4 h-4 text-sky-400" />
          <div className="text-xs uppercase tracking-widest text-slate-400 font-bold">Telegram username</div>
          {user.telegram_username && (
            <span className="ml-auto text-[10px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full">linked</span>
          )}
        </div>
        <div className="flex gap-2">
          <div className="flex-1 flex items-center bg-black/40 border border-white/10 rounded-lg overflow-hidden">
            <span className="px-3 text-slate-500 font-mono text-sm">@</span>
            <input
              value={tg}
              onChange={(e) => setTg(e.target.value.replace(/^@/, ""))}
              placeholder="yourname"
              data-testid="account-telegram-input"
              className="flex-1 bg-transparent py-2.5 pr-3 outline-none text-sm"
              maxLength={32}
            />
          </div>
          <button onClick={saveTelegram} disabled={tgBusy}
                  data-testid="account-telegram-save"
                  className="btn-gold px-4 py-2 rounded-md text-xs">
            {tgBusy ? "…" : "Save"}
          </button>
        </div>
        <div className="text-[11px] text-slate-500 mt-2">
          {user.telegram_username
            ? <>Linked as <a href={`https://t.me/${user.telegram_username}`} target="_blank" rel="noopener noreferrer" className="text-sky-300 underline">@{user.telegram_username}</a> · Admin or top referrers can reach you here.</>
            : "Top agents who add a Telegram username can be contacted directly by admin & their team."
          }
        </div>
      </div>

      {/* Wallet actions */}
      <SectionTitle>Wallet</SectionTitle>
      <div className="space-y-2.5">
        <Row to="/wallet?tab=recharge" icon={ArrowDownToLine} accent="emerald" label="Recharge" hint="Deposit INR or USDT" testid="account-row-recharge" />
        <Row to="/wallet?tab=withdraw" icon={ArrowUpFromLine} accent="sky" label="Withdraw" hint="To UPI / Bank / USDT" testid="account-row-withdraw" />
        <Row to="/account/bank" icon={Banknote} accent="violet" label="Bank card" hint="Manage UPI / bank / USDT addresses" testid="account-row-bank" />
        <Row to="/wallet?tab=history" icon={History} label="Recharge & withdraw history" hint="All past transactions" testid="account-row-history-wallet" />
      </div>

      {/* Profile & Rewards */}
      <SectionTitle>Profile & rewards</SectionTitle>
      <div className="space-y-2.5">
        <Row to="/account/security" icon={KeyRound} label="Change password" hint="Update your sign-in password" testid="account-row-pwd" />
        <Row to="/promotions" icon={Crown} label="VIP & promotion centre" hint="Tier perks & invite earnings" testid="account-row-promo" />
        <Row to="/friends" icon={UsersIcon} label="Friends" hint="Challenge friends to a duel" testid="account-row-friends" />
        <Row to="/history" icon={History} label="Game history" hint="Past bets & results" testid="account-row-game-history" />
        <Row to="/leaderboard" icon={Trophy} label="Leaderboard" hint="Top players this week" testid="account-row-leaderboard" />
      </div>

      {/* Help / Legal */}
      <SectionTitle>Help & legal</SectionTitle>
      <div className="space-y-2.5">
        <Row to="/how-to-play" icon={BookOpen} label="How to play" hint="Rules for every game" testid="account-row-howto" />
        <Row to="/fairness" icon={ShieldCheck} label="Fairness & odds" hint="Published RTP for every game" testid="account-row-fairness" />
        <Row to="/terms" icon={FileText} label="Terms & conditions" hint="18+ only · please read before play" testid="account-row-terms" />
        <Row to="/privacy" icon={ShieldCheck} label="Privacy policy" hint="How we use your data" testid="account-row-privacy" />
        <Row to="/help" icon={Mail} label="Support" hint="Reach our team" testid="account-row-support" />
        {user.role === "admin" && (
          <Row to="/admin" icon={Shield} label="Admin panel" hint="Control center" testid="account-row-admin" />
        )}
        <Row onClick={doLogout} icon={LogOut} label="Logout" danger testid="account-row-logout" />
      </div>

      <div className="text-center text-[10px] text-slate-600 mt-8 uppercase tracking-widest">
        Loomix · Fair odds · v1.1 · Strictly 18+
      </div>
    </div>
  );
}

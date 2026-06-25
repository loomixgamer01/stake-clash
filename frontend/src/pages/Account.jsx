import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import {
  User, Wallet, History, Users as UsersIcon, Crown, Trophy, Shield, LogOut, Copy, Check,
  Volume2, ChevronRight,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import VipCard from "../components/VipCard";

function Row({ to, onClick, icon: Icon, label, hint, danger, testid }) {
  const inner = (
    <div className="flex items-center justify-between gap-3 px-4 py-4 rounded-xl bg-black/30 border border-white/5 active:bg-white/5"
         data-testid={testid}>
      <div className="flex items-center gap-3">
        <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${danger ? "bg-red-500/15 text-red-300" : "bg-yellow-500/15 text-yellow-300"}`}>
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

export default function Account() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);

  if (!user) return null;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(user.referral_code || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { toast.error("Copy failed"); }
  };

  const doLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="max-w-2xl mx-auto pb-8" data-testid="account-page">
      {/* Profile header card */}
      <div className="card-surface rounded-2xl p-6 mb-5 relative overflow-hidden">
        <div className="absolute -top-16 -right-16 w-52 h-52 rounded-full bg-yellow-500/15 blur-3xl" />
        <div className="relative z-10 flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-yellow-400 to-amber-700 flex items-center justify-center font-heading font-black text-2xl text-[#1a1208]">
            {user.username.slice(0, 2).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-xs uppercase tracking-widest text-yellow-400">@{user.username}</div>
            <div className="font-heading text-xl font-black mt-0.5 truncate">{user.email}</div>
            <div className="text-[11px] text-slate-500 mt-1">UID · {user.id.slice(-6).toUpperCase()}</div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 mt-5">
          <div className="text-center p-3 rounded-xl bg-black/30 border border-white/5">
            <div className="text-[10px] uppercase tracking-widest text-slate-500">Balance</div>
            <div className="font-heading text-xl text-yellow-300 font-black mt-1" data-testid="account-balance">{formatINR(user.coins)}</div>
          </div>
          <div className="text-center p-3 rounded-xl bg-black/30 border border-white/5">
            <div className="text-[10px] uppercase tracking-widest text-slate-500">Wins</div>
            <div className="font-heading text-xl text-emerald-300 font-black mt-1">{user.wins}</div>
          </div>
          <div className="text-center p-3 rounded-xl bg-black/30 border border-white/5">
            <div className="text-[10px] uppercase tracking-widest text-slate-500">Losses</div>
            <div className="font-heading text-xl text-red-300 font-black mt-1">{user.losses}</div>
          </div>
        </div>
      </div>

      <VipCard />

      {/* Referral code */}
      <div className="card-surface rounded-2xl p-5 mb-5">        <div className="text-xs uppercase tracking-widest text-slate-400 font-bold mb-2">My referral code</div>
        <div className="flex items-center justify-between gap-3">
          <div className="font-heading font-black text-3xl text-yellow-300 tracking-widest" data-testid="account-referral-code">
            {user.referral_code || "—"}
          </div>
          <button onClick={copyCode} data-testid="account-copy-code"
                  className="px-4 py-2 rounded-md text-xs border border-yellow-500/40 bg-yellow-500/10 text-yellow-300 inline-flex items-center gap-1.5">
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <div className="text-[11px] text-slate-500 mt-2">Earn 0.6% / 0.2% / 0.08% on every bet in your team.</div>
      </div>

      {/* Quick menu */}
      <div className="space-y-2.5">
        <Row to="/wallet" icon={Wallet} label="Wallet" hint="Recharge & withdraw" testid="account-row-wallet" />
        <Row to="/promotions" icon={Crown} label="Promotion centre" hint="My team & earnings" testid="account-row-promo" />
        <Row to="/help" icon={Trophy} label="How everything works" hint="Game rules, payouts, VIP, referrals" testid="account-row-help" />
        <Row to="/friends" icon={UsersIcon} label="Friends" hint="Challenge friends to a duel" testid="account-row-friends" />
        <Row to="/history" icon={History} label="Game history" hint="Past bets & results" testid="account-row-history" />
        <Row to="/leaderboard" icon={Trophy} label="Leaderboard" hint="Top players this week" testid="account-row-leaderboard" />
        {user.role === "admin" && (
          <Row to="/admin" icon={Shield} label="Admin panel" hint="Control center" testid="account-row-admin" />
        )}
        <Row onClick={doLogout} icon={LogOut} label="Logout" danger testid="account-row-logout" />
      </div>

      <div className="text-center text-[10px] text-slate-600 mt-6 uppercase tracking-widest">
        CoinClash · Provably Fair · v1.0
      </div>
    </div>
  );
}

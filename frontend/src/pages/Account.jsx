import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import {
  Wallet as WalletIcon, History, Users as UsersIcon, Crown, Trophy, Shield, LogOut,
  Copy, Check, ChevronRight, Banknote, FileText, ShieldCheck, BookOpen, KeyRound,
  ArrowDownToLine, ArrowUpFromLine, Send, Gift, Headphones, Megaphone,
} from "lucide-react";
import { IconTile, TileLink } from "../components/IconTile";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import api from "../lib/api";
import { safeCopy } from "../lib/clipboard";
import VipCard from "../components/VipCard";

function ListRow({ to, icon, tone, label, value, testid }) {
  return (
    <Link to={to} data-testid={testid} className="flex items-center gap-3 px-4 py-3.5 active:bg-white/5 transition-colors">
      <IconTile icon={icon} tone={tone} size={30} />
      <span className="flex-1 text-[15px] text-zinc-100">{label}</span>
      {value && <span className="text-sm text-zinc-400">{value}</span>}
      <ChevronRight className="w-4 h-4 text-zinc-500" />
    </Link>
  );
}

function HistoryCard({ to, icon, tone, title, sub, testid }) {
  return (
    <Link to={to} data-testid={testid} className="flex items-center gap-3 rounded-xl bg-[#1B1D21] border border-white/5 px-3 py-4 active:opacity-80 transition-opacity">
      <IconTile icon={icon} tone={tone} size={36} />
      <span className="min-w-0">
        <span className="block text-[15px] text-zinc-100 leading-tight">{title}</span>
        <span className="block text-xs text-zinc-500 mt-0.5">{sub}</span>
      </span>
    </Link>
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

  const uid = user.id.slice(-8).toUpperCase();
  const joined = user.created_at ? new Date(user.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "";

  return (
    <div className="-mx-4 -mt-5 pb-6" data-testid="account-page">
      <div className="px-4 pt-6 pb-20 rounded-b-[28px]" style={{ background: "linear-gradient(120deg,#F3D27A 0%,#D9A441 55%,#B9832A 100%)" }}>
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-[#101114] text-[#F5C518] flex items-center justify-center font-heading font-semibold text-2xl border-2 border-white/60 shrink-0">
            {user.username.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 text-[#1a1208]">
            <div className="font-heading text-lg font-semibold uppercase truncate" data-testid="account-username">{user.username}</div>
            <button type="button" onClick={() => safeCopy(uid).then((ok) => ok && toast.success("UID copied"))} data-testid="account-uid"
                    className="mt-1 inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-[#101114]/85 text-[#F5C518] text-xs font-mono">
              UID | {uid} <Copy className="w-3 h-3" />
            </button>
            {joined && <div className="text-xs mt-1 opacity-80">Joined: {joined}</div>}
          </div>
        </div>
      </div>

      <div className="px-4 -mt-14 space-y-3">
        <div className="rounded-xl bg-[#1B1D21] border border-white/5 p-4">
          <div className="text-sm text-zinc-400">Total balance</div>
          <div className="font-heading text-2xl font-semibold text-white mt-1 tabular-nums" data-testid="account-balance">{formatINR(user.coins)}</div>
          <div className="grid grid-cols-4 gap-1 mt-4">
            <TileLink to="/wallet?tab=history" icon={WalletIcon} tone="red" label="Wallet" size={36} testid="account-row-history-wallet" />
            <TileLink to="/wallet?tab=recharge" icon={ArrowDownToLine} tone="orange" label="Deposit" size={36} testid="account-row-recharge" />
            <TileLink to="/wallet?tab=withdraw" icon={ArrowUpFromLine} tone="blue" label="Withdraw" size={36} testid="account-row-withdraw" />
            <TileLink to="/promotions" icon={Crown} tone="green" label="VIP" size={36} testid="account-row-promo" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <HistoryCard to="/history" icon={History} tone="blue" title="Game history" sub="My game history" testid="account-row-game-history" />
          <HistoryCard to="/wallet?tab=history" icon={FileText} tone="green" title="Transaction" sub="My transaction history" testid="account-card-transactions" />
          <HistoryCard to="/wallet?tab=recharge" icon={ArrowDownToLine} tone="red" title="Deposit" sub="My deposit history" testid="account-card-deposit" />
          <HistoryCard to="/wallet?tab=withdraw" icon={ArrowUpFromLine} tone="orange" title="Withdraw" sub="My withdraw history" testid="account-card-withdraw" />
        </div>

        <VipCard />

        <div className="rounded-xl bg-[#1B1D21] border border-white/5 p-4">
          <div className="text-sm text-zinc-400">My referral code</div>
          <div className="flex items-center justify-between gap-3 mt-1">
            <div className="font-heading font-semibold text-2xl text-[#F5C518] tracking-widest" data-testid="account-referral-code">{user.referral_code || "—"}</div>
            <button onClick={copyCode} data-testid="account-copy-code" className="px-4 h-9 rounded-full text-xs border border-[#F5C518]/50 text-[#F5C518] inline-flex items-center gap-1.5">
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-[#1B1D21] border border-white/5 divide-y divide-white/5 overflow-hidden">
          <ListRow to="/bonuses" icon={Gift} tone="gold" label="Bonuses" testid="account-row-bonuses" />
          <ListRow to="/account/bank" icon={Banknote} tone="gold" label="Bank card" testid="account-row-bank" />
          <ListRow to="/friends" icon={UsersIcon} tone="gold" label="Friends" testid="account-row-friends" />
          <ListRow to="/leaderboard" icon={Trophy} tone="gold" label="Leaderboard" testid="account-row-leaderboard" />
          {user.role === "admin" && <ListRow to="/admin" icon={Shield} tone="gold" label="Admin panel" testid="account-row-admin" />}
        </div>

      {/* Telegram username — for agents / top referrers so admin can reach you */}
      <div className="rounded-xl bg-[#1B1D21] border border-white/5 p-4 mt-3" data-testid="account-telegram-card">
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


        <div className="rounded-xl bg-[#1B1D21] border border-white/5 p-4">
          <div className="text-[15px] text-zinc-100 mb-4">Service center</div>
          <div className="grid grid-cols-3 gap-y-5">
            <TileLink to="/account/security" icon={KeyRound} tone="gold" label="Password" size={36} testid="account-row-pwd" />
            <TileLink to="/help" icon={Headphones} tone="gold" label="Customer service" size={36} testid="account-row-support" />
            <TileLink to="/how-to-play" icon={BookOpen} tone="gold" label="Beginner's guide" size={36} testid="account-row-howto" />
            <TileLink to="/bonuses" icon={Megaphone} tone="gold" label="Announcement" size={36} testid="account-row-announcement" />
            <TileLink to="/terms" icon={FileText} tone="gold" label="Terms" size={36} testid="account-row-terms" />
            <TileLink to="/privacy" icon={ShieldCheck} tone="gold" label="Privacy" size={36} testid="account-row-privacy" />
          </div>
        </div>

        <button type="button" onClick={doLogout} data-testid="account-row-logout"
                className="w-full h-12 rounded-full border border-[#F5C518]/60 text-[#F5C518] text-[15px] inline-flex items-center justify-center gap-2 active:bg-[#F5C518]/10 transition-colors">
          <LogOut className="w-4 h-4" /> Log out
        </button>
        <div className="text-center text-[11px] text-zinc-600">Loomix · Strictly 18+ · Play responsibly</div>
      </div>
    </div>
  );
}

import { useEffect, useState, useCallback } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import {
  Gift, Users, Copy, Check, TrendingUp, Layers, Share2, Calendar, ChevronRight, Crown,
} from "lucide-react";
import { toast } from "sonner";
import { motion } from "framer-motion";

function CopyField({ value, testid }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Copy failed");
    }
  };
  return (
    <button onClick={copy} data-testid={testid}
            className="flex items-center gap-2 px-3 py-2 rounded-md bg-black/40 border border-yellow-500/30 font-mono text-xs sm:text-sm hover:bg-black/60 transition-colors w-full sm:w-auto sm:max-w-[260px] min-w-0 overflow-hidden">
      <span className="text-yellow-300 truncate flex-1 text-left">{value}</span>
      {copied ? <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" /> : <Copy className="w-4 h-4 text-slate-400 flex-shrink-0" />}
    </button>
  );
}

const LEVEL_META = {
  1: { label: "Level 1", rate: "0.6%", color: "text-emerald-300", border: "border-emerald-500/30", bg: "bg-emerald-500/10" },
  2: { label: "Level 2", rate: "0.2%", color: "text-sky-300", border: "border-sky-500/30", bg: "bg-sky-500/10" },
  3: { label: "Level 3", rate: "0.08%", color: "text-violet-300", border: "border-violet-500/30", bg: "bg-violet-500/10" },
};

export default function Promotions() {
  const { user } = useAuth();
  const [summary, setSummary] = useState(null);
  const [team, setTeam] = useState(null);
  const [earnings, setEarnings] = useState(null);
  const [recent, setRecent] = useState(null);
  const [tab, setTab] = useState("overview"); // overview | team | earnings

  const load = useCallback(async () => {
    try {
      const [s, t, e, r] = await Promise.all([
        api.get("/promotions/summary"),
        api.get("/promotions/team"),
        api.get("/promotions/earnings?limit=30"),
        api.get("/promotions/recent?limit=20"),
      ]);
      setSummary(s.data); setTeam(t.data); setEarnings(e.data); setRecent(r.data);
    } catch (e) { toast.error(errorText(e)); }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (!summary) return <div className="text-slate-400 font-mono">Loading…</div>;

  const code = summary.referral_code;
  const shareUrl = `${window.location.origin}/register?ref=${code}`;

  const shareNative = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: "Join CoinClash", text: `Use my code ${code} for ₹1,000 bonus!`, url: shareUrl });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        toast.success("Link copied!");
      }
    } catch { /* user cancelled */ }
  };

  return (
    <div data-testid="promotions-page">
      <div className="mb-8">
        <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// promotion</span>
        <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2 inline-flex items-center gap-3">
          <Gift className="w-8 h-8 text-yellow-400" /> Promotion centre
        </h1>
        <p className="text-slate-400 mt-2 text-sm">
          Earn commission every time someone in your team plays. Credits arrive automatically at <b className="text-yellow-300">midnight (IST)</b>.
        </p>
      </div>

      {/* Hero referral card */}
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
        className="card-surface rounded-2xl p-6 md:p-8 mb-6 relative overflow-hidden">
        <div className="absolute -top-20 -right-20 w-72 h-72 bg-yellow-500/20 blur-3xl rounded-full" />
        <div className="relative z-10 grid md:grid-cols-2 gap-6 items-center">
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-widest text-slate-400">Your referral code</div>
            <div className="font-heading text-3xl sm:text-5xl font-black mt-1 text-yellow-300 tracking-wider sm:tracking-widest break-all" data-testid="my-referral-code">{code}</div>
            <div className="flex flex-wrap gap-2 mt-4 max-w-full">
              <CopyField value={code} testid="copy-code-btn" />
              <CopyField value={shareUrl} testid="copy-link-btn" />
              <button onClick={shareNative} data-testid="share-btn" className="inline-flex items-center gap-2 px-3 py-2 rounded-md btn-gold text-xs">
                <Share2 className="w-4 h-4" /> Share
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3 min-w-0">
            <RateCard label="L1 · Direct" rate="0.6%" hint="A→B" />
            <RateCard label="L2 · Sub" rate="0.2%" hint="B→C" />
            <RateCard label="L3 · Tail" rate="0.08%" hint="C→D" />
          </div>
        </div>
      </motion.div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <StatCard icon={<Calendar className="w-5 h-5" />} label="Today (pending)" value={formatINR(summary.today.pending_amount)} sub={`${summary.today.entries} plays`} testid="stat-today" />
        <StatCard icon={<Crown className="w-5 h-5" />} label="Lifetime earned" value={formatINR(summary.lifetime_credited)} sub="all-time credited" testid="stat-lifetime" />
        <StatCard icon={<Users className="w-5 h-5" />} label="Team size" value={summary.team.total} sub={`L1 ${summary.team.l1} · L2 ${summary.team.l2} · L3 ${summary.team.l3}`} testid="stat-team" />
        <StatCard icon={<TrendingUp className="w-5 h-5" />} label="Next credit" value="00:00 IST" sub="auto every day" testid="stat-next-credit" />
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-white/5 mb-6">
        {[
          { id: "overview", label: "Recent activity" },
          { id: "team", label: "My team" },
          { id: "earnings", label: "Daily earnings" },
        ].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} data-testid={`promo-tab-${t.id}`}
                  className={`px-4 py-2 text-sm font-mono uppercase tracking-widest border-b-2 transition-colors ${tab === t.id ? "border-yellow-500 text-yellow-300" : "border-transparent text-slate-400 hover:text-slate-200"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="card-surface rounded-2xl overflow-hidden" data-testid="promo-recent">
          {recent && recent.items.length === 0 && (
            <div className="px-6 py-10 text-center text-slate-500 text-sm font-mono">
              No commission yet. Share your code with friends — when they play, you earn 0.6% of every bet they make.
            </div>
          )}
          {recent && recent.items.map((r, i) => {
            const meta = LEVEL_META[r.level];
            return (
              <div key={i} className="flex items-center justify-between px-5 py-3 border-b border-white/5 last:border-b-0">
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-mono uppercase tracking-widest px-2 py-1 rounded-full ${meta.bg} ${meta.color} border ${meta.border}`}>
                    {meta.label} · {meta.rate}
                  </span>
                  <div>
                    <div className="text-sm">@{r.from_username}</div>
                    <div className="text-[10px] font-mono text-slate-500">{r.source} · wagered {formatINR(r.wager)}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-yellow-300 font-bold">+{formatINR(r.amount || Math.round(r.amount_float))}</div>
                  <div className="text-[10px] font-mono text-slate-500">{r.credited ? "credited" : "pending"} · {r.date_key}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === "team" && team && (
        <div className="space-y-4" data-testid="promo-team">
          {[1, 2, 3].map((lvl) => {
            const meta = LEVEL_META[lvl];
            const list = lvl === 1 ? team.l1 : lvl === 2 ? team.l2 : team.l3;
            return (
              <div key={lvl} className="card-surface rounded-2xl p-5">
                <div className="flex items-center gap-3 mb-3">
                  <span className={`text-xs font-mono uppercase tracking-widest px-2.5 py-1 rounded-full ${meta.bg} ${meta.color} border ${meta.border}`}>
                    <Layers className="inline w-3 h-3 mr-1" /> {meta.label} · {meta.rate}
                  </span>
                  <span className="text-slate-500 font-mono text-sm">{list.length} members</span>
                </div>
                {list.length === 0 && <div className="text-xs text-slate-500 font-mono">No members yet at this level.</div>}
                {list.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {list.map((m) => (
                      <div key={m.id} className="flex items-center justify-between p-3 rounded-lg border border-white/5 bg-black/20">
                        <div>
                          <div className="text-sm">@{m.username}</div>
                          <div className="text-[10px] font-mono text-slate-500">
                            joined {new Date(m.joined_at).toLocaleDateString()}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono text-xs text-slate-300">{m.bets_played || 0} bets</div>
                          <div className="font-mono text-[10px] text-slate-500">{formatINR(m.total_wagered || 0)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === "earnings" && earnings && (
        <div className="card-surface rounded-2xl overflow-hidden" data-testid="promo-earnings">
          <div className="px-5 py-3 border-b border-white/5 text-xs uppercase tracking-widest text-slate-400 font-mono flex items-center justify-between">
            <span>Daily earnings ledger</span>
            <span className="text-slate-600">credits arrive at 00:00 IST</span>
          </div>
          {earnings.days.length === 0 && (
            <div className="px-6 py-10 text-center text-slate-500 text-sm font-mono">No earnings yet.</div>
          )}
          {earnings.days.map((d) => (
            <div key={d.date_key} className="flex items-center justify-between px-5 py-3 border-b border-white/5 last:border-b-0">
              <div>
                <div className="text-sm font-mono">{d.date_key}</div>
                <div className="text-[10px] font-mono text-slate-500">{d.entries} plays · {d.credited ? "credited" : "pending"}</div>
              </div>
              <div className="text-right">
                <div className="font-mono text-yellow-300 font-bold text-lg">{formatINR(d.amount)}</div>
                {d.credited && <ChevronRight className="inline w-3 h-3 text-emerald-400" />}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RateCard({ label, rate, hint }) {
  return (
    <div className="rounded-lg sm:rounded-xl border border-white/10 px-1.5 py-2 sm:p-4 text-center bg-black/30 min-w-0 overflow-hidden">
      <div className="text-[9px] sm:text-[10px] uppercase tracking-wider sm:tracking-widest text-slate-500 font-mono truncate">{label}</div>
      <div className="font-heading text-lg sm:text-3xl font-black text-yellow-300 mt-1">{rate}</div>
      <div className="text-[9px] sm:text-[10px] font-mono text-slate-500 mt-1 truncate">{hint}</div>
    </div>
  );
}

function StatCard({ icon, label, value, sub, testid }) {
  return (
    <div className="card-surface rounded-xl p-5" data-testid={testid}>
      <div className="text-yellow-400 mb-2">{icon}</div>
      <div className="text-xs uppercase tracking-widest text-slate-500">{label}</div>
      <div className="font-mono text-2xl text-slate-100 mt-1 font-semibold">{value}</div>
      <div className="text-[10px] font-mono text-slate-500 mt-1">{sub}</div>
    </div>
  );
}

import { sounds } from "../lib/sound";
import { useEffect, useState, useCallback } from "react";
import api, { errorText } from "../lib/api";
import { useInviteBase } from "../lib/referral";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Sparkles, Users, Crown, Loader2, X, Share2, Copy, Check } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";

const COLORS = ["#1B1D21", "#24272D"];

function SegmentWheel({ segments, rotation, spinning, size = 280 }) {
  // SVG wheel — segments evenly distributed, pointer on top.
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 6;
  const n = segments.length;
  const angle = 360 / n;

  return (
    <div className="relative" style={{ width: size, height: size }}>
      {/* Outer glow ring */}
      <div className="absolute -inset-3 rounded-full opacity-50 blur-2xl"
           style={{ background: "radial-gradient(circle, rgba(245,197,24,0.12), transparent 70%)" }} />

      {/* Pointer (top) */}
      <div className="absolute left-1/2 -translate-x-1/2 -top-1 z-20"
           style={{ width: 0, height: 0,
                    borderLeft: "16px solid transparent",
                    borderRight: "16px solid transparent",
                    borderTop: "26px solid #F5C518",
                    filter: "drop-shadow(0 4px 6px rgba(0,0,0,0.45))" }} />

      <motion.svg
        viewBox={`0 0 ${size} ${size}`}
        width={size} height={size}
        animate={{ rotate: rotation }}
        transition={spinning ? { duration: 4.5, ease: [0.18, 0.9, 0.25, 1] } : { duration: 0 }}
        style={{ filter: "drop-shadow(0 12px 24px rgba(0,0,0,0.45))" }}
      >
        {/* Outer ring */}
        <circle cx={cx} cy={cy} r={r + 4} fill="#101114" stroke="rgba(245,197,24,0.35)" strokeWidth="1.5" />
        {segments.map((seg, i) => {
          const start = i * angle - 90 - angle / 2;
          const end = start + angle;
          const startRad = (start * Math.PI) / 180;
          const endRad = (end * Math.PI) / 180;
          const x1 = cx + r * Math.cos(startRad);
          const y1 = cy + r * Math.sin(startRad);
          const x2 = cx + r * Math.cos(endRad);
          const y2 = cy + r * Math.sin(endRad);
          const largeArc = angle > 180 ? 1 : 0;
          const fill = seg.kind === "jackpot" ? "#F5C518" : COLORS[i % COLORS.length];
          const path = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
          // Label position
          const midRad = ((start + end) / 2 * Math.PI) / 180;
          const tx = cx + r * 0.62 * Math.cos(midRad);
          const ty = cy + r * 0.62 * Math.sin(midRad);
          const rotateLabel = (start + end) / 2 + 90;
          const isJackpot = seg.kind === "jackpot";
          return (
            <g key={i}>
              <path d={path} fill={fill} stroke="#101114" strokeWidth="2" />
              <text x={tx} y={ty}
                    transform={`rotate(${rotateLabel} ${tx} ${ty})`}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={isJackpot ? 18 : 15}
                    fontWeight={600}
                    fill={isJackpot ? "#101114" : "#E4E4E7"}
                    style={{ fontFamily: "Inter, sans-serif", fontVariantNumeric: "tabular-nums" }}>
                {seg.label}
              </text>
            </g>
          );
        })}
        {/* Center hub */}
        <circle cx={cx} cy={cy} r={26} fill="#F5C518" stroke="#101114" strokeWidth="3" />
        <circle cx={cx} cy={cy} r={8} fill="#101114" />
      </motion.svg>
    </div>
  );
}

export default function SpinWheel({ onClose }) {
  const base = useInviteBase();
  const { user, refresh } = useAuth();
  const [status, setStatus] = useState(null);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try { const r = await api.get("/spin/status"); setStatus(r.data); }
    catch (e) { toast.error(errorText(e)); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const spin = async () => {
    if (spinning) return;
    if (!status || (status.free_spins_today + status.bonus_spins) <= 0) {
      toast.error("No spins left — refer friends to earn more!");
      return;
    }
    setSpinning(true);
    setResult(null);
    try {
      const r = await api.post("/spin/spin");
      const idx = r.data.segment_index;
      const segCount = status.segments.length;
      const anglePer = 360 / segCount;
      // Rotate the wheel so the pointer at top points to segment `idx`.
      // With current setup: segment i is centered at angle (i*anglePer - 90 - anglePer/2 + anglePer/2) = i*anglePer - 90.
      // To align with the top (-90deg), final rotation must be -(i*anglePer) modulo 360.
      const finalAngle = 360 * 6 - idx * anglePer;  // 6 full spins + land
      setRotation(rotation + finalAngle);
      let t = 0;
      for (let i = 0; i < 40; i++) { t += 30 + i * i * 0.07 * 3; if (t < 4400) setTimeout(() => sounds.wheelTick(), t); }
      setTimeout(async () => {
        setSpinning(false);
        sounds.win();
        setResult(r.data.prize);
        setStatus(r.data.status);
        await refresh();
      }, 4600);
    } catch (e) {
      setSpinning(false);
      toast.error(errorText(e));
    }
  };

  if (!status) {
    return <div className="text-center py-10"><Loader2 className="w-6 h-6 animate-spin mx-auto text-yellow-400" /></div>;
  }

  const totalSpins = status.free_spins_today + status.bonus_spins;
  const shareUrl = `${base}/register?ref=${user?.referral_code || ""}`;

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(shareUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { toast.error("Copy failed"); }
  };

  return (
    <div className="relative w-full max-w-md mx-auto" data-testid="spin-wheel">
      {onClose && (
        <button onClick={onClose} className="absolute right-0 -top-1 text-slate-400 hover:text-white p-2" data-testid="spin-close">
          <X className="w-5 h-5" />
        </button>
      )}

      <div className="text-center mb-2">
        <div className="text-[10px] uppercase tracking-[0.3em] text-yellow-400 font-bold">Lucky Spin · Win up to ₹500</div>
        <h2 className="font-heading text-2xl font-semibold mt-1">Spin the golden wheel</h2>
        <p className="text-[11px] text-slate-400 mt-1 leading-tight">
          1 free spin every day · prizes ₹1 to ₹500 · resets at 00:00 IST
        </p>
        {!status.jackpot_unlocked && (
          <p className="text-[10px] text-yellow-300/80 mt-1">
            Jackpot locked · refer {status.jackpot_threshold - status.qualified_referrals} more friend{status.jackpot_threshold - status.qualified_referrals === 1 ? "" : "s"} who recharge ₹{status.qualified_deposit_min}+
          </p>
        )}
        {status.jackpot_unlocked && (
          <p className="text-[10px] text-emerald-300 mt-1">Jackpot unlocked · you can now hit ₹500</p>
        )}
      </div>

      <div className="flex justify-center my-5">
        <SegmentWheel segments={status.segments} rotation={rotation} spinning={spinning} />
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        <Tile label="Free today" value={status.free_spins_today} accent="text-yellow-300" testid="spin-free" />
        <Tile label="Bonus spins" value={status.bonus_spins} accent="text-emerald-300" testid="spin-bonus" />
        <Tile label="Qualified ref" value={`${status.qualified_referrals}/${status.jackpot_threshold}`} accent="text-zinc-100" testid="spin-qualified" />
      </div>

      <button
        onClick={spin}
        disabled={spinning || totalSpins <= 0}
        data-testid="spin-btn"
        className="btn-gold w-full py-3.5 rounded-lg text-sm disabled:opacity-50 inline-flex items-center justify-center gap-2"
      >
        {spinning ? <><Loader2 className="w-4 h-4 animate-spin" /> Spinning…</> :
          totalSpins > 0 ? <><Sparkles className="w-4 h-4" /> SPIN ({totalSpins} left)</> :
          "No spins left"}
      </button>

      {/* Referral CTA */}
      <div className="card-surface rounded-xl p-3 mt-3">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-yellow-400" />
            <div className="text-[11px] uppercase tracking-widest font-bold">Earn bonus spins</div>
          </div>
          <div className="text-[10px] font-mono text-emerald-300">+1 spin per ₹{status.qualified_deposit_min}+ referral</div>
        </div>
        <p className="text-[11px] text-slate-400 mb-2 leading-tight">
          Every friend who recharges ₹{status.qualified_deposit_min}+ gives you <b className="text-emerald-300">+1 bonus spin</b>. Get {status.jackpot_threshold} qualified referrals to unlock the <b className="text-yellow-300">₹500 jackpot</b>.
        </p>
        <div className="flex gap-1.5">
          <input readOnly value={shareUrl} className="flex-1 min-w-0 bg-black/40 border border-white/10 rounded-md px-2 py-1.5 text-[11px] font-mono outline-none truncate" data-testid="spin-share-url" />
          <button onClick={copyLink} data-testid="spin-share-copy"
                  className="px-2.5 py-1.5 rounded-md text-[11px] border border-yellow-500/40 bg-yellow-500/10 text-yellow-300 inline-flex items-center gap-1 shrink-0">
            {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}{copied ? "Copied" : "Copy"}
          </button>
          {navigator.share && (
            <button onClick={() => navigator.share?.({ url: shareUrl, title: "Join Loomix" })}
                    className="px-2.5 py-1.5 rounded-md text-[11px] border border-white/10 text-slate-300 inline-flex items-center gap-1 shrink-0">
              <Share2 className="w-3 h-3" /> Share
            </button>
          )}
        </div>
      </div>

      {/* How it works */}
      <details className="mt-3 rounded-xl border border-white/5 bg-black/20 overflow-hidden">
        <summary className="px-3 py-2 text-[11px] uppercase tracking-widest text-slate-400 cursor-pointer select-none flex items-center justify-between">
          <span>How it works</span>
          <span className="text-slate-600 text-[10px]">tap</span>
        </summary>
        <ul className="px-4 pb-3 pt-1 text-[11px] text-slate-400 space-y-1 list-disc marker:text-yellow-400/60">
          <li>You get <b className="text-yellow-300">1 free spin</b> every day at 00:00 IST.</li>
          <li>Extra <b className="text-emerald-300">bonus spins</b> stack when your friends recharge ₹{status.qualified_deposit_min}+.</li>
          <li data-testid="spin-odds">Odds: <b>₹1–₹15</b> {(100 - (status.odds?.near_pct ?? 2) - (status.odds?.jackpot_pct ?? 0)).toFixed(0)}% · <b>₹490–₹498</b> {status.odds?.near_pct ?? 2}% · <b>₹500</b> {status.odds?.jackpot_pct ?? 0}%.</li>
          <li>The <b className="text-yellow-300">₹500 jackpot slot</b> unlocks after {status.jackpot_threshold} qualified referrals (1% chance once unlocked).</li>
          <li>All prizes are credited instantly to your wallet.</li>
        </ul>
      </details>

      {/* Result splash */}
      <AnimatePresence>
        {result && (
          <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="absolute inset-0 z-30 flex flex-col items-center justify-center rounded-xl bg-black/85 backdrop-blur"
            data-testid="spin-result"
            onClick={() => setResult(null)}
          >
            <Crown className={`w-10 h-10 mb-2 ${result.kind === "jackpot" ? "text-yellow-300" : result.kind === "near" ? "text-amber-300" : "text-emerald-300"}`} />
            <div className="font-heading font-semibold text-5xl text-yellow-300">+{formatINR(result.value)}</div>
            <div className="text-[11px] text-slate-300 mt-2 uppercase tracking-widest">
              {result.kind === "jackpot" ? "Jackpot won!" :
               result.kind === "near" ? "so close! big win" :
               "added to your balance"}
            </div>
            <button onClick={() => setResult(null)} className="mt-4 text-xs text-slate-400 underline">tap to continue</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Tile({ label, value, accent, testid }) {
  return (
    <div className="text-center p-3 rounded-lg border border-white/5 bg-black/30" data-testid={testid}>
      <div className="text-[9px] uppercase tracking-widest text-slate-500">{label}</div>
      <div className={`font-heading font-semibold text-lg mt-0.5 ${accent}`}>{value}</div>
    </div>
  );
}

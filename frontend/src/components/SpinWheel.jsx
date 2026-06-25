import { useEffect, useState, useCallback } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Sparkles, Users, Crown, Loader2, X, Share2, Copy, Check } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";

const COLORS = ["#ef4444", "#f59e0b", "#10b981", "#3b82f6", "#a855f7", "#ec4899", "#06b6d4", "#84cc16", "#eab308", "#f97316"];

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
           style={{ background: "radial-gradient(circle, rgba(234,179,8,0.6), transparent 70%)" }} />

      {/* Pointer (top) */}
      <div className="absolute left-1/2 -translate-x-1/2 -top-1 z-20"
           style={{ width: 0, height: 0,
                    borderLeft: "16px solid transparent",
                    borderRight: "16px solid transparent",
                    borderTop: "26px solid #facc15",
                    filter: "drop-shadow(0 4px 6px rgba(0,0,0,0.45))" }} />

      <motion.svg
        viewBox={`0 0 ${size} ${size}`}
        width={size} height={size}
        animate={{ rotate: rotation }}
        transition={spinning ? { duration: 4.5, ease: [0.18, 0.9, 0.25, 1] } : { duration: 0 }}
        style={{ filter: "drop-shadow(0 12px 24px rgba(0,0,0,0.45))" }}
      >
        {/* Outer ring */}
        <circle cx={cx} cy={cy} r={r + 4} fill="#0b0b10" />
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
          const fill = COLORS[i % COLORS.length];
          const path = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
          // Label position
          const midRad = ((start + end) / 2 * Math.PI) / 180;
          const tx = cx + r * 0.62 * Math.cos(midRad);
          const ty = cy + r * 0.62 * Math.sin(midRad);
          const rotateLabel = (start + end) / 2 + 90;
          const isJackpot = seg.kind === "jackpot";
          return (
            <g key={i}>
              <path d={path} fill={fill} stroke="#0b0b10" strokeWidth="2" />
              <text x={tx} y={ty}
                    transform={`rotate(${rotateLabel} ${tx} ${ty})`}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={isJackpot ? 20 : 16}
                    fontWeight={isJackpot ? 900 : 700}
                    fill="#0b0b10"
                    style={{ fontFamily: "Unbounded, sans-serif" }}>
                {seg.label}
              </text>
            </g>
          );
        })}
        {/* Center hub */}
        <circle cx={cx} cy={cy} r={28} fill="#facc15" stroke="#0b0b10" strokeWidth="3" />
        <circle cx={cx} cy={cy} r={10} fill="#0b0b10" />
      </motion.svg>
    </div>
  );
}

export default function SpinWheel({ onClose }) {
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
      setTimeout(async () => {
        setSpinning(false);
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
  const shareUrl = `${window.location.origin}/register?ref=${user?.referral_code || ""}`;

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
        <div className="text-xs uppercase tracking-[0.3em] text-yellow-400 font-bold">Lucky Spin</div>
        <h2 className="font-heading text-3xl font-black mt-1">Get up to ₹500</h2>
        <p className="text-[11px] text-slate-400 mt-1">
          {status.jackpot_unlocked
            ? "Jackpot unlocked! You can now hit ₹500."
            : `Refer ${status.jackpot_threshold} friends who recharge ₹${status.qualified_deposit_min}+ to unlock the ₹500 jackpot.`}
        </p>
      </div>

      <div className="flex justify-center my-5">
        <SegmentWheel segments={status.segments} rotation={rotation} spinning={spinning} />
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        <Tile label="Free today" value={status.free_spins_today} accent="text-yellow-300" testid="spin-free" />
        <Tile label="Bonus spins" value={status.bonus_spins} accent="text-emerald-300" testid="spin-bonus" />
        <Tile label="Qualified ref" value={`${status.qualified_referrals}/${status.jackpot_threshold}`} accent="text-violet-300" testid="spin-qualified" />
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
      <div className="card-surface rounded-xl p-4 mt-4">
        <div className="flex items-center gap-2 mb-2">
          <Users className="w-4 h-4 text-yellow-400" />
          <div className="text-xs uppercase tracking-widest font-bold">Earn more spins</div>
        </div>
        <p className="text-xs text-slate-400 mb-3">
          Each friend that recharges ₹{status.qualified_deposit_min}+ earns you <b className="text-emerald-300">+1 bonus spin</b>.
          Once {status.jackpot_threshold} qualify, the wheel can hit <b className="text-yellow-300">₹500</b>.
        </p>
        <div className="flex gap-2">
          <input readOnly value={shareUrl} className="flex-1 bg-black/40 border border-white/10 rounded-md px-3 py-2 text-xs outline-none" data-testid="spin-share-url" />
          <button onClick={copyLink} data-testid="spin-share-copy"
                  className="px-3 py-2 rounded-md text-xs border border-yellow-500/40 bg-yellow-500/10 text-yellow-300 inline-flex items-center gap-1.5">
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{copied ? "Copied" : "Copy"}
          </button>
          {navigator.share && (
            <button onClick={() => navigator.share?.({ url: shareUrl, title: "Join CoinClash" })}
                    className="px-3 py-2 rounded-md text-xs border border-white/10 text-slate-300 inline-flex items-center gap-1.5">
              <Share2 className="w-3.5 h-3.5" /> Share
            </button>
          )}
        </div>
      </div>

      {/* Result splash */}
      <AnimatePresence>
        {result && (
          <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="absolute inset-0 z-30 flex flex-col items-center justify-center rounded-2xl bg-black/85 backdrop-blur"
            data-testid="spin-result"
            onClick={() => setResult(null)}
          >
            <Crown className={`w-10 h-10 mb-2 ${result.kind === "jackpot" ? "text-yellow-300" : result.kind === "near" ? "text-amber-300" : "text-emerald-300"}`} />
            <div className="font-heading font-black text-5xl text-yellow-300">+{formatINR(result.value)}</div>
            <div className="text-[11px] text-slate-300 mt-2 uppercase tracking-widest">
              {result.kind === "jackpot" ? "🎉 jackpot won!" :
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
      <div className={`font-heading font-black text-lg mt-0.5 ${accent}`}>{value}</div>
    </div>
  );
}

import { GemArt, BombArt } from "./MinesArt";
import { motion } from "framer-motion";

/**
 * Animated SVG preview banners rendered inline in each game page header.
 * Purely CSS+SVG — no image assets. Instant load, scales perfectly.
 */

const container = "relative w-full aspect-[16/7] overflow-hidden bg-[#14161A] border-b border-white/[0.06]";

export function ColorPreview() {
  const bands = ["#ef4444", "#10b981", "#a855f7"];
  return (
    <div className={container} data-testid="preview-color">
      <div className="absolute inset-0 flex items-center justify-center gap-3">
        {bands.map((c, i) => (
          <motion.div key={c}
                      className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl"
                      style={{ background: c }}
                      animate={{ scale: [1, 1.15, 1], rotate: [0, 8, -8, 0] }}
                      transition={{ duration: 2.4, delay: i * 0.3, repeat: Infinity }} />
        ))}
      </div>
    </div>
  );
}

export function NumberPreview() {
  return (
    <div className={container} data-testid="preview-number">
      <div className="absolute inset-0 flex items-center justify-center gap-2">
        {[3, 7, 1, 5, 9].map((n, i) => (
          <motion.div key={i}
                      className="w-10 h-14 sm:w-12 sm:h-16 rounded-lg bg-[#1B1D21] border border-white/10 flex items-center justify-center font-heading font-semibold text-2xl sm:text-3xl text-zinc-100"
                      animate={{ y: [0, -8, 0], opacity: [0.4, 1, 0.4] }}
                      transition={{ duration: 1.8, delay: i * 0.2, repeat: Infinity }}>
            {n}
          </motion.div>
        ))}
      </div>
    </div>
  );
}

export function MinesPreview() {
  return (
    <div className={container} data-testid="preview-mines">
      <div className="absolute inset-0 grid grid-cols-5 grid-rows-3 gap-1.5 p-2.5">
        {[...Array(15)].map((_, i) => {
          const isMine = i === 4 || i === 11;
          const hidden = i === 7 || i === 13;
          return (
            <motion.div key={i}
                        className={`relative overflow-hidden rounded-md flex items-center justify-center
                                    ${hidden ? "mine-tile" : isMine ? "mine-tile-hit" : "mine-tile-gem"}`}
                        initial={{ scale: 0.4, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ delay: i * 0.05, type: "spring", stiffness: 260, damping: 18 }}>
              {hidden ? null : isMine ? <BombArt className="h-[70%] w-auto" lit /> : <GemArt className="h-[70%] w-auto" />}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

export function BeadFallPreview() {
  return (
    <div className={container} data-testid="preview-beadfall">
      <svg viewBox="0 0 100 44" className="absolute inset-0 w-full h-full" preserveAspectRatio="none">
        {[...Array(6)].map((_, r) => (
          [...Array(r + 3)].map((_, c) => {
            const x = 50 + (c - (r + 2) / 2) * 12;
            const y = 4 + (r + 1) * 5;
            return <circle key={`${r}-${c}`} cx={x} cy={y} r="0.8" fill="#71717A" opacity="0.9" />;
          })
        ))}
      </svg>
      <motion.div className="absolute w-3 h-3 rounded-full bg-[#F5C518]"
                  animate={{
                    left: ["50%", "44%", "56%", "50%", "62%", "58%"],
                    top: ["8%", "20%", "35%", "50%", "68%", "85%"],
                  }}
                  transition={{ duration: 2.2, repeat: Infinity, times: [0, 0.2, 0.4, 0.6, 0.8, 1] }}
                  style={{ transform: "translate(-50%,-50%)" }} />
      <div className="absolute bottom-0 left-[8%] right-[8%] h-[10%] flex gap-[2px]">
        {["#F5C518","rgba(245,197,24,0.55)","rgba(255,255,255,0.14)","rgba(255,255,255,0.08)","rgba(255,255,255,0.14)","rgba(245,197,24,0.55)","#F5C518"].map((c, i) => (
          <div key={i} className="flex-1 rounded-t" style={{ background: c }} />
        ))}
      </div>
    </div>
  );
}

export function CoinPreview() {
  return (
    <div className={container} data-testid="preview-coin">
      <motion.div className="absolute inset-0 flex items-center justify-center"
                  animate={{ rotateY: [0, 180, 360, 540, 720] }}
                  transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                  style={{ perspective: 800 }}>
        <div className="w-20 h-20 rounded-full flex items-center justify-center font-heading font-semibold text-3xl text-black"
             style={{
               background: "#F5C518",
               boxShadow: "0 6px 14px rgba(0,0,0,0.35)",
             }}>
          ₹
        </div>
      </motion.div>
    </div>
  );
}

export function DicePreview() {
  const face = "grid grid-cols-3 gap-1 w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-white p-2 shadow-[0_8px_24px_rgba(0,0,0,0.4)]";
  const dot = "rounded-full bg-slate-900";
  return (
    <div className={container} data-testid="preview-dice">
      <div className="absolute inset-0 flex items-center justify-center gap-4">
        <motion.div className={face}
                    animate={{ rotate: [0, 90, 180, 270, 360], y: [0, -8, 0, -8, 0] }}
                    transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}>
          <div className={dot} /><div /><div className={dot} />
          <div /><div className={dot} /><div />
          <div className={dot} /><div /><div className={dot} />
        </motion.div>
        <motion.div className={face}
                    animate={{ rotate: [360, 270, 180, 90, 0], y: [-8, 0, -8, 0, -8] }}
                    transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}>
          <div className={dot} /><div /><div className={dot} />
          <div /><div /><div />
          <div className={dot} /><div /><div className={dot} />
        </motion.div>
      </div>
    </div>
  );
}

export function NumberGuessPreview() {
  return (
    <div className={container} data-testid="preview-numberguess">
      <div className="absolute inset-0 flex items-center justify-center">
        <motion.div className="relative w-24 h-24 rounded-xl bg-[#1B1D21] border border-white/10 flex items-center justify-center font-heading font-semibold text-[#F5C518] text-5xl tabular-nums"
                    animate={{ scale: [1, 1.08, 1] }}
                    transition={{ duration: 1.4, repeat: Infinity }}>
          <motion.span key="num"
                       animate={{ opacity: [0, 1, 1, 0], y: [10, 0, 0, -10] }}
                       transition={{ duration: 1.6, repeat: Infinity, times: [0, 0.15, 0.85, 1] }}>
            77
          </motion.span>
        </motion.div>
      </div>
    </div>
  );
}

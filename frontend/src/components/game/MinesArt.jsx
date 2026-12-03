import { useId } from "react";
import { motion } from "framer-motion";

export const GemArt = ({ className = "w-8 h-8" }) => {
  const id = useId().replace(/:/g, "");
  return (
  <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
    <defs>
      <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#A7F3D0" /><stop offset="0.5" stopColor="#10B981" /><stop offset="1" stopColor="#047857" />
      </linearGradient>
    </defs>
    <path d="M14 22 L24 10 H40 L50 22 L32 54 Z" fill={`url(#g${id})`} />
    <path d="M14 22 H50 L32 54 Z" fill="#059669" opacity="0.55" />
    <path d="M24 10 L28 22 L32 10 L36 22 L40 10" fill="none" stroke="#D1FAE5" strokeWidth="1.2" opacity="0.7" />
    <path d="M14 22 L32 54 L28 22 M50 22 L32 54 L36 22" fill="none" stroke="#064E3B" strokeWidth="1" opacity="0.5" />
    <path d="M22 14 L26 12 L24 20 Z" fill="#fff" opacity="0.75" />
  </svg>
  );
};

export const BombArt = ({ className = "w-8 h-8", lit = false }) => {
  const id = useId().replace(/:/g, "");
  return (
  <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
    <defs>
      <radialGradient id={`b${id}`} cx="0.35" cy="0.35" r="0.75">
        <stop offset="0" stopColor="#6B7280" /><stop offset="0.45" stopColor="#1F2937" /><stop offset="1" stopColor="#030712" />
      </radialGradient>
    </defs>
    <circle cx="30" cy="38" r="19" fill={`url(#b${id})`} />
    <rect x="34" y="14" width="10" height="9" rx="2" transform="rotate(35 39 18)" fill="#374151" />
    <path d="M44 14 C48 8, 54 10, 54 6" fill="none" stroke="#A16207" strokeWidth="2.5" strokeLinecap="round" />
    <ellipse cx="23" cy="31" rx="5" ry="3.5" fill="#fff" opacity="0.28" transform="rotate(-30 23 31)" />
    {lit && <circle cx="54" cy="6" r="4" fill="#FDE047" className="bomb-spark" />}
  </svg>
  );
};

export const Explosion = () => (
  <div className="absolute inset-0 pointer-events-none flex items-center justify-center" data-testid="mines-explosion">
    <motion.span className="absolute w-full h-full rounded-full bg-orange-400/70"
                 initial={{ scale: 0.2, opacity: 1 }} animate={{ scale: 2.4, opacity: 0 }} transition={{ duration: 0.5, ease: "easeOut" }} />
    <motion.span className="absolute w-full h-full rounded-full border-4 border-yellow-300"
                 initial={{ scale: 0.3, opacity: 1 }} animate={{ scale: 2.8, opacity: 0 }} transition={{ duration: 0.6, ease: "easeOut", delay: 0.05 }} />
    {[...Array(8)].map((_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return (
        <motion.span key={i} className="absolute w-1.5 h-1.5 rounded-full bg-yellow-200"
                     initial={{ x: 0, y: 0, opacity: 1 }} animate={{ x: Math.cos(a) * 46, y: Math.sin(a) * 46, opacity: 0 }}
                     transition={{ duration: 0.55, ease: "easeOut" }} />
      );
    })}
  </div>
);

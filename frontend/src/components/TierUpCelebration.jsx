import { useEffect, useState } from "react";
import confetti from "canvas-confetti";
import { Crown, Sparkles } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "../contexts/AuthContext";
import useLiveEvents from "../hooks/useLiveEvents";
import { sounds } from "../lib/sound";

/**
 * Listens globally for SSE `vip_tier_up` events scoped to the current user.
 * Shows a full-screen confetti + reward modal that auto-dismisses after 6s.
 */
export default function TierUpCelebration() {
  const { user, refresh } = useAuth();
  const [event, setEvent] = useState(null);

  useLiveEvents((ev) => {
    if (ev.type !== "vip_tier_up") return;
    if (!user) return;
    if (ev.payload?.user_id !== String(user.id)) return;
    setEvent(ev.payload);
    // refresh user (coins were credited)
    refresh();
  });

  useEffect(() => {
    if (!event) return;
    sounds.tierUp();
    // Triple cannon confetti from both sides
    const duration = 3500;
    const end = Date.now() + duration;
    const colors = ["#facc15", event.badge_color || "#fbbf24", "#fde047", "#ffffff"];
    const frame = () => {
      confetti({
        particleCount: 5,
        angle: 60,
        spread: 70,
        origin: { x: 0, y: 0.7 },
        colors,
        startVelocity: 55,
        gravity: 0.9,
      });
      confetti({
        particleCount: 5,
        angle: 120,
        spread: 70,
        origin: { x: 1, y: 0.7 },
        colors,
        startVelocity: 55,
        gravity: 0.9,
      });
      if (Date.now() < end) requestAnimationFrame(frame);
    };
    frame();
    // Big burst at the start
    confetti({
      particleCount: 180,
      spread: 90,
      origin: { y: 0.6 },
      colors,
      startVelocity: 45,
    });
    const t = setTimeout(() => setEvent(null), 6000);
    return () => clearTimeout(t);
  }, [event]);

  return (
    <AnimatePresence>
      {event && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm"
          data-testid="tier-up-celebration"
          onClick={() => setEvent(null)}
        >
          <motion.div
            initial={{ scale: 0.7, y: 30 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.85, y: 20 }}
            transition={{ type: "spring", stiffness: 200, damping: 18 }}
            className="card-surface rounded-xl p-10 text-center max-w-md mx-4 relative overflow-hidden"
            style={{
              borderColor: event.badge_color || "#facc15",
              borderWidth: "2px",
              borderStyle: "solid",
              boxShadow: `0 25px 70px ${event.badge_color || "#facc15"}40`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="absolute -top-24 -right-24 w-64 h-64 rounded-full blur-3xl opacity-30"
              style={{ background: event.badge_color || "#facc15" }}
            />
            <div
              className="absolute -bottom-24 -left-24 w-64 h-64 rounded-full blur-3xl opacity-20"
              style={{ background: event.badge_color || "#facc15" }}
            />
            <motion.div
              animate={{ rotate: [0, -8, 8, -4, 0], scale: [1, 1.06, 1] }}
              transition={{ duration: 1.2, repeat: Infinity, repeatType: "reverse" }}
              className="relative mx-auto w-24 h-24 rounded-full flex items-center justify-center mb-4"
              style={{
                background: `radial-gradient(circle, ${event.badge_color || "#facc15"} 0%, #000 100%)`,
              }}
            >
              <Crown className="w-12 h-12" style={{ color: event.badge_color || "#facc15" }} />
            </motion.div>
            <div className="text-xs uppercase tracking-[0.4em] text-yellow-300 font-bold relative">
              Tier up!
            </div>
            <h2 className="font-heading text-4xl font-semibold mt-2 relative" style={{ color: event.badge_color || "#facc15" }}>
              {event.tier_name} VIP
            </h2>
            <div className="text-sm text-slate-300 mt-2 relative">
              Welcome to the {event.tier_name} club
            </div>

            {event.reward > 0 && (
              <div className="mt-5 inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-yellow-500/15 border border-yellow-500/40 relative">
                <Sparkles className="w-5 h-5 text-yellow-300" />
                <span className="font-heading font-semibold text-2xl text-yellow-300">
                  +₹{event.reward.toLocaleString()}
                </span>
                <span className="text-[10px] uppercase tracking-widest text-slate-400">reward</span>
              </div>
            )}

            {event.perks && (
              <div className="mt-5 grid grid-cols-3 gap-2 text-[11px] relative">
                <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                  <div className="text-slate-500 text-[9px] uppercase tracking-widest">Daily bonus</div>
                  <div className="font-bold mt-0.5">{event.perks.daily_bonus_multiplier}×</div>
                </div>
                <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                  <div className="text-slate-500 text-[9px] uppercase tracking-widest">Extra spins</div>
                  <div className="font-bold mt-0.5">+{event.perks.spin_extra_per_day}/day</div>
                </div>
                <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                  <div className="text-slate-500 text-[9px] uppercase tracking-widest">Withdraws</div>
                  <div className="font-bold mt-0.5">{event.perks.withdraw_priority ? "Priority" : "Standard"}</div>
                </div>
              </div>
            )}

            <button
              onClick={() => setEvent(null)}
              data-testid="tier-up-dismiss"
              className="btn-gold mt-6 px-6 py-2.5 rounded-md text-xs uppercase tracking-widest relative"
            >
              Let&apos;s go
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../lib/api";
import { Gift, X, ChevronRight, Clock } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

const TODAY_KEY = () => new Date().toISOString().slice(0, 10);
const STORE_KEY = "welcome_bonus_seen_date";

export default function WelcomeBonusReminder() {
  const navigate = useNavigate();
  const [bonus, setBonus] = useState(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const r = await api.get("/promotions/first-deposit-bonus");
        if (!r.data?.enabled) return;
        if (r.data.already_received || r.data.expired) return;
        const seen = localStorage.getItem(STORE_KEY);
        if (seen === TODAY_KEY()) return;  // already shown today
        setBonus(r.data);
        setVisible(true);
      } catch { /* ignore */ }
    })();
  }, []);

  const dismiss = () => {
    localStorage.setItem(STORE_KEY, TODAY_KEY());
    setVisible(false);
  };

  const goRecharge = () => {
    dismiss();
    navigate("/wallet");
  };

  if (!bonus) return null;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          className="clay-gold p-5 mb-6 flex items-center gap-4 relative"
          data-testid="welcome-bonus-reminder"
        >
          <button onClick={dismiss}
                  className="absolute top-2 right-2 text-yellow-200/60 hover:text-yellow-100"
                  data-testid="welcome-bonus-dismiss"
                  aria-label="dismiss">
            <X className="w-4 h-4" />
          </button>
          <div className="w-14 h-14 rounded-full bg-yellow-500/20 flex items-center justify-center shrink-0">
            <Gift className="w-7 h-7 text-yellow-300" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[10px] uppercase tracking-[0.3em] text-yellow-300/70 font-bold">Welcome bonus</div>
            <div className="font-heading text-lg sm:text-xl font-black text-yellow-100 mt-0.5">
              +{bonus.percent}% on first recharge <span className="text-yellow-300">— up to ₹{bonus.max_bonus.toLocaleString()}</span>
            </div>
            <div className="text-xs text-yellow-100/70 mt-1 flex items-center gap-1.5">
              <Clock className="w-3 h-3" />
              {bonus.days_left != null ? <>Expires in <b>{bonus.days_left} day{bonus.days_left === 1 ? "" : "s"}</b></> : "Limited time"}
            </div>
          </div>
          <button onClick={goRecharge} data-testid="welcome-bonus-cta"
                  className="btn-gold px-4 py-2 rounded-md text-xs inline-flex items-center gap-1.5 whitespace-nowrap">
            Recharge <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

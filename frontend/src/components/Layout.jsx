import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import api from "../lib/api";
import { BalanceChip } from "./BalanceChip";
import { useAuth } from "../contexts/AuthContext";
import { LogOut, Plus, Swords } from "lucide-react";
import NotificationsBell from "./NotificationsBell";
import SoundToggle from "./SoundToggle";
import MobileBottomNav from "./MobileBottomNav";
import TierUpCelebration from "./TierUpCelebration";
import { AnnouncementBar } from "./AnnouncementBar";

/**
 * Mobile-only Layout.
 * The whole app is constrained to a ~430px container that centers on wide screens.
 * The bottom nav is always visible. No desktop menu at all.
 */
export default function Layout({ children }) {
  const { user, logout, refresh } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    api.post("/casino/settle").then((r) => {
      if (r.data.returned > 0) {
        toast.success(`₹${r.data.returned.toLocaleString()} returned from casino`);
        refresh();
      }
    }).catch(() => {});
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="min-h-screen text-zinc-200 bg-[#101114] player-app">
      {/* Mobile frame */}
      <div className="mx-auto w-full max-w-[430px] min-h-screen relative bg-[#101114] border-x border-white/5">
        <header className="sticky top-0 z-50 bg-[#101114] border-b border-white/5">
          <div className="px-4 h-14 flex items-center justify-between gap-2">
            <Link to="/games" data-testid="brand-link" className="flex items-center gap-2 min-w-0 shrink-0">
              <div className="w-7 h-7 rounded-lg bg-[#F5C518] flex items-center justify-center text-[#101114] flex-shrink-0">
                <Swords className="w-4 h-4" strokeWidth={2.2} />
              </div>
              <span className="font-heading font-semibold text-base tracking-tight text-white">Loom<span className="text-[#F5C518]">ix</span></span>
              {user?.is_demo && <span data-testid="demo-badge" className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-sky-500 text-black">Demo</span>}
            </Link>
            <div className="flex items-center gap-1.5 min-[380px]:gap-2 min-w-0">
              {user && user.role !== "admin" && (
                <>
                  <BalanceChip coins={user.coins} />
                  <Link to="/wallet" data-testid="recharge-btn"
                        className="btn-gold px-3 h-8 rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0">
                    <Plus className="w-3.5 h-3.5" strokeWidth={2.2} /><span className="hidden min-[380px]:inline">Add</span>
                  </Link>
                </>
              )}
              <SoundToggle />
              <NotificationsBell />
              {user && (
                <button
                  onClick={handleLogout}
                  data-testid="logout-button"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors shrink-0"
                  aria-label="Logout"
                >
                  <LogOut className="w-4 h-4" strokeWidth={2} />
                </button>
              )}
            </div>
          </div>
          {user && user.role !== "admin" && <AnnouncementBar />}
        </header>

        <main className="px-4 py-5 pb-28">{children}</main>

        <MobileBottomNav />
        <TierUpCelebration />
      </div>
    </div>
  );
}

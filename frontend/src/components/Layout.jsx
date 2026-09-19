import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { formatINRCompact } from "../lib/format";
import { LogOut, Plus, Swords } from "lucide-react";
import NotificationsBell from "./NotificationsBell";
import SoundToggle from "./SoundToggle";
import MobileBottomNav from "./MobileBottomNav";
import TierUpCelebration from "./TierUpCelebration";
import FakeRechargeTicker from "./FakeRechargeTicker";

/**
 * Mobile-only Layout.
 * The whole app is constrained to a ~430px container that centers on wide screens.
 * The bottom nav is always visible. No desktop menu at all.
 */
export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="min-h-screen text-slate-100 bg-slate-950">
      {/* Mobile frame */}
      <div className="mx-auto w-full max-w-[430px] min-h-screen relative bg-slate-950 shadow-[0_0_60px_rgba(0,0,0,0.6)]">
        <header className="sticky top-0 z-50 glass">
          <div className="px-3 h-14 flex items-center justify-between gap-2">
            <Link to="/games" data-testid="brand-link" className="flex items-center gap-1.5 min-w-0 shrink-0">
              <div className="w-7 h-7 rounded-lg bg-yellow-500 flex items-center justify-center text-black font-black flex-shrink-0">
                <Swords className="w-4 h-4" />
              </div>
              <span className="font-heading font-black text-sm tracking-tight">LOOM<span className="text-yellow-400">IX</span></span>
            </Link>
            <div className="flex items-center gap-1.5 min-w-0">
              {user && user.role !== "admin" && (
                <>
                  <div data-testid="header-balance" className="flex items-center bg-black/40 border border-yellow-500/30 rounded-full px-2 py-1 min-w-0">
                    <span className="font-mono font-bold text-yellow-300 text-[11px] truncate max-w-[70px]" data-testid="header-coins">{formatINRCompact(user.coins)}</span>
                  </div>
                  <Link to="/wallet" data-testid="recharge-btn"
                        className="btn-gold px-2 py-1 rounded-full text-[10px] font-bold inline-flex items-center gap-0.5 shrink-0">
                    <Plus className="w-3 h-3" /> Add
                  </Link>
                </>
              )}
              <SoundToggle />
              <NotificationsBell />
              {user && (
                <button
                  onClick={handleLogout}
                  data-testid="logout-button"
                  className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/5 transition-colors shrink-0"
                  aria-label="Logout"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="px-4 py-6 pb-28">{children}</main>

        <MobileBottomNav />
        <TierUpCelebration />
        <FakeRechargeTicker />
      </div>
    </div>
  );
}

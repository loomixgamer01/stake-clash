import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { usePresence } from "../contexts/PresenceContext";
import { formatINR } from "../lib/format";
import { Coins, Trophy, History, Wallet as WalletIcon, LogOut, Plus, Swords, Users, Shield } from "lucide-react";
import NotificationsBell from "./NotificationsBell";
import SoundToggle from "./SoundToggle";

const NavItem = ({ to, children, testid }) => (
  <NavLink
    to={to}
    data-testid={testid}
    className={({ isActive }) =>
      `px-4 py-2 rounded-md text-sm font-medium transition-colors ${
        isActive
          ? "bg-white/5 text-yellow-400"
          : "text-slate-400 hover:text-white hover:bg-white/5"
      }`
    }
  >
    {children}
  </NavLink>
);

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const { count: onlineCount } = usePresence();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="min-h-screen text-slate-100">
      <header className="sticky top-0 z-50 glass">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/games" data-testid="brand-link" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-yellow-500 flex items-center justify-center text-black font-black">
              <Swords className="w-5 h-5" />
            </div>
            <span className="font-heading font-black text-lg tracking-tight">COIN<span className="text-yellow-400">CLASH</span></span>
          </Link>
          <nav className="hidden md:flex items-center gap-1">
            <NavItem to="/games" testid="nav-games">Games</NavItem>
            <NavItem to="/promotions" testid="nav-promotions">Promotion</NavItem>
            <NavItem to="/friends" testid="nav-friends">Friends</NavItem>
            <NavItem to="/history" testid="nav-history">History</NavItem>
            <NavItem to="/leaderboard" testid="nav-leaderboard">Top</NavItem>
            <NavItem to="/wallet" testid="nav-wallet">Wallet</NavItem>
            {user?.role === "admin" && <NavItem to="/admin" testid="nav-admin">Admin</NavItem>}
          </nav>
          <div className="flex items-center gap-3">
            {user && (
              <>
                <div data-testid="header-online" className="hidden md:inline-flex items-center gap-2 text-xs font-mono text-slate-400 px-3 py-1.5 rounded-full bg-black/40 border border-white/10">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span data-testid="header-online-count">{onlineCount}</span> online
                </div>
                <div data-testid="header-balance" className="hidden sm:flex items-center gap-2 bg-black/40 border border-white/10 rounded-full px-4 py-1.5">
                  <Coins className="w-4 h-4 text-yellow-400" />
                  <span className="font-mono font-semibold text-yellow-300 text-sm" data-testid="header-coins">{formatINR(user.coins)}</span>
                </div>
                <Link to="/wallet" data-testid="recharge-btn" className="hidden sm:inline-flex items-center gap-1.5 btn-gold px-3 py-1.5 rounded-full text-xs">
                  <Plus className="w-3 h-3" /> Recharge
                </Link>
                <div className="text-sm hidden sm:block" data-testid="header-username">@{user.username}</div>
                <SoundToggle />
                <NotificationsBell />
                <button
                  onClick={handleLogout}
                  data-testid="logout-button"
                  className="p-2 rounded-md text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
                  aria-label="Logout"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>
        <nav className="md:hidden border-t border-white/5 px-2 py-2 flex gap-1 overflow-x-auto">
          <NavItem to="/games" testid="m-nav-games">Games</NavItem>
          <NavItem to="/promotions" testid="m-nav-promotions">Promo</NavItem>
          <NavItem to="/friends" testid="m-nav-friends">Friends</NavItem>
          <NavItem to="/history" testid="m-nav-history">History</NavItem>
          <NavItem to="/leaderboard" testid="m-nav-leaderboard">Top</NavItem>
          <NavItem to="/wallet" testid="m-nav-wallet">Wallet</NavItem>
          {user?.role === "admin" && <NavItem to="/admin" testid="m-nav-admin">Admin</NavItem>}
        </nav>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-10">{children}</main>

      <footer className="max-w-7xl mx-auto px-6 py-10 mt-16 border-t border-white/5 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono uppercase tracking-widest">COINCLASH // FAIR GAMING ARENA</span>
        <span className="font-mono">Provably fair results · Play responsibly · For games &amp; entertainment</span>
      </footer>
    </div>
  );
}

export { NavItem };

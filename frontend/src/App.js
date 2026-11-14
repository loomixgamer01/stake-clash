import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { LiveEventsProvider } from "@/contexts/LiveEventsContext";
import { PresenceProvider } from "@/contexts/PresenceContext";
import Layout from "@/components/Layout";
import ProtectedRoute from "@/components/ProtectedRoute";
import Landing from "@/pages/Landing";
import Login from "@/pages/Login";
import Register from "@/pages/Register";
import Lobby from "@/pages/Lobby";
import CreateBet from "@/pages/CreateBet";
import BetDetail from "@/pages/BetDetail";
import Wallet from "@/pages/Wallet";
import History from "@/pages/History";
import Leaderboard from "@/pages/Leaderboard";
import PaymentSuccess from "@/pages/PaymentSuccess";
import Admin from "@/pages/Admin";
import PlayArena from "@/pages/PlayArena";
import GamesHub from "@/pages/GamesHub";
import CasinoLobby from "@/pages/CasinoLobby";
import GamePlay from "@/pages/GamePlay";
import ColorLottery from "@/pages/ColorLottery";
import NumberLottery from "@/pages/NumberLottery";
import MinesGame from "@/pages/MinesGame";
import PlinkoGame from "@/pages/PlinkoGame";
import Promotions from "@/pages/Promotions";
import SubordinatesPage from "@/pages/SubordinatesPage";
import CommissionDetailPage from "@/pages/CommissionDetailPage";
import InvitationRulesPage from "@/pages/InvitationRulesPage";
import RebateRatioPage from "@/pages/RebateRatioPage";
import Friends from "@/pages/Friends";
import Account from "@/pages/Account";
import BankAccounts from "@/pages/BankAccounts";
import Security from "@/pages/Security";
import Terms from "@/pages/Terms";
import Fairness from "@/pages/Fairness";
import Privacy from "@/pages/Privacy";
import HowToPlay from "@/pages/HowToPlay";
import ForgotPassword from "@/pages/ForgotPassword";
import Help from "@/pages/Help";
import Manager from "@/pages/Manager";
import FloatingSupport from "@/components/FloatingSupport";

function Protected({ children }) {
  return (
    <ProtectedRoute>
      <Layout>{children}</Layout>
    </ProtectedRoute>
  );
}

// Server-side admin endpoints already enforce role=admin (and optional ADMIN_ALLOWED_IPS),
// but we also hide the route client-side so it isn't even rendered for non-admins.
function AdminOnly({ children }) {
  const { user } = useAuth();
  if (user === undefined) return null;  // still loading
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== "admin") return <Navigate to="/games" replace />;
  // Admin renders its OWN layout (no top user nav) for a pure control surface
  return children;
}

function ManagerOnly({ children }) {
  const { user } = useAuth();
  if (user === undefined) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== "manager" && user.role !== "admin") return <Navigate to="/games" replace />;
  // Manager dashboard renders its own layout (light theme) — skip the user Layout
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <LiveEventsProvider>
        <PresenceProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/games" element={<Protected><GamesHub /></Protected>} />
              <Route path="/casino" element={<Protected><CasinoLobby /></Protected>} />
              <Route path="/games/color" element={<Protected><ColorLottery /></Protected>} />
              <Route path="/games/number-lottery" element={<Protected><NumberLottery /></Protected>} />
              <Route path="/games/mines" element={<Protected><MinesGame /></Protected>} />
              <Route path="/games/beadfall" element={<Protected><PlinkoGame /></Protected>} />
              <Route path="/games/lottery" element={<Protected><ColorLottery /></Protected>} />
              <Route path="/games/:gameId" element={<Protected><GamePlay /></Protected>} />
              <Route path="/lobby" element={<Protected><Lobby /></Protected>} />
              <Route path="/create" element={<Protected><CreateBet /></Protected>} />
              <Route path="/bet/:id" element={<Protected><BetDetail /></Protected>} />
              <Route path="/wallet" element={<Protected><Wallet /></Protected>} />
              <Route path="/history" element={<Protected><History /></Protected>} />
              <Route path="/leaderboard" element={<Protected><Leaderboard /></Protected>} />
              <Route path="/promotions" element={<Protected><Promotions /></Protected>} />
              <Route path="/promotions/subordinates" element={<Protected><SubordinatesPage /></Protected>} />
              <Route path="/promotions/commission" element={<Protected><CommissionDetailPage /></Protected>} />
              <Route path="/promotions/rules" element={<Protected><InvitationRulesPage /></Protected>} />
              <Route path="/promotions/rebate" element={<Protected><RebateRatioPage /></Protected>} />
              <Route path="/friends" element={<Protected><Friends /></Protected>} />
              <Route path="/account" element={<Protected><Account /></Protected>} />
              <Route path="/account/bank" element={<Protected><BankAccounts /></Protected>} />
              <Route path="/account/security" element={<Protected><Security /></Protected>} />
              <Route path="/terms" element={<Protected><Terms /></Protected>} />
              <Route path="/fairness" element={<Protected><Fairness /></Protected>} />
              <Route path="/privacy" element={<Protected><Privacy /></Protected>} />
              <Route path="/how-to-play" element={<Protected><HowToPlay /></Protected>} />
              <Route path="/help" element={<Protected><Help /></Protected>} />
              <Route path="/payment/success" element={<Protected><PaymentSuccess /></Protected>} />
              <Route path="/admin" element={<AdminOnly><Admin /></AdminOnly>} />
              <Route path="/manager" element={<ManagerOnly><Manager /></ManagerOnly>} />
              <Route path="/play/:id" element={<ProtectedRoute><PlayArena /></ProtectedRoute>} />
            </Routes>
            <FloatingSupport />
          </BrowserRouter>
          <Toaster theme="dark" position="top-right" richColors />
        </PresenceProvider>
      </LiveEventsProvider>
    </AuthProvider>
  );
}

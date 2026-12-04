import "@/App.css";
import { lazy, Suspense, useEffect } from "react";
import { pageLoaders, prefetchAllPages } from "@/lib/pageLoaders";
import { PageSkeleton } from "@/components/PageSkeleton";
import { WinBurstProvider } from "@/components/game/WinBurst";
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
import GamesHub from "@/pages/GamesHub";
import FloatingSupport from "@/components/FloatingSupport";

const Lobby = lazy(pageLoaders.Lobby);
const CreateBet = lazy(pageLoaders.CreateBet);
const BetDetail = lazy(pageLoaders.BetDetail);
const Wallet = lazy(pageLoaders.Wallet);
const History = lazy(pageLoaders.History);
const Leaderboard = lazy(pageLoaders.Leaderboard);
const PaymentSuccess = lazy(pageLoaders.PaymentSuccess);
const Admin = lazy(pageLoaders.Admin);
const PlayArena = lazy(pageLoaders.PlayArena);
const CasinoLobby = lazy(pageLoaders.CasinoLobby);
const GamePlay = lazy(pageLoaders.GamePlay);
const ColorLottery = lazy(pageLoaders.ColorLottery);
const NumberLottery = lazy(pageLoaders.NumberLottery);
const MinesGame = lazy(pageLoaders.MinesGame);
const PlinkoGame = lazy(pageLoaders.PlinkoGame);
const Promotions = lazy(pageLoaders.Promotions);
const SubordinatesPage = lazy(pageLoaders.SubordinatesPage);
const CommissionDetailPage = lazy(pageLoaders.CommissionDetailPage);
const InvitationRulesPage = lazy(pageLoaders.InvitationRulesPage);
const RebateRatioPage = lazy(pageLoaders.RebateRatioPage);
const Friends = lazy(pageLoaders.Friends);
const Account = lazy(pageLoaders.Account);
const BankAccounts = lazy(pageLoaders.BankAccounts);
const Security = lazy(pageLoaders.Security);
const Terms = lazy(pageLoaders.Terms);
const Bonuses = lazy(pageLoaders.Bonuses);
const InvitationBonus = lazy(pageLoaders.InvitationBonus);
const Vip = lazy(pageLoaders.Vip);
const Privacy = lazy(pageLoaders.Privacy);
const HowToPlay = lazy(pageLoaders.HowToPlay);
const Help = lazy(pageLoaders.Help);
const Manager = lazy(pageLoaders.Manager);

function Protected({ children }) {
  return (
    <ProtectedRoute>
      <Layout><Suspense fallback={<PageSkeleton />}>{children}</Suspense></Layout>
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
  useEffect(() => { prefetchAllPages(); }, []);
  return (
    <AuthProvider>
      <LiveEventsProvider>
        <PresenceProvider>
          <BrowserRouter>
            <WinBurstProvider>
            <Suspense fallback={<PageSkeleton full />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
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
              <Route path="/bonuses" element={<Protected><Bonuses /></Protected>} />
              <Route path="/invitation-bonus" element={<Protected><InvitationBonus /></Protected>} />
              <Route path="/vip" element={<Protected><Vip /></Protected>} />
              <Route path="/privacy" element={<Protected><Privacy /></Protected>} />
              <Route path="/how-to-play" element={<Protected><HowToPlay /></Protected>} />
              <Route path="/help" element={<Protected><Help /></Protected>} />
              <Route path="/payment/success" element={<Protected><PaymentSuccess /></Protected>} />
              <Route path="/admin" element={<AdminOnly><Admin /></AdminOnly>} />
              <Route path="/manager" element={<ManagerOnly><Manager /></ManagerOnly>} />
              <Route path="/play/:id" element={<ProtectedRoute><PlayArena /></ProtectedRoute>} />
            </Routes>
            </Suspense>
            </WinBurstProvider>
            <FloatingSupport />
          </BrowserRouter>
          <Toaster theme="dark" position="top-right" richColors />
        </PresenceProvider>
      </LiveEventsProvider>
    </AuthProvider>
  );
}

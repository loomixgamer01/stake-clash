export const pageLoaders = {
  Lobby: () => import("@/pages/Lobby"),
  CreateBet: () => import("@/pages/CreateBet"),
  BetDetail: () => import("@/pages/BetDetail"),
  Wallet: () => import("@/pages/Wallet"),
  History: () => import("@/pages/History"),
  Leaderboard: () => import("@/pages/Leaderboard"),
  PaymentSuccess: () => import("@/pages/PaymentSuccess"),
  Admin: () => import("@/pages/Admin"),
  PlayArena: () => import("@/pages/PlayArena"),
  CasinoLobby: () => import("@/pages/CasinoLobby"),
  GamePlay: () => import("@/pages/GamePlay"),
  ColorLottery: () => import("@/pages/ColorLottery"),
  NumberLottery: () => import("@/pages/NumberLottery"),
  MinesGame: () => import("@/pages/MinesGame"),
  PlinkoGame: () => import("@/pages/PlinkoGame"),
  Promotions: () => import("@/pages/Promotions"),
  SubordinatesPage: () => import("@/pages/SubordinatesPage"),
  CommissionDetailPage: () => import("@/pages/CommissionDetailPage"),
  InvitationRulesPage: () => import("@/pages/InvitationRulesPage"),
  RebateRatioPage: () => import("@/pages/RebateRatioPage"),
  Friends: () => import("@/pages/Friends"),
  Account: () => import("@/pages/Account"),
  BankAccounts: () => import("@/pages/BankAccounts"),
  Security: () => import("@/pages/Security"),
  Terms: () => import("@/pages/Terms"),
  Bonuses: () => import("@/pages/Bonuses"),
  InvitationBonus: () => import("@/pages/InvitationBonus"),
  Vip: () => import("@/pages/Vip"),
  Privacy: () => import("@/pages/Privacy"),
  HowToPlay: () => import("@/pages/HowToPlay"),
  Help: () => import("@/pages/Help"),
  Manager: () => import("@/pages/Manager"),
};

const GAME_PAGES = ["ColorLottery", "NumberLottery", "MinesGame", "PlinkoGame", "GamePlay", "Wallet", "History", "Promotions", "Account"];

export function prefetchGamePages() {
  const run = () => GAME_PAGES.forEach((k) => pageLoaders[k]?.().catch(() => {}));
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 1200);
}

export function prefetchAllPages() {
  const run = () => Object.entries(pageLoaders).forEach(([k, load]) => { if (k !== "Admin" && k !== "Manager") load().catch(() => {}); });
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
}

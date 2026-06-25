# CoinClash — Product Requirements Document

## Problem Statement
"build a simple game which requires coins or money to play user to user bets simple game"

## User Choices
- Games: Coin Flip + Number Guess
- Coins: virtual + Stripe top-up
- Auth: JWT email/password
- Matchmaking: open lobby + invite by username
- Design: professional, agent-driven

## Architecture
- Backend: FastAPI + MongoDB (motor), JWT auth via httpOnly cookie, bcrypt, Stripe via emergentintegrations
- Frontend: React 19 + react-router 7 + Tailwind + shadcn/ui + sonner
- Theme: Layered darkness (#0A0A0F / #121216 / #1E1E24), neon gold (#EAB308), Unbounded / Inter / JetBrains Mono

## Implemented (Feb 2026)
- Auth: register / login / logout / me with starter 1000 coins
- Wallet with stats (wins, losses, win rate, balance) and 4 Stripe coin packs
- Lobby with tabs: Open / Invites / Mine
- Create bet (coinflip or numberguess, choose stake, optional invite by username)
- Join & instant-settle on the server (winner credited 2× stake; draws refund both)
- Bet detail page with secret reveal
- History list (P&L per match) and Leaderboard (top 20)
- Stripe checkout + status polling + idempotent credit
- Admin seeding on startup
- Mongo indexes on users.email, users.username_lower, payment_transactions.session_id

### Iteration 2 additions
- Notifications system (collection + endpoints + bell + unread badge + panel)
- Server-Sent Events (`/api/events`) for live lobby updates and notification push
- Coin-flip 3D animation + suspenseful number reveal on `/bet/:id?reveal=1`
- Rematch button on `/history` rows and on the bet detail page (carries game + stake + opponent via query params)

### Iteration 3 additions
- Online-now presence shared over SSE (`/api/presence` snapshot + `presence_join`/`presence_leave` events). Header shows live online count; lobby host gets a green dot.
- Singleton SSE connection via `LiveEventsProvider` (one EventSource per tab) so presence is accurate.
- Sound effects via Web Audio API (synthesized tones) — coin ticks, coin land, number tick, number reveal, win/loss/draw chimes, notification. Mute toggle (`sound-toggle`) persisted in localStorage.
- Pagination on `/notifications` (15 per page, "Load more") and `/history` (15 per page, "Load more").
- Lobby optimistic insertion/removal/update from SSE — no full refetch flash on `bet_created`, `bet_settled`, `bet_cancelled`.

### Iteration 4 additions
- **Quick Play vs house bot** — solo play instantly. Endpoint `POST /api/bets/quickplay`. Modal dialog in lobby.
- **Currency: 1 coin = ₹1 (INR)** — Stripe checkout charges INR; all UI uses ₹ with Indian number format.
- **Number Guess: invite-then-pick flow** — creator must invite a specific player. Invitee accepts (`/accept`), then both submit numbers (`/pick`). Picks are masked.
- **Configurable RTP (default 0.98)** — winner gets `floor(stake * 2 * rtp)`; house takes rake. Draws refund.
- **Admin panel** at `/admin` (role=admin only): editable RTP, live stats, recent bets.
- **House bot ("@house")** seeded with open bets, auto-replenishes after each join.

### Iteration 5 additions
- **Auth hardened (BEARER token fallback)** — JWT now stored in `localStorage('coinclash_token')` and sent as `Authorization: Bearer` header in addition to the cookie. Fixes "Not authenticated" in contexts where third-party cookies are blocked.
- **Cinematic full-screen Arena `/play/:id`** — opens in a **new tab** on Quick Play / Join / Number Guess. No nav chrome. Coin flip: realistic 3D gold coin with shadow, motion-blur arc, glow ring, confetti. Number guess: cascading slot-machine reels onto the secret.
- **Nav rename**: top menu "Create" → "Bet".
- **`?next=` redirect** on login: ProtectedRoute + axios 401 interceptor both preserve intended destination.

## Backlog (P1)
- Realtime updates (websocket / SSE) for new bets in lobby
- Coin flip animation (3D framer-motion) and number count-up
- Notifications when invited / when your bet completes
- Match rematch button

## Backlog (P2)
- More games (Rock-Paper-Scissors, dice)
- Friend list
- Daily bonus / streak rewards
- Anti-cheat lockouts

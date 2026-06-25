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

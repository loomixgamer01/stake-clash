# Loomix · Run on your own server (GitHub → server)

This is the short version. `DEPLOYMENT.md` has extra detail (older CoinClash naming, same steps).

## What you need
- Ubuntu 22.04/24.04 server, 2 GB RAM or more, a fixed public IP
- Your domain's DNS: `A` record `yourdomain.com` → server IP (and `www`)
- Your keys ready: TronGrid, Anthropic (optional), casino token/secret (optional)

## 1. Put the code on GitHub
In Emergent, tap **Save → Save to GitHub** (private repository). `.env` files and keys are NOT uploaded.

## 2. First install on the server (as root)
```bash
apt-get update && apt-get install -y git
git clone https://github.com/YOU/YOUR-REPO.git /app        # private repo: use a GitHub token or deploy key
cp /app/deployment/.env.backend.example  /app/backend/.env
cp /app/deployment/.env.frontend.example /app/frontend/.env
nano /app/backend/.env     # set JWT_SECRET (long random), ADMIN_EMAIL/ADMIN_PASSWORD (strong), FRONTEND_URL,
                           # CORS_ORIGINS, TRONGRID_API_KEY, other keys
nano /app/frontend/.env    # REACT_APP_BACKEND_URL=https://yourdomain.com
export DOMAIN=yourdomain.com EMAIL=you@yourdomain.com
bash /app/deployment/deploy.sh
```
`deploy.sh` installs MongoDB, Python, Node, nginx, SSL (Let's Encrypt), builds the site and starts the backend.

## 3. Admin panel
- The public nginx config **blocks** `/admin` on your domain.
- Admin runs on `http://SERVER_IP:9000/admin`, protected by a password prompt plus your admin login:
  ```bash
  export ADMIN_ALLOWED_IP=YOUR.HOME.IP     # recommended: only your IP can open it
  export ADMIN_PASS='a-strong-password'
  bash /app/deployment/enable-admin-port.sh
  ```
- Extra lock in the app: `ADMIN_ALLOWED_IPS=1.2.3.4,5.6.7.8` in `/app/backend/.env`, then `supervisorctl restart coinclash-backend`.

## 4. Updating later
Make changes in Emergent → **Save to GitHub** → on the server:
```bash
bash /app/deployment/update.sh
```

## 5. Moving your current data (optional)
Emergent: Manage → Database → download each collection (JSON). On the server:
```bash
mongoimport --db loomix_prod --collection users --file users.json --jsonArray
```
Repeat for each collection (users, manual_payments, withdrawals, payment_channels, settings, ...).
Without this you start fresh: the admin account is created from `ADMIN_EMAIL`/`ADMIN_PASSWORD`,
then add your USDT TRC-20 channel again in Admin → Recharges.

## 6. After going live
- Admin → Recharges: check the USDT TRC-20 channel address is correct and enabled.
- Casino (if you enable it): whitelist this server's IP in the iGamingAPI portal.
- Backups: `crontab -e` → `0 3 * * * mongodump --db loomix_prod --out /root/backups/$(date +\%F)`
- Logs: `tail -f /var/log/supervisor/coinclash-backend.err.log`

## Important
- Keep the backend at **1 worker** (already set in `supervisor.conf`).
- Never commit `.env` files. Change `ADMIN_PASSWORD` from the test value.
- `coinclash.tar.gz` in this folder is an old build from the earlier upload method; you can ignore or delete it.

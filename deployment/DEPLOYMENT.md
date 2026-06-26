# CoinClash · Vultr VPS + Cloudflare Deployment Guide

Step-by-step instructions to take CoinClash from your local dev environment to a
live, HTTPS, production-grade deployment on a Vultr VPS, fronted by Cloudflare's
proxy (orange-cloud) for DDoS protection.

**Stack on production**

| Layer       | Technology                                   |
|-------------|----------------------------------------------|
| DNS + CDN   | Cloudflare (Proxied / Orange-cloud)          |
| OS          | Ubuntu 22.04 LTS (Vultr Cloud Compute)       |
| Web server  | Nginx (reverse proxy + static frontend)      |
| Backend     | FastAPI · Uvicorn · Supervisor               |
| Frontend    | React build → served as static by nginx      |
| Database    | MongoDB 7.0 community (local on VPS)         |
| SSL         | Let's Encrypt (via certbot) + Cloudflare SSL |

> If you prefer the **fully automated route**, jump to
> [Section H — Automated `deploy.sh`](#h-automated-script).

---

## A. Prerequisites

1. **Domain name** purchased (e.g., `coinclash.io`).
2. **Vultr VPS** provisioned:
   - **Recommended minimum**: 2 vCPU · 4 GB RAM · 80 GB NVMe · Ubuntu 22.04 LTS · ~$24/mo
   - **For real traffic**: 4 vCPU · 8 GB RAM · 160 GB NVMe · ~$48/mo
3. **Cloudflare account** (free plan is fine).
4. **CoinClash tarball** (built locally — see Section B).

---

## B. Build the deployment tarball locally

Run this on the machine where this codebase lives (your Emergent preview / dev box):

```bash
# 1. Clean dev junk
rm -rf /app/frontend/node_modules /app/frontend/build
rm -rf /app/backend/venv /app/backend/__pycache__
find /app -name "*.pyc" -delete

# 2. Make sure secrets are NOT inside the tarball
ls -la /app/backend/.env /app/frontend/.env  # confirm content if any
# (the deploy script forces you to create fresh .env on the server)

# 3. Build the tarball
cd /
tar czf /tmp/coinclash.tar.gz \
    --exclude='node_modules' \
    --exclude='__pycache__' \
    --exclude='venv' \
    --exclude='.git' \
    --exclude='build' \
    --exclude='*.log' \
    app

ls -lh /tmp/coinclash.tar.gz   # should be 5-20 MB
```

Download `coinclash.tar.gz` to your laptop, you'll `scp` it to the VPS next.

---

## C. Point your domain to Cloudflare

1. Sign up to Cloudflare, **Add a site** → enter `yourdomain.com` → choose **Free plan**.
2. Cloudflare gives you **two nameservers** (e.g., `dana.ns.cloudflare.com`, `pablo.ns.cloudflare.com`).
3. Go to your domain registrar (GoDaddy / Namecheap / Hostinger / etc.) → **DNS / Nameservers** → replace the existing nameservers with the two from Cloudflare → save.
4. Wait 2–30 minutes until Cloudflare shows **"Great news! Cloudflare is now protecting your site"**.

> Don't add A records yet — we'll do that once the VPS has a public IP.

---

## D. Provision the Vultr VPS

1. Log in to Vultr → **Deploy New Server**.
2. Server type: **Cloud Compute** → location closest to your users.
3. Image: **Ubuntu 22.04 LTS**.
4. Size: **2 CPU / 4 GB / 80 GB SSD** (or larger).
5. SSH keys: **add your laptop's public key** (paste contents of `~/.ssh/id_rsa.pub`).
6. Deploy. After 60 seconds, copy the **public IPv4** (e.g., `45.32.123.45`).

### D.1 Add the DNS records in Cloudflare

In Cloudflare → DNS → Records:

| Type | Name | Content        | Proxy status     | TTL  |
|------|------|----------------|------------------|------|
| A    | @    | `45.32.123.45` | **Proxied** 🟧   | Auto |
| A    | www  | `45.32.123.45` | **Proxied** 🟧   | Auto |

In Cloudflare → SSL/TLS → **Set mode to "Full (strict)"** (we'll install a real cert on the VPS so this works).

### D.2 First SSH

```bash
ssh root@45.32.123.45
# Accept fingerprint
```

---

## E. Upload the tarball

From your laptop:

```bash
scp /tmp/coinclash.tar.gz root@45.32.123.45:/root/
```

Back on the VPS:

```bash
mkdir -p /app
tar xzf /root/coinclash.tar.gz -C /app --strip-components=1
ls /app    # should show backend/ frontend/ deployment/ etc.
```

---

## F. Create production `.env` files

```bash
# Backend
cp /app/deployment/.env.backend.example /app/backend/.env
nano /app/backend/.env
```

Set at minimum:

| Variable           | Value                                                            |
|--------------------|------------------------------------------------------------------|
| `MONGO_URL`        | `mongodb://localhost:27017`                                      |
| `DB_NAME`          | `coinclash_prod`                                                 |
| `JWT_SECRET`       | 64-char random — `openssl rand -hex 32`                          |
| `ADMIN_EMAIL`      | `admin@yourdomain.com`                                           |
| `ADMIN_PASSWORD`   | strong 12+ char passphrase                                       |
| `CORS_ORIGINS`     | `https://yourdomain.com,https://www.yourdomain.com`              |
| `FRONTEND_URL`     | `https://yourdomain.com`                                         |
| `TRONGRID_API_KEY` | get free at https://www.trongrid.io/dashboard                    |

```bash
# Frontend
cp /app/deployment/.env.frontend.example /app/frontend/.env
nano /app/frontend/.env
```

Set:
```
REACT_APP_BACKEND_URL=https://yourdomain.com
```

> **Critical**: `REACT_APP_BACKEND_URL` is **baked into the React bundle at build time**.
> If you change it later, you must rebuild the frontend.

---

## G. Manual deployment (step-by-step)

If you want to understand every command, follow these. Otherwise skip to Section H.

### G.1 Install system packages

```bash
apt-get update
apt-get install -y nginx supervisor certbot python3-certbot-nginx \
                   python3 python3-venv python3-pip build-essential \
                   curl wget gnupg ufw
# Node.js 20.x LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs
npm install -g yarn
```

### G.2 Install MongoDB 7.0

```bash
curl -fsSL https://www.mongodb.org/static/pgp/server-7.0.asc \
  | gpg -o /usr/share/keyrings/mongodb-server-7.0.gpg --dearmor
echo "deb [arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-7.0.gpg] https://repo.mongodb.org/apt/ubuntu jammy/mongodb-org/7.0 multiverse" \
  > /etc/apt/sources.list.d/mongodb-org-7.0.list
apt-get update
apt-get install -y mongodb-org
systemctl enable mongod
systemctl start mongod
systemctl status mongod        # should show 'active (running)'
```

### G.3 Set up Python backend

```bash
cd /app/backend
python3 -m venv venv
./venv/bin/pip install --upgrade pip wheel
./venv/bin/pip install -r requirements.txt
# Smoke test
./venv/bin/python -c "from server import app; print('OK')"
```

### G.4 Build the React frontend

```bash
cd /app/frontend
yarn install --frozen-lockfile
yarn build
ls build/index.html            # should exist
```

### G.5 Nginx reverse proxy

```bash
# Substitute your domain into the template
DOMAIN=yourdomain.com
sed "s/yourdomain\.com/$DOMAIN/g" /app/deployment/nginx.conf \
  > /etc/nginx/sites-available/coinclash
ln -sf /etc/nginx/sites-available/coinclash /etc/nginx/sites-enabled/coinclash
rm -f /etc/nginx/sites-enabled/default

# Bootstrap HTTP-only site so certbot can do the ACME challenge
cat > /etc/nginx/sites-available/coinclash-bootstrap <<EOF
server {
    listen 80;
    server_name $DOMAIN www.$DOMAIN;
    root /var/www/html;
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 200 'bootstrap ok'; }
}
EOF
rm /etc/nginx/sites-enabled/coinclash
ln -sf /etc/nginx/sites-available/coinclash-bootstrap /etc/nginx/sites-enabled/
mkdir -p /var/www/html
nginx -t
systemctl reload nginx
```

### G.6 Request the Let's Encrypt cert

```bash
certbot certonly --nginx \
    -d yourdomain.com -d www.yourdomain.com \
    --non-interactive --agree-tos -m you@yourdomain.com
```

Swap to the real HTTPS config:

```bash
rm /etc/nginx/sites-enabled/coinclash-bootstrap
ln -sf /etc/nginx/sites-available/coinclash /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

### G.7 Supervisor for the backend

```bash
cp /app/deployment/supervisor.conf /etc/supervisor/conf.d/coinclash.conf
sed -i 's/^user=www-data/user=root/' /etc/supervisor/conf.d/coinclash.conf
supervisorctl reread
supervisorctl update
supervisorctl status coinclash-backend     # should be RUNNING
```

### G.8 Firewall

```bash
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable
ufw status
```

### G.9 Verify

```bash
curl -k https://localhost/api/health   # whatever your health endpoint is
curl -I https://yourdomain.com         # should return 200 from nginx
```

Open `https://yourdomain.com` in your browser. You should see the CoinClash landing page over HTTPS with no certificate warning.

---

## H. Automated script  <a name="h-automated-script"></a>

```bash
# On the VPS, after Sections E + F
export DOMAIN=yourdomain.com
export EMAIL=you@yourdomain.com
bash /app/deployment/deploy.sh
```

The script runs **G.1 → G.9** in one shot and prints next-step hints at the end.

---

## I. First-login configuration (on the live site)

Visit `https://yourdomain.com/login` → sign in with the admin email/password from `/app/backend/.env`.

Go to `/admin` and configure:

1. **Customer support contacts** → set Telegram URL + your real support email + business hours `24/7`. This drives the floating support bubble.
2. **Payment channels** → add your UPI ID, NOWPayments key (optional), and the same USDT TRC-20 address you set in `.env`.
3. **Email (SMTP)** → for password-reset OTP, recharge approvals, etc.
4. **First-deposit bonus** → set % and ceiling.
5. **RTP / game probability sliders** → leave defaults until you have real users.

---

## J. Day-2 operations

| Action                   | Command                                                       |
|--------------------------|---------------------------------------------------------------|
| Tail backend logs        | `tail -f /var/log/supervisor/coinclash-backend.err.log`       |
| Restart backend          | `supervisorctl restart coinclash-backend`                     |
| Reload nginx             | `systemctl reload nginx`                                      |
| Renew SSL (auto)         | already in `certbot.timer`; test: `certbot renew --dry-run`   |
| Pull new code            | rebuild the tarball locally, scp, re-extract, run `deploy.sh` |
| Mongo backup             | `mongodump --db=coinclash_prod --out=/root/backup-$(date +%F)`|
| Restore Mongo            | `mongorestore --db=coinclash_prod /root/backup-YYYY-MM-DD/coinclash_prod`|

---

## K. Cloudflare hardening (recommended)

1. SSL/TLS → set to **"Full (strict)"** — already done.
2. SSL/TLS → Edge Certificates → **Always Use HTTPS = On**.
3. Security → WAF → **Bot Fight Mode = On**.
4. Security → Settings → **Security Level = High**.
5. Rules → Page Rules → create `*yourdomain.com/api/*` → **Cache Level: Bypass** (so SSE works perfectly).
6. Network → **WebSockets = On** (some browsers fall back to WS for SSE).

---

## L. Troubleshooting

| Symptom                           | Likely cause + fix                                                                    |
|-----------------------------------|----------------------------------------------------------------------------------------|
| 502 Bad Gateway                   | Backend down. `supervisorctl status coinclash-backend` + tail err log                  |
| SSL handshake failed              | Cloudflare set to "Flexible" — must be **Full (strict)**                              |
| `Network Error` in browser        | `REACT_APP_BACKEND_URL` mismatch — rebuild frontend with correct domain                |
| CORS error                        | Add `https://yourdomain.com` to `CORS_ORIGINS` in `/app/backend/.env`, restart backend |
| SSE timer freezes after 30 s      | Cloudflare proxy_read_timeout. Add Page Rule **Cache Level: Bypass** for `/api/sse/*`  |
| Mongo connection refused          | `systemctl status mongod`. If stopped: `systemctl start mongod`                        |
| Admin panel 403                   | `ADMIN_ALLOWED_IPS` is set and your IP isn't in it — clear it or add your IP           |
| Login locked-out                  | 5 failed attempts trigger 15-min lockout. Reset manually:<br>`mongosh coinclash_prod --eval 'db.users.updateMany({}, {$unset:{login_failed_attempts:"", login_locked_until:""}})'` |

---

## M. Security checklist before going public

- [ ] `JWT_SECRET` is a fresh 64-char random string (not the default)
- [ ] `ADMIN_PASSWORD` is 12+ chars, never reused elsewhere
- [ ] `.env` files are **owned root, mode 600**: `chmod 600 /app/backend/.env /app/frontend/.env`
- [ ] `ADMIN_ALLOWED_IPS` is set to your office / VPN IPs (optional but recommended)
- [ ] MongoDB only listens on `127.0.0.1` (default for Ubuntu install — verify with `ss -tlnp | grep 27017`)
- [ ] Cloudflare WAF rules: block known abusive ASNs (optional)
- [ ] `ufw status` shows only OpenSSH + Nginx Full
- [ ] First admin login → change `ADMIN_PASSWORD` immediately via the admin → user editor → reset password panel
- [ ] Set up at least one cron'd Mongo backup off-box (e.g., daily to S3)

---

You're live. Send the URL to your first 10 users only, watch logs for 24 h, then open the floodgates.

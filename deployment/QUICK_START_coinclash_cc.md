# CoinClash · coinclash.cc — Quick Install Guide

Tailored copy-paste guide for your specific domain (`coinclash.cc`) and Vultr VPS.
For the full reference (Cloudflare hardening, troubleshooting, day-2 ops), see [DEPLOYMENT.md](./DEPLOYMENT.md).

---

## ✅ Pre-flight checklist

- [ ] Domain `coinclash.cc` purchased
- [ ] Vultr VPS (Ubuntu 22.04 LTS) provisioned — note your public IPv4
- [ ] SSH access to VPS works (`ssh root@YOUR_VPS_IP`)
- [ ] Cloudflare account ready

---

## STEP 1 — Point coinclash.cc to Cloudflare

1. Cloudflare dashboard → **Add a site** → enter `coinclash.cc` → choose **Free plan**.
2. Cloudflare gives you 2 nameservers (e.g., `dana.ns.cloudflare.com`).
3. Go to your registrar (where you bought `coinclash.cc`) → DNS / Nameservers →
   replace existing NS records with Cloudflare's 2 NS → save.
4. Wait 2–30 minutes until Cloudflare confirms site is active.

---

## STEP 2 — Add DNS records in Cloudflare

Replace `YOUR_VPS_IP` with your actual Vultr IP.

| Type | Name  | Content        | Proxy        | TTL  |
|------|-------|----------------|--------------|------|
| A    | `@`   | `YOUR_VPS_IP`  | **Proxied** 🟧 | Auto |
| A    | `www` | `YOUR_VPS_IP`  | **Proxied** 🟧 | Auto |

Then go to **SSL/TLS → Overview** → set to **Full (strict)**.

Optionally **SSL/TLS → Edge Certificates → Always Use HTTPS = On**.

---

## STEP 3 — Upload code to VPS

On your **local machine** (or this Emergent workspace):

```bash
# Use the tarball already built at /app/deployment/coinclash.tar.gz (423 KB)
scp /app/deployment/coinclash.tar.gz root@YOUR_VPS_IP:/root/
```

> If running this from the Emergent preview env, first **Save to GitHub** and clone on
> the VPS instead — or use the platform's file-download to grab the tarball.

On the **VPS**:

```bash
ssh root@YOUR_VPS_IP
mkdir -p /app
tar xzf /root/coinclash.tar.gz -C /app --strip-components=1
ls /app    # should show backend/ frontend/ deployment/
```

---

## STEP 4 — Create production .env files

### Backend

```bash
cp /app/deployment/.env.backend.example /app/backend/.env
nano /app/backend/.env
```

Set these (already pre-filled for `coinclash.cc`, just fill the **REPLACE_** values):

```env
MONGO_URL=mongodb://localhost:27017
DB_NAME=coinclash_prod

# Generate with:  openssl rand -hex 32
JWT_SECRET=PASTE_64_CHARS_HERE

ADMIN_EMAIL=admin@coinclash.cc
ADMIN_PASSWORD=YourStrongPassphraseMin12Chars

CORS_ORIGINS=https://coinclash.cc,https://www.coinclash.cc
FRONTEND_URL=https://coinclash.cc

# Get free at https://www.trongrid.io/dashboard
TRONGRID_API_KEY=PASTE_TRONGRID_KEY
USDT_INR_RATE=86

# Defaults already good; tweak later via /admin
CRYPTO_RECHARGE_BONUS_PERCENT=2
WITHDRAW_MIN=100
WITHDRAW_MAX=100000
```

Generate the JWT secret on the VPS:
```bash
openssl rand -hex 32
# copy output → paste as JWT_SECRET in nano
```

### Frontend

```bash
cp /app/deployment/.env.frontend.example /app/frontend/.env
nano /app/frontend/.env
```

Already pre-filled:
```env
REACT_APP_BACKEND_URL=https://coinclash.cc
```

Save & exit.

---

## STEP 5 — Run the automated installer

```bash
export DOMAIN=coinclash.cc
export EMAIL=admin@coinclash.cc      # used by Let's Encrypt for renewal alerts
bash /app/deployment/deploy.sh
```

The script will (~5–8 minutes):

1. Install nginx, Node.js 20, Python 3, MongoDB 7, supervisor, certbot, UFW
2. Install backend deps in a venv at `/app/backend/venv`
3. `yarn install` + `yarn build` for the React frontend
4. Configure nginx with SSE-friendly settings
5. Request Let's Encrypt SSL cert for `coinclash.cc` + `www.coinclash.cc`
6. Start backend under supervisor (2 uvicorn workers)
7. Enable UFW (only SSH + 80 + 443 open)

When it finishes you'll see:

```
✅ Deployment complete!
   Frontend: https://coinclash.cc
```

---

## STEP 6 — First admin login + configure

Open **https://coinclash.cc/login** and sign in with the admin credentials from `/app/backend/.env`.

Visit **https://coinclash.cc/admin** and configure:

1. **Customer support contacts** → set your Telegram URL + support email → save. The floating bubble & Help page update instantly.
2. **Payment channels** → add a UPI channel (UPI ID + QR), and add your USDT TRC-20 address. Optionally add a NOWPayments channel.
3. **Email (SMTP)** → set up Gmail App Password or SendGrid for password-reset OTP and recharge approval emails.
4. **First-deposit bonus** → confirm 50% / ₹500 cap (or change).
5. **VIP, RTP, bot inflation, game probability sliders** → leave defaults; tweak after watching real users for a week.

---

## STEP 7 — Cloudflare extra hardening (recommended)

Once `https://coinclash.cc` loads cleanly, in Cloudflare dashboard:

| Setting                                                | Value             |
|--------------------------------------------------------|-------------------|
| SSL/TLS → Overview                                     | **Full (strict)** |
| SSL/TLS → Edge Certificates → Always Use HTTPS         | **On**            |
| SSL/TLS → Edge Certificates → Min TLS Version          | **TLS 1.2**       |
| Security → WAF → Bot Fight Mode                        | **On**            |
| Security → Settings → Security Level                   | **High**          |
| Rules → Page Rules → `*coinclash.cc/api/*`             | **Cache Level: Bypass** *(important for SSE)* |
| Network → WebSockets                                   | **On**            |

---

## STEP 8 — Verify it's live

```bash
# From your laptop
curl -I https://coinclash.cc                     # 200 OK from nginx
curl -s https://coinclash.cc/api/support-config  # returns JSON
```

Then on the VPS:

```bash
supervisorctl status coinclash-backend          # RUNNING
systemctl status nginx                          # active (running)
systemctl status mongod                         # active (running)
tail -f /var/log/supervisor/coinclash-backend.err.log
```

---

## STEP 9 — Lock down access (final security pass)

```bash
# Make .env files root-only readable
chmod 600 /app/backend/.env /app/frontend/.env

# Optional — restrict /admin endpoints to your office / VPN IPs only
nano /app/backend/.env     # set ADMIN_ALLOWED_IPS=YOUR.OFFICE.IP,YOUR.VPN.IP
supervisorctl restart coinclash-backend
```

Then **change the admin password from the default** — go to `/admin → User editor → reset password` against the admin row.

---

## STEP 10 — Day-2 operations cheat sheet

| Task                          | Command                                                    |
|-------------------------------|------------------------------------------------------------|
| Restart backend after .env edit | `supervisorctl restart coinclash-backend`                  |
| Live backend logs             | `tail -f /var/log/supervisor/coinclash-backend.err.log`    |
| Live nginx logs               | `tail -f /var/log/nginx/access.log /var/log/nginx/error.log` |
| Daily Mongo backup            | `mongodump --db=coinclash_prod --out=/root/backup-$(date +%F)` |
| Cert auto-renew (test)        | `certbot renew --dry-run`                                  |
| Pull new code                 | Rebuild tarball locally → scp → re-extract → re-run `deploy.sh` |

---

## 🚨 If something breaks

| Symptom                       | Fix                                                                                  |
|-------------------------------|---------------------------------------------------------------------------------------|
| `502 Bad Gateway`             | `supervisorctl restart coinclash-backend` + check err log                            |
| SSE timer freezes after 30 s  | Cloudflare → add Page Rule **Cache Level: Bypass** for `*coinclash.cc/api/*`         |
| CORS error in browser console | Verify `CORS_ORIGINS=https://coinclash.cc,https://www.coinclash.cc` in `.env`        |
| `Network Error` from frontend | `REACT_APP_BACKEND_URL` wrong — must be `https://coinclash.cc`, then `yarn build` again |
| SSL cert request fails        | Make sure A records propagated (`dig coinclash.cc`) before running certbot           |
| Locked out of admin login     | `mongosh coinclash_prod --eval 'db.users.updateMany({}, {$unset:{login_failed_attempts:"", login_locked_until:""}})'` |

---

🎉 **That's it. https://coinclash.cc is live.**

Soft-launch with 5–10 trusted users first, watch logs for 24 hours, then announce publicly.

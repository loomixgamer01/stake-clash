#!/usr/bin/env bash
# ============================================================================
# CoinClash · One-shot Vultr VPS deployment script
# Tested on:  Ubuntu 22.04 LTS / Ubuntu 24.04 LTS  (root user)
#
# What it does:
#   1. System packages (nginx, python3.11, nodejs LTS, yarn, mongodb, certbot, supervisor)
#   2. Clones / refreshes /app from a tarball you've already uploaded
#   3. Sets up Python venv + installs backend requirements
#   4. Installs frontend deps + builds React production bundle
#   5. Writes nginx + supervisor configs (from /app/deployment/*)
#   6. Requests Let's Encrypt SSL via certbot
#   7. Starts backend under supervisor + reloads nginx
#
# USAGE (on a fresh Vultr Ubuntu 22.04 box, as root):
#     1. Upload coinclash.tar.gz to /root/ via scp
#     2. mkdir -p /app && tar xzf /root/coinclash.tar.gz -C /app --strip-components=1
#     3. cp /app/deployment/env.backend.example  /app/backend/.env
#        cp /app/deployment/env.frontend.example /app/frontend/.env
#        nano /app/backend/.env       # set MONGO_URL, JWT_SECRET, ADMIN_*, TRONGRID_API_KEY, etc.
#        nano /app/frontend/.env      # set REACT_APP_BACKEND_URL=https://yourdomain.com
#     4. export DOMAIN=yourdomain.com   EMAIL=you@yourdomain.com
#     5. bash /app/deployment/deploy.sh
# ============================================================================

set -euo pipefail

env_val() { (grep -E "^$1=" /app/backend/.env 2>/dev/null || true) | head -n1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//'; }

DOMAIN="${DOMAIN:-loomixgame.com}"
EMAIL="${EMAIL:-$(env_val ADMIN_EMAIL)}"
EMAIL="${EMAIL:-admin@$DOMAIN}"

if [[ "$EUID" -ne 0 ]]; then
  echo "❌ Run as root (or via sudo -i)."
  exit 1
fi

echo ""
echo "════════════════════════════════════════════════════════════════"
echo "  CoinClash deployment · domain=$DOMAIN · admin=$EMAIL"
echo "════════════════════════════════════════════════════════════════"
echo ""

# ----------------------------------------------------------------------------
# 1. System packages
# ----------------------------------------------------------------------------
echo "▶ [1/8] Installing system packages..."
export DEBIAN_FRONTEND=noninteractive
command -v mongod >/dev/null 2>&1 || rm -f /etc/apt/sources.list.d/mongodb-org-*.list
apt-get update -qq
apt-get install -y -qq \
  curl wget gnupg ca-certificates lsb-release ufw \
  nginx supervisor certbot python3-certbot-nginx \
  python3 python3-venv python3-pip build-essential \
  software-properties-common

# Python 3.11 via uv (works on any Ubuntu version)
if [[ ! -x /root/.local/bin/uv ]]; then
  curl -LsSf https://astral.sh/uv/install.sh | sh
fi
UV=/root/.local/bin/uv
$UV python install 3.11

# Node.js 20.x LTS
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y -qq nodejs
fi

# Yarn (classic)
if ! command -v yarn >/dev/null 2>&1; then
  npm install -g yarn
fi

# MongoDB (7.0 on Ubuntu 22.04, 8.0 noble packages on 24.04 and newer)
if ! command -v mongod >/dev/null 2>&1; then
  if [[ "$(lsb_release -cs)" == "jammy" ]]; then MVER=7.0; MCODE=jammy; else MVER=8.0; MCODE=noble; fi
  echo "▶ [1b/8] Installing MongoDB $MVER..."
  curl -fsSL https://www.mongodb.org/static/pgp/server-$MVER.asc | gpg --yes -o /usr/share/keyrings/mongodb-server-$MVER.gpg --dearmor
  echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-$MVER.gpg ] https://repo.mongodb.org/apt/ubuntu $MCODE/mongodb-org/$MVER multiverse" \
    > /etc/apt/sources.list.d/mongodb-org-$MVER.list
  apt-get update -qq
  apt-get install -y -qq mongodb-org
  systemctl enable mongod
  systemctl start mongod
fi

# ----------------------------------------------------------------------------
# 2. Verify /app exists (user should have already extracted the tarball)
# ----------------------------------------------------------------------------
echo "▶ [2/8] Checking /app contents..."
if [[ ! -d /app/backend || ! -d /app/frontend ]]; then
  echo "❌ /app/backend or /app/frontend not found."
  echo "   Clone your GitHub repo first:  git clone https://github.com/YOU/YOUR-REPO.git /app"
  exit 1
fi
if [[ ! -f /app/backend/.env ]]; then
  echo "❌ /app/backend/.env missing. Copy from /app/deployment/env.backend.example and edit."
  exit 1
fi
if [[ ! -f /app/frontend/.env ]]; then
  echo "REACT_APP_BACKEND_URL=https://$DOMAIN" > /app/frontend/.env
fi

# ----------------------------------------------------------------------------
# 3. Backend Python venv + deps
# ----------------------------------------------------------------------------
echo "▶ [3/8] Backend venv & requirements..."
cd /app/backend
if [[ -d venv ]] && ! ./venv/bin/python -c 'import sys; sys.exit(sys.version_info < (3, 11))'; then
  rm -rf venv
fi
if [[ ! -d venv ]]; then
  $UV venv --seed --python 3.11 venv
fi
./venv/bin/pip install --quiet --upgrade pip wheel
./venv/bin/pip install --quiet --no-deps -r requirements.txt --extra-index-url https://d33sy5i8bnduwe.cloudfront.net/simple/

# ----------------------------------------------------------------------------
# 4. Frontend build
# ----------------------------------------------------------------------------
echo "▶ [4/8] Building React frontend (this can take a few minutes)..."
cd /app/frontend
yarn install --frozen-lockfile --silent
yarn build

# ----------------------------------------------------------------------------
# 5. Nginx config (with domain substitution)
# ----------------------------------------------------------------------------
echo "▶ [5/8] Configuring nginx for $DOMAIN..."
sed "s/yourdomain\.com/$DOMAIN/g" /app/deployment/nginx.conf > /etc/nginx/sites-available/coinclash
ln -sf /etc/nginx/sites-available/coinclash /etc/nginx/sites-enabled/coinclash
# Remove default site if present
rm -f /etc/nginx/sites-enabled/default

# Temporary HTTP-only config so certbot can complete the ACME challenge
cat > /etc/nginx/sites-available/coinclash-bootstrap <<EOF
server {
    listen 80;
    server_name $DOMAIN www.$DOMAIN;
    root /var/www/html;
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 200 'coinclash bootstrap'; add_header Content-Type text/plain; }
}
EOF
rm -f /etc/nginx/sites-enabled/coinclash  # disable HTTPS site until cert exists
ln -sf /etc/nginx/sites-available/coinclash-bootstrap /etc/nginx/sites-enabled/coinclash-bootstrap
mkdir -p /var/www/html
nginx -t
systemctl reload nginx
ufw allow OpenSSH >/dev/null
ufw allow 'Nginx Full' >/dev/null

# ----------------------------------------------------------------------------
# 6. Let's Encrypt SSL
# ----------------------------------------------------------------------------
echo "▶ [6/8] Requesting Let's Encrypt SSL cert..."
if [[ ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]]; then
  certbot certonly --nginx -d "$DOMAIN" -d "www.$DOMAIN" --non-interactive --agree-tos -m "$EMAIL"
fi
# Swap to the real HTTPS config
rm -f /etc/nginx/sites-enabled/coinclash-bootstrap
ln -sf /etc/nginx/sites-available/coinclash /etc/nginx/sites-enabled/coinclash
nginx -t
systemctl reload nginx

# Certbot auto-renew (already configured by package, but force-enable timer)
systemctl enable certbot.timer 2>/dev/null || true

# ----------------------------------------------------------------------------
# 7. Supervisor — backend service
# ----------------------------------------------------------------------------
echo "▶ [7/8] Setting up supervisor for backend..."
cp /app/deployment/supervisor.conf /etc/supervisor/conf.d/coinclash.conf
# Use root user instead of www-data so the venv path resolves cleanly
sed -i 's/^user=www-data/user=root/' /etc/supervisor/conf.d/coinclash.conf
supervisorctl reread
supervisorctl update
supervisorctl restart coinclash-backend || supervisorctl start coinclash-backend

# ----------------------------------------------------------------------------
# 8. Firewall (UFW)
# ----------------------------------------------------------------------------
echo "▶ [8/8] Configuring UFW firewall..."
ufw --force reset >/dev/null
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

# Admin panel on port 9000, protected with the ADMIN_PASSWORD from backend/.env
ADMIN_PASS="${ADMIN_PASS:-$(env_val ADMIN_PASSWORD)}"
if [[ -n "$ADMIN_PASS" ]]; then
  DOMAIN="$DOMAIN" ADMIN_PASS="$ADMIN_PASS" bash /app/deployment/enable-admin-port.sh
else
  echo "⚠️  ADMIN_PASSWORD not found in /app/backend/.env — admin port 9000 not enabled."
fi

echo ""
echo "════════════════════════════════════════════════════════════════"
echo "  ✅ Deployment complete!"
echo ""
echo "     Frontend:        https://$DOMAIN"
echo "     Admin login:     check /app/backend/.env (ADMIN_EMAIL / ADMIN_PASSWORD)"
echo "     Backend logs:    tail -f /var/log/supervisor/coinclash-backend.*.log"
echo "     Nginx logs:      tail -f /var/log/nginx/access.log /var/log/nginx/error.log"
echo "     Supervisor:      supervisorctl status coinclash-backend"
echo ""
echo "  Next steps:"
echo "   • Point Cloudflare DNS  A  $DOMAIN  →  $(curl -s ifconfig.me)"
echo "   • Enable Cloudflare proxy (orange cloud) for DDoS protection"
echo "   • SSL mode in Cloudflare = 'Full (strict)'"
echo "   • Visit https://$DOMAIN and log in as admin to configure"
echo "     payment channels, support contacts, TronGrid key, etc."
echo "════════════════════════════════════════════════════════════════"

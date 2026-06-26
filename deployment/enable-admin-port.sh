#!/usr/bin/env bash
# ============================================================================
# CoinClash · Enable the SECURED admin panel on port 9000 (direct VPS IP only)
#
# After running this:
#   - https://coinclash.cc/admin           → 404 Not Found (BLOCKED ✅)
#   - https://coinclash.cc/api/admin/...   → 404 Not Found (BLOCKED ✅)
#   - http://YOUR_VPS_IP:9000/admin        → Admin panel (Basic Auth + JWT)
#
# Usage on VPS (as root):
#   bash /app/deployment/enable-admin-port.sh
#
# To LIMIT port 9000 to only your home/office IP (recommended):
#   export ADMIN_ALLOWED_IP=YOUR.HOME.IP.HERE
#   bash /app/deployment/enable-admin-port.sh
# ============================================================================

set -euo pipefail

if [[ "$EUID" -ne 0 ]]; then
  echo "❌ Run as root (or via sudo -i)."
  exit 1
fi

ADMIN_ALLOWED_IP="${ADMIN_ALLOWED_IP:-}"
ADMIN_USER="${ADMIN_USER:-admin}"
ADMIN_PASS="${ADMIN_PASS:-}"

echo "▶ Installing htpasswd tool..."
apt-get update -qq
apt-get install -y -qq apache2-utils

# 1) Basic-auth credentials
if [[ ! -f /etc/nginx/.coinclash-admin ]]; then
  if [[ -z "$ADMIN_PASS" ]]; then
    echo ""
    echo "▶ Setting up HTTP Basic Auth for the admin port."
    echo "  Choose a strong password — enter twice when prompted."
    echo "  (Username will be: $ADMIN_USER)"
    htpasswd -c /etc/nginx/.coinclash-admin "$ADMIN_USER"
  else
    htpasswd -bc /etc/nginx/.coinclash-admin "$ADMIN_USER" "$ADMIN_PASS"
    echo "▶ Basic-auth user '$ADMIN_USER' created with provided password."
  fi
  chmod 640 /etc/nginx/.coinclash-admin
  chown root:www-data /etc/nginx/.coinclash-admin 2>/dev/null || true
else
  echo "▶ /etc/nginx/.coinclash-admin already exists — keeping as-is."
  echo "  To reset: sudo htpasswd -c /etc/nginx/.coinclash-admin admin"
fi

# 2) Replace the PUBLIC nginx config with the admin-blocking version
DOMAIN_GUESS=$(ls /etc/letsencrypt/live/ 2>/dev/null | head -n1)
DOMAIN="${DOMAIN:-$DOMAIN_GUESS}"
if [[ -z "$DOMAIN" ]]; then
  echo "❌ Could not auto-detect your domain. Run with: DOMAIN=coinclash.cc bash $0"
  exit 1
fi
echo "▶ Updating public nginx config (blocking /admin on $DOMAIN)..."
sed "s/yourdomain\.com/$DOMAIN/g" /app/deployment/nginx.conf > /etc/nginx/sites-available/coinclash
ln -sf /etc/nginx/sites-available/coinclash /etc/nginx/sites-enabled/coinclash

# 3) Install the admin port (9000) config
echo "▶ Installing admin port (9000) config..."
cp /app/deployment/admin.nginx.conf /etc/nginx/sites-available/coinclash-admin
ln -sf /etc/nginx/sites-available/coinclash-admin /etc/nginx/sites-enabled/coinclash-admin

# 4) Verify + reload nginx
nginx -t
systemctl reload nginx
echo "▶ Nginx reloaded."

# 5) UFW — allow port 9000
if command -v ufw >/dev/null 2>&1; then
  if [[ -n "$ADMIN_ALLOWED_IP" ]]; then
    ufw allow from "$ADMIN_ALLOWED_IP" to any port 9000 proto tcp >/dev/null
    ufw deny 9000/tcp >/dev/null 2>&1 || true
    echo "▶ UFW: port 9000 open ONLY to $ADMIN_ALLOWED_IP"
  else
    ufw allow 9000/tcp >/dev/null
    echo "▶ UFW: port 9000 open to ALL IPs (basic auth still enforced)."
    echo "  ⚠️  For best security re-run with:  ADMIN_ALLOWED_IP=your.ip bash $0"
  fi
fi

VPS_IP=$(curl -s ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')

echo ""
echo "════════════════════════════════════════════════════════════════"
echo "  ✅ Admin panel hardened."
echo ""
echo "  PUBLIC site (no admin access):"
echo "     https://$DOMAIN              ← users land here"
echo "     https://$DOMAIN/admin        → 404 (blocked)"
echo "     https://$DOMAIN/api/admin/*  → 404 (blocked)"
echo ""
echo "  ADMIN-ONLY (you + Basic Auth + JWT):"
echo "     http://$VPS_IP:9000/admin"
echo "     username:  $ADMIN_USER"
echo "     password:  the one you just typed"
echo ""
echo "  Save this URL — it does NOT appear anywhere on the public site."
echo "════════════════════════════════════════════════════════════════"

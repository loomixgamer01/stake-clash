#!/usr/bin/env bash
# Run the same game on one more domain:  bash /app/deployment/add-domain.sh newdomain.com
# First point the domain's A records (@ and www) to this server, DNS only (grey cloud).
set -euo pipefail

NEW="${1:-}"
if [[ -z "$NEW" ]]; then echo "Usage: bash $0 newdomain.com"; exit 1; fi
EMAIL="${EMAIL:-$( (grep -E '^ADMIN_EMAIL=' /app/backend/.env || true) | head -n1 | cut -d= -f2- | tr -d '"'"'" )}"
EMAIL="${EMAIL:-admin@$NEW}"

if [[ ! -f "/etc/letsencrypt/live/$NEW/fullchain.pem" ]]; then
  certbot certonly --nginx -d "$NEW" -d "www.$NEW" --non-interactive --agree-tos -m "$EMAIL"
fi
sed "s/yourdomain\.com/$NEW/g" /app/deployment/nginx.conf > "/etc/nginx/sites-available/coinclash-$NEW"
ln -sf "/etc/nginx/sites-available/coinclash-$NEW" "/etc/nginx/sites-enabled/coinclash-$NEW"
nginx -t
systemctl reload nginx

echo "✅ Game is now live on https://$NEW"
echo "   To use it in referral links: admin panel → Settings → Referral link domains → add $NEW"

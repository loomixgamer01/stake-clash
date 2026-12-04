#!/usr/bin/env bash
# Loomix · pull the latest code from GitHub and restart (run as root on the server)
#   bash /app/deployment/update.sh
set -euo pipefail
cd /app
echo "▶ Pulling latest code..."
git pull --ff-only
echo "▶ Backend dependencies..."
cd /app/backend
./venv/bin/pip install --quiet --no-deps -r requirements.txt --extra-index-url https://d33sy5i8bnduwe.cloudfront.net/simple/
echo "▶ Building frontend..."
cd /app/frontend
yarn install --frozen-lockfile --silent
yarn build
echo "▶ Restarting backend..."
supervisorctl restart coinclash-backend
nginx -t && systemctl reload nginx
echo "✅ Updated. Check logs: tail -f /var/log/supervisor/coinclash-backend.err.log"

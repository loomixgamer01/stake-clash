#!/usr/bin/env bash
# ============================================================================
# CoinClash · Build a clean deployment tarball
# Excludes: node_modules, venv, __pycache__, .env, .git, test reports, etc.
#
# Output: /tmp/coinclash.tar.gz  (ready to scp to your Vultr VPS)
# ============================================================================

set -euo pipefail

OUTFILE="${1:-/tmp/coinclash.tar.gz}"

echo "▶ Building production tarball → $OUTFILE"

cd /
tar czf "$OUTFILE" \
  --exclude='*/node_modules' \
  --exclude='*/__pycache__' \
  --exclude='*/venv' \
  --exclude='*/.git' \
  --exclude='*/build' \
  --exclude='*/.next' \
  --exclude='*.log' \
  --exclude='*.pyc' \
  --exclude='app/memory' \
  --exclude='app/test_reports' \
  --exclude='app/tests' \
  --exclude='app/__pycache__' \
  --exclude='app/backend/.env' \
  --exclude='app/frontend/.env' \
  --exclude='app/deployment/coinclash.tar.gz' \
  --exclude='app/.emergent' \
  app

ls -lh "$OUTFILE"
echo "✅ Done. Upload with:"
echo "   scp $OUTFILE root@YOUR_VPS_IP:/root/"

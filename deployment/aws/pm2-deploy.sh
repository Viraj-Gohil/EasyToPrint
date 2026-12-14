#!/usr/bin/env bash
# =============================================================================
# EasyToPrint Backend Zero-Downtime Deployment Script (AWS Lightsail + PM2)
# =============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/easytoprint}"
BACKEND_DIR="$APP_DIR/backend"

cd "$BACKEND_DIR"

if [ ! -f ".env" ]; then
  echo "ERROR: $BACKEND_DIR/.env is missing. Create it from backend/.env.example before deploying."
  exit 1
fi

mkdir -p "$BACKEND_DIR/logs"

echo "[1/4] Installing locked backend dependencies with npm ci..."
npm ci --no-audit --no-fund

echo "[2/4] Building standalone backend bundle..."
npm run build

echo "[3/4] Starting or reloading PM2 process..."
if pm2 describe easytoprint-api >/dev/null 2>&1; then
  pm2 reload ecosystem.config.cjs --env production --update-env
else
  pm2 start ecosystem.config.cjs --env production
fi
pm2 save

echo "[4/4] Verifying local backend health..."
sleep 2
curl -fsS http://127.0.0.1:5000/api/health && echo ""
echo "Deployment complete."

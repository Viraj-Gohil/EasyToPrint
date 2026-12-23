#!/usr/bin/env bash
# =============================================================================
# EasyToPrint Production Backend Atomic Release & Rollback Script
# Target: AWS Lightsail Ubuntu (/home/ubuntu/EasyToPrint)
# PM2 Process: easytoprint-backend
#
# Guarantees:
# - Prevents concurrent deployments via flock (/tmp/easytoprint-backend-deploy.lock).
# - Builds & verifies in a separate release directory before touching production.
# - Preserves existing production .env, logs/, database backups, and monitoring configs.
# - Never executes destructive database migrations automatically.
# - Verifies local + public HTTPS health and rolls back automatically on failure.
# =============================================================================
set -euo pipefail

RELEASE_DIR="${1:?Usage: ci-deploy-backend.sh <release_dir>}"
PROJECT_DIR="${PROJECT_DIR:-/home/ubuntu/EasyToPrint}"
PROD_BACKEND_DIR="$PROJECT_DIR/backend"
RELEASES_ROOT="${RELEASES_ROOT:-/home/ubuntu/easytoprint-releases}"
ROLLBACK_DIR="$RELEASES_ROOT/rollback-prev"
LOCK_FILE="/tmp/easytoprint-backend-deploy.lock"
PM2_PROCESS="${PM2_PROCESS:-easytoprint-backend}"
LOCAL_HEALTH_URL="${LOCAL_HEALTH_URL:-http://127.0.0.1:5000/api/health}"
PUBLIC_HEALTH_URL="${PUBLIC_HEALTH_URL:-https://api.easytoprint.app/api/health}"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "ERROR: Another backend deployment is already in progress."
  exit 1
fi

if [ ! -f "$PROD_BACKEND_DIR/.env" ]; then
  echo "ERROR: Production $PROD_BACKEND_DIR/.env is missing. Aborting without changes."
  exit 1
fi

if [ ! -d "$RELEASE_DIR/backend" ]; then
  echo "ERROR: Release backend directory not found at $RELEASE_DIR/backend."
  exit 1
fi

echo "[1/6] Preparing isolated release build in $RELEASE_DIR/backend..."
cd "$RELEASE_DIR/backend"

# Link production .env read-only for build-time checks without copying or modifying it
ln -sfn "$PROD_BACKEND_DIR/.env" "$RELEASE_DIR/backend/.env"

echo "[2/6] Installing locked dependencies in release directory..."
npm ci --no-audit --no-fund

echo "[3/6] Building standalone backend bundle & pruning devDependencies..."
npm run build
npm prune --omit=dev

if [ ! -f "$RELEASE_DIR/backend/dist/server.js" ]; then
  echo "ERROR: Release build did not produce dist/server.js. Aborting."
  exit 1
fi

echo "[4/6] Snapshotting current production backend for automatic rollback..."
rm -rf "$ROLLBACK_DIR"
mkdir -p "$ROLLBACK_DIR"
if [ -d "$PROD_BACKEND_DIR/dist" ]; then
  cp -a "$PROD_BACKEND_DIR/dist" "$ROLLBACK_DIR/dist"
fi
if [ -f "$PROD_BACKEND_DIR/package.json" ]; then
  cp -a "$PROD_BACKEND_DIR/package.json" "$ROLLBACK_DIR/package.json"
fi
if [ -f "$PROD_BACKEND_DIR/package-lock.json" ]; then
  cp -a "$PROD_BACKEND_DIR/package-lock.json" "$ROLLBACK_DIR/package-lock.json"
fi

rollback_production() {
  echo "WARN: Health verification failed! Executing automatic rollback..."
  if [ -d "$ROLLBACK_DIR/dist" ]; then
    rm -rf "$PROD_BACKEND_DIR/dist"
    cp -a "$ROLLBACK_DIR/dist" "$PROD_BACKEND_DIR/dist"
  fi
  if [ -f "$ROLLBACK_DIR/package.json" ]; then
    cp -a "$ROLLBACK_DIR/package.json" "$PROD_BACKEND_DIR/package.json"
  fi
  if [ -f "$ROLLBACK_DIR/package-lock.json" ]; then
    cp -a "$ROLLBACK_DIR/package-lock.json" "$PROD_BACKEND_DIR/package-lock.json"
  fi
  cd "$PROD_BACKEND_DIR"
  pm2 reload "$PM2_PROCESS" --update-env || pm2 restart "$PM2_PROCESS" --update-env || true
  pm2 save || true
  echo "Rollback completed. Check pm2 logs $PM2_PROCESS for details."
}

echo "[5/6] Switching production backend (preserving .env, logs, backups, and monitoring)..."
mkdir -p "$PROD_BACKEND_DIR/logs"
rm -rf "$PROD_BACKEND_DIR/dist.next"
cp -a "$RELEASE_DIR/backend/dist" "$PROD_BACKEND_DIR/dist.next"
rm -rf "$PROD_BACKEND_DIR/dist"
mv "$PROD_BACKEND_DIR/dist.next" "$PROD_BACKEND_DIR/dist"

# Sync production node_modules & manifests from isolated release without touching .env or logs
cp -a "$RELEASE_DIR/backend/package.json" "$PROD_BACKEND_DIR/package.json"
cp -a "$RELEASE_DIR/backend/package-lock.json" "$PROD_BACKEND_DIR/package-lock.json"
rm -rf "$PROD_BACKEND_DIR/node_modules.next"
cp -a "$RELEASE_DIR/backend/node_modules" "$PROD_BACKEND_DIR/node_modules.next"
rm -rf "$PROD_BACKEND_DIR/node_modules"
mv "$PROD_BACKEND_DIR/node_modules.next" "$PROD_BACKEND_DIR/node_modules"

cd "$PROD_BACKEND_DIR"
if pm2 describe "$PM2_PROCESS" >/dev/null 2>&1; then
  pm2 reload "$PM2_PROCESS" --update-env || pm2 restart "$PM2_PROCESS" --update-env
else
  pm2 start ecosystem.config.cjs --only "$PM2_PROCESS" --env production || pm2 start ./dist/server.js --name "$PM2_PROCESS" --env production
fi
pm2 save

echo "[6/6] Verifying local and public health endpoints..."
healthy=false
for attempt in $(seq 1 12); do
  if curl -fsS --max-time 5 "$LOCAL_HEALTH_URL" >/dev/null 2>&1; then
    if curl -fsS --max-time 8 "$PUBLIC_HEALTH_URL" >/dev/null 2>&1; then
      healthy=true
      break
    fi
  fi
  echo "Waiting for $PM2_PROCESS health check ($attempt/12)..."
  sleep 3
done

if [ "$healthy" != "true" ]; then
  rollback_production
  exit 1
fi

echo "Health verification passed: $PUBLIC_HEALTH_URL"

# Retain only the 3 most recent release directories to keep disk usage bounded
ls -1dt "$RELEASES_ROOT"/release-* 2>/dev/null | tail -n +4 | xargs -r rm -rf || true

echo "Production backend deployment succeeded."

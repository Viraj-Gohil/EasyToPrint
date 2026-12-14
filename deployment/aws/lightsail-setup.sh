#!/usr/bin/env bash
# =============================================================================
# EasyToPrint AWS Lightsail Ubuntu 22.04 / 24.04 Provisioning Script
# Installs: Node.js 22 LTS, PM2, Nginx, Certbot (Let's Encrypt TLS)
# =============================================================================
set -euo pipefail

echo "[1/5] Updating system packages..."
sudo apt-get update -y
sudo apt-get install -y curl git build-essential nginx certbot python3-certbot-nginx

echo "[2/5] Installing Node.js 22 LTS..."
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v
npm -v

echo "[3/5] Installing PM2 globally..."
sudo npm install -g pm2
pm2 startup systemd -u "$USER" --hp "$HOME"

echo "[4/5] Preparing application directory /var/www/easytoprint..."
sudo mkdir -p /var/www/easytoprint
sudo chown -R "$USER:$USER" /var/www/easytoprint

echo "[5/5] Provisioning complete."
echo "Next steps:"
echo "  1. Clone repository into /var/www/easytoprint"
echo "  2. Copy deployment/nginx/api.easytoprint.app.conf to /etc/nginx/sites-available/api.easytoprint.app"
echo "  3. Enable site, reload nginx, and run: sudo certbot --nginx -d api.easytoprint.app"
echo "  4. Create /var/www/easytoprint/backend/.env from backend/.env.example"
echo "  5. Run bash /var/www/easytoprint/deployment/aws/pm2-deploy.sh"

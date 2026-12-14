# Backend & Desktop Agent Deployment Guide (AWS Lightsail, Supabase, Cloudflare R2)

## 1. Local Backend Setup

```bash
cd backend
cp .env.example .env
# Populate DATABASE_URL and required secrets in backend/.env
npm ci
npm run dev
```

The standalone Express API starts on `http://localhost:5000` (`GET /api/health`).

To build and run in production mode locally:

```bash
cd backend
npm ci
npm run typecheck
npm run build
npm start
```

## 2. AWS Lightsail Server Provisioning

1. Create an **AWS Lightsail Ubuntu 22.04 / 24.04 LTS** instance and attach a **Static IP**.
2. Open firewall ports in Lightsail Networking: **22 (SSH)**, **80 (HTTP)**, **443 (HTTPS)**. Keep port **5000** private (localhost only behind Nginx).
3. Point DNS `A` record `api.easytoprint.app` -> Lightsail Static IP.
4. Run the provisioning script on the instance:

```bash
bash deployment/aws/lightsail-setup.sh
```

## 3. Nginx Reverse Proxy & SSL (Let's Encrypt)

```bash
sudo cp /var/www/easytoprint/deployment/nginx/api.easytoprint.app.conf /etc/nginx/sites-available/api.easytoprint.app
sudo ln -sf /etc/nginx/sites-available/api.easytoprint.app /etc/nginx/sites-enabled/api.easytoprint.app
sudo nginx -t
sudo certbot --nginx -d api.easytoprint.app
sudo systemctl reload nginx
```

The Nginx config supports:
- `client_max_body_size 60M` for PDF/image uploads
- Unbuffered SSE / WebSocket / Socket.IO proxy headers on `/api/shop/*/queue/stream` and `/socket.io`
- Uncached raw-body forwarding for `/api/payment/webhook`

## 4. PM2 Production Deployment

1. Create `/var/www/easytoprint/backend/.env` from `backend/.env.example` with production secrets.
2. Deploy with zero-downtime PM2 reload:

```bash
bash /var/www/easytoprint/deployment/aws/pm2-deploy.sh
```

3. Verify process status and logs:

```bash
pm2 status
pm2 logs easytoprint-api --lines 100
curl -fsS https://api.easytoprint.app/api/health
```

## 5. Supabase PostgreSQL Configuration

- Use the Supabase PostgreSQL **Transaction/Session Pooler** connection string in `DATABASE_URL` (`sslmode=require`).
- Existing tables (`printflow_users`, `printflow_shops`, `printflow_print_jobs`, `printflow_payment_orders`, subscriptions, printer devices, and storage cleanup logs) are preserved as-is.
- Schema SQL files live in `backend/migrations/`. Never run destructive resets against production data.

## 6. Cloudflare R2 Private Bucket Configuration

1. In Cloudflare Dashboard -> **R2 Object Storage**, create a **private** bucket named `easytoprint-files` (leave Public Development URL **disabled**).
2. Apply CORS policy from `deployment/cloudflare/r2-cors.json` to `easytoprint-files` (allows `PUT`, `GET`, `HEAD` from `https://easytoprint.app`).
3. Create an R2 API Token with **Object Read & Write** scoped exclusively to `easytoprint-files`.
4. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME=easytoprint-files`, and `R2_ENDPOINT=https://<account_id>.r2.cloudflarestorage.com` in `backend/.env`.
5. Keep `STORAGE_PROVIDER=supabase` until R2 is verified in staging, then switch `STORAGE_PROVIDER=r2` and run `pm2 reload easytoprint-api --update-env`.

## 7. Razorpay Webhook Cutover

1. Verify `https://easytoprint.app/api/payment/webhook` returns HTTP `405` on `GET` and proxies `POST` requests to `https://api.easytoprint.app/api/payment/webhook`.
2. In the **Razorpay Dashboard -> Developers -> Webhooks**, set the active webhook URL to:
   `https://easytoprint.app/api/payment/webhook`
3. Confirm the webhook secret matches `RAZORPAY_WEBHOOK_SECRET` in `backend/.env` (platform subscriptions) and shop gateway configurations (customer payments).
4. Subscribe to `payment.captured`, `payment.failed`, `order.paid`, and subscription lifecycle events.

## 8. Windows Desktop Print Agent (`desktop-agent/`)

On a Windows x64 build machine (Node.js 22, npm 10):

```powershell
cd desktop-agent
npm ci
npm run build
npm run dist
```

- Production API endpoint is centrally configured as `https://api.easytoprint.app/api` and Socket endpoint as `https://api.easytoprint.app` in `desktop-agent/src/shared/agentDomainConfig.ts`.
- Shop owners sign in using **Shop ID** and **Authentication Token** only (no server URL input on the login screen).
- Existing installations still pointing to `easytoprint.devpixel.space` continue operating during transition via the legacy redirect worker.

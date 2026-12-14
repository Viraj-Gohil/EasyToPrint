# Production Migration & Rollback Guide

This guide covers zero-downtime migration to **Cloudflare Pages + AWS Lightsail + Supabase PostgreSQL + Cloudflare R2** while preserving live customer orders, shop accounts, payment records, and already-printed QR codes.

## 1. Database Migration to Supabase PostgreSQL

> Never drop or reset live production tables. Always verify row counts and backups before switching `DATABASE_URL`.

1. **Create full logical backup** from current PostgreSQL provider:
   ```bash
   pg_dump "$OLD_DATABASE_URL" \
     --format=custom \
     --no-owner \
     --no-privileges \
     --file="easytoprint_backup_$(date +%Y%m%d_%H%M%S).dump"
   ```
2. **Pause new writes briefly** (enable maintenance banner or schedule low-traffic window, e.g., 02:00 IST) for final delta sync.
3. **Restore into Supabase PostgreSQL** (use Supabase direct connection string on port `5432` for restore):
   ```bash
   pg_restore --dbname="$SUPABASE_DIRECT_DATABASE_URL" \
     --no-owner \
     --no-privileges \
     --clean \
     --if-exists \
     easytoprint_backup_*.dump
   ```
4. **Verify row counts** across critical tables (`printflow_users`, `printflow_shops`, `printflow_print_jobs`, `printflow_payment_orders`, `shop_subscriptions`, `print_agent_devices`).
5. **Switch `backend/.env` `DATABASE_URL`** to the Supabase Pooler URL and run `pm2 reload easytoprint-api --update-env`.
6. **Rollback**: Revert `DATABASE_URL` to `$OLD_DATABASE_URL` and run `pm2 reload easytoprint-api --update-env`. Keep the old database read-only for 14 days after cutover.

## 2. File Storage Cutover (Supabase Storage -> Cloudflare R2)

- Existing Supabase Storage remains active by default (`STORAGE_PROVIDER=supabase`).
- Stage 1: Provision private R2 bucket `easytoprint-files`, configure CORS (`deployment/cloudflare/r2-cors.json`), and add `R2_*` credentials to `backend/.env`.
- Stage 2: Test `/api/storage/signed-upload`, `/api/storage/verify-upload`, and `/api/storage/signed-download` in staging.
- Stage 3: Switch `STORAGE_PROVIDER=r2` for all new uploads after verifying all pending print jobs on Supabase Storage have completed printing.
- Cleanup jobs automatically skip active, paid, pending, queued, printing, and retryable jobs.

## 3. Razorpay Webhook Cutover

1. Deploy `frontend/` to Cloudflare Pages and verify `https://easytoprint.app/api/payment/webhook` reaches `https://api.easytoprint.app/api/payment/webhook`.
2. Update the webhook endpoint in Razorpay Dashboard to `https://easytoprint.app/api/payment/webhook`.
3. Trigger a test ₹1 payment and confirm webhook signature verification, idempotent order update, and automatic print dispatch succeed in PM2 logs.

## 4. Legacy QR Code Continuity (`easytoprint.devpixel.space`)

- Deploy `deployment/cloudflare/legacy-domain-redirect-worker.js` on `easytoprint.devpixel.space/*`.
- Test an existing printed QR link: `curl -I https://easytoprint.devpixel.space/s/<shopSlug>` -> must return `HTTP/2 301` with `Location: https://easytoprint.app/s/<shopSlug>`.

## 5. Production Testing Checklist

- [ ] `https://easytoprint.app` loads over HTTPS with valid TLS and EasyToPrint branding (`#00B32D`)
- [ ] Direct navigation & browser refresh succeed on `/print/:shopId`, `/s/:shopSlug`, `/track/:jobId`, `/shop/dashboard`, `/admin/dashboard`, `/pricing`, `/privacy-policy`, `/terms-and-conditions`
- [ ] Public pages return `index, follow`; dashboards and `/print/*` return `X-Robots-Tag: noindex, nofollow`
- [ ] `https://api.easytoprint.app/api/health` returns HTTP 200 JSON with CORS headers for `https://easytoprint.app`
- [ ] Customer PDF/JPG/PNG upload, PDF.js live preview, page counting, and INR calculation work on mobile & desktop
- [ ] Razorpay checkout opens cleanly under active CSP headers and webhook `POST https://easytoprint.app/api/payment/webhook` returns HTTP 200
- [ ] Shop Owner login, live queue SSE stream, printer management, and QR stand PDF generation work
- [ ] Super Admin login & RBAC guard block non-admin access
- [ ] Windows Desktop Print Agent connects to `https://api.easytoprint.app`, discovers printers, and prints a paid test job without duplicates
- [ ] Legacy QR URL `https://easytoprint.devpixel.space/s/<slug>` 301-redirects to `https://easytoprint.app/s/<slug>`

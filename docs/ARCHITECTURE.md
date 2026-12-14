# EasyToPrint Architecture Overview

## Production Topology

| Layer | Platform | Official URL / Resource |
| --- | --- | --- |
| **Web Frontend** | Cloudflare Pages (React 19 + Vite 8 + TypeScript) | `https://easytoprint.app` |
| **Webhook Forwarder** | Cloudflare Pages Function (`frontend/functions/api/payment/webhook.ts`) | `https://easytoprint.app/api/payment/webhook` |
| **API & Real-Time Backend** | AWS Lightsail (Node.js 22 + Express + PM2 + Nginx) | `https://api.easytoprint.app/api` |
| **Real-Time Stream** | Backend SSE / Socket endpoint via Nginx | `https://api.easytoprint.app` |
| **Database** | Supabase PostgreSQL (pooled connection) | `DATABASE_URL` (server-only) |
| **Document Storage** | Cloudflare R2 private bucket (`easytoprint-files`, S3-compatible) | Presigned 5-min URLs only |
| **Desktop Print Agent** | Windows Electron App (`desktop-agent/`) | Connects to `https://api.easytoprint.app` |
| **Payments** | Razorpay (Shop Checkout + Platform SaaS Subscriptions) | Webhook -> `https://easytoprint.app/api/payment/webhook` |

## Monorepo Layout

- **`frontend/`**: Independently installable & buildable React + Vite SPA + Cloudflare Pages Function (`functions/api/payment/webhook.ts`). Contains zero backend, database, or Electron dependencies.
- **`backend/`**: Independently installable & runnable Node.js 22 + Express API server with PostgreSQL repositories (`src/database/`), Cloudflare R2 + Supabase Storage (`src/storage/`), Razorpay payment/webhook engine, midnight cleanup cron, and PM2 ecosystem config.
- **`desktop-agent/`**: Independently packaged Windows Electron Print Agent using native Win32 Print Spooler & DPAPI credential vault.
- **`deployment/`**: Ready-to-use infrastructure configs for Cloudflare (R2 CORS, legacy domain 301 redirect Worker), AWS Lightsail provisioning + PM2 deploy scripts, and Nginx reverse proxy config.
- **`docs/`**: Operational guides for deployment, environment variables, and zero-downtime migration.

## Request & Data Flows

1. **Customer Print Order Flow**:
   - Customer scans shop counter QR (`https://easytoprint.app/s/:shopSlug` or `/print/:shopId`).
   - Uploads PDF/JPG/PNG (validated client-side and server-side), previews pages via bundled PDF.js worker, configures copies/color/duplex.
   - Backend computes authoritative INR pricing and creates a Razorpay order using the shop's configured gateway credentials.
   - Payment completion is verified server-side and confirmed via Razorpay webhook (`https://easytoprint.app/api/payment/webhook` -> proxied raw to `https://api.easytoprint.app/api/payment/webhook`).
   - Print job enters the shop's live queue; Windows Desktop Agent downloads the document via short-lived authorized URL and dispatches to the matched physical printer.
2. **Authentication & Tenant Isolation**:
   - Existing JWT + secure session authentication is preserved across Shop Owner and Super Admin consoles.
   - Backend enforces strict RBAC and shop ownership checks (`assertShopOwnsObjectKey`, `requireShopOwnerRole`, `requireAdminRole`).
   - Browser bearer tokens remain in memory (`frontend/src/lib/apiConfig.ts`) rather than `localStorage`.
3. **Storage Privacy**:
   - All customer documents reside in private buckets under `shops/{shopId}/jobs/{jobId}/{uuid}.{ext}`.
   - Permanent public URLs are never generated; presigned upload/download URLs expire after 5 minutes (300 seconds).
   - Automated cleanup never deletes files attached to active, paid, pending, queued, printing, or retryable print jobs.

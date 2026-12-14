# Frontend Deployment Guide (Cloudflare Pages)

## 1. Local Frontend Setup

```bash
cd frontend
npm ci
npm run dev
```

Local development runs at `http://localhost:5173` and proxies `/api/*` to `http://localhost:5000` (configured in `frontend/.env.development`).

To test a production build locally:

```bash
cd frontend
npm ci
npm run typecheck
npm run build
npm run preview
```

## 2. Cloudflare Pages Git Deployment Settings

Configure your Cloudflare Pages project with these exact settings:

| Setting | Value |
| --- | --- |
| **Project Name** | `easytoprint` |
| **Production Branch** | `main` |
| **Root Directory** | `frontend` |
| **Framework Preset** | `Vite` (React + Vite) |
| **Build Command** | `npm run build` |
| **Build Output Directory** | `dist` |
| **Node.js Version** | `22` (`NODE_VERSION=22` in Pages env vars) |
| **Package Manager** | `npm` |

## 3. Cloudflare Pages Environment Variables

Add these public variables under **Settings -> Environment variables** (Production):

```env
NODE_VERSION=22
VITE_APP_NAME=EasyToPrint
VITE_APP_URL=https://easytoprint.app
VITE_API_URL=https://api.easytoprint.app/api
VITE_SOCKET_URL=https://api.easytoprint.app
VITE_APP_ENV=production
```

Never add backend secrets (database URLs, JWT secrets, Razorpay secrets, R2 credentials, or SMTP passwords) to Cloudflare Pages.

## 4. Custom Domain & DNS Configuration

In Cloudflare DNS for `easytoprint.app`:

| Type | Name | Target | Proxy Status |
| --- | --- | --- | --- |
| `CNAME` | `@` (`easytoprint.app`) | `easytoprint.pages.dev` | Proxied (Orange Cloud) |
| `CNAME` | `www` | `easytoprint.app` | Proxied (Orange Cloud) |
| `A` | `api` (`api.easytoprint.app`) | `<AWS Lightsail Static IP>` | DNS Only (Grey Cloud) or Proxied (Full Strict SSL) |

Attach `easytoprint.app` as a Custom Domain in **Cloudflare Pages -> Custom domains**. Add a Cloudflare Redirect Rule from `www.easytoprint.app/*` -> `https://easytoprint.app/$1` (`301`).

## 5. SPA Routing, Caching, Security Headers & Webhook Function

- **SPA Fallback**: Because `frontend/dist` does not contain a `404.html`, Cloudflare Pages serves prerendered SEO pages (`/features`, `/pricing`, `/blog/*`, etc.) directly and falls back to `/index.html` for dynamic app routes (`/print/:shopId`, `/s/:shopSlug`, `/track/:jobId`, `/shop/dashboard`, `/admin/dashboard`).
- **Legacy SEO Redirects**: Handled by `frontend/public/_redirects` (301 rules only; no blanket wildcard rule that could shadow `/api/*`).
- **Headers**: `frontend/public/_headers` configures immutable caching for `/assets/*`, `max-age=0, must-revalidate` for `index.html`, `no-store` for `/api/*` and `/payment*`, security headers compatible with Razorpay/R2/PDF.js, and `X-Robots-Tag: noindex, nofollow` for private dashboards and customer print routes.
- **Razorpay Webhook Function**: `frontend/functions/api/payment/webhook.ts` automatically deploys at `https://easytoprint.app/api/payment/webhook` and streams raw unmodified `POST` bodies and Razorpay signature headers to `https://api.easytoprint.app/api/payment/webhook`.

## 6. Backward Compatibility for Existing Printed QR Codes

Shop counter stands previously printed with `https://easytoprint.devpixel.space/s/<shopSlug>` remain 100% functional by deploying `deployment/cloudflare/legacy-domain-redirect-worker.js` on `easytoprint.devpixel.space/*` (HTTP 301 redirect preserving path and query parameters to `https://easytoprint.app`, while transparently forwarding `/api/*` to `https://api.easytoprint.app` during transition).

# Environment Variables Reference

## Frontend (`frontend/`) — Public Variables Only

All `VITE_*` variables are bundled into public browser JavaScript. **Never store secrets in `frontend/` env files.**

| Variable | Development (`.env.development`) | Production (`.env.production` / CF Pages) | Purpose |
| --- | --- | --- | --- |
| `VITE_APP_NAME` | `EasyToPrint` | `EasyToPrint` | Application display brand |
| `VITE_APP_URL` | `http://localhost:5173` | `https://easytoprint.app` | Canonical public website origin |
| `VITE_API_URL` | `http://localhost:5000/api` | `https://api.easytoprint.app/api` | Backend REST API base URL |
| `VITE_SOCKET_URL` | `http://localhost:5000` | `https://api.easytoprint.app` | Real-time SSE / Socket backend origin |
| `VITE_APP_ENV` | `development` | `production` | Environment mode validation |

## Backend (`backend/.env`) — Server-Only Private Configuration

Generate cryptographic secrets locally with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

| Variable | Example / Default | Required in Prod | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | `production` | Yes | Enables strict production fail-fast checks |
| `PORT` | `5000` | Yes | Local HTTP port behind Nginx |
| `TZ` | `Asia/Kolkata` | Yes | Timezone for scheduled jobs & logs |
| `APP_URL` / `APP_BASE_URL` | `https://easytoprint.app` | Yes | Canonical public web origin |
| `FRONTEND_URL` | `https://easytoprint.app` | Yes | Frontend origin for email/reset links |
| `API_URL` | `https://api.easytoprint.app` | Yes | Public backend API origin |
| `ALLOWED_ORIGINS` | `https://easytoprint.app` | Yes | Comma-separated CORS origin allowlist |
| `DATABASE_URL` | *(secret)* | Yes | Supabase PostgreSQL pooled connection URI |
| `SUPABASE_URL` | *(secret)* | During migration | Existing Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | *(secret)* | During migration | Server-only Supabase service role key |
| `SUPABASE_STORAGE_BUCKET` | `print-documents` | During migration | Existing Supabase storage bucket |
| `STORAGE_PROVIDER` | `supabase` or `r2` | Optional | Active document storage engine |
| `R2_ACCOUNT_ID` | *(secret)* | When using R2 | Cloudflare account ID |
| `R2_ACCESS_KEY_ID` | *(secret)* | When using R2 | R2 S3-compatible access key |
| `R2_SECRET_ACCESS_KEY` | *(secret)* | When using R2 | R2 S3-compatible secret key |
| `R2_BUCKET_NAME` | `easytoprint-files` | When using R2 | Private R2 bucket name |
| `R2_ENDPOINT` | `https://<id>.r2.cloudflarestorage.com` | When using R2 | Cloudflare R2 S3 endpoint |
| `JWT_SECRET` | *(32-byte hex)* | Yes | Access token signing secret |
| `JWT_REFRESH_SECRET` | *(32-byte hex)* | Yes | Refresh token signing secret |
| `SESSION_SIGNING_SECRET` | *(32-byte hex)* | Yes | Session cookie HMAC secret |
| `CSRF_SECRET` | *(32-byte hex)* | Yes | CSRF token signing secret |
| `STORAGE_SIGN_SECRET` | *(32-byte hex)* | Yes | Download token signing secret |
| `PAYMENT_CREDENTIAL_ENCRYPTION_KEY` | *(32-byte hex)* | Yes | AES-256-GCM key for shop Razorpay credentials |
| `RAZORPAY_KEY_ID` | *(secret)* | Yes | Platform Razorpay Key ID |
| `RAZORPAY_KEY_SECRET` | *(secret)* | Yes | Platform Razorpay Key Secret |
| `RAZORPAY_WEBHOOK_SECRET` | *(secret)* | Yes | Razorpay webhook HMAC secret |
| `RAZORPAY_WEBHOOK_URL` | `https://easytoprint.app/api/payment/webhook` | Yes | Official webhook URL |
| `EMAIL_FROM` | `EasyToPrint Support <support@update.devpixel.space>` | Yes | Verified sender address |
| `RESEND_API_KEY` | *(secret)* | Optional | Resend API key (if using Resend) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` | *(secret)* | Optional | SMTP mail relay credentials |
| `TRUST_PROXY` | `true` | Yes (behind Nginx) | Enables accurate client IP & HTTPS detection |

## Desktop Agent (`desktop-agent/.env.example`)

| Variable | Production Default |
| --- | --- |
| `AGENT_DEFAULT_SERVER_URL` | `https://api.easytoprint.app` |
| `AGENT_API_URL` | `https://api.easytoprint.app/api` |
| `AGENT_SOCKET_URL` | `https://api.easytoprint.app` |
| `AGENT_POLL_INTERVAL_MS` | `5000` |
| `AGENT_SPOOLER_TIMEOUT_MS` | `30000` |

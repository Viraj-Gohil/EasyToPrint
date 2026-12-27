# EasyToPrint Desktop Agent (`v1.4.2`) — Technical & Functional Audit Report

**Audit Date:** 2026-12-27  
**Repository:** `E:\easytoprint\EasyToPrint` (`main` @ commit `a062797`)  
**Scope:** Read-only code, build, and test audit across `desktop-agent`, `backend`, `frontend`, and PostgreSQL/Supabase integration.  
**Constraint Notice:** No source files, production database records, credentials, or infrastructure were modified. Live production runtime checks (AWS Lightsail PM2, Cloudflare Workers, live Supabase instance, and physical Windows NSIS/spooler hardware execution) were **not** executed in this read-only audit and are explicitly marked `MANUAL TEST REQUIRED` or `UNVERIFIED IN LIVE PROD`.

---

## Executive Summary & Overall Readiness

| Area | Status | Notes |
|---|---|---|
| Typechecks & Production Builds (Local Monorepo) | **PASS** | `backend`, `frontend`, and `desktop-agent` all pass `tsc --noEmit` and production builds cleanly. |
| Automated Test Suites (Local / Mocked DB & Storage) | **PASS** | Backend unit/security/agent-auth/privacy suites and Desktop Agent `productionAudit.test.ts` (16/16) pass. |
| Windows Installer Packaging & Distribution | **FAIL (CRITICAL)** | Local `EasyToPrint-Setup-1.4.2.exe` is stale (built `2026-12-23` at `81c0d54`, before `50a82bd`), and `ShopPrintAgent.tsx` links to `print-agent-Setup-1.4.2.exe` on `Viraj-Gohil/easytoprint-releases` whose freshness is unverified. |
| Agent Auth, Token Rotation & Remote Disconnect | **PASS (Code) / MANUAL TEST REQUIRED (Live Prod)** | Authoritative PostgreSQL session tracking, `timingSafeEqual` token hash checks, atomic device handover, and remote disconnect via heartbeat are implemented and verified in `agent-token-auth.test.ts`. |
| Print Job Lifecycle & 24h Privacy Cleanup | **PASS (Code) / MANUAL TEST REQUIRED (Hardware/Prod)** | Atomic claiming, duplicate-print guards, 5-minute signed R2 URLs, immediate post-print/24h cleanup, and durable `OutboxManager` reconciliation are implemented. |

**Overall Production Launch Decision:** **CONDITIONAL NO-GO until the Windows Installer (`v1.4.2` or bumped `v1.4.3`) is rebuilt from `HEAD` (`a062797`), uploaded to the release URL referenced by `ShopPrintAgent.tsx`, and smoke-tested on Windows + live `api.easytoprint.app`.**

---

## 1. Current System Architecture

EasyToPrint uses a 4-tier architecture connecting customer mobile/web uploads to local Windows shop printers via an Electron Desktop Agent:

1. **Web Frontend (`frontend/`, Cloudflare Workers):**
   - Customer portal for QR scan, document upload, pricing, Razorpay checkout, and live job status.
   - Shop owner dashboard (`ShopPrintAgent.tsx`, `ShopLayout.tsx`, `ShopDashboard.tsx`, `lib/store.tsx`) for viewing `https://api.easytoprint.app` agent status, regenerating tokens, and remotely disconnecting the active device.
2. **Backend API (`backend/`, AWS Lightsail Ubuntu + PM2 `easytoprint-backend`):**
   - Express + TypeScript service (`src/app.ts`) backed by PostgreSQL (`src/database/paymentStorage.ts`) and Cloudflare R2 private object storage.
   - Authoritative source for agent tokens, active device sessions (`print_agent_devices`), atomic job claiming, short-lived signed R2 URLs (<= 5 min), and 5-minute / midnight IST document retention cleanup.
3. **Database & Storage (Supabase PostgreSQL + Cloudflare R2):**
   - `print_agent_devices`, `print_agent_tokens` / shop agent token hashes, `print_jobs`, `shops`, `subscriptions`, `plans`.
   - Private Cloudflare R2 bucket for customer documents with randomized object keys and strict shop-prefix isolation.
4. **Windows Desktop Agent (`desktop-agent/`, Electron `v1.4.2`):**
   - **Main Process (`src/main/main.ts`):** Single-instance lock, window lifecycle, clean exit (`gracefulShutdownAndQuit`), IPC handlers, `ConnectivityService`, `PrintAgentService`.
   - **Storage (`LocalDataVault.ts`, `SafeStorageVault`, `OutboxManager.ts`, `CrashRecoveryManager`):** Encrypted `authToken` via Electron `safeStorage`, durable `status_outbox.json` & `status_outbox_unresolved.json`, and startup temp/spool cleanup.
   - **Printing (`WindowsPrinterManager.ts`, `JobQueueManager.ts`, `PDFPrintEngine`, `SpoolerMonitor`, `EscPosAdapter`):** WMI `Win32_Printer` polling, virtual printer filtering, physical device locking (`HW:<driver>:<port>`), spooler monitoring, and immediate temp file deletion.
   - **Renderer (`src/renderer/App.tsx`, `LoginScreen.tsx`, `OfflineBlockingScreen.tsx`, theme provider):** React UI with Light/Dark/System theme sync and connection/queue telemetry.

---

## 2. Diagrams

### 2.1 Agent Connection Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Shop Owner (Web / Desktop)
    participant FE as Web Dashboard (ShopPrintAgent.tsx)
    participant BE as Backend API (/api/agent/*)
    participant DB as Supabase PostgreSQL (paymentStorage.ts)
    participant DA as Desktop Agent (PrintAgentService)

    Owner->>FE: Click "Regenerate Token"
    FE->>BE: POST /api/agent/rotate-token (Session + Bearer + X-CSRF-Token)
    BE->>DB: issuePrintAgentToken() - atomic TX revokes old tokens & active devices (TOKEN_REGENERATED)
    DB-->>BE: New token + shopId
    BE-->>FE: { success: true, token }
    FE-->>Owner: Display & copy full unmasked token

    Owner->>DA: Enter Shop ID + Token on LoginScreen
    DA->>BE: POST /api/agent/pair { shopId, token, deviceName, agentId }
    BE->>DB: pairPrintAgent() - verify token_hash (timingSafeEqual), revoke prior device (REPLACED_BY_NEW_DEVICE)
    DB-->>BE: Active session persisted
    BE-->>DA: { success: true, shopId, deviceName }
    DA->>DA: LocalDataVault.saveConfig() (safeStorage encryptedToken)

    loop Every 4000ms
        DA->>BE: POST /api/agent/heartbeat (x-agent-id, x-agent-token)
        BE->>DB: authenticatePrintAgent() & update last_seen
        alt Session valid
            DB-->>BE: Active device
            BE-->>DA: 200 { success: true }
            DA->>DA: setStatus("ONLINE")
        else Session revoked / replaced
            DB-->>BE: SESSION_REPLACED / REVOKED
            BE-->>DA: 401/403 { code: "SESSION_REPLACED" }
            DA->>DA: handleSessionReplaced() - clear authToken, stop loops, status="REVOKED"
        end
    end

    par Web Polling (5s / 8s / 10s)
        FE->>BE: GET /api/agent/active-status
        BE->>DB: getActivePrintAgentForShop() (15s heartbeat timeout)
        DB-->>BE: Online/Offline + hostname + printer count
        BE-->>FE: Authoritative status
    end
```

### 2.2 Complete Print Job Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant FE as Customer Web Portal
    participant BE as Backend API
    participant R2 as Cloudflare R2 (Private)
    participant DA as Desktop Agent (JobQueueManager)
    participant Win as Windows Print Spooler

    Customer->>FE: Upload PDF & pay via Razorpay
    FE->>BE: Verify Razorpay payment & create print job
    BE->>R2: Store document under randomized shop-isolated key
    BE-->>FE: Job QUEUED (24h expiry notice)

    loop Every 5000ms (min 3000ms)
        DA->>BE: GET /api/agent/jobs (x-agent-id, x-agent-token)
        BE-->>DA: Pending QUEUED jobs
    end

    DA->>DA: Acquire physicalDeviceProcessing lock (HW:driver:port) & inFlightJobIds
    DA->>BE: POST /api/agent/jobs/:id/claim
    alt Already claimed / conflict
        BE-->>DA: 409 / 404
        DA->>DA: Drop stale QUEUED job (no duplicate print)
    else Claim succeeded
        BE-->>DA: 200 Claimed
        DA->>BE: GET /api/agent/jobs/:id/download-url
        BE->>BE: Check shop ownership, payment=SUCCESS, claimedBy=agentId, <24h expiry
        BE->>R2: Generate short-lived signed URL (<= 5 min, clamped to 24h expiry)
        R2-->>BE: Signed URL
        BE-->>DA: { downloadUrl }
        DA->>R2: Stream download to restricted temp dir & verify SHA-256/size
        DA->>Win: Spool PDF via PDFPrintEngine / EscPosAdapter + SpoolerMonitor
        alt Confirmed printed
            Win-->>DA: Completed
            DA->>DA: Delete local temp file in finally{}
            DA->>BE: OutboxManager -> POST /api/agent/jobs/:id/status (COMPLETED)
            BE->>R2: purgeJobDocumentsImmediately() & scrub sensitive filename
        else Host-based / ambiguous spooler
            Win-->>DA: Still spooling or unconfirmed
            DA->>DA: Delete local temp file in finally{}
            DA->>BE: OutboxManager -> AWAITING_RECONCILIATION / SUBMITTED_TO_SPOOLER
        else Pre-spool failure (< 24h)
            DA->>DA: Delete local temp file in finally{}
            DA->>BE: OutboxManager -> FAILED (retrySafe=true)
        end
    end
```

### 2.3 Agent Connection State Machine

```mermaid
stateDiagram-v2
    [*] --> STARTUP_GATE: App launch
    STARTUP_GATE --> OFFLINE_BLOCKED: No internet or backend unreachable
    STARTUP_GATE --> UNAUTHENTICATED: No stored encryptedToken
    STARTUP_GATE --> PAIRING_OR_SYNC: Stored agentId + encryptedToken

    OFFLINE_BLOCKED --> PAIRING_OR_SYNC: ConnectivityService detects recovery
    UNAUTHENTICATED --> PAIRING_OR_SYNC: User submits Shop ID + Token

    PAIRING_OR_SYNC --> ONLINE: Heartbeat 200 OK
    PAIRING_OR_SYNC --> UNAUTHENTICATED: 401/403 Invalid credentials
    PAIRING_OR_SYNC --> REVOKED: SESSION_REPLACED / REMOTE_DISCONNECT

    ONLINE --> OFFLINE_RETRY: Network drop / backend 5xx
    OFFLINE_RETRY --> ONLINE: Heartbeat 200 OK
    ONLINE --> REVOKED: Heartbeat returns SESSION_REPLACED or authInvalid
    ONLINE --> DISCONNECTED: Manual disconnect or app shutdown

    REVOKED --> UNAUTHENTICATED: Clear authToken & return to LoginScreen
    DISCONNECTED --> [*]: App exit (notifyOffline preserves token)
```

### 2.4 Print Job State Machine

```mermaid
stateDiagram-v2
    [*] --> UNPAID_UPLOAD: Customer uploads document
    UNPAID_UPLOAD --> PURGED_ABANDONED: 30m inactivity cleanup
    UNPAID_UPLOAD --> QUEUED: Razorpay payment verified

    QUEUED --> CLAIMED: Agent POST /claim (200 OK)
    QUEUED --> EXPIRED_PAID_RECONCILIATION: >24h unprinted (payment preserved)

    CLAIMED --> DOWNLOADING: Request <=5m signed R2 URL
    DOWNLOADING --> PRINTING: SHA-256 verified, acquire HW lock
    DOWNLOADING --> FAILED_RETRYABLE: Download/pre-spool error (<24h, retrySafe=true)
    FAILED_RETRYABLE --> QUEUED: Manual/auto retry within 24h
    FAILED_RETRYABLE --> EXPIRED_PAID_RECONCILIATION: >24h elapsed

    PRINTING --> COMPLETED: Spooler confirms print -> immediate R2 + temp purge
    PRINTING --> SUBMITTED_TO_SPOOLER: Spooling still active
    PRINTING --> AWAITING_RECONCILIATION: Host-based/USB unconfirmed or post-spool error
    PRINTING --> REQUIRES_ATTENTION: Agent shutdown/revocation mid-job

    SUBMITTED_TO_SPOOLER --> COMPLETED: Spooler / owner confirms
    AWAITING_RECONCILIATION --> COMPLETED: Owner CONFIRM_PRINTED -> immediate R2 purge
```

---

## 3. Detailed Flow-by-Flow Audit

### Flow 1: Installation and Startup
- **Current Implementation & Actual Behavior:**
  - `desktop-agent/package.json` defines `version: "1.4.2"`, `appId: "app.easytoprint.agent"`, `productName: "EasyToPrint"`, `artifactName: "EasyToPrint-Setup-${version}.exe"`, `asar: true`, and `asarUnpack` for `@napi-rs`, `pdfjs-dist`, and native binaries (`*.{node,dll,exe}`).
  - `src/main/main.ts` enforces single-instance via `app.requestSingleInstanceLock()`, focusing the existing window on `second-instance`. Sets Windows `app.setName('EasyToPrint')`, `app.setAppUserModelId('app.easytoprint.agent')`, and auto-launch via `setLoginItemSettings({ openAtLogin })`.
  - `LocalDataVault.ts` migrates legacy userData directories (`Print Agent`, `EasyToPrint Agent`, `PrintFlow Agent`, etc.) and encrypts `authToken` using Electron `safeStorage` (`encryptedToken`), stripping plaintext `authToken` from disk and deriving `hasStoredCredentials`.
  - `App.tsx` gates startup behind `StartupLoaderScreen` and `OfflineBlockingScreen` using `ConnectivityService` against `https://api.easytoprint.app/api/health`, distinguishing internet outage from backend unavailability.
- **Step-by-Step Flow:**
  1. Windows NSIS installer extracts packaged Electron `1.4.2` app.
  2. `main.ts` acquires single-instance lock -> initializes `LocalDataVault` & `CrashRecoveryManager` -> initializes `ConnectivityService` & `PrintAgentService`.
  3. Renderer loads `theme-init.js` (preventing FOUC) and checks `configured = Boolean(config.agentId && config.hasStoredCredentials && status not in ['DISCONNECTED','REVOKED','UNAUTHORIZED'])`.
  4. If offline/backend down, displays `OfflineBlockingScreen` and auto-recovers on connectivity restoration.
- **Relevant Files & Symbols:** `desktop-agent/package.json`, `desktop-agent/src/main/main.ts`, `desktop-agent/src/main/storage/LocalDataVault.ts`, `desktop-agent/src/main/connectivity/ConnectivityService.ts`, `desktop-agent/src/renderer/App.tsx`.
- **Status:** **FAIL** (due to stale packaged `.exe` artifact; code itself is **PASS**).
- **Identified Bugs & Root Causes:**
  1. **Stale Local Installer (`CRITICAL`):** `desktop-agent/release/EasyToPrint-Setup-1.4.2.exe` (`106,253,977` bytes) has `LastWriteTime: 23-12-2026 11:15:16` from commit `81c0d54`, predating commit `50a82bd` (18 `desktop-agent` files including `ConnectivityService.ts`, `agentDomainConfig.ts`, `JobQueueManager.ts`, `CrashRecoveryManager.ts`, and theme fixes).
  2. **Vite `<script src="./theme-init.js">` Warning (`LOW`):** `vite build` emits `<script src="./theme-init.js"> in "/index.html" can't be bundled without type="module" attribute`. Ensure `theme-init.js` is copied to `dist/renderer/` in packaged ASAR (needs manual verification in packaged build).
- **Severity:** **CRITICAL** (stale installer).
- **Recommended Fix:** Run `npm run build:win` in `desktop-agent/` from `HEAD`, verify `theme-init.js` presence in `dist/renderer/`, and test fresh install + upgrade on Windows 10/11.
- **Affected Layers:** `desktop-agent`.

---

### Flow 2: Agent Authentication
- **Current Implementation & Actual Behavior:**
  - Shop owners generate/regenerate tokens from `ShopPrintAgent.tsx` (`lib/store.tsx` `regenerateAgentToken` via `authenticatedFetch` with `credentials: 'include'`, `Authorization: Bearer`, `X-CSRF-Token`).
  - Backend `POST /api/agent/:agentId/rotate-token` (`/api/agent/token`, `/api/agent/rotate-token`) calls `issuePrintAgentToken` inside a PostgreSQL transaction, atomically revoking prior tokens and active devices (`TOKEN_REGENERATED`).
  - Desktop agent `ApiClient.ts` enforces HTTPS (HTTP allowed only on `localhost`/`127.0.0.1`/`[::1]`) and posts to `POST /api/agent/pair` with trimmed `shopId`, `token`, `agentId`, and `deviceName`.
  - Backend `pairPrintAgent()` verifies `token_hash` with `crypto.timingSafeEqual`, atomically revokes prior active devices (`REPLACED_BY_NEW_DEVICE`), and persists the active device in `print_agent_devices`.
  - `LoginScreen.tsx` distinguishes `401`/`403` invalid/revoked credentials from network failures and `500`/`502`/`503` server/database errors.
- **Step-by-Step Flow:**
  1. Owner regenerates token -> DB revokes old token & sessions -> returns full unmasked `visibleToken`.
  2. Owner pastes `shopId` + token into `LoginScreen.tsx` -> `PrintAgentService.pairDevice()` calls `POST /api/agent/pair`.
  3. Backend validates `token_hash`, performs atomic handover, and returns `{ success: true, shopId }`.
  4. Agent encrypts token via `SafeStorageVault`, fetches `getPrinterEntitlements()`, starts 4s heartbeat, 20s printer scan, and job polling.
- **Relevant Files & Symbols:** `frontend/src/components/shop/ShopPrintAgent.tsx`, `frontend/src/lib/store.tsx` (`regenerateAgentToken`), `backend/src/app.ts` (`/api/agent/pair`, `/api/agent/rotate-token`), `backend/src/database/paymentStorage.ts` (`issuePrintAgentToken`, `pairPrintAgent`, `authenticatePrintAgent`), `desktop-agent/src/main/api/ApiClient.ts`, `desktop-agent/src/renderer/components/LoginScreen.tsx`.
- **Status:** **PASS** (verified by `backend/tests/agent-token-auth.test.ts` 3/3 passing; live Supabase + `api.easytoprint.app` end-to-end test **MANUAL TEST REQUIRED**).
- **Identified Bugs & Root Causes:**
  1. **Unverified Release Binary URL (`HIGH`):** `ShopPrintAgent.tsx` line 26 hardcodes `WINDOWS_AGENT_DOWNLOAD_URL = 'https://github.com/Viraj-Gohil/easytoprint-releases/releases/download/v1.4.2/print-agent-Setup-1.4.2.exe'`. Note filename mismatch (`print-agent-Setup-1.4.2.exe` vs local `EasyToPrint-Setup-1.4.2.exe`) and risk that the hosted release lacks commit `50a82bd`.
- **Severity:** **HIGH** (distribution mismatch risk).
- **Recommended Fix:** Upload the newly built installer to `Viraj-Gohil/easytoprint-releases` under the exact expected asset name or update `WINDOWS_AGENT_DOWNLOAD_URL`.
- **Affected Layers:** `frontend`, `desktop-agent`.

---

### Flow 3: Web and Desktop Synchronization
- **Current Implementation & Actual Behavior:**
  - Desktop `PrintAgentService` sends `POST /api/agent/heartbeat` every `4000` ms.
  - Backend `getActivePrintAgentForShop()` queries `print_agent_devices` (`WHERE shop_id = ANY($1::text[]) AND is_revoked = false ORDER BY last_seen DESC NULLS LAST`) using a `15_000` ms (`15s`) heartbeat timeout.
  - Public shop availability (`GET /api/public/shops/:slug/agent-status`) uses `getShopAgentAvailability()`, which also queries `print_agent_devices` with `HEARTBEAT_TIMEOUT_MS = 15_000`.
  - Web dashboard polls `/api/agent/active-status` every `5000` ms (`ShopPrintAgent.tsx`), `/api/public/shops/:slug/agent-status` every `8000` ms (`ShopLayout.tsx`) and `10000` ms (`ShopDashboard.tsx`).
  - On web "Disconnect Agent", `POST /api/agent/disconnect` calls `disconnectPrintAgent()` (`REMOTE_DISCONNECT`). Within `<= 4s`, the desktop agent's next heartbeat receives `SESSION_REPLACED` / `authInvalid`, triggering `handleSessionReplaced()`: stops loops, marks active `PRINTING`/`DOWNLOADING` jobs `REQUIRES_ATTENTION`, clears `authToken`, preserves device/printer settings, and transitions to `REVOKED` -> `LoginScreen`.
- **Step-by-Step Flow:**
  1. Agent sends heartbeat every 4s with `deviceName`, metrics, and `x-agent-token`.
  2. Backend updates `last_seen` and returns `200 OK` (or `401/403 SESSION_REPLACED` if revoked/replaced).
  3. Web dashboard polls `/api/agent/active-status` every 5s and renders authoritative `displayDeviceName`, online/offline badge, and printer counts.
- **Relevant Files & Symbols:** `desktop-agent/src/main/agent/PrintAgentService.ts` (`triggerHeartbeat`, `handleSessionReplaced`), `backend/src/database/paymentStorage.ts` (`getActivePrintAgentForShop`, `getShopAgentAvailability`, `disconnectPrintAgent`), `frontend/src/components/shop/ShopPrintAgent.tsx`, `frontend/src/components/shop/ShopLayout.tsx`, `frontend/src/components/shop/ShopDashboard.tsx`.
- **Status:** **PASS** (code & mocked tests pass; live multi-tab + real network latency **MANUAL TEST REQUIRED**).
- **Identified Bugs & Root Causes:** None found in current `HEAD` (`a062797` resolved hostname/printer-count/status sync).
- **Severity:** **LOW** (only live production verification pending).
- **Recommended Fix:** Verify in live production after deploying `a062797` to AWS Lightsail and Cloudflare Workers.
- **Affected Layers:** None (verification only).

---

### Flow 4: Printer Management
- **Current Implementation & Actual Behavior:**
  - `WindowsPrinterManager.ts` executes `powershell.exe -NoProfile -NonInteractive` against WMI `Win32_Printer`.
  - `classifyWin32PrinterStatus()` maps `WorkOffline`, `PrinterStatus`, and `DetectedErrorState` into `READY`, `PRINTING`, `BUSY`, `OFFLINE`, `ERROR`, or `UNKNOWN` (treating unknown idle WMI states as `isOnline: true` so compatible host-based printers aren't falsely blocked).
  - `PrintAgentService.rescanPrinters()` runs every `20_000` ms, filters virtual printers (`PrintSettingsAdapter.isVirtualPrinter`), fetches plan entitlements, auto-registers the preferred online physical printer if `registeredNames` is empty, and syncs deltas via `POST /api/agent/printers/sync`.
  - `PrinterCapabilityDetector` disables simulated capabilities when `NODE_ENV=production` (verified in `productionAudit.test.ts` test #13).
- **Step-by-Step Flow:**
  1. 20s interval (or manual scan) -> `WindowsPrinterManager` queries `Win32_Printer`.
  2. Virtual printers (PDF/XPS/OneNote/Fax) are filtered out.
  3. Physical printer list & capabilities are compared against registered printers and synced to backend `/api/agent/printers/sync`.
- **Relevant Files & Symbols:** `desktop-agent/src/main/printer/WindowsPrinterManager.ts` (`classifyWin32PrinterStatus`), `desktop-agent/src/main/agent/PrintAgentService.ts` (`rescanPrinters`), `backend/src/app.ts` (`/api/agent/printers/sync`, `/api/agent/printers/register`).
- **Status:** **PARTIAL / MANUAL TEST REQUIRED** (WMI classification & capability detector tested via `productionAudit.test.ts`, physical USB unplug/replug and multi-printer routing require Windows hardware testing).
- **Identified Bugs & Root Causes:** None observed in code; physical Windows hardware matrix (USB sleep, spooler pause, host-based drivers like HP LaserJet P1007) cannot be verified without hardware.
- **Severity:** **MEDIUM** (hardware verification gap).
- **Recommended Fix:** Run manual hardware test matrix (plug/unplug USB printer, verify 20s rescan delta and dashboard update).
- **Affected Layers:** `desktop-agent`.

---

### Flow 5: Complete Print Job Lifecycle
- **Current Implementation & Actual Behavior:**
  - Customer payment confirmation via Razorpay creates/activates a `QUEUED` job with 24h retention notice.
  - `PrintAgentService` polls `GET /api/agent/jobs` every `pollIntervalMs || 5000` (min `3000` ms, exponential backoff to `60_000` ms).
  - `JobQueueManager` enforces:
    - Duplicate-print guard (`inFlightJobIds` + `spoolSubmittedAt`).
    - Physical device lock (`physicalDeviceProcessing` keyed by `HW:<driver>:<port>`), ensuring sequential printing per physical hardware even across Windows printer aliases.
    - Atomic backend claim via `POST /api/agent/jobs/:id/claim` (`409`/`404` cancels stale local `QUEUED` jobs).
    - `maxConcurrentDownloads = 3`.
  - `ApiClient.downloadDocument()` requests a short-lived signed URL from `GET /api/agent/jobs/:id/download-url`, which enforces `agentCheck.valid`, shop isolation (`canonJobShop === canonAgentShop`), `paymentStatus === 'SUCCESS'`, `claimedBy === agentId`, and `< 24h` expiry (returning `410 DOCUMENT_EXPIRED_OR_DELETED` if expired/printed/deleted). Signed URL TTL is capped at 5 minutes and never exceeds remaining 24h expiry. Downloads stream to restricted temp files and verify SHA-256/size (with 1 retry on 400/403 and `/api/agent/jobs/:id/file` fallback).
  - After spooling (`PDFPrintEngine` / `EscPosAdapter` + `SpoolerMonitor`), `JobQueueManager.executeJobProcessing()` sets:
    - `COMPLETED` -> `OutboxManager` syncs to backend -> backend runs `purgeJobDocumentsImmediately()` and scrubs sensitive filenames while preserving payment/invoice records.
    - `SUBMITTED_TO_SPOOLER` or `AWAITING_RECONCILIATION` (host-based/unconfirmed spooler or post-spool error) -> prevents duplicate auto-reprint.
    - `FAILED` (`retrySafe: true`) -> pre-spool errors only, retryable only within 24h (`retryJob()` blocks `> 24h`).
  - `finally {}` in `executeJobProcessing()` immediately `unlinkSync`s all `tempFilePaths`.
  - `OutboxManager` persists updates atomically (`status_outbox.json`), flushes every 3s in strict per-job FIFO, preserves critical `400`/`404`/`409` failures in `status_outbox_unresolved.json`, and keeps `503` retries.
- **Step-by-Step Flow:** See Sequence Diagram 2.2 and State Machine 2.4 above.
- **Relevant Files & Symbols:** `desktop-agent/src/main/queue/JobQueueManager.ts` (`executeJobProcessing`, `retryJob`), `desktop-agent/src/main/storage/OutboxManager.ts`, `desktop-agent/src/main/api/ApiClient.ts` (`downloadDocument`), `backend/src/app.ts` (`/api/agent/jobs`, `/api/agent/jobs/:id/claim`, `/api/agent/jobs/:id/download-url`, `/api/agent/jobs/:id/status`), `backend/src/storage/privacyCleanupService.ts`.
- **Status:** **PASS** (code & unit/integration suites pass; real Razorpay + real Windows printer test **MANUAL TEST REQUIRED**).
- **Identified Bugs & Root Causes:** None observed in code.
- **Severity:** **LOW** (live E2E hardware test pending).
- **Recommended Fix:** Execute 1 live end-to-end paid print test + 1 host-based printer reconciliation test on Windows before public announcement.
- **Affected Layers:** None (verification only).

---

### Flow 6: Application Shutdown and Recovery
- **Current Implementation & Actual Behavior:**
  - `main.ts` handles window close (`X`) with `gracefulShutdownAndQuit()`:
    - Runs `agentService.prepareForAppShutdown()` under a `1.8s` timeout.
    - `prepareForAppShutdown()` calls `stop()` (marks in-flight `PRINTING`/`DOWNLOADING` jobs `REQUIRES_ATTENTION` to prevent duplicate reprints, stops heartbeat/printer/job intervals and `OutboxManager`), then calls `apiClient.notifyOffline(1500)` (`POST /api/agent/offline`) while preserving `authToken` and printer settings.
    - Closes window and calls `app.quit()`.
  - `will-quit` runs `shutdownBackgroundServices()` (unsubscribes connectivity listeners, stops connectivity, auto-update, agent service, outbox manager, destroys `tray`) and exits with `app.exit(0)`.
  - Note: `window:minimize-to-tray` IPC minimizes the window (`mainWindow?.minimize()`), rather than hiding to tray on close.
  - On startup, `CrashRecoveryManager` purges leftover `.part` files and expired temp documents (`productionAudit.test.ts` test #8), and `OutboxManager.loadFromDisk()` reloads pending `status_outbox.json` & `status_outbox_unresolved.json` items.
- **Step-by-Step Flow:**
  1. User clicks `X` -> `gracefulShutdownAndQuit()` -> active jobs marked `REQUIRES_ATTENTION` -> timers stopped -> `POST /api/agent/offline` (<= 1.5s) -> `tray.destroy()` -> `app.exit(0)`.
  2. Unexpected crash -> backend marks agent offline after `15_000` ms heartbeat timeout -> next launch cleans `.part`/expired files and flushes `OutboxManager`.
- **Relevant Files & Symbols:** `desktop-agent/src/main/main.ts` (`gracefulShutdownAndQuit`, `shutdownBackgroundServices`), `desktop-agent/src/main/agent/PrintAgentService.ts` (`prepareForAppShutdown`, `stop`), `desktop-agent/src/main/storage/OutboxManager.ts`, `desktop-agent/src/main/storage/CrashRecoveryManager.ts`.
- **Status:** **PASS (Code) / MANUAL TEST REQUIRED (Windows Task Manager & Spooler crash test)**.
- **Identified Bugs & Root Causes:** None observed in code; Task Manager verification of 0 lingering `EasyToPrint.exe` processes after exit requires manual Windows runtime check.
- **Severity:** **LOW**.
- **Recommended Fix:** Verify in Windows Task Manager after clicking `X` and after a forced `taskkill` recovery.
- **Affected Layers:** `desktop-agent`.

---

### Flow 7: Security and Production Readiness
- **Current Implementation & Actual Behavior:**
  - All agent endpoints authenticate via `x-agent-id` + `x-agent-token` checked in `authenticatePrintAgent()` using hashed tokens and `crypto.timingSafeEqual`.
  - Shop isolation is enforced across job listing, claiming, `/download-url`, `/file`, and status updates (`canonJobShop === canonAgentShop`, plus `assertShopOwnsObjectKey` on R2).
  - Plaintext `authToken` is stripped from disk in `LocalDataVault` and stored encrypted via Electron `safeStorage`.
  - `ApiClient` enforces HTTPS for non-localhost endpoints; `agentDomainConfig.ts` normalizes legacy URLs to `https://api.easytoprint.app` (verified in `productionAudit.test.ts` test #16).
  - Backend logging uses `deepRedact` and sanitized context; privacy cleanup tests verify signed URL clamping (<= 5 min), 24h hard expiry, backup bucket isolation, and filename scrubbing.
- **Relevant Files & Symbols:** `backend/src/database/paymentStorage.ts` (`authenticatePrintAgent`), `backend/src/app.ts`, `desktop-agent/src/main/storage/LocalDataVault.ts`, `desktop-agent/src/main/api/ApiClient.ts`, `backend/tests/security-audit.test.ts`, `backend/tests/privacy-document-security.test.ts`.
- **Status:** **PASS (Local Tests) / UNVERIFIED IN LIVE PROD (Supabase RLS & AWS `.env`)**.
- **Identified Bugs & Root Causes:**
  1. **Production Runtime Unverified (`MEDIUM`):** Live AWS Lightsail `.env`, PM2 running commit, Cloudflare Worker deployed bundle, and live Supabase table schemas/constraints were not inspected in this local read-only audit.
- **Severity:** **MEDIUM**.
- **Recommended Fix:** Confirm AWS PM2 and Cloudflare Workers are deployed from `a062797` and verify `GET https://api.easytoprint.app/api/health`.
- **Affected Layers:** `backend`, `frontend`, `database`.

---

### Flow 8: Git and Deployment Status
- **Current Implementation & Actual Behavior:**
  - `git status --short` is **clean** (zero staged, unstaged, or untracked changes).
  - Recent commits on `main`:
    - `a062797` — `fix(agent): authoritative status, printer count, hostname sync, and pair trim` (touches `backend/` and `frontend/`)
    - `50a82bd` — Connectivity detection, 24h spool cleanup, theme system (`18` `desktop-agent` files)
    - `81c0d54` — Earlier baseline when `desktop-agent/release/EasyToPrint-Setup-1.4.2.exe` (`23-12-2026 11:15:16`) was built.
- **Status:** **FAIL (Release Artifact Stale)**.
- **Identified Bugs & Root Causes:**
  1. **Installer Out of Sync (`CRITICAL`):** `desktop-agent/release/EasyToPrint-Setup-1.4.2.exe` does **not** contain `50a82bd`, and `ShopPrintAgent.tsx` references `print-agent-Setup-1.4.2.exe` on `Viraj-Gohil/easytoprint-releases`.
  2. **Deployed Prod Sync (`MANUAL TEST REQUIRED`):** Cannot verify from local disk alone whether AWS Lightsail PM2 and Cloudflare Workers are currently running `a062797`.
- **Severity:** **CRITICAL**.
- **Recommended Fix:** Rebuild Windows installer from `HEAD`, publish to GitHub Releases matching `ShopPrintAgent.tsx`, and verify AWS + Cloudflare deployment commit matches `a062797`.
- **Affected Layers:** `desktop-agent`, `frontend`, `backend`.

---

## 4. Verification Results (Executed 2026-12-27)

All checks below were executed directly against the clean `HEAD` (`a062797`) workspace:

| Workspace | Command | Result | Details |
|---|---|---|---|
| `backend` | `npm run typecheck` (`tsc --noEmit`) | **PASS** | Exit code `0` |
| `backend` | `npm test` (`api-response-parser`, `r2-storage`, `security-audit`, `ssrf-protection`, `logging-redaction`) | **PASS** | Exit code `0` (all suites passed; DB-optional warnings logged because local `.env` has no `DATABASE_URL`) |
| `backend` | `npx tsx --test tests/agent-token-auth.test.ts` | **PASS** | `3/3` tests passed, `0` failed, `0` skipped |
| `backend` | `npx tsx --test tests/privacy-document-security.test.ts` | **PASS** | `5/5` tests passed, `0` failed, `0` skipped |
| `backend` | `npm run build` (`esbuild`) | **PASS** | Exit code `0` (`dist/server.js 1.2mb`) |
| `frontend` | `npm run typecheck` (`tsc --noEmit`) | **PASS** | Exit code `0` |
| `frontend` | `npm run build` (`vite build` + `prerender-seo-routes.ts`) | **PASS** | Exit code `0` |
| `desktop-agent` | `npm run typecheck` | **PASS** | Exit code `0` |
| `desktop-agent` | `npx tsx --test tests/productionAudit.test.ts` | **PASS** | `16/16` tests passed, `0` failed, `0` skipped |
| `desktop-agent` | `npm run build` (`build:icons` + `build:renderer` + `build:main`) | **PASS** | Exit code `0` (warning: `<script src="./theme-init.js">` not bundled by Vite) |

---

## 5. Prioritized Launch-Blocking Issues

1. **[CRITICAL] Stale Windows Installer (`EasyToPrint-Setup-1.4.2.exe`) & Release Asset Mismatch (`print-agent-Setup-1.4.2.exe`)**
   - **Impact:** Customers/shop owners downloading the installer receive `81c0d54` without `50a82bd` connectivity, 24h cleanup, and theme fixes.
   - **Fix:** Rebuild `desktop-agent` Windows installer (`npm run build:win`), verify `theme-init.js` in packaged output, and upload to `Viraj-Gohil/easytoprint-releases` (aligning asset filename with `ShopPrintAgent.tsx`).
2. **[HIGH] Live Production Deployment & Runtime Parity Unverified**
   - **Impact:** If AWS Lightsail (`easytoprint-backend`) or Cloudflare Workers (`easytoprint.app`) are behind `a062797`, live agent auth, hostname sync, or printer counts will diverge from audited code.
   - **Fix:** Confirm/deploy `a062797` to AWS Lightsail and Cloudflare Workers, then verify `https://api.easytoprint.app/api/health`.
3. **[MEDIUM] Manual Windows Hardware & E2E Smoke Tests Pending**
   - **Impact:** Physical WMI printer unplug/replug, Windows Print Spooler behavior (especially USB/host-based printers), and Task Manager clean-exit verification cannot be covered by mocked unit tests.
   - **Fix:** Run a 5-step manual Windows smoke test (Install -> Pair -> Paid Print -> Remote Disconnect -> Close `X` + Task Manager check).

---

## 6. Final Production Readiness Assessment

- **Codebase Quality & Architecture:** **Ready.** All typechecks, production builds, and 24/24 targeted agent-auth, privacy-security, and desktop-agent audit tests pass on `HEAD` (`a062797`), with a clean Git working tree.
- **Distribution & Operations:** **Not yet ready until Blocker #1 (Windows installer rebuild & release upload) and Blocker #2/#3 (production parity + 1 physical Windows E2E smoke test) are completed.**

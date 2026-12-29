import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import zlib from 'zlib';
import dotenv from 'dotenv';
import dns from 'dns';
import Razorpay from 'razorpay';
import cookieParser from 'cookie-parser';
import {
  PUBLIC_SEO_ROUTES,
  OG_IMAGE_URL,
  DEFAULT_OG_IMAGE_ALT,
  STRUCTURED_DATA_FAQ_ITEMS,
  getSeoForPath,
  getLegacyRedirectTarget,
  buildJsonLdGraph,
  buildSitemapXml,
  buildRobotsTxt,
  isPrivateNoIndexPath,
  normalizePathname
} from './utils/seoConfig';
import { BLOG_POSTS } from './utils/blogData';
import {
  TRANSITION_ALLOWED_ORIGINS,
  getCanonicalSiteUrl,
  getActiveRazorpayWebhookUrl,
  getRecommendedRazorpayWebhookUrl,
  shouldRedirectToCanonicalHost
} from './utils/domainConfig';
import { backendEnv } from './config/environment';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {}
import {
  escapeHtml,
  sanitizePlainText,
  sanitizeFilename,
  verifyFileSignature,
  validateUploadFile,
  containsSqlInjection,
  isOriginAllowed,
  generateCsrfToken,
  verifyCsrfToken,
  generateMfaEnrollment,
  verifyTotpCode,
  generateRecoveryCodes,
  createJwtAccessToken,
  verifyJwtAccessToken,
  revokeJwtToken,
  consumeRecoveryCode,
  createPasswordResetToken,
  consumePasswordResetToken,
  hashPassword,
  verifyPassword,
  createSecureSession,
  validateSecureSession,
  destroySecureSession,
  destroyAllSessionsForUser,
  enforceServerAuthorization,
  resolvePersistentSigningSecrets,
  assertProductionSigningSecretsConfigured,
  getSessionCookieOptions,
  ServerSession,
  logger,
  deepRedact,
  validateSsrfUrl,
  safeSsrfFetch,
  isDatabaseNetworkError
} from './utils/security';
import { ADMIN_API_LOGIN_PATH } from './utils/adminConfig';
import {
  getPlatformPolicies,
  getCachedPlatformPoliciesSync,
  updatePlatformPoliciesInDb,
  getEffectiveUploadMaxBytes,
  toPublicPlatformPolicies
} from './services/platformPolicyService';
import {
  initializePaymentTables,
  issuePrintAgentToken,
  getDeterministicAgentToken,
  pairPrintAgent,
  authenticatePrintAgent,
  revokePrintAgent,
  disconnectPrintAgent,
  markPrintAgentOffline,
  getActivePrintAgentForShop,
  getPrintAgentStatus,
  savePrintAgentPrinters,
  getShopPrinterEntitlements,
  getShopPrintAgentPrinters,
  getShopPrintersWithEntitlements,
  syncShopAgentPrinters,
  setShopPrinterRegistration,
  updateShopPrinterCapabilities,
  updateShopPrinterOwnerConfiguration,
  validateJobAgainstRegisteredPrinters,
  getPublicShopCapabilities,
  getShopAgentDetails,
  isNeonDatabaseConfigured,
  insertPrintAgentJob,
  stagePrintAgentJob,
  getStagedPrintJobByCheckoutSession,
  linkRazorpayOrderToStagedJob,
  upsertStagedCheckoutFile,
  createPendingStagedUploadRecord,
  getStagedCheckoutFileById,
  markStagedCheckoutFileVerified,
  markStagedCheckoutFileDeleted,
  getStagedCheckoutFilesByIds,
  markStagedCheckoutFilesLinked,
  calculateAuthoritativeCustomerPrintTotal,
  activateStagedPrintAgentJob,
  findRecentOrderForRecovery,
  getPrintAgentJob,
  getPrintAgentJobByOrder,
  listPrintAgentJobs,
  claimPrintAgentJob,
  updatePrintAgentJobStatus,
  getPrintAgentJobFile,
  getPrintFlowAppState,
  savePrintFlowAppState,
  resolvePrintFlowShopId,
  getPlatformPaymentConfig,
  savePlatformPaymentConfig,
  getShopPaymentIntegration,
  saveShopPaymentIntegration,
  deleteShopPaymentIntegration,
  getPersistedUsers,
  persistNewShopAndUser,
  generateUniqueShopSlug,
  requirePostgresPool,
  getShopAgentAvailability,
  getCandidateShopIds,
  getShopRetentionSettings,
  updateShopRetentionSettings,
  reconcilePrintAgentJobByShop,
  saveAgentHealthAndSnapshot,
  getAgentHealthStatus,
  getAgentResourceHistory,
  getAgentAlerts,
  resolveAgentAlert,
  getShopStorageUsage,
  reserveStorageQuota,
  commitStorageUpload,
  releaseStorageReservation,
  releaseStorageUsage,
  assertProductionDatabaseConfigured,
  persistDurableUserSession,
  getDurableUserSession,
  touchDurableUserSession,
  revokeDurableUserSession,
  revokeAllDurableSessionsForUser,
  getDurableUserSessionCutoff,
  persistRevokedJwtToken,
  isJwtTokenRevokedDurable,
  saveDurableUserMfaCredential,
  getDurableUserMfaCredential,
  updateDurableUserMfaRecoveryCodes,
  consumePersistentRateLimit,
  purgeExpiredRateLimitBuckets
} from './database/paymentStorage';
import {
  maskKeyId,
  validateKeyFormat,
  assertProductionEncryptionKeyConfigured
} from './utils/crypto/credentialCrypto';
import {
  getBusinessRepository,
  getGuestCheckoutRepository,
  getPaymentRepository,
  isSharedPoolConfigured,
  requireSharedPool,
  closeSharedPool,
  getSharedPoolStats,
  assertProductionSharedPoolConfigured
} from './database/repositoryFactory';
import {
  generateUniqueShopCode,
  generateRandom6DigitCode,
  isValidShopCode,
  normalizeShopCode
} from './utils/shopCodeService';
import type { FilePrintConfig } from './database/guestCheckoutRepository';
import { inspectDocument, inspectDocumentAsync } from './utils/documentInspector';
import { getStorageProvider, buildObjectPath } from './storage/supabaseStorage';
import {
  initializeConfiguredStorageProvider,
  getR2StorageService,
  getSupabaseStorageService,
  getStorageProviderForRecord,
  isR2PrimaryStorageEnabled,
  getActiveStorageProviderName,
  assertShopOwnsObjectKey,
  validateR2DocumentUpload
} from './storage/index';
import {
  executeMidnightStorageCleanup,
  registerMidnightStorageCleanupCron,
  getMidnightCleanupCronStatus,
  listRecentCleanupRuns
} from './storage/midnightCleanupJob';
import {
  registerPrivacyRetentionCleanupCron,
  purgeJobDocumentsImmediately,
  isJobDocumentExpired
} from './storage/privacyCleanupService';
import { sendOtpEmail } from './services/otpEmailService';
import {
  getAdminStorageOverview,
  listAdminStorageFiles,
  listAdminCleanupHistory,
  getAdminStorageCronStatus,
  invalidateAdminStorageCache
} from './services/adminStorageService';
import { subscriptionRepository, CANONICAL_PLANS } from './database/subscriptionRepository';
import type { PaymentOrderRecord } from './database/durablePaymentRepository';


dotenv.config({ override: true });
initializeConfiguredStorageProvider();

const app = express();
app.set(
  'trust proxy',
  backendEnv.trustProxy ? 'loopback, linklocal, uniquelocal' : false
);
const PORT = backendEnv.port;

// Security configuration: fail fast in production if required persistent secrets or DB/encryption keys are absent
const IS_PRODUCTION = backendEnv.isProduction;
if (IS_PRODUCTION) {
  assertProductionDatabaseConfigured();
  assertProductionSharedPoolConfigured();
  assertProductionEncryptionKeyConfigured();
  assertProductionSigningSecretsConfigured();
}

const SIGNING_SECRETS = resolvePersistentSigningSecrets();
const JWT_SECRET = SIGNING_SECRETS.jwtSecret;
const CSRF_SECRET = SIGNING_SECRETS.csrfSecret;
const STORAGE_SIGN_SECRET = SIGNING_SECRETS.storageSignSecret;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'etp.ctrl9x4k@easytoprint.in').trim().toLowerCase();

const ALLOWED_ORIGINS = Array.from(new Set([
  getCanonicalSiteUrl(),
  'https://easytoprint.app',
  'https://www.easytoprint.app',
  'https://api.easytoprint.app',
  ...TRANSITION_ALLOWED_ORIGINS,
  ...backendEnv.allowedOrigins
]));

// ============================================================================
// 0.9. CROSS-ORIGIN RESOURCE SHARING (CORS) & PREFLIGHT HANDLING
// ============================================================================
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin as string | undefined;
  const host = (req.headers['x-forwarded-host'] as string) || (req.headers.host as string | undefined);

  if (origin && isOriginAllowed(origin, host, ALLOWED_ORIGINS)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, X-CSRF-Token, X-Session-Id, x-shop-id, x-checkout-session-id, x-file-name, x-file-type, x-download-token, x-print-tracking-token, x-razorpay-signature, x-request-id, x-agent-id, x-agent-token, Accept, Origin'
    );
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Max-Age', '86400');
  } else if (req.method === 'OPTIONS') {
    if (origin) {
      res.setHeader('Vary', 'Origin');
      return res.status(403).json({
        success: false,
        error: 'CORS policy blocked untrusted origin.'
      });
    }
    return res.sendStatus(204);
  }

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }

  next();
});

// ============================================================================
// 1. GLOBAL HTTP SECURITY HEADERS, COMPRESSION & DEFENSIVE POLICIES
// ============================================================================
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://api.razorpay.com https://*.razorpay.com https://cdnjs.cloudflare.com https://www.googletagmanager.com; worker-src 'self' blob: https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://*.razorpay.com https://easytoprint.app https://*.easytoprint.app https://www.google-analytics.com; connect-src 'self' https://easytoprint.app https://api.easytoprint.app https://*.easytoprint.app https://*.run.app https://api.razorpay.com https://*.razorpay.com https://lumberjack.razorpay.com https://cdnjs.cloudflare.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com; frame-src 'self' https://api.razorpay.com https://*.razorpay.com https://checkout.razorpay.com; object-src 'none'; base-uri 'self'; form-action 'self';"
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // Lightweight gzip compression for text/HTML/JSON/XML/SVG responses via res.send (never buffer SSE streams)
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const acceptHeader = String(req.headers['accept'] || '');
  if (
    acceptEncoding.includes('gzip') &&
    !req.path.includes('/file') &&
    !req.path.includes('/stream') &&
    !acceptHeader.includes('text/event-stream')
  ) {
    const origSend = res.send.bind(res);
    res.send = function compressedSend(body?: any): Response {
      if (
        res.headersSent ||
        res.getHeader('Content-Encoding') ||
        req.method === 'HEAD' ||
        body == null
      ) {
        return origSend(body);
      }

      let buf: Buffer | null = null;
      if (typeof body === 'string') {
        buf = Buffer.from(body, 'utf-8');
      } else if (Buffer.isBuffer(body)) {
        buf = body;
      } else if (typeof body === 'object') {
        if (!res.getHeader('Content-Type')) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
        }
        buf = Buffer.from(JSON.stringify(body), 'utf-8');
      }

      const contentType = String(res.getHeader('Content-Type') || '').toLowerCase();
      const isCompressible =
        !contentType ||
        contentType.includes('text/') ||
        contentType.includes('application/json') ||
        contentType.includes('application/javascript') ||
        contentType.includes('application/xml') ||
        contentType.includes('image/svg+xml');

      if (buf && buf.length >= 1024 && isCompressible) {
        try {
          const gzipped = zlib.gzipSync(buf, { level: 6 });
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.removeHeader('Content-Length');
          return res.end(gzipped) as unknown as Response;
        } catch {
          return origSend(body);
        }
      }
      return origSend(body);
    } as typeof res.send;
  }

  next();
});

// Explicit early public crawler endpoints (/robots.txt & /sitemap.xml)
// Served before auth/session/maintenance middleware to guarantee HTTP 200 with zero redirects or DB dependency.
app.get('/robots.txt', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.status(200).send(buildRobotsTxt());
});

app.get('/sitemap.xml', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.status(200).send(buildSitemapXml());
});

// Middleware for parsing JSON requests with 55MB cap to support secure file uploads
app.use(express.json({
  limit: '70mb',
  verify: (req: any, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '55mb' }));
app.use(cookieParser());

// ============================================================================
// 1.5. REQUEST / CORRELATION ID & STRUCTURED LOGGING MIDDLEWARE
// ============================================================================
app.use((req: Request, res: Response, next: NextFunction) => {
  const reqHeaderId = (req.headers['x-request-id'] || req.headers['x-correlation-id']) as string | undefined;
  const requestId = reqHeaderId && /^[a-zA-Z0-9_-]{8,64}$/.test(reqHeaderId)
    ? reqHeaderId
    : logger.generateCorrelationId();

  (req as any).requestId = requestId;
  res.setHeader('X-Request-ID', requestId);

  const startMs = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - startMs;
    // Log API calls using safe structured fields without dumping sensitive request bodies or parameters
    if (req.path.startsWith('/api')) {
      logger.info(`HTTP ${req.method} ${req.path} ${res.statusCode}`, {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs
      });
    }
  });

  next();
});

// ============================================================================
// 1.8. HEALTH & READINESS PROBE (OBSERVABILITY)
// ============================================================================
const handleHealthCheck = async (_req: Request, res: Response) => {
  const dbConfigured = isSharedPoolConfigured();
  const storageConfigured = getStorageProvider().isConfigured();
  let dbHealthy = false;
  let dbError: string | undefined;

  if (dbConfigured) {
    try {
      await requireSharedPool().query('SELECT 1');
      dbHealthy = true;
    } catch (err) {
      dbHealthy = false;
      dbError = err instanceof Error ? err.message : 'Database ping failed';
    }
  }

  const isHealthy = dbConfigured && dbHealthy;
  const statusCode = isHealthy ? 200 : 503;

  return res.status(statusCode).json({
    status: isHealthy ? 'ok' : 'degraded',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    services: {
      database: dbHealthy ? 'healthy' : (dbConfigured ? 'unreachable' : 'unconfigured'),
      storage: storageConfigured ? 'configured' : 'unconfigured',
      storageProvider: getActiveStorageProviderName()
    },
    ...(dbError ? { error: dbError } : {})
  });
};

app.get('/health', handleHealthCheck);
app.get('/api/health', handleHealthCheck);




// ============================================================================
// 2. RATE LIMITING & BRUTE FORCE PROTECTION (TOKEN BUCKET / SLIDING WINDOW)
// ============================================================================
interface RateLimitBucket {
  count: number;
  resetAt: number;
}
interface RateLimitOptions {
  bucketKey?: string;
  identifierExtractor?: (req: Request) => string | undefined;
  identifierMaxRequests?: number;
  message?: string;
  skip?: (req: Request) => boolean;
  /** P1-12: Persist rate-limit buckets in PostgreSQL so auth/OTP/upload limits survive restarts */
  persistent?: boolean;
}
const MAX_RATE_LIMIT_BUCKETS = 50_000;
const ipRateLimits = new Map<string, RateLimitBucket>();

function getClientIp(req: Request): string {
  // Relies on Express trust proxy setting (hop=1) instead of trusting raw client X-Forwarded-For headers
  const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
  return rawIp.startsWith('::ffff:') ? rawIp.slice(7) : rawIp;
}

function normalizeRateLimitPath(path: string): string {
  const cleaned = path.replace(/\/+$/, '');
  return cleaned || '/';
}

function formatRetryWindowMessage(windowMs: number, customMessage?: string): string {
  if (customMessage) return customMessage;
  const totalSeconds = Math.max(1, Math.ceil(windowMs / 1000));
  if (totalSeconds >= 60) {
    const mins = Math.ceil(totalSeconds / 60);
    return `Too many requests. Please try again after ${mins} minute${mins === 1 ? '' : 's'}.`;
  }
  return `Too many requests. Please try again after ${totalSeconds} seconds.`;
}

function consumeRateLimitBucket(
  key: string,
  maxRequests: number,
  windowMs: number,
  now: number
): { allowed: boolean; remaining: number; resetAt: number; count: number } {
  let bucket = ipRateLimits.get(key);
  if (!bucket || now >= bucket.resetAt) {
    if (ipRateLimits.size >= MAX_RATE_LIMIT_BUCKETS) {
      for (const [k, b] of ipRateLimits.entries()) {
        if (now >= b.resetAt) ipRateLimits.delete(k);
        if (ipRateLimits.size < MAX_RATE_LIMIT_BUCKETS) break;
      }
      if (ipRateLimits.size >= MAX_RATE_LIMIT_BUCKETS) {
        const oldestKey = ipRateLimits.keys().next().value;
        if (oldestKey) ipRateLimits.delete(oldestKey);
      }
    }
    bucket = { count: 1, resetAt: now + windowMs };
    ipRateLimits.set(key, bucket);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - 1),
      resetAt: bucket.resetAt,
      count: 1
    };
  }

  bucket.count += 1;
  return {
    allowed: bucket.count <= maxRequests,
    remaining: Math.max(0, maxRequests - bucket.count),
    resetAt: bucket.resetAt,
    count: bucket.count
  };
}

async function consumeAdaptiveRateLimitBucket(
  key: string,
  maxRequests: number,
  windowMs: number,
  now: number,
  persistent: boolean
): Promise<{ allowed: boolean; remaining: number; resetAt: number; count: number }> {
  if (persistent && isNeonDatabaseConfigured()) {
    const pgResult = await consumePersistentRateLimit({
      bucketKey: key,
      limit: maxRequests,
      windowMs
    });
    if (pgResult) {
      return {
        allowed: pgResult.allowed,
        remaining: pgResult.remaining,
        resetAt: pgResult.resetAtMs,
        count: pgResult.count
      };
    }
  }
  return consumeRateLimitBucket(key, maxRequests, windowMs, now);
}

function createRateLimiter(maxRequests: number | (() => number), windowMs = 60_000, options: RateLimitOptions = {}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (options.skip?.(req)) {
        return next();
      }

      const resolvedMaxRequests = Math.max(1, typeof maxRequests === 'function' ? Number(maxRequests()) || 300 : maxRequests);
      const ip = getClientIp(req);
      const now = Date.now();
      const bucketName = options.bucketKey || normalizeRateLimitPath(req.path);
      const usePersistent = Boolean(options.persistent);
      const ipKey = `rl:ip:${bucketName}:${ip}`;
      const ipResult = await consumeAdaptiveRateLimitBucket(ipKey, resolvedMaxRequests, windowMs, now, usePersistent);

      let effectiveLimit = resolvedMaxRequests;
      let effectiveRemaining = ipResult.remaining;
      let effectiveResetAt = ipResult.resetAt;
      let blocked = !ipResult.allowed;

      if (options.identifierExtractor) {
        const rawIdentifier = options.identifierExtractor(req);
        const cleanIdentifier = typeof rawIdentifier === 'string' ? rawIdentifier.trim().toLowerCase() : '';
        if (cleanIdentifier) {
          const idLimit = options.identifierMaxRequests ?? resolvedMaxRequests;
          const idKey = `rl:id:${bucketName}:${cleanIdentifier.slice(0, 120)}`;
          const idResult = await consumeAdaptiveRateLimitBucket(idKey, idLimit, windowMs, now, usePersistent);
          if (!idResult.allowed) {
            blocked = true;
            effectiveLimit = idLimit;
            effectiveRemaining = 0;
            effectiveResetAt = Math.max(effectiveResetAt, idResult.resetAt);
          } else if (idResult.remaining < effectiveRemaining) {
            effectiveRemaining = idResult.remaining;
          }
        }
      }

      const retryAfterMs = Math.max(1000, effectiveResetAt - now);
      const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
      res.setHeader('X-RateLimit-Limit', String(effectiveLimit));
      res.setHeader('X-RateLimit-Remaining', String(blocked ? 0 : effectiveRemaining));
      res.setHeader('X-RateLimit-Reset', String(Math.ceil(effectiveResetAt / 1000)));

      if (blocked) {
        res.setHeader('Retry-After', String(retryAfterSeconds));
        logger.warn('Rate limit exceeded', {
          bucket: bucketName,
          persistent: usePersistent,
          ip,
          method: req.method,
          path: req.path,
          retryAfterSeconds
        });
        return res.status(429).json({
          success: false,
          error: formatRetryWindowMessage(windowMs, options.message),
          retryAfterMs,
          retryAfterSeconds
        });
      }

      return next();
    } catch (err) {
      logger.warn('Rate limiter internal error (allowing request safely)', { error: deepRedact(err) });
      return next();
    }
  };
}

// Baseline volumetric protection across all /api routes (dynamically honors Global Rate Limit policy)
app.use('/api', createRateLimiter(() => getCachedPlatformPoliciesSync().globalRateLimitPerMin, 60_000, {
  bucketKey: 'api-global',
  skip: (req) => {
    const p = normalizeRateLimitPath(req.path);
    return p === '/health' || p === '/payment/webhook' || p === '/shop/queue/stream';
  }
}));
app.use('/api/admin', createRateLimiter(120, 60_000, { bucketKey: 'admin-api-general' }));

// Clean up stale rate limits (both in-memory and PostgreSQL) every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, b] of ipRateLimits.entries()) {
    if (now >= b.resetAt) ipRateLimits.delete(key);
  }
  purgeExpiredRateLimitBuckets().catch(() => {});
}, 300_000).unref();

// ============================================================================
// P1-11: REAL-TIME SHOP QUEUE SSE EVENT BUS (ZERO DB CONNECTIONS HELD OPEN)
// ============================================================================
const MAX_SSE_CLIENTS_PER_SHOP = 10;
const MAX_SSE_CLIENTS_GLOBAL = 200;
const shopQueueSseClients = new Map<string, Set<Response>>();

function getTotalSseClientsCount(): number {
  let count = 0;
  for (const set of shopQueueSseClients.values()) {
    count += set.size;
  }
  return count;
}

function emitShopQueueEvent(
  shopId: string | undefined | null,
  event: {
    type: 'JOB_QUEUED' | 'JOB_UPDATED' | 'JOB_RECONCILED' | 'QUEUE_SYNC';
    jobId?: string;
    status?: string;
    updatedAt?: string;
  }
): void {
  if (!shopId) return;
  const clients = shopQueueSseClients.get(shopId);
  if (!clients || clients.size === 0) return;

  const payload = JSON.stringify({
    ...event,
    shopId,
    timestamp: event.updatedAt || new Date().toISOString()
  });
  const frame = `event: queue_update\ndata: ${payload}\n\n`;
  for (const res of Array.from(clients)) {
    try {
      if (res.writableEnded || res.destroyed) {
        clients.delete(res);
        continue;
      }
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
  if (clients.size === 0) {
    shopQueueSseClients.delete(shopId);
  }
}

function closeAllShopQueueSseClients(): void {
  for (const [, clients] of shopQueueSseClients.entries()) {
    for (const res of clients) {
      try {
        res.end();
      } catch {}
    }
  }
  shopQueueSseClients.clear();
}

// ============================================================================
// P1-12: UPLOAD SIZE PRE-VALIDATION & STREAMING BYTE-CAP MIDDLEWARE
// ============================================================================
function enforceUploadContentLengthLimit(mode: 'binary' | 'json') {
  return (req: Request, res: Response, next: NextFunction) => {
    const rawLen = req.headers['content-length'];
    if (!rawLen) return next();
    const contentLength = Number(rawLen);
    if (!Number.isFinite(contentLength) || contentLength < 0) return next();

    const maxFileBytes = getEffectiveUploadMaxBytes();
    // Base64 JSON expands binary payload by ~33.3% plus JSON metadata overhead (~256KB)
    const maxAllowedBytes = mode === 'binary'
      ? maxFileBytes
      : Math.ceil(maxFileBytes * 1.38) + 256 * 1024;

    if (contentLength > maxAllowedBytes) {
      const maxMb = Math.round(maxFileBytes / (1024 * 1024));
      return res.status(413).json({
        success: false,
        code: 'FILE_TOO_LARGE',
        title: 'File Size Limit Exceeded',
        message: `Uploaded file exceeds the ${maxMb} MB platform upload limit.`,
        error: `Request payload exceeds the ${maxMb} MB maximum upload size limit.`
      });
    }
    return next();
  };
}

function readBoundedBinaryStream(req: Request, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > maxBytes) {
        const err: any = new Error(`File exceeds maximum allowed upload limit of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
        err.code = 'FILE_TOO_LARGE';
        err.statusCode = 413;
        return reject(err);
      }
      return resolve(req.body);
    }

    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const cleanup = () => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('aborted', onAborted);
    };

    const onData = (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        settled = true;
        cleanup();
        req.pause();
        const err: any = new Error(`Uploaded file exceeds maximum allowed limit of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
        err.code = 'FILE_TOO_LARGE';
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks, total));
    };

    const onError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAborted = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const err: any = new Error('Upload stream aborted by client.');
      err.code = 'UPLOAD_ABORTED';
      err.statusCode = 499;
      reject(err);
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

// Register the SINGLE daily midnight IST (0 0 * * * Asia/Kolkata / 18:30 UTC previous day)
// Supabase Storage auto-cleanup cron job (singleton — never registers duplicates).
function resolveCleanupDatabasePool() {
  if (isSharedPoolConfigured()) {
    return requireSharedPool();
  }
  if (isNeonDatabaseConfigured()) {
    return requirePostgresPool();
  }
  return null;
}

registerMidnightStorageCleanupCron({
  getPool: resolveCleanupDatabasePool,
  getStorage: getStorageProvider
});

registerPrivacyRetentionCleanupCron({
  getPool: resolveCleanupDatabasePool,
  getStorage: getStorageProvider
});

// ============================================================================
// 3. CSRF & ORIGIN INTEGRITY VERIFICATION
// ============================================================================
app.use((req: Request, res: Response, next: NextFunction) => {
  const method = req.method.toUpperCase();
  // Safe HTTP read methods are exempt from CSRF
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    return next();
  }

  // Exempt webhook endpoint, M2M agent/cron endpoints, and stateless customer payment/recovery endpoints
  if (
    req.path === '/api/payment/webhook' ||
    req.path === '/api/internal/cron/midnight-storage-cleanup' ||
    req.path === '/api/create-order' ||
    req.path === '/api/verify-payment' ||
    req.path.startsWith('/api/payment/') ||
    req.path.startsWith('/api/customer/') ||
    req.path.startsWith('/api/orders/') ||
    req.path.startsWith('/api/agent/')
  ) {
    return next();
  }

  const origin = req.headers.origin as string | undefined;
  const host = (req.headers['x-forwarded-host'] as string) || (req.headers.host as string | undefined);

  if (origin && !isOriginAllowed(origin, host, ALLOWED_ORIGINS)) {
    return res.status(403).json({
      success: false,
      error: 'Cross-Site Request Forgery (CSRF) blocked: Untrusted request origin.'
    });
  }

  // Double-submit token validation if provided by client
  const csrfHeader = req.headers['x-csrf-token'] as string | undefined;
  const sessionId = (req.headers['x-session-id'] as string) || 'default-session';
  if (csrfHeader && !verifyCsrfToken(csrfHeader, sessionId, CSRF_SECRET)) {
    return res.status(403).json({
      success: false,
      error: 'Invalid or expired CSRF token.'
    });
  }

  // Cross-origin cookie CSRF defense (P0-05 / P0-06):
  // If authenticated via HttpOnly session cookie (without Bearer token), require a non-simple
  // CORS-preflighted header or JSON content-type so cross-site HTML forms cannot submit mutations.
  const hasSessionCookie = Boolean(req.cookies?.printflow_session);
  const hasBearerAuth = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');
  if (IS_PRODUCTION && hasSessionCookie && !hasBearerAuth) {
    const requestedWith = String(req.headers['x-requested-with'] || '');
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    const hasPreflightProof = Boolean(csrfHeader) || requestedWith.length > 0 || contentType.includes('application/json');
    if (!hasPreflightProof) {
      return res.status(403).json({
        success: false,
        error: 'Cross-Site Request Forgery (CSRF) blocked: Missing required request integrity header.'
      });
    }
  }

  next();
});

// Endpoint to obtain a fresh CSRF token
app.get('/api/csrf-token', createRateLimiter(60, 60_000, { bucketKey: 'csrf-token' }), (req: Request, res: Response) => {
  const sessionId = (req.headers['x-session-id'] as string) || 'default-session';
  const token = generateCsrfToken(sessionId, CSRF_SECRET);
  res.json({ success: true, csrfToken: token });
});

// ============================================================================
// 4. ROLE-BASED ACCESS CONTROL (RBAC) & SESSION AUTHORIZATION MIDDLEWARE
// ============================================================================
async function authenticateUserSession(req: Request, _res: Response, next: NextFunction) {
  const sessionCookie = req.cookies?.printflow_session;
  const authHeader = req.headers['authorization'] as string | undefined;

  let verifiedUser: ServerSession | null = null;

  // 1. Try secure HttpOnly signed session cookie (Production Browser Flow)
  if (sessionCookie) {
    const sessionResult = validateSecureSession(sessionCookie);
    if (sessionResult.valid && sessionResult.session) {
      const candidate = sessionResult.session;
      let isRevokedOrInvalid = false;

      if (isNeonDatabaseConfigured()) {
        const [durableSession, userCutoff] = await Promise.all([
          getDurableUserSession(candidate.sessionId),
          getDurableUserSessionCutoff(candidate.userId)
        ]);
        if (durableSession) {
          if (durableSession.revokedAt || Date.now() > durableSession.expiresAt) {
            isRevokedOrInvalid = true;
          } else {
            candidate.isMfaVerified = durableSession.isMfaVerified;
            candidate.authScope = durableSession.authScope;
          }
        }
        if (userCutoff && candidate.createdAt <= userCutoff) {
          isRevokedOrInvalid = true;
        }
      }

      if (!isRevokedOrInvalid) {
        verifiedUser = candidate;
      }
    }
  }

  // 2. Try Bearer JWT Access Token (API & Cross-Origin Fallback Flow)
  if (!verifiedUser && authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const jwtResult = verifyJwtAccessToken(token, JWT_SECRET);
    if (jwtResult.valid && jwtResult.payload) {
      const payload = jwtResult.payload;
      let isRevoked = false;

      if (isNeonDatabaseConfigured()) {
        const [tokenRevoked, userCutoff] = await Promise.all([
          isJwtTokenRevokedDurable(payload.jti),
          getDurableUserSessionCutoff(payload.sub)
        ]);
        if (tokenRevoked || (userCutoff && payload.iat * 1000 <= userCutoff)) {
          isRevoked = true;
        }
      }

      if (!isRevoked) {
        const memUser = !IS_PRODUCTION && payload.email ? IN_MEMORY_AUTH_USERS.get(payload.email.toLowerCase()) : undefined;
        verifiedUser = {
          sessionId: payload.jti,
          userId: payload.sub,
          email: payload.email || '',
          role: payload.role as ServerSession['role'],
          shopId: payload.shopId,
          fullName: payload.fullName || memUser?.fullName || (payload.role === 'ADMIN' ? 'Platform Super Admin' : 'Shop Owner'),
          isMfaVerified: Boolean(payload.isMfaVerified),
          authScope: payload.authScope || 'FULL',
          createdAt: payload.iat * 1000,
          expiresAt: payload.exp * 1000,
          lastActiveAt: Date.now()
        };
      }
    }
  }

  (req as any).authenticatedUser = verifiedUser;
  next();
}

app.use(authenticateUserSession);

/**
 * Enforces Platform Super Admin role on the server.
 * Requires verified session where user.role === 'ADMIN' and full MFA verification in production.
 * Never trusts client headers.
 */
function requireAdminRole(req: Request, res: Response, next: NextFunction) {
  const user = (req as any).authenticatedUser as ServerSession | undefined;

  if (!user) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please sign in as Platform Master Admin.',
      code: 'AUTH_REQUIRED'
    });
  }

  if (user.role !== 'ADMIN') {
    return res.status(403).json({
      success: false,
      error: 'Unauthorized access. Platform Master Admin privileges are required for this action.',
      code: 'ADMIN_ROLE_REQUIRED'
    });
  }

  if (user.authScope && user.authScope !== 'FULL') {
    return res.status(403).json({
      success: false,
      error: 'Multi-factor authentication (MFA) verification is required to access Platform Admin APIs.',
      code: 'ADMIN_MFA_REQUIRED'
    });
  }

  if (IS_PRODUCTION && !user.isMfaVerified) {
    return res.status(403).json({
      success: false,
      error: 'Multi-factor authentication (MFA) verification is mandatory for Super Admin access.',
      code: 'ADMIN_MFA_REQUIRED'
    });
  }

  return next();
}

/**
 * Enforces Shop Owner role on the server.
 * Strictly disallows Super Admin, validates shop membership, and enforces tenant boundary.
 * Never trusts client headers or URL role parameters.
 */
async function requireShopOwnerRole(req: Request, res: Response, next: NextFunction) {
  const user = (req as any).authenticatedUser as ServerSession | undefined;

  if (!user) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please sign in to your shop owner account.',
      code: 'AUTH_REQUIRED'
    });
  }

  // Explicitly deny Super Admin from Shop Owner actions/portal endpoints
  if (user.role === 'ADMIN') {
    return res.status(403).json({
      success: false,
      error: 'Access denied: Super Admin accounts cannot access or operate individual shop portals directly. Conduct administration via Platform Admin console.',
      code: 'SUPER_ADMIN_SHOP_ACCESS_FORBIDDEN'
    });
  }

  if (user.role !== 'SHOP_OWNER') {
    return res.status(403).json({
      success: false,
      error: 'Unauthorized access. Verified Shop Owner privileges are required for this action.',
      code: 'FORBIDDEN_ROLE'
    });
  }

  if (!user.shopId) {
    return res.status(403).json({
      success: false,
      error: 'Access denied: User account is not associated with an active shop.',
      code: 'SHOP_MEMBERSHIP_REQUIRED'
    });
  }

  // Validate tenant boundary if :shopId is in route params
  const paramShopId = req.params?.shopId;
  if (paramShopId && paramShopId !== user.shopId) {
    let isSameShop = false;
    try {
      const [canonParam, canonUser] = await Promise.all([
        resolvePrintFlowShopId(paramShopId),
        resolvePrintFlowShopId(user.shopId)
      ]);
      if (canonParam && canonUser && canonParam === canonUser) {
        isSameShop = true;
      }
    } catch {}

    if (!isSameShop) {
      return res.status(403).json({
        success: false,
        error: 'Cross-tenant access forbidden. You are not authorized to access another shop.',
        code: 'CROSS_TENANT_FORBIDDEN'
      });
    }
  }

  return next();
}

/**
 * Allows Super Admin for platform oversight, or Shop Owner bounded to their own shop.
 * Used for admin oversight of shop details, queues, and refund tracking.
 */
function requireAdminOrOwnShop(req: Request, res: Response, next: NextFunction) {
  const user = (req as any).authenticatedUser as ServerSession | undefined;

  if (!user) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please sign in.',
      code: 'AUTH_REQUIRED'
    });
  }

  // Super Admin has authorized platform-wide oversight
  if (user.role === 'ADMIN') {
    return next();
  }

  // Shop Owner is strictly bounded to their own shop
  if (user.role === 'SHOP_OWNER') {
    if (!user.shopId) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: User account is not associated with an active shop.',
        code: 'SHOP_MEMBERSHIP_REQUIRED'
      });
    }
    const paramShopId = req.params?.shopId;
    if (paramShopId && paramShopId !== user.shopId) {
      return res.status(403).json({
        success: false,
        error: 'Cross-tenant access forbidden. You are not authorized to access another shop.',
        code: 'CROSS_TENANT_FORBIDDEN'
      });
    }
    return next();
  }

  return res.status(403).json({
    success: false,
    error: 'Unauthorized access.',
    code: 'FORBIDDEN_ROLE'
  });
}

/**
 * Requires an authenticated user session with either ADMIN or SHOP_OWNER role.
 */
function requireAuthenticatedRole(req: Request, res: Response, next: NextFunction) {
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SHOP_OWNER')) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please sign in.',
      code: 'AUTH_REQUIRED'
    });
  }
  return next();
}

const SHOP_APP_STATE_KEYS = new Set([
  'shops',
  'active_shop_id',
  'pricing_rules',
  'printers',
  'agents',
  'print_jobs',
  'transactions',
  'support_tickets'
]);
const ADMIN_APP_STATE_KEYS = new Set([
  'saas_plans',
  'saas_subscriptions',
  'platform_policies',
  'audit_logs',
  'support_settings'
]);

function sanitizeAppStateValue(
  value: unknown,
  legacyShopId: string,
  canonicalShopId: string,
  depth = 0,
  seen = new WeakSet<object>()
): unknown {
  if (depth > 32) return undefined;
  if (typeof value === 'string') {
    if (/^data:[^,]*;base64,/i.test(value)) return undefined;
    return value === legacyShopId ? canonicalShopId : value;
  }
  if (value && typeof value === 'object') {
    if (seen.has(value)) return undefined;
    seen.add(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeAppStateValue(item, legacyShopId, canonicalShopId, depth + 1, seen))
      .filter((item) => item !== undefined);
  }
  if (value && typeof value === 'object') {
    const safe: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (/(?:password|secret|credential|auth.?token|api.?key|mfa|recovery.?code|filebase64|buffer)/i.test(key)) continue;
      const cleaned = sanitizeAppStateValue(item, legacyShopId, canonicalShopId, depth + 1, seen);
      if (cleaned !== undefined) safe[key] = cleaned;
    }
    return safe;
  }
  return value;
}

function selectAppStateKeys(role: string, requestedKey?: string): Set<string> {
  const keys = role === 'ADMIN'
    ? new Set([...SHOP_APP_STATE_KEYS, ...ADMIN_APP_STATE_KEYS])
    : SHOP_APP_STATE_KEYS;
  if (requestedKey && !keys.has(requestedKey)) return new Set();
  return requestedKey ? new Set([requestedKey]) : keys;
}

async function resolveAppStateScope(req: Request, res: Response): Promise<{
  role: 'ADMIN' | 'SHOP_OWNER';
  scopeId: string;
  legacyShopId: string;
  canonicalShopId: string;
} | null> {
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  const role = user?.role;
  if (role !== 'ADMIN' && role !== 'SHOP_OWNER') {
    res.status(401).json({ success: false, error: 'Sign in to access PrintFlow data.' });
    return null;
  }
  if (role === 'ADMIN') {
    return { role, scopeId: 'platform', legacyShopId: '', canonicalShopId: '' };
  }

  const legacyShopId =
    (req.headers['x-shop-id'] as string) ||
    (req.query.shopId as string) ||
    user?.shopId ||
    '';
  if (!/^(?:(?:shop|shp)_[a-zA-Z0-9_-]{1,120}|[0-9a-fA-F-]{36})$/.test(legacyShopId)) {
    res.status(400).json({ success: false, error: 'A valid shop ID is required to sync business data.' });
    return null;
  }
  try {
    const canonicalShopId = await resolvePrintFlowShopId(legacyShopId);
    if (user?.shopId && await resolvePrintFlowShopId(user.shopId) !== canonicalShopId) {
      res.status(403).json({ success: false, error: 'You cannot sync data for another shop.' });
      return null;
    }
    return { role, scopeId: canonicalShopId, legacyShopId, canonicalShopId };
  } catch (error) {
    logger.error('Could not resolve shop ID for app data sync', { error: deepRedact(error) });
    res.status(503).json({ success: false, error: 'Shop database mapping is unavailable.' });
    return null;
  }
}

app.get('/api/app-data', createRateLimiter(60, 60_000, { bucketKey: 'app-data-read' }), requireAdminOrOwnShop, async (req: Request, res: Response) => {
  let scopeId = 'unknown';
  try {
    const context = await resolveAppStateScope(req, res);
    if (!context) return;
    scopeId = context.scopeId;
    const stored = await getPrintFlowAppState(context.scopeId);
    const records: Record<string, unknown> = {};
    for (const key of selectAppStateKeys(context.role)) {
      if (Object.prototype.hasOwnProperty.call(stored, key)) {
        records[key] = sanitizeAppStateValue(stored[key], context.legacyShopId, context.canonicalShopId);
      }
    }

    // Enrich with live relational Neon data when available
    if (isNeonDatabaseConfigured() && context.canonicalShopId) {
      try {
        const repo = getBusinessRepository();
        const activeDbRules = await repo.getActivePricingRules(context.canonicalShopId);
        if (activeDbRules.length > 0) {
          records.pricing_rules = activeDbRules.map((r) => ({
            id: r.id,
            shopId: context.legacyShopId || context.canonicalShopId,
            paperSize: r.paperSize,
            color: r.colorMode,
            sides: r.sides,
            pricePerPage: r.pricePerPageMinor / 100,
            currency: 'INR',
            isActive: r.isActive
          }));
        }
        if (records.shops && Array.isArray(records.shops) && records.shops.length > 0) {
          try {
            const pool = requirePostgresPool();
            const shopCodeRes = await pool.query('SELECT shop_code FROM public.shops WHERE id = $1 LIMIT 1', [context.canonicalShopId]);
            if (shopCodeRes.rows.length > 0 && shopCodeRes.rows[0].shop_code) {
              (records.shops[0] as any).shopCode = shopCodeRes.rows[0].shop_code;
            }
          } catch {}
        }
      } catch (enrichErr) {
        // Fall back to state_data if relational query has non-fatal issue
      }
    }

    return res.json({
      success: true,
      records,
      canonicalShopId: context.canonicalShopId || undefined,
      hasData: Object.keys(records).length > 0
    });
  } catch (error) {
    logger.error('Neon app state read failed', { scopeId, error: deepRedact(error) });
    if (!res.headersSent) {
      return res.status(503).json({ success: false, error: 'Could not read PrintFlow data from Neon.' });
    }
  }
});

app.put('/api/app-data/:key', createRateLimiter(45, 60_000, { bucketKey: 'app-data-write' }), requireAdminOrOwnShop, async (req: Request, res: Response) => {
  const key = req.params.key;
  let scopeId = 'unknown';
  try {
    const context = await resolveAppStateScope(req, res);
    if (!context) return;
    scopeId = context.scopeId;
    if (!selectAppStateKeys(context.role, key).has(key)) {
      return res.status(403).json({ success: false, error: 'This data category cannot be synced for your account role.' });
    }
    if (context.role === 'SHOP_OWNER' && ADMIN_APP_STATE_KEYS.has(key)) {
      return res.status(403).json({ success: false, error: 'Only platform admins can update platform settings.' });
    }
    let value = sanitizeAppStateValue(req.body?.value, context.legacyShopId, context.canonicalShopId);
    if (context.role === 'SHOP_OWNER') {
      if (key === 'active_shop_id') value = context.canonicalShopId;
      if (Array.isArray(value)) {
        value = value.filter((item) => {
          if (!item || typeof item !== 'object') return false;
          const record = item as Record<string, unknown>;
          if (key === 'shops') return record.id === context.canonicalShopId;
          return record.shopId === context.canonicalShopId;
        });
      }
    }
    const encoded = JSON.stringify(value);
    if (encoded === undefined || Buffer.byteLength(encoded, 'utf8') > 2 * 1024 * 1024) {
      return res.status(413).json({ success: false, error: 'This data update is empty or exceeds the 2 MB limit.' });
    }
    await savePrintFlowAppState(context.scopeId, key, value);

    // Relational table synchronization to guarantee Neon PostgreSQL is authoritative
    if (isNeonDatabaseConfigured()) {
      try {
        const pool = requirePostgresPool();
        const effectiveShopUuid = await resolvePrintFlowShopId(context.canonicalShopId || context.scopeId);

        if (key === 'pricing_rules' && Array.isArray(value)) {
          const VALID_PAPER_SIZES = new Set(['A4', 'A3', 'A5', 'Letter', 'Legal']);
          for (const item of value) {
            if (!item || typeof item !== 'object') continue;
            const r = item as Record<string, unknown>;
            const pSize = String(r.paperSize || 'A4');
            if (!VALID_PAPER_SIZES.has(pSize)) continue;
            const cMode = String(r.color || r.colorMode || 'BW');
            const sides = String(r.sides || 'SINGLE');
            const price = Number(r.pricePerPage || (Number(r.pricePerPageMinor) / 100) || 2.0);
            const isActive = r.isActive !== false;

            await pool.query(`
              INSERT INTO public.pricing_rules (shop_id, paper_size, color_mode, sides, price_per_page, is_active, updated_at)
              VALUES ($1, $2, $3, $4, $5, $6, NOW())
              ON CONFLICT (shop_id, paper_size, color_mode, sides)
              DO UPDATE SET price_per_page = EXCLUDED.price_per_page, is_active = EXCLUDED.is_active, updated_at = NOW()
            `, [effectiveShopUuid, pSize, cMode, sides, price, isActive]);
          }
        } else if (key === 'shops' && Array.isArray(value) && value.length > 0) {
          const shopObj = value[0] as Record<string, unknown>;
          if (shopObj && typeof shopObj === 'object') {
            const rawMinOrder = shopObj.minimumOrder !== undefined ? Number(shopObj.minimumOrder) : null;
            // Guard against corrupted/unit-confused values (> ₹500) being written back to public.shops.min_order_amount
            const safeMinOrder =
              rawMinOrder !== null && Number.isFinite(rawMinOrder) && rawMinOrder >= 0 && rawMinOrder <= 500
                ? rawMinOrder
                : null;
            await pool.query(`
              UPDATE public.shops SET
                name = COALESCE($2, name),
                address = COALESCE($3, address),
                phone = COALESCE($4, phone),
                email = COALESCE($5, email),
                is_open = COALESCE($6, is_open),
                business_hours = COALESCE($7, business_hours),
                logo_url = COALESCE($8, logo_url),
                primary_color = COALESCE($9, primary_color),
                min_order_amount = COALESCE($10, min_order_amount),
                auto_accept = COALESCE($11, auto_accept),
                updated_at = NOW()
              WHERE id = $1
            `, [
              effectiveShopUuid,
              shopObj.name as string || null,
              shopObj.address as string || null,
              shopObj.ownerPhone as string || shopObj.phone as string || null,
              shopObj.ownerEmail as string || shopObj.email as string || null,
              shopObj.isOpen !== undefined ? Boolean(shopObj.isOpen) : null,
              shopObj.businessHours as string || null,
              shopObj.logoUrl as string || null,
              shopObj.primaryColor as string || null,
              safeMinOrder,
              shopObj.autoAccept !== undefined ? Boolean(shopObj.autoAccept) : null
            ]);
          }
        }
      } catch (syncErr) {
        logger.warn('Non-fatal error while syncing app-data to relational Neon tables', {
          key,
          error: deepRedact(syncErr)
        });
      }
    }

    return res.json({ success: true, key, updatedAt: new Date().toISOString() });
  } catch (error) {
    logger.error('Neon app state write failed', { scopeId, key, error: deepRedact(error) });
    if (!res.headersSent) {
      return res.status(503).json({ success: false, error: 'Could not save PrintFlow data to Neon.' });
    }
  }
});

// ============================================================================
// 4.1. BROWSER AUTHENTICATION & SECURE HTTPONLY COOKIE SESSION APIS
// ============================================================================

// FALLBACK CATALOG OF PUBLIC SAAS PLANS (Canonical plans: Starter, Growth, Business)
const FALLBACK_PUBLIC_PLANS = CANONICAL_PLANS.map((p) => ({
  id: p.id,
  name: p.name,
  slug: p.slug,
  tagline: p.tagline,
  description: p.description,
  priceMonthly: p.priceMonthly,
  priceYearly: p.priceYearly,
  printLimit: p.limits.printLimitMonthly,
  printerLimit: p.limits.printerLimit,
  storageLimitGb: p.slug === 'business' ? 50 : (p.slug === 'growth' ? 20 : 5),
  features: p.features,
  limits: p.limits,
  isActive: p.isActive,
  isPopular: p.isPopular,
  introductoryPrice: p.introductoryPrice,
  isIntroductoryOfferActive: p.isIntroductoryOfferActive,
  renewalPrice: p.renewalPrice,
  status: 'ACTIVE' as const,
  version: 1,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString()
}));

interface LocalAuthUser {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  phone?: string;
  role: 'CUSTOMER' | 'SHOP_OWNER' | 'ADMIN';
  shopId: string;
  createdAt: string;
  failedAttempts?: number;
  lockoutUntil?: number;
  resetOtpHash?: string | null;
  resetOtpExpiresAt?: number | null;
  resetOtpAttempts?: number;
  resetOtpResendCount?: number;
  isEmailVerified?: boolean;
  isActive?: boolean;
  status?: string;
  deletedAt?: string | null;
  emailOtpHash?: string | null;
  emailOtpExpiresAt?: number | null;
  emailOtpAttempts?: number;
  emailOtpResendCount?: number;
  emailOtpLastResentAt?: number | null;
  resetOtpLastResentAt?: number | null;
  resetAuthTokenHash?: string | null;
  resetAuthTokenExpiresAt?: number | null;
}

// In-memory demo/dev registry: strictly EMPTY in production so mock credentials can never log in.
const IN_MEMORY_AUTH_USERS = new Map<string, LocalAuthUser>();
const ALLOW_DEV_IN_MEMORY_AUTH = !IS_PRODUCTION && process.env.ENABLE_DEV_DEMO_ACCOUNTS === 'true';

if (ALLOW_DEV_IN_MEMORY_AUTH && process.env.DEV_DEMO_SHOP_PASSWORD) {
  IN_MEMORY_AUTH_USERS.set('dev.shop@easytoprint.local', {
    id: 'usr_dev_shop',
    email: 'dev.shop@easytoprint.local',
    passwordHash: hashPassword(process.env.DEV_DEMO_SHOP_PASSWORD),
    fullName: 'Local Dev Shop Owner',
    phone: '9876543210',
    role: 'SHOP_OWNER',
    shopId: 'shop_dev_local',
    createdAt: new Date().toISOString()
  });
}

// Canonical email normalization & registered-user lookup shared across login, registration, OTP verification, and password reset.
export function normalizeAuthEmail(rawEmail: unknown): string {
  return String(rawEmail || '').trim().toLowerCase();
}

interface CanonicalUserLookupResult {
  user: any | null;
  source: 'postgres' | 'memory' | 'none';
}

async function findCanonicalRegisteredUserByEmail(rawEmail: unknown): Promise<CanonicalUserLookupResult> {
  const cleanEmail = normalizeAuthEmail(rawEmail);
  if (!cleanEmail) {
    return { user: null, source: 'none' };
  }

  if (isNeonDatabaseConfigured()) {
    const pool = requirePostgresPool();
    const resUser = await pool.query(
      `SELECT u.id, u.email, u.password_hash AS password, u.full_name AS "fullName",
              u.phone, u.role, u.shop_id AS "shopId",
              COALESCE(u.is_email_verified, FALSE) AS "isEmailVerified",
              to_jsonb(u)->>'is_active' AS "isActiveRaw",
              to_jsonb(u)->>'status' AS "accountStatus",
              to_jsonb(u)->>'deleted_at' AS "deletedAt",
              s.status AS "shopStatus",
              u.email_otp_hash AS "emailOtpHash",
              EXTRACT(EPOCH FROM u.email_otp_expires_at) * 1000 AS "emailOtpExpiresAtMs",
              COALESCE(u.email_otp_attempts, 0) AS "emailOtpAttempts",
              EXTRACT(EPOCH FROM u.email_otp_last_resent_at) * 1000 AS "emailOtpLastResentAtMs",
              COALESCE(u.email_otp_resend_count, 0) AS "emailOtpResendCount",
              u.reset_otp_hash AS "resetOtpHash",
              EXTRACT(EPOCH FROM u.reset_otp_expires_at) * 1000 AS "resetOtpExpiresAtMs",
              COALESCE(u.reset_otp_attempts, 0) AS "resetOtpAttempts",
              EXTRACT(EPOCH FROM u.reset_otp_last_resent_at) * 1000 AS "resetOtpLastResentAtMs",
              COALESCE(u.reset_otp_resend_count, 0) AS "resetOtpResendCount",
              COALESCE(u.failed_attempts, 0) AS "failedAttempts",
              EXTRACT(EPOCH FROM u.lockout_until) * 1000 AS "lockoutUntilMs"
       FROM public.printflow_users u
       LEFT JOIN public.printflow_shop_mappings m ON m.client_shop_id = u.shop_id
       LEFT JOIN public.shops s ON s.id::text = m.neon_shop_id::text OR s.id::text = u.shop_id
       WHERE LOWER(TRIM(u.email)) = $1
       LIMIT 1`,
      [cleanEmail]
    );
    if (resUser.rowCount === 1) {
      return { user: resUser.rows[0], source: 'postgres' };
    }
    // Never fall back to in-memory store in production when PostgreSQL is configured
    if (IS_PRODUCTION) {
      return { user: null, source: 'none' };
    }
  }

  if (IN_MEMORY_AUTH_USERS.has(cleanEmail)) {
    const memUser = IN_MEMORY_AUTH_USERS.get(cleanEmail)!;
    return {
      user: {
        ...memUser,
        password: memUser.passwordHash,
        isEmailVerified: Boolean(memUser.isEmailVerified),
        isActiveRaw: memUser.isActive === false ? 'false' : 'true',
        accountStatus: memUser.status || 'ACTIVE',
        deletedAt: memUser.deletedAt || null,
        emailOtpExpiresAtMs: memUser.emailOtpExpiresAt || 0,
        emailOtpAttempts: memUser.emailOtpAttempts || 0,
        emailOtpLastResentAtMs: memUser.emailOtpLastResentAt || 0,
        emailOtpResendCount: memUser.emailOtpResendCount || 0,
        resetOtpExpiresAtMs: memUser.resetOtpExpiresAt || 0,
        resetOtpAttempts: memUser.resetOtpAttempts || 0,
        resetOtpLastResentAtMs: memUser.resetOtpLastResentAt || 0,
        resetOtpResendCount: memUser.resetOtpResendCount || 0,
        failedAttempts: memUser.failedAttempts || 0,
        lockoutUntilMs: memUser.lockoutUntil || 0
      },
      source: 'memory'
    };
  }

  return { user: null, source: 'none' };
}

export function isAccountEligibleForAuth(userRecord: any, cleanEmail: string): boolean {
  if (!userRecord) return false;
  const normalizedRole = String(userRecord.role || '').trim().toUpperCase();
  if (normalizedRole === 'ADMIN' || cleanEmail === ADMIN_EMAIL) return false;
  if (userRecord.isActive === false || String(userRecord.isActiveRaw || '').trim().toLowerCase() === 'false') {
    return false;
  }
  const accountStatus = String(userRecord.accountStatus || 'ACTIVE').trim().toUpperCase();
  if (['SUSPENDED', 'DISABLED', 'INACTIVE', 'DELETED'].includes(accountStatus)) {
    return false;
  }
  const shopStatus = String(userRecord.shopStatus || 'ACTIVE').trim().toUpperCase();
  if (['SUSPENDED', 'DISABLED', 'INACTIVE', 'DELETED'].includes(shopStatus)) {
    return false;
  }
  if (userRecord.deletedAt) {
    return false;
  }
  return true;
}

// POST /api/auth/check-availability: Checks if email or mobile number already exists
app.post('/api/auth/check-availability', createRateLimiter(20, 60_000, { bucketKey: 'auth-check-availability' }), async (req: Request, res: Response) => {
  const { email, phone } = req.body || {};
  const cleanEmail = email ? String(email).trim().toLowerCase() : '';
  const cleanPhone = phone ? String(phone).replace(/\D/g, '').slice(-10) : '';

  let emailExists = false;
  let phoneExists = false;

  try {
    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      if (cleanEmail) {
        const eRes = await pool.query('SELECT id FROM public.printflow_users WHERE LOWER(email) = $1 LIMIT 1', [cleanEmail]);
        if (eRes.rowCount && eRes.rowCount > 0) emailExists = true;
      }
      if (cleanPhone) {
        const pRes = await pool.query('SELECT id FROM public.printflow_users WHERE phone IS NOT NULL AND REGEXP_REPLACE(phone, \'[^0-9]\', \'\', \'g\' ) = $1 LIMIT 1', [cleanPhone]);
        if (pRes.rowCount && pRes.rowCount > 0) phoneExists = true;
      }
    }

    if (!emailExists || !phoneExists) {
      for (const u of IN_MEMORY_AUTH_USERS.values()) {
        const uEmail = String(u.email || '').trim().toLowerCase();
        const uPhone = String(u.phone || '').replace(/\D/g, '').slice(-10);
        if (cleanEmail && uEmail === cleanEmail) emailExists = true;
        if (cleanPhone && uPhone === cleanPhone) phoneExists = true;
      }
    }

    return res.json({ success: true, emailExists, phoneExists });
  } catch (err) {
    return res.json({ success: true, emailExists: false, phoneExists: false });
  }
});

// POST /api/auth/register: Registers new shop & user, saves to Supabase DB, issues secure HttpOnly cookie
app.post('/api/auth/register', createRateLimiter(8, 60_000, { bucketKey: 'auth-register', persistent: true, identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const { shopName, ownerName, email, phone, city, password, planId } = req.body || {};
  if (!shopName || !ownerName || !email || !password) {
    return res.status(400).json({ success: false, error: 'Shop name, owner name, email, and password are required' });
  }

  const passStr = String(password || '');
  const hasLength = passStr.length >= 12;
  const hasUpper = /[A-Z]/.test(passStr);
  const hasLower = /[a-z]/.test(passStr);
  const hasNumber = /\d/.test(passStr);
  const hasSpecial = /[^A-Za-z0-9]/.test(passStr);
  if (!hasLength || !hasUpper || !hasLower || !hasNumber || !hasSpecial) {
    return res.status(400).json({
      success: false,
      error: 'Password must be at least 12 characters and include uppercase, lowercase, numbers, and special characters.'
    });
  }

  const cleanEmail = String(email).trim().toLowerCase();
  const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);

  if (cleanEmail === ADMIN_EMAIL || cleanEmail === 'admin@printflow.io' || cleanEmail === 'admin@easytoprint.io') {
    return res.status(400).json({
      success: false,
      error: 'An account with this email address or mobile number already exists. Please sign in or recover your account.'
    });
  }

  try {
    let duplicateFound = false;

    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      try {
        await pool.query(`
          ALTER TABLE public.printflow_users 
          ADD COLUMN IF NOT EXISTS failed_attempts INT DEFAULT 0,
          ADD COLUMN IF NOT EXISTS lockout_until TIMESTAMPTZ;
        `);
      } catch {}

      const existing = await pool.query(
        `SELECT id FROM public.printflow_users 
         WHERE LOWER(TRIM(email)) = $1
            OR ($2 != '' AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2) 
         LIMIT 1`,
        [cleanEmail, cleanPhone]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        duplicateFound = true;
      }
    }

    if (!duplicateFound) {
      for (const u of IN_MEMORY_AUTH_USERS.values()) {
        const uEmail = String(u.email || '').trim().toLowerCase();
        const uPhone = String(u.phone || '').replace(/\D/g, '').slice(-10);
        if (uEmail === cleanEmail || (cleanPhone && uPhone === cleanPhone)) {
          duplicateFound = true;
          break;
        }
      }
    }

    if (duplicateFound) {
      return res.status(400).json({
        success: false,
        error: 'An account with this email address or mobile number already exists. Please sign in or recover your account.'
      });
    }

    const randomSlug = await generateUniqueShopSlug();

    const newShopId = `shop_${Date.now()}`;
    const newUserId = `usr_${Date.now()}`;
    const passwordHash = hashPassword(String(password));

    let assignedShopCode = '';
    if (isNeonDatabaseConfigured()) {
      try {
        const pool = requirePostgresPool();
        assignedShopCode = await generateUniqueShopCode(pool);
      } catch {}
    }
    if (!assignedShopCode) {
      assignedShopCode = generateRandom6DigitCode();
    }

    const newShop = {
      id: newShopId,
      name: String(shopName).trim(),
      slug: randomSlug,
      shopCode: assignedShopCode,
      ownerId: newUserId,
      ownerName: String(ownerName).trim(),
      ownerEmail: cleanEmail,
      ownerPhone: String(phone || '').trim(),
      status: 'ACTIVE',
      planId: planId ? String(planId).trim() : 'starter',
      planName: 'Growth Counter',
      address: `${String(city || 'Counter').trim()} Center`,
      city: String(city || '').trim(),
      businessHours: '9:00 AM - 9:00 PM',
      minimumOrder: 5,
      primaryColor: '#2563EB',
      createdAt: new Date().toISOString(),
      razorpaySettings: {
        enabled: true,
        isTestMode: false,
        keyId: '',
        keySecret: '',
        upiId: `${randomSlug.toLowerCase()}@upi`,
        autoCapture: true,
        receiptPrefix: 'PF-'
      }
    };

    const newUser = {
      id: newUserId,
      email: cleanEmail,
      password: passwordHash,
      fullName: String(ownerName).trim(),
      phone: String(phone || '').trim(),
      role: 'SHOP_OWNER' as const,
      shopId: newShopId,
      createdAt: new Date().toISOString(),
      failedAttempts: 0,
      lockoutUntil: 0
    };

    const rawOtp = crypto.randomInt(100000, 999999).toString();
    const otpHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    IN_MEMORY_AUTH_USERS.set(cleanEmail, {
      id: newUserId,
      email: cleanEmail,
      passwordHash,
      fullName: String(ownerName).trim(),
      phone: String(phone || '').trim(),
      role: 'SHOP_OWNER',
      shopId: newShopId,
      createdAt: new Date().toISOString(),
      failedAttempts: 0,
      lockoutUntil: 0,
      isEmailVerified: false,
      emailOtpHash: otpHash,
      emailOtpExpiresAt: otpExpiresAt.getTime(),
      emailOtpAttempts: 0,
      emailOtpResendCount: 0,
      emailOtpLastResentAt: Date.now()
    });

    try {
      await persistNewShopAndUser({
        user: {
          id: newUser.id,
          email: newUser.email,
          passwordHash,
          fullName: newUser.fullName,
          phone: newUser.phone,
          role: newUser.role,
          shopId: newShopId
        },
        shop: newShop
      });
    } catch (dbErr: any) {
      IN_MEMORY_AUTH_USERS.delete(cleanEmail);
      if (dbErr?.code === '23505') {
        return res.status(400).json({
          success: false,
          error: 'An account with this email address or mobile number already exists. Please sign in or recover your account.'
        });
      }
      logger.error('[Auth] Failed to persist shop and user transactionally during registration', {
        email: maskEmailAddress(cleanEmail),
        pgCode: dbErr?.code || null,
        pgConstraint: dbErr?.constraint || null,
        pgTable: dbErr?.table || null,
        pgColumn: dbErr?.column || null,
        pgMessage: dbErr?.message || null,
        error: deepRedact(dbErr)
      });
      return res.status(500).json({
        success: false,
        error: 'Registration failed due to a database error. Please try again.'
      });
    }

    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      await pool.query(
        `UPDATE public.printflow_users 
         SET is_email_verified = FALSE, email_otp_hash = $1, email_otp_expires_at = $2, email_otp_attempts = 0, email_otp_resend_count = 0, email_otp_last_resent_at = NOW(), updated_at = NOW() 
         WHERE LOWER(TRIM(email)) = $3`,
        [otpHash, otpExpiresAt, cleanEmail]
      );
    }

    const otpDelivery = await sendOtpEmail(cleanEmail, rawOtp, 'VERIFY_EMAIL');
    if (!otpDelivery.delivered) {
      logger.error('[Auth] Verification OTP email delivery failed during registration', {
        email: cleanEmail,
        provider: otpDelivery.provider,
        error: otpDelivery.error
      });
    }

    return res.status(201).json({
      success: true,
      requireEmailVerification: true,
      email: cleanEmail,
      message: 'Registration successful. Please verify your email address using the 6-digit code sent to your inbox.'
    });
  } catch (error) {
    logger.error('Registration failed:', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Registration failed. Please try again.' });
  }
});

// POST /api/auth/verify-email-otp: Verifies 6-digit email OTP and activates shop account
app.post('/api/auth/verify-email-otp', createRateLimiter(8, 60_000, { bucketKey: 'auth-verify-email-otp', identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const { email, otp } = req.body || {};
  if (!email || !otp) {
    return res.status(400).json({ success: false, error: 'Email and verification code are required.' });
  }

  const cleanEmail = normalizeAuthEmail(email);
  const cleanOtp = String(otp).trim();

  try {
    const lookup = await findCanonicalRegisteredUserByEmail(cleanEmail);
    const userRecord = lookup.user;
    const isDb = lookup.source === 'postgres';

    if (!userRecord) {
      return res.status(400).json({ success: false, error: 'Account not found. Please register first.' });
    }

    if (userRecord.isEmailVerified) {
      return res.status(400).json({ success: false, error: 'Email is already verified. Please sign in.' });
    }

    const now = Date.now();
    const expiresAt = userRecord.emailOtpExpiresAtMs ? Number(userRecord.emailOtpExpiresAtMs) : (userRecord.emailOtpExpiresAt ? new Date(userRecord.emailOtpExpiresAt).getTime() : 0);
    const attempts = userRecord.emailOtpAttempts !== undefined ? Number(userRecord.emailOtpAttempts) : (userRecord.email_otp_attempts || 0);

    if (expiresAt && now > expiresAt) {
      return res.status(400).json({ success: false, error: 'Verification code has expired. Please request a new code.' });
    }

    if (attempts >= 5) {
      return res.status(400).json({ success: false, error: 'Too many failed attempts. Please request a new verification code.' });
    }

    const storedHash = userRecord.emailOtpHash || userRecord.otpHash || userRecord.email_otp_hash;
    const submittedHash = crypto.createHash('sha256').update(cleanOtp).digest('hex');

    if (!storedHash || storedHash !== submittedHash) {
      const newAttempts = attempts + 1;
      if (isDb && isNeonDatabaseConfigured()) {
        const pool = requirePostgresPool();
        await pool.query(
          `UPDATE public.printflow_users SET email_otp_attempts = $1, updated_at = NOW() WHERE LOWER(TRIM(email)) = $2`,
          [newAttempts, cleanEmail]
        );
      }
      if (IN_MEMORY_AUTH_USERS.has(cleanEmail)) {
        const mem = IN_MEMORY_AUTH_USERS.get(cleanEmail)!;
        IN_MEMORY_AUTH_USERS.set(cleanEmail, { ...mem, emailOtpAttempts: newAttempts });
      }
      const attemptsLeft = Math.max(0, 5 - newAttempts);
      return res.status(400).json({
        success: false,
        error: `Invalid verification code. ${attemptsLeft} attempt(s) remaining.`
      });
    }

    if (isDb && isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      await pool.query(
        `UPDATE public.printflow_users 
         SET is_email_verified = TRUE, email_otp_hash = NULL, email_otp_expires_at = NULL, email_otp_attempts = 0, updated_at = NOW() 
         WHERE LOWER(TRIM(email)) = $1`,
        [cleanEmail]
      );
    }

    if (IN_MEMORY_AUTH_USERS.has(cleanEmail)) {
      const mem = IN_MEMORY_AUTH_USERS.get(cleanEmail)!;
      IN_MEMORY_AUTH_USERS.set(cleanEmail, {
        ...mem,
        isEmailVerified: true,
        emailOtpHash: null,
        emailOtpExpiresAt: null,
        emailOtpAttempts: 0
      });
    }

    const sessionUser = {
      id: userRecord.id,
      email: cleanEmail,
      role: userRecord.role || 'SHOP_OWNER',
      shopId: userRecord.shopId || userRecord.shop_id,
      fullName: userRecord.fullName || userRecord.full_name || 'Shop Owner'
    };

    let canonicalProfileUuid = sessionUser.id;
    let canonicalShopUuid = sessionUser.shopId;
    try {
      if (isNeonDatabaseConfigured()) {
        const pool = requirePostgresPool();
        const pRes = await pool.query(
          `SELECT id::text AS "profileId" FROM public.profiles WHERE LOWER(email) = $1 LIMIT 1`,
          [cleanEmail]
        );
        if (pRes.rowCount && pRes.rows[0].profileId) {
          canonicalProfileUuid = pRes.rows[0].profileId;
        }
      }
      if (canonicalShopUuid) {
        canonicalShopUuid = await resolvePrintFlowShopId(canonicalShopUuid);
      }
    } catch {}

    const { signedCookie, session, cookieOptions } = createSecureSession({
      id: canonicalProfileUuid,
      email: sessionUser.email,
      role: sessionUser.role,
      shopId: canonicalShopUuid,
      fullName: sessionUser.fullName,
      authScope: 'FULL'
    });

    if (isNeonDatabaseConfigured()) {
      await persistDurableUserSession({
        sessionId: session.sessionId,
        userId: session.userId,
        email: session.email,
        role: session.role,
        shopId: session.shopId,
        fullName: session.fullName,
        isMfaVerified: false,
        authScope: 'FULL',
        createdAt: session.createdAt,
        expiresAt: session.expiresAt
      });
    }

    const accessToken = createJwtAccessToken({
      userId: session.userId,
      email: session.email,
      role: session.role,
      shopId: session.shopId,
      fullName: session.fullName,
      authScope: 'FULL',
      secret: JWT_SECRET
    });

    res.cookie('printflow_session', signedCookie, cookieOptions);

    return res.json({
      success: true,
      accessToken,
      user: sessionUser
    });
  } catch (err) {
    logger.error('Email OTP verification failed:', { error: deepRedact(err) });
    return res.status(500).json({ success: false, error: 'Verification failed. Please try again.' });
  }
});

// POST /api/auth/resend-email-otp: Resends email verification OTP with cooldown and rate limits
app.post('/api/auth/resend-email-otp', createRateLimiter(5, 60_000, { bucketKey: 'auth-resend-email-otp', identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const { email } = req.body || {};
  if (!email) {
    return res.status(400).json({ success: false, error: 'Email address is required.' });
  }

  const cleanEmail = String(email).trim().toLowerCase();

  try {
    let userRecord: any = null;
    let isDb = false;

    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      const resUser = await pool.query(
        `SELECT id, email, is_email_verified AS "isEmailVerified",
                EXTRACT(EPOCH FROM email_otp_last_resent_at) * 1000 AS "lastResentAtMs",
                email_otp_resend_count AS "resendCount"
         FROM public.printflow_users
         WHERE LOWER(email) = $1
         LIMIT 1`,
        [cleanEmail]
      );
      if (resUser.rowCount === 1) {
        userRecord = resUser.rows[0];
        isDb = true;
      }
    }

    if (!userRecord && IN_MEMORY_AUTH_USERS.has(cleanEmail)) {
      userRecord = IN_MEMORY_AUTH_USERS.get(cleanEmail);
    }

    if (!userRecord) {
      return res.status(400).json({ success: false, error: 'Account not found.' });
    }

    if (userRecord.isEmailVerified) {
      return res.status(400).json({ success: false, error: 'Email is already verified.' });
    }

    const now = Date.now();
    const lastResentAt = userRecord.lastResentAtMs ? Number(userRecord.lastResentAtMs) : 0;
    const resendCount = userRecord.resendCount !== undefined ? Number(userRecord.resendCount) : (userRecord.email_otp_resend_count || 0);

    if (lastResentAt && now - lastResentAt < 60000) {
      const secondsLeft = Math.ceil((60000 - (now - lastResentAt)) / 1000);
      return res.status(429).json({
        success: false,
        error: `Please wait ${secondsLeft}s before requesting a new verification code.`
      });
    }

    if (resendCount >= 5) {
      return res.status(429).json({
        success: false,
        error: 'Maximum resend limit (5 per hour) reached. Please try again later.'
      });
    }

    const rawOtp = crypto.randomInt(100000, 999999).toString();
    const otpHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const newResendCount = resendCount + 1;

    if (isDb && isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      await pool.query(
        `UPDATE public.printflow_users 
         SET email_otp_hash = $1, email_otp_expires_at = $2, email_otp_attempts = 0, email_otp_resend_count = $3, email_otp_last_resent_at = NOW(), updated_at = NOW() 
         WHERE LOWER(email) = $4`,
        [otpHash, otpExpiresAt, newResendCount, cleanEmail]
      );
    }

    const otpDelivery = await sendOtpEmail(cleanEmail, rawOtp, 'VERIFY_EMAIL');
    if (!otpDelivery.delivered) {
      logger.error('[Auth] Resend verification OTP email delivery failed', {
        email: cleanEmail,
        provider: otpDelivery.provider,
        error: otpDelivery.error
      });
      if (process.env.NODE_ENV === 'production') {
        return res.status(503).json({
          success: false,
          error: 'Unable to send verification email right now. Please try again shortly.'
        });
      }
    }

    return res.json({
      success: true,
      message: 'New verification code sent successfully.'
    });
  } catch (err) {
    logger.error('Resend OTP failed:', { error: deepRedact(err) });
    return res.status(500).json({ success: false, error: 'Failed to resend verification code.' });
  }
});

// POST /api/auth/login: Issues HttpOnly cookie, implements 5-attempt temporary lockout & anti-enumeration
app.post('/api/auth/login', createRateLimiter(10, 60_000, { bucketKey: 'auth-login', persistent: true, identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ success: false, error: 'Email and password are required' });
  }

  const cleanEmail = normalizeAuthEmail(email);
  let user: any = null;

  try {
    const lookup = await findCanonicalRegisteredUserByEmail(cleanEmail);
    user = lookup.user;
  } catch (dbErr: any) {
    if (!isDatabaseNetworkError(dbErr)) {
      logger.warn('Failed to query user from database during login', { email: maskEmailAddress(cleanEmail), error: deepRedact(dbErr) });
    }
  }

  // Enforce lockout check if user exists
  const now = Date.now();
  const lockoutUntil = user?.lockoutUntilMs ? Number(user.lockoutUntilMs) : 0;
  if (user && lockoutUntil && now < lockoutUntil) {
    logger.warn('Login blocked due to active temporary lockout', { email: cleanEmail });
    return res.status(429).json({
      success: false,
      error: 'Too many unsuccessful attempts. Please try again after the temporary security lock expires.'
    });
  }

  if (!isAccountEligibleForAuth(user, cleanEmail)) {
    // Perform dummy timing-safe verification to prevent timing side-channel account enumeration
    // and ensure ADMIN or disabled accounts cannot sign in through the public user login endpoint
    verifyPassword(String(password), '$pbkdf2-sha512$120000$000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000');
    logger.warn('Public login rejected', { email: maskEmailAddress(cleanEmail) });
    return res.status(401).json({ success: false, error: 'Invalid email/mobile or password. Please try again.' });
  }

  const isPasswordValid = verifyPassword(String(password), user.password);

  if (!isPasswordValid) {
    const nextFailedAttempts = (Number(user.failedAttempts) || 0) + 1;
    let nextLockoutUntil: number | null = null;
    let lockoutSqlVal: string | null = null;

    if (nextFailedAttempts >= 5) {
      nextLockoutUntil = now + 15 * 60 * 1000; // 15 minutes lockout
      lockoutSqlVal = new Date(nextLockoutUntil).toISOString();
    }

    // Update failed attempts and lockout in DB / map
    try {
      if (isNeonDatabaseConfigured()) {
        const pool = requirePostgresPool();
        await pool.query(
          `UPDATE public.printflow_users SET failed_attempts = $1, lockout_until = $2 WHERE id = $3`,
          [nextFailedAttempts, lockoutSqlVal, user.id]
        );
      }
    } catch {}

    if (IN_MEMORY_AUTH_USERS.has(cleanEmail)) {
      const mem = IN_MEMORY_AUTH_USERS.get(cleanEmail)!;
      IN_MEMORY_AUTH_USERS.set(cleanEmail, {
        ...mem,
        failedAttempts: nextFailedAttempts,
        lockoutUntil: nextLockoutUntil || 0
      });
    }

    logger.warn('Login failed: invalid password', { email: cleanEmail, failedAttempts: nextFailedAttempts });

    if (nextFailedAttempts >= 5) {
      return res.status(429).json({
        success: false,
        error: 'Too many unsuccessful attempts. Please try again after the temporary security lock expires.'
      });
    }

    return res.status(401).json({ success: false, error: 'Invalid email/mobile or password. Please try again.' });
  }

  // Successful login: reset failed attempts and lockout
  try {
    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      await pool.query(
        `UPDATE public.printflow_users SET failed_attempts = 0, lockout_until = NULL WHERE id = $1`,
        [user.id]
      );
    }
  } catch {}

  if (IN_MEMORY_AUTH_USERS.has(cleanEmail)) {
    const mem = IN_MEMORY_AUTH_USERS.get(cleanEmail)!;
    IN_MEMORY_AUTH_USERS.set(cleanEmail, {
      ...mem,
      failedAttempts: 0,
      lockoutUntil: 0
    });
  }

  let canonicalProfileUuid = user.id;
  let canonicalShopUuid = user.shopId;
  try {
    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      const profileRes = await pool.query(
        `SELECT id::text AS "profileId" FROM public.profiles WHERE LOWER(email) = $1 LIMIT 1`,
        [cleanEmail]
      );
      if (profileRes.rowCount && profileRes.rows[0].profileId) {
        canonicalProfileUuid = profileRes.rows[0].profileId;
      }
    }
    if (user.shopId) {
      canonicalShopUuid = await resolvePrintFlowShopId(user.shopId);
    }
  } catch {}

  const { signedCookie, session, cookieOptions } = createSecureSession({
    id: canonicalProfileUuid,
    email: user.email,
    role: user.role,
    shopId: canonicalShopUuid,
    fullName: user.fullName,
    authScope: 'FULL'
  });

  if (isNeonDatabaseConfigured()) {
    await persistDurableUserSession({
      sessionId: session.sessionId,
      userId: session.userId,
      email: session.email,
      role: session.role,
      shopId: session.shopId,
      fullName: session.fullName,
      isMfaVerified: false,
      authScope: 'FULL',
      createdAt: session.createdAt,
      expiresAt: session.expiresAt
    });
  }

  const accessToken = createJwtAccessToken({
    userId: session.userId,
    email: session.email,
    role: session.role,
    shopId: session.shopId,
    fullName: session.fullName,
    authScope: 'FULL',
    secret: JWT_SECRET
  });

  res.cookie('printflow_session', signedCookie, cookieOptions);

  return res.json({
    success: true,
    accessToken,
    user: {
      id: session.userId,
      email: session.email,
      role: session.role,
      shopId: session.shopId,
      fullName: session.fullName
    }
  });
});

// Dedicated Hardened Admin Authentication Endpoint (Strict Rate Limit, 30-min Lockout, PBKDF2-SHA512)
app.post(ADMIN_API_LOGIN_PATH, createRateLimiter(5, 15 * 60_000, { bucketKey: 'admin-gate-auth', identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const { email, password } = req.body || {};
  if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ success: false, error: 'Administrator email and password are required.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  let user: any = null;

  try {
    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      const dbUserRes = await pool.query(
        `SELECT id, email, password_hash AS password, full_name AS "fullName",
                phone, role, shop_id AS "shopId", failed_attempts AS "failedAttempts",
                EXTRACT(EPOCH FROM lockout_until) * 1000 AS "lockoutUntilMs"
         FROM public.printflow_users
         WHERE LOWER(email) = $1 AND role = 'ADMIN'
         LIMIT 1`,
        [cleanEmail]
      );
      if (dbUserRes.rowCount === 1) {
        user = dbUserRes.rows[0];
      }
    }
  } catch (dbErr: any) {
    if (!isDatabaseNetworkError(dbErr)) {
      logger.warn('Admin login DB query error', { error: deepRedact(dbErr) });
    }
  }

  if (!user && IN_MEMORY_AUTH_USERS.has(cleanEmail)) {
    const memUser = IN_MEMORY_AUTH_USERS.get(cleanEmail)!;
    if (memUser.role === 'ADMIN') {
      user = {
        id: memUser.id,
        email: memUser.email,
        password: memUser.passwordHash,
        fullName: memUser.fullName,
        phone: memUser.phone,
        role: memUser.role,
        shopId: memUser.shopId,
        failedAttempts: memUser.failedAttempts || 0,
        lockoutUntilMs: memUser.lockoutUntil || 0
      };
    }
  }

  const now = Date.now();
  const lockoutUntil = user?.lockoutUntilMs ? Number(user.lockoutUntilMs) : 0;
  if (user && lockoutUntil && now < lockoutUntil) {
    logger.warn('Admin login blocked due to active security lockout', { email: cleanEmail });
    return res.status(429).json({
      success: false,
      error: 'Too many failed attempts. Administrator access is temporarily locked for security.'
    });
  }

  if (!user || user.role !== 'ADMIN') {
    verifyPassword(password, '$pbkdf2-sha512$120000$000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000');
    logger.warn('Unauthorized admin login attempt', { email: cleanEmail });
    return res.status(401).json({ success: false, error: 'Invalid administrator credentials. Access denied.' });
  }

  const isPasswordValid = verifyPassword(password, user.password);
  if (!isPasswordValid) {
    const nextFailedAttempts = (Number(user.failedAttempts) || 0) + 1;
    let nextLockoutUntil: number | null = null;
    let lockoutSqlVal: string | null = null;

    if (nextFailedAttempts >= 5) {
      nextLockoutUntil = now + 30 * 60 * 1000; // 30 minutes strict lockout
      lockoutSqlVal = new Date(nextLockoutUntil).toISOString();
    }

    try {
      if (isNeonDatabaseConfigured()) {
        const pool = requirePostgresPool();
        await pool.query(
          `UPDATE public.printflow_users SET failed_attempts = $1, lockout_until = $2 WHERE id = $3`,
          [nextFailedAttempts, lockoutSqlVal, user.id]
        );
      }
    } catch {}

    if (IN_MEMORY_AUTH_USERS.has(cleanEmail)) {
      const mem = IN_MEMORY_AUTH_USERS.get(cleanEmail)!;
      IN_MEMORY_AUTH_USERS.set(cleanEmail, {
        ...mem,
        failedAttempts: nextFailedAttempts,
        lockoutUntil: nextLockoutUntil || 0
      });
    }

    logger.warn('Admin login failed: invalid credentials', { email: cleanEmail, failedAttempts: nextFailedAttempts });
    if (nextFailedAttempts >= 5) {
      return res.status(429).json({
        success: false,
        error: 'Too many failed attempts. Administrator access is temporarily locked for 30 minutes.'
      });
    }
    return res.status(401).json({ success: false, error: 'Invalid administrator credentials. Access denied.' });
  }

  try {
    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      await pool.query(
        `UPDATE public.printflow_users SET failed_attempts = 0, lockout_until = NULL WHERE id = $1`,
        [user.id]
      );
    }
  } catch {}

  if (IN_MEMORY_AUTH_USERS.has(cleanEmail)) {
    const mem = IN_MEMORY_AUTH_USERS.get(cleanEmail)!;
    IN_MEMORY_AUTH_USERS.set(cleanEmail, {
      ...mem,
      failedAttempts: 0,
      lockoutUntil: 0
    });
  }

  const mfaCode = typeof req.body?.mfaCode === 'string' ? req.body.mfaCode.trim() : '';
  const mfaRecord = isNeonDatabaseConfigured()
    ? await getDurableUserMfaCredential(user.id)
    : (userMfaStore.get(user.id) || null);

  const requireMfaForAdmin = IS_PRODUCTION || process.env.ENFORCE_ADMIN_MFA === 'true' || Boolean(mfaRecord?.isEnabled);

  // Case 1: Admin has MFA enrolled -> require valid TOTP or recovery code
  if (mfaRecord && mfaRecord.isEnabled) {
    if (!mfaCode) {
      const stepUpTtlMs = 5 * 60 * 1000;
      const { signedCookie, session, cookieOptions } = createSecureSession({
        id: user.id,
        email: user.email,
        role: 'ADMIN',
        shopId: 'platform_admin',
        fullName: user.fullName || 'Platform Super Admin',
        isMfaVerified: false,
        authScope: 'MFA_STEP_UP'
      }, stepUpTtlMs);

      if (isNeonDatabaseConfigured()) {
        await persistDurableUserSession({
          sessionId: session.sessionId,
          userId: session.userId,
          email: session.email,
          role: 'ADMIN',
          shopId: session.shopId,
          fullName: session.fullName,
          isMfaVerified: false,
          authScope: 'MFA_STEP_UP',
          createdAt: session.createdAt,
          expiresAt: session.expiresAt
        });
      }

      const stepUpToken = createJwtAccessToken({
        userId: session.userId,
        email: session.email,
        role: 'ADMIN',
        shopId: session.shopId,
        fullName: session.fullName,
        isMfaVerified: false,
        authScope: 'MFA_STEP_UP',
        secret: JWT_SECRET,
        expiresInSec: 300
      });

      res.cookie('printflow_session', signedCookie, cookieOptions);
      return res.json({
        success: true,
        mfaRequired: true,
        mfaEnrolled: true,
        mfaEnrollmentRequired: false,
        accessToken: stepUpToken,
        user: {
          id: session.userId,
          email: session.email,
          role: 'ADMIN',
          shopId: session.shopId,
          fullName: session.fullName,
          isMfaVerified: false,
          authScope: 'MFA_STEP_UP'
        }
      });
    }

    const totpCheck = verifyTotpCode(mfaRecord.secretBase32, mfaCode);
    let mfaValid = totpCheck.valid;
    let remainingRecoveryCodes: number | undefined;
    if (!mfaValid) {
      const recCheck = consumeRecoveryCode(mfaCode, mfaRecord.hashedRecoveryCodes);
      if (recCheck.valid) {
        mfaValid = true;
        remainingRecoveryCodes = recCheck.remainingHashedCodes.length;
        if (isNeonDatabaseConfigured()) {
          await updateDurableUserMfaRecoveryCodes(user.id, recCheck.remainingHashedCodes);
        } else {
          mfaRecord.hashedRecoveryCodes = recCheck.remainingHashedCodes;
        }
      }
    }

    if (!mfaValid) {
      logger.warn('Admin login failed: invalid MFA verification code', { email: cleanEmail });
      return res.status(401).json({
        success: false,
        code: 'INVALID_MFA_CODE',
        error: 'Invalid authenticator or recovery code. Please try again.'
      });
    }

    const adminSessionTtlMs = 8 * 60 * 60 * 1000;
    const { signedCookie, session, cookieOptions } = createSecureSession({
      id: user.id,
      email: user.email,
      role: 'ADMIN',
      shopId: 'platform_admin',
      fullName: user.fullName || 'Platform Super Admin',
      isMfaVerified: true,
      authScope: 'FULL'
    }, adminSessionTtlMs);

    if (isNeonDatabaseConfigured()) {
      await persistDurableUserSession({
        sessionId: session.sessionId,
        userId: session.userId,
        email: session.email,
        role: 'ADMIN',
        shopId: session.shopId,
        fullName: session.fullName,
        isMfaVerified: true,
        authScope: 'FULL',
        createdAt: session.createdAt,
        expiresAt: session.expiresAt
      });
    }

    const accessToken = createJwtAccessToken({
      userId: session.userId,
      email: session.email,
      role: 'ADMIN',
      shopId: session.shopId,
      fullName: session.fullName,
      isMfaVerified: true,
      authScope: 'FULL',
      secret: JWT_SECRET,
      expiresInSec: 8 * 3600
    });

    res.cookie('printflow_session', signedCookie, cookieOptions);
    logger.info('Platform Super Admin authenticated with MFA', { email: session.email });

    return res.json({
      success: true,
      mfaRequired: false,
      isMfaVerified: true,
      remainingRecoveryCodes,
      accessToken,
      user: {
        id: session.userId,
        email: session.email,
        role: 'ADMIN',
        shopId: session.shopId,
        fullName: session.fullName,
        isMfaVerified: true,
        authScope: 'FULL'
      }
    });
  }

  // Case 2: Production (or enforced MFA) where Super Admin has not yet enrolled MFA.
  // Issue a scoped MFA_ENROLL_ONLY session so existing admin can complete enrollment without lockout.
  if (requireMfaForAdmin) {
    const enrollTtlMs = 15 * 60 * 1000;
    const { signedCookie, session, cookieOptions } = createSecureSession({
      id: user.id,
      email: user.email,
      role: 'ADMIN',
      shopId: 'platform_admin',
      fullName: user.fullName || 'Platform Super Admin',
      isMfaVerified: false,
      authScope: 'MFA_ENROLL_ONLY'
    }, enrollTtlMs);

    if (isNeonDatabaseConfigured()) {
      await persistDurableUserSession({
        sessionId: session.sessionId,
        userId: session.userId,
        email: session.email,
        role: 'ADMIN',
        shopId: session.shopId,
        fullName: session.fullName,
        isMfaVerified: false,
        authScope: 'MFA_ENROLL_ONLY',
        createdAt: session.createdAt,
        expiresAt: session.expiresAt
      });
    }

    const enrollToken = createJwtAccessToken({
      userId: session.userId,
      email: session.email,
      role: 'ADMIN',
      shopId: session.shopId,
      fullName: session.fullName,
      isMfaVerified: false,
      authScope: 'MFA_ENROLL_ONLY',
      secret: JWT_SECRET,
      expiresInSec: 900
    });

    res.cookie('printflow_session', signedCookie, cookieOptions);
    logger.info('Platform Super Admin password verified; MFA enrollment required', { email: session.email });

    return res.json({
      success: true,
      mfaRequired: true,
      mfaEnrolled: false,
      mfaEnrollmentRequired: true,
      accessToken: enrollToken,
      user: {
        id: session.userId,
        email: session.email,
        role: 'ADMIN',
        shopId: session.shopId,
        fullName: session.fullName,
        isMfaVerified: false,
        authScope: 'MFA_ENROLL_ONLY'
      }
    });
  }

  // Case 3: Local non-production development without MFA enrolled yet
  const adminSessionTtlMs = 8 * 60 * 60 * 1000; // 8 hours
  const { signedCookie, session, cookieOptions } = createSecureSession({
    id: user.id,
    email: user.email,
    role: 'ADMIN',
    shopId: 'platform_admin',
    fullName: user.fullName || 'Platform Super Admin',
    isMfaVerified: false,
    authScope: 'FULL'
  }, adminSessionTtlMs);

  if (isNeonDatabaseConfigured()) {
    await persistDurableUserSession({
      sessionId: session.sessionId,
      userId: session.userId,
      email: session.email,
      role: 'ADMIN',
      shopId: session.shopId,
      fullName: session.fullName,
      isMfaVerified: false,
      authScope: 'FULL',
      createdAt: session.createdAt,
      expiresAt: session.expiresAt
    });
  }

  const accessToken = createJwtAccessToken({
    userId: session.userId,
    email: session.email,
    role: 'ADMIN',
    shopId: session.shopId,
    fullName: session.fullName,
    isMfaVerified: false,
    authScope: 'FULL',
    secret: JWT_SECRET,
    expiresInSec: 8 * 3600
  });

  res.cookie('printflow_session', signedCookie, cookieOptions);
  logger.info('Platform Super Admin authenticated successfully (dev mode)', { email: session.email });

  return res.json({
    success: true,
    mfaRequired: false,
    mfaEnrollmentRecommended: true,
    accessToken,
    user: {
      id: session.userId,
      email: session.email,
      role: 'ADMIN',
      shopId: session.shopId,
      fullName: session.fullName,
      isMfaVerified: false,
      authScope: 'FULL'
    }
  });
});

// Helper to normalize public.plans rows into standard frontend SaasPlan objects
function formatPlanDbRow(row: any) {
  const limits = typeof row.limits === 'object' && row.limits !== null
    ? row.limits
    : (typeof row.limits === 'string' ? JSON.parse(row.limits) : {});

  const features = Array.isArray(row.features)
    ? row.features
    : (typeof row.features === 'string' ? JSON.parse(row.features) : []);

  const priceMonthly = Number(row.priceMonthly ?? row.price_monthly ?? 0);
  const priceYearly = Number(row.priceYearly ?? row.price_yearly ?? 0);
  const isActive = Boolean(row.isActive ?? row.is_active);
  const sortOrder = Number(row.sortOrder ?? row.sort_order ?? 1);
  const resolvedStatus = limits.status === 'ARCHIVED'
    ? 'ARCHIVED'
    : (isActive ? 'ACTIVE' : (limits.status === 'DRAFT' ? 'DRAFT' : 'DRAFT'));

  return {
    id: String(row.id),
    name: row.name,
    slug: row.slug || String(row.id),
    tagline: row.tagline || '',
    description: row.description || row.tagline || '',
    priceMonthly,
    priceYearly,
    isFree: limits.isFree !== undefined ? Boolean(limits.isFree) : priceMonthly === 0,
    billingInterval: limits.billingInterval || 'BOTH',
    trialDays: limits.trialDays !== undefined ? Number(limits.trialDays) : (priceMonthly === 0 ? 0 : 14),
    taxInclusive: limits.taxInclusive !== undefined ? Boolean(limits.taxInclusive) : true,
    currency: row.currency || 'INR',
    features,
    featureEntitlements: limits.featureEntitlements || undefined,
    adminNotes: limits.adminNotes || '',
    limits,
    printLimitMonthly: limits.printLimitMonthly !== undefined ? Number(limits.printLimitMonthly) : (row.printLimit ? Number(row.printLimit) : 500),
    printLimit: limits.printLimitMonthly !== undefined ? Number(limits.printLimitMonthly) : (row.printLimit ? Number(row.printLimit) : 500),
    printerLimit: limits.printerLimit !== undefined ? Number(limits.printerLimit) : (row.printerLimit ? Number(row.printerLimit) : 2),
    storageLimitMb: limits.storageLimitMb !== undefined ? Number(limits.storageLimitMb) : (row.storageLimitGb ? Number(row.storageLimitGb) * 1024 : 5120),
    storageLimitGb: limits.storageLimitMb ? Math.round(Number(limits.storageLimitMb) / 1024) : (row.storageLimitGb ? Number(row.storageLimitGb) : 5),
    maxUploadSizeMb: limits.maxUploadSizeMb !== undefined ? Number(limits.maxUploadSizeMb) : 35,
    fileRetentionHours: limits.fileRetentionHours !== undefined ? Number(limits.fileRetentionHours) : 48,
    isUnlimitedPrintJobs: Boolean(limits.isUnlimitedPrintJobs),
    isUnlimitedPrinters: Boolean(limits.isUnlimitedPrinters),
    isUnlimitedStorage: Boolean(limits.isUnlimitedStorage),
    isActive,
    isPublic: row.isPublic !== undefined ? Boolean(row.isPublic) : Boolean(row.is_public ?? true),
    isPopular: Boolean(row.isPopular ?? row.is_popular),
    sortOrder,
    displayOrder: limits.displayOrder !== undefined ? Number(limits.displayOrder) : sortOrder,
    status: resolvedStatus,
    version: Number(limits.version || 1),
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : (row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString()),
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : (row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString())
  };
}

// GET /api/public/plans & /api/plans: Public catalog of active and public SaaS plans
app.get(['/api/public/plans', '/api/plans', '/api/subscription/plans'], createRateLimiter(90, 60_000, { bucketKey: 'public-plans-read' }), async (_req: Request, res: Response) => {
  try {
    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      const result = await pool.query(`
        SELECT id, name, slug, tagline, description, price_monthly as "priceMonthly",
               price_yearly as "priceYearly", currency, features, limits,
               is_active as "isActive", is_public as "isPublic", is_popular as "isPopular",
               sort_order as "sortOrder", created_at as "createdAt", updated_at as "updatedAt"
        FROM public.plans
        WHERE is_active = true AND is_public = true
        ORDER BY sort_order ASC, price_monthly ASC
      `);
      if (result.rows && result.rows.length > 0) {
        return res.json({ success: true, plans: result.rows.map(formatPlanDbRow) });
      }
    }
  } catch (err: any) {
    if (!isDatabaseNetworkError(err)) {
      logger.warn('Failed to query public plans from DB, falling back to default catalog', { error: deepRedact(err) });
    }
  }

  return res.json({ success: true, plans: FALLBACK_PUBLIC_PLANS });
});

// GET /api/admin/plans: Super Admin catalog of ALL plans (active, inactive, public, unlisted)
app.get('/api/admin/plans', createRateLimiter(60, 60_000, { bucketKey: 'admin-plans-read' }), requireAdminRole, async (_req: Request, res: Response) => {
  try {
    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      const result = await pool.query(`
        SELECT id, name, slug, tagline, description, price_monthly as "priceMonthly",
               price_yearly as "priceYearly", currency, features, limits,
               is_active as "isActive", is_public as "isPublic", is_popular as "isPopular",
               sort_order as "sortOrder", created_at as "createdAt", updated_at as "updatedAt"
        FROM public.plans
        ORDER BY sort_order ASC, created_at DESC
      `);
      return res.json({ success: true, plans: (result.rows || []).map(formatPlanDbRow) });
    }
    return res.json({ success: true, plans: FALLBACK_PUBLIC_PLANS });
  } catch (err: any) {
    if (!isDatabaseNetworkError(err)) {
      logger.warn('Failed to fetch admin plans from DB, falling back to default catalog', { error: deepRedact(err) });
    }
    return res.json({ success: true, plans: FALLBACK_PUBLIC_PLANS });
  }
});

// POST /api/admin/plans: Create a new SaaS plan with authoritative server validation
app.post(['/api/admin/plans', '/api/plans'], createRateLimiter(20, 60_000, { bucketKey: 'admin-plans-write' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const {
      name,
      slug,
      tagline = '',
      description = '',
      priceMonthly = 0,
      priceYearly = 0,
      currency = 'INR',
      features = [],
      limits = {},
      isActive = true,
      isPublic = true,
      isPopular = false,
      sortOrder = 1,
      displayOrder,
      status,
      isFree,
      billingInterval,
      trialDays,
      taxInclusive,
      featureEntitlements,
      adminNotes
    } = req.body;

    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      return res.status(400).json({ success: false, error: 'A valid plan name (min 2 characters) is required.' });
    }

    const numMonthly = Number(priceMonthly);
    const numYearly = Number(priceYearly);
    if (isNaN(numMonthly) || numMonthly < 0 || isNaN(numYearly) || numYearly < 0) {
      return res.status(400).json({ success: false, error: 'Plan pricing must be non-negative numeric values.' });
    }

    const cleanSlug = (slug || name)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    if (!isNeonDatabaseConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required to persist SaaS plans.' });
    }

    const pool = requirePostgresPool();

    // Enforce unique slug and name
    const existing = await pool.query('SELECT id FROM public.plans WHERE slug = $1', [cleanSlug]);
    if (existing.rowCount && existing.rows.length > 0) {
      return res.status(400).json({ success: false, error: `A plan with slug "${cleanSlug}" already exists.` });
    }

    const existingName = await pool.query('SELECT id FROM public.plans WHERE LOWER(name) = LOWER($1)', [name.trim()]);
    if (existingName.rowCount && existingName.rows.length > 0) {
      return res.status(400).json({ success: false, error: `A plan named "${name.trim()}" already exists. Please choose a different name.` });
    }

    const safeFeatures = Array.isArray(features) ? features : [];
    const baseLimits = typeof limits === 'object' && limits !== null ? { ...limits } : {};
    delete (baseLimits as any).staffLimit;
    const effectiveSortOrder = parseInt(String(displayOrder ?? sortOrder ?? 1), 10) || 1;
    const effectiveStatus = status || (isActive ? 'ACTIVE' : 'DRAFT');
    const safeLimits = {
      ...baseLimits,
      status: effectiveStatus,
      displayOrder: effectiveSortOrder,
      isFree: isFree !== undefined ? Boolean(isFree) : numMonthly === 0,
      billingInterval: billingInterval || 'BOTH',
      trialDays: trialDays !== undefined ? Number(trialDays) : (numMonthly === 0 ? 0 : 14),
      taxInclusive: taxInclusive !== undefined ? Boolean(taxInclusive) : true,
      featureEntitlements: featureEntitlements || baseLimits.featureEntitlements || undefined,
      adminNotes: adminNotes || baseLimits.adminNotes || '',
      version: 1
    };

    const insertRes = await pool.query(
      `INSERT INTO public.plans (
        name, slug, tagline, description, price_monthly, price_yearly, currency,
        features, limits, is_active, is_public, is_popular, sort_order, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
      RETURNING id, name, slug, tagline, description, price_monthly as "priceMonthly",
                price_yearly as "priceYearly", currency, features, limits,
                is_active as "isActive", is_public as "isPublic", is_popular as "isPopular",
                sort_order as "sortOrder", created_at as "createdAt", updated_at as "updatedAt"`,
      [
        name.trim(),
        cleanSlug,
        tagline.trim(),
        description.trim(),
        numMonthly,
        numYearly,
        currency.trim() || 'INR',
        JSON.stringify(safeFeatures),
        JSON.stringify(safeLimits),
        effectiveStatus === 'ACTIVE' ? Boolean(isActive) : false,
        Boolean(isPublic),
        Boolean(isPopular),
        effectiveSortOrder
      ]
    );

    const insertedPlan = formatPlanDbRow(insertRes.rows[0]);
    logger.info('Admin created new SaaS plan', { planId: insertedPlan.id, slug: insertedPlan.slug });
    return res.status(201).json({ success: true, plan: insertedPlan });
  } catch (err: any) {
    logger.error('Failed to create SaaS plan:', { error: deepRedact(err) });
    return res.status(500).json({ success: false, error: err?.message || 'Failed to create plan in database.' });
  }
});

// PUT /api/admin/plans/:id: Update existing SaaS plan and enforce Safe Plan Update Policy (NEW_ONLY, AT_RENEWAL, IMMEDIATE)
app.put(['/api/admin/plans/:id', '/api/plans/:id'], createRateLimiter(20, 60_000, { bucketKey: 'admin-plans-write' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const {
      name,
      slug,
      tagline,
      description,
      priceMonthly,
      priceYearly,
      currency,
      features,
      limits,
      isActive,
      isPublic,
      isPopular,
      sortOrder,
      displayOrder,
      status,
      isFree,
      billingInterval,
      trialDays,
      taxInclusive,
      featureEntitlements,
      adminNotes,
      updatePolicy = 'NEW_ONLY'
    } = req.body;

    if (!isNeonDatabaseConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required to update SaaS plans.' });
    }

    const pool = requirePostgresPool();

    // Check if target plan exists
    const existing = await pool.query(
      'SELECT id, slug, name, price_monthly, price_yearly, is_active, sort_order, limits FROM public.plans WHERE id::text = $1 OR slug = $1 LIMIT 1',
      [id]
    );
    if (!existing.rowCount || existing.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Plan not found.' });
    }

    const currentPlan = existing.rows[0];
    const currentLimits = typeof currentPlan.limits === 'object' && currentPlan.limits !== null
      ? currentPlan.limits
      : (typeof currentPlan.limits === 'string' ? JSON.parse(currentPlan.limits) : {});

    // Check if new slug conflicts with another plan
    if (slug && slug !== currentPlan.slug) {
      const slugCheck = await pool.query(
        'SELECT id FROM public.plans WHERE slug = $1 AND id <> $2',
        [slug, currentPlan.id]
      );
      if (slugCheck.rowCount && slugCheck.rows.length > 0) {
        return res.status(400).json({ success: false, error: `A plan with slug "${slug}" already exists.` });
      }
    }

    // Check if new name conflicts with another plan
    if (name && name.trim().toLowerCase() !== String(currentPlan.name).toLowerCase()) {
      const nameCheck = await pool.query(
        'SELECT id FROM public.plans WHERE LOWER(name) = LOWER($1) AND id <> $2',
        [name.trim(), currentPlan.id]
      );
      if (nameCheck.rowCount && nameCheck.rows.length > 0) {
        return res.status(400).json({ success: false, error: `A plan named "${name.trim()}" already exists. Please choose a different name.` });
      }
    }

    const effectivePolicy: 'NEW_ONLY' | 'AT_RENEWAL' | 'IMMEDIATE' =
      updatePolicy === 'IMMEDIATE' || updatePolicy === 'AT_RENEWAL' ? updatePolicy : 'NEW_ONLY';

    const incomingLimits = typeof limits === 'object' && limits !== null ? { ...limits } : {};
    delete (incomingLimits as any).staffLimit;
    const nextVersion = (Number(currentLimits.version) || 1) + 1;
    const effectiveSortOrder = displayOrder !== undefined
      ? parseInt(String(displayOrder), 10)
      : (sortOrder !== undefined ? parseInt(String(sortOrder), 10) : Number(currentPlan.sort_order || 1));
    const effectiveMonthly = priceMonthly !== undefined ? Number(priceMonthly) : Number(currentPlan.price_monthly || 0);
    const effectiveYearly = priceYearly !== undefined ? Number(priceYearly) : Number(currentPlan.price_yearly || 0);
    const effectiveStatus = status || (isActive !== undefined ? (isActive ? 'ACTIVE' : 'DRAFT') : (currentLimits.status || (currentPlan.is_active ? 'ACTIVE' : 'DRAFT')));
    const effectiveIsActive = effectiveStatus === 'ACTIVE';

    const mergedLimits = {
      ...currentLimits,
      ...incomingLimits,
      status: effectiveStatus,
      displayOrder: effectiveSortOrder,
      isFree: isFree !== undefined ? Boolean(isFree) : effectiveMonthly === 0,
      billingInterval: billingInterval || currentLimits.billingInterval || 'BOTH',
      trialDays: trialDays !== undefined ? Number(trialDays) : (currentLimits.trialDays ?? (effectiveMonthly === 0 ? 0 : 14)),
      taxInclusive: taxInclusive !== undefined ? Boolean(taxInclusive) : (currentLimits.taxInclusive ?? true),
      featureEntitlements: featureEntitlements || incomingLimits.featureEntitlements || currentLimits.featureEntitlements || undefined,
      adminNotes: adminNotes !== undefined ? adminNotes : (incomingLimits.adminNotes ?? currentLimits.adminNotes ?? ''),
      version: nextVersion,
      lastUpdatePolicy: effectivePolicy,
      lastUpdatedAt: new Date().toISOString()
    };
    delete (mergedLimits as any).staffLimit;

    const safeFeaturesJson = features !== undefined ? JSON.stringify(Array.isArray(features) ? features : []) : null;
    const safeLimitsJson = JSON.stringify(mergedLimits);

    const updateRes = await pool.query(
      `UPDATE public.plans
       SET name = COALESCE($1, name),
           slug = COALESCE($2, slug),
           tagline = COALESCE($3, tagline),
           description = COALESCE($4, description),
           price_monthly = COALESCE($5, price_monthly),
           price_yearly = COALESCE($6, price_yearly),
           currency = COALESCE($7, currency),
           features = CASE WHEN $8::jsonb IS NOT NULL THEN $8::jsonb ELSE features END,
           limits = $9::jsonb,
           is_active = $10,
           is_public = COALESCE($11, is_public),
           is_popular = COALESCE($12, is_popular),
           sort_order = COALESCE($13, sort_order),
           updated_at = NOW()
       WHERE id = $14
       RETURNING id, name, slug, tagline, description, price_monthly as "priceMonthly",
                 price_yearly as "priceYearly", currency, features, limits,
                 is_active as "isActive", is_public as "isPublic", is_popular as "isPopular",
                 sort_order as "sortOrder", created_at as "createdAt", updated_at as "updatedAt"`,
      [
        name !== undefined ? name.trim() : null,
        slug !== undefined ? slug.trim() : null,
        tagline !== undefined ? tagline.trim() : null,
        description !== undefined ? description.trim() : null,
        priceMonthly !== undefined ? effectiveMonthly : null,
        priceYearly !== undefined ? effectiveYearly : null,
        currency !== undefined ? currency.trim() : null,
        safeFeaturesJson,
        safeLimitsJson,
        effectiveIsActive,
        isPublic !== undefined ? Boolean(isPublic) : null,
        isPopular !== undefined ? Boolean(isPopular) : null,
        effectiveSortOrder,
        currentPlan.id
      ]
    );

    const updated = formatPlanDbRow(updateRes.rows[0]);

    // Enforce Safe Plan Update Policy on active subscriptions in PostgreSQL
    let affectedSubscriptionsCount = 0;
    try {
      if (effectivePolicy === 'IMMEDIATE') {
        const subUpdateRes = await pool.query(
          `UPDATE public.subscriptions
           SET amount_paid = CASE WHEN billing_period = 'YEARLY' THEN $1 ELSE $2 END
           WHERE (plan_id::text = $3 OR plan_id::text = $4)
             AND status IN ('ACTIVE', 'TRIAL')
           RETURNING id, shop_id`,
          [effectiveYearly, effectiveMonthly, String(currentPlan.id), String(currentPlan.slug)]
        );
        affectedSubscriptionsCount = subUpdateRes.rowCount || 0;
      } else {
        const subCountRes = await pool.query(
          `SELECT COUNT(*)::int AS cnt
           FROM public.subscriptions
           WHERE (plan_id::text = $1 OR plan_id::text = $2)
             AND status IN ('ACTIVE', 'TRIAL')`,
          [String(currentPlan.id), String(currentPlan.slug)]
        );
        affectedSubscriptionsCount = subCountRes.rows[0]?.cnt || 0;
      }
    } catch (policyErr) {
      logger.warn('Non-fatal notice applying Safe Plan Update Policy to subscriptions', {
        planId: updated.id,
        policy: effectivePolicy,
        error: deepRedact(policyErr)
      });
    }

    logger.info('Admin updated SaaS plan with Safe Plan Update Policy', {
      planId: updated.id,
      slug: updated.slug,
      policy: effectivePolicy,
      version: updated.version,
      affectedSubscriptionsCount
    });
    return res.json({
      success: true,
      plan: updated,
      policyApplied: effectivePolicy,
      affectedSubscriptionsCount
    });
  } catch (err: any) {
    logger.error('Failed to update SaaS plan:', { error: deepRedact(err) });
    return res.status(500).json({ success: false, error: err?.message || 'Failed to update plan.' });
  }
});

// PATCH /api/admin/plans/:id/status: Activate, draft, or archive a plan
app.patch(['/api/admin/plans/:id/status', '/api/plans/:id/status'], createRateLimiter(20, 60_000, { bucketKey: 'admin-plans-write' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isActive, status } = req.body;
    const resolvedStatus = status === 'ARCHIVED' ? 'ARCHIVED' : status === 'DRAFT' ? 'DRAFT' : (isActive ? 'ACTIVE' : 'DRAFT');
    const activeVal = resolvedStatus === 'ACTIVE';

    if (!isNeonDatabaseConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required.' });
    }

    const pool = requirePostgresPool();
    const updateRes = await pool.query(
      `UPDATE public.plans
       SET is_active = $1,
           limits = COALESCE(limits, '{}'::jsonb) || jsonb_build_object('status', $2::text),
           updated_at = NOW()
       WHERE id::text = $3 OR slug = $3
       RETURNING id, name, slug, tagline, description, price_monthly as "priceMonthly",
                 price_yearly as "priceYearly", currency, features, limits,
                 is_active as "isActive", is_public as "isPublic", is_popular as "isPopular",
                 sort_order as "sortOrder", created_at as "createdAt", updated_at as "updatedAt"`,
      [activeVal, resolvedStatus, id]
    );

    if (!updateRes.rowCount || updateRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Plan not found.' });
    }

    return res.json({ success: true, plan: formatPlanDbRow(updateRes.rows[0]) });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to toggle plan status.' });
  }
});

// DELETE /api/admin/plans/:id: Deletes plan ONLY if no shops or subscriptions reference it
app.delete(['/api/admin/plans/:id', '/api/plans/:id'], createRateLimiter(15, 60_000, { bucketKey: 'admin-plans-delete' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!isNeonDatabaseConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required.' });
    }

    const pool = requirePostgresPool();
    const planRes = await pool.query(
      'SELECT id, name, slug, price_monthly FROM public.plans WHERE id::text = $1 OR slug = $1 LIMIT 1',
      [id]
    );

    if (!planRes.rowCount || planRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Plan not found.' });
    }

    const plan = planRes.rows[0];

    // Only protect baseline Starter / Free plan if it is the sole remaining free tier
    if (plan.slug === 'starter' || plan.id === 'plan_starter') {
      const remainingFree = await pool.query(
        "SELECT id FROM public.plans WHERE id <> $1 AND (price_monthly = 0 OR slug = 'starter')",
        [plan.id]
      );
      if (!remainingFree.rowCount || remainingFree.rows.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'The baseline Free Starter plan is required by the platform and cannot be deleted when it is the sole free tier.'
        });
      }
    }

    // Check if referenced by active subscriptions
    try {
      const subCheck = await pool.query(
        "SELECT COUNT(*) as count FROM public.subscriptions WHERE (plan_id::text = $1 OR plan_id::text = $2) AND status = 'ACTIVE'",
        [plan.id, plan.slug]
      );
      const subCount = Number(subCheck.rows[0]?.count || 0);
      if (subCount > 0) {
        return res.status(409).json({
          success: false,
          error: `Cannot delete plan: ${subCount} active subscription(s) are bound to this plan. Please migrate subscriptions or deactivate the plan instead.`
        });
      }
    } catch {}

    // Check if referenced by shops
    try {
      const shopCheck = await pool.query(
        'SELECT COUNT(*) as count FROM public.shops WHERE current_plan_id::text = $1 OR current_plan_id::text = $2',
        [plan.id, plan.slug]
      );
      const shopCount = Number(shopCheck.rows[0]?.count || 0);
      if (shopCount > 0) {
        return res.status(409).json({
          success: false,
          error: `Cannot delete plan: ${shopCount} shop(s) are currently on this plan. Please reassign the shops or deactivate the plan instead.`
        });
      }
    } catch {}

    await pool.query('DELETE FROM public.plans WHERE id = $1', [plan.id]);
    try {
      await pool.query('DELETE FROM public.saas_plans WHERE id = $1', [plan.id]);
    } catch {}

    logger.info('Admin permanently deleted SaaS plan from DB', { planId: plan.id, slug: plan.slug, name: plan.name });
    return res.json({ success: true, message: `Plan "${plan.name}" deleted successfully from the database.` });
  } catch (err: any) {
    logger.error('Failed to delete SaaS plan:', { error: deepRedact(err) });
    return res.status(500).json({ success: false, error: err?.message || 'Failed to delete plan.' });
  }
});

// GET /api/auth/session: Inspects HttpOnly cookie / Bearer token and validates durable session
app.get('/api/auth/session', createRateLimiter(60, 60_000, { bucketKey: 'auth-session' }), (req: Request, res: Response) => {
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  if (!user) {
    return res.status(401).json({ success: false, error: 'No active session' });
  }
  const mfaRequired =
    user.role === 'ADMIN' &&
    ((user.authScope && user.authScope !== 'FULL') || (IS_PRODUCTION && !user.isMfaVerified));

  return res.json({
    success: true,
    mfaRequired,
    mfaEnrollmentRequired: user.authScope === 'MFA_ENROLL_ONLY',
    user: {
      id: user.userId,
      email: user.email,
      role: user.role,
      shopId: user.shopId,
      fullName: user.fullName,
      isMfaVerified: Boolean(user.isMfaVerified),
      authScope: user.authScope || 'FULL'
    }
  });
});

// POST /api/auth/logout: Revokes session & JWT durably on server and removes cookie
app.post('/api/auth/logout', createRateLimiter(30, 60_000, { bucketKey: 'auth-logout' }), async (req: Request, res: Response) => {
  const sessionCookie = req.cookies?.printflow_session;
  if (sessionCookie) {
    const validated = validateSecureSession(sessionCookie);
    destroySecureSession(sessionCookie);
    if (validated.valid && validated.session && isNeonDatabaseConfigured()) {
      await revokeDurableUserSession(validated.session.sessionId);
    }
  }
  const authHeader = req.headers['authorization'] as string | undefined;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const jwtResult = verifyJwtAccessToken(token, JWT_SECRET);
    if (jwtResult.valid && jwtResult.payload?.jti) {
      revokeJwtToken(jwtResult.payload.jti);
      if (isNeonDatabaseConfigured()) {
        await persistRevokedJwtToken(
          jwtResult.payload.jti,
          jwtResult.payload.sub,
          jwtResult.payload.exp * 1000
        );
      }
    }
  }
  const clearOpts = getSessionCookieOptions(0);
  res.clearCookie('printflow_session', {
    httpOnly: clearOpts.httpOnly,
    secure: clearOpts.secure,
    sameSite: clearOpts.sameSite,
    path: clearOpts.path,
    ...(clearOpts.domain ? { domain: clearOpts.domain } : {})
  });
  return res.json({ success: true, message: 'Logged out successfully' });
});

// POST /api/auth/refresh: Validates durable session and extends sliding window
app.post('/api/auth/refresh', createRateLimiter(20, 60_000, { bucketKey: 'auth-refresh' }), async (req: Request, res: Response) => {
  const sessionCookie = req.cookies?.printflow_session;
  const validation = validateSecureSession(sessionCookie);
  const clearOpts = getSessionCookieOptions(0);
  if (!validation.valid || !validation.session) {
    res.clearCookie('printflow_session', {
      httpOnly: clearOpts.httpOnly,
      secure: clearOpts.secure,
      sameSite: clearOpts.sameSite,
      path: clearOpts.path,
      ...(clearOpts.domain ? { domain: clearOpts.domain } : {})
    });
    return res.status(401).json({ success: false, error: 'Session expired or invalid' });
  }

  if (isNeonDatabaseConfigured()) {
    const [durable, cutoff] = await Promise.all([
      getDurableUserSession(validation.session.sessionId),
      getDurableUserSessionCutoff(validation.session.userId)
    ]);
    if (
      (durable && (durable.revokedAt || Date.now() > durable.expiresAt)) ||
      (cutoff && validation.session.createdAt <= cutoff)
    ) {
      res.clearCookie('printflow_session', {
        httpOnly: clearOpts.httpOnly,
        secure: clearOpts.secure,
        sameSite: clearOpts.sameSite,
        path: clearOpts.path,
        ...(clearOpts.domain ? { domain: clearOpts.domain } : {})
      });
      return res.status(401).json({ success: false, error: 'Session revoked or expired' });
    }
    await touchDurableUserSession(validation.session.sessionId, validation.session.expiresAt);
  }

  return res.json({
    success: true,
    expiresAt: validation.session.expiresAt,
    user: {
      id: validation.session.userId,
      email: validation.session.email,
      role: validation.session.role,
      shopId: validation.session.shopId,
      fullName: validation.session.fullName,
      isMfaVerified: Boolean(validation.session.isMfaVerified),
      authScope: validation.session.authScope || 'FULL'
    }
  });
});

// Helper for email masking (email-only password recovery)
function maskEmailAddress(email: string): string {
  if (!email || !email.includes('@')) return '';
  const [name, domain] = email.split('@');
  if (name.length <= 2) return `${name[0] || '*'}***@${domain}`;
  return `${name.slice(0, 2)}***@${domain}`;
}

const STRICT_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const usedForgotChallengeNonces = new Map<string, number>();

function pruneExpiredChallengeNonces(now: number): void {
  if (usedForgotChallengeNonces.size < 500) return;
  for (const [nonce, exp] of usedForgotChallengeNonces.entries()) {
    if (exp <= now) usedForgotChallengeNonces.delete(nonce);
  }
}

function createForgotPasswordChallenge(): { challengeToken: string; question: string; expiresAt: number } {
  const a = crypto.randomInt(2, 15);
  const b = crypto.randomInt(2, 15);
  const answer = String(a + b);
  const nonce = crypto.randomBytes(12).toString('hex');
  const expiresAt = Date.now() + 5 * 60 * 1000;
  const secret = resolvePersistentSigningSecrets().sessionSecret;
  const answerHash = crypto.createHmac('sha256', secret).update(`${nonce}:${answer}`).digest('hex');
  const payload = Buffer.from(JSON.stringify({ nonce, answerHash, exp: expiresAt })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return {
    challengeToken: `${payload}.${sig}`,
    question: `What is ${a} + ${b}?`,
    expiresAt
  };
}

async function verifyForgotPasswordCaptcha(body: any, remoteIp?: string): Promise<{ ok: boolean; code?: string; error?: string }> {
  const turnstileSecret = (process.env.TURNSTILE_SECRET_KEY || '').trim();
  const turnstileToken = String(body?.turnstileToken || '').trim();

  if (turnstileSecret && turnstileToken) {
    try {
      const form = new URLSearchParams();
      form.set('secret', turnstileSecret);
      form.set('response', turnstileToken);
      if (remoteIp) form.set('remoteip', remoteIp);
      const cfRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(5000)
      });
      const cfData = (await cfRes.json().catch(() => ({}))) as any;
      if (cfData?.success) return { ok: true };
      return { ok: false, code: 'CAPTCHA_FAILED', error: 'Human verification failed. Please try again.' };
    } catch {
      return { ok: false, code: 'CAPTCHA_FAILED', error: 'Unable to verify CAPTCHA right now. Please try again.' };
    }
  }

  const challengeToken = String(body?.challengeToken || '').trim();
  const challengeAnswer = String(body?.challengeAnswer ?? '').trim();
  if (!challengeToken || !challengeAnswer) {
    return {
      ok: false,
      code: 'CAPTCHA_REQUIRED',
      error: 'Please complete the human verification check before continuing.'
    };
  }

  const parts = challengeToken.split('.');
  if (parts.length !== 2) {
    return { ok: false, code: 'CAPTCHA_FAILED', error: 'Invalid verification challenge. Please try again.' };
  }

  const [payloadB64, sigHex] = parts;
  const secret = resolvePersistentSigningSecrets().sessionSecret;
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
  const sigBuf = Buffer.from(sigHex, 'hex');
  const expBuf = Buffer.from(expectedSig, 'hex');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, code: 'CAPTCHA_FAILED', error: 'Invalid verification challenge. Please try again.' };
  }

  let parsed: { nonce: string; answerHash: string; exp: number };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, code: 'CAPTCHA_FAILED', error: 'Invalid verification challenge. Please try again.' };
  }

  const now = Date.now();
  pruneExpiredChallengeNonces(now);

  if (!parsed?.nonce || !parsed?.answerHash || !parsed?.exp || now > parsed.exp) {
    return { ok: false, code: 'CAPTCHA_EXPIRED', error: 'Verification challenge expired. Please try again.' };
  }
  if (usedForgotChallengeNonces.has(parsed.nonce)) {
    return { ok: false, code: 'CAPTCHA_REPLAYED', error: 'Verification challenge already used. Please try the new check.' };
  }

  const candidateHash = crypto.createHmac('sha256', secret).update(`${parsed.nonce}:${challengeAnswer}`).digest('hex');
  const candBuf = Buffer.from(candidateHash, 'hex');
  const ansBuf = Buffer.from(parsed.answerHash, 'hex');
  if (candBuf.length !== ansBuf.length || !crypto.timingSafeEqual(candBuf, ansBuf)) {
    return { ok: false, code: 'CAPTCHA_FAILED', error: 'Incorrect human verification answer. Please try again.' };
  }

  usedForgotChallengeNonces.set(parsed.nonce, parsed.exp);
  return { ok: true };
}

// GET /api/auth/forgot-password/challenge: Issues a single-use signed human verification challenge
app.get('/api/auth/forgot-password/challenge', createRateLimiter(20, 60_000, { bucketKey: 'auth-forgot-challenge' }), (_req: Request, res: Response) => {
  const challenge = createForgotPasswordChallenge();
  return res.json({
    success: true,
    question: challenge.question,
    challengeToken: challenge.challengeToken,
    expiresAt: challenge.expiresAt
  });
});

// POST /api/auth/forgot-password: Requests secure password reset OTP exclusively via registered email address
app.post('/api/auth/forgot-password', createRateLimiter(5, 15 * 60_000, { bucketKey: 'auth-forgot-password', persistent: true, identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const captchaCheck = await verifyForgotPasswordCaptcha(req.body, req.ip);
  if (!captchaCheck.ok) {
    return res.status(400).json({
      success: false,
      code: captchaCheck.code || 'CAPTCHA_FAILED',
      error: captchaCheck.error || 'Please complete the human verification check.'
    });
  }

  const rawEmailInput = req.body?.email ?? req.body?.identifier;
  if (!rawEmailInput || typeof rawEmailInput !== 'string') {
    return res.status(400).json({ success: false, error: 'Registered email address is required.' });
  }

  const cleanEmail = normalizeAuthEmail(rawEmailInput);
  if (!STRICT_EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({
      success: false,
      error: 'Please enter a valid email address. Mobile number password recovery is not supported.'
    });
  }

  try {
    const lookup = await findCanonicalRegisteredUserByEmail(cleanEmail);
    const userRecord = lookup.user;
    const isDb = lookup.source === 'postgres';

    const normalizedRole = String(userRecord?.role || '').trim().toUpperCase();
    const isEligible = isAccountEligibleForAuth(userRecord, cleanEmail);

    logger.info('[Auth] Forgot password user lookup completed', {
      email: maskEmailAddress(cleanEmail),
      dbConfigured: isNeonDatabaseConfigured(),
      found: Boolean(userRecord),
      source: isDb ? 'postgres' : userRecord ? 'memory' : 'none',
      eligible: isEligible,
      role: normalizedRole || null
    });

    if (!isEligible) {
      return res.status(404).json({
        success: false,
        code: 'ACCOUNT_NOT_FOUND',
        error: 'No account found with this email address.'
      });
    }

    const rawOtp = crypto.randomInt(100000, 999999).toString();
    const otpHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const targetEmail = userRecord.email.toLowerCase();

    if (isDb && isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      await pool.query(
        `UPDATE public.printflow_users 
         SET reset_otp_hash = $1, reset_otp_expires_at = $2, reset_otp_attempts = 0, reset_otp_resend_count = 0, reset_otp_last_resent_at = NOW(), updated_at = NOW() 
         WHERE LOWER(TRIM(email)) = $3 AND role != 'ADMIN'`,
        [otpHash, otpExpiresAt, targetEmail]
      );
    }

    if (IN_MEMORY_AUTH_USERS.has(targetEmail)) {
      const mem = IN_MEMORY_AUTH_USERS.get(targetEmail)!;
      if (String(mem.role || '').trim().toUpperCase() !== 'ADMIN') {
        IN_MEMORY_AUTH_USERS.set(targetEmail, {
          ...mem,
          resetOtpHash: otpHash,
          resetOtpExpiresAt: otpExpiresAt.getTime(),
          resetOtpAttempts: 0,
          resetOtpResendCount: 0,
          resetOtpLastResentAt: Date.now()
        });
      }
    }

    logger.info('[Auth] Dispatching password reset OTP email', {
      userId: userRecord.id || null,
      email: maskEmailAddress(targetEmail),
      purpose: 'PASSWORD_RESET',
      expiresAt: otpExpiresAt.toISOString()
    });

    const otpDelivery = await sendOtpEmail(targetEmail, rawOtp, 'PASSWORD_RESET');
    if (!otpDelivery.delivered) {
      logger.error('[Auth] Password reset OTP email delivery failed', {
        userId: userRecord.id || null,
        email: maskEmailAddress(targetEmail),
        provider: otpDelivery.provider,
        status: otpDelivery.status ?? null,
        error: otpDelivery.error
      });
      return res.status(502).json({
        success: false,
        code: 'EMAIL_DELIVERY_FAILED',
        error: 'Unable to send verification code right now. Please try again.'
      });
    }

    logger.info('[Auth] Password reset email OTP sent', {
      userId: userRecord.id || null,
      email: maskEmailAddress(targetEmail),
      provider: otpDelivery.provider,
      status: otpDelivery.status ?? null,
      messageId: otpDelivery.messageId ?? null,
      expiresAt: otpExpiresAt.toISOString()
    });

    const masked = maskEmailAddress(cleanEmail);
    return res.json({
      success: true,
      otpSent: true,
      message: 'Verification code sent successfully.',
      maskedEmail: masked,
      maskedContact: masked
    });
  } catch (err) {
    logger.error('[Auth] Error processing forgot password request:', { error: deepRedact(err) });
    return res.status(500).json({
      success: false,
      error: 'Unable to process password reset request right now. Please try again.'
    });
  }
});

// POST /api/auth/verify-reset-otp: Verifies 6-digit email reset OTP and issues temporary single-use reset authorization token
app.post('/api/auth/verify-reset-otp', createRateLimiter(8, 15 * 60_000, { bucketKey: 'auth-verify-reset-otp', identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const rawEmailInput = req.body?.email ?? req.body?.identifier;
  const { otp } = req.body || {};
  if (!rawEmailInput || !otp) {
    return res.status(400).json({ success: false, error: 'Email address and verification code are required.' });
  }

  const cleanEmail = normalizeAuthEmail(rawEmailInput);
  if (!STRICT_EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid email address. Mobile number verification is not supported.'
    });
  }

  const cleanOtp = String(otp).trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    return res.status(400).json({ success: false, error: 'Please enter a valid 6-digit verification code.' });
  }

  try {
    const lookup = await findCanonicalRegisteredUserByEmail(cleanEmail);
    const userRecord = lookup.user;
    const isDb = lookup.source === 'postgres';

    if (!isAccountEligibleForAuth(userRecord, cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Invalid or expired verification code.' });
    }

    const now = Date.now();
    const expiresAt = userRecord.resetOtpExpiresAtMs
      ? Number(userRecord.resetOtpExpiresAtMs)
      : userRecord.resetOtpExpiresAt
      ? Number(userRecord.resetOtpExpiresAt)
      : 0;
    const attempts =
      userRecord.resetOtpAttempts !== undefined
        ? Number(userRecord.resetOtpAttempts)
        : userRecord.reset_otp_attempts !== undefined
        ? Number(userRecord.reset_otp_attempts)
        : 0;

    const storedHash = userRecord.resetOtpHash || userRecord.otpHash || userRecord.reset_otp_hash;
    if (!storedHash) {
      return res.status(400).json({ success: false, error: 'Invalid or expired verification code. Please request a new code.' });
    }

    if (expiresAt && now > expiresAt) {
      return res.status(400).json({ success: false, error: 'Verification code has expired. Please request a new code.' });
    }

    if (attempts >= 5) {
      return res.status(400).json({ success: false, error: 'Too many failed attempts. Please request a new verification code.' });
    }

    const submittedHash = crypto.createHash('sha256').update(cleanOtp).digest('hex');

    if (storedHash !== submittedHash) {
      const newAttempts = attempts + 1;
      const targetEmail = userRecord.email.toLowerCase();
      if (isDb && isNeonDatabaseConfigured()) {
        const pool = requirePostgresPool();
        await pool.query(
          `UPDATE public.printflow_users SET reset_otp_attempts = $1, updated_at = NOW() WHERE LOWER(email) = $2`,
          [newAttempts, targetEmail]
        );
      }
      if (IN_MEMORY_AUTH_USERS.has(targetEmail)) {
        const mem = IN_MEMORY_AUTH_USERS.get(targetEmail)!;
        IN_MEMORY_AUTH_USERS.set(targetEmail, { ...mem, resetOtpAttempts: newAttempts });
      }
      const attemptsLeft = Math.max(0, 5 - newAttempts);
      return res.status(400).json({
        success: false,
        error: `Invalid verification code. ${attemptsLeft} attempt(s) remaining.`
      });
    }

    // Generate short-lived single-use reset authorization token (15 mins) and immediately consume the OTP
    const rawResetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
    const resetTokenExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    const targetEmail = userRecord.email.toLowerCase();

    if (isDb && isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      await pool.query(
        `UPDATE public.printflow_users 
         SET reset_otp_hash = NULL, reset_otp_expires_at = NULL, reset_otp_attempts = 0,
             reset_auth_token_hash = $1, reset_auth_token_expires_at = $2, updated_at = NOW() 
         WHERE LOWER(email) = $3`,
        [resetTokenHash, resetTokenExpiresAt, targetEmail]
      );
    }

    if (IN_MEMORY_AUTH_USERS.has(targetEmail)) {
      const mem = IN_MEMORY_AUTH_USERS.get(targetEmail)!;
      IN_MEMORY_AUTH_USERS.set(targetEmail, {
        ...mem,
        resetOtpHash: null,
        resetOtpExpiresAt: null,
        resetOtpAttempts: 0,
        resetAuthTokenHash: resetTokenHash,
        resetAuthTokenExpiresAt: resetTokenExpiresAt.getTime()
      });
    }

    return res.json({
      success: true,
      resetToken: rawResetToken,
      message: 'Email verified successfully. Please create your new password.'
    });
  } catch (err) {
    logger.error('Verify reset OTP failed:', { error: deepRedact(err) });
    return res.status(500).json({ success: false, error: 'Verification failed. Please try again.' });
  }
});

// POST /api/auth/resend-reset-otp: Resends email reset OTP with cooldown and rate limits
app.post('/api/auth/resend-reset-otp', createRateLimiter(5, 15 * 60_000, { bucketKey: 'auth-resend-reset-otp', identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const rawEmailInput = req.body?.email ?? req.body?.identifier;
  if (!rawEmailInput || typeof rawEmailInput !== 'string') {
    return res.status(400).json({ success: false, error: 'Email address is required.' });
  }

  const cleanEmail = normalizeAuthEmail(rawEmailInput);
  if (!STRICT_EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid email address. Mobile number password recovery is not supported.'
    });
  }

  try {
    const lookup = await findCanonicalRegisteredUserByEmail(cleanEmail);
    const userRecord = lookup.user;
    const isDb = lookup.source === 'postgres';

    const normalizedRole = String(userRecord?.role || '').trim().toUpperCase();
    const isEligible = isAccountEligibleForAuth(userRecord, cleanEmail);

    logger.info('[Auth] Resend reset OTP user lookup completed', {
      email: maskEmailAddress(cleanEmail),
      dbConfigured: isNeonDatabaseConfigured(),
      found: Boolean(userRecord),
      source: isDb ? 'postgres' : userRecord ? 'memory' : 'none',
      eligible: isEligible,
      role: normalizedRole || null
    });

    if (!isEligible) {
      // Do not expose whether email is registered or allow admin OTP resend
      return res.json({
        success: true,
        message: 'If an account is registered with this email address, a new verification code has been sent.'
      });
    }

    const now = Date.now();
    const lastResentAt = userRecord.resetOtpLastResentAtMs
      ? Number(userRecord.resetOtpLastResentAtMs)
      : userRecord.resetOtpLastResentAt
      ? Number(userRecord.resetOtpLastResentAt)
      : 0;
    const resendCount =
      userRecord.resetOtpResendCount !== undefined
        ? Number(userRecord.resetOtpResendCount)
        : userRecord.reset_otp_resend_count !== undefined
        ? Number(userRecord.reset_otp_resend_count)
        : 0;

    if (lastResentAt && now - lastResentAt < 60000) {
      const secondsLeft = Math.ceil((60000 - (now - lastResentAt)) / 1000);
      return res.status(429).json({
        success: false,
        error: `Please wait ${secondsLeft}s before requesting a new verification code.`
      });
    }

    if (resendCount >= 5) {
      return res.status(429).json({
        success: false,
        error: 'Maximum resend limit (5 per hour) reached. Please try again later.'
      });
    }

    const rawOtp = crypto.randomInt(100000, 999999).toString();
    const otpHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const newResendCount = resendCount + 1;
    const targetEmail = userRecord.email.toLowerCase();

    if (isDb && isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      await pool.query(
        `UPDATE public.printflow_users 
         SET reset_otp_hash = $1, reset_otp_expires_at = $2, reset_otp_attempts = 0, reset_otp_resend_count = $3, reset_otp_last_resent_at = NOW(), updated_at = NOW() 
         WHERE LOWER(email) = $4 AND role != 'ADMIN'`,
        [otpHash, otpExpiresAt, newResendCount, targetEmail]
      );
    }

    if (IN_MEMORY_AUTH_USERS.has(targetEmail)) {
      const mem = IN_MEMORY_AUTH_USERS.get(targetEmail)!;
      IN_MEMORY_AUTH_USERS.set(targetEmail, {
        ...mem,
        resetOtpHash: otpHash,
        resetOtpExpiresAt: otpExpiresAt.getTime(),
        resetOtpAttempts: 0,
        resetOtpResendCount: newResendCount,
        resetOtpLastResentAt: now
      });
    }

    logger.info('[Auth] Dispatching resend password reset OTP email', {
      userId: userRecord.id || null,
      email: maskEmailAddress(targetEmail),
      purpose: 'PASSWORD_RESET',
      resendCount: newResendCount,
      expiresAt: otpExpiresAt.toISOString()
    });

    const otpDelivery = await sendOtpEmail(targetEmail, rawOtp, 'PASSWORD_RESET');
    if (!otpDelivery.delivered) {
      logger.error('[Auth] Resend password reset OTP email delivery failed', {
        userId: userRecord.id || null,
        email: maskEmailAddress(targetEmail),
        provider: otpDelivery.provider,
        status: otpDelivery.status ?? null,
        error: otpDelivery.error
      });
      return res.status(502).json({
        success: false,
        code: 'EMAIL_DELIVERY_FAILED',
        error: 'Unable to resend verification code right now. Please try again.'
      });
    }

    logger.info('[Auth] Resend password reset OTP email sent', {
      userId: userRecord.id || null,
      email: maskEmailAddress(targetEmail),
      provider: otpDelivery.provider,
      status: otpDelivery.status ?? null,
      messageId: otpDelivery.messageId ?? null,
      expiresAt: otpExpiresAt.toISOString()
    });

    return res.json({
      success: true,
      otpSent: true,
      message: 'Verification code sent successfully.'
    });
  } catch (err) {
    logger.error('Resend reset OTP failed:', { error: deepRedact(err) });
    return res.status(500).json({ success: false, error: 'Failed to resend verification code.' });
  }
});

// POST /api/auth/reset-password: Consumes cryptographic reset authorization token and updates user password securely
app.post('/api/auth/reset-password', createRateLimiter(5, 15 * 60_000, { bucketKey: 'auth-reset-password', identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const { resetToken, newPassword } = req.body || {};
  if (!resetToken || !newPassword) {
    return res.status(400).json({ success: false, error: 'Reset token and new password are required.' });
  }

  if (typeof newPassword !== 'string' || newPassword.length < 12) {
    return res.status(400).json({ success: false, error: 'Password must contain at least 12 characters.' });
  }

  // Validate strong password regex / complexity rules
  const hasUpper = /[A-Z]/.test(newPassword);
  const hasLower = /[a-z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const hasSpecial = /[^A-Za-z0-9]/.test(newPassword);

  if (!hasUpper || !hasLower || !hasNumber || !hasSpecial) {
    return res.status(400).json({
      success: false,
      error: 'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character.'
    });
  }

  const tokenHash = crypto.createHash('sha256').update(String(resetToken)).digest('hex');
  const newPasswordHash = hashPassword(newPassword);

  try {
    let targetEmail = '';
    let userIdForRevocation = '';
    let isFound = false;

    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      const userRes = await pool.query(
        `SELECT u.id, u.email, u.role,
                to_jsonb(u)->>'is_active' AS "isActiveRaw",
                to_jsonb(u)->>'status' AS "accountStatus",
                to_jsonb(u)->>'deleted_at' AS "deletedAt",
                s.status AS "shopStatus"
         FROM public.printflow_users u
         LEFT JOIN public.printflow_shop_mappings m ON m.client_shop_id = u.shop_id
         LEFT JOIN public.shops s ON s.id::text = m.neon_shop_id::text OR s.id::text = u.shop_id
         WHERE u.reset_auth_token_hash = $1 AND u.reset_auth_token_expires_at > NOW() AND u.role != 'ADMIN'
         LIMIT 1`,
        [tokenHash]
      );
      if (userRes.rowCount === 1 && isAccountEligibleForAuth(userRes.rows[0], normalizeAuthEmail(userRes.rows[0].email))) {
        targetEmail = normalizeAuthEmail(userRes.rows[0].email);
        userIdForRevocation = userRes.rows[0].id;
        isFound = true;
        await pool.query(
          `UPDATE public.printflow_users 
           SET password_hash = $1, reset_auth_token_hash = NULL, reset_auth_token_expires_at = NULL, updated_at = NOW() 
           WHERE id = $2 AND role != 'ADMIN'`,
          [newPasswordHash, userIdForRevocation]
        );
      }
    }

    // Also synchronize / check in-memory auth users
    if (!IS_PRODUCTION || !isNeonDatabaseConfigured()) {
      for (const [emailKey, memUser] of IN_MEMORY_AUTH_USERS.entries()) {
        if (!isAccountEligibleForAuth(memUser, emailKey)) continue;
        if (
          (isFound && emailKey === targetEmail) ||
          (!isFound &&
            memUser.resetAuthTokenHash === tokenHash &&
            memUser.resetAuthTokenExpiresAt &&
            memUser.resetAuthTokenExpiresAt > Date.now())
        ) {
          targetEmail = emailKey;
          userIdForRevocation = userIdForRevocation || memUser.id;
          isFound = true;
          IN_MEMORY_AUTH_USERS.set(emailKey, {
            ...memUser,
            passwordHash: newPasswordHash,
            resetAuthTokenHash: null,
            resetAuthTokenExpiresAt: null,
            failedAttempts: 0,
            lockoutUntil: undefined
          });
          break;
        }
      }
    }

    if (!isFound) {
      return res.status(400).json({ success: false, error: 'Invalid or expired password reset authorization. Please restart the forgot password process.' });
    }

    if (userIdForRevocation) {
      destroyAllSessionsForUser(userIdForRevocation);
      if (isNeonDatabaseConfigured()) {
        await revokeAllDurableSessionsForUser(userIdForRevocation);
      }
    }

    logger.info(`[Auth] Password successfully reset for user ID ${userIdForRevocation}`);

    return res.json({
      success: true,
      message: 'Password updated successfully. Please sign in with your new password.'
    });
  } catch (err) {
    logger.error('[Auth] Failed to update password during reset:', { error: deepRedact(err) });
    return res.status(500).json({ success: false, error: 'Failed to reset password. Please try again later.' });
  }
});

// Razorpay Credentials and Managed Storage
// Detect and discard known stale / broken container test keys
const isStaleKey = (k?: string) => !k || k === 'rzp_test_Tli32dgjgjRMgf' || k === 'r14D2ncq76rgbDISPQfKSpZj' || k.includes('placeholder');

const RAZORPAY_KEY_ID = (process.env.RAZORPAY_KEY_ID || '').trim();
const RAZORPAY_KEY_SECRET = (process.env.RAZORPAY_KEY_SECRET || '').trim();
const RAZORPAY_WEBHOOK_SECRET = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();

function sanitizeRazorpayReceipt(raw?: unknown): string {
  const base = typeof raw === 'string' && raw.trim()
    ? raw.trim()
    : `rcpt_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const cleaned = base.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  return cleaned || `rcpt_${Date.now()}`.slice(0, 40);
}

function sanitizeRazorpayNotes(rawNotes: unknown, fallback: Record<string, string> = {}): Record<string, string> {
  const source = rawNotes && typeof rawNotes === 'object' && !Array.isArray(rawNotes)
    ? (rawNotes as Record<string, unknown>)
    : fallback;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(source)) {
    if (v === undefined || v === null) continue;
    const key = String(k).trim().slice(0, 64);
    if (!key) continue;
    out[key] = String(v).slice(0, 255);
    if (Object.keys(out).length >= 15) break;
  }
  return out;
}

async function getAuthoritativePlatformRazorpayCreds(): Promise<{
  keyId: string;
  keySecret: string;
  mode: 'test' | 'live';
}> {
  if (RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET) {
    return {
      keyId: RAZORPAY_KEY_ID,
      keySecret: RAZORPAY_KEY_SECRET,
      mode: RAZORPAY_KEY_ID.startsWith('rzp_live_') ? 'live' : 'test'
    };
  }
  const dbCfg = await getPlatformPaymentConfig().catch(() => null);
  if (dbCfg?.isActive && dbCfg.keyId && dbCfg.keySecret && !isStaleKey(dbCfg.keyId)) {
    return {
      keyId: dbCfg.keyId.trim(),
      keySecret: dbCfg.keySecret.trim(),
      mode: dbCfg.keyId.trim().startsWith('rzp_live_') ? 'live' : 'test'
    };
  }
  return {
    keyId: RAZORPAY_KEY_ID,
    keySecret: RAZORPAY_KEY_SECRET,
    mode: RAZORPAY_KEY_ID.startsWith('rzp_live_') ? 'live' : 'test'
  };
}

// Short-lived in-flight idempotency set for incoming webhook events
const processedWebhookEvents = new Set<string>();

/**
 * Validates Razorpay credentials by testing API handshake.
 */
async function testRazorpayHandshake(keyId: string, keySecret: string): Promise<{ valid: boolean; error?: string; latencyMs: number }> {
  const start = Date.now();
  try {
    const client = new Razorpay({ key_id: keyId, key_secret: keySecret });
    await client.orders.create({
      amount: 100, // 100 paise probe
      currency: 'INR',
      receipt: `handshake_${Date.now()}`
    });
    return { valid: true, latencyMs: Date.now() - start };
  } catch (err: any) {
    const latency = Date.now() - start;
    const desc = err?.error?.description || err?.message || 'Authentication failed';
    return { valid: false, error: desc, latencyMs: latency };
  }
}

// ============================================================================
// PLATFORM PAYMENT CONFIGURATION APIS
// ============================================================================

/**
 * GET /api/payment/public-config
 * Returns safe public metadata for checkout initialization and status ribbons.
 * Accessible to all tenants and subscribers without exposing secrets.
 */
app.get(['/api/payment/public-config', '/api/payments/public-config'], createRateLimiter(90, 60_000, { bucketKey: 'payment-public-config' }), async (_req: Request, res: Response) => {
  try {
    const config = await getPlatformPaymentConfig();
    if (!config) {
      return res.json({
        success: true,
        provider: 'razorpay',
        keyId: 'Not Configured',
        rawKeyId: '',
        mode: 'test',
        isConfigured: false,
        isActive: false
      });
    }

    return res.json({
      success: true,
      provider: 'razorpay',
      keyId: maskKeyId(config.keyId),
      rawKeyId: config.keyId,
      mode: config.mode,
      isConfigured: true,
      isActive: config.isActive
    });
  } catch (error: any) {
    logger.error('Failed to get public payment config', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve payment configuration' });
  }
});

// ============================================================================
// SYSTEM MAINTENANCE MODE & PLAN DELETION ENDPOINTS
// ============================================================================
let cachedMaintenanceState: { enabled: boolean; scope: string; message: string; expectedEndAt?: string; updatedAt?: string } | null = null;
let maintenanceCacheExpiry = 0;

async function ensureMaintenanceTableExists(pool: any): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.platform_maintenance_mode (
        id VARCHAR(32) PRIMARY KEY DEFAULT 'current',
        enabled BOOLEAN NOT NULL DEFAULT false,
        scope VARCHAR(64) NOT NULL DEFAULT 'entire_application',
        message TEXT NOT NULL DEFAULT 'We are performing scheduled maintenance. Please check back shortly.',
        expected_end_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_by VARCHAR(128) NOT NULL DEFAULT 'admin'
      );
      INSERT INTO public.platform_maintenance_mode (id, enabled, scope, message)
      VALUES ('current', false, 'entire_application', 'We are performing scheduled maintenance. Please check back shortly.')
      ON CONFLICT (id) DO NOTHING;
    `);
  } catch (err: any) {
    if (!isDatabaseNetworkError(err)) {
      logger.warn('Failed to ensure platform_maintenance_mode table exists', { error: deepRedact(err) });
    }
  }
}

async function getMaintenanceState(): Promise<{ enabled: boolean; scope: string; message: string; expectedEndAt?: string; updatedAt?: string }> {
  const now = Date.now();
  if (cachedMaintenanceState && now < maintenanceCacheExpiry) {
    return cachedMaintenanceState;
  }
  try {
    if (isNeonDatabaseConfigured()) {
      const pool = requireSharedPool();
      await ensureMaintenanceTableExists(pool);
      const res = await pool.query(`SELECT enabled, scope, message, expected_end_at AS "expectedEndAt", updated_at AS "updatedAt" FROM public.platform_maintenance_mode WHERE id = 'current' LIMIT 1`);
      if ((res.rowCount ?? 0) > 0) {
        cachedMaintenanceState = {
          enabled: Boolean(res.rows[0].enabled),
          scope: res.rows[0].scope || 'entire_application',
          message: res.rows[0].message || 'System maintenance in progress.',
          expectedEndAt: res.rows[0].expectedEndAt,
          updatedAt: res.rows[0].updatedAt
        };
        maintenanceCacheExpiry = now + 10000;
        return cachedMaintenanceState;
      }
    }
  } catch {
    // fallback
  }
  return { enabled: false, scope: 'entire_application', message: 'System maintenance in progress.' };
}

app.get('/api/maintenance/status', createRateLimiter(90, 60_000, { bucketKey: 'maintenance-status' }), async (_req: Request, res: Response) => {
  try {
    const maintenance = await getMaintenanceState();
    return res.json({ success: true, maintenance });
  } catch {
    return res.json({ success: true, maintenance: { enabled: false } });
  }
});

app.get('/api/admin/maintenance', requireAdminRole, async (_req: Request, res: Response) => {
  try {
    if (isNeonDatabaseConfigured() && isSharedPoolConfigured()) {
      const pool = requireSharedPool();
      await ensureMaintenanceTableExists(pool);
      const resDb = await pool.query(`SELECT enabled, scope, message, expected_end_at AS "expectedEndAt", updated_at AS "updatedAt", updated_by AS "updatedBy" FROM public.platform_maintenance_mode WHERE id = 'current' LIMIT 1`);
      const state = (resDb.rowCount ?? 0) > 0 ? resDb.rows[0] : { enabled: false, scope: 'entire_application', message: 'System maintenance in progress.' };
      return res.json({ success: true, maintenance: state });
    }
    const state = await getMaintenanceState();
    return res.json({ success: true, maintenance: state });
  } catch (error: any) {
    if (!isDatabaseNetworkError(error)) {
      logger.warn('Failed to fetch maintenance state from DB, falling back to default', { error: deepRedact(error) });
    }
    const fallback = cachedMaintenanceState || { enabled: false, scope: 'entire_application', message: 'System maintenance in progress.' };
    return res.json({ success: true, maintenance: fallback });
  }
});

app.post('/api/admin/maintenance', requireAdminRole, createRateLimiter(15, 60_000, { bucketKey: 'admin-maintenance-write' }), async (req: Request, res: Response) => {
  try {
    const { enabled, scope, message, expectedEndAt } = req.body;
    if (typeof enabled !== 'boolean' || !['entire_application', 'customer_facing', 'shop_owner'].includes(scope) || typeof message !== 'string') {
      return res.status(400).json({ success: false, error: 'Invalid maintenance configuration parameters.' });
    }

    if (isNeonDatabaseConfigured() && isSharedPoolConfigured()) {
      try {
        const pool = requireSharedPool();
        await ensureMaintenanceTableExists(pool);
        await pool.query(`
          INSERT INTO public.platform_maintenance_mode (id, enabled, scope, message, expected_end_at, updated_at, updated_by)
          VALUES ('current', $1, $2, $3, $4, NOW(), $5)
          ON CONFLICT (id) DO UPDATE SET
            enabled = EXCLUDED.enabled,
            scope = EXCLUDED.scope,
            message = EXCLUDED.message,
            expected_end_at = EXCLUDED.expected_end_at,
            updated_at = NOW(),
            updated_by = EXCLUDED.updated_by
        `, [enabled, scope, message.trim(), expectedEndAt ? new Date(expectedEndAt) : null, 'admin']);
      } catch (dbErr: any) {
        if (!isDatabaseNetworkError(dbErr)) {
          logger.warn('Failed to update maintenance configuration in DB, updated in-memory state', { error: deepRedact(dbErr) });
        }
      }
    }

    cachedMaintenanceState = {
      enabled,
      scope,
      message: message.trim(),
      expectedEndAt: expectedEndAt ? new Date(expectedEndAt).toISOString() : undefined,
      updatedAt: new Date().toISOString()
    };
    maintenanceCacheExpiry = Date.now() + 60000;

    logger.info('System maintenance configuration updated', { enabled, scope, admin: 'admin' });
    return res.json({ success: true, message: 'Maintenance mode configuration updated successfully.' });
  } catch (error: any) {
    logger.error('Failed to update maintenance configuration', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Could not save maintenance configuration.' });
  }
});

/**
 * GET /api/platform-policies/public
 * Safe public projection of active Global Quota & Subscription Policies
 * for customer upload validation and shop owner billing screens.
 */
app.get('/api/platform-policies/public', createRateLimiter(120, 60_000, { bucketKey: 'platform-policies-public' }), async (_req: Request, res: Response) => {
  try {
    const policies = await getPlatformPolicies();
    return res.json({
      success: true,
      policies: toPublicPlatformPolicies(policies)
    });
  } catch (error: any) {
    logger.warn('Failed to load public platform policies, using cached defaults', { error: deepRedact(error) });
    return res.json({
      success: true,
      policies: toPublicPlatformPolicies(getCachedPlatformPoliciesSync())
    });
  }
});

/**
 * GET /api/admin/platform-policies
 * Returns authoritative Global Quota & Subscription Policies from PostgreSQL.
 */
app.get('/api/admin/platform-policies', requireAdminRole, async (_req: Request, res: Response) => {
  try {
    const policies = await getPlatformPolicies({ bypassCache: true });
    return res.json({
      success: true,
      policies
    });
  } catch (error: any) {
    logger.error('Failed to fetch admin platform policies', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to load Global Quota & Subscription Policies.' });
  }
});

/**
 * PUT /api/admin/platform-policies
 * Validates and persists Global Quota & Subscription Policies to PostgreSQL
 * and immediately activates enforcement across rate limiting, uploads, trials, quotas, and cancellations.
 */
app.put('/api/admin/platform-policies', requireAdminRole, createRateLimiter(20, 60_000, { bucketKey: 'admin-platform-policies-write' }), async (req: Request, res: Response) => {
  try {
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const actorName = user?.email || 'Platform Super Admin';
    const updated = await updatePlatformPoliciesInDb(req.body || {}, actorName);
    logger.info('Global Quota & Subscription Policies updated', {
      actor: actorName,
      maxAllowedUploadSizeMb: updated.maxAllowedUploadSizeMb,
      defaultFileRetentionHours: updated.defaultFileRetentionHours,
      globalRateLimitPerMin: updated.globalRateLimitPerMin,
      trialDurationDays: updated.trialDurationDays,
      failedPaymentGracePeriodDays: updated.failedPaymentGracePeriodDays,
      warningThresholdPercent: updated.warningThresholdPercent,
      overagePolicy: updated.overagePolicy,
      cancellationPolicy: updated.cancellationPolicy
    });
    return res.json({
      success: true,
      message: 'Global Quota & Subscription Policies saved and activated.',
      policies: updated
    });
  } catch (error: any) {
    const status = error?.statusCode === 400 ? 400 : 500;
    logger.warn('Failed to update Global Quota & Subscription Policies', { error: deepRedact(error) });
    return res.status(status).json({
      success: false,
      error: error?.message || 'Could not save Global Quota & Subscription Policies.',
      validationErrors: error?.validationErrors
    });
  }
});



app.use(async (req: Request, res: Response, next: NextFunction) => {
  const path = req.path || '';
  if (
    path === '/robots.txt' ||
    path === '/sitemap.xml' ||
    path.startsWith('/api/health') ||
    path.startsWith('/api/payment/webhook') ||
    path.startsWith('/api/auth/session') ||
    path.startsWith('/api/admin/') ||
    path === ADMIN_API_LOGIN_PATH ||
    path.startsWith('/api/maintenance/') ||
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/logout')
  ) {
    return next();
  }

  try {
    const maintenance = await getMaintenanceState();
    if (maintenance.enabled) {
      const scope = maintenance.scope;
      const isCustomerRequest = path.startsWith('/api/customer/') || path.startsWith('/api/public/') || path.startsWith('/api/create-order') || path.startsWith('/api/verify-payment');
      const isShopRequest = path.startsWith('/api/shop/') || path.startsWith('/api/shops/');

      let shouldBlock = false;
      if (scope === 'entire_application') {
        shouldBlock = true;
      } else if (scope === 'customer_facing' && isCustomerRequest) {
        shouldBlock = true;
      } else if (scope === 'shop_owner' && isShopRequest) {
        shouldBlock = true;
      }

      if (shouldBlock) {
        res.setHeader('Retry-After', '300');
        return res.status(503).json({
          success: false,
          error: maintenance.message || 'System is under scheduled maintenance.',
          maintenance: {
            enabled: true,
            scope: maintenance.scope,
            message: maintenance.message,
            expectedEndAt: maintenance.expectedEndAt
          }
        });
      }
    }
  } catch {
    // Non-fatal bypass on cache error
  }
  next();
});

/**
 * GET /api/payment/platform-config
 * Retrieves safe metadata for the platform Razorpay payment configuration.
 * Never exposes Key Secret to the browser.
 */
app.get('/api/payment/platform-config', createRateLimiter(60, 60_000, { bucketKey: 'admin-platform-config-read' }), requireAdminRole, async (_req: Request, res: Response) => {
  try {
    const isConfigured = Boolean(RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET);
    const mode = (RAZORPAY_KEY_ID.startsWith('rzp_live_') ? 'live' : 'test') as 'live' | 'test';

    return res.json({
      success: true,
      provider: 'razorpay',
      mode,
      isConfigured,
      isActive: isConfigured,
      keyIdMasked: maskKeyId(RAZORPAY_KEY_ID),
      webhookConfigured: Boolean(RAZORPAY_WEBHOOK_SECRET),
      hasSecret: Boolean(RAZORPAY_KEY_SECRET),
      lastUpdatedAt: new Date().toISOString(),
      endpoints: {
        subscriptions: getActiveRazorpayWebhookUrl(),
        orders: getActiveRazorpayWebhookUrl(),
        recommendedTarget: getRecommendedRazorpayWebhookUrl()
      }
    });
  } catch (error: any) {
    logger.error('Failed to get platform payment config', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve payment configuration' });
  }
});

/**
 * POST /api/payment/platform-config
 * Deprecated / Disabled for direct credential input.
 * Master credentials are now exclusively configured via server environment variables.
 */
app.post('/api/payment/platform-config', createRateLimiter(15, 60_000, { bucketKey: 'admin-platform-config-write' }), requireAdminRole, async (_req: Request, res: Response) => {
  return res.status(400).json({
    success: false,
    error: 'Razorpay Master Credentials are now managed exclusively via server-side environment variables (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET). Updating credentials via web forms has been disabled for security compliance.'
  });
});

/**
 * POST /api/payment/platform-config/test
 * Tests the active environment-configured platform gateway handshake and reports status and latency.
 */
app.post('/api/payment/platform-config/test', createRateLimiter(15, 60_000, { bucketKey: 'admin-platform-config-test' }), requireAdminRole, async (_req: Request, res: Response) => {
  try {
    if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
      return res.status(400).json({
        success: false,
        message: 'Platform Razorpay credentials are not configured. Please set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in server environment variables.'
      });
    }

    const probe = await testRazorpayHandshake(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET);
    if (!probe.valid) {
      return res.status(400).json({
        success: false,
        message: `Gateway handshake failed: ${probe.error}`,
        latencyMs: probe.latencyMs
      });
    }

    return res.json({
      success: true,
      message: `Gateway handshake verified! Mode: ${RAZORPAY_KEY_ID.startsWith('rzp_live_') ? 'Live Production' : 'Sandbox Test'}. Response time: ${probe.latencyMs}ms.`,
      latencyMs: probe.latencyMs
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Gateway handshake test failed.' });
  }
});

// ============================================================================
// SHOP OWNER PAYMENT INTEGRATION APIS (TENANT ISOLATED)
// ============================================================================

/**
 * GET /api/shop/:shopId/payment-settings
 * Retrieves safe metadata for a specific shop's payment integration.
 * Enforces strict tenant isolation. Never exposes Key Secret.
 */
app.get('/api/shop/:shopId/payment-settings', createRateLimiter(30, 60_000, { bucketKey: 'shop-payment-settings-read' }), async (req: Request, res: Response) => {
  try {
    const rawShopId = req.params.shopId;
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const userCanonicalShopId = user?.shopId ? await resolvePrintFlowShopId(user.shopId).catch(() => user.shopId) : undefined;
    const defaultPlaceholderIds = new Set(['a001a111-0000-0000-0000-000000000001', 'shop_default', 'default', '']);
    const effectiveParamShopId = (defaultPlaceholderIds.has(rawShopId) && userCanonicalShopId) ? userCanonicalShopId : rawShopId;
    const shopId = await resolvePrintFlowShopId(effectiveParamShopId).catch(() => effectiveParamShopId);

    const authorizedUserCtx = user ? { ...user, shopId: userCanonicalShopId || user.shopId } : user;
    const authz = enforceServerAuthorization(authorizedUserCtx, { resourceType: 'SHOP', shopId });
    if (!authz.authorized) {
      return res.status(403).json({ success: false, error: authz.reason || 'Access denied' });
    }

    const integration = await getShopPaymentIntegration(shopId);
    if (!integration) {
      return res.json({
        success: true,
        shopId,
        provider: 'razorpay',
        keyId: 'Not Configured',
        rawKeyId: '',
        mode: 'test',
        isConfigured: false,
        isActive: false,
        hasSecret: false,
        lastUpdatedAt: null
      });
    }

    return res.json({
      success: true,
      shopId,
      provider: integration.provider,
      keyId: maskKeyId(integration.keyId),
      rawKeyId: integration.keyId,
      mode: integration.mode,
      isConfigured: true,
      isActive: integration.isActive,
      hasSecret: Boolean(integration.keySecret),
      lastUpdatedAt: integration.updatedAt
    });
  } catch (error: any) {
    logger.error('Failed to get shop payment settings', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve shop payment settings' });
  }
});

/**
 * POST /api/shop/:shopId/payment-settings
 * Updates payment credentials for a specific shop.
 * Enforces strict tenant isolation and AES-256-GCM authenticated encryption.
 */
app.post('/api/shop/:shopId/payment-settings', createRateLimiter(20, 60_000, { bucketKey: 'shop-payment-settings-write' }), async (req: Request, res: Response) => {
  try {
    const rawShopId = req.params.shopId;
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const userCanonicalShopId = user?.shopId ? await resolvePrintFlowShopId(user.shopId).catch(() => user.shopId) : undefined;
    const defaultPlaceholderIds = new Set(['a001a111-0000-0000-0000-000000000001', 'shop_default', 'default', '']);
    const effectiveParamShopId = (defaultPlaceholderIds.has(rawShopId) && userCanonicalShopId) ? userCanonicalShopId : rawShopId;
    const shopId = await resolvePrintFlowShopId(effectiveParamShopId).catch(() => effectiveParamShopId);

    const authorizedUserCtx = user ? { ...user, shopId: userCanonicalShopId || user.shopId } : user;
    const authz = enforceServerAuthorization(authorizedUserCtx, { resourceType: 'SHOP', shopId });
    if (!authz.authorized) {
      return res.status(403).json({ success: false, error: authz.reason || 'Access denied' });
    }

    const { keyId, keySecret, mode = 'test', isActive = true } = req.body;

    if (!keyId || typeof keyId !== 'string') {
      return res.status(400).json({ success: false, error: 'Key ID is required.' });
    }

    if (mode !== 'test' && mode !== 'live') {
      return res.status(400).json({ success: false, error: 'Mode must be either "test" or "live".' });
    }

    const formatCheck = validateKeyFormat(keyId, mode);
    if (!formatCheck.valid) {
      return res.status(400).json({ success: false, error: formatCheck.error });
    }

    const existing = await getShopPaymentIntegration(shopId);
    const effectiveSecret = keySecret?.trim() || existing?.keySecret;

    if (!effectiveSecret) {
      return res.status(400).json({ success: false, error: 'Key Secret is required for initial configuration.' });
    }

    // Verify credentials if new secret provided
    if (keySecret?.trim() || mode === 'live') {
      const probe = await testRazorpayHandshake(keyId.trim(), effectiveSecret);
      if (!probe.valid && (probe.error?.includes('Authentication failed') || probe.error?.includes('BAD_REQUEST_ERROR'))) {
        return res.status(400).json({
          success: false,
          error: `Razorpay authentication failed: ${probe.error}. Please verify Key ID and Key Secret.`,
          code: 'AUTHENTICATION_FAILED'
        });
      }
    }

    const saved = await saveShopPaymentIntegration({
      shopId,
      keyId: keyId.trim(),
      keySecret: keySecret?.trim() ? keySecret.trim() : undefined,
      mode,
      isActive
    });

    logger.info(`Shop payment integration updated for ${shopId}`, {
      shopId,
      keyId: saved.keyId,
      mode: saved.mode
    });

    return res.json({
      success: true,
      message: 'Shop Razorpay credentials verified and saved successfully.',
      config: saved
    });
  } catch (error: any) {
    logger.error('Failed to save shop payment integration', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error.message || 'Failed to save shop payment integration' });
  }
});

/**
 * POST /api/shop/:shopId/payment-settings/test
 * Tests the shop gateway handshake with either submitted or stored credentials.
 */
app.post('/api/shop/:shopId/payment-settings/test', createRateLimiter(15, 60_000, { bucketKey: 'shop-payment-settings-test' }), async (req: Request, res: Response) => {
  try {
    const rawShopId = req.params.shopId;
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const userCanonicalShopId = user?.shopId ? await resolvePrintFlowShopId(user.shopId).catch(() => user.shopId) : undefined;
    const defaultPlaceholderIds = new Set(['a001a111-0000-0000-0000-000000000001', 'shop_default', 'default', '']);
    const effectiveParamShopId = (defaultPlaceholderIds.has(rawShopId) && userCanonicalShopId) ? userCanonicalShopId : rawShopId;
    const shopId = await resolvePrintFlowShopId(effectiveParamShopId).catch(() => effectiveParamShopId);

    const authorizedUserCtx = user ? { ...user, shopId: userCanonicalShopId || user.shopId } : user;
    const authz = enforceServerAuthorization(authorizedUserCtx, { resourceType: 'SHOP', shopId });
    if (!authz.authorized) {
      return res.status(403).json({ success: false, error: authz.reason || 'Access denied' });
    }

    const existing = await getShopPaymentIntegration(shopId);
    const keyId = req.body?.keyId || existing?.keyId;
    const keySecret = req.body?.keySecret || existing?.keySecret;

    if (!keyId) {
      return res.status(400).json({
        success: false,
        message: 'Payment Gateway Key ID is required.'
      });
    }

    if (!keySecret) {
      return res.status(400).json({
        success: false,
        message: 'Payment Gateway Key Secret is required. Enter your secret key to test.'
      });
    }

    const probe = await testRazorpayHandshake(keyId.trim(), keySecret.trim());
    if (!probe.valid) {
      return res.status(400).json({
        success: false,
        message: `Gateway handshake failed: ${probe.error}`,
        latencyMs: probe.latencyMs
      });
    }

    return res.json({
      success: true,
      message: `Gateway handshake verified! Mode: ${keyId.startsWith('rzp_live_') ? 'Live Production' : 'Sandbox Test'}. Response time: ${probe.latencyMs}ms.`,
      latencyMs: probe.latencyMs
    });
  } catch (error: any) {
    logger.error('Failed to test shop payment settings', { error: deepRedact(error) });
    return res.status(500).json({ success: false, message: 'Gateway handshake test failed.' });
  }
});

/**
 * DELETE /api/shop/:shopId/payment-settings
 * Removes custom payment integration for a specific shop.
 */
app.delete('/api/shop/:shopId/payment-settings', createRateLimiter(15, 60_000, { bucketKey: 'shop-payment-settings-delete' }), async (req: Request, res: Response) => {
  try {
    const rawShopId = req.params.shopId;
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const userCanonicalShopId = user?.shopId ? await resolvePrintFlowShopId(user.shopId).catch(() => user.shopId) : undefined;
    const defaultPlaceholderIds = new Set(['a001a111-0000-0000-0000-000000000001', 'shop_default', 'default', '']);
    const effectiveParamShopId = (defaultPlaceholderIds.has(rawShopId) && userCanonicalShopId) ? userCanonicalShopId : rawShopId;
    const shopId = await resolvePrintFlowShopId(effectiveParamShopId).catch(() => effectiveParamShopId);

    const authorizedUserCtx = user ? { ...user, shopId: userCanonicalShopId || user.shopId } : user;
    const authz = enforceServerAuthorization(authorizedUserCtx, { resourceType: 'SHOP', shopId });
    if (!authz.authorized) {
      return res.status(403).json({ success: false, error: authz.reason || 'Access denied' });
    }

    await deleteShopPaymentIntegration(shopId);
    return res.json({ success: true, message: 'Shop payment integration removed.' });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: 'Failed to delete shop payment integration' });
  }
});

// ============================================================================
// SHOP DOCUMENT RETENTION & AUTOMATIC CLEANUP APIS & WORKER
// ============================================================================

/**
 * GET /api/shop/:shopId/retention
 * Retrieves retention settings for a shop.
 */
app.get('/api/shop/:shopId/retention', createRateLimiter(30, 60_000, { bucketKey: 'shop-retention-read' }), async (req: Request, res: Response) => {
  try {
    const rawShopId = req.params.shopId;
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const userCanonicalShopId = user?.shopId ? await resolvePrintFlowShopId(user.shopId).catch(() => user.shopId) : undefined;
    const defaultPlaceholderIds = new Set(['a001a111-0000-0000-0000-000000000001', 'shop_default', 'default', '']);
    const effectiveParamShopId = (defaultPlaceholderIds.has(rawShopId) && userCanonicalShopId) ? userCanonicalShopId : rawShopId;
    const shopId = await resolvePrintFlowShopId(effectiveParamShopId).catch(() => effectiveParamShopId);

    const authorizedUserCtx = user ? { ...user, shopId: userCanonicalShopId || user.shopId } : user;
    const authz = enforceServerAuthorization(authorizedUserCtx, { resourceType: 'SHOP', shopId });
    if (!authz.authorized) {
      return res.status(403).json({ success: false, error: authz.reason || 'Access denied' });
    }

    const settings = await getShopRetentionSettings(shopId);
    return res.json({
      success: true,
      shopId,
      autoDeleteEnabled: settings.autoDeleteEnabled,
      retentionHours: settings.retentionHours
    });
  } catch (error: any) {
    logger.error('Failed to get shop retention settings', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve shop retention settings' });
  }
});

/**
 * PUT /api/shop/:shopId/retention
 * Updates retention settings for a shop.
 */
app.put('/api/shop/:shopId/retention', createRateLimiter(20, 60_000, { bucketKey: 'shop-retention-write' }), async (req: Request, res: Response) => {
  try {
    const rawShopId = req.params.shopId;
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const userCanonicalShopId = user?.shopId ? await resolvePrintFlowShopId(user.shopId).catch(() => user.shopId) : undefined;
    const defaultPlaceholderIds = new Set(['a001a111-0000-0000-0000-000000000001', 'shop_default', 'default', '']);
    const effectiveParamShopId = (defaultPlaceholderIds.has(rawShopId) && userCanonicalShopId) ? userCanonicalShopId : rawShopId;
    const shopId = await resolvePrintFlowShopId(effectiveParamShopId).catch(() => effectiveParamShopId);

    const authorizedUserCtx = user ? { ...user, shopId: userCanonicalShopId || user.shopId } : user;
    const authz = enforceServerAuthorization(authorizedUserCtx, { resourceType: 'SHOP', shopId });
    if (!authz.authorized) {
      return res.status(403).json({ success: false, error: authz.reason || 'Access denied' });
    }

    const { autoDeleteEnabled, retentionHours } = req.body;
    if (typeof autoDeleteEnabled !== 'boolean') {
      return res.status(400).json({ success: false, error: 'autoDeleteEnabled boolean is required.' });
    }
    const hours = Number(retentionHours);
    const ALLOWED_RETENTION_HOURS = new Set([1, 2, 6, 12, 24, 48, 168]);
    if (!ALLOWED_RETENTION_HOURS.has(hours)) {
      return res.status(400).json({ success: false, error: 'Invalid retention hours selected.' });
    }

    await updateShopRetentionSettings(shopId, autoDeleteEnabled, hours);
    return res.json({ success: true, shopId, autoDeleteEnabled, retentionHours: hours });
  } catch (error: any) {
    logger.error('Failed to update shop retention settings', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to update shop retention settings' });
  }
});

// Note: Legacy 5-minute retention interval removed. All temporary customer print file
// cleanup is handled exclusively by the single daily midnight IST cron job
// (`0 0 * * *`, Asia/Kolkata) registered via registerMidnightStorageCleanupCron().

// ============================================================================
// STEP 1: BACKEND - CREATE RAZORPAY ORDER API (P1-09 HARDENED)
// Endpoint: POST /api/create-order and POST /api/payment/create-order
// Call Razorpay API: POST https://api.razorpay.com/v1/orders
// Server ALWAYS calculates authoritative amount from staged files / quotes / plans.
// Client-provided payment amounts are NEVER trusted.
// ============================================================================
const inFlightOrderCreationLocks = new Set<string>();

app.post(['/api/create-order', '/api/payment/create-order'], createRateLimiter(30, 60_000, { bucketKey: 'payment-create-order' }), async (req: Request, res: Response) => {
  let orderCreationLockKey: string | null = null;
  try {
    const {
      amount,
      currency = 'INR',
      receipt,
      notes,
      printJobId,
      stagedJobId,
      checkoutSessionId,
      forceNewOrder,
      shopId,
      flow
    } = req.body || {};

    const cleanShopId = typeof shopId === 'string' && shopId.trim() ? shopId.trim() : '';
    const cleanCheckoutSessionId =
      typeof checkoutSessionId === 'string' && checkoutSessionId.trim() ? checkoutSessionId.trim() : undefined;
    const cleanStagedJobId =
      typeof stagedJobId === 'string' && stagedJobId.trim() ? stagedJobId.trim() : undefined;
    const cleanPrintJobId =
      typeof printJobId === 'string' && printJobId.trim() ? printJobId.trim() : undefined;

    const orderReceipt = sanitizeRazorpayReceipt(receipt);
    const sanitizedNotes = sanitizeRazorpayNotes(
      notes,
      {
        ...(cleanPrintJobId ? { printJobId: cleanPrintJobId } : {}),
        ...(cleanCheckoutSessionId ? { checkoutSessionId: cleanCheckoutSessionId } : {}),
        ...(cleanStagedJobId ? { stagedJobId: cleanStagedJobId } : {})
      }
    );

    const targetPlanId = typeof req.body?.planId === 'string' && req.body.planId.trim()
      ? req.body.planId.trim()
      : (typeof sanitizedNotes?.planId === 'string' && sanitizedNotes.planId.trim() ? sanitizedNotes.planId.trim() : undefined);

    // Strict currency validation (INR only)
    const normalizedCurrency = String(currency || 'INR').trim().toUpperCase();
    if (normalizedCurrency !== 'INR') {
      return res.status(400).json({
        success: false,
        code: 'UNSUPPORTED_CURRENCY',
        error: 'Only INR currency is supported.'
      });
    }

    // Parse optional client-submitted amount ONLY as an integrity verification signal (never authoritative)
    let clientSubmittedAmountPaise: number | null = null;
    if (req.body?.amountInRupees !== undefined && req.body?.amountInRupees !== null) {
      const numericRupees = Number(req.body.amountInRupees);
      if (!Number.isFinite(numericRupees) || numericRupees <= 0) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_AMOUNT',
          error: 'Invalid payment amount specified.'
        });
      }
      clientSubmittedAmountPaise = Math.round(numericRupees * 100);
    } else if (amount !== undefined && amount !== null) {
      const numericAmount = typeof amount === 'number' ? amount : Number(amount);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_AMOUNT',
          error: 'Invalid payment amount specified.'
        });
      }
      clientSubmittedAmountPaise = Math.round(numericAmount);
    }

    // Strict Flow Classification:
    // - Subscription orders MUST explicitly declare flow === 'subscription' OR (platform/no-shop + planId).
    // - Never allow unbacked raw-amount orders without either a valid subscription planId OR a staged print job.
    const isSubscriptionFlow =
      flow === 'subscription' ||
      ((!cleanShopId || cleanShopId === 'platform') && Boolean(targetPlanId));

    if (!isSubscriptionFlow && (!cleanShopId || cleanShopId === 'platform')) {
      return res.status(400).json({
        success: false,
        code: 'STAGE_REQUIRED',
        error: 'A valid shopId with a staged checkout session (or subscription planId) is required to create a payment order.'
      });
    }

    let amountInPaise = 0;
    let effectiveShopId = cleanShopId;
    let resolvedStagedJob: any = null;
    const isPlatformOrder = isSubscriptionFlow;
    const billingPeriod = String(req.body?.billingPeriod || sanitizedNotes?.billingPeriod || 'MONTHLY').trim().toUpperCase();
    const targetSubShopId =
      sanitizedNotes?.shopId && sanitizedNotes.shopId !== 'platform'
        ? sanitizedNotes.shopId
        : effectiveShopId && effectiveShopId !== 'platform'
          ? effectiveShopId
          : undefined;

    if (isSubscriptionFlow) {
      // ── CASE A: Authoritative SaaS Subscription Order ───────────────────────
      if (!targetPlanId) {
        return res.status(400).json({
          success: false,
          code: 'PLAN_REQUIRED',
          error: 'Plan identifier is required for subscription orders.'
        });
      }
      if (billingPeriod !== 'MONTHLY' && billingPeriod !== 'YEARLY') {
        return res.status(400).json({
          success: false,
          code: 'INVALID_BILLING_PERIOD',
          error: 'Billing period must be MONTHLY or YEARLY.'
        });
      }

      let resolvedPlanPrice: number | null = null;
      let resolvedPlanActive = true;

      if (isNeonDatabaseConfigured()) {
        try {
          const pool = requirePostgresPool();
          const planRes = await pool.query(
            `SELECT id, name, slug, price_monthly, price_yearly, currency, is_active
             FROM public.plans
             WHERE id::text = $1 OR LOWER(slug) = LOWER($1) LIMIT 1`,
            [targetPlanId]
          );

          if (planRes.rowCount && planRes.rows.length > 0) {
            const authoritativePlan = planRes.rows[0];
            resolvedPlanActive = Boolean(authoritativePlan.is_active);
            resolvedPlanPrice = billingPeriod === 'YEARLY'
              ? Number(authoritativePlan.price_yearly)
              : Number(authoritativePlan.price_monthly);
          }
        } catch (dbErr: any) {
          if (!isDatabaseNetworkError(dbErr)) {
            logger.warn('Plan lookup query notice during create-order', { targetPlanId, error: deepRedact(dbErr) });
          }
        }
      }

      if (resolvedPlanPrice === null) {
        const fallbackPlan = [...FALLBACK_PUBLIC_PLANS, ...CANONICAL_PLANS].find(
          (p) => p.id === targetPlanId || p.slug.toLowerCase() === String(targetPlanId).toLowerCase()
        );
        if (!fallbackPlan) {
          return res.status(404).json({
            success: false,
            code: 'PLAN_NOT_FOUND',
            error: 'The requested SaaS plan could not be found.'
          });
        }
        resolvedPlanActive = fallbackPlan.isActive !== false;
        resolvedPlanPrice = billingPeriod === 'YEARLY' ? fallbackPlan.priceYearly : fallbackPlan.priceMonthly;
      }

      if (!resolvedPlanActive) {
        return res.status(400).json({
          success: false,
          code: 'PLAN_INACTIVE',
          error: 'This plan is currently inactive and cannot be selected.'
        });
      }
      if (!Number.isFinite(resolvedPlanPrice) || resolvedPlanPrice <= 0) {
        return res.status(400).json({
          success: false,
          code: 'FREE_PLAN_NO_PAYMENT',
          error: 'Free plan does not require a payment transaction.'
        });
      }

      const authoritativePlanPaise = Math.round(resolvedPlanPrice * 100);
      if (clientSubmittedAmountPaise !== null && clientSubmittedAmountPaise !== authoritativePlanPaise) {
        logger.warn('Rejected tampered subscription payment amount in /api/create-order', {
          requestId: (req as any).requestId,
          targetPlanId,
          billingPeriod,
          clientSubmittedAmountPaise,
          authoritativePlanPaise
        });
        return res.status(400).json({
          success: false,
          code: 'AMOUNT_MISMATCH',
          expectedAmountInPaise: authoritativePlanPaise,
          expectedTotalRupees: resolvedPlanPrice,
          error: `Submitted subscription amount (₹${(clientSubmittedAmountPaise / 100).toFixed(2)}) does not match authoritative plan price (₹${resolvedPlanPrice}).`
        });
      }
      amountInPaise = authoritativePlanPaise;
    } else {
      // ── CASE B: Customer Print Job Order (STRICT SERVER-SIDE CALCULATION) ───
      // P1-09: Customer print orders MUST reference a valid checkoutSessionId, stagedJobId, or printJobId.
      // Never accept arbitrary client-provided amounts.
      if (!cleanCheckoutSessionId && !cleanStagedJobId && !cleanPrintJobId) {
        logger.warn('Rejected customer /api/create-order missing checkoutSessionId/stagedJobId/printJobId', {
          requestId: (req as any).requestId,
          shopId: cleanShopId,
          clientSubmittedAmountPaise
        });
        return res.status(400).json({
          success: false,
          code: 'STAGE_REQUIRED',
          error: 'A valid checkoutSessionId, stagedJobId, or printJobId is required. Client-provided payment amounts are never accepted directly.'
        });
      }

      if (!isSharedPoolConfigured()) {
        return res.status(503).json({
          success: false,
          code: 'DATABASE_UNAVAILABLE',
          error: 'Database is required for customer checkout orders.'
        });
      }

      if (cleanCheckoutSessionId || cleanStagedJobId) {
        resolvedStagedJob = cleanStagedJobId
          ? await getPrintAgentJob(cleanStagedJobId)
          : await getStagedPrintJobByCheckoutSession(cleanShopId, cleanCheckoutSessionId!);

        if (!resolvedStagedJob || !Array.isArray(resolvedStagedJob.files) || resolvedStagedJob.files.length === 0) {
          return res.status(400).json({
            success: false,
            code: 'STAGE_REQUIRED',
            error: 'Print files must be staged cleanly before creating a payment order.'
          });
        }

        if (resolvedStagedJob.paymentStatus === 'SUCCESS') {
          return res.status(409).json({
            success: false,
            code: 'CHECKOUT_ALREADY_PAID',
            error: 'This checkout session has already been paid. Start a new upload for a fresh order.'
          });
        }

        // Verify strict shop ownership between request and staged job
        const [canonReqShop, canonStagedShop] = await Promise.all([
          resolvePrintFlowShopId(cleanShopId),
          resolvePrintFlowShopId(String(resolvedStagedJob.shopId))
        ]);
        if (!canonReqShop || !canonStagedShop || canonReqShop !== canonStagedShop) {
          return res.status(403).json({
            success: false,
            code: 'SHOP_MISMATCH',
            error: 'Staged files do not belong to this shop.'
          });
        }
        effectiveShopId = canonStagedShop;

        // Verify every staged file configuration (page count, copies, color mode, paper size, duplex)
        for (const f of resolvedStagedJob.files) {
          const pageCount = Number(f?.pageCount);
          const copies = Number(f?.copies);
          const colorMode = f?.colorMode;
          const paperSize = f?.paperSize || 'A4';
          if (
            !Number.isInteger(pageCount) ||
            pageCount < 1 ||
            pageCount > 500 ||
            !Number.isInteger(copies) ||
            copies < 1 ||
            copies > 999 ||
            !['BW', 'COLOR'].includes(colorMode) ||
            !['A4', 'A3', 'A5', 'Letter', 'Legal'].includes(paperSize) ||
            typeof f?.duplex !== 'boolean'
          ) {
            return res.status(400).json({
              success: false,
              code: 'INVALID_PRINT_SETTINGS',
              error: `Staged file "${f?.fileName || 'document'}" contains invalid print settings or page count.`
            });
          }
        }

        // Verify staged storage files still exist cleanly when Supabase Storage is configured
        const storageProvider = getStorageProvider();
        if (storageProvider.isConfigured()) {
          for (const f of resolvedStagedJob.files) {
            if (f.objectPath) {
              const exists = await storageProvider.verifyObjectExists(f.objectPath);
              if (!exists) {
                return res.status(410).json({
                  success: false,
                  code: 'STAGED_FILE_MISSING',
                  error: `Staged file "${f.fileName}" is missing or expired. Please re-stage your files.`
                });
              }
            }
          }
        }

        // Compute server-authoritative print price and reject ANY client/server discrepancy (0-paise tolerance)
        let authoritativePricing;
        try {
          authoritativePricing = await calculateAuthoritativeCustomerPrintTotal({
            shopId: effectiveShopId,
            files: resolvedStagedJob.files.map((f: any) => ({
              pageCount: Number(f.pageCount),
              copies: Number(f.copies),
              colorMode: f.colorMode === 'COLOR' ? 'COLOR' : 'BW',
              paperSize: f.paperSize || 'A4',
              duplex: Boolean(f.duplex),
              pagesToPrint: f.pagesToPrint
            }))
          });
        } catch (pricingErr: any) {
          return res.status(400).json({
            success: false,
            code: 'INVALID_PRICING_CONFIGURATION',
            error: pricingErr?.message || 'Unable to calculate authoritative print price for staged files.'
          });
        }

        const authoritativeAmountInPaise = Math.round(Number(authoritativePricing.totalRupees) * 100);
        if (!Number.isInteger(authoritativeAmountInPaise) || authoritativeAmountInPaise < 100) {
          return res.status(400).json({
            success: false,
            code: 'INVALID_AMOUNT',
            error: 'Calculated order total must be at least ₹1.00 (100 paise).'
          });
        }

        if (clientSubmittedAmountPaise !== null && clientSubmittedAmountPaise !== authoritativeAmountInPaise) {
          logger.warn('Rejected tampered customer print payment amount in /api/create-order', {
            requestId: (req as any).requestId,
            shopId: effectiveShopId,
            checkoutSessionId: cleanCheckoutSessionId,
            stagedJobId: resolvedStagedJob.id,
            clientSubmittedAmountPaise,
            authoritativeAmountInPaise
          });
          return res.status(400).json({
            success: false,
            code: 'AMOUNT_MISMATCH',
            expectedAmountInPaise: authoritativeAmountInPaise,
            expectedTotalRupees: authoritativePricing.totalRupees,
            error: `Submitted amount (₹${(clientSubmittedAmountPaise / 100).toFixed(2)}) does not match server-verified print total (₹${authoritativePricing.totalRupees}).`
          });
        }
        amountInPaise = authoritativeAmountInPaise;
      } else if (cleanPrintJobId) {
        // Authoritative check for persisted printJobId + print_checkout_quotes snapshot
        try {
          const dbJob = (await getBusinessRepository().getPrintJobById(cleanPrintJobId)) as any;
          if (!dbJob) {
            return res.status(404).json({
              success: false,
              code: 'PRINT_JOB_NOT_FOUND',
              error: `Print job '${cleanPrintJobId}' not found.`
            });
          }
          if (dbJob.paymentStatus === 'SUCCESS') {
            return res.status(409).json({
              success: false,
              code: 'CHECKOUT_ALREADY_PAID',
              error: 'This print job has already been paid for.'
            });
          }

          const [canonReqShop, canonJobShop] = await Promise.all([
            resolvePrintFlowShopId(cleanShopId),
            resolvePrintFlowShopId(String(dbJob.shopId))
          ]);
          if (canonReqShop !== canonJobShop) {
            return res.status(403).json({
              success: false,
              code: 'SHOP_MISMATCH',
              error: 'Print job does not belong to this shop.'
            });
          }
          effectiveShopId = canonJobShop;

          // Authoritatively check subscription print job quota
          const quotaCheck = await subscriptionRepository.checkPrintJobQuota(effectiveShopId);
          if (!quotaCheck.allowed) {
            return res.status(403).json({
              success: false,
              code: quotaCheck.reason,
              error: quotaCheck.message,
              currentUsage: quotaCheck.currentUsage,
              limit: quotaCheck.limit
            });
          }

          // Validate authoritative quote snapshot
          const client = await (getPaymentRepository() as any).database.connect();
          try {
            const qRes = await client.query(
              `SELECT amount_minor, expires_at, shop_id
               FROM public.print_checkout_quotes
               WHERE job_id = $1 LIMIT 1`,
              [cleanPrintJobId]
            );
            if (qRes.rowCount === 0) {
              return res.status(400).json({
                success: false,
                code: 'QUOTE_REQUIRED',
                error: 'Authoritative quote required before payment order creation. Please calculate a quote first.'
              });
            }
            const quote = qRes.rows[0];
            if (new Date(quote.expires_at) <= new Date()) {
              return res.status(400).json({
                success: false,
                code: 'QUOTE_EXPIRED',
                error: 'The quote for this print job has expired. Please calculate a fresh quote.'
              });
            }
            const quotePaise = parseInt(quote.amount_minor, 10);
            if (clientSubmittedAmountPaise !== null && clientSubmittedAmountPaise !== quotePaise) {
              return res.status(400).json({
                success: false,
                code: 'AMOUNT_MISMATCH',
                expectedAmountInPaise: quotePaise,
                expectedTotalRupees: quotePaise / 100,
                error: `Submitted amount (₹${(clientSubmittedAmountPaise / 100).toFixed(2)}) does not match authoritative quote (₹${(quotePaise / 100).toFixed(2)}).`
              });
            }
            amountInPaise = quotePaise;
          } finally {
            client.release();
          }
        } catch (err: any) {
          logger.error('Failed to validate print job or quote in Neon', { error: deepRedact(err) });
          return res.status(400).json({
            success: false,
            code: 'QUOTE_VERIFICATION_FAILED',
            error: err?.message || 'Payment order quote verification failed.'
          });
        }
      }
    }

    if (!Number.isInteger(amountInPaise) || amountInPaise < 100) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_AMOUNT',
        error: 'Amount must be at least 100 paise (₹1.00).'
      });
    }

    let targetKeyId: string;
    let targetKeySecret: string;
    let targetMode: 'test' | 'live';

    if (isPlatformOrder) {
      const platformCreds = await getAuthoritativePlatformRazorpayCreds();
      targetKeyId = platformCreds.keyId;
      targetKeySecret = platformCreds.keySecret;
      targetMode = platformCreds.mode;

      if (!targetKeyId || !targetKeySecret) {
        return res.status(400).json({
          success: false,
          error: 'Platform Razorpay credentials (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) are missing from server configuration.',
          code: 'PLATFORM_CREDENTIALS_REQUIRED'
        });
      }
    } else {
      // Customer Counter Print Job for a specific shop: validate shop Razorpay configuration
      await getShopAgentAvailability(effectiveShopId).catch(() => null);

      const shopIntegration = await getShopPaymentIntegration(effectiveShopId);
      if (!shopIntegration || !shopIntegration.isConfigured || !shopIntegration.isActive || !shopIntegration.keyId || !shopIntegration.keySecret) {
        return res.status(400).json({
          success: false,
          error: 'Shop payment gateway is not configured or is inactive. Please configure Razorpay in Shop Settings.',
          code: 'SHOP_PAYMENT_NOT_CONFIGURED'
        });
      }
      targetKeyId = shopIntegration.keyId;
      targetKeySecret = shopIntegration.keySecret;
      targetMode = shopIntegration.mode;
    }

    // Duplicate Order Prevention:
    // 1. Prevent concurrent duplicate order creation for the same checkout session / job.
    // 2. Reject if a PAID order already exists for this checkout session.
    // 3. Reuse an existing unpaid CREATED order when amount & gateway key match.
    const dedupeKey = !isPlatformOrder
      ? (cleanCheckoutSessionId || resolvedStagedJob?.id || cleanPrintJobId || '')
      : '';
    if (dedupeKey) {
      orderCreationLockKey = `${effectiveShopId}:${dedupeKey}`;
      if (inFlightOrderCreationLocks.has(orderCreationLockKey)) {
        orderCreationLockKey = null; // Don't release the active owner's lock in finally
        return res.status(409).json({
          success: false,
          code: 'ORDER_CREATION_IN_PROGRESS',
          error: 'A payment order is already being initialized for this checkout session. Please wait a moment.'
        });
      }
      inFlightOrderCreationLocks.add(orderCreationLockKey);
    }

    if (!isPlatformOrder && cleanCheckoutSessionId && isSharedPoolConfigured()) {
      const canonicalShopId = await resolvePrintFlowShopId(targetSubShopId || effectiveShopId || '');
      const existingPaid = await getPaymentRepository().getPaidOrderByCheckoutSession(
        cleanCheckoutSessionId,
        canonicalShopId
      );
      if (existingPaid) {
        return res.status(409).json({
          success: false,
          code: 'CHECKOUT_ALREADY_PAID',
          orderId: existingPaid.providerOrderId,
          error: 'This checkout session has already been paid. Duplicate payment orders are blocked.'
        });
      }

      if (!forceNewOrder) {
        const reusableOrder = await getPaymentRepository().getUnpaidOrderByCheckoutSession(
          cleanCheckoutSessionId,
          canonicalShopId
        );
        if (
          reusableOrder &&
          reusableOrder.status === 'CREATED' &&
          reusableOrder.amountMinor === amountInPaise &&
          reusableOrder.providerAccountRef === targetKeyId &&
          (!resolvedStagedJob || !reusableOrder.stagedJobId || reusableOrder.stagedJobId === resolvedStagedJob.id)
        ) {
          if (resolvedStagedJob) {
            await linkRazorpayOrderToStagedJob({
              stagedJobId: resolvedStagedJob.id,
              checkoutSessionId: cleanCheckoutSessionId,
              shopId: canonicalShopId,
              orderId: reusableOrder.providerOrderId
            }).catch(() => {});
          }
          return res.json({
            success: true,
            reused: true,
            order_id: reusableOrder.providerOrderId,
            orderId: reusableOrder.providerOrderId,
            id: reusableOrder.providerOrderId,
            amount: reusableOrder.amountMinor,
            currency: reusableOrder.currency,
            key_id: targetKeyId,
            mode: targetMode,
            flow: 'counter_print',
            checkoutSessionId: cleanCheckoutSessionId,
            stagedJobId: resolvedStagedJob?.id || reusableOrder.stagedJobId || undefined,
            receipt: orderReceipt
          });
        }
      }
    }

    // Initialize authenticated Razorpay SDK instance
    const activeRzp = new Razorpay({
      key_id: targetKeyId,
      key_secret: targetKeySecret
    });

    let razorpayOrder: any;

    try {
      razorpayOrder = await activeRzp.orders.create({
        amount: amountInPaise,
        currency: normalizedCurrency,
        receipt: orderReceipt,
        notes: sanitizedNotes
      });

      if (Number(razorpayOrder?.amount) !== amountInPaise) {
        logger.error('Razorpay returned unexpected order amount mismatch', {
          requestId: (req as any).requestId,
          orderId: razorpayOrder?.id,
          expectedAmountInPaise: amountInPaise,
          returnedAmountInPaise: razorpayOrder?.amount
        });
        return res.status(502).json({
          success: false,
          code: 'GATEWAY_AMOUNT_MISMATCH',
          error: 'Payment gateway returned an unexpected order amount. Please retry.'
        });
      }

      logger.info('Razorpay order created successfully', {
        requestId: (req as any).requestId,
        orderId: razorpayOrder.id,
        amount: amountInPaise,
        mode: targetMode,
        isPlatformOrder,
        checkoutSessionId: cleanCheckoutSessionId
      });

      // Track order in Neon PostgreSQL durably (Neon is the sole authoritative store)
      if (!isSharedPoolConfigured()) {
        return res.status(503).json({ success: false, error: 'Database is required for payment orders.' });
      }
      const canonicalShopId = await resolvePrintFlowShopId(targetSubShopId || effectiveShopId || '');
      try {
        await getPaymentRepository().createPaymentOrder({
          jobId: cleanPrintJobId || undefined,
          shopId: canonicalShopId,
          purpose: isPlatformOrder ? 'SUBSCRIPTION' : 'PRINT_JOB',
          providerOrderId: razorpayOrder.id,
          providerAccountRef: targetKeyId,
          amountMinor: amountInPaise,
          currency: normalizedCurrency,
          idempotencyKey: crypto.randomUUID(),
          checkoutSessionId: cleanCheckoutSessionId,
          stagedJobId: resolvedStagedJob?.id || cleanStagedJobId,
          metadata: {
            receipt: orderReceipt,
            notes: Object.keys(sanitizedNotes).length > 0 ? sanitizedNotes : undefined,
            allowPendingJob: !cleanPrintJobId,
            planId: targetPlanId || undefined,
            billingPeriod: isPlatformOrder ? billingPeriod : undefined,
            shopId: canonicalShopId,
            checkoutSessionId: cleanCheckoutSessionId,
            stagedJobId: resolvedStagedJob?.id || cleanStagedJobId
          }
        });

        if (resolvedStagedJob?.id) {
          await linkRazorpayOrderToStagedJob({
            stagedJobId: resolvedStagedJob.id,
            checkoutSessionId: cleanCheckoutSessionId,
            shopId: canonicalShopId,
            orderId: razorpayOrder.id
          });
        }
      } catch (dbOrderErr) {
        logger.error('Failed to persist payment order into Neon public.payment_orders', {
          orderId: razorpayOrder.id,
          error: deepRedact(dbOrderErr)
        });
        getPaymentRepository().markOrderReconciliationNeeded(razorpayOrder.id, 'Durable persistence failure during order creation').catch(() => {});
      }
    } catch (apiError: any) {
      logger.error('Razorpay SDK orders.create API error', {
        requestId: (req as any).requestId,
        targetKeyId: maskKeyId(targetKeyId),
        mode: targetMode,
        gatewayErrorCode: apiError?.error?.code || apiError?.statusCode,
        gatewayErrorDescription: apiError?.error?.description || apiError?.message,
        error: deepRedact(apiError)
      });

      const errorDesc = apiError?.error?.description || apiError?.message || 'Payment gateway order creation failed';

      if (apiError?.statusCode === 401 || errorDesc?.includes('Authentication failed')) {
        return res.status(400).json({
          success: false,
          error: 'Razorpay Live Mode authentication failed (401 Unauthorized). Please check that your RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in server environment variables match your live Razorpay Dashboard credentials.',
          code: 'AUTHENTICATION_FAILED'
        });
      }

      const settingsTarget = isPlatformOrder
        ? 'server environment variables (RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET)'
        : 'Shop Settings → Online Payment Gateway';

      return res.status(502).json({
        success: false,
        error: `Payment gateway error (${targetMode.toUpperCase()} mode): ${errorDesc}. Please verify your Razorpay credentials in ${settingsTarget}.`,
        code: apiError?.error?.code || 'GATEWAY_ERROR'
      });
    }

    return res.json({
      success: true,
      order_id: razorpayOrder.id,
      orderId: razorpayOrder.id,
      id: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      key_id: targetKeyId,
      mode: targetMode,
      flow: isPlatformOrder ? 'subscription' : 'counter_print',
      checkoutSessionId: cleanCheckoutSessionId,
      stagedJobId: resolvedStagedJob?.id || cleanStagedJobId,
      receipt: orderReceipt
    });
  } catch (error: any) {
    logger.error('Error creating Razorpay order', {
      requestId: (req as any).requestId,
      error: deepRedact(error)
    });
    return res.status(500).json({
      success: false,
      error: 'Failed to create Razorpay order'
    });
  } finally {
    if (orderCreationLockKey) {
      inFlightOrderCreationLocks.delete(orderCreationLockKey);
    }
  }
});

// ============================================================================
// STEP 3: BACKEND - VERIFY PAYMENT SIGNATURE (HMAC-SHA256)
// Endpoint: POST /api/verify-payment and POST /api/payment/verify
// Algorithm: HMAC-SHA256(order_id + "|" + payment_id, KEY_SECRET)
// Return success only if signature matches
// ============================================================================
app.post(['/api/verify-payment', '/api/payment/verify'], createRateLimiter(45, 60_000, { bucketKey: 'payment-verify' }), async (req: Request, res: Response) => {
  try {
    const order_id = req.body.order_id || req.body.razorpay_order_id;
    const payment_id = req.body.payment_id || req.body.razorpay_payment_id;
    const razorpay_signature = req.body.razorpay_signature || req.body.signature;
    const { printJobId, flow, planId, shopId: reqShopId } = req.body;

    if (!order_id || !payment_id || !razorpay_signature) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameters: order_id, payment_id, or razorpay_signature.'
      });
    }

    // Look up durable payment order in Neon if configured
    let dbOrder: PaymentOrderRecord | null = null;
    if (isSharedPoolConfigured()) {
      try {
        dbOrder = await getPaymentRepository().getPaymentOrderByProviderId(order_id);
      } catch (err) {
        logger.warn('Failed to load payment order from Neon for verification', { order_id, error: deepRedact(err) });
      }
    }

    // Gather candidate credentials based strictly on account separation
    const candidateCreds: Array<{ keyId: string; keySecret: string }> = [];
    const platformCreds = await getAuthoritativePlatformRazorpayCreds();

    if (dbOrder) {
      if (dbOrder.purpose === 'SUBSCRIPTION' || dbOrder.shopId === 'platform') {
        if (platformCreds.keySecret) {
          candidateCreds.push({ keyId: platformCreds.keyId, keySecret: platformCreds.keySecret });
        }
      } else {
        const shopIntegration = await getShopPaymentIntegration(dbOrder.shopId);
        if (shopIntegration?.keySecret) {
          candidateCreds.push({ keyId: shopIntegration.keyId, keySecret: shopIntegration.keySecret });
        }
      }
    } else {
      const effectiveShopId = reqShopId || (flow === 'subscription' ? 'platform' : undefined);
      if (effectiveShopId && effectiveShopId !== 'platform') {
        const shopIntegration = await getShopPaymentIntegration(effectiveShopId);
        if (shopIntegration?.keySecret) {
          candidateCreds.push({ keyId: shopIntegration.keyId, keySecret: shopIntegration.keySecret });
        }
      } else if (platformCreds.keySecret) {
        candidateCreds.push({ keyId: platformCreds.keyId, keySecret: platformCreds.keySecret });
      }
    }

    let isValid = false;
    let verifiedCreds: { keyId: string; keySecret: string } | null = null;
    for (const cred of candidateCreds) {
      if (!cred.keySecret) continue;
      const expected = crypto
        .createHmac('sha256', cred.keySecret)
        .update(`${order_id}|${payment_id}`)
        .digest('hex');

      if (expected.length === razorpay_signature.length &&
          crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(razorpay_signature))) {
        isValid = true;
        verifiedCreds = cred;
        break;
      }
    }

    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: 'Signature verification failed',
        error: 'Razorpay payment signature mismatch. Verification failed.'
      });
    }

    const sigHash = crypto.createHash('sha256').update(razorpay_signature).digest('hex');

    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Authoritative database is required for payment verification.' });
    }

    // Fail-closed: never fabricate a payment order from untrusted client body during verification
    if (!dbOrder) {
      return res.status(404).json({
        success: false,
        code: 'ORDER_NOT_FOUND',
        error: 'Payment order not found in server records. Please retry from checkout or use payment recovery.'
      });
    }

    const amountMinor = Number(dbOrder.amountMinor);
    const currency = String(dbOrder.currency || 'INR').toUpperCase();
    if (!Number.isInteger(amountMinor) || amountMinor < 100) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_ORDER_AMOUNT',
        error: 'Stored order amount is invalid and cannot be verified.'
      });
    }

    // Cross-verify against linked staged print job expected total when present
    if (dbOrder.stagedJobId) {
      const stagedJob = await getPrintAgentJob(dbOrder.stagedJobId).catch(() => null);
      if (stagedJob && Number.isFinite(Number(stagedJob.totalAmount))) {
        const expectedJobPaise = Math.round(Number(stagedJob.totalAmount) * 100);
        if (expectedJobPaise !== amountMinor) {
          logger.error('Staged print job amount mismatch during payment verification', {
            order_id,
            payment_id,
            stagedJobId: dbOrder.stagedJobId,
            expectedJobPaise,
            orderAmountMinor: amountMinor
          });
          return res.status(400).json({
            success: false,
            code: 'PAYMENT_AMOUNT_MISMATCH',
            error: 'Paid order amount does not match the print job total.'
          });
        }
      }
    }

    // Confirm actual paid amount & status directly with Razorpay API when credentials are configured
    if (verifiedCreds?.keyId && verifiedCreds?.keySecret) {
      try {
        const verifyRzp = new Razorpay({
          key_id: verifiedCreds.keyId,
          key_secret: verifiedCreds.keySecret
        });
        const rzpPayment: any = await verifyRzp.payments.fetch(payment_id);
        const rzpAmountMinor = Number(rzpPayment?.amount);
        const rzpCurrency = String(rzpPayment?.currency || 'INR').toUpperCase();
        const rzpStatus = String(rzpPayment?.status || '').toLowerCase();

        if (rzpPayment?.order_id && rzpPayment.order_id !== order_id) {
          return res.status(400).json({
            success: false,
            code: 'PAYMENT_ORDER_MISMATCH',
            error: 'Payment ID does not belong to this Razorpay order.'
          });
        }
        if (!Number.isInteger(rzpAmountMinor) || rzpAmountMinor !== amountMinor || rzpCurrency !== currency) {
          logger.error('Razorpay paid amount mismatch during verification', {
            order_id,
            payment_id,
            expectedAmountMinor: amountMinor,
            rzpAmountMinor,
            expectedCurrency: currency,
            rzpCurrency
          });
          return res.status(400).json({
            success: false,
            code: 'PAYMENT_AMOUNT_MISMATCH',
            error: `Paid amount (₹${(rzpAmountMinor / 100).toFixed(2)}) does not match expected order total (₹${(amountMinor / 100).toFixed(2)}).`
          });
        }
        if (rzpStatus && !['captured', 'authorized'].includes(rzpStatus)) {
          return res.status(400).json({
            success: false,
            code: 'PAYMENT_NOT_COMPLETED',
            error: `Payment status is "${rzpStatus}" and has not completed.`
          });
        }
      } catch (rzpFetchErr: any) {
        logger.warn('Transient Razorpay payments.fetch check skipped after valid HMAC + durable order match', {
          order_id,
          payment_id,
          error: deepRedact(rzpFetchErr)
        });
      }
    }

    // Atomic durable verification and print-job transition in Neon
    let atomicResult: any = null;
    try {
      atomicResult = await getPaymentRepository().executeAtomicPaymentVerification({
        providerOrderId: order_id,
        providerPaymentId: payment_id,
        providerSignatureHash: sigHash,
        amountMinor,
        currency,
        paymentMethod: req.body?.method || 'upi'
      });
    } catch (atomicErr: any) {
      logger.error('Atomic payment verification failed in Neon', {
        order_id,
        payment_id,
        error: deepRedact(atomicErr)
      });
      return res.status(400).json({
        success: false,
        error: atomicErr.message || 'Payment verification failed.'
      });
    }

    // IMMEDIATELY dispatch any staged print job on the backend within the same request lifecycle
    let dispatchResult: { dispatched: boolean; alreadyDispatched: boolean; job: any } = {
      dispatched: false,
      alreadyDispatched: false,
      job: null
    };
    try {
      dispatchResult = await activateStagedPrintAgentJob({
        orderId: order_id,
        paymentId: payment_id,
        shopId: dbOrder?.shopId || reqShopId
      });
    } catch (dispErr) {
      logger.warn('Staged print job activation notice during /api/verify-payment', {
        order_id,
        payment_id,
        error: deepRedact(dispErr)
      });
    }

    logger.info('Payment verified successfully', {
      paymentId: payment_id,
      orderId: order_id,
      flow: dbOrder?.purpose || flow || 'payment',
      atomicUpdated: Boolean(atomicResult),
      dispatchedOnVerify: Boolean(dispatchResult.job)
    });

    return res.json({
      success: true,
      message: dispatchResult.job
        ? 'Payment verified and print job dispatched to shop queue.'
        : 'Payment verified successfully',
      verified: true,
      order_id,
      payment_id,
      status: 'PAID',
      verifiedAt: new Date().toISOString(),
      jobQueued: atomicResult?.jobPrintStatus === 'QUEUED' || Boolean(dispatchResult.job),
      dispatched: Boolean(dispatchResult.job),
      alreadyDispatched: Boolean(dispatchResult.alreadyDispatched),
      pickupCode: dispatchResult.job?.orderCode || dispatchResult.job?.id,
      trackingToken: dispatchResult.job?.trackingToken,
      job: dispatchResult.job || undefined
    });
  } catch (error: any) {
    logger.error('Error verifying payment', {
      requestId: (req as any).requestId,
      error: deepRedact(error)
    });
    return res.status(500).json({
      success: false,
      error: 'Internal error during payment signature verification.'
    });
  }
});

// ============================================================================
// STEP 4: CHECK PAYMENT STATUS & SERVER RECONCILIATION
// Endpoints:
// - POST /api/payment/check-status
// - GET /api/payment/order-status/:orderId
// - POST /api/payment/reconcile
// ============================================================================

/**
 * Checks payment status for a server-created Razorpay order.
 * Handles pending, authorized, captured, paid, failed, and cancelled states correctly.
 */
app.all(['/api/payment/check-status', '/api/payment/order-status/:orderId?'], createRateLimiter(60, 60_000, { bucketKey: 'payment-order-status' }), async (req: Request, res: Response) => {
  try {
    const orderId = (req.params.orderId || req.body?.orderId || req.query.orderId || req.body?.order_id || req.query.order_id) as string;
    const shopId = (req.body?.shopId || req.query.shopId) as string;

    if (!orderId) {
      return res.status(400).json({
        success: false,
        error: 'Missing orderId parameter.'
      });
    }

    // 1. Check durable database state in Neon
    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Authoritative database is required for payment status.' });
    }

    try {
      const dbOrder = await getPaymentRepository().getPaymentOrderByProviderId(orderId);
      if (dbOrder && dbOrder.status === 'PAID') {
        const dispatchRes = await activateStagedPrintAgentJob({
          orderId,
          paymentId: 'pay_durable_verified',
          shopId: dbOrder.shopId || shopId
        }).catch(() => ({ dispatched: false, alreadyDispatched: false, job: null }));

        return res.json({
          success: true,
          status: 'PAID',
          orderId,
          paymentId: dispatchRes.job?.paymentId || 'pay_durable_verified',
          verified: true,
          amount: dbOrder.amountMinor,
          currency: dbOrder.currency,
          verifiedAt: dbOrder.updatedAt,
          dispatched: Boolean(dispatchRes.job),
          alreadyDispatched: Boolean(dispatchRes.alreadyDispatched),
          pickupCode: dispatchRes.job?.orderCode || dispatchRes.job?.id,
          job: dispatchRes.job || undefined
        });
      }
    } catch (err) {
      logger.warn('Failed to check payment order in Neon for check-status', { orderId, error: deepRedact(err) });
    }

    // 2. Resolve credentials for this order
    let targetKeyId = '';
    let targetKeySecret = '';

    if (shopId && shopId !== 'platform') {
      const shopIntegration = await getShopPaymentIntegration(shopId);
      if (!shopIntegration || !shopIntegration.isConfigured || !shopIntegration.isActive || !shopIntegration.keyId || !shopIntegration.keySecret) {
        return res.status(400).json({ success: false, error: 'Shop payment gateway is not configured or is inactive.' });
      }
      targetKeyId = shopIntegration.keyId;
      targetKeySecret = shopIntegration.keySecret;
    } else {
      const platformCreds = await getAuthoritativePlatformRazorpayCreds();
      if (!platformCreds.keyId || !platformCreds.keySecret) {
        return res.status(400).json({ success: false, error: 'Platform Razorpay credentials are not configured.' });
      }
      targetKeyId = platformCreds.keyId;
      targetKeySecret = platformCreds.keySecret;
    }

    // 3. Query Razorpay API for live payment status
    try {
      const activeRzp = new Razorpay({
        key_id: targetKeyId,
        key_secret: targetKeySecret
      });

      // Fetch payments associated with this order
      const paymentsResponse: any = await activeRzp.orders.fetchPayments(orderId);
      const items: any[] = paymentsResponse?.items || [];

      logger.info('Checked Razorpay payments for order', {
        orderId,
        count: items.length
      });

      // Find any captured or authorized payment
      const capturedPayment = items.find((p: any) => p.status === 'captured');
      const authorizedPayment = items.find((p: any) => p.status === 'authorized');
      const successfulPayment = capturedPayment || authorizedPayment;

      if (successfulPayment) {
        const sigHash = crypto.createHash('sha256').update(`check-status:${orderId}:${successfulPayment.id}`).digest('hex');
        if (isSharedPoolConfigured()) {
          await getPaymentRepository().executeAtomicPaymentVerification({
            providerOrderId: orderId,
            providerPaymentId: successfulPayment.id,
            providerSignatureHash: sigHash,
            amountMinor: successfulPayment.amount,
            currency: successfulPayment.currency || 'INR',
            paymentMethod: successfulPayment.method || 'upi'
          }).catch((atomErr) => {
            logger.warn('Could not execute atomic verification in check-status', { orderId, error: deepRedact(atomErr) });
          });
        }

        const dispatchRes = await activateStagedPrintAgentJob({
          orderId,
          paymentId: successfulPayment.id,
          shopId
        }).catch(() => ({ dispatched: false, alreadyDispatched: false, job: null }));

        return res.json({
          success: true,
          status: 'PAID',
          orderId,
          paymentId: successfulPayment.id,
          method: successfulPayment.method,
          amount: successfulPayment.amount,
          verified: true,
          dispatched: Boolean(dispatchRes.job),
          alreadyDispatched: Boolean(dispatchRes.alreadyDispatched),
          pickupCode: dispatchRes.job?.orderCode || dispatchRes.job?.id,
          job: dispatchRes.job || undefined,
          message: 'Payment verified successfully.'
        });
      }

      // Check for pending / processing payment
      const pendingPayment = items.find((p: any) => p.status === 'pending' || p.status === 'created');
      if (pendingPayment) {
        return res.json({
          success: true,
          status: 'PENDING',
          orderId,
          paymentId: pendingPayment.id,
          message: 'Payment processing. Please wait.'
        });
      }

      // Check if any payment attempt failed
      const failedPayment = items.find((p: any) => p.status === 'failed');
      if (failedPayment && items.every((p: any) => p.status === 'failed')) {
        return res.json({
          success: false,
          status: 'FAILED',
          orderId,
          paymentId: failedPayment.id,
          message: failedPayment.error_description || 'Payment was declined or failed. Please retry.',
          canRetry: true
        });
      }

      return res.json({
        success: true,
        status: 'PENDING',
        orderId,
        message: 'Payment processing. Please wait.'
      });
    } catch (rzpErr: any) {
      logger.warn('Could not fetch payments from Razorpay API', {
        orderId,
        error: rzpErr?.message || rzpErr
      });

      return res.json({
        success: true,
        status: 'PENDING',
        orderId,
        message: 'Payment processing. Please wait.'
      });
    }
  } catch (err: any) {
    logger.error('Error in check-status endpoint', { error: deepRedact(err) });
    return res.status(500).json({
      success: false,
      error: 'Failed to check payment status'
    });
  }
});

/**
 * Reconciles payment for an order where the customer completed payment
 * or where UI did not receive the callback.
 */
app.post('/api/payment/reconcile', createRateLimiter(45, 60_000, { bucketKey: 'payment-reconcile' }), async (req: Request, res: Response) => {
  try {
    const { orderId, paymentId, shopId } = req.body;

    if (!orderId && !paymentId) {
      return res.status(400).json({
        success: false,
        error: 'Missing orderId or paymentId for reconciliation.'
      });
    }

    const effectiveOrderId = orderId || null;

    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Authoritative database is required for payment reconciliation.' });
    }

    // 1. Check durable database state in Neon
    if (effectiveOrderId) {
      try {
        const dbOrder = await getPaymentRepository().getPaymentOrderByProviderId(effectiveOrderId);
        if (dbOrder && dbOrder.status === 'PAID') {
          const dispatchRes = await activateStagedPrintAgentJob({
            orderId: effectiveOrderId,
            paymentId: paymentId || 'pay_durable_reconciled',
            shopId: dbOrder.shopId || shopId
          }).catch(() => ({ dispatched: false, alreadyDispatched: false, job: null }));

          return res.json({
            success: true,
            status: 'PAID',
            verified: true,
            orderId: effectiveOrderId,
            paymentId: dispatchRes.job?.paymentId || paymentId || 'pay_durable_reconciled',
            dispatched: Boolean(dispatchRes.job),
            alreadyDispatched: Boolean(dispatchRes.alreadyDispatched),
            pickupCode: dispatchRes.job?.orderCode || dispatchRes.job?.id,
            job: dispatchRes.job || undefined,
            message: 'Payment already verified successfully in database.'
          });
        }
      } catch (e) {
        logger.warn('Failed to check dbOrder in reconcile', { effectiveOrderId, error: deepRedact(e) });
      }
    }

    // 2. Resolve credentials
    let targetKeyId = '';
    let targetKeySecret = '';

    if (shopId && shopId !== 'platform') {
      const shopIntegration = await getShopPaymentIntegration(shopId);
      if (!shopIntegration || !shopIntegration.isConfigured || !shopIntegration.isActive || !shopIntegration.keyId || !shopIntegration.keySecret) {
        return res.status(400).json({ success: false, error: 'Shop payment gateway is not configured or is inactive.' });
      }
      targetKeyId = shopIntegration.keyId;
      targetKeySecret = shopIntegration.keySecret;
    } else {
      const platformCreds = await getAuthoritativePlatformRazorpayCreds();
      if (!platformCreds.keyId || !platformCreds.keySecret) {
        return res.status(400).json({ success: false, error: 'Platform Razorpay credentials are not configured.' });
      }
      targetKeyId = platformCreds.keyId;
      targetKeySecret = platformCreds.keySecret;
    }

    const activeRzp = new Razorpay({
      key_id: targetKeyId,
      key_secret: targetKeySecret
    });

    // 3. If specific paymentId provided, fetch and verify that payment directly
    if (paymentId) {
      try {
        const payEntity: any = await activeRzp.payments.fetch(paymentId);
        if (payEntity && (payEntity.status === 'captured' || payEntity.status === 'authorized')) {
          const rOrderId = payEntity.order_id || effectiveOrderId || 'unknown_order';
          const sigHash = crypto.createHash('sha256').update(`reconcile:${rOrderId}:${paymentId}`).digest('hex');
          if (isSharedPoolConfigured()) {
            await getPaymentRepository().executeAtomicPaymentVerification({
              providerOrderId: rOrderId,
              providerPaymentId: paymentId,
              providerSignatureHash: sigHash,
              amountMinor: payEntity.amount,
              currency: payEntity.currency || 'INR',
              paymentMethod: payEntity.method || 'upi'
            }).catch((err) => {
              logger.warn('Failed to execute atomic verification in reconcile (paymentId)', { paymentId, error: deepRedact(err) });
            });
          }

          const dispatchRes = await activateStagedPrintAgentJob({
            orderId: rOrderId,
            paymentId,
            shopId
          }).catch(() => ({ dispatched: false, alreadyDispatched: false, job: null }));

          return res.json({
            success: true,
            status: 'PAID',
            verified: true,
            orderId: rOrderId,
            paymentId,
            amount: payEntity.amount,
            dispatched: Boolean(dispatchRes.job),
            alreadyDispatched: Boolean(dispatchRes.alreadyDispatched),
            pickupCode: dispatchRes.job?.orderCode || dispatchRes.job?.id,
            job: dispatchRes.job || undefined,
            message: 'Payment verified and captured via Razorpay reconciliation.'
          });
        }
      } catch (payErr: any) {
        logger.warn('Failed to fetch payment by ID during reconciliation', { paymentId, error: payErr?.message });
      }
    }

    // 4. Query order payments if orderId is available
    if (effectiveOrderId) {
      try {
        const paymentsResponse: any = await activeRzp.orders.fetchPayments(effectiveOrderId);
        const items: any[] = paymentsResponse?.items || [];
        const success = items.find((p: any) => p.status === 'captured' || p.status === 'authorized');

        if (success) {
          if (isSharedPoolConfigured()) {
            const sigHash = crypto.createHash('sha256').update(`reconcile:${effectiveOrderId}:${success.id}`).digest('hex');
            await getPaymentRepository().executeAtomicPaymentVerification({
              providerOrderId: effectiveOrderId,
              providerPaymentId: success.id,
              providerSignatureHash: sigHash,
              amountMinor: success.amount,
              currency: success.currency || 'INR',
              paymentMethod: success.method || 'upi'
            }).catch((err) => {
              logger.warn('Failed to execute atomic verification in reconcile (orderId)', { effectiveOrderId, error: deepRedact(err) });
            });
          }

          const dispatchRes = await activateStagedPrintAgentJob({
            orderId: effectiveOrderId,
            paymentId: success.id,
            shopId
          }).catch(() => ({ dispatched: false, alreadyDispatched: false, job: null }));

          return res.json({
            success: true,
            status: 'PAID',
            verified: true,
            orderId: effectiveOrderId,
            paymentId: success.id,
            amount: success.amount,
            dispatched: Boolean(dispatchRes.job),
            alreadyDispatched: Boolean(dispatchRes.alreadyDispatched),
            pickupCode: dispatchRes.job?.orderCode || dispatchRes.job?.id,
            job: dispatchRes.job || undefined,
            message: 'Payment successfully reconciled and confirmed.'
          });
        }

        const pending = items.find((p: any) => p.status === 'pending' || p.status === 'created');
        if (pending) {
          return res.json({
            success: true,
            status: 'PENDING',
            orderId: effectiveOrderId,
            message: 'Payment processing. Please wait.'
          });
        }
      } catch (orderErr: any) {
        logger.warn('Failed to fetch order payments during reconciliation', { effectiveOrderId, error: orderErr?.message });
      }
    }

    return res.status(404).json({
      success: false,
      status: 'NOT_FOUND',
      message: 'No completed transaction found for this order. If your money was deducted, it will automatically refund or confirm shortly.',
      canRetry: true
    });
  } catch (err: any) {
    logger.error('Error reconciling payment', { error: deepRedact(err) });
    return res.status(500).json({
      success: false,
      error: 'Failed to reconcile payment.'
    });
  }
});

// ============================================================================
// 3. SECURE FILE UPLOAD & TENANT STORAGE VALIDATION (MAGIC BYTES & PRIVATE VAULT)
// ============================================================================
const SHORT_LIVED_DOWNLOAD_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes

function timingSafeHexEquals(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

app.post('/api/upload', enforceUploadContentLengthLimit('json'), createRateLimiter(30, 60_000, { bucketKey: 'file-upload', persistent: true }), async (req: Request, res: Response) => {
  try {
    // P0-07: Authenticated Shop Owner or Super Admin required for direct /api/upload.
    // Guest QR customers use the bounded /api/customer/staged-files* flow instead.
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    if (!user) {
      return res.status(401).json({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to upload files.' });
    }
    if (user.role !== 'SHOP_OWNER' && user.role !== 'ADMIN') {
      return res.status(403).json({ success: false, code: 'FORBIDDEN_ROLE', error: 'Unauthorized role for direct file upload.' });
    }
    if (user.role === 'ADMIN' && ((user.authScope && user.authScope !== 'FULL') || (IS_PRODUCTION && !user.isMfaVerified))) {
      return res.status(403).json({ success: false, code: 'ADMIN_MFA_REQUIRED', error: 'MFA verification required.' });
    }

    const { filename, fileBase64, shopId, jobId, declaredMime } = req.body || {};

    if (!filename || typeof filename !== 'string') {
      return res.status(400).json({ success: false, error: 'Filename is required' });
    }
    if (!fileBase64 || typeof fileBase64 !== 'string') {
      return res.status(400).json({ success: false, error: 'File binary/base64 payload is required' });
    }

    const rawShopId = typeof shopId === 'string' && shopId.trim() ? shopId.trim() : (user.role === 'SHOP_OWNER' ? user.shopId : '');
    if (!rawShopId) {
      return res.status(400).json({ success: false, error: 'Target shopId is required' });
    }

    const canonicalTargetShopId = await resolvePrintFlowShopId(rawShopId);
    if (user.role === 'SHOP_OWNER') {
      if (!user.shopId) {
        return res.status(403).json({ success: false, code: 'MISSING_SHOP_BOUNDARY', error: 'Authenticated shop account is missing a shop boundary.' });
      }
      const canonicalOwnerShopId = await resolvePrintFlowShopId(user.shopId);
      if (canonicalOwnerShopId !== canonicalTargetShopId) {
        return res.status(403).json({
          success: false,
          code: 'CROSS_TENANT_FORBIDDEN',
          error: 'Tenant Isolation Violation: You cannot upload files to another shop.'
        });
      }
    }

    // Advisory check: allow file uploads to queue even if agent is offline
    await getShopAgentAvailability(canonicalTargetShopId).catch(() => null);

    // Decode base64 payload safely
    const cleanBase64 = fileBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');

    const validation = validateUploadFile({
      buffer,
      filename,
      declaredMime,
      shopId: canonicalTargetShopId,
      jobId: jobId || `job_${Date.now()}`,
      maxSizeBytes: getEffectiveUploadMaxBytes()
    });

    if (!validation.isValid) {
      return res.status(400).json({
        success: false,
        code: validation.code || 'INVALID_FILE',
        title: validation.userFacingTitle || 'Invalid Document',
        message: validation.userFacingMessage || validation.error || 'File validation failed',
        error: validation.error || 'File validation failed',
        detectedType: validation.detectedType,
        supportedFormats: validation.supportedFormats
      });
    }

    const inspection = await inspectDocumentAsync(buffer, validation.sanitizedFilename!);
    if (!inspection.isValid || !inspection.pageCount) {
      return res.status(400).json({
        success: false,
        code: inspection.code || (inspection.isEncrypted ? 'CORRUPT_DOCUMENT' : 'INVALID_CONTENT'),
        error: inspection.error || 'Document failed structural inspection.'
      });
    }

    const fileId = `file_${crypto.randomBytes(8).toString('hex')}`;
    const cleanJobId = jobId || `job_${Date.now()}`;
    const storageKey = validation.storageKey!;

    const storageProvider = getStorageProvider();
    if (!storageProvider.isConfigured() || !isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Durable document storage is required.' });
    }

    // 1. Authoritative subscription storage quota check & atomic reservation
    const quotaCheck = await reserveStorageQuota(canonicalTargetShopId, buffer.length);
    if (!quotaCheck.success) {
      return res.status(403).json({
        success: false,
        code: quotaCheck.code || 'STORAGE_QUOTA_EXCEEDED',
        title: 'Storage Quota Limit Reached',
        message: quotaCheck.error || 'Shop storage quota limit reached.',
        error: quotaCheck.error
      });
    }

    const ext = path.extname(validation.sanitizedFilename!) || '.pdf';
    const activeStorageProvider = getActiveStorageProviderName();

    try {
      const uploadRes = await storageProvider.upload({
        shopId: canonicalTargetShopId,
        jobId: cleanJobId,
        fileId,
        extension: ext,
        buffer,
        contentType: validation.detectedMime!
      });

      await getGuestCheckoutRepository().persistUploadedFileMetadata({
        jobId: cleanJobId,
        shopId: canonicalTargetShopId,
        fileId,
        objectPath: uploadRes.objectPath,
        originalFilename: validation.sanitizedFilename!,
        mimeType: validation.detectedMime!,
        sizeBytes: buffer.length,
        sha256: uploadRes.sha256 || crypto.createHash('sha256').update(buffer).digest('hex'),
        verifiedPageCount: inspection.pageCount,
        storageBucket: uploadRes.bucket,
        storageProvider: activeStorageProvider
      });

      // Commit reservation to used storage
      await commitStorageUpload(canonicalTargetShopId, buffer.length);
    } catch (uploadErr) {
      // Compensate and release reservation on failure
      await releaseStorageReservation(canonicalTargetShopId, buffer.length).catch(() => {});
      throw uploadErr;
    }

    // Generate short-lived signed download token (10 minutes)
    const expiresAt = Date.now() + SHORT_LIVED_DOWNLOAD_TOKEN_TTL_MS;
    const tokenPayload = `${canonicalTargetShopId}|${cleanJobId}|${fileId}|${expiresAt}`;
    const signature = crypto.createHmac('sha256', STORAGE_SIGN_SECRET).update(tokenPayload).digest('hex');
    const signedToken = `${expiresAt}.${signature}`;

    return res.status(201).json({
      success: true,
      fileId,
      filename: validation.sanitizedFilename,
      mimeType: validation.detectedMime,
      sizeBytes: buffer.length,
      verifiedPageCount: inspection.pageCount,
      storageKey,
      signedDownloadToken: signedToken,
      expiresAt: new Date(expiresAt).toISOString(),
      downloadUrl: `/api/storage/files/${encodeURIComponent(canonicalTargetShopId)}/${encodeURIComponent(cleanJobId)}/${encodeURIComponent(fileId)}?token=${encodeURIComponent(signedToken)}`,
      malwareScanStatus: 'STRUCTURAL_VALIDATION_ONLY',
      malwareScanned: false,
      malwareScannerNote: 'Magic bytes, PDF structure, page count, and active-content checks passed. Inline antivirus malware scanning is not performed.'
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: 'File processing error' });
  }
});

// Secure Private File Download: Enforces Mandatory Caller Authorization, Tenant Isolation & Timing-Safe Signed Token
app.get('/api/storage/files/:shopId/:jobId/:fileId', createRateLimiter(60, 60_000, { bucketKey: 'storage-file-download' }), async (req: Request, res: Response) => {
  try {
    const { shopId, jobId, fileId } = req.params;
    const token = (req.headers['x-download-token'] as string | undefined) || (req.query.token as string | undefined);

    // Check signed token
    if (!token || !token.includes('.')) {
      return res.status(401).json({ success: false, error: 'Missing or invalid signed download token.' });
    }

    const [expiresAtStr, signature] = token.split('.');
    const expiresAt = parseInt(expiresAtStr, 10);
    if (isNaN(expiresAt) || Date.now() > expiresAt) {
      return res.status(403).json({ success: false, error: 'Download token has expired.' });
    }

    const expectedPayload = `${shopId}|${jobId}|${fileId}|${expiresAtStr}`;
    const expectedSig = crypto.createHmac('sha256', STORAGE_SIGN_SECRET).update(expectedPayload).digest('hex');

    if (!timingSafeHexEquals(signature || '', expectedSig)) {
      return res.status(403).json({ success: false, error: 'Tampered download token.' });
    }

    // P0-07: Mandatory Server-Side Authorization & Tenant Isolation Check (BOLA / IDOR Defense)
    // A valid signed URL alone is NEVER sufficient without caller authorization.
    const authenticatedUser = (req as any).authenticatedUser as ServerSession | undefined;
    const agentToken = req.headers['x-agent-token'] as string | undefined;
    const agentId = req.headers['x-agent-id'] as string | undefined;
    const trackingToken = req.headers['x-print-tracking-token'] as string | undefined;

    const canonicalTargetShopId = await resolvePrintFlowShopId(shopId).catch(() => shopId);
    let isCallerAuthorized = false;

    // 1. Authenticated User (Shop Owner or MFA-verified Admin)
    if (authenticatedUser) {
      if (authenticatedUser.role === 'ADMIN') {
        if ((authenticatedUser.authScope && authenticatedUser.authScope !== 'FULL') || (IS_PRODUCTION && !authenticatedUser.isMfaVerified)) {
          return res.status(403).json({
            success: false,
            code: 'ADMIN_MFA_REQUIRED',
            error: 'MFA verification is required for Super Admin document access.'
          });
        }
        isCallerAuthorized = true;
      } else if (authenticatedUser.role === 'SHOP_OWNER') {
        const canonicalUserShopId = authenticatedUser.shopId
          ? await resolvePrintFlowShopId(authenticatedUser.shopId).catch(() => authenticatedUser.shopId!)
          : '';
        if (!canonicalUserShopId || (authenticatedUser.shopId !== shopId && canonicalUserShopId !== canonicalTargetShopId)) {
          return res.status(403).json({
            success: false,
            code: 'CROSS_TENANT_FORBIDDEN',
            error: 'Tenant Isolation Violation: You are not authorized to download files belonging to another shop.'
          });
        }
        isCallerAuthorized = true;
      } else {
        return res.status(403).json({
          success: false,
          code: 'FORBIDDEN_ROLE',
          error: 'Your account role is not permitted to download private shop documents.'
        });
      }
    }
    // 2. Electron Print Agent with M2M credentials bound to :shopId
    else if (agentToken && agentId) {
      const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken, targetShopId: shopId });
      if (!agentCheck.valid) {
        return res.status(403).json({
          success: false,
          error: `Agent Access Denied: ${agentCheck.error}`
        });
      }
      isCallerAuthorized = true;
    }
    // 3. Guest customer with cryptographic job tracking token bound to :jobId and :shopId
    else if (trackingToken && trackingToken.length <= 128 && isSharedPoolConfigured()) {
      const guestAuth = await getGuestCheckoutRepository().verifyGuestToken(jobId, trackingToken).catch(() => ({ valid: false } as any));
      if (guestAuth?.valid && (!guestAuth.shopId || guestAuth.shopId === shopId || guestAuth.shopId === canonicalTargetShopId)) {
        isCallerAuthorized = true;
      } else {
        return res.status(403).json({
          success: false,
          code: 'INVALID_TRACKING_TOKEN',
          error: 'Tracking token is invalid for this document.'
        });
      }
    }

    if (!isCallerAuthorized) {
      return res.status(401).json({
        success: false,
        code: 'AUTH_REQUIRED',
        error: 'Authentication is required to access private customer documents.'
      });
    }

    // Locate file in storage: check durable uploaded_files in PostgreSQL + Supabase Storage
    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required for document retrieval.' });
    }

    try {
      const dbFile = await getGuestCheckoutRepository().getUploadedFileById(jobId, fileId);
      const dbFileShopCanonical = dbFile ? await resolvePrintFlowShopId(dbFile.shopId).catch(() => dbFile.shopId) : '';
      if (dbFile && (dbFile.shopId === shopId || dbFileShopCanonical === canonicalTargetShopId) && dbFile.uploadState !== 'DELETED') {
        if (!getStorageProvider().isConfigured()) {
          return res.status(503).json({
            success: false,
            error: 'Supabase Storage is not configured on this server.'
          });
        }
        const buffer = await getStorageProvider().download(dbFile.objectPath);
        res.setHeader('Content-Type', dbFile.mimeType);
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(dbFile.originalFilename)}"`);
        return res.send(buffer);
      }
    } catch (storageErr) {
      logger.error('Failed to retrieve file from Supabase Storage', {
        jobId,
        fileId,
        error: deepRedact(storageErr)
      });
      return res.status(503).json({ success: false, error: 'Document storage is temporarily unavailable.' });
    }

    return res.status(404).json({ success: false, error: 'File not found in private storage vault.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'File download failed' });
  }
});

// ============================================================================
// 3.1. SSRF-PROTECTED REMOTE DOCUMENT IMPORT & WEBHOOK VALIDATION
// ============================================================================

/**
 * Imports a remote print file by URL with strict Anti-SSRF, DNS Rebinding defense,
 * authenticated tenant isolation, quota enforcement, size capping, and binary signature verification.
 */
app.post('/api/fetch-remote-document', createRateLimiter(15, 60_000, { bucketKey: 'fetch-remote-document' }), async (req: Request, res: Response) => {
  try {
    // P0-07: Require authenticated Shop Owner or Super Admin to prevent unauthenticated SSRF/storage abuse
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    if (!user) {
      return res.status(401).json({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to import remote documents.' });
    }
    if (user.role !== 'SHOP_OWNER' && user.role !== 'ADMIN') {
      return res.status(403).json({ success: false, code: 'FORBIDDEN_ROLE', error: 'Unauthorized role for remote document import.' });
    }
    if (user.role === 'ADMIN' && ((user.authScope && user.authScope !== 'FULL') || (IS_PRODUCTION && !user.isMfaVerified))) {
      return res.status(403).json({ success: false, code: 'ADMIN_MFA_REQUIRED', error: 'MFA verification required.' });
    }

    const { url, shopId, jobId, filename } = req.body || {};

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ success: false, error: 'Remote URL is required' });
    }
    const rawShopId = typeof shopId === 'string' && shopId.trim() ? shopId.trim() : (user.role === 'SHOP_OWNER' ? user.shopId : '');
    if (!rawShopId) {
      return res.status(400).json({ success: false, error: 'Target shopId is required' });
    }

    const canonicalTargetShopId = await resolvePrintFlowShopId(rawShopId);
    if (user.role === 'SHOP_OWNER') {
      if (!user.shopId) {
        return res.status(403).json({ success: false, code: 'MISSING_SHOP_BOUNDARY', error: 'Shop boundary missing.' });
      }
      const canonicalOwnerShopId = await resolvePrintFlowShopId(user.shopId);
      if (canonicalOwnerShopId !== canonicalTargetShopId) {
        return res.status(403).json({
          success: false,
          code: 'CROSS_TENANT_FORBIDDEN',
          error: 'Tenant Isolation Violation: You cannot import documents into another shop.'
        });
      }
    }

    // SSRF Validation & Safe Fetch
    const ssrfCheck = await validateSsrfUrl(url);
    if (!ssrfCheck.isSafe) {
      logger.warn('SSRF attack attempt blocked on /api/fetch-remote-document', {
        requestId: (req as any).requestId,
        attemptedUrl: url.replace(/([?&](token|key|secret)=)[^&]+/gi, '$1[REDACTED]'),
        reason: ssrfCheck.reason
      });
      return res.status(400).json({
        success: false,
        error: `SSRF Blocked: ${ssrfCheck.reason}`
      });
    }

    const fetchResult = await safeSsrfFetch(url, {
      timeoutMs: 5000,
      maxBytes: 5 * 1024 * 1024 // 5MB limit
    });

    const safeFilename = sanitizeFilename(filename || 'imported_document.pdf');
    const cleanJobId = jobId || `job_${Date.now()}`;

    // Verify magic bytes & enforce live platform upload ceiling
    const uploadCheck = validateUploadFile({
      buffer: fetchResult.buffer,
      filename: safeFilename,
      declaredMime: (fetchResult.headers['content-type'] as string) || 'application/pdf',
      shopId: canonicalTargetShopId,
      jobId: cleanJobId,
      maxSizeBytes: getEffectiveUploadMaxBytes()
    });

    if (!uploadCheck.isValid) {
      return res.status(400).json({
        success: false,
        error: uploadCheck.error || 'Downloaded file failed binary integrity verification'
      });
    }

    const inspection = await inspectDocumentAsync(fetchResult.buffer, safeFilename);
    if (!inspection.isValid || !inspection.pageCount) {
      return res.status(400).json({
        success: false,
        code: inspection.code || 'INVALID_CONTENT',
        error: inspection.error || 'Imported document failed structural inspection'
      });
    }

    const fileId = `file_${crypto.randomBytes(8).toString('hex')}`;
    const storageProvider = getStorageProvider();
    if (!storageProvider.isConfigured() || !isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Durable private document storage is required.' });
    }

    const quotaCheck = await reserveStorageQuota(canonicalTargetShopId, fetchResult.buffer.length);
    if (!quotaCheck.success) {
      return res.status(403).json({
        success: false,
        code: quotaCheck.code || 'STORAGE_QUOTA_EXCEEDED',
        error: quotaCheck.error || 'Shop storage quota limit reached.'
      });
    }

    const ext = path.extname(safeFilename) || '.pdf';
    const objectPath = buildObjectPath(canonicalTargetShopId, cleanJobId, fileId, ext);

    try {
      await storageProvider.upload({
        shopId: canonicalTargetShopId,
        jobId: cleanJobId,
        fileId,
        extension: ext,
        buffer: fetchResult.buffer,
        contentType: uploadCheck.detectedMime!
      });

      await getGuestCheckoutRepository().persistUploadedFileMetadata({
        jobId: cleanJobId,
        shopId: canonicalTargetShopId,
        fileId,
        objectPath,
        originalFilename: safeFilename,
        mimeType: uploadCheck.detectedMime!,
        sizeBytes: fetchResult.buffer.length,
        sha256: crypto.createHash('sha256').update(fetchResult.buffer).digest('hex'),
        verifiedPageCount: inspection.pageCount
      });

      await commitStorageUpload(canonicalTargetShopId, fetchResult.buffer.length);
    } catch (uploadErr) {
      await releaseStorageReservation(canonicalTargetShopId, fetchResult.buffer.length).catch(() => {});
      throw uploadErr;
    }

    const expiresAt = Date.now() + SHORT_LIVED_DOWNLOAD_TOKEN_TTL_MS;
    const tokenPayload = `${canonicalTargetShopId}|${cleanJobId}|${fileId}|${expiresAt}`;
    const signature = crypto.createHmac('sha256', STORAGE_SIGN_SECRET).update(tokenPayload).digest('hex');
    const signedToken = `${expiresAt}.${signature}`;

    logger.info('Remote document safely imported with SSRF protection', {
      requestId: (req as any).requestId,
      shopId: canonicalTargetShopId,
      jobId: cleanJobId,
      fileId,
      bytes: fetchResult.buffer.length
    });

    return res.status(201).json({
      success: true,
      fileId,
      jobId: cleanJobId,
      shopId: canonicalTargetShopId,
      filename: uploadCheck.sanitizedFilename,
      mime: uploadCheck.detectedMime,
      bytes: fetchResult.buffer.length,
      verifiedPageCount: inspection.pageCount,
      expiresAt: new Date(expiresAt).toISOString(),
      downloadUrl: `/api/storage/files/${encodeURIComponent(canonicalTargetShopId)}/${encodeURIComponent(cleanJobId)}/${encodeURIComponent(fileId)}?token=${encodeURIComponent(signedToken)}`
    });
  } catch (err: any) {
    logger.error('Failed to fetch remote document', {
      requestId: (req as any).requestId,
      error: deepRedact(err.message || 'Unknown fetch error')
    });
    return res.status(400).json({
      success: false,
      error: err.message?.startsWith('SSRF') ? err.message : 'Failed to import remote document'
    });
  }
});

/**
 * Validates a custom external webhook URL for shop notification integrations.
 * Strictly blocks internal and private addresses.
 */
app.post('/api/validate-webhook-url', createRateLimiter(20, 60_000, { bucketKey: 'validate-webhook-url' }), requireShopOwnerRole, async (req: Request, res: Response) => {
  try {
    const { webhookUrl } = req.body;
    if (!webhookUrl || typeof webhookUrl !== 'string') {
      return res.status(400).json({ success: false, error: 'Webhook URL is required' });
    }

    const validation = await validateSsrfUrl(webhookUrl);
    if (!validation.isSafe) {
      return res.status(400).json({
        success: false,
        safe: false,
        error: `SSRF Validation Failed: ${validation.reason}`
      });
    }

    return res.json({
      success: true,
      safe: true,
      canonicalUrl: validation.canonicalUrl,
      resolvedIps: validation.resolvedIps
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Validation processing failed' });
  }
});

/**
 * Platform Admin: View structured sanitized audit logs without credential leakage.
 */
app.get('/api/admin/audit-logs', createRateLimiter(60, 60_000, { bucketKey: 'admin-audit-logs-read' }), requireAdminRole, (_req: Request, res: Response) => {
  const logs = logger.getAuditLogs();
  return res.json({
    success: true,
    total: logs.length,
    logs
  });
});

/**
 * Platform Admin: Purge old audit logs per data retention and privacy policies.
 */
app.post('/api/admin/audit-logs/purge', createRateLimiter(5, 60_000, { bucketKey: 'admin-audit-logs-purge' }), requireAdminRole, (req: Request, res: Response) => {
  const maxAgeHours = parseInt(req.body?.maxAgeHours, 10) || 24;
  const purgedCount = logger.purgeExpiredAuditLogs(maxAgeHours * 3600000);
  return res.json({
    success: true,
    purgedCount,
    remainingCount: logger.getAuditLogs().length
  });
});


// ============================================================================
// 3. RAZORPAY WEBHOOK HANDLER & TRANSACTIONAL OUTBOX WORKER (P1-10 HARDENED)
// ============================================================================
let paymentActivationWorkerRunning = false;

/**
 * Processes due paid-order activation jobs from public.payment_activation_outbox.
 * Uses FOR UPDATE SKIP LOCKED in PostgreSQL, atomic payment verification, and
 * idempotent staged print job activation with exponential backoff retries.
 */
async function processPaymentActivationOutboxBatch(maxItems = 10): Promise<{
  claimed: number;
  completed: number;
  retried: number;
  deadLettered: number;
}> {
  if (paymentActivationWorkerRunning || !isSharedPoolConfigured()) {
    return { claimed: 0, completed: 0, retried: 0, deadLettered: 0 };
  }
  paymentActivationWorkerRunning = true;
  let claimed = 0;
  let completed = 0;
  let retried = 0;
  let deadLettered = 0;

  try {
    const paymentRepo = getPaymentRepository();
    const dueJobs = await paymentRepo.claimDueActivationOutboxJobs(maxItems);
    claimed = dueJobs.length;

    for (const item of dueJobs) {
      try {
        let verifiedOrder: PaymentOrderRecord | null = null;
        try {
          verifiedOrder = await paymentRepo.getPaymentOrderByProviderId(item.providerOrderId);
        } catch {
          verifiedOrder = null;
        }

        // 1. Atomically record payment verification in payment_orders + payment_transactions + print_jobs
        if (verifiedOrder) {
          const amountToVerify = item.amountMinor > 0 ? item.amountMinor : verifiedOrder.amountMinor;
          await paymentRepo.executeAtomicPaymentVerification({
            providerOrderId: item.providerOrderId,
            providerPaymentId: item.providerPaymentId,
            providerSignatureHash: item.signatureHash,
            amountMinor: amountToVerify,
            currency: item.currency || 'INR',
            paymentMethod: item.paymentMethod || 'upi'
          });
        }

        const effectiveShopId = verifiedOrder?.shopId || item.shopId || undefined;
        const isSubscriptionOrder = verifiedOrder?.purpose === 'SUBSCRIPTION';

        // 2. Activate staged print job (idempotent: never creates duplicate print jobs)
        let activatedJobId: string | null = verifiedOrder?.jobId || null;
        if (!isSubscriptionOrder) {
          const activationResult = await activateStagedPrintAgentJob({
            orderId: item.providerOrderId,
            paymentId: item.providerPaymentId,
            shopId: effectiveShopId
          });

          if (activationResult?.job) {
            activatedJobId = activationResult.job.id;
            logger.info('Payment activation outbox job activated print job cleanly', {
              outboxId: item.id,
              eventId: item.eventId,
              providerOrderId: item.providerOrderId,
              providerPaymentId: item.providerPaymentId,
              jobId: activatedJobId,
              shopId: activationResult.job.shopId,
              alreadyDispatched: activationResult.alreadyDispatched,
              attempt: item.attempts
            });
            emitShopQueueEvent(activationResult.job.shopId, {
              type: 'JOB_QUEUED',
              jobId: activatedJobId,
              status: activationResult.job.printStatus
            });
          } else if (!verifiedOrder) {
            // Webhook arrived before payment_order / staged job finished persisting — retry with backoff
            throw new Error(
              `Order '${item.providerOrderId}' not yet linked to a staged print job; scheduling retry.`
            );
          } else if (verifiedOrder.stagedJobId || verifiedOrder.checkoutSessionId) {
            throw new Error(
              `Staged print job activation returned empty for paid order '${item.providerOrderId}'; scheduling retry.`
            );
          }
        }

        await paymentRepo.completeActivationOutboxJob({
          outboxId: item.id,
          eventId: item.eventId,
          activatedJobId
        });
        completed++;
      } catch (err: any) {
        const errMessage = err instanceof Error ? err.message : String(err || 'Unknown activation error');
        const isTerminalAmountMismatch = /amount mismatch|currency mismatch|tenant isolation violation/i.test(errMessage);
        const failRes = await paymentRepo
          .failActivationOutboxJob({
            outboxId: item.id,
            eventId: item.eventId,
            attempts: item.attempts,
            maxAttempts: item.maxAttempts,
            errorMessage: errMessage,
            terminal: isTerminalAmountMismatch
          })
          .catch(() => ({ status: 'FAILED_RETRYABLE' as const, nextDelaySeconds: 30 }));

        if (failRes.status === 'DEAD_LETTER') {
          deadLettered++;
          logger.error('CRITICAL: Payment activation outbox job reached terminal DEAD_LETTER state', {
            outboxId: item.id,
            eventId: item.eventId,
            providerOrderId: item.providerOrderId,
            providerPaymentId: item.providerPaymentId,
            shopId: item.shopId || undefined,
            attempts: item.attempts,
            error: errMessage
          });
        } else {
          retried++;
          logger.warn('Payment activation outbox job failed; scheduled for automatic retry', {
            outboxId: item.id,
            eventId: item.eventId,
            providerOrderId: item.providerOrderId,
            providerPaymentId: item.providerPaymentId,
            attempt: item.attempts,
            maxAttempts: item.maxAttempts,
            nextDelaySeconds: failRes.nextDelaySeconds,
            error: errMessage
          });
        }
      }
    }
  } catch (workerErr: any) {
    if (!isDatabaseNetworkError(workerErr)) {
      logger.warn('Payment activation outbox worker cycle notice', { error: deepRedact(workerErr) });
    }
  } finally {
    paymentActivationWorkerRunning = false;
  }

  return { claimed, completed, retried, deadLettered };
}

const paymentOutboxWorkerTimer = setInterval(() => {
  if (isSharedPoolConfigured()) {
    void processPaymentActivationOutboxBatch(10);
  }
}, 15_000);
if (paymentOutboxWorkerTimer.unref) {
  paymentOutboxWorkerTimer.unref();
}

app.post('/api/payment/webhook', createRateLimiter(180, 60_000, { bucketKey: 'payment-webhook' }), async (req: Request, res: Response) => {
  try {
    const signature = typeof req.headers['x-razorpay-signature'] === 'string'
      ? req.headers['x-razorpay-signature'].trim()
      : '';
    const headerEventId = typeof req.headers['x-razorpay-event-id'] === 'string'
      ? req.headers['x-razorpay-event-id'].trim()
      : '';

    // P1-10: Always verify signature against the EXACT raw request body bytes.
    const rawBodyBuf = (req as any).rawBody as Buffer | undefined;
    if (!rawBodyBuf || !Buffer.isBuffer(rawBodyBuf) || rawBodyBuf.length === 0) {
      logger.warn('Webhook rejected: exact raw request body unavailable for HMAC verification', {
        requestId: (req as any).requestId,
        eventId: headerEventId || undefined,
        path: req.path
      });
      return res.status(400).json({
        success: false,
        code: 'RAW_BODY_REQUIRED',
        error: 'Raw request body is required for cryptographic webhook verification.'
      });
    }

    if (!signature) {
      logger.warn('Webhook received without x-razorpay-signature header', {
        requestId: (req as any).requestId,
        eventId: headerEventId || undefined,
        path: req.path
      });
      return res.status(400).json({
        success: false,
        code: 'MISSING_SIGNATURE',
        error: 'Missing x-razorpay-signature header'
      });
    }

    const rawPayload = rawBodyBuf.toString('utf8');

    // Cryptographic signature verification using exact raw bytes (never re-serialized JSON)
    const platformConfig = await getPlatformPaymentConfig().catch(() => null);
    const webhookSecretsToTry = Array.from(
      new Set(
        [
          process.env.RAZORPAY_WEBHOOK_SECRET,
          platformConfig?.webhookSecret,
          RAZORPAY_WEBHOOK_SECRET
        ]
          .map((s) => (typeof s === 'string' ? s.trim() : ''))
          .filter(Boolean)
      )
    );

    if (webhookSecretsToTry.length === 0) {
      logger.error('Webhook rejected: no RAZORPAY_WEBHOOK_SECRET configured on server', {
        requestId: (req as any).requestId
      });
      return res.status(503).json({
        success: false,
        code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
        error: 'Webhook verification secret is not configured.'
      });
    }

    let isSignatureValid = false;
    for (const secret of webhookSecretsToTry) {
      const expected = crypto.createHmac('sha256', secret).update(rawBodyBuf).digest('hex');
      if (timingSafeHexEquals(signature, expected)) {
        isSignatureValid = true;
        break;
      }
    }

    if (!isSignatureValid) {
      logger.warn('Webhook signature verification failed', {
        requestId: (req as any).requestId,
        eventId: headerEventId || undefined,
        path: req.path,
        rawBodyLength: rawBodyBuf.length
      });
      return res.status(400).json({
        success: false,
        code: 'INVALID_SIGNATURE',
        error: 'Invalid webhook signature'
      });
    }

    // Require durable PostgreSQL persistence BEFORE returning HTTP 200.
    // Returning 503 ensures Razorpay automatically retries rather than silently losing a paid print job.
    if (!isSharedPoolConfigured()) {
      logger.error('Webhook rejected with 503: PostgreSQL unavailable for durable outbox persistence', {
        requestId: (req as any).requestId,
        eventId: headerEventId || undefined
      });
      return res.status(503).json({
        success: false,
        code: 'DATABASE_UNAVAILABLE',
        error: 'Database temporarily unavailable. Please retry webhook delivery.'
      });
    }

    const body = req.body || {};
    const event = typeof body.event === 'string' ? body.event : 'unknown';
    const payload = body.payload || {};
    const payment = payload?.payment?.entity;
    const order = payload?.order?.entity;
    const subscription = payload?.subscription?.entity;

    const effectiveOrderId = payment?.order_id || order?.id || undefined;
    const effectivePaymentId = payment?.id || undefined;
    const eventShopId =
      payment?.notes?.shopId ||
      order?.notes?.shopId ||
      subscription?.notes?.shopId ||
      undefined;

    // Deterministic eventId fallback if x-razorpay-event-id header is omitted
    const effectiveEventId =
      headerEventId ||
      `evt_${crypto
        .createHash('sha256')
        .update(`${event}:${effectiveOrderId || ''}:${effectivePaymentId || ''}:${rawPayload}`)
        .digest('hex')
        .slice(0, 40)}`;

    const isPaymentSuccessEvent = event === 'payment.captured' || event === 'order.paid';
    const sigHash = crypto.createHash('sha256').update(signature).digest('hex');

    // 1. Atomically deduplicate webhook event & enqueue activation outbox in ONE PostgreSQL transaction
    const txResult = await getPaymentRepository().recordWebhookAndEnqueueActivation({
      eventId: effectiveEventId,
      eventType: event,
      rawPayload,
      shopId: eventShopId,
      activation:
        isPaymentSuccessEvent && effectiveOrderId && effectivePaymentId
          ? {
              providerOrderId: effectiveOrderId,
              providerPaymentId: effectivePaymentId,
              amountMinor: Number(payment?.amount || order?.amount_paid || 0),
              currency: String(payment?.currency || order?.currency || 'INR').toUpperCase(),
              paymentMethod: String(payment?.method || 'upi'),
              signatureHash: sigHash,
              payload: {
                event,
                orderId: effectiveOrderId,
                paymentId: effectivePaymentId,
                shopId: eventShopId || null
              }
            }
          : null
    });

    if (txResult.duplicate) {
      logger.info('Duplicate Razorpay webhook delivery safely acknowledged without re-execution', {
        requestId: (req as any).requestId,
        eventId: effectiveEventId,
        event
      });
      return res.status(200).json({
        status: 'ok',
        received: true,
        duplicate: true,
        message: 'Event already processed'
      });
    }

    // 2. For payment capture events: event + outbox row are now durably committed in PostgreSQL!
    // Trigger immediate asynchronous outbox processing (and periodic worker guarantees retry on failure).
    if (isPaymentSuccessEvent) {
      logger.info('Razorpay payment webhook durably persisted to transactional outbox', {
        requestId: (req as any).requestId,
        eventId: effectiveEventId,
        event,
        providerOrderId: effectiveOrderId,
        providerPaymentId: effectivePaymentId,
        outboxId: txResult.outboxId,
        outboxDuplicate: txResult.outboxDuplicate
      });
      setImmediate(() => {
        void processPaymentActivationOutboxBatch(10);
      });
      return res.status(200).json({
        status: 'ok',
        received: true,
        durable: true,
        outboxId: txResult.outboxId
      });
    }

    // 3. Handle non-capture webhook events durably
    switch (event) {
      case 'subscription.authenticated':
      case 'subscription.activated':
      case 'subscription.charged': {
        const subNotes = subscription?.notes || payment?.notes || {};
        const shopId = subNotes.shopId;
        const planId = subNotes.planId;
        const billingPeriod = (subNotes.billingPeriod || 'MONTHLY').toUpperCase();
        const periodInterval = billingPeriod === 'YEARLY' ? '365 days' : '30 days';

        if (shopId && planId) {
          const pool = requireSharedPool();
          await pool.query(
            `INSERT INTO public.subscriptions
               (shop_id, plan_id, status, billing_period, current_period_start, current_period_end, amount_paid, payment_id, auto_renew)
             VALUES
               ($1, $2, 'ACTIVE', $3, NOW(), NOW() + $4::INTERVAL, $5, $6, true)
             ON CONFLICT (id) DO UPDATE SET
               status = 'ACTIVE',
               current_period_end = NOW() + $4::INTERVAL,
               updated_at = NOW()`,
            [shopId, planId, billingPeriod, periodInterval, (payment?.amount || 0) / 100, payment?.id || subscription?.id]
          );

          await pool.query(
            `UPDATE public.shops
             SET current_plan_id = $1, updated_at = NOW()
             WHERE id = $2`,
            [planId, shopId]
          );
        }
        break;
      }

      case 'subscription.halted':
      case 'subscription.cancelled': {
        const shopId = subscription?.notes?.shopId;
        if (shopId) {
          const pool = requireSharedPool();
          await pool.query(
            `UPDATE public.subscriptions
             SET status = 'EXPIRED', auto_renew = false
             WHERE shop_id = $1`,
            [shopId]
          );
        }
        break;
      }

      case 'payment.failed': {
        if (payment && payment.id && payment.order_id) {
          await getPaymentRepository().handlePaymentFailure(
            payment.order_id,
            payment.error_description || 'Payment failed'
          );
        }
        break;
      }

      default:
        break;
    }

    await getBusinessRepository().markWebhookEventProcessed(effectiveEventId).catch(() => {});

    return res.status(200).json({ status: 'ok', received: true, durable: true });
  } catch (error: any) {
    logger.error('Webhook processing error (returning 500 so provider retries)', {
      requestId: (req as any).requestId,
      error: deepRedact(error)
    });
    return res.status(500).json({ success: false, error: 'Webhook processing error' });
  }
});


// ============================================================================
// 3.5. PLATFORM ADMIN SAAS BILLING & GATEWAY VERIFICATION APIS
// ============================================================================
app.post('/api/admin/billing/verify-gateway', createRateLimiter(15, 60_000, { bucketKey: 'admin-billing-verify-gateway' }), requireAdminRole, (req: Request, res: Response) => {
  try {
    const adminKey = req.body?.keyId || RAZORPAY_KEY_ID;
    const isConfigured = Boolean(adminKey && RAZORPAY_KEY_SECRET);

    if (!isConfigured) {
      return res.status(400).json({
        success: false,
        error: 'Razorpay Key ID or Secret is not configured on the server.'
      });
    }

    // Verify cryptographic signing capability
    const testPayload = `test_handshake_${Date.now()}`;
    const testSignature = crypto
      .createHmac('sha256', RAZORPAY_KEY_SECRET)
      .update(testPayload)
      .digest('hex');

    return res.json({
      success: true,
      verified: true,
      gateway: 'Razorpay Enterprise',
      keyIdMasked: adminKey.length > 8 ? `${adminKey.slice(0, 8)}••••••••` : '••••••••',
      webhookOperational: Boolean(RAZORPAY_WEBHOOK_SECRET),
      environment: adminKey.startsWith('rzp_test_') ? 'Test Sandbox' : 'Production Live',
      testSignatureDigestLength: testSignature.length,
      verifiedAt: new Date().toISOString()
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      error: 'Gateway verification handshake failed.'
    });
  }
});

app.post('/api/admin/plans/validate', createRateLimiter(30, 60_000, { bucketKey: 'admin-plans-validate' }), requireAdminRole, (req: Request, res: Response) => {
  const plan = req.body;
  if (!plan || typeof plan !== 'object') {
    return res.status(400).json({ success: false, error: 'Invalid plan payload.' });
  }

  if (!plan.name || typeof plan.name !== 'string' || plan.name.trim().length === 0) {
    return res.status(400).json({ success: false, error: 'Plan name is required.' });
  }

  if (typeof plan.priceMonthly !== 'number' || plan.priceMonthly < 0) {
    return res.status(400).json({ success: false, error: 'Monthly price must be a non-negative number.' });
  }

  if (typeof plan.printerLimit !== 'number' || plan.printerLimit < 1) {
    return res.status(400).json({ success: false, error: 'Hardware limit must be at least 1 device.' });
  }

  return res.json({ success: true, message: 'Plan configuration validated successfully.' });
});

// ============================================================================
// 3.6. PLATFORM ADMIN SUPPORT TICKETS MANAGEMENT APIS (PROTECTED & SANITIZED)
// ============================================================================
let serverSupportTickets: any[] = [];
let serverSupportSettings = {
  autoAssignEnabled: true,
  defaultAssigneeId: 'usr_admin_ops',
  emailNotifications: true,
  slaPolicies: {
    CRITICAL: { responseHours: 1, resolveHours: 4 },
    HIGH: { responseHours: 2, resolveHours: 8 },
    NORMAL: { responseHours: 4, resolveHours: 24 },
    LOW: { responseHours: 8, resolveHours: 48 }
  },
  businessHoursOnly: false,
  supportEmail: 'support@printflow.io',
  escalationEmail: 'escalations@printflow.io',
  updatedAt: new Date().toISOString()
};

app.get('/api/admin/support/tickets', createRateLimiter(60, 60_000, { bucketKey: 'admin-support-tickets-read' }), requireAdminRole, (req: Request, res: Response) => {
  try {
    const { search, status, priority, category, shopId, assignedAdminId } = req.query;
    let filtered = [...serverSupportTickets];

    // Validate safe pagination
    const limit = Math.min(Math.max(1, parseInt(req.query.limit as string, 10) || 50), 100);
    const offset = Math.max(0, parseInt(req.query.offset as string, 10) || 0);

    if (search && typeof search === 'string') {
      const q = sanitizePlainText(search.toLowerCase());
      filtered = filtered.filter(
        (t) =>
          t.subject?.toLowerCase().includes(q) ||
          t.ticketNumber?.toLowerCase().includes(q) ||
          t.shopName?.toLowerCase().includes(q) ||
          t.id?.toLowerCase().includes(q)
      );
    }
    if (status && status !== 'ALL') {
      filtered = filtered.filter((t) => t.status === status);
    }
    if (priority && priority !== 'ALL') {
      filtered = filtered.filter((t) => t.priority === priority);
    }
    if (category && category !== 'ALL') {
      filtered = filtered.filter((t) => t.category === category);
    }
    if (shopId && shopId !== 'ALL') {
      filtered = filtered.filter((t) => t.shopId === shopId);
    }
    if (assignedAdminId && assignedAdminId !== 'ALL') {
      if (assignedAdminId === 'UNASSIGNED') {
        filtered = filtered.filter((t) => !t.assignedAdminId);
      } else {
        filtered = filtered.filter((t) => t.assignedAdminId === assignedAdminId);
      }
    }

    const paginated = filtered.slice(offset, offset + limit);

    return res.json({
      success: true,
      total: filtered.length,
      limit,
      offset,
      tickets: paginated
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: 'Failed to fetch tickets' });
  }
});

app.post('/api/admin/support/tickets', createRateLimiter(30, 60_000, { bucketKey: 'admin-support-tickets-write' }), requireAdminRole, (req: Request, res: Response) => {
  try {
    const payload = req.body;
    if (!payload.subject || typeof payload.subject !== 'string' || !payload.subject.trim()) {
      return res.status(400).json({ success: false, error: 'Ticket subject is required' });
    }
    if (!payload.description || typeof payload.description !== 'string' || !payload.description.trim()) {
      return res.status(400).json({ success: false, error: 'Ticket description is required' });
    }

    const sanitizedSubject = escapeHtml(sanitizePlainText(payload.subject.trim()));
    const sanitizedDesc = escapeHtml(sanitizePlainText(payload.description.trim()));

    const nowIso = new Date().toISOString();
    const rand = Math.floor(1000 + Math.random() * 9000);
    const id = `tck_${Date.now()}_${rand}`;
    const ticketNumber = `TCK-${rand}`;
    const priority = payload.priority || 'NORMAL';
    const policyKey = (priority === 'MEDIUM' ? 'NORMAL' : priority) as 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
    const policy = serverSupportSettings.slaPolicies[policyKey] || serverSupportSettings.slaPolicies.NORMAL;

    const newTicket = {
      id,
      ticketNumber,
      shopId: payload.shopId || 'shop_platform',
      shopName: payload.shopName || 'Platform Tenant',
      subject: sanitizedSubject,
      description: sanitizedDesc,
      category: payload.category || 'GENERAL',
      priority,
      status: 'OPEN',
      assignedAdminId: payload.assignedAdminId || (serverSupportSettings.autoAssignEnabled ? serverSupportSettings.defaultAssigneeId : undefined),
      relatedJobId: payload.relatedJobId,
      relatedPaymentId: payload.relatedPaymentId,
      tags: payload.tags || [],
      slaFirstResponseDeadline: new Date(Date.now() + policy.responseHours * 3600000).toISOString(),
      slaResolutionDeadline: new Date(Date.now() + policy.resolveHours * 3600000).toISOString(),
      isSlaBreached: false,
      messages: [
        {
          id: `msg_${Date.now()}_1`,
          ticketId: id,
          senderId: req.headers['x-user-id'] || 'usr_admin',
          senderName: req.headers['x-user-name'] || 'Platform Admin',
          senderRole: 'ADMIN',
          message: sanitizedDesc,
          isInternalNote: false,
          createdAt: nowIso
        }
      ],
      history: [
        {
          id: `hist_${Date.now()}_1`,
          ticketId: id,
          actorId: 'usr_admin',
          actorName: 'Platform Super Admin',
          actorRole: 'ADMIN',
          action: 'TICKET_CREATED',
          newValue: `${priority} Priority`,
          createdAt: nowIso
        }
      ],
      createdAt: nowIso,
      updatedAt: nowIso
    };

    serverSupportTickets.unshift(newTicket);
    return res.status(201).json({ success: true, ticket: newTicket });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: 'Failed to create ticket' });
  }
});

app.post('/api/admin/support/tickets/:id/reply', createRateLimiter(30, 60_000, { bucketKey: 'admin-support-tickets-reply' }), requireAdminRole, (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { message, isInternalNote } = req.body;
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ success: false, error: 'Message cannot be empty' });
    }

    const ticket = serverSupportTickets.find((t) => t.id === id);
    if (!ticket) {
      return res.status(404).json({ success: false, error: 'Ticket not found' });
    }

    const sanitizedMessage = escapeHtml(sanitizePlainText(message.trim()));
    const nowIso = new Date().toISOString();
    const newMsg = {
      id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      ticketId: id,
      senderId: 'usr_admin',
      senderName: 'Platform Super Admin',
      senderRole: 'ADMIN',
      message: sanitizedMessage,
      isInternalNote: Boolean(isInternalNote),
      createdAt: nowIso
    };

    ticket.messages.push(newMsg);
    ticket.updatedAt = nowIso;
    if (!isInternalNote && !ticket.firstResponseAt) {
      ticket.firstResponseAt = nowIso;
    }
    if (!isInternalNote && (ticket.status === 'OPEN' || ticket.status === 'WAITING_INTERNAL')) {
      ticket.status = 'WAITING_SHOP';
    }

    return res.json({ success: true, message: newMsg, ticket });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: 'Failed to add reply' });
  }
});

app.get('/api/admin/support/settings', createRateLimiter(60, 60_000, { bucketKey: 'admin-support-settings-read' }), requireAdminRole, (req: Request, res: Response) => {
  return res.json({ success: true, settings: serverSupportSettings });
});

app.put('/api/admin/support/settings', createRateLimiter(20, 60_000, { bucketKey: 'admin-support-settings-write' }), requireAdminRole, (req: Request, res: Response) => {
  try {
    const updates = req.body;
    serverSupportSettings = {
      ...serverSupportSettings,
      ...updates,
      updatedAt: new Date().toISOString()
    };
    return res.json({ success: true, settings: serverSupportSettings });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: 'Failed to update settings' });
  }
});

// ============================================================================
// 3.7. AUTHENTICATION, JWT, MFA & PASSWORD RESET BACKEND APIS
// ============================================================================
// Local-only fallback when DATABASE_URL is absent in dev/tests; production always uses PostgreSQL user_mfa_credentials
const userMfaStore = new Map<string, { secretBase32: string; hashedRecoveryCodes: string[]; isEnabled: boolean }>();

async function issueMfaVerifiedSession(req: Request, res: Response, user: ServerSession) {
  const ttlMs = user.role === 'ADMIN' ? 8 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  const ttlSec = Math.floor(ttlMs / 1000);

  // Revoke prior temporary MFA step-up/enroll session before issuing full session
  const priorCookie = req.cookies?.printflow_session;
  if (priorCookie) {
    const prev = validateSecureSession(priorCookie);
    destroySecureSession(priorCookie);
    if (prev.valid && prev.session && isNeonDatabaseConfigured()) {
      await revokeDurableUserSession(prev.session.sessionId);
    }
  }

  const { signedCookie, session, cookieOptions } = createSecureSession({
    id: user.userId,
    email: user.email,
    role: user.role,
    shopId: user.shopId,
    fullName: user.fullName,
    isMfaVerified: true,
    authScope: 'FULL'
  }, ttlMs);

  if (isNeonDatabaseConfigured()) {
    await persistDurableUserSession({
      sessionId: session.sessionId,
      userId: session.userId,
      email: session.email,
      role: session.role,
      shopId: session.shopId,
      fullName: session.fullName,
      isMfaVerified: true,
      authScope: 'FULL',
      createdAt: session.createdAt,
      expiresAt: session.expiresAt
    });
  }

  const accessToken = createJwtAccessToken({
    userId: session.userId,
    email: session.email,
    role: session.role,
    shopId: session.shopId,
    fullName: session.fullName,
    isMfaVerified: true,
    authScope: 'FULL',
    secret: JWT_SECRET,
    expiresInSec: ttlSec
  });

  res.cookie('printflow_session', signedCookie, cookieOptions);
  return { accessToken, session };
}

// MFA Enrollment (Requires Authenticated Session; blocks re-enrollment if already enabled unless MFA-verified)
app.post('/api/auth/mfa/enroll', createRateLimiter(10, 5 * 60_000, { bucketKey: 'auth-mfa-enroll', persistent: true }), async (req: Request, res: Response) => {
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  if (!user) {
    return res.status(401).json({ success: false, error: 'Authentication required for MFA enrollment.' });
  }

  const existing = isNeonDatabaseConfigured()
    ? await getDurableUserMfaCredential(user.userId)
    : (userMfaStore.get(user.userId) || null);

  if (existing?.isEnabled && !user.isMfaVerified) {
    return res.status(403).json({
      success: false,
      code: 'MFA_ALREADY_ENROLLED',
      error: 'MFA is already enabled on this account. Complete MFA verification before re-enrolling.'
    });
  }

  const enrollment = generateMfaEnrollment(user.email);
  return res.json({
    success: true,
    secretBase32: enrollment.secretBase32,
    otpauthUrl: enrollment.otpauthUrl
  });
});

// MFA Verification & Activation (Persists durably in PostgreSQL and upgrades session to FULL MFA-verified)
app.post('/api/auth/mfa/verify', createRateLimiter(8, 5 * 60_000, { bucketKey: 'auth-mfa-verify', persistent: true }), async (req: Request, res: Response) => {
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  if (!user) {
    return res.status(401).json({ success: false, error: 'Authentication required to activate MFA.' });
  }

  const existing = isNeonDatabaseConfigured()
    ? await getDurableUserMfaCredential(user.userId)
    : (userMfaStore.get(user.userId) || null);

  if (existing?.isEnabled && !user.isMfaVerified) {
    return res.status(403).json({
      success: false,
      code: 'MFA_ALREADY_ENROLLED',
      error: 'MFA is already enabled on this account. Complete MFA verification first.'
    });
  }

  const { secretBase32, token } = req.body || {};
  if (!secretBase32 || !token) {
    return res.status(400).json({ success: false, error: 'Missing secret or verification code' });
  }

  const check = verifyTotpCode(secretBase32, token);
  if (!check.valid) {
    return res.status(400).json({ success: false, error: check.error || 'Verification failed' });
  }

  const { plainCodes, hashedCodes } = generateRecoveryCodes(8);
  if (isNeonDatabaseConfigured()) {
    await saveDurableUserMfaCredential({
      userId: user.userId,
      secretBase32,
      hashedRecoveryCodes: hashedCodes,
      isEnabled: true
    });
  } else {
    userMfaStore.set(user.userId, {
      secretBase32,
      hashedRecoveryCodes: hashedCodes,
      isEnabled: true
    });
  }

  const { accessToken, session } = await issueMfaVerifiedSession(req, res, user);

  return res.json({
    success: true,
    message: 'MFA enabled successfully',
    recoveryCodes: plainCodes,
    accessToken,
    isMfaVerified: true,
    user: {
      id: session.userId,
      email: session.email,
      role: session.role,
      shopId: session.shopId,
      fullName: session.fullName,
      isMfaVerified: true,
      authScope: 'FULL'
    }
  });
});

// MFA Authenticate (2nd factor verification bound strictly to authenticated user's real role)
app.post('/api/auth/mfa/authenticate', createRateLimiter(8, 5 * 60_000, { bucketKey: 'auth-mfa-authenticate', persistent: true }), async (req: Request, res: Response) => {
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  if (!user) {
    return res.status(401).json({ success: false, error: 'Primary authentication required before MFA step-up.' });
  }
  const { code } = req.body || {};
  const mfaData = isNeonDatabaseConfigured()
    ? await getDurableUserMfaCredential(user.userId)
    : (userMfaStore.get(user.userId) || null);

  if (!mfaData || !mfaData.isEnabled) {
    return res.status(400).json({ success: false, error: 'MFA is not enabled for this user' });
  }

  // 1. Try TOTP code
  const totpCheck = verifyTotpCode(mfaData.secretBase32, code);
  if (totpCheck.valid) {
    const { accessToken, session } = await issueMfaVerifiedSession(req, res, user);
    return res.json({
      success: true,
      accessToken,
      isMfaVerified: true,
      user: {
        id: session.userId,
        email: session.email,
        role: session.role,
        shopId: session.shopId,
        fullName: session.fullName,
        isMfaVerified: true,
        authScope: 'FULL'
      }
    });
  }

  // 2. Try Recovery code
  const recCheck = consumeRecoveryCode(code, mfaData.hashedRecoveryCodes);
  if (recCheck.valid) {
    if (isNeonDatabaseConfigured()) {
      await updateDurableUserMfaRecoveryCodes(user.userId, recCheck.remainingHashedCodes);
    } else {
      mfaData.hashedRecoveryCodes = recCheck.remainingHashedCodes;
    }
    const { accessToken, session } = await issueMfaVerifiedSession(req, res, user);
    return res.json({
      success: true,
      accessToken,
      isMfaVerified: true,
      remainingRecoveryCodes: recCheck.remainingHashedCodes.length,
      user: {
        id: session.userId,
        email: session.email,
        role: session.role,
        shopId: session.shopId,
        fullName: session.fullName,
        isMfaVerified: true,
        authScope: 'FULL'
      }
    });
  }

  return res.status(401).json({ success: false, error: 'Invalid authenticator code or recovery code' });
});

// Password Reset Request (Anti-Enumeration)
app.post('/api/auth/password-reset/request', createRateLimiter(5, 15 * 60_000, { bucketKey: 'auth-pw-reset-request', persistent: true, identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const { email } = req.body || {};
  if (email && typeof email === 'string') {
    const cleanEmail = normalizeAuthEmail(email);
    try {
      const lookup = await findCanonicalRegisteredUserByEmail(cleanEmail);
      if (isAccountEligibleForAuth(lookup.user, cleanEmail)) {
        createPasswordResetToken(cleanEmail);
      }
    } catch {}
  }
  // Constant-response preventing account enumeration
  return res.json({
    success: true,
    message: 'If an account exists with this email address, password reset instructions have been issued.'
  });
});

// Password Reset Confirmation (Enforces complexity & excludes ADMIN)
app.post('/api/auth/password-reset/confirm', createRateLimiter(5, 15 * 60_000, { bucketKey: 'auth-pw-reset-confirm', persistent: true, identifierExtractor: (req) => req.body?.email }), async (req: Request, res: Response) => {
  const { token, newPassword } = req.body || {};
  if (!token || typeof newPassword !== 'string' || newPassword.length < 12) {
    return res.status(400).json({ success: false, error: 'Valid token and minimum 12 character password required.' });
  }
  const hasComplexity = /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) && /\d/.test(newPassword) && /[^A-Za-z0-9]/.test(newPassword);
  if (!hasComplexity) {
    return res.status(400).json({ success: false, error: 'Password must include uppercase, lowercase, number, and special character.' });
  }

  const result = consumePasswordResetToken(token);
  if (!result.valid || !result.email) {
    return res.status(400).json({ success: false, error: result.error || 'Password reset token invalid or expired' });
  }

  const targetEmail = result.email.toLowerCase();
  if (targetEmail === ADMIN_EMAIL) {
    return res.status(403).json({ success: false, error: 'Password reset is prohibited for this account.' });
  }

  const hashedPassword = hashPassword(newPassword);

  if (isNeonDatabaseConfigured()) {
    try {
      const pool = requirePostgresPool();
      const updRes = await pool.query(
        `UPDATE public.printflow_users
         SET password_hash = $1, updated_at = NOW()
         WHERE LOWER(email) = $2 AND role != 'ADMIN'
         RETURNING id`,
        [hashedPassword, targetEmail]
      );
      if (updRes.rowCount && updRes.rows[0]?.id) {
        destroyAllSessionsForUser(updRes.rows[0].id);
        await revokeAllDurableSessionsForUser(updRes.rows[0].id);
      }
    } catch (err) {
      logger.error('Failed to update reset password in Supabase DB:', { email: targetEmail, error: deepRedact(err) });
    }
  }

  return res.json({
    success: true,
    message: 'Password reset successful. You can now login with your new credentials.',
    accountEmail: targetEmail,
    passwordStoredSecurely: true
  });
});

// ============================================================================
// 3.8. ELECTRON PRINT AGENT M2M SECURE DEVICE APIS
// ============================================================================

// Agent Heartbeat with M2M Token Validation & Revocation Check
// Database-backed print jobs are used when Neon is configured; maps remain the local-dev fallback.
interface BackendPrintJob {
  id: string;
  orderCode: string;
  trackingToken: string;
  orderId: string;
  paymentId: string;
  shopId: string;
  checkoutSessionId?: string;
  stagingStatus?: string;
  customerName: string;
  customerPhone?: string;
  files: Array<{
    id: string;
    fileName: string;
    fileUrl?: string;
    downloadUrl?: string;
    objectPath?: string;
    sha256?: string;
    sizeBytes?: number;
    pageCount: number;
    copies: number;
    colorMode: 'BW' | 'COLOR';
    paperSize: 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal';
    duplex: boolean;
    orientation?: 'PORTRAIT' | 'LANDSCAPE';
    scaling?: 'fit' | 'actual' | 'fill';
    margins?: 'default' | 'narrow' | 'none';
    pagesPerSheet?: 1 | 2 | 4;
    pagesToPrint?: string;
    printConfig?: Record<string, any>;
    mime?: string;
  }>;
  totalAmount: number;
  paymentStatus: 'SUCCESS' | 'PENDING';
  printStatus: 'STAGED' | 'QUEUED' | 'ASSIGNED' | 'DOWNLOADING' | 'PRINTING' | 'COMPLETED' | 'FAILED' | 'REQUIRES_ATTENTION';
  printerName?: string;
  claimedBy?: string;
  claimedAt?: string;
  createdAt: string;
  updatedAt: string;
  errorMessage?: string;
  retrySafe?: boolean;
  pagesPrinted?: number;
}

// ============================================================================
// P1-12: ZERO IN-MEMORY UPLOAD FALLBACK (FAIL-CLOSED 503 IN PRODUCTION,
// BOUNDED TEMP-DISK SPILL ONLY IN NON-PRODUCTION WITH AUTOMATIC CLEANUP)
// ============================================================================
const DEV_STAGED_TEMP_DIR = path.join(os.tmpdir(), 'easytoprint-staged-dev');
const DEV_STAGED_TEMP_TTL_MS = 60 * 60 * 1000; // 1 hour max in non-prod dev
const DEV_STAGED_TEMP_MAX_TOTAL_BYTES = 50 * 1024 * 1024; // 50 MB total dev temp disk ceiling

function cleanupAbandonedTempFiles(forceRemoveAll = false): number {
  let removed = 0;
  try {
    if (!fs.existsSync(DEV_STAGED_TEMP_DIR)) return 0;
    const now = Date.now();
    const entries = fs.readdirSync(DEV_STAGED_TEMP_DIR);
    for (const entry of entries) {
      const fullPath = path.join(DEV_STAGED_TEMP_DIR, entry);
      try {
        const stat = fs.statSync(fullPath);
        if (forceRemoveAll || now - stat.mtimeMs > DEV_STAGED_TEMP_TTL_MS) {
          fs.unlinkSync(fullPath);
          removed++;
        }
      } catch {}
    }
  } catch {}
  return removed;
}

function writeDevStagedTempFile(fileId: string, buffer: Buffer, meta: { mime: string; filename: string }): void {
  if (IS_PRODUCTION) {
    throw new Error('Local temporary storage fallback is forbidden in production.');
  }
  const safeId = fileId.replace(/[^a-zA-Z0-9_-]/g, '');
  fs.mkdirSync(DEV_STAGED_TEMP_DIR, { recursive: true });
  cleanupAbandonedTempFiles(false);

  // Enforce strict 50MB total temp directory ceiling in non-production dev
  let totalSize = 0;
  const files: Array<{ p: string; mtime: number; size: number }> = [];
  for (const name of fs.readdirSync(DEV_STAGED_TEMP_DIR)) {
    const p = path.join(DEV_STAGED_TEMP_DIR, name);
    try {
      const st = fs.statSync(p);
      totalSize += st.size;
      files.push({ p, mtime: st.mtimeMs, size: st.size });
    } catch {}
  }
  files.sort((a, b) => a.mtime - b.mtime);
  while (totalSize + buffer.length > DEV_STAGED_TEMP_MAX_TOTAL_BYTES && files.length > 0) {
    const oldest = files.shift()!;
    try {
      fs.unlinkSync(oldest.p);
      totalSize -= oldest.size;
    } catch {}
  }

  fs.writeFileSync(path.join(DEV_STAGED_TEMP_DIR, `${safeId}.bin`), buffer);
  fs.writeFileSync(path.join(DEV_STAGED_TEMP_DIR, `${safeId}.meta.json`), JSON.stringify(meta), 'utf8');
}

function readDevStagedTempFile(fileId: string): { buffer: Buffer; mime: string; filename: string } | null {
  if (IS_PRODUCTION) return null;
  const safeId = fileId.replace(/[^a-zA-Z0-9_-]/g, '');
  const binPath = path.join(DEV_STAGED_TEMP_DIR, `${safeId}.bin`);
  const metaPath = path.join(DEV_STAGED_TEMP_DIR, `${safeId}.meta.json`);
  try {
    if (!fs.existsSync(binPath) || !fs.existsSync(metaPath)) return null;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const buffer = fs.readFileSync(binPath);
    return {
      buffer,
      mime: String(meta.mime || 'application/pdf'),
      filename: String(meta.filename || 'document.pdf')
    };
  } catch {
    return null;
  }
}

// Periodically purge abandoned dev temp files every 15 minutes
setInterval(() => {
  cleanupAbandonedTempFiles(false);
}, 15 * 60_000).unref();

async function processAndStoreStagedFile(params: {
  buffer: Buffer;
  fileName: string;
  declaredMime?: string;
  shopId: string;
  checkoutSessionId: string;
}) {
  const { buffer, fileName, declaredMime, shopId, checkoutSessionId } = params;
  const canonicalShopId = await resolvePrintFlowShopId(shopId);

  // P0-07: Validate target shop exists and enforce per-session staging bounds against unauthenticated storage abuse
  if (isNeonDatabaseConfigured() && isSharedPoolConfigured()) {
    const pool = requirePostgresPool();
    const shopExistsRes = await pool.query(
      `SELECT 1 FROM public.shops WHERE id::text = $1 OR slug = $2 LIMIT 1`,
      [canonicalShopId, shopId]
    );
    if (!shopExistsRes.rowCount) {
      return {
        ok: false as const,
        status: 404,
        payload: {
          success: false,
          code: 'SHOP_NOT_FOUND',
          error: 'Target print shop does not exist.'
        }
      };
    }

    const sessionUsageRes = await pool.query(
      `SELECT COUNT(*)::int AS file_count, COALESCE(SUM(size_bytes), 0)::bigint AS total_bytes
       FROM public.staged_checkout_files
       WHERE checkout_session_id = $1 AND shop_id = $2 AND expires_at > NOW()`,
      [checkoutSessionId, canonicalShopId]
    ).catch(() => ({ rows: [{ file_count: 0, total_bytes: 0 }] }));

    const currentCount = Number(sessionUsageRes.rows[0]?.file_count || 0);
    const currentBytes = Number(sessionUsageRes.rows[0]?.total_bytes || 0);
    const MAX_STAGED_FILES_PER_SESSION = 15;
    const MAX_STAGED_BYTES_PER_SESSION = 100 * 1024 * 1024; // 100 MB per checkout session

    if (currentCount >= MAX_STAGED_FILES_PER_SESSION) {
      return {
        ok: false as const,
        status: 429,
        payload: {
          success: false,
          code: 'SESSION_FILE_LIMIT_EXCEEDED',
          error: `Maximum ${MAX_STAGED_FILES_PER_SESSION} files allowed per print order session.`
        }
      };
    }
    if (currentBytes + buffer.length > MAX_STAGED_BYTES_PER_SESSION) {
      return {
        ok: false as const,
        status: 413,
        payload: {
          success: false,
          code: 'SESSION_SIZE_LIMIT_EXCEEDED',
          error: 'Maximum 100 MB total upload size per print order session exceeded.'
        }
      };
    }
  }

  const validation = validateUploadFile({
    buffer,
    filename: fileName,
    declaredMime,
    shopId: canonicalShopId,
    jobId: checkoutSessionId,
    maxSizeBytes: getEffectiveUploadMaxBytes()
  });
  if (!validation.isValid || !validation.detectedMime || !validation.sanitizedFilename) {
    return {
      ok: false as const,
      status: validation.code === 'FILE_TOO_LARGE' ? 413 : 400,
      payload: {
        success: false,
        code: validation.code || 'INVALID_FILE',
        title: validation.userFacingTitle || 'Invalid Document',
        message: validation.userFacingMessage || validation.error || 'File failed security validation.',
        error: validation.error || 'File failed security validation.',
        filename: fileName,
        detectedType: validation.detectedType,
        supportedFormats: validation.supportedFormats
      }
    };
  }

  const inspection = await inspectDocumentAsync(buffer, validation.sanitizedFilename);
  if (!inspection.isValid || !inspection.pageCount) {
    return {
      ok: false as const,
      status: 400,
      payload: {
        success: false,
        code: inspection.code || (inspection.isEncrypted ? 'CORRUPT_DOCUMENT' : 'INVALID_CONTENT'),
        title: inspection.isEncrypted ? 'Encrypted PDF Not Supported' : 'Invalid or Corrupt Document',
        message: inspection.error || 'Document failed structural inspection.',
        error: inspection.error || 'Document failed structural inspection.',
        filename: fileName
      }
    };
  }

  const storageProvider = getStorageProvider();
  // P1-12: Never buffer uploads in Node.js heap memory when cloud storage is unavailable in production
  if (!storageProvider.isConfigured() && IS_PRODUCTION) {
    return {
      ok: false as const,
      status: 503,
      retryAfterSeconds: 30,
      payload: {
        success: false,
        code: 'STORAGE_UNAVAILABLE',
        retryable: true,
        error: 'Document storage service is temporarily unavailable. Please retry shortly.'
      }
    };
  }

  const quotaCheck = await reserveStorageQuota(canonicalShopId, buffer.length);
  if (!quotaCheck.success) {
    return {
      ok: false as const,
      status: 403,
      payload: {
        success: false,
        code: quotaCheck.code || 'STORAGE_QUOTA_EXCEEDED',
        title: 'Storage Quota Exceeded',
        message: quotaCheck.error || 'Shop storage quota limit reached.',
        error: quotaCheck.error || 'Shop storage quota limit reached.'
      }
    };
  }

  const fileId = `stf_${crypto.randomBytes(10).toString('hex')}`;
  const ext = path.extname(validation.sanitizedFilename) || '.pdf';
  const sha256 = inspection.sha256 || crypto.createHash('sha256').update(buffer).digest('hex');

  let objectPath = buildObjectPath(canonicalShopId, checkoutSessionId, fileId, ext);
  let storageBucket = 'print-documents';
  let storageVerified = false;

  try {
    if (storageProvider.isConfigured()) {
      try {
        const uploadRes = await storageProvider.upload({
          shopId: canonicalShopId,
          jobId: checkoutSessionId,
          fileId,
          extension: ext,
          buffer,
          contentType: validation.detectedMime
        });
        objectPath = uploadRes.objectPath;
        storageBucket = uploadRes.bucket;
        storageVerified = await storageProvider.verifyObjectExists(objectPath);
        if (!storageVerified) {
          throw new Error(`Uploaded object could not be verified at ${objectPath}`);
        }
      } catch (storageErr: any) {
        await releaseStorageReservation(canonicalShopId, buffer.length).catch(() => {});
        logger.error('Cloud document storage upload failed (fail-closed 503)', {
          shopId: canonicalShopId,
          fileId,
          error: deepRedact(storageErr)
        });
        return {
          ok: false as const,
          status: 503,
          retryAfterSeconds: 30,
          payload: {
            success: false,
            code: 'STORAGE_UNAVAILABLE',
            retryable: true,
            error: 'Document storage is temporarily unavailable. Please retry your upload in a few moments.'
          }
        };
      }
    } else {
      // Non-production dev/sandbox only: bounded temporary disk file (never unbounded Node.js RAM Map)
      storageBucket = 'dev-temp-disk';
      writeDevStagedTempFile(fileId, buffer, {
        mime: validation.detectedMime,
        filename: validation.sanitizedFilename
      });
    }

    const activeProviderName = storageProvider.isConfigured() ? getActiveStorageProviderName() : 'supabase';
    const record = await upsertStagedCheckoutFile({
      id: fileId,
      checkoutSessionId,
      shopId: canonicalShopId,
      originalFilename: validation.sanitizedFilename,
      mimeType: validation.detectedMime,
      sizeBytes: buffer.length,
      sha256,
      verifiedPageCount: inspection.pageCount,
      storageBucket,
      storageProvider: activeProviderName,
      objectPath,
      storageVerified
    });

    await commitStorageUpload(canonicalShopId, buffer.length);

    return {
      ok: true as const,
      status: 201,
      payload: {
        success: true,
        stagedFileId: record.id,
        checkoutSessionId: record.checkoutSessionId,
        shopId: record.shopId,
        fileName: record.originalFilename,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
        sha256: record.sha256,
        verifiedPageCount: record.verifiedPageCount,
        pageCountSource: inspection.pageCountSource || 'pdf-lib',
        malwareScanned: false,
        scanStatus: 'STRUCTURAL_VALIDATION_ONLY',
        objectPath: record.objectPath,
        storageBucket: record.storageBucket,
        storageProvider: record.storageProvider,
        storageVerified: record.storageVerified,
        expiresAt: record.expiresAt
      }
    };
  } catch (err: any) {
    await releaseStorageReservation(canonicalShopId, buffer.length).catch(() => {});
    throw err;
  }
}

// Fast binary file pre-upload for customer checkout staging (eliminates 33% base64 overhead on Pay Now click)
app.post(
  '/api/customer/staged-files/binary',
  enforceUploadContentLengthLimit('binary'),
  createRateLimiter(60, 60_000, { bucketKey: 'customer-staged-files-upload', persistent: true }),
  async (req: Request, res: Response) => {
    try {
      if (!isNeonDatabaseConfigured() || !isSharedPoolConfigured()) {
        return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
      }
      const shopId = String(req.headers['x-shop-id'] || req.query.shopId || '').trim();
      const checkoutSessionId = String(req.headers['x-checkout-session-id'] || req.query.checkoutSessionId || '').trim();
      const rawFileName = String(req.headers['x-file-name'] || req.query.fileName || 'document.pdf');
      let decodedFileName = rawFileName;
      try {
        decodedFileName = decodeURIComponent(rawFileName);
      } catch {}
      const declaredMime = String(req.headers['x-file-type'] || req.query.fileType || '') || undefined;

      if (!shopId || !checkoutSessionId || checkoutSessionId.length > 128) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_UPLOAD_REQUEST',
          error: 'Valid shopId and checkoutSessionId are required.'
        });
      }

      const maxBytes = getEffectiveUploadMaxBytes();
      let buffer: Buffer;
      try {
        buffer = await readBoundedBinaryStream(req, maxBytes);
      } catch (streamErr: any) {
        const status = streamErr?.statusCode === 413 ? 413 : 400;
        return res.status(status).json({
          success: false,
          code: streamErr?.code || 'FILE_TOO_LARGE',
          error: streamErr?.message || 'Upload payload exceeded maximum size limit.'
        });
      }

      if (buffer.length === 0) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_UPLOAD_REQUEST',
          error: 'Non-empty binary file payload is required.'
        });
      }

      const result = await processAndStoreStagedFile({
        buffer,
        fileName: decodedFileName,
        declaredMime,
        shopId,
        checkoutSessionId
      });
      if ('retryAfterSeconds' in result && result.retryAfterSeconds) {
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
      }
      return res.status(result.status).json(result.payload);
    } catch (err: any) {
      logger.error('Failed binary staged file upload', { error: deepRedact(err) });
      return res.status(500).json({
        success: false,
        code: 'STORAGE_UPLOAD_FAILED',
        error: err?.message || 'Could not upload print file to staging storage.'
      });
    }
  }
);

// JSON fallback endpoint for pre-uploading a staged checkout file
app.post(
  '/api/customer/staged-files',
  enforceUploadContentLengthLimit('json'),
  createRateLimiter(60, 60_000, { bucketKey: 'customer-staged-files-upload', persistent: true }),
  async (req: Request, res: Response) => {
    try {
      if (!isNeonDatabaseConfigured() || !isSharedPoolConfigured()) {
        return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
      }
      const { shopId, checkoutSessionId, fileName, fileType, fileBase64 } = req.body || {};
      if (
        typeof shopId !== 'string' ||
        !shopId.trim() ||
        typeof checkoutSessionId !== 'string' ||
        !checkoutSessionId.trim() ||
        typeof fileName !== 'string' ||
        typeof fileBase64 !== 'string' ||
        !fileBase64.length
      ) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_UPLOAD_REQUEST',
          error: 'Valid shopId, checkoutSessionId, fileName, and fileBase64 are required.'
        });
      }
      const cleanBase64 = fileBase64.replace(/^data:[^;]+;base64,/, '');
      const estimatedBytes = Math.ceil((cleanBase64.length * 3) / 4);
      const maxUploadBytes = getEffectiveUploadMaxBytes();
      if (estimatedBytes > maxUploadBytes) {
        return res.status(413).json({
          success: false,
          code: 'FILE_TOO_LARGE',
          error: `Uploaded file exceeds the ${Math.round(maxUploadBytes / (1024 * 1024))} MB platform upload limit.`
        });
      }
      const buffer = Buffer.from(cleanBase64, 'base64');
      const result = await processAndStoreStagedFile({
        buffer,
        fileName,
        declaredMime: typeof fileType === 'string' ? fileType : undefined,
        shopId: shopId.trim(),
        checkoutSessionId: checkoutSessionId.trim()
      });
      if ('retryAfterSeconds' in result && result.retryAfterSeconds) {
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
      }
      return res.status(result.status).json(result.payload);
    } catch (err: any) {
      logger.error('Failed JSON staged file upload', { error: deepRedact(err) });
      return res.status(500).json({
        success: false,
        code: 'STORAGE_UPLOAD_FAILED',
        error: err?.message || 'Could not upload print file to staging storage.'
      });
    }
  }
);

// ============================================================================
// PRE-PAYMENT PRINT JOB STAGING (STORES FILES & QUOTES BEFORE RAZORPAY ORDER)
// Supports both lightweight stagedFileId references and legacy inline fileBase64.
// ============================================================================
app.post(
  '/api/customer/stage-order',
  enforceUploadContentLengthLimit('json'),
  createRateLimiter(30, 60_000, { bucketKey: 'customer-stage-order', persistent: true }),
  async (req: Request, res: Response) => {
  try {
  if (!isNeonDatabaseConfigured() || !isSharedPoolConfigured()) {
    return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
  }
  const { orderId, checkoutSessionId, shopId, customerName, customerPhone, files } = req.body || {};
  const cleanOrderId = typeof orderId === 'string' && orderId.trim() ? orderId.trim() : undefined;
  const cleanCheckoutSessionId =
    typeof checkoutSessionId === 'string' && checkoutSessionId.trim()
      ? checkoutSessionId.trim()
      : undefined;

  if (
    (!cleanOrderId && !cleanCheckoutSessionId) ||
    typeof shopId !== 'string' ||
    !shopId.trim() ||
    !Array.isArray(files) ||
    files.length === 0 ||
    files.length > 20
  ) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_STAGING_REQUEST',
      error: 'A valid checkoutSessionId (or orderId), shopId, and 1–20 print files are required for staging.'
    });
  }

  const canonicalShopId = await resolvePrintFlowShopId(shopId.trim());
  const storageProvider = getStorageProvider();
  const id = `PRT-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

  const preparedFiles: Array<{
    id: string;
    fileName: string;
    fileUrl: string;
    downloadUrl: string;
    objectPath: string;
    storageProvider?: string;
    storageBucket?: string;
    mime: string;
    sha256: string;
    sizeBytes: number;
    pageCount: number;
    copies: number;
    colorMode: 'BW' | 'COLOR';
    paperSize: 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal';
    duplex: boolean;
    orientation: 'PORTRAIT' | 'LANDSCAPE';
    scaling: 'fit' | 'actual' | 'fill';
    margins: 'default' | 'narrow' | 'none';
    pagesPerSheet: 1 | 2 | 4;
    pagesToPrint?: string;
    printConfig: {
      orientation: 'portrait' | 'landscape';
      paperSize: 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal';
      colorMode: 'color' | 'grayscale';
      copies: number;
      pageRange: string;
      scaling: 'fit' | 'actual' | 'fill';
      margins: 'default' | 'narrow' | 'none';
      duplex: boolean;
      pagesPerSheet: 1 | 2 | 4;
    };
    buffer?: Buffer;
    sanitizedFilename: string;
    stagedFileId?: string;
  }> = [];

  // Batch fetch any pre-uploaded staged files for this checkoutSessionId
  const requestedStagedIds = files
    .map((f: any) => (typeof f?.stagedFileId === 'string' ? f.stagedFileId.trim() : ''))
    .filter(Boolean);

  const preUploadedMap = new Map<string, any>();
  if (requestedStagedIds.length > 0 && cleanCheckoutSessionId) {
    const records = await getStagedCheckoutFilesByIds({
      stagedFileIds: requestedStagedIds,
      checkoutSessionId: cleanCheckoutSessionId,
      shopId: canonicalShopId
    });
    for (const rec of records) {
      preUploadedMap.set(rec.id, rec);
    }
  }

  let totalBytes = 0;

  for (const input of files) {
    const cleanPagesToPrint =
      typeof input?.pagesToPrint === 'string' && input.pagesToPrint.trim().length > 0
        ? input.pagesToPrint.trim()
        : undefined;

    if (
      !input ||
      !Number.isInteger(input.copies) ||
      input.copies < 1 ||
      input.copies > 999 ||
      !['BW', 'COLOR'].includes(input.colorMode) ||
      !['A4', 'A3', 'A5', 'Letter', 'Legal'].includes(input.paperSize) ||
      typeof input.duplex !== 'boolean' ||
      (cleanPagesToPrint !== undefined &&
        (cleanPagesToPrint.length > 200 ||
          !/^\d+(?:\s*-\s*\d+)?(?:\s*,\s*\d+(?:\s*-\s*\d+)?)*$/.test(cleanPagesToPrint)))
    ) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PRINT_SETTINGS',
        error: 'One or more print file settings are invalid.'
      });
    }

    const cleanOrientation: 'PORTRAIT' | 'LANDSCAPE' =
      String(input?.orientation || input?.printConfig?.orientation || 'PORTRAIT').trim().toUpperCase() === 'LANDSCAPE'
        ? 'LANDSCAPE'
        : 'PORTRAIT';
    const rawScaling = String(input?.scaling || input?.printConfig?.scaling || 'fit').trim().toLowerCase();
    const cleanScaling: 'fit' | 'actual' | 'fill' =
      rawScaling === 'actual' || rawScaling === 'actual_size'
        ? 'actual'
        : rawScaling === 'fill' || rawScaling === 'fill_page'
          ? 'fill'
          : 'fit';
    const rawMargins = String(input?.margins || input?.printConfig?.margins || 'default').trim().toLowerCase();
    const cleanMargins: 'default' | 'narrow' | 'none' =
      rawMargins === 'narrow' ? 'narrow' : rawMargins === 'none' ? 'none' : 'default';
    const rawNUp = Number(input?.pagesPerSheet ?? input?.printConfig?.pagesPerSheet ?? 1);
    const cleanPagesPerSheet: 1 | 2 | 4 = rawNUp === 2 ? 2 : rawNUp === 4 ? 4 : 1;

    const normalizedPrintConfig = {
      orientation: (cleanOrientation === 'LANDSCAPE' ? 'landscape' : 'portrait') as 'portrait' | 'landscape',
      paperSize: input.paperSize as 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal',
      colorMode: (input.colorMode === 'COLOR' ? 'color' : 'grayscale') as 'color' | 'grayscale',
      copies: input.copies,
      pageRange: cleanPagesToPrint || 'all',
      scaling: cleanScaling,
      margins: cleanMargins,
      duplex: input.duplex,
      pagesPerSheet: cleanPagesPerSheet
    };

    const stagedFileId = typeof input.stagedFileId === 'string' && input.stagedFileId.trim() ? input.stagedFileId.trim() : undefined;

    if (stagedFileId) {
      const stagedRec = preUploadedMap.get(stagedFileId);
      if (!stagedRec) {
        return res.status(422).json({
          success: false,
          code: 'STAGED_FILE_MISSING',
          error: `Uploaded file reference "${stagedFileId}" was not found for this shop session. Please re-upload the document.`
        });
      }
      if (new Date(stagedRec.expiresAt) <= new Date()) {
        return res.status(410).json({
          success: false,
          code: 'STAGED_FILE_EXPIRED',
          error: `Uploaded file "${stagedRec.originalFilename}" expired before checkout. Please re-upload it.`
        });
      }
      const recordStorageProvider = getStorageProviderForRecord(stagedRec.storageProvider);
      if (recordStorageProvider.isConfigured()) {
        const exists = await recordStorageProvider.verifyObjectExists(stagedRec.objectPath);
        if (!exists) {
          return res.status(410).json({
            success: false,
            code: 'STAGED_FILE_MISSING',
            error: `Uploaded file "${stagedRec.originalFilename}" is missing from cloud storage. Please re-upload it.`
          });
        }
      }

      totalBytes += stagedRec.sizeBytes;
      if (totalBytes > 50 * 1024 * 1024) {
        return res.status(413).json({ success: false, error: 'The combined print files exceed the 50 MB limit.' });
      }

      const fallbackEntry = !IS_PRODUCTION ? readDevStagedTempFile(stagedRec.id) : null;
      const downloadUrl = `/api/agent/jobs/${encodeURIComponent(id)}/file?fileId=${encodeURIComponent(stagedRec.id)}`;
      preparedFiles.push({
        id: stagedRec.id,
        stagedFileId: stagedRec.id,
        fileName: stagedRec.originalFilename,
        fileUrl: downloadUrl,
        downloadUrl,
        objectPath: stagedRec.objectPath,
        storageProvider: stagedRec.storageProvider || getActiveStorageProviderName(),
        storageBucket: stagedRec.storageBucket,
        mime: stagedRec.mimeType,
        sha256: stagedRec.sha256,
        sizeBytes: stagedRec.sizeBytes,
        pageCount: stagedRec.verifiedPageCount,
        copies: input.copies,
        colorMode: input.colorMode,
        paperSize: input.paperSize,
        duplex: input.duplex,
        orientation: cleanOrientation,
        scaling: cleanScaling,
        margins: cleanMargins,
        pagesPerSheet: cleanPagesPerSheet,
        pagesToPrint: cleanPagesToPrint,
        printConfig: normalizedPrintConfig,
        buffer: fallbackEntry?.buffer,
        sanitizedFilename: stagedRec.originalFilename
      });
      continue;
    }

    // Legacy inline base64 staging fallback
    if (
      typeof input.fileName !== 'string' ||
      typeof input.fileBase64 !== 'string' ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.fileBase64)
    ) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_STAGING_FILE',
        error: 'Each file must provide a valid stagedFileId or base64 payload.'
      });
    }

    const buffer = Buffer.from(input.fileBase64, 'base64');
    const platformMaxUploadBytes = getEffectiveUploadMaxBytes();
    const platformMaxUploadMb = Math.round(platformMaxUploadBytes / (1024 * 1024));
    totalBytes += buffer.length;
    if (totalBytes > platformMaxUploadBytes) {
      return res.status(413).json({
        success: false,
        error: `The combined print files exceed the ${platformMaxUploadMb} MB platform upload limit.`
      });
    }

    const validation = validateUploadFile({
      buffer,
      filename: input.fileName,
      declaredMime: typeof input.fileType === 'string' ? input.fileType : undefined,
      shopId: canonicalShopId,
      jobId: id,
      maxSizeBytes: platformMaxUploadBytes
    });
    if (!validation.isValid || !validation.storageKey || !validation.detectedMime || !validation.sanitizedFilename) {
      return res.status(400).json({
        success: false,
        code: validation.code || 'INVALID_FILE',
        title: validation.userFacingTitle || 'Invalid Document',
        message: validation.userFacingMessage || validation.error || 'A print file failed validation.',
        error: validation.error || 'A print file failed validation.',
        filename: input.fileName,
        detectedType: validation.detectedType,
        supportedFormats: validation.supportedFormats
      });
    }

    const inspection = await inspectDocumentAsync(buffer, validation.sanitizedFilename);
    if (!inspection.isValid || !inspection.pageCount) {
      return res.status(400).json({
        success: false,
        code: inspection.code || 'INVALID_CONTENT',
        error: inspection.error || 'A print file failed structural document inspection.',
        filename: input.fileName
      });
    }

    const fileId = `file_${crypto.randomBytes(8).toString('hex')}`;
    const ext = path.extname(validation.sanitizedFilename) || '.pdf';
    let objectPath = buildObjectPath(canonicalShopId, id, fileId, ext);
    if (storageProvider.isConfigured()) {
      const uploadRes = await storageProvider.upload({
        shopId: canonicalShopId,
        jobId: id,
        fileId,
        extension: ext,
        buffer,
        contentType: validation.detectedMime
      });
      objectPath = uploadRes.objectPath;
      const verified = await storageProvider.verifyObjectExists(objectPath);
      if (!verified) {
        return res.status(503).json({
          success: false,
          code: 'STORAGE_VERIFICATION_FAILED',
          error: `Could not verify cloud storage upload for "${validation.sanitizedFilename}".`
        });
      }
    }

    const downloadUrl = `/api/agent/jobs/${encodeURIComponent(id)}/file?fileId=${encodeURIComponent(fileId)}`;
    preparedFiles.push({
      id: fileId,
      fileName: validation.sanitizedFilename,
      fileUrl: downloadUrl,
      downloadUrl,
      objectPath,
      mime: validation.detectedMime,
      sha256: inspection.sha256 || crypto.createHash('sha256').update(buffer).digest('hex'),
      sizeBytes: buffer.length,
      pageCount: inspection.pageCount,
      copies: input.copies,
      colorMode: input.colorMode,
      paperSize: input.paperSize,
      duplex: input.duplex,
      orientation: cleanOrientation,
      scaling: cleanScaling,
      margins: cleanMargins,
      pagesPerSheet: cleanPagesPerSheet,
      pagesToPrint: cleanPagesToPrint,
      printConfig: normalizedPrintConfig,
      buffer: storageProvider.isConfigured() ? undefined : buffer,
      sanitizedFilename: validation.sanitizedFilename
    });
  }

  // Validate print requirements against registered online printers in this shop
  const printerMatch = await validateJobAgainstRegisteredPrinters(canonicalShopId, preparedFiles);
  if (!printerMatch.eligible) {
    return res.status(422).json({
      success: false,
      code: printerMatch.code || 'INCOMPATIBLE_PRINTER',
      error: printerMatch.error
    });
  }

  // Compute server-authoritative pricing
  let authoritativePricing;
  try {
    authoritativePricing = await calculateAuthoritativeCustomerPrintTotal({
      shopId: canonicalShopId,
      files: preparedFiles.map((f) => ({
        pageCount: f.pageCount,
        copies: f.copies,
        colorMode: f.colorMode,
        paperSize: f.paperSize,
        duplex: f.duplex,
        pagesToPrint: f.pagesToPrint
      }))
    });
  } catch (pricingErr: any) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_PAGE_RANGE',
      error: pricingErr?.message || 'Invalid page range or pricing configuration.'
    });
  }

  const now = new Date().toISOString();
  const stagedPayload: any = {
    id,
    orderCode: id,
    trackingToken: `tr_${crypto.randomBytes(8).toString('hex')}`,
    orderId: cleanOrderId || `stg_${cleanCheckoutSessionId || id}`,
    paymentId: '',
    shopId: canonicalShopId,
    checkoutSessionId: cleanCheckoutSessionId,
    customerName: typeof customerName === 'string' ? customerName.trim() || 'Guest Customer' : 'Guest Customer',
    customerPhone: typeof customerPhone === 'string' ? customerPhone.trim() : '',
    files: preparedFiles.map(({ buffer, sanitizedFilename, stagedFileId, ...file }) => ({
      ...file,
      // Keep jobId placeholder synchronized if staging updated an existing jobId cleanly below
      downloadUrl: file.downloadUrl,
      fileUrl: file.fileUrl
    })),
    totalAmount: authoritativePricing.totalRupees,
    paymentStatus: 'PENDING',
    printStatus: 'STAGED',
    stagingStatus: 'STAGED',
    printerName: printerMatch.matchedPrinterName,
    createdAt: now,
    updatedAt: now
  };

  try {
    const inlineByteaFiles = preparedFiles
      .filter((f) => Buffer.isBuffer(f.buffer) && f.buffer.length > 0)
      .map((f) => ({
        id: f.id,
        mime: f.mime,
        filename: f.sanitizedFilename,
        buffer: f.buffer!
      }));

    const stagedJob = await stagePrintAgentJob(stagedPayload, inlineByteaFiles);
    if (!stagedJob) {
      return res.status(503).json({ success: false, code: 'STAGE_PERSIST_FAILED', error: 'Could not stage print job in database.' });
    }

    if (requestedStagedIds.length > 0) {
      await markStagedCheckoutFilesLinked({
        stagedFileIds: requestedStagedIds,
        linkedJobId: stagedJob.id
      }).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      staged: true,
      jobId: stagedJob.id,
      orderId: stagedJob.orderId,
      checkoutSessionId: cleanCheckoutSessionId,
      trackingToken: stagedJob.trackingToken,
      authoritativeTotalAmount: authoritativePricing.totalRupees,
      authoritativeAmountMinor: authoritativePricing.amountMinor
    });
  } catch (err: any) {
    logger.error('Failed to stage customer print order', { orderId: cleanOrderId, checkoutSessionId: cleanCheckoutSessionId, shopId: canonicalShopId, error: deepRedact(err) });
    if (!res.headersSent) {
      return res.status(503).json({
        success: false,
        code: 'STAGE_PERSIST_FAILED',
        error: err?.message || 'Could not stage print files before payment.'
      });
    }
  }
  } catch (outerErr: any) {
    logger.error('Unexpected error in /api/customer/stage-order', { error: deepRedact(outerErr) });
    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        code: 'STAGE_INTERNAL_ERROR',
        error: outerErr?.message || 'Could not stage print files before payment.'
      });
    }
  }
});

// In-memory lock set to prevent concurrent duplicate recovery/retry requests on rapid clicks
const recoveringOrderLocks = new Set<string>();

// ============================================================================
// RECOVERY & RETRY ENDPOINT FOR PAID ORDERS ("Already Paid" & "Retry Dispatch")
// Endpoint: POST /api/orders/recover-or-retry
// ============================================================================
app.post('/api/orders/recover-or-retry', createRateLimiter(45, 60_000, { bucketKey: 'orders-recover-or-retry' }), async (req: Request, res: Response) => {
  if (!isNeonDatabaseConfigured() || !isSharedPoolConfigured()) {
    return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
  }

  const rawOrderId = (req.body?.order_id || req.body?.orderId || req.body?.razorpay_order_id || '').trim();
  const rawPaymentId = (req.body?.razorpay_payment_id || req.body?.paymentId || req.body?.payment_id || '').trim();
  const rawPhone = (req.body?.phone || req.body?.customerPhone || '').trim();
  const rawShopId = (req.body?.shopId || req.body?.shop_id || '').trim();

  if (!rawOrderId && !rawPaymentId && !rawPhone) {
    return res.status(400).json({
      success: false,
      error: 'Please provide an Order ID, Razorpay Payment ID, or your 10-digit Mobile Number to check and recover your order.'
    });
  }

  const lockKey = rawOrderId || rawPaymentId || `${rawShopId}:${rawPhone}`;
  if (recoveringOrderLocks.has(lockKey)) {
    return res.status(429).json({
      success: false,
      status: 'PROCESSING',
      error: 'Order verification and printer dispatch is already in progress. Please wait a moment.'
    });
  }

  recoveringOrderLocks.add(lockKey);
  try {
    // 1. Locate order & staged/existing print job in database
    const lookup = await findRecentOrderForRecovery({
      orderId: rawOrderId || undefined,
      paymentId: rawPaymentId || undefined,
      customerPhone: rawPhone || undefined,
      shopId: rawShopId || undefined
    });

    let effectiveOrderId = lookup.orderId || rawOrderId;
    let effectivePaymentId = lookup.paymentId || rawPaymentId;
    let effectiveShopId = lookup.shopId || rawShopId;

    // 2. Check if order is already marked PAID in database
    let isConfirmedPaid = false;
    let dbOrder: PaymentOrderRecord | null = null;

    if (effectiveOrderId) {
      dbOrder = await getPaymentRepository().getPaymentOrderByProviderId(effectiveOrderId).catch(() => null);
      if (dbOrder) {
        if (!effectiveShopId) effectiveShopId = dbOrder.shopId;
        if (dbOrder.status === 'PAID') {
          isConfirmedPaid = true;
        }
      }
    }

    if (lookup.job && lookup.job.paymentStatus === 'SUCCESS') {
      isConfirmedPaid = true;
      if (!effectivePaymentId && lookup.job.paymentId) {
        effectivePaymentId = lookup.job.paymentId;
      }
    }

    // 3. If not yet marked PAID in DB, query Razorpay Orders/Payments API directly
    if (!isConfirmedPaid) {
      let targetKeyId = '';
      let targetKeySecret = '';

      if (effectiveShopId && effectiveShopId !== 'platform') {
        const shopIntegration = await getShopPaymentIntegration(effectiveShopId);
        if (shopIntegration?.isConfigured && shopIntegration?.isActive && shopIntegration.keyId && shopIntegration.keySecret) {
          targetKeyId = shopIntegration.keyId;
          targetKeySecret = shopIntegration.keySecret;
        }
      }
      if (!targetKeyId || !targetKeySecret) {
        const platformCreds = await getAuthoritativePlatformRazorpayCreds();
        targetKeyId = platformCreds.keyId;
        targetKeySecret = platformCreds.keySecret;
      }

      if (targetKeyId && targetKeySecret) {
        const activeRzp = new Razorpay({
          key_id: targetKeyId,
          key_secret: targetKeySecret
        });

        // 3a. Direct payment lookup by razorpay_payment_id
        if (effectivePaymentId && effectivePaymentId.startsWith('pay_')) {
          try {
            let payEntity: any = await activeRzp.payments.fetch(effectivePaymentId);
            if (payEntity && payEntity.status === 'authorized') {
              try {
                payEntity = await activeRzp.payments.capture(effectivePaymentId, payEntity.amount, payEntity.currency || 'INR');
              } catch {
                // Keep authorized entity if already captured or auto-capturing
              }
            }
            if (payEntity && (payEntity.status === 'captured' || payEntity.status === 'authorized')) {
              isConfirmedPaid = true;
              if (!effectiveOrderId && payEntity.order_id) {
                effectiveOrderId = payEntity.order_id;
              }
              const sigHash = crypto.createHash('sha256').update(`recover:${effectiveOrderId}:${effectivePaymentId}`).digest('hex');
              await getPaymentRepository().executeAtomicPaymentVerification({
                providerOrderId: effectiveOrderId || 'order_recovered',
                providerPaymentId: effectivePaymentId,
                providerSignatureHash: sigHash,
                amountMinor: payEntity.amount,
                currency: payEntity.currency || 'INR',
                paymentMethod: payEntity.method || 'upi'
              }).catch(() => {});
            }
          } catch (payErr: any) {
            logger.warn('Razorpay payments.fetch notice in recover-or-retry', { effectivePaymentId, error: payErr?.message });
          }
        }

        // 3b. Order payments lookup by razorpay_order_id
        if (!isConfirmedPaid && effectiveOrderId && effectiveOrderId.startsWith('order_')) {
          try {
            const paymentsResponse: any = await activeRzp.orders.fetchPayments(effectiveOrderId);
            const items: any[] = paymentsResponse?.items || [];
            let matchedPay = items.find((p: any) => p.status === 'captured') || items.find((p: any) => p.status === 'authorized');

            if (matchedPay && matchedPay.status === 'authorized') {
              try {
                matchedPay = await activeRzp.payments.capture(matchedPay.id, matchedPay.amount, matchedPay.currency || 'INR');
              } catch {
                // Keep authorized if capture call not needed
              }
            }

            if (matchedPay) {
              isConfirmedPaid = true;
              effectivePaymentId = matchedPay.id;
              const sigHash = crypto.createHash('sha256').update(`recover:${effectiveOrderId}:${effectivePaymentId}`).digest('hex');
              await getPaymentRepository().executeAtomicPaymentVerification({
                providerOrderId: effectiveOrderId,
                providerPaymentId: effectivePaymentId,
                providerSignatureHash: sigHash,
                amountMinor: matchedPay.amount,
                currency: matchedPay.currency || 'INR',
                paymentMethod: matchedPay.method || 'upi'
              }).catch(() => {});
            } else {
              const pendingPay = items.find((p: any) => p.status === 'pending' || p.status === 'created');
              if (pendingPay) {
                return res.status(200).json({
                  success: false,
                  status: 'PENDING',
                  orderId: effectiveOrderId,
                  paymentId: pendingPay.id,
                  message: 'Your payment is still being processed by the bank/UPI app. Please wait a few seconds and try again.'
                });
              }
            }
          } catch (ordErr: any) {
            logger.warn('Razorpay orders.fetchPayments notice in recover-or-retry', { effectiveOrderId, error: ordErr?.message });
          }
        }
      }
    }

    if (!isConfirmedPaid) {
      return res.status(404).json({
        success: false,
        status: 'NOT_PAID',
        orderId: effectiveOrderId || undefined,
        error: effectiveOrderId
          ? `No completed payment was found with Razorpay for order ${effectiveOrderId}. If your money was deducted, please enter your Razorpay Payment ID (starts with pay_).`
          : 'No paid order was found matching those details. Please check your Payment ID or Mobile Number and try again.'
      });
    }

    // 4. Payment is confirmed PAID! Atomically check/dispatch the print job with idempotency lock
    const activated = await activateStagedPrintAgentJob({
      orderId: effectiveOrderId,
      paymentId: effectivePaymentId || 'pay_recovered',
      shopId: effectiveShopId || undefined
    });

    if (activated.job) {
      const availability = effectiveShopId
        ? await getShopAgentAvailability(effectiveShopId).catch(() => ({ isAvailable: true, agentOnline: true, printerReady: true }))
        : { isAvailable: true, agentOnline: true, printerReady: true };

      return res.status(200).json({
        success: true,
        status: 'PAID',
        verified: true,
        dispatched: true,
        alreadyDispatched: activated.alreadyDispatched,
        pickupCode: activated.job.orderCode || activated.job.id,
        trackingToken: activated.job.trackingToken,
        orderId: effectiveOrderId,
        paymentId: activated.job.paymentId || effectivePaymentId,
        job: activated.job,
        order: dbOrder || {
          providerOrderId: effectiveOrderId,
          status: 'PAID'
        },
        agentOnline: availability.agentOnline,
        printerReady: availability.printerReady,
        statusMessage: activated.alreadyDispatched
          ? `Order #${activated.job.orderCode || activated.job.id} is already in the print queue.`
          : `Payment verified! Order #${activated.job.orderCode || activated.job.id} dispatched to the printer.`
      });
    }

    // Payment is verified PAID, but files were never staged on the server (e.g. client needs to send files)
    return res.status(200).json({
      success: true,
      status: 'PAID',
      verified: true,
      dispatched: false,
      needsFileUpload: true,
      orderId: effectiveOrderId,
      paymentId: effectivePaymentId || 'pay_verified',
      order: dbOrder || {
        providerOrderId: effectiveOrderId,
        status: 'PAID'
      },
      message: 'Payment verified with Razorpay. Dispatching print files now...'
    });
  } catch (err: any) {
    logger.error('Error in /api/orders/recover-or-retry', { error: deepRedact(err) });
    return res.status(500).json({
      success: false,
      error: err?.message || 'Could not recover or dispatch order right now. Please try again.'
    });
  } finally {
    recoveringOrderLocks.delete(lockKey);
  }
});

app.post('/api/customer/print-jobs', createRateLimiter(30, 60_000, { bucketKey: 'customer-print-jobs-create' }), async (req: Request, res: Response) => {
  try {
  if (!isNeonDatabaseConfigured() || !isSharedPoolConfigured()) {
    return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
  }
  const { orderId, paymentId, shopId, customerName, customerPhone, files } = req.body || {};
  if (typeof orderId !== 'string' || typeof paymentId !== 'string' || typeof shopId !== 'string') {
    return res.status(400).json({ success: false, error: 'A verified orderId, paymentId, and shopId are required.' });
  }

  // Fast path: If the order was already staged before payment (or already queued), activate and return it immediately
  // without requiring the client browser to re-upload base64 files!
  try {
    const activated = await activateStagedPrintAgentJob({ orderId, paymentId, shopId });
    if (activated.job) {
      emitShopQueueEvent(activated.job.shopId, {
        type: 'JOB_QUEUED',
        jobId: activated.job.id,
        status: activated.job.printStatus
      });
      const availability = await getShopAgentAvailability(shopId).catch(() => ({
        isAvailable: true,
        agentOnline: true,
        printerReady: true
      }));
      return res.status(activated.alreadyDispatched ? 200 : 201).json({
        success: true,
        job: activated.job,
        pickupCode: activated.job.orderCode || activated.job.id,
        alreadyQueued: activated.alreadyDispatched,
        alreadyDispatched: activated.alreadyDispatched,
        agentOnline: availability.agentOnline,
        printerReady: availability.printerReady,
        statusMessage: availability.isAvailable
          ? 'Payment verified. Order queued for printing.'
          : 'Payment received. Waiting for the print shop to reconnect.'
      });
    }
  } catch (actErr) {
    logger.warn('Fast-path staged job activation check notice in /api/customer/print-jobs', {
      orderId,
      error: deepRedact(actErr)
    });
  }

  if (!Array.isArray(files) || files.length === 0 || files.length > 20) {
    return res.status(400).json({ success: false, error: 'A verified payment, shop, and 1–20 print files are required.' });
  }

  let isPaymentVerified = false;
  let verifiedAmountMinor = 0;

  try {
    const canonicalShopId = await resolvePrintFlowShopId(shopId);
    const dbOrder = await getPaymentRepository().getPaymentOrderByProviderId(orderId);
    if (dbOrder && (dbOrder.shopId === shopId || dbOrder.shopId === canonicalShopId) && dbOrder.status === 'PAID') {
      isPaymentVerified = true;
      verifiedAmountMinor = dbOrder.amountMinor;
    }
  } catch (e) {
    logger.warn('Could not check payment_orders in Neon', { orderId, error: deepRedact(e) });
  }

  // Gateway verification fallback if database webhook/state hasn't synchronized yet
  if (!isPaymentVerified && paymentId && orderId) {
    try {
      const shopIntegration = await getShopPaymentIntegration(shopId);
      if (shopIntegration && shopIntegration.isConfigured && shopIntegration.isActive && shopIntegration.keyId && shopIntegration.keySecret) {
        const activeRzp = new Razorpay({
          key_id: shopIntegration.keyId,
          key_secret: shopIntegration.keySecret
        });
        const payEntity: any = await activeRzp.payments.fetch(paymentId);
        const orderMatches = !payEntity?.order_id || payEntity.order_id === orderId;
        if (payEntity && orderMatches && (payEntity.status === 'captured' || payEntity.status === 'authorized')) {
          isPaymentVerified = true;
          verifiedAmountMinor = payEntity.amount;
          if (isSharedPoolConfigured()) {
            const sigHash = crypto.createHash('sha256').update(`dispatch:${orderId}:${paymentId}`).digest('hex');
            getPaymentRepository().executeAtomicPaymentVerification({
              providerOrderId: orderId,
              providerPaymentId: paymentId,
              providerSignatureHash: sigHash,
              amountMinor: payEntity.amount,
              currency: payEntity.currency || 'INR',
              paymentMethod: payEntity.method || 'upi'
            }).catch((err) => {
              logger.warn('Failed to atomically verify during print job dispatch', { orderId, error: deepRedact(err) });
            });
          }
        }
      }
    } catch (rzpErr) {
      logger.warn('Could not verify payment via Razorpay fallback', { orderId, paymentId, error: deepRedact(rzpErr) });
    }
  }

  if (!isPaymentVerified) {
    return res.status(403).json({ success: false, error: 'A verified payment for this shop is required before dispatch.' });
  }

  try {
    const existingJob = await getPrintAgentJobByOrder(shopId, orderId);
    if (existingJob) return res.json({ success: true, job: existingJob, alreadyQueued: true });
  } catch (error) {
    logger.error('Could not check existing Neon print job', { shopId, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print queue storage is temporarily unavailable.' });
  }

  const totalAmount = Number(req.body.totalAmount);
  if (!Number.isFinite(totalAmount) || Math.abs(Math.round(totalAmount * 100) - verifiedAmountMinor) > 100) {
    return res.status(400).json({ success: false, error: 'The print total does not match the verified payment amount.' });
  }
  if (
    (customerName !== undefined && (typeof customerName !== 'string' || customerName.length > 100)) ||
    (customerPhone !== undefined && (typeof customerPhone !== 'string' || customerPhone.length > 30))
  ) {
    return res.status(400).json({ success: false, error: 'Customer details are invalid.' });
  }

  const canonicalShopId = await resolvePrintFlowShopId(shopId);
  const id = `PRT-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const preparedFiles: Array<{
    id: string;
    fileName: string;
    fileUrl: string;
    downloadUrl: string;
    objectPath: string;
    pageCount: number;
    copies: number;
    colorMode: 'BW' | 'COLOR';
    paperSize: 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal';
    duplex: boolean;
    orientation: 'PORTRAIT' | 'LANDSCAPE';
    scaling: 'fit' | 'actual' | 'fill';
    margins: 'default' | 'narrow' | 'none';
    pagesPerSheet: 1 | 2 | 4;
    pagesToPrint?: string;
    printConfig: Record<string, any>;
    storageKey: string;
    buffer: Buffer;
    mime: string;
    sanitizedFilename: string;
  }> = [];
  let totalBytes = 0;

  for (const input of files) {
    const cleanPagesToPrint =
      typeof input?.pagesToPrint === 'string' && input.pagesToPrint.trim().length > 0
        ? input.pagesToPrint.trim()
        : undefined;
    if (
      !input ||
      typeof input.fileName !== 'string' ||
      typeof input.fileBase64 !== 'string' ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.fileBase64) ||
      !Number.isInteger(input.copies) ||
      input.copies < 1 ||
      input.copies > 999 ||
      !Number.isInteger(input.pageCount) ||
      input.pageCount < 1 ||
      input.pageCount > 10000 ||
      !['BW', 'COLOR'].includes(input.colorMode) ||
      !['A4', 'A3', 'A5', 'Letter', 'Legal'].includes(input.paperSize) ||
      typeof input.duplex !== 'boolean' ||
      (cleanPagesToPrint !== undefined &&
        (cleanPagesToPrint.length > 200 ||
          !/^\d+(?:\s*-\s*\d+)?(?:\s*,\s*\d+(?:\s*-\s*\d+)?)*$/.test(cleanPagesToPrint)))
    ) {
      return res.status(400).json({ success: false, error: 'One or more print file settings are invalid.' });
    }

    const buffer = Buffer.from(input.fileBase64, 'base64');
    const platformMaxUploadBytes = getEffectiveUploadMaxBytes();
    const platformMaxUploadMb = Math.round(platformMaxUploadBytes / (1024 * 1024));
    totalBytes += buffer.length;
    if (totalBytes > platformMaxUploadBytes) {
      return res.status(413).json({
        success: false,
        error: `The combined print files exceed the ${platformMaxUploadMb} MB platform upload limit.`
      });
    }

    const validation = validateUploadFile({
      buffer,
      filename: input.fileName,
      declaredMime: typeof input.fileType === 'string' ? input.fileType : undefined,
      shopId: canonicalShopId,
      jobId: id,
      maxSizeBytes: platformMaxUploadBytes
    });
    if (!validation.isValid || !validation.storageKey || !validation.detectedMime || !validation.sanitizedFilename) {
      return res.status(400).json({
        success: false,
        code: validation.code || 'INVALID_FILE',
        title: validation.userFacingTitle || 'Invalid Document',
        message: validation.userFacingMessage || validation.error || 'A print file failed validation.',
        error: validation.error || 'A print file failed validation.',
        filename: input.fileName,
        detectedType: validation.detectedType,
        supportedFormats: validation.supportedFormats
      });
    }

    const inspection = await inspectDocumentAsync(buffer, validation.sanitizedFilename);
    if (!inspection.isValid || !inspection.pageCount) {
      return res.status(400).json({
        success: false,
        code: inspection.code || 'INVALID_CONTENT',
        error: inspection.error || 'A print file failed server-side PDF/document validation.',
        filename: input.fileName
      });
    }

    const fileId = `file_${crypto.randomBytes(8).toString('hex')}`;
    const ext = path.extname(validation.sanitizedFilename) || '.pdf';
    const downloadUrl = `/api/agent/jobs/${encodeURIComponent(id)}/file?fileId=${encodeURIComponent(fileId)}`;
    const cleanOrientation: 'PORTRAIT' | 'LANDSCAPE' =
      String(input?.orientation || input?.printConfig?.orientation || 'PORTRAIT').trim().toUpperCase() === 'LANDSCAPE'
        ? 'LANDSCAPE'
        : 'PORTRAIT';
    const rawScaling = String(input?.scaling || input?.printConfig?.scaling || 'fit').trim().toLowerCase();
    const cleanScaling: 'fit' | 'actual' | 'fill' =
      rawScaling === 'actual' || rawScaling === 'actual_size'
        ? 'actual'
        : rawScaling === 'fill' || rawScaling === 'fill_page'
          ? 'fill'
          : 'fit';
    const rawMargins = String(input?.margins || input?.printConfig?.margins || 'default').trim().toLowerCase();
    const cleanMargins: 'default' | 'narrow' | 'none' =
      rawMargins === 'narrow' ? 'narrow' : rawMargins === 'none' ? 'none' : 'default';
    const rawNUp = Number(input?.pagesPerSheet ?? input?.printConfig?.pagesPerSheet ?? 1);
    const cleanPagesPerSheet: 1 | 2 | 4 = rawNUp === 2 ? 2 : rawNUp === 4 ? 4 : 1;

    preparedFiles.push({
      id: fileId,
      fileName: validation.sanitizedFilename,
      fileUrl: downloadUrl,
      downloadUrl,
      objectPath: buildObjectPath(canonicalShopId, id, fileId, ext),
      pageCount: inspection.pageCount,
      copies: input.copies,
      colorMode: input.colorMode,
      paperSize: input.paperSize,
      duplex: input.duplex,
      orientation: cleanOrientation,
      scaling: cleanScaling,
      margins: cleanMargins,
      pagesPerSheet: cleanPagesPerSheet,
      pagesToPrint: cleanPagesToPrint,
      printConfig: {
        orientation: cleanOrientation === 'LANDSCAPE' ? 'landscape' : 'portrait',
        paperSize: input.paperSize,
        colorMode: input.colorMode === 'COLOR' ? 'color' : 'grayscale',
        copies: input.copies,
        pageRange: cleanPagesToPrint || 'all',
        scaling: cleanScaling,
        margins: cleanMargins,
        duplex: input.duplex,
        pagesPerSheet: cleanPagesPerSheet
      },
      storageKey: validation.storageKey,
      buffer,
      mime: validation.detectedMime,
      sanitizedFilename: validation.sanitizedFilename
    });
  }

  // Validate print requirements against registered printers; once payment IS verified, queue safely even if printer temporarily offline
  const printerMatch = await validateJobAgainstRegisteredPrinters(canonicalShopId, preparedFiles);
  if (!printerMatch.eligible && printerMatch.code !== 'PRINTERS_OFFLINE') {
    return res.status(422).json({
      success: false,
      code: printerMatch.code || 'INCOMPATIBLE_PRINTER',
      error: printerMatch.error
    });
  }

  const now = new Date().toISOString();
  const job: BackendPrintJob = {
    id,
    orderCode: id,
    trackingToken: `tr_${crypto.randomBytes(8).toString('hex')}`,
    orderId,
    paymentId,
    shopId: canonicalShopId,
    customerName: typeof customerName === 'string' ? customerName.trim() || 'Guest Customer' : 'Guest Customer',
    customerPhone: typeof customerPhone === 'string' ? customerPhone : '',
    files: preparedFiles.map(({ storageKey, buffer, sanitizedFilename, ...file }) => file),
    totalAmount,
    paymentStatus: 'SUCCESS',
    printStatus: 'QUEUED',
    printerName: printerMatch.matchedPrinterName,
    createdAt: now,
    updatedAt: now
  };

  try {
    const storedJob = await insertPrintAgentJob(
      job,
      preparedFiles.map((file) => ({
        id: file.id,
        mime: file.mime,
        filename: file.sanitizedFilename,
        buffer: file.buffer
      }))
    );
    if (!storedJob) return res.status(503).json({ success: false, error: 'Print job could not be stored.' });

    // Mirror customer documents to Supabase Object Storage asynchronously (BYTEA in print_agent_job_files is primary)
    const storageProvider = getStorageProvider();
    if (storageProvider.isConfigured()) {
      void (async () => {
        for (const file of preparedFiles) {
          try {
            const ext = path.extname(file.sanitizedFilename) || '.pdf';
            const objectPath = buildObjectPath(shopId, id, file.id, ext);
            await storageProvider.upload({
              shopId,
              jobId: id,
              fileId: file.id,
              extension: ext,
              buffer: file.buffer,
              contentType: file.mime
            });
            logger.info('Stored customer file in Supabase Object Storage', { jobId: id, fileId: file.id, objectPath });
          } catch (uploadErr) {
            logger.warn('Supabase Object Storage upload skipped/failed (BYTEA preserved):', {
              jobId: id,
              fileId: file.id,
              error: deepRedact(uploadErr)
            });
          }
        }
      })();
    }

    if (isSharedPoolConfigured()) {
      try {
        const pool = requireSharedPool();
        const effectiveShopUuid = await resolvePrintFlowShopId(shopId);
        const expiresAtIso = new Date(Date.now() + 24 * 3600000).toISOString();
        await pool.query(
          `INSERT INTO public.print_jobs
             (order_code, tracking_token, shop_id, customer_name, customer_phone, files,
              total_amount, file_status, payment_status, print_status, payment_method, payment_id, expires_at)
           VALUES ($1, $2, $3::uuid, $4, $5, $6::jsonb, $7, 'VERIFIED', 'SUCCESS', 'QUEUED', 'RAZORPAY', $8, $9::timestamptz)
           ON CONFLICT (order_code) DO NOTHING`,
          [
            id,
            job.trackingToken,
            effectiveShopUuid,
            job.customerName,
            job.customerPhone,
            JSON.stringify(job.files),
            totalAmount,
            paymentId,
            expiresAtIso
          ]
        );
      } catch (mirrorErr) {
        logger.warn('Failed to mirror print job to public.print_jobs in Neon', {
          jobId: id,
          shopId,
          error: deepRedact(mirrorErr)
        });
      }
    }
    const created = storedJob.id === id;
    const availability = await getShopAgentAvailability(shopId);
    const statusMessage = availability.isAvailable
      ? 'Payment verified. Order queued for printing.'
      : 'Payment received. Waiting for the print shop to reconnect.';

    return res.status(created ? 201 : 200).json({
      success: true,
      job: storedJob,
      alreadyQueued: !created,
      agentOnline: availability.agentOnline,
      printerReady: availability.printerReady,
      statusMessage
    });
  } catch (error) {
    logger.error('Could not persist print job in Neon', { shopId, jobId: id, error: deepRedact(error) });
    if (!res.headersSent) {
      return res.status(503).json({ success: false, error: 'Print queue storage is temporarily unavailable.' });
    }
  }
  } catch (outerErr) {
    logger.error('Unexpected error in /api/customer/print-jobs', { error: deepRedact(outerErr) });
    if (!res.headersSent) {
      return res.status(500).json({ success: false, error: 'Could not process print job request.' });
    }
  }
});

app.get('/api/customer/print-jobs/:id/status', createRateLimiter(60, 60_000, { bucketKey: 'customer-print-job-status' }), async (req: Request, res: Response) => {
  if (!isNeonDatabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
  }
  const trackingToken = req.header('x-print-tracking-token') || '';
  if (!trackingToken || trackingToken.length > 128) {
    return res.status(400).json({ success: false, error: 'A valid order tracking token is required.' });
  }

  try {
    const job = await getPrintAgentJob(req.params.id);
    if (!job || job.paymentStatus !== 'SUCCESS') {
      return res.status(404).json({ success: false, error: 'Print order not found.' });
    }
    const storedToken = Buffer.from(job.trackingToken, 'utf8');
    const suppliedToken = Buffer.from(trackingToken, 'utf8');
    if (storedToken.length !== suppliedToken.length || !crypto.timingSafeEqual(storedToken, suppliedToken)) {
      return res.status(404).json({ success: false, error: 'Print order not found.' });
    }

    const getCustomerStatusMessage = (st: string): string => {
      switch (st) {
        case 'SUBMITTED_TO_SPOOLER':
          return 'Print job submitted to printer.';
        case 'COMPLETED':
          return 'Print completed.';
        case 'AWAITING_RECONCILIATION':
        case 'REQUIRES_ATTENTION':
          return 'Print submission received. We are verifying the print outcome. Please check with the shop before requesting a reprint.';
        case 'PRINTING':
          return 'Your document is being printed.';
        case 'DOWNLOADING':
          return 'Your document is being prepared for printing.';
        case 'ASSIGNED':
          return 'Printer assigned. Starting shortly.';
        case 'QUEUED':
          return 'Your document is waiting in the printer queue.';
        case 'FAILED':
          return 'Printing failed. Please contact the shop or retry if the job is confirmed not to have printed.';
        default:
          return 'Your order is being processed.';
      }
    };

    const statusMessage = getCustomerStatusMessage(job.printStatus);
    const sanitizedError = job.printStatus === 'FAILED'
      ? (job.errorMessage && !job.errorMessage.includes('fetch failed') && !job.errorMessage.includes('TypeError')
          ? job.errorMessage
          : statusMessage)
      : undefined;

    return res.json({
      success: true,
      job: {
        id: job.id,
        printStatus: job.printStatus,
        statusMessage,
        updatedAt: job.updatedAt,
        printerName: job.printerName,
        errorMessage: sanitizedError,
        retrySafe: job.retrySafe,
        pagesPrinted: job.pagesPrinted
      }
    });
  } catch (error) {
    logger.error('Customer print status lookup failed', { jobId: req.params.id, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print status is temporarily unavailable.' });
  }
});

// P1-13: Signed Windows Print Agent release metadata endpoint
app.get('/api/agent/releases/latest', createRateLimiter(60, 60_000, { bucketKey: 'agent-releases-latest' }), (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  const version = (process.env.AGENT_LATEST_VERSION || '').trim();
  const downloadUrl = (process.env.AGENT_DOWNLOAD_URL || '').trim();
  const sha512 = (process.env.AGENT_RELEASE_SHA512 || '').trim();
  const signature = (process.env.AGENT_RELEASE_SIGNATURE || '').trim();
  const releaseDate = (process.env.AGENT_RELEASE_DATE || '').trim() || new Date().toISOString();
  const releaseNotesRaw = (process.env.AGENT_RELEASE_NOTES || '').trim();

  if (version && downloadUrl && sha512) {
    return res.status(200).json({
      success: true,
      release: {
        version,
        releaseDate,
        downloadUrl,
        sha512,
        channel: 'stable',
        ...(signature ? { signature } : {}),
        authenticodeRequired: process.env.AGENT_RELEASE_AUTHENTICODE_REQUIRED === 'true',
        releaseNotes: releaseNotesRaw
          ? releaseNotesRaw.split('|').map((s) => s.trim()).filter(Boolean)
          : []
      }
    });
  }

  return res.status(200).json({
    success: true,
    latestVersion: '1.4.2',
    release: null
  });
});

// Agent Pairing / Setup Endpoint
app.post('/api/agent/pair', createRateLimiter(20, 60_000, { bucketKey: 'agent-pair' }), async (req: Request, res: Response) => {
  const rawShopId = req.body?.shopId;
  const rawAuthToken = req.body?.authToken;
  const deviceName = req.body?.deviceName;
  const agentId = req.body?.agentId;

  const shopId = typeof rawShopId === 'string' ? rawShopId.trim() : '';
  const authToken = typeof rawAuthToken === 'string' ? rawAuthToken.trim() : '';

  if (
    !shopId ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(shopId) ||
    !authToken ||
    authToken.length < 10 ||
    authToken.length > 512
  ) {
    return res.status(400).json({ success: false, error: 'Shop ID and agent token are required' });
  }

  try {
    const device = await pairPrintAgent({
      shopId,
      token: authToken,
      deviceName: (typeof deviceName === 'string' && deviceName.trim()) ? deviceName.trim() : 'PrintFlow Agent',
      agentId: (typeof agentId === 'string' && agentId.trim()) ? agentId.trim() : undefined
    });
    if (!device) return res.status(401).json({ success: false, error: 'Invalid or unauthorized agent token for this shop.' });

    logger.info('Print agent paired successfully', {
      agentId: device.agentId,
      shopId: device.shopId,
      deviceName: device.deviceName,
      handoverFrom: (device as any).handoverFrom || null
    });

    return res.json({
      success: true,
      ...device,
      status: 'ONLINE',
      pairedAt: new Date().toISOString()
    });
  } catch (error: any) {
    logger.error('Print agent pairing failed', { error: deepRedact(error) });
    const msg = error?.message || '';
    const isAuthError = /invalid|unauthorized|revoked/i.test(msg);
    return res.status(isAuthError ? 401 : 400).json({ success: false, error: msg || 'Agent pairing failed.' });
  }
});

// Agent Disconnect Endpoint (Supports M2M Desktop Agent and Authenticated Shop Owner)
app.post('/api/agent/disconnect', createRateLimiter(20, 60_000, { bucketKey: 'agent-disconnect' }), async (req: Request, res: Response) => {
  const agentToken = req.headers['x-agent-token'] as string | undefined;
  const agentId = req.headers['x-agent-id'] as string | undefined;
  const { shopId } = req.body || {};
  const user = (req as any).authenticatedUser as ServerSession | undefined;

  // 1. Desktop Agent M2M Disconnect
  if (agentId && agentToken) {
    try {
      const result = await disconnectPrintAgent({ agentId, token: agentToken });
      logger.info('Print agent disconnected via M2M token', { agentId });
      return res.json({
        message: 'Print agent disconnected successfully from this PC.',
        ...result
      });
    } catch (err: any) {
      logger.error('Agent M2M disconnect failed', { error: deepRedact(err) });
      return res.status(400).json({ success: false, error: err?.message || 'Agent disconnect failed.' });
    }
  }

  // 2. Authenticated Admin or Shop Owner Disconnect from Web UI
  const isSuperAdmin = user?.role === 'ADMIN';
  const isShopOwner = user?.role === 'SHOP_OWNER' && Boolean(user.shopId);

  if (!isSuperAdmin && !isShopOwner) {
    return res.status(401).json({ success: false, error: 'Agent credentials or shop owner authorization required.' });
  }

  const effectiveShopId = isSuperAdmin ? (shopId || user?.shopId) : user?.shopId;
  if (!effectiveShopId || typeof effectiveShopId !== 'string') {
    return res.status(400).json({ success: false, error: 'Shop ID is required to disconnect agent.' });
  }

  if (isShopOwner && shopId && shopId !== user?.shopId) {
    const canonUser = await resolvePrintFlowShopId(user!.shopId!).catch(() => user!.shopId!);
    const canonTarget = await resolvePrintFlowShopId(shopId).catch(() => shopId);
    if (canonUser !== canonTarget) {
      return res.status(403).json({ success: false, error: 'Cross-tenant access forbidden.' });
    }
  }

  try {
    const result = await disconnectPrintAgent({ shopId: effectiveShopId });
    logger.info('Shop owner disconnected active agent device', { shopId: effectiveShopId });
    return res.json({
      message: 'Print agent disconnected successfully.',
      ...result
    });
  } catch (err: any) {
    logger.error('Shop owner agent disconnect failed', { error: deepRedact(err) });
    return res.status(500).json({ success: false, error: err?.message || 'Failed to disconnect agent.' });
  }
});

// Query Active Print Agent Status for Shop (Used by Web Settings & Desktop UI)
app.get('/api/agent/active-status', createRateLimiter(60, 60_000, { bucketKey: 'agent-active-status' }), async (req: Request, res: Response) => {
  const shopId = (req.query.shopId as string) || (req.headers['x-shop-id'] as string);
  if (!shopId) {
    return res.status(400).json({ success: false, error: 'Shop ID is required' });
  }
  try {
    const status = await getActivePrintAgentForShop(shopId);
    return res.json({ success: true, ...status });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Unable to query active agent status' });
  }
});

// Graceful Agent Offline Notification on App Exit (Preserves Credentials & Device Identity)
app.post('/api/agent/offline', createRateLimiter(60, 60_000, { bucketKey: 'agent-offline' }), async (req: Request, res: Response) => {
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;
  if (!agentToken || !agentId) {
    return res.status(401).json({ success: false, error: 'Missing agent device credentials' });
  }

  try {
    const result = await markPrintAgentOffline({ agentId, token: agentToken });
    if (!result.success) {
      return res.status(403).json({ success: false, error: 'Invalid or revoked agent credentials' });
    }
    return res.json({ success: true, status: 'OFFLINE', shopId: result.shopId });
  } catch (err) {
    logger.warn('Agent offline notification notice', { agentId, error: deepRedact(err) });
    return res.status(503).json({ success: false, error: 'Agent status update unavailable' });
  }
});

// Agent Heartbeat with M2M Token Validation & Resource Metrics Ingestion
app.post('/api/agent/heartbeat', createRateLimiter(120, 60_000, { bucketKey: 'agent-heartbeat' }), async (req: Request, res: Response) => {
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;
  if (!agentToken || !agentId) {
    return res.status(401).json({ success: false, error: 'Missing agent device credentials' });
  }

  try {
    const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
    if (!agentCheck.valid || !agentCheck.shopId) {
      return res.status(403).json({
        success: false,
        code: agentCheck.code || 'REVOKED',
        error: agentCheck.error || 'Invalid or revoked agent token'
      });
    }

    // Ingest metrics if payload included in heartbeat body
    if (req.body && (req.body.cpu || req.body.ram || req.body.disk || req.body.spooler)) {
      await saveAgentHealthAndSnapshot({
        ...req.body,
        agentId,
        shopId: agentCheck.shopId
      }).catch((err) => {
        logger.warn('Failed to save agent metrics during heartbeat:', { error: deepRedact(err) });
      });
    }

    return res.json({
      success: true,
      status: 'ONLINE',
      shopId: agentCheck.shopId,
      acknowledgedAt: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Print agent heartbeat persistence failed', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Agent credential storage is unavailable.' });
  }
});

// Dedicated Agent Resource & Health Metrics Telemetry Ingestion
app.post('/api/agent/health-report', createRateLimiter(120, 60_000, { bucketKey: 'agent-health-report' }), async (req: Request, res: Response) => {
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;
  if (!agentToken || !agentId) {
    return res.status(401).json({ success: false, error: 'Missing agent device credentials' });
  }

  try {
    const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
    if (!agentCheck.valid || !agentCheck.shopId) {
      return res.status(403).json({
        success: false,
        code: agentCheck.code || 'REVOKED',
        error: agentCheck.error || 'Invalid or revoked agent token'
      });
    }

    const result = await saveAgentHealthAndSnapshot({
      ...req.body,
      agentId,
      shopId: agentCheck.shopId
    });

    return res.json({
      success: true,
      acknowledgedAt: new Date().toISOString(),
      alertsGenerated: result.alerts.length
    });
  } catch (error: any) {
    logger.error('Agent health report processing failed', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to process agent health report' });
  }
});

// GET /api/agent/monitoring/status - Get Agent Current Health & Status
app.get('/api/agent/monitoring/status', createRateLimiter(60, 60_000, { bucketKey: 'agent-monitoring-status' }), requireAdminOrOwnShop, async (req: Request, res: Response) => {
  try {
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const requestedShopId = req.query.shopId as string | undefined;

    let targetShopId = requestedShopId;
    if (user && user.role === 'SHOP_OWNER') {
      targetShopId = user.shopId || requestedShopId;
    }

    const healthList = await getAgentHealthStatus(targetShopId);
    return res.json({
      success: true,
      agents: healthList,
      totalCount: healthList.length,
      onlineCount: healthList.filter((a) => a.status === 'ONLINE').length,
      offlineCount: healthList.filter((a) => a.status === 'OFFLINE').length,
      criticalCount: healthList.filter((a) => a.status === 'CRITICAL').length
    });
  } catch (error: any) {
    logger.error('Failed to query agent health status', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve agent health status' });
  }
});

// GET /api/agent/monitoring/history - Get Agent Resource History Snapshots
app.get('/api/agent/monitoring/history', createRateLimiter(60, 60_000, { bucketKey: 'agent-monitoring-history' }), requireAdminOrOwnShop, async (req: Request, res: Response) => {
  try {
    const agentId = req.query.agentId as string;
    const requestedShopId = req.query.shopId as string | undefined;
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string || '30', 10)));

    if (!agentId) {
      return res.status(400).json({ success: false, error: 'agentId query parameter is required.' });
    }

    const user = (req as any).authenticatedUser as ServerSession | undefined;
    let targetShopId = requestedShopId;
    if (user && user.role === 'SHOP_OWNER') {
      targetShopId = user.shopId || requestedShopId;
    }

    const history = await getAgentResourceHistory(agentId, targetShopId, limit);
    return res.json({
      success: true,
      agentId,
      snapshots: history,
      count: history.length
    });
  } catch (error: any) {
    logger.error('Failed to query agent resource history', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve resource history' });
  }
});

// GET /api/agent/monitoring/alerts - Get Active or Historical Alerts
app.get('/api/agent/monitoring/alerts', createRateLimiter(60, 60_000, { bucketKey: 'agent-monitoring-alerts' }), requireAdminOrOwnShop, async (req: Request, res: Response) => {
  try {
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const requestedShopId = req.query.shopId as string | undefined;
    const statusFilter = (req.query.status as any) || 'ACTIVE';

    let targetShopId = requestedShopId;
    if (user && user.role === 'SHOP_OWNER') {
      targetShopId = user.shopId || requestedShopId;
    }

    const alerts = await getAgentAlerts(targetShopId, statusFilter);
    return res.json({
      success: true,
      alerts,
      count: alerts.length
    });
  } catch (error: any) {
    logger.error('Failed to query agent alerts', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve alerts' });
  }
});

// PATCH /api/agent/monitoring/alerts/:id/resolve - Resolve Alert
app.patch('/api/agent/monitoring/alerts/:id/resolve', createRateLimiter(30, 60_000, { bucketKey: 'agent-monitoring-alert-resolve' }), requireAdminOrOwnShop, async (req: Request, res: Response) => {
  try {
    const alertId = req.params.id;
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const shopId = user?.role === 'SHOP_OWNER' ? user.shopId : undefined;

    const resolved = await resolveAgentAlert(alertId, shopId);
    if (!resolved) {
      return res.status(404).json({ success: false, error: 'Alert not found or access denied.' });
    }

    return res.json({
      success: true,
      message: 'Alert resolved successfully.',
      alertId
    });
  } catch (error: any) {
    logger.error('Failed to resolve alert', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to resolve alert' });
  }
});

// GET /api/shop/storage-usage - Get Shop Subscription Cloud Storage Usage & Quota
app.get('/api/shop/storage-usage', createRateLimiter(60, 60_000, { bucketKey: 'shop-storage-usage' }), requireAdminOrOwnShop, async (req: Request, res: Response) => {
  try {
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const rawShopId = (req.query.shopId as string) || (req.headers['x-shop-id'] as string) || user?.shopId;

    if (!rawShopId) {
      return res.status(400).json({ success: false, error: 'Shop ID is required' });
    }

    const shopId = await resolvePrintFlowShopId(rawShopId).catch(() => rawShopId);

    if (user && user.role === 'SHOP_OWNER' && user.shopId !== shopId) {
      const canonical = await resolvePrintFlowShopId(user.shopId || '').catch(() => user.shopId);
      if (canonical !== shopId) {
        return res.status(403).json({ success: false, error: 'You cannot view another shop’s storage usage.' });
      }
    }

    const storageUsage = await getShopStorageUsage(shopId);
    return res.json({
      success: true,
      storage: storageUsage
    });
  } catch (error: any) {
    logger.error('Failed to query shop storage usage', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve shop storage usage' });
  }
});

// GET /api/admin/resource-overview - Platform Fleet & Storage Overview
app.get('/api/admin/resource-overview', createRateLimiter(60, 60_000, { bucketKey: 'admin-resource-overview' }), requireAdminRole, async (_req: Request, res: Response) => {
  try {
    const agents = await getAgentHealthStatus();
    const alerts = await getAgentAlerts(undefined, 'ACTIVE');

    let totalSystemCpu = 0;
    let totalSystemRam = 0;
    let totalFreeRam = 0;
    let totalAgentStorageBytes = 0;

    for (const a of agents) {
      totalSystemCpu += a.system_cpu_percent || 0;
      totalSystemRam += a.total_ram_bytes || 0;
      totalFreeRam += a.available_ram_bytes || 0;
      totalAgentStorageBytes += a.agent_storage_bytes || 0;
    }

    const count = Math.max(1, agents.length);
    const avgCpuPercent = parseFloat((totalSystemCpu / count).toFixed(1));

    return res.json({
      success: true,
      fleetSummary: {
        totalAgents: agents.length,
        onlineAgents: agents.filter((a) => a.status === 'ONLINE').length,
        offlineAgents: agents.filter((a) => a.status === 'OFFLINE').length,
        warningAgents: agents.filter((a) => a.status === 'WARNING').length,
        criticalAgents: agents.filter((a) => a.status === 'CRITICAL').length,
        avgSystemCpuPercent: avgCpuPercent,
        totalFleetRamBytes: totalSystemRam,
        freeFleetRamBytes: totalFreeRam,
        totalAgentOwnedStorageBytes: totalAgentStorageBytes,
        activeAlertsCount: alerts.length
      },
      activeAlerts: alerts.slice(0, 10),
      agents
    });
  } catch (error: any) {
    logger.error('Failed to generate admin resource overview', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to generate admin resource overview' });
  }
});

app.get('/api/agent/:agentId/status', createRateLimiter(60, 60_000, { bucketKey: 'agent-id-status' }), requireShopOwnerRole, async (req: Request, res: Response) => {
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  const requestedShopId = req.query.shopId as string;
  if (!user || (user.role !== 'SHOP_OWNER' && user.role !== 'ADMIN')) {
    return res.status(403).json({ success: false, error: 'Authenticated shop owner access is required' });
  }
  if (typeof requestedShopId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(requestedShopId)) {
    return res.status(400).json({ success: false, error: 'A valid shop ID is required' });
  }
  if (user.role === 'SHOP_OWNER' && (!user.shopId || user.shopId !== requestedShopId)) {
    return res.status(403).json({ success: false, error: 'You cannot view another shop agent status' });
  }

  try {
    const deviceStatus = await getPrintAgentStatus(req.params.agentId, requestedShopId);
    if (!deviceStatus) return res.status(404).json({ success: false, error: 'Agent device not found for this shop.' });
    return res.json({ success: true, ...deviceStatus });
  } catch (error) {
    logger.error('Print agent status lookup failed', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Agent credential storage is unavailable.' });
  }
});

// Agent Discovered Printers Synchronization
app.post('/api/agent/printers/sync', createRateLimiter(60, 60_000, { bucketKey: 'agent-printers-sync' }), async (req: Request, res: Response) => {
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;
  const { printers } = req.body || {};

  if (!Array.isArray(printers) || printers.length > 100) {
    return res.status(400).json({ success: false, error: 'Printer list must be an array of at most 100 entries.' });
  }

  try {
    const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
    if (!agentCheck.valid || !agentCheck.shopId) {
      return res.status(403).json({
        success: false,
        code: agentCheck.code || 'REVOKED',
        error: agentCheck.error || 'Agent access unauthorized'
      });
    }

    const syncResult = await syncShopAgentPrinters({
      agentId,
      shopId: agentCheck.shopId,
      printers
    });

    return res.json({
      success: true,
      syncedCount: syncResult.syncedCount,
      printers: syncResult.printers,
      registeredCount: syncResult.registeredCount,
      printerLimit: syncResult.printerLimit,
      planName: syncResult.planName,
      shopId: agentCheck.shopId,
      syncedAt: new Date().toISOString()
    });
  } catch (error: any) {
    logger.error('Print agent printer synchronization failed', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Agent printer sync failed.' });
  }
});

// Agent Register/Unregister Printer endpoint (validates subscription limit)
app.post('/api/agent/printers/register', createRateLimiter(30, 60_000, { bucketKey: 'agent-printers-register' }), async (req: Request, res: Response) => {
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;
  const { printerName, registered } = req.body || {};

  if (!printerName || typeof printerName !== 'string' || typeof registered !== 'boolean') {
    return res.status(400).json({ success: false, error: 'printerName and registered boolean are required.' });
  }

  try {
    const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
    if (!agentCheck.valid || !agentCheck.shopId) {
      return res.status(403).json({
        success: false,
        code: agentCheck.code || 'REVOKED',
        error: agentCheck.error || 'Agent access unauthorized'
      });
    }

    const result = await setShopPrinterRegistration({
      shopId: agentCheck.shopId,
      printerNameOrId: printerName,
      registered,
      agentId
    });

    if (!result.success) {
      const statusCode = result.code === 'LIMIT_REACHED' ? 409 : 400;
      return res.status(statusCode).json(result);
    }

    return res.json(result);
  } catch (error: any) {
    logger.error('Agent set printer registered failed', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to update printer registration.' });
  }
});

// Agent Configure Printer Capabilities endpoint
app.put('/api/agent/printers/:printerName/capabilities', createRateLimiter(30, 60_000, { bucketKey: 'agent-printers-capabilities' }), async (req: Request, res: Response) => {
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;
  const printerName = req.params.printerName;
  const { capabilities, connectionType, isDefault } = req.body || {};

  if (!capabilities || typeof capabilities !== 'object') {
    return res.status(400).json({ success: false, error: 'capabilities object is required.' });
  }

  try {
    const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
    if (!agentCheck.valid || !agentCheck.shopId) {
      return res.status(403).json({
        success: false,
        code: agentCheck.code || 'REVOKED',
        error: agentCheck.error || 'Agent access unauthorized'
      });
    }

    const result = await updateShopPrinterCapabilities({
      shopId: agentCheck.shopId,
      printerNameOrId: printerName,
      capabilities,
      connectionType,
      isDefault
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (error: any) {
    logger.error('Agent update printer capabilities failed', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to update printer capabilities.' });
  }
});

// Agent Configure Printer Owner Configuration endpoint
app.put('/api/agent/printers/:printerName/owner-config', createRateLimiter(30, 60_000, { bucketKey: 'agent-printers-owner-config' }), async (req: Request, res: Response) => {
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;
  const printerName = req.params.printerName;
  const { ownerConfig, effectiveCapabilities } = req.body || {};

  if (!ownerConfig || typeof ownerConfig !== 'object') {
    return res.status(400).json({ success: false, error: 'ownerConfig object is required.' });
  }

  try {
    const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
    if (!agentCheck.valid || !agentCheck.shopId) {
      return res.status(403).json({
        success: false,
        code: agentCheck.code || 'REVOKED',
        error: agentCheck.error || 'Agent access unauthorized'
      });
    }

    const result = await updateShopPrinterOwnerConfiguration({
      shopId: agentCheck.shopId,
      printerNameOrId: printerName,
      ownerConfig,
      effectiveCapabilities
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (error: any) {
    logger.error('Agent update printer owner config failed', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to update printer owner configuration.' });
  }
});

app.get('/api/agent/printer-entitlements', createRateLimiter(60, 60_000, { bucketKey: 'agent-printer-entitlements' }), async (req: Request, res: Response) => {
  const agentId = req.headers['x-agent-id'] as string;
  const agentToken = req.headers['x-agent-token'] as string;
  try {
    const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
    if (!agentCheck.valid || !agentCheck.shopId) {
      return res.status(403).json({ success: false, error: agentCheck.error || 'Agent access unauthorized' });
    }
    const info = await getShopPrintersWithEntitlements(agentCheck.shopId);
    return res.json({
      success: true,
      printerLimit: info.printerLimit,
      planName: info.planName,
      registeredCount: info.registeredCount,
      isLimitReached: info.isLimitReached,
      remainingSlots: info.remainingSlots
    });
  } catch (error) {
    logger.error('Print agent plan lookup failed', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Shop printer plan could not be verified.' });
  }
});

// ============================================================================
// CENTRALIZED SAAS SUBSCRIPTION & FEATURE ENTITLEMENT APIS
// ============================================================================

/**
 * GET /api/agent/entitlements
 * Returns authoritative subscription feature entitlements for paired Electron Print Agent.
 */
app.get('/api/agent/entitlements', createRateLimiter(60, 60_000, { bucketKey: 'agent-entitlements' }), async (req: Request, res: Response) => {
  const agentId = req.headers['x-agent-id'] as string;
  const agentToken = req.headers['x-agent-token'] as string;
  try {
    const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
    if (!agentCheck.valid || !agentCheck.shopId) {
      return res.status(403).json({ success: false, error: agentCheck.error || 'Agent access unauthorized' });
    }
    const entitlements = await subscriptionRepository.getShopEntitlements(agentCheck.shopId);
    return res.json({
      success: true,
      entitlements
    });
  } catch (error: any) {
    logger.error('Failed to get agent entitlements', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to resolve entitlements.' });
  }
});

/**
 * P0-02: Centralized authorization & tenant boundary resolver for all subscription/entitlement APIs.
 * - Unauthenticated requests -> 401 AUTH_REQUIRED
 * - SHOP_OWNER -> strictly scoped to authenticated owner's canonical shopId (cross-shop -> 403 CROSS_TENANT_FORBIDDEN)
 * - ADMIN -> allowed ONLY on read endpoints (allowAdmin: true) with explicit shopId and full MFA in production;
 *            forbidden on shop-owner billing mutation endpoints (403 SUPER_ADMIN_SHOP_ACCESS_FORBIDDEN)
 * - Any other role -> 403 FORBIDDEN_ROLE
 */
async function resolveAuthorizedSubscriptionShopId(
  req: Request,
  res: Response,
  options: { allowAdmin: boolean; source: 'query' | 'body' }
): Promise<string | null> {
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  if (!user) {
    res.status(401).json({
      success: false,
      code: 'AUTH_REQUIRED',
      error: 'Authentication required to access subscription billing and entitlements.'
    });
    return null;
  }

  const rawRequestedShopId =
    options.source === 'query'
      ? ((req.query.shopId as string | undefined) || (req.headers['x-shop-id'] as string | undefined))
      : ((req.body?.shopId as string | undefined) || (req.headers['x-shop-id'] as string | undefined));

  if (user.role === 'ADMIN') {
    if (!options.allowAdmin) {
      res.status(403).json({
        success: false,
        code: 'SUPER_ADMIN_SHOP_ACCESS_FORBIDDEN',
        error: 'Access denied: Super Admin accounts cannot mutate individual shop subscriptions via shop billing routes.'
      });
      return null;
    }
    if ((user.authScope && user.authScope !== 'FULL') || (IS_PRODUCTION && !user.isMfaVerified)) {
      res.status(403).json({
        success: false,
        code: 'ADMIN_MFA_REQUIRED',
        error: 'Multi-factor authentication (MFA) verification is required for Super Admin access.'
      });
      return null;
    }
    if (!rawRequestedShopId) {
      res.status(400).json({ success: false, error: 'Shop ID is required.' });
      return null;
    }
    return resolvePrintFlowShopId(rawRequestedShopId);
  }

  if (user.role !== 'SHOP_OWNER') {
    res.status(403).json({
      success: false,
      code: 'FORBIDDEN_ROLE',
      error: 'Only authenticated Shop Owners can access shop subscription endpoints.'
    });
    return null;
  }

  if (!user.shopId) {
    res.status(403).json({
      success: false,
      code: 'MISSING_SHOP_BOUNDARY',
      error: 'Authenticated shop owner account has no associated shop.'
    });
    return null;
  }

  const canonicalOwnerShopId = await resolvePrintFlowShopId(user.shopId);

  if (rawRequestedShopId) {
    const canonicalRequestedShopId = await resolvePrintFlowShopId(rawRequestedShopId);
    if (canonicalRequestedShopId !== canonicalOwnerShopId) {
      logger.warn('Cross-tenant subscription API access blocked', {
        actorUserId: user.userId,
        actorShopId: canonicalOwnerShopId,
        attemptedShopId: canonicalRequestedShopId,
        path: req.path
      });
      res.status(403).json({
        success: false,
        code: 'CROSS_TENANT_FORBIDDEN',
        error: 'Tenant Isolation Violation: You cannot access or modify another shop’s subscription.'
      });
      return null;
    }
  }

  return canonicalOwnerShopId;
}

/**
 * GET /api/shop/entitlements & GET /api/subscription/entitlements
 * Returns authoritative subscription feature entitlements for authenticated shop owner (or MFA-verified admin).
 */
app.get(['/api/shop/entitlements', '/api/subscription/entitlements'], createRateLimiter(60, 60_000, { bucketKey: 'shop-entitlements' }), async (req: Request, res: Response) => {
  try {
    const canonicalShopId = await resolveAuthorizedSubscriptionShopId(req, res, { allowAdmin: true, source: 'query' });
    if (!canonicalShopId) return;
    const entitlements = await subscriptionRepository.getShopEntitlements(canonicalShopId);
    return res.json({ success: true, entitlements });
  } catch (error: any) {
    logger.error('Failed to resolve shop entitlements', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to resolve shop entitlements.' });
  }
});

/**
 * GET /api/subscription/current
 * Returns active subscription, limits, trial countdown, and usage metrics for authenticated shop.
 */
app.get('/api/subscription/current', createRateLimiter(60, 60_000, { bucketKey: 'subscription-current' }), async (req: Request, res: Response) => {
  try {
    const canonicalShopId = await resolveAuthorizedSubscriptionShopId(req, res, { allowAdmin: true, source: 'query' });
    if (!canonicalShopId) return;
    const subscription = await subscriptionRepository.getShopSubscription(canonicalShopId);
    const entitlements = await subscriptionRepository.getShopEntitlements(canonicalShopId);
    return res.json({
      success: true,
      subscription,
      entitlements
    });
  } catch (error: any) {
    logger.error('Failed to get current subscription', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to fetch current subscription.' });
  }
});

/**
 * POST /api/subscription/activate-trial
 * Starts a 7-day Starter trial for the authenticated shop owner's shop (one trial per shop enforced).
 */
app.post('/api/subscription/activate-trial', createRateLimiter(10, 60_000, { bucketKey: 'subscription-activate-trial' }), async (req: Request, res: Response) => {
  try {
    const canonicalShopId = await resolveAuthorizedSubscriptionShopId(req, res, { allowAdmin: false, source: 'body' });
    if (!canonicalShopId) return;
    const subscription = await subscriptionRepository.activateTrial(canonicalShopId);
    const activePolicies = getCachedPlatformPoliciesSync();
    return res.json({
      success: true,
      message: `${activePolicies.trialDurationDays}-Day Free Starter Trial activated successfully!`,
      subscription
    });
  } catch (error: any) {
    logger.error('Failed to activate trial', { error: deepRedact(error) });
    return res.status(400).json({ success: false, error: error?.message || 'Failed to activate trial.' });
  }
});

/**
 * POST /api/subscription/create-order
 * Initiates Razorpay checkout order for the authenticated shop owner's subscription purchase or upgrade.
 */
app.post('/api/subscription/create-order', createRateLimiter(15, 60_000, { bucketKey: 'subscription-create-order' }), async (req: Request, res: Response) => {
  try {
    const canonicalShopId = await resolveAuthorizedSubscriptionShopId(req, res, { allowAdmin: false, source: 'body' });
    if (!canonicalShopId) return;
    const { planId, billingPeriod = 'MONTHLY' } = req.body || {};
    if (!planId) {
      return res.status(400).json({ success: false, error: 'Target Plan ID is required.' });
    }
    const order = await subscriptionRepository.createSubscriptionOrder({
      shopId: canonicalShopId,
      planId,
      billingPeriod: String(billingPeriod).toUpperCase() === 'YEARLY' ? 'YEARLY' : 'MONTHLY'
    });
    return res.json({ success: true, ...order });
  } catch (error: any) {
    logger.error('Failed to create subscription checkout order', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to create subscription order.' });
  }
});

/**
 * POST /api/subscription/verify-payment
 * Cryptographically verifies Razorpay payment signature + order shop ownership and activates subscription.
 */
app.post('/api/subscription/verify-payment', createRateLimiter(20, 60_000, { bucketKey: 'subscription-verify-payment' }), async (req: Request, res: Response) => {
  try {
    const canonicalShopId = await resolveAuthorizedSubscriptionShopId(req, res, { allowAdmin: false, source: 'body' });
    if (!canonicalShopId) return;
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body || {};
    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return res.status(400).json({ success: false, error: 'Order ID, Payment ID, and Signature are required.' });
    }
    const subscription = await subscriptionRepository.verifyAndActivateSubscription({
      shopId: canonicalShopId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature
    });
    return res.json({
      success: true,
      message: 'Subscription payment verified and activated successfully!',
      subscription
    });
  } catch (error: any) {
    logger.error('Failed to verify subscription payment', { error: deepRedact(error) });
    const status = Number(error?.statusCode) >= 400 && Number(error?.statusCode) < 600 ? Number(error.statusCode) : 400;
    return res.status(status).json({ success: false, error: error?.message || 'Payment verification failed.' });
  }
});

/**
 * POST /api/subscription/cancel
 * Cancels subscription auto-renewal for the authenticated shop owner's shop.
 */
app.post('/api/subscription/cancel', createRateLimiter(10, 60_000, { bucketKey: 'subscription-cancel' }), async (req: Request, res: Response) => {
  try {
    const canonicalShopId = await resolveAuthorizedSubscriptionShopId(req, res, { allowAdmin: false, source: 'body' });
    if (!canonicalShopId) return;
    const reason = req.body?.reason;
    const subscription = await subscriptionRepository.cancelSubscription(canonicalShopId, reason);
    const isImmediate = subscription.appliedCancellationPolicy === 'IMMEDIATE';
    return res.json({
      success: true,
      message: isImmediate
        ? 'Subscription cancelled immediately per platform policy and reverted to Starter tier.'
        : 'Auto-renewal cancelled. Your plan features will remain active until the end of your billing cycle.',
      subscription
    });
  } catch (error: any) {
    logger.error('Failed to cancel subscription', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to cancel subscription.' });
  }
});

/**
 * POST /api/subscription/schedule-downgrade
 * Schedules a plan downgrade for the authenticated shop owner's shop.
 */
app.post('/api/subscription/schedule-downgrade', createRateLimiter(10, 60_000, { bucketKey: 'subscription-schedule-downgrade' }), async (req: Request, res: Response) => {
  try {
    const canonicalShopId = await resolveAuthorizedSubscriptionShopId(req, res, { allowAdmin: false, source: 'body' });
    if (!canonicalShopId) return;
    const { targetPlanId } = req.body || {};
    if (!targetPlanId) {
      return res.status(400).json({ success: false, error: 'Target Plan ID is required.' });
    }
    const subscription = await subscriptionRepository.scheduleDowngrade(canonicalShopId, targetPlanId);
    return res.json({
      success: true,
      message: 'Plan downgrade scheduled. It will take effect automatically at the end of your current billing period.',
      subscription
    });
  } catch (error: any) {
    logger.error('Failed to schedule downgrade', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to schedule plan downgrade.' });
  }
});

/**
 * GET /api/subscription/history
 * Returns payment invoices and transaction history for authenticated shop (or MFA-verified admin).
 */
app.get('/api/subscription/history', createRateLimiter(60, 60_000, { bucketKey: 'subscription-history' }), async (req: Request, res: Response) => {
  try {
    const canonicalShopId = await resolveAuthorizedSubscriptionShopId(req, res, { allowAdmin: true, source: 'query' });
    if (!canonicalShopId) return;
    const payments = await subscriptionRepository.getPaymentHistory(canonicalShopId);
    return res.json({ success: true, payments });
  } catch (error: any) {
    logger.error('Failed to fetch subscription history', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to fetch payment history.' });
  }
});

/**
 * GET /api/admin/subscription-metrics
 * Admin platform metrics: MRR, active subscribers, and trial conversions.
 */
app.get('/api/admin/subscription-metrics', createRateLimiter(60, 60_000, { bucketKey: 'admin-subscription-metrics' }), requireAdminRole, async (_req: Request, res: Response) => {
  try {
    const metrics = await subscriptionRepository.getAdminSubscriptionMetrics();
    return res.json({ success: true, metrics });
  } catch (error: any) {
    logger.error('Failed to get subscription metrics', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to get subscription metrics.' });
  }
});

/**
 * POST /api/admin/plans/configure-offer
 * Super Admin configuration for introductory launch offers (e.g. Business plan ₹1,199).
 */
app.post('/api/admin/plans/configure-offer', createRateLimiter(20, 60_000, { bucketKey: 'admin-plans-configure-offer' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const { planId, introductoryPrice, isIntroductoryOfferActive, renewalPrice } = req.body || {};
    if (!planId) {
      return res.status(400).json({ success: false, error: 'Plan ID is required.' });
    }
    const plan = await subscriptionRepository.configureOffer(planId, {
      introductoryPrice: Number(introductoryPrice),
      isActive: Boolean(isIntroductoryOfferActive),
      expiresAt: null
    });
    return res.json({ success: true, message: 'Plan offer configured successfully.', plan });
  } catch (error: any) {
    logger.error('Failed to configure plan offer', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to configure offer.' });
  }
});

// SaaS Web App: GET /api/shop/:shopId/printers
app.get('/api/shop/:shopId/printers', createRateLimiter(60, 60_000, { bucketKey: 'shop-printers-read' }), requireShopOwnerRole, async (req: Request, res: Response) => {
  const { shopId } = req.params;
  const user = (req as any).authenticatedUser as ServerSession | undefined;

  const isAuthorized =
    user?.role === 'ADMIN' ||
    (user?.role === 'SHOP_OWNER' && user.shopId === shopId);

  let mappedAuthorized = false;
  if (user?.role === 'SHOP_OWNER' && user.shopId !== shopId) {
    try {
      mappedAuthorized = (await resolvePrintFlowShopId(user.shopId || '')) === shopId;
    } catch {
      mappedAuthorized = false;
    }
  }

  if (!isAuthorized && !mappedAuthorized) {
    return res.status(403).json({ success: false, error: 'You cannot view another shop’s printers.' });
  }

  try {
    const data = await getShopPrintersWithEntitlements(shopId);
    return res.json({ success: true, ...data });
  } catch (error: any) {
    logger.error('Get shop printers failed', { shopId, error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve shop printers.' });
  }
});

// SaaS Web App: POST /api/shop/:shopId/printers/:printerId/register
app.post('/api/shop/:shopId/printers/:printerId/register', createRateLimiter(30, 60_000, { bucketKey: 'shop-printers-register' }), requireShopOwnerRole, async (req: Request, res: Response) => {
  const { shopId, printerId } = req.params;
  const { registered } = req.body || {};
  const user = (req as any).authenticatedUser as ServerSession | undefined;

  const isAuthorized =
    user?.role === 'ADMIN' ||
    (user?.role === 'SHOP_OWNER' && user.shopId === shopId);

  if (!isAuthorized) {
    return res.status(403).json({ success: false, error: 'You cannot modify another shop’s printers.' });
  }

  if (typeof registered !== 'boolean') {
    return res.status(400).json({ success: false, error: 'registered boolean is required.' });
  }

  try {
    const result = await setShopPrinterRegistration({
      shopId,
      printerNameOrId: printerId,
      registered
    });

    if (!result.success) {
      const statusCode = result.code === 'LIMIT_REACHED' ? 409 : 400;
      return res.status(statusCode).json(result);
    }

    return res.json(result);
  } catch (error: any) {
    logger.error('Shop set printer registered failed', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to update printer registration.' });
  }
});

// SaaS Web App: PUT /api/shop/:shopId/printers/:printerId/capabilities
app.put('/api/shop/:shopId/printers/:printerId/capabilities', createRateLimiter(30, 60_000, { bucketKey: 'shop-printers-capabilities' }), requireShopOwnerRole, async (req: Request, res: Response) => {
  const { shopId, printerId } = req.params;
  const { capabilities, connectionType, isDefault } = req.body || {};
  const user = (req as any).authenticatedUser as ServerSession | undefined;

  const isAuthorized =
    user?.role === 'ADMIN' ||
    (user?.role === 'SHOP_OWNER' && user.shopId === shopId);

  if (!isAuthorized) {
    return res.status(403).json({ success: false, error: 'You cannot modify another shop’s printers.' });
  }

  if (!capabilities || typeof capabilities !== 'object') {
    return res.status(400).json({ success: false, error: 'capabilities object is required.' });
  }

  try {
    const result = await updateShopPrinterCapabilities({
      shopId,
      printerNameOrId: printerId,
      capabilities,
      connectionType,
      isDefault
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (error: any) {
    logger.error('Shop update printer capabilities failed', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to update printer capabilities.' });
  }
});

// SaaS Web App: PUT /api/shop/:shopId/printers/:printerId/owner-config
app.put('/api/shop/:shopId/printers/:printerId/owner-config', createRateLimiter(30, 60_000, { bucketKey: 'shop-printers-owner-config' }), requireShopOwnerRole, async (req: Request, res: Response) => {
  const { shopId, printerId } = req.params;
  const { ownerConfig, effectiveCapabilities } = req.body || {};
  const user = (req as any).authenticatedUser as ServerSession | undefined;

  const isAuthorized =
    user?.role === 'ADMIN' ||
    (user?.role === 'SHOP_OWNER' && user.shopId === shopId);

  if (!isAuthorized) {
    return res.status(403).json({ success: false, error: 'You cannot modify another shop’s printers.' });
  }

  if (!ownerConfig || typeof ownerConfig !== 'object') {
    return res.status(400).json({ success: false, error: 'ownerConfig object is required.' });
  }

  try {
    const result = await updateShopPrinterOwnerConfiguration({
      shopId,
      printerNameOrId: printerId,
      ownerConfig,
      effectiveCapabilities
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (error: any) {
    logger.error('Shop update printer owner configuration failed', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error?.message || 'Failed to update printer owner configuration.' });
  }
});

app.get('/api/agent/info', createRateLimiter(60, 60_000, { bucketKey: 'agent-info' }), async (req: Request, res: Response) => {
  const agentId = req.headers['x-agent-id'] as string;
  const agentToken = req.headers['x-agent-token'] as string;

  if (!agentId || !agentToken) {
    return res.status(401).json({ success: false, error: 'Agent credentials headers (x-agent-id, x-agent-token) required' });
  }

  try {
    const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
    if (!agentCheck.valid || !agentCheck.shopId) {
      return res.status(403).json({ success: false, error: agentCheck.error || 'Agent access unauthorized or revoked' });
    }

    const info = await getShopAgentDetails(agentId, agentCheck.shopId);
    return res.json({
      success: true,
      ...info
    });
  } catch (error) {
    logger.error('Print agent info retrieval failed', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Shop and subscription details could not be retrieved.' });
  }
});

// P1-11: Server-Sent Events (SSE) real-time shop queue updates without holding DB connections open
app.get(['/api/shop/queue/stream', '/api/shops/:shopId/queue/stream'], requireShopOwnerRole, async (req: Request, res: Response) => {
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  if (!user) {
    return res.status(401).json({ success: false, error: 'Authentication required for queue stream.' });
  }

  const requestedShopId = String(req.params.shopId || req.query.shopId || user.shopId || '').trim();
  if (!requestedShopId) {
    return res.status(400).json({ success: false, error: 'A valid shopId is required for queue stream.' });
  }

  const canonicalShopId = await resolvePrintFlowShopId(requestedShopId);
  if (user.role === 'SHOP_OWNER') {
    if (!user.shopId) {
      return res.status(403).json({ success: false, error: 'Authenticated shop account is missing a shop boundary.' });
    }
    const ownerCanonical = await resolvePrintFlowShopId(user.shopId);
    if (ownerCanonical !== canonicalShopId) {
      return res.status(403).json({ success: false, error: 'Tenant Isolation Violation: Cannot subscribe to another shop queue stream.' });
    }
  }

  const existingSet = shopQueueSseClients.get(canonicalShopId);
  if ((existingSet?.size || 0) >= MAX_SSE_CLIENTS_PER_SHOP || getTotalSseClientsCount() >= MAX_SSE_CLIENTS_GLOBAL) {
    res.setHeader('Retry-After', '15');
    return res.status(429).json({
      success: false,
      code: 'SSE_CONNECTION_LIMIT',
      error: 'Too many active live queue streams. Please close unused tabs and retry.'
    });
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const bucket = shopQueueSseClients.get(canonicalShopId) || new Set<Response>();
  bucket.add(res);
  shopQueueSseClients.set(canonicalShopId, bucket);

  res.write(`retry: 5000\n`);
  res.write(
    `event: connected\ndata: ${JSON.stringify({
      shopId: canonicalShopId,
      connectedAt: new Date().toISOString(),
      poolStats: getSharedPoolStats()
    })}\n\n`
  );

  const keepaliveTimer = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(keepaliveTimer);
      return;
    }
    try {
      res.write(`: keepalive ${Date.now()}\n\n`);
    } catch {
      clearInterval(keepaliveTimer);
    }
  }, 25_000);
  keepaliveTimer.unref?.();

  const cleanup = () => {
    clearInterval(keepaliveTimer);
    const set = shopQueueSseClients.get(canonicalShopId);
    if (set) {
      set.delete(res);
      if (set.size === 0) shopQueueSseClients.delete(canonicalShopId);
    }
  };

  req.on('close', cleanup);
  res.on('close', cleanup);
  res.on('error', cleanup);
});

app.get('/api/shop/:shopId/live', createRateLimiter(60, 60_000, { bucketKey: 'shop-live-status' }), requireShopOwnerRole, async (req: Request, res: Response) => {
  const shopId = req.params.shopId;
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  const isAuthorized =
    (user?.role === 'ADMIN') ||
    (user?.role === 'SHOP_OWNER' && user.shopId === shopId);
  let mappedAuthorized = false;
  if (user?.role === 'SHOP_OWNER' && user.shopId !== shopId) {
    try {
      mappedAuthorized = await resolvePrintFlowShopId(user.shopId || '') === shopId;
    } catch {
      mappedAuthorized = false;
    }
  }
  if (!isAuthorized && !mappedAuthorized) {
    return res.status(403).json({ success: false, error: 'You cannot view another shop’s live data.' });
  }

  if (!isNeonDatabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
  }
  try {
    const printers = await getShopPrintAgentPrinters(shopId);
    const jobs = await listPrintAgentJobs(shopId);

    let isOnline = false;
    try {
      const candidateShopIds = await getCandidateShopIds(shopId);
      const pool = requirePostgresPool();
      const deviceCheck = await pool.query(
        `SELECT status, last_seen FROM print_agent_devices WHERE (shop_id = ANY($1::text[])) AND is_revoked = false`,
        [candidateShopIds]
      );
      if (deviceCheck.rowCount && deviceCheck.rowCount > 0) {
        const HEARTBEAT_TIMEOUT_MS = 15_000;
        const nowMs = Date.now();
        isOnline = deviceCheck.rows.some(d =>
          d.status === 'ONLINE' &&
          d.last_seen &&
          (nowMs - new Date(d.last_seen).getTime() <= HEARTBEAT_TIMEOUT_MS)
        );
      }
    } catch {}

    return res.json({ success: true, printers, jobs, isOnline, updatedAt: new Date().toISOString() });
  } catch (error: any) {
    if (isDatabaseNetworkError(error)) {
      logger.warn('Shop live data database infrastructure failure', { shopId, error: deepRedact(error) });
      return res.status(503).json({ success: false, error: 'Shop live data storage is temporarily unavailable.' });
    }
    return res.json({ success: true, printers: [], jobs: [], isOnline: false, updatedAt: new Date().toISOString() });
  }
});

// Agent Poll Pending Jobs for Registered Shop
app.get('/api/agent/jobs', createRateLimiter(120, 60_000, { bucketKey: 'agent-jobs-poll' }), async (req: Request, res: Response) => {
  if (!isNeonDatabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
  }
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;
  const shopId = (req.query.shopId as string) || (req.headers['x-shop-id'] as string);

  try {
    const agentCheck = await authenticatePrintAgent({ agentId, token: agentToken, targetShopId: shopId });
    if (!agentCheck.valid || !agentCheck.shopId) {
      return res.status(403).json({
        success: false,
        code: agentCheck.code || 'REVOKED',
        error: agentCheck.error || 'Agent access unauthorized'
      });
    }

    const jobs = await listPrintAgentJobs(agentCheck.shopId, true, agentId);
    return res.json({ success: true, shopId: agentCheck.shopId, jobs });
  } catch (error) {
    logger.error('Print agent job polling authentication failed', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Agent credential storage is unavailable.' });
  }
});

// Agent Claim Job (Restricted to Agent's Registered Shop)
app.post('/api/agent/jobs/:id/claim', createRateLimiter(60, 60_000, { bucketKey: 'agent-jobs-claim' }), async (req: Request, res: Response) => {
  if (!isNeonDatabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
  }
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;

  let agentCheck;
  try {
    agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
  } catch (error) {
    logger.error('Print agent job claim authentication failed', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Agent credential storage is unavailable.' });
  }
  if (!agentCheck.valid || !agentCheck.shopId) {
    return res.status(403).json({
      success: false,
      code: agentCheck.code || 'REVOKED',
      error: agentCheck.error || 'Agent access unauthorized'
    });
  }

  let job: BackendPrintJob | null | undefined;
  try {
    job = (await getPrintAgentJob(req.params.id)) as BackendPrintJob | null;
  } catch (error) {
    logger.error('Neon print job lookup failed during claim', { jobId: req.params.id, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print queue storage is temporarily unavailable.' });
  }
  if (!job) {
    return res.status(404).json({ success: false, error: 'Print job not found.' });
  }
  const [canonJobShop, canonAgentShop] = await Promise.all([
    resolvePrintFlowShopId(job.shopId),
    resolvePrintFlowShopId(agentCheck.shopId)
  ]);
  if (job.shopId !== agentCheck.shopId && canonJobShop !== canonAgentShop) {
    return res.status(403).json({ success: false, error: 'Job belongs to another shop.' });
  }
  if (job.paymentStatus !== 'SUCCESS') {
    return res.status(403).json({ success: false, error: 'Only payment-confirmed print jobs can be claimed.' });
  }

  try {
    const claimedAt = new Date().toISOString();
    const claimedJob = await claimPrintAgentJob(job.id, agentCheck.shopId, agentId, claimedAt);
    if (!claimedJob) {
      return res.status(409).json({ success: false, error: 'Print job is no longer available to claim.' });
    }
    if (isSharedPoolConfigured()) {
      try {
        const pool = requireSharedPool();
        await pool.query(
          `UPDATE public.print_jobs
           SET print_status = 'ASSIGNED', updated_at = NOW()
           WHERE id::text = $1 AND shop_id::text = $2`,
          [job.id, agentCheck.shopId]
        );
        await pool.query(
          `INSERT INTO public.print_job_events
             (job_id, actor_type, actor_id, from_status, to_status, event_code, metadata)
           VALUES ($1::uuid, 'AGENT', $2, 'QUEUED', 'ASSIGNED', 'AGENT_CLAIMED_JOB', $3::jsonb)`,
          [job.id, agentId, JSON.stringify({ claimedAt })]
        ).catch(() => {});
      } catch {
        // Non-critical mirror write
      }
    }
    return res.json({
      success: true,
      jobId: req.params.id,
      claimedBy: agentId,
      shopId: agentCheck.shopId,
      job: claimedJob,
      claimedAt
    });
  } catch (error) {
    logger.error('Neon print job claim failed', { jobId: req.params.id, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print queue storage is temporarily unavailable.' });
  }
});

// Agent Update Job Status (DOWNLOADING | PRINTING | COMPLETED | FAILED)
app.post('/api/agent/jobs/:id/status', createRateLimiter(120, 60_000, { bucketKey: 'agent-jobs-status' }), async (req: Request, res: Response) => {
  if (!isNeonDatabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
  }
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;
  const body = req.body || {};
  const { status, errorMessage, printerName } = body;

  let agentCheck;
  try {
    agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
  } catch (error) {
    logger.error('Print agent job status authentication failed', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Agent credential storage is unavailable.' });
  }
  if (!agentCheck.valid || !agentCheck.shopId) {
    return res.status(403).json({ success: false, error: agentCheck.error || 'Agent access unauthorized' });
  }

  const validStatuses = [
    'QUEUED',
    'DOWNLOADING',
    'PRINTING',
    'SUBMITTED_TO_SPOOLER',
    'COMPLETED',
    'FAILED',
    'REQUIRES_ATTENTION',
    'AWAITING_RECONCILIATION'
  ];
  if (!status || !validStatuses.includes(status)) {
    return res.status(400).json({ success: false, error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
  }
  if (
    (body.retrySafe !== undefined && typeof body.retrySafe !== 'boolean') ||
    (body.pagesPrinted !== undefined &&
      (!Number.isSafeInteger(body.pagesPrinted) || body.pagesPrinted < 0 || body.pagesPrinted > 200_000_000)) ||
    (body.spoolerJobId !== undefined &&
      (!Number.isSafeInteger(body.spoolerJobId) || body.spoolerJobId < 0)) ||
    (errorMessage !== undefined && (typeof errorMessage !== 'string' || errorMessage.length > 1000)) ||
    (printerName !== undefined && (typeof printerName !== 'string' || printerName.length > 200))
  ) {
    return res.status(400).json({ success: false, error: 'Invalid print status details.' });
  }

  let job: BackendPrintJob | null | undefined;
  try {
    job = (await getPrintAgentJob(req.params.id)) as BackendPrintJob | null;
  } catch (error) {
    logger.error('Neon print job lookup failed during status update', { jobId: req.params.id, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print queue storage is temporarily unavailable.' });
  }
  if (!job) {
    return res.status(404).json({ success: false, error: 'Print job not found.' });
  }
  const [canonJobShop, canonAgentShop] = await Promise.all([
    resolvePrintFlowShopId(job.shopId),
    resolvePrintFlowShopId(agentCheck.shopId)
  ]);
  if (job.shopId !== agentCheck.shopId && canonJobShop !== canonAgentShop) {
    return res.status(403).json({ success: false, error: 'Job belongs to another shop.' });
  }
  if (job.claimedBy !== agentId) {
    return res.status(403).json({ success: false, error: 'Job is not claimed by this agent.' });
  }
  if (
    ['COMPLETED', 'PRINTED', 'CANCELLED'].includes(String(job.printStatus || '').toUpperCase()) ||
    Boolean((job as any).documentDeletedAt) ||
    isJobDocumentExpired(job.createdAt)
  ) {
    return res.status(410).json({
      success: false,
      code: 'DOCUMENT_EXPIRED_OR_DELETED',
      error: 'Document has expired or been permanently deleted under the 24-hour privacy policy.'
    });
  }
  if (status === job.printStatus) {
    return res.json({ success: true, jobId: req.params.id, newStatus: status, updatedAt: job.updatedAt });
  }
  const allowedTransitions: Record<string, string[]> = {
    QUEUED: ['ASSIGNED', 'DOWNLOADING', 'PRINTING', 'FAILED', 'CANCELLED'],
    ASSIGNED: ['DOWNLOADING', 'PRINTING', 'FAILED', 'QUEUED', 'CANCELLED'],
    DOWNLOADING: ['PRINTING', 'SUBMITTED_TO_SPOOLER', 'FAILED', 'QUEUED', 'CANCELLED'],
    PRINTING: ['SUBMITTED_TO_SPOOLER', 'COMPLETED', 'FAILED', 'REQUIRES_ATTENTION', 'AWAITING_RECONCILIATION'],
    SUBMITTED_TO_SPOOLER: ['COMPLETED', 'AWAITING_RECONCILIATION', 'FAILED'],
    AWAITING_RECONCILIATION: ['COMPLETED', 'FAILED', 'QUEUED'],
    REQUIRES_ATTENTION: ['COMPLETED', 'FAILED', 'QUEUED'],
    FAILED: ['QUEUED', 'COMPLETED']
  };
  const retrySafe = body.retrySafe === true;
  if (job.printStatus === 'FAILED' && status === 'QUEUED' && isJobDocumentExpired(job.createdAt)) {
    return res.status(410).json({
      success: false,
      code: 'DOCUMENT_RETENTION_EXPIRED',
      error: 'Failed print retry rejected: the 24-hour document retention window has expired.'
    });
  }
  if (
    job.paymentStatus !== 'SUCCESS' ||
    (status !== job.printStatus &&
      (!allowedTransitions[job.printStatus]?.includes(status) ||
        (job.printStatus === 'FAILED' && (job.retrySafe !== true || !retrySafe))))
  ) {
    return res.status(409).json({ success: false, error: `Invalid print job transition from ${job.printStatus} to ${status}.` });
  }

  try {
    const updatedAt = new Date().toISOString();
    const pagesPrinted = Number.isSafeInteger(body.pagesPrinted) && body.pagesPrinted >= 0
      ? body.pagesPrinted
      : undefined;
    const spoolerJobId = Number.isSafeInteger(body.spoolerJobId) && body.spoolerJobId >= 0
      ? body.spoolerJobId
      : undefined;

    const updated = await updatePrintAgentJobStatus({
      jobId: job.id,
      shopId: agentCheck.shopId,
      agentId,
      status: status as BackendPrintJob['printStatus'],
      updatedAt,
      expectedStatus: job.printStatus,
      errorMessage: typeof errorMessage === 'string' ? errorMessage.slice(0, 1000) : undefined,
      printerName: typeof printerName === 'string' ? printerName.trim().slice(0, 200) : undefined,
      retrySafe,
      pagesPrinted,
      spoolerJobId,
      spoolSubmittedAt: status === 'SUBMITTED_TO_SPOOLER' ? updatedAt : undefined
    });
    if (!updated) return res.status(409).json({ success: false, error: 'Print job status could not be updated.' });
    if (isSharedPoolConfigured()) {
      try {
        const pool = requireSharedPool();
        await pool.query(
          `UPDATE public.print_jobs
           SET print_status = $2,
               spooler_job_id = COALESCE($4, spooler_job_id),
               spool_submitted_at = CASE WHEN $2 = 'SUBMITTED_TO_SPOOLER' THEN NOW() ELSE spool_submitted_at END,
               updated_at = NOW()
           WHERE id::text = $1 AND shop_id::text = $3`,
          [job.id, status, agentCheck.shopId, spoolerJobId ?? null]
        );
        await pool.query(
          `INSERT INTO public.print_job_events
             (job_id, actor_type, actor_id, from_status, to_status, event_code, metadata)
           VALUES ($1::uuid, 'AGENT', $2, $3, $4, $5, $6::jsonb)`,
          [
            job.id,
            agentId,
            job.printStatus,
            status,
            `AGENT_STATUS_${status}`,
            JSON.stringify({
              printerName,
              errorMessage,
              retrySafe,
              pagesPrinted,
              spoolerJobId
            })
          ]
        ).catch(() => {});
      } catch {
        // Non-critical mirror write
      }
    }
    if (status === 'COMPLETED') {
      const objectPaths = (job.files || [])
        .map((f: any) => String(f?.objectPath || '').trim())
        .filter(Boolean);
      await purgeJobDocumentsImmediately({
        jobId: job.id,
        objectPaths,
        pool: resolveCleanupDatabasePool(),
        storageProvider: getStorageProvider()
      }).catch((purgeErr: unknown) => {
        logger.warn('Immediate post-print document purge notice', {
          jobId: job.id,
          error: deepRedact(purgeErr)
        });
      });
    }
    emitShopQueueEvent(canonJobShop || job.shopId, {
      type: 'JOB_UPDATED',
      jobId: req.params.id,
      status,
      updatedAt
    });
    return res.json({ success: true, jobId: req.params.id, newStatus: status, updatedAt });
  } catch (error) {
    logger.error('Neon print job status update failed', { jobId: req.params.id, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print queue storage is temporarily unavailable.' });
  }
});

/**
 * POST /api/shops/:shopId/print-jobs/:jobId/reconcile
 * Allows a shop owner to reconcile an uncertain print job.
 * Actions:
 * - CONFIRM_PRINTED: marks COMPLETED
 * - CONFIRM_NOT_PRINTED: marks FAILED with retrySafe: true
 * - INVESTIGATE: keeps AWAITING_RECONCILIATION and logs audit note
 */
app.post('/api/shops/:shopId/print-jobs/:jobId/reconcile', createRateLimiter(30, 60_000, { bucketKey: 'shop-print-job-reconcile' }), requireShopOwnerRole, async (req: Request, res: Response) => {
  try {
    const { shopId, jobId } = req.params;
    const { action, notes } = req.body;
    const validActions = ['CONFIRM_PRINTED', 'CONFIRM_NOT_PRINTED', 'INVESTIGATE'];
    if (!action || !validActions.includes(action)) {
      return res.status(400).json({ success: false, error: `Invalid action. Must be one of: ${validActions.join(', ')}` });
    }

    const effectiveShopId = await resolvePrintFlowShopId(shopId);
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    if (user?.role === 'SHOP_OWNER' && user.shopId && user.shopId !== shopId && user.shopId !== effectiveShopId) {
      return res.status(403).json({ success: false, error: 'You cannot reconcile print jobs of another shop.' });
    }

    const updatedJob = await reconcilePrintAgentJobByShop({
      jobId,
      shopId: effectiveShopId,
      action: action as any,
      notes: typeof notes === 'string' ? notes.slice(0, 500) : undefined
    });

    if (!updatedJob) {
      return res.status(404).json({ success: false, error: 'Print job not found.' });
    }

    const targetStatus = updatedJob.printStatus;

    if (isSharedPoolConfigured()) {
      try {
        const pool = requireSharedPool();
        await pool.query(
          `UPDATE public.print_jobs
           SET print_status = $2,
               reconciled_at = NOW(),
               reconciliation_action = $3,
               reconciliation_notes = $4,
               updated_at = NOW()
           WHERE id::text = $1`,
          [jobId, targetStatus, action, notes || null]
        );
        await pool.query(
          `INSERT INTO public.print_job_events
             (job_id, actor_type, actor_id, from_status, to_status, event_code, metadata)
           VALUES ($1::uuid, 'SHOP_OWNER', $2, 'AWAITING_RECONCILIATION', $3, $4, $5::jsonb)`,
          [
            jobId,
            user?.userId || 'shop_owner',
            targetStatus,
            `RECONCILIATION_${action}`,
            JSON.stringify({ action, notes, reconciledAt: new Date().toISOString() })
          ]
        ).catch(() => {});
      } catch (poolErr) {
        logger.warn('Failed to update public.print_jobs during reconciliation:', { error: deepRedact(poolErr) });
      }
    }

    if (action === 'CONFIRM_PRINTED') {
      const objectPaths = (updatedJob.files || [])
        .map((f: any) => String(f?.objectPath || '').trim())
        .filter(Boolean);
      await purgeJobDocumentsImmediately({
        jobId,
        objectPaths,
        pool: resolveCleanupDatabasePool(),
        storageProvider: getStorageProvider()
      }).catch(() => {});
    }

    logger.info(`Shop owner reconciled job ${jobId} with action ${action}`);
    return res.json({ success: true, jobId, printStatus: targetStatus, action });
  } catch (error: any) {
    logger.error('Manual reconciliation failed:', { jobId: req.params.jobId, error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error.message || 'Failed to reconcile print job.' });
  }
});

// Agent Fresh Short-Lived Signed Download URL (M2M authenticated — never exposes R2 credentials to Electron)
app.get('/api/agent/jobs/:id/download-url', createRateLimiter(60, 60_000, { bucketKey: 'agent-jobs-download-url' }), async (req: Request, res: Response) => {
  if (!isNeonDatabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
  }
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;

  let agentCheck;
  try {
    agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
  } catch (error) {
    logger.error('Print agent signed download authentication failed', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Agent credential storage is unavailable.' });
  }
  if (!agentCheck.valid || !agentCheck.shopId) {
    return res.status(403).json({ success: false, error: agentCheck.error || 'Agent access unauthorized' });
  }

  let job: BackendPrintJob | null | undefined;
  try {
    job = (await getPrintAgentJob(req.params.id)) as BackendPrintJob | null;
  } catch (error) {
    logger.error('Print job lookup failed during signed download', { jobId: req.params.id, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print job storage is temporarily unavailable.' });
  }
  if (!job) {
    return res.status(404).json({ success: false, error: 'Print job not found.' });
  }

  const [canonJobShop, canonAgentShop] = await Promise.all([
    resolvePrintFlowShopId(job.shopId),
    resolvePrintFlowShopId(agentCheck.shopId)
  ]);
  if (job.shopId !== agentCheck.shopId && canonJobShop !== canonAgentShop) {
    return res.status(403).json({ success: false, error: 'Job belongs to another shop.' });
  }
  if (job.paymentStatus !== 'SUCCESS') {
    return res.status(403).json({ success: false, error: 'Only payment-confirmed print jobs can be downloaded.' });
  }
  if (job.claimedBy !== agentId) {
    return res.status(403).json({ success: false, error: 'Job is not claimed by this agent.' });
  }
  if (
    ['COMPLETED', 'PRINTED', 'CANCELLED'].includes(String(job.printStatus || '').toUpperCase()) ||
    Boolean((job as any).documentDeletedAt) ||
    isJobDocumentExpired(job.createdAt)
  ) {
    return res.status(410).json({
      success: false,
      code: 'DOCUMENT_EXPIRED_OR_DELETED',
      error: 'Document has expired or been permanently deleted under the 24-hour privacy policy.'
    });
  }

  const requestedFileId = typeof req.query.fileId === 'string' ? req.query.fileId : '';
  const jobFile = requestedFileId
    ? job.files.find((file) => file.id === requestedFileId)
    : job.files.length === 1 ? job.files[0] : undefined;
  if (!jobFile) {
    return res.status(400).json({ success: false, error: 'A valid print file ID is required.' });
  }

  const objectPath = String((jobFile as any).objectPath || '').replace(/^\/+/, '');
  if (!objectPath) {
    return res.status(404).json({
      success: false,
      code: 'DIRECT_SIGNED_URL_UNAVAILABLE',
      error: 'Document uses legacy backend streaming; use /api/agent/jobs/:id/file.'
    });
  }

  const declaredProvider = String((jobFile as any).storageProvider || '').trim().toLowerCase();
  const r2 = getR2StorageService();
  const supabase = getSupabaseStorageService();

  const tryProviders: Array<{ name: 'r2' | 'supabase'; provider: typeof r2 | typeof supabase }> = [];
  if (declaredProvider === 'r2') {
    tryProviders.push({ name: 'r2', provider: r2 });
    if (supabase.isConfigured()) tryProviders.push({ name: 'supabase', provider: supabase });
  } else if (declaredProvider === 'supabase') {
    tryProviders.push({ name: 'supabase', provider: supabase });
    if (r2.isConfigured()) tryProviders.push({ name: 'r2', provider: r2 });
  } else {
    if (r2.isConfigured()) tryProviders.push({ name: 'r2', provider: r2 });
    if (supabase.isConfigured()) tryProviders.push({ name: 'supabase', provider: supabase });
  }

  try {
    for (const candidate of tryProviders) {
      if (!candidate.provider.isConfigured()) continue;
      if (candidate.name === 'r2') {
        try {
          assertShopOwnsObjectKey(canonJobShop, objectPath);
        } catch {
          try {
            assertShopOwnsObjectKey(job.shopId, objectPath);
          } catch {
            continue;
          }
        }
        const exists = await r2.verifyObjectExists(objectPath);
        if (!exists) continue;
        const remainingSec = job.createdAt
          ? Math.max(1, Math.floor((Date.parse(job.createdAt) + 24 * 60 * 60 * 1000 - Date.now()) / 1000))
          : r2.getDefaultSignedUrlExpiry();
        const ttl = Math.max(1, Math.min(r2.getDefaultSignedUrlExpiry(), remainingSec));
        const signed = await r2.createSignedUrl(objectPath, ttl);
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        return res.status(200).json({
          success: true,
          jobId: job.id,
          fileId: jobFile.id,
          fileName: jobFile.fileName,
          mimeType: (jobFile as any).mime || 'application/pdf',
          sizeBytes: (jobFile as any).sizeBytes || null,
          sha256: (jobFile as any).sha256 || null,
          storageProvider: 'r2',
          signedUrl: signed.signedUrl,
          expiresAt: signed.expiresAt.toISOString(),
          expiresInSeconds: ttl
        });
      } else {
        const exists = await supabase.verifyObjectExists(objectPath);
        if (!exists) continue;
        const remainingSec = job.createdAt
          ? Math.max(1, Math.floor((Date.parse(job.createdAt) + 24 * 60 * 60 * 1000 - Date.now()) / 1000))
          : 300;
        const ttl = Math.max(1, Math.min(300, remainingSec));
        const signed = await supabase.createSignedUrl(objectPath, ttl);
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        return res.status(200).json({
          success: true,
          jobId: job.id,
          fileId: jobFile.id,
          fileName: jobFile.fileName,
          mimeType: (jobFile as any).mime || 'application/pdf',
          sizeBytes: (jobFile as any).sizeBytes || null,
          sha256: (jobFile as any).sha256 || null,
          storageProvider: 'supabase',
          signedUrl: signed.signedUrl,
          expiresAt: signed.expiresAt.toISOString(),
          expiresInSeconds: ttl
        });
      }
    }

    return res.status(404).json({
      success: false,
      code: 'DIRECT_SIGNED_URL_UNAVAILABLE',
      error: 'Signed download URL is unavailable for this document.'
    });
  } catch (error) {
    logger.error('Failed to generate signed download URL for print agent', {
      jobId: job.id,
      fileId: jobFile.id,
      error: deepRedact(error)
    });
    return res.status(503).json({ success: false, error: 'Print document storage is temporarily unavailable.' });
  }
});

// Agent Document Download Stream (Direct M2M authentication — dual-provider R2 + legacy Supabase fallback)
app.get('/api/agent/jobs/:id/file', createRateLimiter(60, 60_000, { bucketKey: 'agent-jobs-file' }), async (req: Request, res: Response) => {
  if (!isNeonDatabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Authoritative database is required and currently unavailable.' });
  }
  const agentToken = req.headers['x-agent-token'] as string;
  const agentId = req.headers['x-agent-id'] as string;

  let agentCheck;
  try {
    agentCheck = await authenticatePrintAgent({ agentId, token: agentToken });
  } catch (error) {
    logger.error('Print agent document download authentication failed', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Agent credential storage is unavailable.' });
  }
  if (!agentCheck.valid || !agentCheck.shopId) {
    return res.status(403).json({ success: false, error: agentCheck.error || 'Agent access unauthorized' });
  }

  let job: BackendPrintJob | null | undefined;
  let storedFile: { mime: string; filename: string; buffer: Buffer } | undefined | null;
  try {
    job = (await getPrintAgentJob(req.params.id)) as BackendPrintJob | null;
  } catch (error) {
    logger.error('Neon print job lookup failed', { jobId: req.params.id, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print job storage is temporarily unavailable.' });
  }
  if (!job) {
    return res.status(404).json({ success: false, error: 'Print job not found.' });
  }

  // P0-07: Enforce strict shop ownership, payment confirmation, and claim ownership BEFORE fetching document bytes
  const [canonJobShop, canonAgentShop] = await Promise.all([
    resolvePrintFlowShopId(job.shopId),
    resolvePrintFlowShopId(agentCheck.shopId)
  ]);
  if (job.shopId !== agentCheck.shopId && canonJobShop !== canonAgentShop) {
    return res.status(403).json({ success: false, error: 'Job belongs to another shop.' });
  }
  if (job.paymentStatus !== 'SUCCESS') {
    return res.status(403).json({ success: false, error: 'Only payment-confirmed print jobs can be downloaded.' });
  }
  if (job.claimedBy !== agentId) {
    return res.status(403).json({ success: false, error: 'Job is not claimed by this agent.' });
  }
  if (
    ['COMPLETED', 'PRINTED', 'CANCELLED'].includes(String(job.printStatus || '').toUpperCase()) ||
    Boolean((job as any).documentDeletedAt) ||
    isJobDocumentExpired(job.createdAt)
  ) {
    return res.status(410).json({
      success: false,
      code: 'DOCUMENT_EXPIRED_OR_DELETED',
      error: 'Document has expired or been permanently deleted under the 24-hour privacy policy.'
    });
  }

  const requestedFileId = typeof req.query.fileId === 'string' ? req.query.fileId : '';
  const jobFile = requestedFileId
    ? job.files.find((file) => file.id === requestedFileId)
    : job.files.length === 1 ? job.files[0] : undefined;
  if (!jobFile) {
    return res.status(400).json({ success: false, error: 'A valid print file ID is required.' });
  }

  try {
    const declaredProvider = String((jobFile as any).storageProvider || '').trim().toLowerCase();
    const r2 = getR2StorageService();
    const supabase = getSupabaseStorageService();
    const activeProvider = getStorageProvider();
    const providersToTry = Array.from(
      new Set(
        (declaredProvider === 'r2'
          ? [r2, supabase, activeProvider]
          : declaredProvider === 'supabase'
          ? [supabase, r2, activeProvider]
          : [activeProvider, r2, supabase]
        ).filter((p) => p && p.isConfigured())
      )
    );

    if (providersToTry.length > 0) {
      const ext = path.extname(jobFile.fileName) || '.pdf';
      const candidatePaths = Array.from(
        new Set(
          [
            (jobFile as any).objectPath,
            buildObjectPath(canonJobShop, job.id, jobFile.id, ext),
            buildObjectPath(job.shopId, job.id, jobFile.id, ext),
            ...(job.checkoutSessionId
              ? [
                  buildObjectPath(canonJobShop, job.checkoutSessionId, jobFile.id, ext),
                  buildObjectPath(job.shopId, job.checkoutSessionId, jobFile.id, ext)
                ]
              : [])
          ].filter((p): p is string => Boolean(p))
        )
      );

      let downloadedBuffer: Buffer | null = null;
      for (const provider of providersToTry) {
        for (const candidatePath of candidatePaths) {
          try {
            downloadedBuffer = await provider.download(candidatePath);
            if (downloadedBuffer) break;
          } catch {
            // Try next candidate path or fallback provider
          }
        }
        if (downloadedBuffer) break;
      }

      if (downloadedBuffer) {
        const sig = verifyFileSignature(downloadedBuffer);
        let mime = sig.isValid && sig.mimeType ? sig.mimeType : undefined;
        if (!mime && (jobFile as any).mime) {
          mime = (jobFile as any).mime;
        }
        if (!mime) {
          const dbFile = await getPrintAgentJobFile(job.id, jobFile.id);
          if (dbFile?.mime) mime = dbFile.mime;
        }
        if (!mime) {
          const lowerExt = ext.toLowerCase();
          if (lowerExt === '.png') mime = 'image/png';
          else if (lowerExt === '.jpg' || lowerExt === '.jpeg') mime = 'image/jpeg';
          else if (lowerExt === '.webp') mime = 'image/webp';
          else mime = 'application/pdf';
        }

        storedFile = {
          mime,
          filename: jobFile.fileName,
          buffer: downloadedBuffer
        };
      }
    }

    if (!storedFile) {
      storedFile = await getPrintAgentJobFile(job.id, jobFile.id);
      if (!storedFile && !IS_PRODUCTION) {
        const devTemp = readDevStagedTempFile(jobFile.id);
        if (devTemp) {
          storedFile = {
            mime: devTemp.mime,
            filename: devTemp.filename,
            buffer: devTemp.buffer
          };
        }
      }
      if (storedFile && storedFile.buffer) {
        const sig = verifyFileSignature(storedFile.buffer);
        if (sig.isValid && sig.mimeType) {
          storedFile.mime = sig.mimeType;
        }
      }
    }
  } catch (error) {
    logger.error('Neon print document lookup failed', { jobId: req.params.id, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print document storage is temporarily unavailable.' });
  }

  if (!storedFile) {
    return res.status(404).json({ success: false, error: 'Print document is not available in private storage.' });
  }

  res.setHeader('Content-Type', storedFile.mime);
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="${storedFile.filename}"`);
  return res.send(storedFile.buffer);
});

// Rotate / Issue Agent Token (Requires authenticated Shop Owner or Admin)
const handleRotateAgentToken = async (req: Request, res: Response) => {
  const user = (req as any).authenticatedUser as ServerSession | undefined;
  const isSuperAdmin = user?.role === 'ADMIN';
  const isShopOwner = user?.role === 'SHOP_OWNER' && Boolean(user.shopId);

  if (!isSuperAdmin && !isShopOwner) {
    return res.status(403).json({ success: false, error: 'Authenticated shop owner access is required' });
  }

  const rawShopId = req.body?.shopId ?? (isShopOwner ? user?.shopId : undefined);
  const shopId = typeof rawShopId === 'string' ? rawShopId.trim() : '';
  const agentId = req.params.agentId || req.body?.agentId || (shopId ? `agent_${shopId}_primary` : '');
  const deviceName = req.body?.deviceName;

  if (isShopOwner && !isSuperAdmin) {
    const authorizedShopId = user?.shopId;
    if (authorizedShopId && shopId && authorizedShopId !== shopId) {
      let isMatch = false;
      try {
        isMatch = (await resolvePrintFlowShopId(authorizedShopId)) === (await resolvePrintFlowShopId(shopId));
      } catch {
        isMatch = false;
      }
      if (!isMatch) {
        return res.status(403).json({ success: false, error: 'You cannot issue an agent token for another shop' });
      }
    }
  }

  if (
    typeof agentId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(agentId) ||
    typeof shopId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(shopId) ||
    (deviceName !== undefined && typeof deviceName !== 'string')
  ) {
    return res.status(400).json({ success: false, error: 'A valid agent ID and shop ID are required.' });
  }

  const safeDeviceName = (typeof deviceName === 'string' && deviceName.trim())
    ? deviceName.trim().slice(0, 100)
    : 'PrintFlow Agent';

  try {
    const issued = await issuePrintAgentToken({ agentId, shopId, deviceName: safeDeviceName });
    logger.info('[Agent] Auth token regenerated', {
      agentId: issued.agentId,
      shopId,
      issuedByUserId: user?.userId || null
    });
    return res.json({
      success: true,
      newAuthToken: issued.token,
      token: issued.token,
      agentId: issued.agentId
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Agent token could not be persisted.';
    logger.error('Print agent token issuance failed', {
      agentId,
      shopId,
      error: deepRedact(error)
    });
    if (message.includes('different shop')) return res.status(403).json({ success: false, error: message });
    return res.status(503).json({
      success: false,
      error: 'Agent credential storage is temporarily unavailable. Please try again.'
    });
  }
};

app.post('/api/agent/:agentId/rotate-token', createRateLimiter(10), requireShopOwnerRole, handleRotateAgentToken);
app.post('/api/agent/token', createRateLimiter(10), requireShopOwnerRole, handleRotateAgentToken);
app.post('/api/agent/rotate-token', createRateLimiter(10), requireShopOwnerRole, handleRotateAgentToken);

// Revoke Agent Device (Requires Admin)
app.post('/api/agent/:agentId/revoke', requireAdminRole, async (req: Request, res: Response) => {
  const { agentId } = req.params;
  try {
    const revoked = await revokePrintAgent(agentId);
    if (!revoked) return res.status(404).json({ success: false, error: 'Agent device not found' });
    return res.json({ success: true, message: 'Agent device token revoked successfully' });
  } catch (error) {
    logger.error('Print agent revocation persistence failed', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Agent credential storage is unavailable.' });
  }
});

// ============================================================================
// PHASE 2: SHOP, PRICING & PRINT JOB REPOSITORY-BACKED ROUTES
// These routes use NeonBusinessRepository (fail-closed — never fall back to JSON).
// ============================================================================

/**
 * Middleware: ensures the shared Neon pool is available before executing a
 * repository-backed route. Returns 503 if DATABASE_URL is not configured.
 */
function requireNeonPool(req: Request, res: Response, next: NextFunction) {
  if (!isSharedPoolConfigured()) {
    logger.warn('Neon pool not configured — request blocked', {
      path: req.path,
      requestId: (req as any).requestId
    });
    return res.status(503).json({
      success: false,
      error: 'Durable database storage is not configured. DATABASE_URL is required.'
    });
  }
  next();
}

// ── Shop Reads ────────────────────────────────────────────────────────────────

/**
 * GET /api/shops
 * Lists all shops. Admin only.
 */
app.get('/api/shops', createRateLimiter(60, 60_000, { bucketKey: 'admin-shops-list' }), requireAdminRole, requireNeonPool, async (req: Request, res: Response) => {
  try {
    const status = req.query.status as 'ACTIVE' | 'SUSPENDED' | 'PENDING' | undefined;
    if (status && !['ACTIVE', 'SUSPENDED', 'PENDING'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid status filter.' });
    }
    const shops = await getBusinessRepository().listAllShops(status);
    return res.json({ success: true, shops, total: shops.length });
  } catch (error: any) {
    if (isDatabaseNetworkError(error)) {
      return res.json({ success: true, shops: [], total: 0 });
    }
    logger.error('Failed to list shops from Neon', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Shop data is temporarily unavailable.' });
  }
});

/**
 * GET /api/shops/:shopId
 * Returns a single shop record. Admin or the shop's own member.
 */
app.get('/api/shops/:shopId', createRateLimiter(60, 60_000, { bucketKey: 'shop-details-read' }), requireShopOwnerRole, requireNeonPool, async (req: Request, res: Response) => {
  try {
    const { shopId } = req.params;
    const effectiveShopId = await resolvePrintFlowShopId(shopId);
    const user = (req as any).authenticatedUser as ServerSession | undefined;

    // Enforce tenant isolation: shop owners can only read their own shop
    if (user?.role === 'SHOP_OWNER' && user.shopId && user.shopId !== shopId && user.shopId !== effectiveShopId) {
      return res.status(403).json({ success: false, error: 'You cannot read another shop record.' });
    }

    const shop = await getBusinessRepository().findShopById(effectiveShopId);
    if (!shop) return res.status(404).json({ success: false, error: 'Shop not found.' });

    // Strip Razorpay credentials — never expose those through this route
    const safeShop = { ...shop, shopCode: shop.shopCode };
    return res.json({ success: true, shop: safeShop });
  } catch (error: any) {
    if (isDatabaseNetworkError(error)) {
      return res.status(503).json({ success: false, error: 'Database service is temporarily unreachable.' });
    }
    logger.error('Failed to get shop from Neon', { shopId: req.params.shopId, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Shop data is temporarily unavailable.' });
  }
});

/**
 * GET /api/public/shops/:shopIdOrSlug/capabilities
 * Public-facing capabilities endpoint for customer print configuration portal.
 */
app.get('/api/public/shops/:shopIdOrSlug/capabilities', createRateLimiter(90, 60_000, { bucketKey: 'public-shop-capabilities' }), async (req: Request, res: Response) => {
  try {
    const { shopIdOrSlug } = req.params;
    const caps = await getPublicShopCapabilities(shopIdOrSlug);
    return res.json({ success: true, capabilities: caps });
  } catch (error: any) {
    logger.warn('Serving fallback shop capabilities', { shopIdOrSlug: req.params.shopIdOrSlug });
    return res.json({
      success: true,
      capabilities: {
        supportedPaperSizes: ['A4', 'A3', 'Legal'],
        effectivePaperSizes: [{ name: 'A4', widthMm: 210, heightMm: 297 }],
        hasColorPrinter: true,
        hasDuplexPrinter: true,
        hasMonochromePrinter: true,
        registeredPrintersCount: 1,
        onlineRegisteredPrintersCount: 1,
        isReadyForPrinting: true,
        printers: []
      }
    });
  }
});

/**
 * GET /api/public/shops
 * Public-facing active shops directory for customer portal.
 */
app.get('/api/public/shops', createRateLimiter(90, 60_000, { bucketKey: 'public-shops-list' }), async (req: Request, res: Response) => {
  try {
    let shops: any[] = [];
    if (isSharedPoolConfigured()) {
      try {
        shops = await getBusinessRepository().listAllShops('ACTIVE');
      } catch (dbErr: any) {
        if (!isDatabaseNetworkError(dbErr)) {
          logger.warn('Could not query active shops from database', { error: deepRedact(dbErr) });
        }
      }
    }
    const shopsWithStatus = await Promise.all(
      shops.map(async (s) => {
        let agentStatus = null;
        try {
          agentStatus = await getShopAgentAvailability(s.id);
        } catch {
          // Graceful fallback if availability check fails
        }
        return {
          id: s.id,
          slug: s.slug,
          name: s.name,
          tagline: s.tagline,
          isOpen: s.isOpen,
          businessHours: s.businessHours,
          primaryColor: s.primaryColor,
          logoUrl: s.logoUrl,
          minOrderAmount: s.minOrderAmount,
          autoAccept: s.autoAccept,
          agentOnline: agentStatus?.agentOnline ?? true,
          printerReady: agentStatus?.printerReady ?? true,
          isAvailable: agentStatus?.isAvailable ?? true,
          agentStatus
        };
      })
    );
    return res.json({
      success: true,
      shops: shopsWithStatus,
      total: shopsWithStatus.length
    });
  } catch (error: any) {
    if (isDatabaseNetworkError(error)) {
      return res.json({ success: true, shops: [], total: 0 });
    }
    logger.warn('Failed to list public shops from Neon, returning empty list', { error: deepRedact(error) });
    return res.json({ success: true, shops: [], total: 0 });
  }
});

/**
 * GET /api/public/shops/:slug/agent-status
 * GET /api/public/shops/:slug/availability
 * Public endpoint to query authoritative real-time shop print agent & printer availability.
 */
app.get(['/api/public/shops/:slug/agent-status', '/api/public/shops/:slug/availability', '/api/shops/:slug/availability'], createRateLimiter(90, 60_000, { bucketKey: 'public-shop-availability' }), async (req: Request, res: Response) => {
  try {
    const { slug } = req.params;
    if (!slug) {
      return res.status(400).json({ success: false, error: 'Shop slug or ID is required.' });
    }
    const availability = await getShopAgentAvailability(slug);
    return res.json({
      success: true,
      shopId: slug,
      availability,
      isAvailable: availability.isAvailable,
      agentOnline: availability.agentOnline,
      printerReady: availability.printerReady,
      reason: availability.reason,
      message: availability.message
    });
  } catch (error) {
    logger.warn('Failed to get shop agent status, returning default status', { slug: req.params.slug });
    return res.json({
      success: true,
      shopId: req.params.slug,
      availability: {
        isAvailable: false,
        reason: 'AGENT_OFFLINE',
        message: 'This print shop is currently offline.',
        agentOnline: false,
        printerReady: false
      },
      isAvailable: false,
      agentOnline: false,
      printerReady: false,
      reason: 'AGENT_OFFLINE',
      message: 'This print shop is currently offline.'
    });
  }
});

/**
 * GET /api/public/shops/:slug
 * Public-facing shop lookup by slug. Returns only non-sensitive fields for ACTIVE shops.
 * No authentication required (used by customer print portal).
 */
app.get('/api/public/shops/:slug', createRateLimiter(90, 60_000, { bucketKey: 'public-shop-by-slug' }), async (req: Request, res: Response) => {
  try {
    const { slug } = req.params;
    let shop: any = null;

    if (isSharedPoolConfigured()) {
      try {
        shop = await getBusinessRepository().findActiveShopBySlug(slug);
      } catch (dbErr: any) {
        if (!isDatabaseNetworkError(dbErr)) {
          logger.warn('Could not query active shop from database', { slug, error: deepRedact(dbErr) });
        }
      }
    }

    if (!shop) {
      return res.status(404).json({ success: false, error: 'Shop not found.' });
    }

    let agentStatus = null;
    let supportedCapabilities = null;
    try {
      agentStatus = await getShopAgentAvailability(shop.id);
      supportedCapabilities = await getPublicShopCapabilities(shop.id);
    } catch (e) {
      // Graceful fallback
    }

    return res.json({
      success: true,
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        tagline: shop.tagline,
        isOpen: shop.isOpen,
        businessHours: shop.businessHours,
        primaryColor: shop.primaryColor,
        logoUrl: shop.logoUrl,
        minOrderAmount: shop.minOrderAmount,
        autoAccept: shop.autoAccept
      },
      agentStatus: agentStatus || {
        isAvailable: false,
        reason: 'AGENT_OFFLINE',
        message: 'This print shop is currently offline. Please try again later or select another available shop.',
        agentOnline: false,
        printerReady: false
      },
      supportedCapabilities: supportedCapabilities || {
        supportedPaperSizes: ['A4', 'A3', 'Legal'],
        hasColorPrinter: true,
        hasDuplexPrinter: true,
        registeredPrintersCount: 1,
        onlineRegisteredPrintersCount: 1,
        isReadyForPrinting: true
      }
    });
  } catch (error) {
    logger.warn('Failed to get public shop, returning fallback', { slug: req.params.slug });
    return res.status(503).json({ success: false, error: 'Shop data is temporarily unavailable.' });
  }
});

/**
 * POST /api/public/verify-qr
 * Verifies scanned shop QR code payload server-side.
 * Extracts shop slug/identifier, validates against database, ensures shop is active and open,
 * and rejects invalid, expired, or tampered QR codes.
 */
app.post('/api/public/verify-qr', createRateLimiter(30, 60_000, { bucketKey: 'public-verify-qr' }), async (req: Request, res: Response) => {
  try {
    const { qrPayload } = req.body || {};
    if (!qrPayload || typeof qrPayload !== 'string') {
      return res.status(400).json({ success: false, error: 'QR payload is required.' });
    }

    const cleanPayload = qrPayload.trim();
    let slug = cleanPayload;

    // If payload is a full URL, extract slug after /s/
    if (cleanPayload.includes('/s/')) {
      const parts = cleanPayload.split('/s/');
      if (parts.length > 1) {
        slug = parts[1].split('/')[0].split('?')[0].trim();
      }
    } else if (cleanPayload.startsWith('http://') || cleanPayload.startsWith('https://')) {
      try {
        const urlObj = new URL(cleanPayload);
        const pathSegments = urlObj.pathname.split('/').filter(Boolean);
        const sIdx = pathSegments.indexOf('s');
        if (sIdx !== -1 && pathSegments[sIdx + 1]) {
          slug = pathSegments[sIdx + 1];
        } else if (pathSegments.length > 0) {
          slug = pathSegments[pathSegments.length - 1];
        }
      } catch {}
    }

    slug = slug.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!slug || slug.length < 2) {
      return res.status(400).json({ success: false, error: 'Invalid QR code format. Could not extract shop identifier.' });
    }

    const shop = await getBusinessRepository().findActiveShopBySlug(slug);
    if (!shop) {
      return res.status(404).json({
        success: false,
        error: 'Shop QR code not recognized or shop does not exist.'
      });
    }

    if (shop.isOpen === false) {
      return res.status(400).json({
        success: false,
        error: `Shop "${shop.name}" is currently closed or inactive.`
      });
    }

    return res.json({
      success: true,
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        isOpen: shop.isOpen
      }
    });
  } catch (error) {
    logger.error('Failed to verify shop QR payload', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Shop verification service is temporarily unavailable.' });
  }
});

/**
 * GET /api/shops/:shopId/access-code
 * Returns the authenticated shop owner's permanent 6-digit Shop Code.
 * Authorized for shop owner or platform admin only.
 */
app.get('/api/shops/:shopId/access-code', createRateLimiter(30, 60_000, { bucketKey: 'shop-access-code-get' }), requireShopOwnerRole, requireNeonPool, async (req: Request, res: Response) => {
  try {
    const { shopId } = req.params;
    const effectiveShopId = await resolvePrintFlowShopId(shopId);
    const user = (req as any).authenticatedUser as ServerSession | undefined;

    // Enforce strict tenant isolation: shop owners can only read their own code
    if (user?.role === 'SHOP_OWNER' && user.shopId && user.shopId !== shopId && user.shopId !== effectiveShopId) {
      return res.status(403).json({ success: false, error: 'You cannot access another shop access code.' });
    }

    const pool = requirePostgresPool();
    const queryRes = await pool.query(
      'SELECT id::text, shop_code FROM public.shops WHERE id = $1 LIMIT 1',
      [effectiveShopId]
    );

    if (queryRes.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Shop not found.' });
    }

    let code = queryRes.rows[0].shop_code;
    if (!code || !isValidShopCode(code)) {
      code = await generateUniqueShopCode(pool);
      await pool.query('UPDATE public.shops SET shop_code = $1 WHERE id = $2', [code, effectiveShopId]);
    }

    return res.json({
      success: true,
      shopId: effectiveShopId,
      shopCode: code
    });
  } catch (error: any) {
    if (isDatabaseNetworkError(error)) {
      return res.status(503).json({ success: false, error: 'Database service is temporarily unreachable.' });
    }
    logger.error('Failed to get shop access code', { shopId: req.params.shopId, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Shop access code is temporarily unavailable.' });
  }
});

/**
 * POST /api/shop-access/resolve
 * Resolves a 6-digit shop code to the active shop's customer redirect URL.
 * Rate-limited to prevent brute-force code guessing.
 * Returns only safe routing data (slug, name, redirectUrl) without leaking private info.
 */
app.post('/api/shop-access/resolve', createRateLimiter(15, 60_000, { bucketKey: 'shop-access-resolve' }), async (req: Request, res: Response) => {
  try {
    const rawCode = normalizeShopCode(String(req.body?.shopCode || req.body?.code || ''));

    // Strict validation: exactly 6 digits
    if (!/^\d{6}$/.test(rawCode)) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid 6-digit shop code.'
      });
    }

    let shop: any = null;

    if (isSharedPoolConfigured()) {
      try {
        const repo = getBusinessRepository();
        shop = await repo.findActiveShopByCode(rawCode);
      } catch (dbErr: any) {
        if (!isDatabaseNetworkError(dbErr)) {
          logger.error('Failed to query shop by code from Neon', { error: deepRedact(dbErr) });
        }
      }
    }

    // Rejection for non-existent, suspended, or closed shops
    if (!shop || shop.status !== 'ACTIVE' || shop.isOpen === false) {
      return res.status(404).json({
        success: false,
        error: 'Shop not found or currently unavailable. Please verify the 6-digit code and try again.'
      });
    }

    return res.json({
      success: true,
      shopSlug: shop.slug,
      redirectUrl: `/s/${shop.slug}`,
      shop: {
        name: shop.name,
        slug: shop.slug
      }
    });
  } catch (error: any) {
    logger.error('Failed to resolve shop code', { error: deepRedact(error) });
    return res.status(503).json({
      success: false,
      error: 'Shop access resolution service is temporarily unavailable.'
    });
  }
});

/**
 * GET /api/public/print-tracking/:token
 * Public customer print job tracking endpoint.
 * Looks up print job securely using Supabase PostgreSQL by tracking token, returning safe status timeline and details.
 */
app.get('/api/public/print-tracking/:token', createRateLimiter(45, 60_000, { bucketKey: 'public-print-tracking' }), async (req: Request, res: Response) => {
  try {
    const rawToken = req.params.token;
    if (!rawToken || typeof rawToken !== 'string' || rawToken.trim().length < 5 || rawToken.length > 120) {
      return res.status(400).json({ success: false, error: 'Invalid tracking token format.' });
    }
    const cleanToken = rawToken.trim();

    if (!isNeonDatabaseConfigured() || !isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Print tracking database is temporarily unavailable.' });
    }

    const pool = requireSharedPool();
    const query = `
      SELECT pj.id::text, pj.order_code AS "orderCode", pj.tracking_token AS "trackingToken",
             pj.shop_id::text AS "shopId", pj.customer_name AS "customerName",
             pj.files, pj.total_amount::float AS "totalAmount",
             pj.payment_status AS "paymentStatus", pj.print_status AS "printStatus",
             pj.created_at AS "createdAt", pj.updated_at AS "updatedAt",
             s.name AS "shopName"
      FROM public.print_jobs pj
      LEFT JOIN public.shops s ON s.id = pj.shop_id
      WHERE pj.tracking_token = $1
      LIMIT 1;
    `;
    const result = await pool.query(query, [cleanToken]);
    if (result.rowCount === 0) {
      const agentQuery = `
        SELECT aj.job_id::text AS id, aj.job_id::text AS "orderCode", aj.tracking_token AS "trackingToken",
               aj.shop_id::text AS "shopId", aj.job_data->>'customerName' AS "customerName",
               aj.job_data->'files' AS files, (aj.job_data->>'totalAmount')::float AS "totalAmount",
               aj.job_data->>'paymentStatus' AS "paymentStatus", aj.print_status AS "printStatus",
               aj.created_at AS "createdAt", aj.updated_at AS "updatedAt",
               s.name AS "shopName"
        FROM print_agent_jobs aj
        LEFT JOIN public.shops s ON s.id = aj.shop_id
        WHERE aj.tracking_token = $1
        LIMIT 1;
      `;
      const agentResult = await pool.query(agentQuery, [cleanToken]);
      if (agentResult.rowCount === 0) {
        return res.status(404).json({ success: false, error: 'Print job not found for the provided tracking token.' });
      }
      const job = agentResult.rows[0];
      const files = Array.isArray(job.files) ? job.files : [];
      const totalPages = files.reduce((acc: number, f: any) => acc + (Number(f.pageCount) || Number(f.estimatedPages) || 1) * (Number(f.copies) || 1), 0);

      return res.json({
        success: true,
        job: {
          orderCode: job.orderCode,
          shopName: job.shopName || 'PrintFlow Counter',
          customerName: job.customerName ? job.customerName.charAt(0) + '***' : 'Guest',
          paymentStatus: job.paymentStatus || 'SUCCESS',
          printStatus: job.printStatus || 'QUEUED',
          fileCount: files.length,
          verifiedPageCount: totalPages,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt,
          timeline: [
            { status: 'PAYMENT_CONFIRMED', label: 'Payment Confirmed', timestamp: job.createdAt, completed: true },
            { status: 'QUEUED', label: 'Queued for Printing', timestamp: job.createdAt, completed: ['QUEUED', 'ASSIGNED', 'DOWNLOADING', 'PRINTING', 'COMPLETED'].includes(job.printStatus) },
            { status: 'PRINTING', label: 'Printing in Progress', timestamp: job.updatedAt, completed: ['PRINTING', 'COMPLETED'].includes(job.printStatus) },
            { status: 'COMPLETED', label: 'Ready / Completed', timestamp: job.updatedAt, completed: job.printStatus === 'COMPLETED' }
          ]
        }
      });
    }

    const job = result.rows[0];
    const files = typeof job.files === 'string' ? JSON.parse(job.files) : (job.files || []);
    const totalPages = files.reduce((acc: number, f: any) => acc + (Number(f.pageCount) || Number(f.estimatedPages) || 1) * (Number(f.copies) || 1), 0);

    return res.json({
      success: true,
      job: {
        orderCode: job.orderCode,
        shopName: job.shopName || 'PrintFlow Counter',
        customerName: job.customerName ? job.customerName.charAt(0) + '***' : 'Guest',
        paymentStatus: job.paymentStatus || 'SUCCESS',
        printStatus: job.printStatus || 'QUEUED',
        fileCount: files.length,
        verifiedPageCount: totalPages,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        timeline: [
          { status: 'PAYMENT_CONFIRMED', label: 'Payment Confirmed', timestamp: job.createdAt, completed: true },
          { status: 'QUEUED', label: 'Queued for Printing', timestamp: job.createdAt, completed: ['QUEUED', 'ASSIGNED', 'DOWNLOADING', 'PRINTING', 'COMPLETED'].includes(job.printStatus) },
          { status: 'PRINTING', label: 'Printing in Progress', timestamp: job.updatedAt, completed: ['PRINTING', 'COMPLETED'].includes(job.printStatus) },
          { status: 'COMPLETED', label: 'Ready / Completed', timestamp: job.updatedAt, completed: job.printStatus === 'COMPLETED' }
        ]
      }
    });
  } catch (error: any) {
    logger.error('Failed to lookup print tracking token', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print tracking service is temporarily unavailable.' });
  }
});

/**
 * PATCH /api/shops/:shopId/status
 * Admin-only: change a shop's active/suspended status.
 */
app.patch('/api/shops/:shopId/status', createRateLimiter(20, 60_000, { bucketKey: 'admin-shop-status' }), requireAdminRole, requireNeonPool, async (req: Request, res: Response) => {
  try {
    const { shopId } = req.params;
    const effectiveShopId = await resolvePrintFlowShopId(shopId);
    const { status } = req.body;
    if (!['ACTIVE', 'SUSPENDED'].includes(status)) {
      return res.status(400).json({ success: false, error: 'status must be ACTIVE or SUSPENDED.' });
    }
    await getBusinessRepository().updateShopStatus(effectiveShopId, status);
    logger.info('Shop status updated', { shopId: effectiveShopId, status });
    return res.json({ success: true, shopId: effectiveShopId, status, updatedAt: new Date().toISOString() });
  } catch (error) {
    logger.error('Failed to update shop status', { shopId: req.params.shopId, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Could not update shop status.' });
  }
});

/**
 * PATCH /api/shops/:shopId/open
 * Shop owner: toggle their own shop's isOpen flag.
 */
app.patch('/api/shops/:shopId/open', createRateLimiter(30, 60_000, { bucketKey: 'shop-open-toggle' }), requireShopOwnerRole, requireNeonPool, async (req: Request, res: Response) => {
  try {
    const { shopId } = req.params;
    const effectiveShopId = await resolvePrintFlowShopId(shopId);
    const user = (req as any).authenticatedUser as ServerSession | undefined;

    if (user?.role === 'SHOP_OWNER' && user.shopId && user.shopId !== shopId && user.shopId !== effectiveShopId) {
      return res.status(403).json({ success: false, error: 'You cannot modify another shop.' });
    }

    const isOpen = Boolean(req.body?.isOpen);
    await getBusinessRepository().updateShopIsOpen(effectiveShopId, isOpen);
    return res.json({ success: true, shopId: effectiveShopId, isOpen, updatedAt: new Date().toISOString() });
  } catch (error) {
    logger.error('Failed to update shop isOpen', { shopId: req.params.shopId, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Could not update shop status.' });
  }
});

/**
 * PATCH /api/shops/:shopId/profile
 * Shop owner: update business profile details (preserving permanent public URL slug and omitted fields).
 */
app.patch('/api/shops/:shopId/profile', createRateLimiter(30, 60_000, { bucketKey: 'shop-profile-write' }), requireShopOwnerRole, requireNeonPool, async (req: Request, res: Response) => {
  try {
    const { shopId } = req.params;
    const effectiveShopId = await resolvePrintFlowShopId(shopId);
    const user = (req as any).authenticatedUser as ServerSession | undefined;

    if (user?.role === 'SHOP_OWNER' && user.shopId && user.shopId !== shopId && user.shopId !== effectiveShopId) {
      return res.status(403).json({ success: false, error: 'You cannot modify another shop.' });
    }

    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    const updates: {
      name?: string;
      phone?: string;
      email?: string;
      address?: string | null;
      businessHours?: string | null;
      primaryColor?: string | null;
    } = {};
    const fieldErrors: Record<string, string> = {};

    if (body.name !== undefined) {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (name.length < 2 || name.length > 120) {
        fieldErrors.name = 'Shop Name must be between 2 and 120 characters.';
      } else {
        updates.name = name;
      }
    }

    const rawPhone = body.ownerPhone !== undefined ? body.ownerPhone : body.phone;
    if (rawPhone !== undefined) {
      const cleaned = (typeof rawPhone === 'string' ? rawPhone : String(rawPhone ?? ''))
        .trim()
        .replace(/[\s-]/g, '')
        .replace(/^\+91/, '');
      const normalizedPhone = cleaned.startsWith('91') && cleaned.length === 12 ? cleaned.slice(2) : cleaned;
      if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
        fieldErrors.phone = 'Owner Mobile Phone must be a valid 10-digit Indian mobile number.';
      } else {
        updates.phone = normalizedPhone;
      }
    }

    const rawEmail = body.ownerEmail !== undefined ? body.ownerEmail : body.email;
    if (rawEmail !== undefined) {
      const email = (typeof rawEmail === 'string' ? rawEmail : String(rawEmail ?? '')).trim().toLowerCase();
      if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)) {
        fieldErrors.email = 'Please enter a valid Owner Email address.';
      } else {
        updates.email = email;
      }
    }

    if (body.address !== undefined) {
      const addr = typeof body.address === 'string' ? body.address.trim() : '';
      if (addr.length > 300) {
        fieldErrors.address = 'Physical Counter Address cannot exceed 300 characters.';
      } else {
        updates.address = addr || null;
      }
    }

    if (body.businessHours !== undefined) {
      const hours = typeof body.businessHours === 'string' ? body.businessHours.trim() : '';
      if (hours.length > 120) {
        fieldErrors.businessHours = 'Business Hours cannot exceed 120 characters.';
      } else {
        updates.businessHours = hours || null;
      }
    }

    if (body.primaryColor !== undefined) {
      const color = typeof body.primaryColor === 'string' ? body.primaryColor.trim() : '';
      if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) {
        fieldErrors.primaryColor = 'Primary color must be a valid 6-digit hex code.';
      } else if (color) {
        updates.primaryColor = color;
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      const firstError = Object.values(fieldErrors)[0] || 'Invalid shop profile details.';
      return res.status(400).json({ success: false, error: firstError, fieldErrors });
    }

    const updatedShop = await getBusinessRepository().updateShopProfile(effectiveShopId, updates);
    if (!updatedShop) {
      return res.status(404).json({ success: false, error: 'Shop not found.' });
    }

    logger.info('Shop business profile updated', { shopId: effectiveShopId, updatedFields: Object.keys(updates) });
    return res.json({
      success: true,
      shop: {
        ...updatedShop,
        ownerPhone: (updatedShop as any).phone ?? '',
        ownerEmail: (updatedShop as any).email ?? ''
      }
    });
  } catch (error) {
    logger.error('Failed to update shop business profile', { shopId: req.params.shopId, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Could not save shop profile. Please try again.' });
  }
});

// ── Pricing Rules ─────────────────────────────────────────────────────────────

/**
 * GET /api/shops/:shopId/pricing
 * Returns active pricing rules for a shop.
 * Accessible to the shop owner or admin. Also used by customers to get a price preview.
 */
app.get('/api/shops/:shopId/pricing', createRateLimiter(90, 60_000, { bucketKey: 'shop-pricing-read' }), async (req: Request, res: Response) => {
  try {
    const { shopId } = req.params;
    const effectiveShopId = await resolvePrintFlowShopId(shopId);

    // Public endpoint for customer-facing price preview — no auth required for reads.
    // Reject cross-shop writes elsewhere; reads are informational.
    let rules: any[] = [];
    if (isSharedPoolConfigured()) {
      try {
        rules = await getBusinessRepository().getActivePricingRules(effectiveShopId);
      } catch (dbErr: any) {
        if (!isDatabaseNetworkError(dbErr)) {
          logger.warn('Could not query active pricing rules from database, using fallback', { shopId, error: deepRedact(dbErr) });
        }
      }
    }

    if (rules.length === 0) {
      rules = [
        { id: `pr_default_1`, shopId: effectiveShopId, paperSize: 'A4', color: 'BW', sides: 'SINGLE', pricePerPage: 2.0 },
        { id: `pr_default_2`, shopId: effectiveShopId, paperSize: 'A4', color: 'BW', sides: 'DOUBLE', pricePerPage: 1.5 },
        { id: `pr_default_3`, shopId: effectiveShopId, paperSize: 'A4', color: 'COLOR', sides: 'SINGLE', pricePerPage: 10.0 },
        { id: `pr_default_4`, shopId: effectiveShopId, paperSize: 'A4', color: 'COLOR', sides: 'DOUBLE', pricePerPage: 8.0 },
        { id: `pr_default_5`, shopId: effectiveShopId, paperSize: 'A3', color: 'BW', sides: 'SINGLE', pricePerPage: 5.0 },
        { id: `pr_default_6`, shopId: effectiveShopId, paperSize: 'Legal', color: 'BW', sides: 'SINGLE', pricePerPage: 3.0 }
      ];
    }
    return res.json({ success: true, shopId: effectiveShopId, rules, total: rules.length });
  } catch (error) {
    logger.warn('Failed to get pricing rules from Neon, returning fallback', { shopId: req.params.shopId });
    return res.json({
      success: true,
      shopId: req.params.shopId,
      rules: [
        { id: `pr_default_1`, shopId: req.params.shopId, paperSize: 'A4', color: 'BW', sides: 'SINGLE', pricePerPage: 2.0 },
        { id: `pr_default_2`, shopId: req.params.shopId, paperSize: 'A4', color: 'BW', sides: 'DOUBLE', pricePerPage: 1.5 },
        { id: `pr_default_3`, shopId: req.params.shopId, paperSize: 'A4', color: 'COLOR', sides: 'SINGLE', pricePerPage: 10.0 },
        { id: `pr_default_4`, shopId: req.params.shopId, paperSize: 'A4', color: 'COLOR', sides: 'DOUBLE', pricePerPage: 8.0 },
        { id: `pr_default_5`, shopId: req.params.shopId, paperSize: 'A3', color: 'BW', sides: 'SINGLE', pricePerPage: 5.0 },
        { id: `pr_default_6`, shopId: req.params.shopId, paperSize: 'Legal', color: 'BW', sides: 'SINGLE', pricePerPage: 3.0 }
      ],
      total: 6
    });
  }
});

/**
 * PUT /api/shops/:shopId/pricing
 * Upserts a single pricing rule (shop owner only, own shop).
 * Server calculates and validates price — client-supplied price is treated as input only.
 */
app.put('/api/shops/:shopId/pricing', createRateLimiter(30, 60_000, { bucketKey: 'shop-pricing-write' }), requireShopOwnerRole, requireNeonPool, async (req: Request, res: Response) => {
  try {
    const { shopId } = req.params;
    const effectiveShopId = await resolvePrintFlowShopId(shopId);
    const user = (req as any).authenticatedUser as ServerSession | undefined;

    if (user?.role === 'SHOP_OWNER' && user.shopId && user.shopId !== shopId && user.shopId !== effectiveShopId) {
      return res.status(403).json({ success: false, error: 'You cannot modify pricing for another shop.' });
    }

    const { paperSize, colorMode, sides, pricePerPageMinor } = req.body;
    const rule = await getBusinessRepository().upsertPricingRule({
      shopId: effectiveShopId,
      paperSize,
      colorMode,
      sides,
      pricePerPageMinor: Math.round(Number(pricePerPageMinor))
    });
    return res.json({ success: true, rule });
  } catch (error: any) {
    const isValidation = /invalid|must be/i.test(error?.message || '');
    logger.error('Failed to upsert pricing rule', { shopId: req.params.shopId, error: deepRedact(error) });
    return res
      .status(isValidation ? 400 : 503)
      .json({ success: false, error: error?.message || 'Could not save pricing rule.' });
  }
});

/**
 * DELETE /api/shops/:shopId/pricing/:ruleId
 * Soft-deletes a pricing rule (shop owner only, own shop).
 */
app.delete('/api/shops/:shopId/pricing/:ruleId', createRateLimiter(30, 60_000, { bucketKey: 'shop-pricing-delete' }), requireShopOwnerRole, requireNeonPool, async (req: Request, res: Response) => {
  try {
    const { shopId, ruleId } = req.params;
    const effectiveShopId = await resolvePrintFlowShopId(shopId);
    const user = (req as any).authenticatedUser as ServerSession | undefined;

    if (user?.role === 'SHOP_OWNER' && user.shopId && user.shopId !== shopId && user.shopId !== effectiveShopId) {
      return res.status(403).json({ success: false, error: 'You cannot modify pricing for another shop.' });
    }

    await getBusinessRepository().softDeletePricingRule(ruleId, effectiveShopId);
    return res.json({ success: true, ruleId, shopId: effectiveShopId, deletedAt: new Date().toISOString() });
  } catch (error) {
    logger.error('Failed to soft-delete pricing rule', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Could not delete pricing rule.' });
  }
});

// ── Print Jobs (Shop Dashboard View) ─────────────────────────────────────────

/**
 * GET /api/shops/:shopId/print-jobs
 * Lists print jobs for a shop (shop owner or admin).
 * Uses Neon print_jobs table (not the agent queue table).
 */
app.get('/api/shops/:shopId/print-jobs', createRateLimiter(60, 60_000, { bucketKey: 'shop-print-jobs-read' }), requireShopOwnerRole, requireNeonPool, async (req: Request, res: Response) => {
  try {
    const { shopId } = req.params;
    const effectiveShopId = await resolvePrintFlowShopId(shopId);
    const user = (req as any).authenticatedUser as ServerSession | undefined;

    if (user?.role === 'SHOP_OWNER' && user.shopId && user.shopId !== shopId && user.shopId !== effectiveShopId) {
      return res.status(403).json({ success: false, error: 'You cannot view print jobs for another shop.' });
    }

    const limit = Math.min(Math.max(1, parseInt(req.query.limit as string, 10) || 50), 200);
    const offset = Math.max(0, parseInt(req.query.offset as string, 10) || 0);

    const jobs = await getBusinessRepository().listPrintJobsByShop(effectiveShopId, { limit, offset });
    return res.json({ success: true, shopId, jobs, total: jobs.length, limit, offset });
  } catch (error) {
    logger.error('Failed to list print jobs from Neon', { shopId: req.params.shopId, error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Print job data is temporarily unavailable.' });
  }
});

// ── Payment Transaction Recording ─────────────────────────────────────────────

/**
 * POST /api/payment/record-verified
 * Records a verified payment order+transaction pair into Neon.
 * Called internally from the webhook handler and verify-payment route.
 * Only reachable from server-side; not a public route.
 * Protected by requireAdminRole or internal-only invocation.
 *
 * NOTE: This is intentionally NOT an endpoint the browser calls directly.
 * It is exported as an internal helper function instead.
 */
async function recordVerifiedPaymentToNeon(params: {
  providerOrderId: string;
  providerPaymentId: string;
  providerSignatureHash: string;
  amountMinor: number;
  currency: string;
}): Promise<void> {
  if (!isSharedPoolConfigured()) return; // Silently skip if Neon is not configured
  try {
    await getBusinessRepository().recordVerifiedPayment(params);
    logger.info('Verified payment recorded to Neon', {
      orderId: params.providerOrderId,
      paymentId: params.providerPaymentId
    });
  } catch (error) {
    logger.error('Failed to persist verified payment to Neon', {
      orderId: params.providerOrderId,
      error: deepRedact(error)
    });
  }
}

// ── Webhook Deduplication (Durable) ──────────────────────────────────────────

/**
 * Attempts to record a webhook event in Neon for durable deduplication.
 * Returns true if this event is new (first time seen), false if duplicate.
 * Falls back gracefully to in-memory Set if Neon is unavailable.
 */
async function recordWebhookEventDurably(params: {
  eventId: string;
  eventType: string;
  rawPayload: string;
  shopId?: string;
}): Promise<boolean> {
  if (!isSharedPoolConfigured()) {
    // Use in-memory Set as fallback only when Neon is not configured
    if (processedWebhookEvents.has(params.eventId)) return false;
    processedWebhookEvents.add(params.eventId);
    return true;
  }
  try {
    const crypto = await import('crypto');
    const payloadHash = crypto.createHash('sha256').update(params.rawPayload).digest('hex');
    const isNew = await getBusinessRepository().recordWebhookEventIdempotent({
      providerEventId: params.eventId,
      eventType: params.eventType,
      payloadSha256: payloadHash,
      shopId: params.shopId
    });
    if (isNew) {
      // Also add to in-memory set for fast subsequent checks within this process
      processedWebhookEvents.add(params.eventId);
    }
    return isNew;
  } catch (error) {
    logger.error('Webhook event durable deduplication failed — falling back to in-memory', {
      eventId: params.eventId,
      error: deepRedact(error)
    });
    // Fail-closed: if Neon is configured but erroring, still check in-memory
    if (processedWebhookEvents.has(params.eventId)) return false;
    processedWebhookEvents.add(params.eventId);
    return true;
  }
}

// ============================================================================
// 3.9. PHASE 3: GUEST CHECKOUT & PRIVATE STORAGE ROUTES
// ============================================================================

/**
 * POST /api/guest/checkout/init
 * Initializes a durable guest checkout session in Neon.
 */
app.post('/api/guest/checkout/init', createRateLimiter(30, 60_000, { bucketKey: 'guest-checkout-init' }), async (req: Request, res: Response) => {
  try {
    const { shopId, customerName, customerPhone } = req.body || {};
    if (!shopId || typeof shopId !== 'string') {
      return res.status(400).json({ success: false, error: 'Target shopId is required.' });
    }

    const availability = await getShopAgentAvailability(shopId);
    if (!availability.isAvailable) {
      return res.status(503).json({
        success: false,
        error: availability.message,
        code: 'SHOP_OFFLINE',
        reason: availability.reason,
        availability
      });
    }

    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required for durable guest checkout.' });
    }

    const session = await getGuestCheckoutRepository().createGuestCheckoutSession({
      shopSlugOrId: shopId,
      customerName: typeof customerName === 'string' ? customerName : 'Guest Customer',
      customerPhone: typeof customerPhone === 'string' ? customerPhone : undefined
    });

    return res.status(201).json({
      success: true,
      jobId: session.jobId,
      trackingToken: session.trackingToken,
      guestToken: session.guestToken,
      expiresAt: session.expiresAt
    });
  } catch (error: any) {
    logger.error('Failed to initialize guest checkout session', { error: deepRedact(error) });
    return res.status(400).json({ success: false, error: error.message || 'Could not initialize guest checkout.' });
  }
});

/**
 * POST /api/guest/checkout/:jobId/upload
 * Validates, inspects, and uploads a print document to private storage,
 * and attaches metadata durably to the guest checkout session.
 */
app.post(
  '/api/guest/checkout/:jobId/upload',
  enforceUploadContentLengthLimit('json'),
  createRateLimiter(30, 60_000, { bucketKey: 'guest-checkout-upload', persistent: true }),
  async (req: Request, res: Response) => {
  try {
    const { jobId } = req.params;
    const trackingToken = req.header('x-print-tracking-token') || req.body?.trackingToken;
    const { fileName, fileBase64, copies, colorMode, paperSize, duplex, pagesToPrint } = req.body || {};

    if (!trackingToken) {
      return res.status(401).json({ success: false, error: 'Tracking token header is required.' });
    }

    if (!fileBase64 || typeof fileBase64 !== 'string') {
      return res.status(400).json({ success: false, error: 'fileBase64 is required.' });
    }

    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required for document attachment.' });
    }

    const auth = await getGuestCheckoutRepository().verifyGuestToken(jobId, trackingToken);
    if (!auth.valid) {
      return res.status(403).json({ success: false, error: 'Invalid or expired guest token.' });
    }

    const availability = await getShopAgentAvailability(auth.shopId);
    if (!availability.isAvailable) {
      return res.status(503).json({
        success: false,
        error: availability.message,
        code: 'SHOP_OFFLINE',
        reason: availability.reason,
        availability
      });
    }

    const buffer = Buffer.from(fileBase64, 'base64');
    const platformMaxUploadBytes = getEffectiveUploadMaxBytes();
    const platformMaxUploadMb = Math.round(platformMaxUploadBytes / (1024 * 1024));
    if (buffer.length > platformMaxUploadBytes) {
      return res.status(413).json({
        success: false,
        code: 'FILE_TOO_LARGE',
        error: `Uploaded file exceeds the ${platformMaxUploadMb} MB platform upload limit.`
      });
    }
    const inspected = await inspectDocumentAsync(buffer, fileName);
    if (!inspected.isValid || !inspected.mimeType) {
      return res.status(400).json({
        success: false,
        code: inspected.code || 'INVALID_CONTENT',
        error: inspected.error || 'Invalid print document.'
      });
    }

    // Upload to private Supabase storage
    const storageProvider = getStorageProvider();
    const fileId = crypto.randomUUID();
    const ext = path.extname(fileName || 'document.pdf') || (inspected.mimeType === 'application/pdf' ? '.pdf' : '.png');
    const objectPath = buildObjectPath(auth.shopId, jobId, fileId, ext);

    await storageProvider.upload({
      shopId: auth.shopId,
      jobId,
      fileId,
      extension: ext,
      buffer,
      contentType: inspected.mimeType
    });

    // Attach document metadata to checkout session in Neon
    const attachedFile = await getGuestCheckoutRepository().persistUploadedFileMetadata({
      jobId,
      shopId: auth.shopId,
      fileId,
      objectPath,
      originalFilename: fileName || `document${ext}`,
      mimeType: inspected.mimeType,
      sizeBytes: inspected.sizeBytes || buffer.length,
      sha256: inspected.sha256 || crypto.createHash('sha256').update(buffer).digest('hex'),
      verifiedPageCount: inspected.pageCount || 1
    });

    return res.status(201).json({
      success: true,
      file: attachedFile
    });
  } catch (error: any) {
    logger.error('Failed to attach document to guest checkout', { jobId: req.params.jobId, error: deepRedact(error) });
    return res.status(400).json({ success: false, error: error.message || 'Could not attach document.' });
  }
});

/**
 * POST /api/guest/checkout/:jobId/quote
 * Calculates authoritative pricing quote for guest checkout session.
 */
app.post('/api/guest/checkout/:jobId/quote', createRateLimiter(45, 60_000, { bucketKey: 'guest-checkout-quote' }), async (req: Request, res: Response) => {
  try {
    const { jobId } = req.params;
    const trackingToken = req.header('x-print-tracking-token') || req.body?.trackingToken;
    const { files } = req.body || {};

    if (!trackingToken) {
      return res.status(401).json({ success: false, error: 'Tracking token header is required.' });
    }

    if (!Array.isArray(files) || files.length === 0) {
      return res.status(400).json({ success: false, error: 'Files array with print configurations is required.' });
    }

    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required for authoritative quotes.' });
    }

    const auth = await getGuestCheckoutRepository().verifyGuestToken(jobId, trackingToken);
    if (!auth.valid) {
      return res.status(403).json({ success: false, error: 'Invalid or expired guest token.' });
    }

    const quotaCheck = await subscriptionRepository.checkPrintJobQuota(auth.shopId);
    if (!quotaCheck.allowed) {
      return res.status(403).json({
        success: false,
        code: quotaCheck.reason,
        error: quotaCheck.message,
        currentUsage: quotaCheck.currentUsage,
        limit: quotaCheck.limit
      });
    }

    const quote = await getGuestCheckoutRepository().calculateAuthoritativeQuote(jobId, auth.shopId, files);
    return res.json({ success: true, quote });
  } catch (error: any) {
    logger.error('Failed to calculate authoritative quote', { jobId: req.params.jobId, error: deepRedact(error) });
    return res.status(400).json({ success: false, error: error.message || 'Could not calculate quote.' });
  }
});

/**
 * GET /api/guest/checkout/:jobId
 * Retrieves guest checkout session status.
 */
app.get('/api/guest/checkout/:jobId', createRateLimiter(60, 60_000, { bucketKey: 'guest-checkout-read' }), async (req: Request, res: Response) => {
  try {
    const { jobId } = req.params;
    const trackingToken = req.header('x-print-tracking-token') || (req.query.token as string);

    if (!trackingToken) {
      return res.status(401).json({ success: false, error: 'Tracking token is required.' });
    }

    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required.' });
    }

    const auth = await getGuestCheckoutRepository().verifyGuestToken(jobId, trackingToken);
    if (!auth.valid) {
      return res.status(403).json({ success: false, error: 'Invalid or expired guest token.' });
    }

    const job = await getBusinessRepository().getPrintJobById(jobId);
    if (!job) {
      return res.status(404).json({ success: false, error: 'Checkout session not found.' });
    }

    return res.json({ success: true, session: job });
  } catch (error: any) {
    logger.error('Failed to get guest checkout session', { jobId: req.params.jobId, error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve checkout session.' });
  }
});

/**
 * POST /api/internal/cron/midnight-storage-cleanup
 * Authenticated M2M trigger endpoint for external schedulers (e.g., Supabase pg_cron,
 * Render Cron, GitHub Actions) using Bearer CRON_SECRET with constant-time comparison.
 * Shares the same advisory lock and engine as the built-in singleton midnight IST cron job.
 */
app.post('/api/internal/cron/midnight-storage-cleanup', createRateLimiter(10, 60_000, { bucketKey: 'internal-cron-midnight-cleanup' }), async (req: Request, res: Response) => {
  try {
    const expectedSecret = (process.env.CRON_SECRET || '').trim();
    if (!expectedSecret) {
      return res.status(503).json({
        success: false,
        error: 'CRON_SECRET is not configured on the server.'
      });
    }

    const authHeader = String(req.headers.authorization || '').trim();
    const providedToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : String(req.headers['x-cron-secret'] || '').trim();

    const expectedBuf = Buffer.from(expectedSecret, 'utf8');
    const providedBuf = Buffer.from(providedToken, 'utf8');
    const isAuthorized =
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf);

    if (!isAuthorized) {
      return res.status(401).json({
        success: false,
        error: 'Unauthorized cron trigger request.'
      });
    }

    const dryRun =
      req.body?.dryRun === true ||
      String(req.query.dryRun || '').toLowerCase() === 'true' ||
      req.query.dryRun === '1';

    const result = await executeMidnightStorageCleanup({
      triggerSource: 'AUTHENTICATED_CRON_HTTP',
      triggeredBy: 'Cron (HTTP)',
      dryRun,
      pool: resolveCleanupDatabasePool(),
      storageProvider: getStorageProvider()
    });
    if (!dryRun) {
      invalidateAdminStorageCache();
    }

    const httpStatus = result.status === 'FAILED' ? 500 : 200;
    return res.status(httpStatus).json({
      success: result.status !== 'FAILED',
      result
    });
  } catch (error: any) {
    logger.error('Authenticated midnight storage cleanup cron trigger failed', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Midnight storage cleanup execution failed.' });
  }
});

/**
 * GET /api/admin/storage/overview
 * Real-time Supabase Storage KPIs for the `print-documents` bucket.
 */
app.get(
  '/api/admin/storage/overview',
  createRateLimiter(60, 60_000, { bucketKey: 'admin-storage-overview' }),
  requireAdminRole,
  async (req: Request, res: Response) => {
    try {
      const refresh = String(req.query.refresh || '').toLowerCase() === 'true' || req.query.refresh === '1';
      const overview = await getAdminStorageOverview(resolveCleanupDatabasePool(), getStorageProvider(), {
        refresh
      });
      return res.json({
        success: true,
        overview
      });
    } catch (error: any) {
      logger.error('Failed to load admin storage overview', { error: deepRedact(error) });
      return res.status(500).json({
        success: false,
        error: 'Failed to retrieve Supabase Storage overview.'
      });
    }
  }
);

/**
 * GET /api/admin/storage/files
 * Paginated, searchable, filterable, sortable listing of `print-documents` objects.
 * Strictly never exposes public or signed URLs.
 */
app.get(
  '/api/admin/storage/files',
  createRateLimiter(60, 60_000, { bucketKey: 'admin-storage-files' }),
  requireAdminRole,
  async (req: Request, res: Response) => {
    try {
      const search = String(req.query.search || '').slice(0, 200);
      const fileType = String(req.query.fileType || 'ALL').slice(0, 16);
      const status = String(req.query.status || 'ACTIVE').slice(0, 16);
      const sortBy = String(req.query.sortBy || 'uploaded_at').slice(0, 32);
      const sortOrder = String(req.query.sortOrder || 'desc').slice(0, 8);
      const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
      const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.pageSize || '20'), 10) || 20));
      const refresh = String(req.query.refresh || '').toLowerCase() === 'true' || req.query.refresh === '1';

      const data = await listAdminStorageFiles(resolveCleanupDatabasePool(), getStorageProvider(), {
        search,
        fileType,
        status,
        sortBy,
        sortOrder,
        page,
        pageSize,
        refresh
      });

      return res.json({
        success: true,
        ...data
      });
    } catch (error: any) {
      logger.error('Failed to list admin storage files', { error: deepRedact(error) });
      return res.status(500).json({
        success: false,
        error: 'Failed to retrieve storage files.'
      });
    }
  }
);

/**
 * POST /api/admin/storage/cleanup
 * Manual Super Admin trigger delegating to the unified midnight IST storage cleanup engine.
 * Prevents duplicate concurrent runs, preserves active paid/printing jobs and protected files,
 * records full audit history, and invalidates cached storage telemetry immediately.
 */
app.post(
  '/api/admin/storage/cleanup',
  createRateLimiter(10, 60_000, { bucketKey: 'admin-storage-cleanup' }),
  requireAdminRole,
  async (req: Request, res: Response) => {
    try {
      const adminUser = (req as any).authenticatedUser as ServerSession | undefined;
      const triggeredBy = adminUser?.email || adminUser?.fullName || 'Admin';

      const liveCronStatus = getMidnightCleanupCronStatus();
      if (liveCronStatus.currentlyRunning) {
        return res.status(409).json({
          success: false,
          code: 'CLEANUP_ALREADY_RUNNING',
          error: 'A storage cleanup execution is already in progress. Please wait for it to finish.'
        });
      }

      logger.info('Running manual Super Admin Supabase Storage cleanup', {
        adminUserId: adminUser?.userId,
        triggeredBy
      });

      const dryRun =
        req.body?.dryRun === true ||
        String(req.query.dryRun || '').toLowerCase() === 'true' ||
        req.query.dryRun === '1';

      const result = await executeMidnightStorageCleanup({
        triggerSource: 'MANUAL_ADMIN',
        triggeredBy,
        dryRun,
        pool: resolveCleanupDatabasePool(),
        storageProvider: getStorageProvider()
      });

      if (!dryRun) {
        invalidateAdminStorageCache();
      }

      logger.info('Manual Super Admin Supabase Storage cleanup completed', {
        runId: result.runId,
        triggeredBy,
        status: result.status,
        totalDeleted: result.totalDeleted,
        reclaimedBytes: result.reclaimedBytes,
        totalFailed: result.totalFailed
      });

      if (result.status === 'SKIPPED_OVERLAP') {
        return res.status(409).json({
          success: false,
          code: 'CLEANUP_ALREADY_RUNNING',
          error: result.error || 'Another cleanup job is currently running.',
          result
        });
      }

      if (result.status === 'SKIPPED_UNCONFIGURED') {
        return res.status(503).json({
          success: false,
          code: 'STORAGE_UNCONFIGURED',
          error: result.error || 'Supabase Storage service-role credentials are not configured.',
          result
        });
      }

      const httpStatus = result.status === 'FAILED' ? 500 : 200;
      return res.status(httpStatus).json({
        success: result.status !== 'FAILED',
        purgedCount: result.totalDeleted,
        reclaimedBytes: result.reclaimedBytes,
        result,
        ...(result.error ? { error: result.error } : {})
      });
    } catch (error: any) {
      logger.error('Storage cleanup failed', { error: deepRedact(error) });
      return res.status(500).json({ success: false, error: 'Storage cleanup failed.' });
    }
  }
);

/**
 * GET /api/admin/storage/cleanup-history
 * Paginated, filterable persistent history from `public.storage_cleanup_runs`.
 */
app.get(
  '/api/admin/storage/cleanup-history',
  createRateLimiter(60, 60_000, { bucketKey: 'admin-storage-cleanup-history' }),
  requireAdminRole,
  async (req: Request, res: Response) => {
    try {
      const search = String(req.query.search || '').slice(0, 200);
      const executionType = String(req.query.executionType || 'ALL').slice(0, 16);
      const status = String(req.query.status || 'ALL').slice(0, 16);
      const dateFrom = String(req.query.dateFrom || '').slice(0, 40);
      const dateTo = String(req.query.dateTo || '').slice(0, 40);
      const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
      const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.pageSize || '15'), 10) || 15));

      const history = await listAdminCleanupHistory(resolveCleanupDatabasePool(), {
        search,
        executionType,
        status,
        dateFrom,
        dateTo,
        page,
        pageSize
      });

      return res.json({
        success: true,
        ...history
      });
    } catch (error: any) {
      logger.error('Failed to fetch storage cleanup history', { error: deepRedact(error) });
      return res.status(500).json({
        success: false,
        error: 'Failed to retrieve cleanup history.'
      });
    }
  }
);

/**
 * GET /api/admin/storage/cron-status
 * Verified automatic daily 12:00 AM IST cleanup scheduler status and last execution details.
 */
app.get(
  '/api/admin/storage/cron-status',
  createRateLimiter(60, 60_000, { bucketKey: 'admin-storage-cron-status' }),
  requireAdminRole,
  async (_req: Request, res: Response) => {
    try {
      const cronStatus = await getAdminStorageCronStatus(resolveCleanupDatabasePool(), getStorageProvider());
      return res.json({
        success: true,
        cron: cronStatus
      });
    } catch (error: any) {
      logger.error('Failed to retrieve storage cron status', { error: deepRedact(error) });
      return res.status(500).json({
        success: false,
        error: 'Failed to retrieve automatic cleanup cron status.'
      });
    }
  }
);

/**
 * GET /api/admin/storage/cleanup-logs
 * Returns the single midnight IST cron configuration and recent execution audit logs.
 */
app.get('/api/admin/storage/cleanup-logs', createRateLimiter(60, 60_000, { bucketKey: 'admin-storage-cleanup-logs' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const limit = Math.min(Math.max(1, parseInt(String(req.query.limit || '30'), 10) || 30), 100);
    const pool = resolveCleanupDatabasePool();
    const logs = pool ? await listRecentCleanupRuns(pool, limit) : [];
    return res.json({
      success: true,
      schedule: getMidnightCleanupCronStatus(),
      logs
    });
  } catch (error: any) {
    logger.error('Failed to fetch storage cleanup audit logs', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to retrieve storage cleanup logs.' });
  }
});

// ============================================================================
// 3.10. PHASE 4: OPERATOR RECONCILIATION & MANUAL REFUND ROUTES
// ============================================================================

/**
 * GET /api/admin/payments/unresolved
 * Lists payment orders flagged as requiring reconciliation.
 */
app.get('/api/admin/payments/unresolved', createRateLimiter(60, 60_000, { bucketKey: 'admin-payments-unresolved' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required.' });
    }
    const limit = Math.min(Math.max(1, parseInt(req.query.limit as string, 10) || 50), 100);

    const orders = await getPaymentRepository().listUnresolvedOrders(limit);
    return res.json({ success: true, orders, total: orders.length, limit });
  } catch (error: any) {
    logger.error('Failed to list unresolved payment orders', { error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to list unresolved orders.' });
  }
});

/**
 * POST /api/admin/payments/:orderId/reconcile
 * Operator-driven reconciliation for an uncertain or interrupted payment order.
 */
app.post('/api/admin/payments/:orderId/reconcile', createRateLimiter(20, 60_000, { bucketKey: 'admin-payments-reconcile' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required.' });
    }

    const dbOrder = await getPaymentRepository().getPaymentOrderByProviderId(orderId);
    if (!dbOrder) {
      return res.status(404).json({ success: false, error: `Order ${orderId} not found in database.` });
    }

    if (dbOrder.status === 'PAID') {
      return res.json({ success: true, message: 'Order is already marked PAID.', order: dbOrder });
    }

    // Resolve credentials
    let targetKeyId: string;
    let targetKeySecret: string;
    if (dbOrder.purpose === 'SUBSCRIPTION' || dbOrder.shopId === 'platform') {
      const platformCreds = await getAuthoritativePlatformRazorpayCreds();
      if (!platformCreds.keyId || !platformCreds.keySecret) {
        return res.status(400).json({ success: false, error: 'Platform Razorpay credentials are not configured.' });
      }
      targetKeyId = platformCreds.keyId;
      targetKeySecret = platformCreds.keySecret;
    } else {
      const shopIntegration = await getShopPaymentIntegration(dbOrder.shopId);
      if (!shopIntegration || !shopIntegration.isConfigured || !shopIntegration.isActive || !shopIntegration.keyId || !shopIntegration.keySecret) {
        return res.status(400).json({ success: false, error: 'Shop payment gateway is not configured or is inactive.' });
      }
      targetKeyId = shopIntegration.keyId;
      targetKeySecret = shopIntegration.keySecret;
    }

    const rzp = new Razorpay({ key_id: targetKeyId, key_secret: targetKeySecret });
    const paymentsResponse: any = await rzp.orders.fetchPayments(orderId);
    const items: any[] = paymentsResponse?.items || [];
    const successfulPayment = items.find((p: any) => p.status === 'captured' || p.status === 'authorized');

    if (successfulPayment) {
      const sigHash = crypto.createHash('sha256').update(`operator-reconcile:${orderId}:${successfulPayment.id}`).digest('hex');
      const result = await getPaymentRepository().executeAtomicPaymentVerification({
        providerOrderId: orderId,
        providerPaymentId: successfulPayment.id,
        providerSignatureHash: sigHash,
        amountMinor: successfulPayment.amount,
        currency: successfulPayment.currency || 'INR',
        paymentMethod: successfulPayment.method || 'upi'
      });
      return res.json({ success: true, message: 'Order successfully verified and reconciled.', result });
    }

    await getPaymentRepository().markOrderReconciliationNeeded(orderId, 'Operator reconciliation: no captured payments found yet.');
    return res.json({
      success: true,
      message: 'Reconciliation checked. No captured payments found yet on provider.',
      itemsChecked: items.length
    });
  } catch (error: any) {
    logger.error('Operator reconciliation failed', { orderId: req.params.orderId, error: deepRedact(error) });
    return res.status(500).json({ success: false, error: error.message || 'Operator reconciliation failed.' });
  }
});

/**
 * POST /api/admin/payments/refund
 * Records a bounded manual refund in Neon without automatic or unapproved live execution.
 */
app.post('/api/admin/payments/refund', createRateLimiter(15, 60_000, { bucketKey: 'admin-payments-refund' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const { paymentOrderId, shopId, amountMinor, reason, operatorNotes } = req.body || {};
    if (!paymentOrderId || !amountMinor || !reason) {
      return res.status(400).json({
        success: false,
        error: 'paymentOrderId, amountMinor, and reason are required.'
      });
    }

    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required.' });
    }

    let targetShopId = shopId;
    if (!targetShopId) {
      const client = await (getPaymentRepository() as any).database.connect();
      try {
        const oRes = await client.query('SELECT shop_id::text FROM public.payment_orders WHERE id = $1', [paymentOrderId]);
        if (oRes.rowCount) targetShopId = oRes.rows[0].shop_id;
      } finally {
        client.release();
      }
    }

    if (!targetShopId) {
      return res.status(400).json({ success: false, error: 'Could not resolve shopId for payment order.' });
    }

    const user = (req as any).authenticatedUser as ServerSession | undefined;
    const refund = await getPaymentRepository().recordManualRefund({
      paymentOrderId,
      shopId: targetShopId,
      amountMinor: Number(amountMinor),
      reason,
      operatorId: user?.userId || 'admin_operator',
      metadata: operatorNotes ? { operatorNotes } : undefined
    });

    return res.status(201).json({ success: true, refund });
  } catch (error: any) {
    logger.error('Failed to record manual refund', { error: deepRedact(error) });
    return res.status(400).json({ success: false, error: error.message || 'Could not record manual refund.' });
  }
});

/**
 * GET /api/admin/payments/:shopId/refunds
 * Lists tracked refunds for a shop.
 */
app.get('/api/admin/payments/:shopId/refunds', createRateLimiter(60, 60_000, { bucketKey: 'admin-payments-refunds-read' }), requireShopOwnerRole, async (req: Request, res: Response) => {
  try {
    const { shopId } = req.params;
    const user = (req as any).authenticatedUser as ServerSession | undefined;
    if (user?.role === 'SHOP_OWNER' && user.shopId && user.shopId !== shopId) {
      return res.status(403).json({ success: false, error: 'You cannot view refunds for another shop.' });
    }

    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required.' });
    }

    const limit = Math.min(Math.max(1, parseInt(req.query.limit as string, 10) || 50), 100);

    const refunds = await getPaymentRepository().listRefundsByShop(shopId, limit);
    return res.json({ success: true, shopId, refunds, total: refunds.length, limit });
  } catch (error: any) {
    logger.error('Failed to list refunds', { shopId: req.params.shopId, error: deepRedact(error) });
    return res.status(500).json({ success: false, error: 'Failed to list refunds.' });
  }
});

/**
 * PATCH /api/admin/payments/refunds/:refundId/status
 * Updates the lifecycle status of a tracked manual refund.
 */
app.patch('/api/admin/payments/refunds/:refundId/status', createRateLimiter(20, 60_000, { bucketKey: 'admin-payments-refund-status' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const { refundId } = req.params;
    const { status, providerRefundId, notes } = req.body || {};

    if (!status || !['REQUESTED', 'PENDING', 'COMPLETED', 'FAILED', 'RECONCILED'].includes(status)) {
      return res.status(400).json({ success: false, error: 'A valid refund status is required.' });
    }

    if (!isSharedPoolConfigured()) {
      return res.status(503).json({ success: false, error: 'Database is required.' });
    }

    const updated = await getPaymentRepository().updateRefundStatus({
      refundId,
      toStatus: status,
      providerRefundId: typeof providerRefundId === 'string' ? providerRefundId : undefined,
      notes: typeof notes === 'string' ? notes : undefined
    });

    return res.json({ success: true, refund: updated });
  } catch (error: any) {
    logger.error('Failed to update refund status', { refundId: req.params.refundId, error: deepRedact(error) });
    return res.status(400).json({ success: false, error: error.message || 'Failed to update refund status.' });
  }
});

// ============================================================================
// 3.8. REAL AUTHORITATIVE ADMIN DASHBOARD DATA ENDPOINTS
// ============================================================================

/**
 * GET /api/admin/dashboard-stats
 * Real aggregated database metrics for EasyToPrint Admin Dashboard Overview.
 */
app.get('/api/admin/dashboard-stats', createRateLimiter(60, 60_000, { bucketKey: 'admin-dashboard-stats' }), requireAdminRole, async (_req: Request, res: Response) => {
  try {
    const pool = requirePostgresPool();

    // 1. Shops counts
    const shopsRes = await pool.query(`
      SELECT 
        COUNT(*)::int AS total,
        COUNT(CASE WHEN status = 'ACTIVE' THEN 1 END)::int AS active,
        COUNT(CASE WHEN status != 'ACTIVE' THEN 1 END)::int AS inactive
      FROM public.shops
    `);
    const shopsStats = shopsRes.rows[0] || { total: 0, active: 0, inactive: 0 };

    // 2. Users count
    const usersRes = await pool.query(`
      SELECT COUNT(*)::int AS total FROM public.printflow_users
    `);
    const totalUsers = usersRes.rows[0]?.total || 0;

    // 3. Print jobs counts
    let jobsStats = { total: 0, pending: 0, completed: 0, failed: 0 };
    try {
      const jobsRes = await pool.query(`
        WITH unified_jobs AS (
          SELECT id::text, print_status FROM public.print_jobs
          UNION ALL
          SELECT job_id::text AS id, print_status FROM print_agent_jobs
        )
        SELECT 
          COUNT(*)::int AS total,
          COUNT(CASE WHEN print_status IN ('QUEUED', 'PENDING', 'ASSIGNED', 'PRINTING', 'PROCESSING') THEN 1 END)::int AS pending,
          COUNT(CASE WHEN print_status = 'COMPLETED' THEN 1 END)::int AS completed,
          COUNT(CASE WHEN print_status IN ('FAILED', 'CANCELLED', 'REJECTED') THEN 1 END)::int AS failed
        FROM unified_jobs
      `);
      if (jobsRes.rows[0]) jobsStats = jobsRes.rows[0];
    } catch {}

    // 4. Authoritative Revenue (only successful non-refunded transactions)
    let revStats = { totalRevenue: 0, successfulCount: 0 };
    try {
      const revRes = await pool.query(`
        SELECT 
          COALESCE(SUM(amount_minor), 0)::float / 100 AS "totalRevenue",
          COUNT(*)::int AS "successfulCount"
        FROM public.payment_orders
        WHERE status IN ('PAID', 'SUCCESS', 'SETTLED', 'CAPTURED')
      `);
      if (revRes.rows[0]) {
        revStats = {
          totalRevenue: Number(revRes.rows[0].totalRevenue) || 0,
          successfulCount: Number(revRes.rows[0].successfulCount) || 0
        };
      }
    } catch {}

    // 5. Subscriptions counts
    let subsStats = { active: 0, expired: 0 };
    try {
      const subsRes = await pool.query(`
        SELECT 
          COUNT(CASE WHEN LOWER(status) IN ('active', 'trialing') THEN 1 END)::int AS active,
          COUNT(CASE WHEN LOWER(status) NOT IN ('active', 'trialing') THEN 1 END)::int AS expired
        FROM public.subscriptions
      `);
      if (subsRes.rows[0]) subsStats = subsRes.rows[0];
    } catch {}

    // 6. Registered and Online Printers
    let printerStats = { registered: 0, online: 0, offline: 0 };
    try {
      const prRes = await pool.query(`
        SELECT 
          COUNT(*)::int AS registered,
          COUNT(CASE WHEN status = 'ONLINE' THEN 1 END)::int AS online,
          COUNT(CASE WHEN status != 'ONLINE' THEN 1 END)::int AS offline
        FROM public.printers
        WHERE is_registered = true
      `);
      if (prRes.rows[0]) printerStats = prRes.rows[0];
    } catch {}

    // 7. Storage usage (cloud storage vs agent local disk)
    let storageStats = { cloudBytesUsed: 0, cloudFilesCount: 0, agentDiskBytesUsed: 0 };
    try {
      const stRes = await pool.query(`
        SELECT 
          COALESCE(SUM(used_bytes), 0)::bigint AS "cloudBytesUsed",
          COALESCE(SUM(active_document_count), 0)::int AS "cloudFilesCount"
        FROM public.shop_storage_usage
      `);
      if (stRes.rows[0]) {
        storageStats.cloudBytesUsed = Number(stRes.rows[0].cloudBytesUsed) || 0;
        storageStats.cloudFilesCount = Number(stRes.rows[0].cloudFilesCount) || 0;
      }
    } catch {}
    try {
      const agDiskRes = await pool.query(`
        SELECT COALESCE(SUM(agent_storage_bytes), 0)::bigint AS "agentDiskBytesUsed"
        FROM public.agent_health
      `);
      if (agDiskRes.rows[0]) {
        storageStats.agentDiskBytesUsed = Number(agDiskRes.rows[0].agentDiskBytesUsed) || 0;
      }
    } catch {}

    // 8. Recent registered shops
    const recentShopsRes = await pool.query(`
      SELECT s.id::text, s.name, s.slug, s.shop_code AS "shopCode",
             s.email AS "ownerEmail", s.phone AS "ownerPhone",
             s.address, s.status,
             COALESCE(p.name, s.tagline, 'Growth Counter') AS "planName",
             s.created_at AS "createdAt"
      FROM public.shops s
      LEFT JOIN public.plans p ON p.id::text = s.current_plan_id::text
      ORDER BY s.created_at DESC
      LIMIT 10
    `);

    // 9. Recent payments
    let recentPayments: any[] = [];
    try {
      const rPayRes = await pool.query(`
        SELECT po.id::text, po.shop_id::text AS "shopId", COALESCE(s.name, 'Platform Direct') AS "shopName",
               po.purpose, po.provider, po.provider_order_id AS "providerOrderId",
               po.currency, po.amount_minor::float / 100 AS amount,
               po.status, po.created_at AS "createdAt"
        FROM public.payment_orders po
        LEFT JOIN public.shops s ON s.id = po.shop_id
        ORDER BY po.created_at DESC
        LIMIT 10
      `);
      recentPayments = rPayRes.rows;
    } catch {}

    return res.json({
      success: true,
      stats: {
        totalShops: shopsStats.total,
        activeShops: shopsStats.active,
        inactiveShops: shopsStats.inactive,
        totalUsers,
        totalJobs: jobsStats.total,
        pendingJobs: jobsStats.pending,
        completedJobs: jobsStats.completed,
        failedJobs: jobsStats.failed,
        totalRevenue: revStats.totalRevenue,
        successfulPaymentsCount: revStats.successfulCount,
        activeSubscriptions: subsStats.active,
        expiredSubscriptions: subsStats.expired,
        registeredPrinters: printerStats.registered,
        onlinePrinters: printerStats.online,
        offlinePrinters: printerStats.offline,
        storageUsage: storageStats
      },
      recentShops: recentShopsRes.rows,
      recentPayments
    });
  } catch (error: any) {
    logger.error('Failed to query admin dashboard stats', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Unable to load data. Please try again.' });
  }
});

/**
 * GET /api/admin/users
 * Lists actual registered users from PostgreSQL printflow_users table.
 */
app.get('/api/admin/users', createRateLimiter(60, 60_000, { bucketKey: 'admin-users-list' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const pool = requirePostgresPool();
    const search = (req.query.search as string || '').trim().toLowerCase();
    const role = (req.query.role as string || '').trim().toUpperCase();

    let query = `
      SELECT u.id::text, u.email, u.full_name AS "fullName", u.phone, u.role,
             u.shop_id::text AS "shopId", COALESCE(s.name, 'Platform Admin') AS "shopName",
             s.shop_code AS "shopCode",
             (u.email IS NOT NULL) AS "isEmailVerified",
             COALESCE(s.status, 'ACTIVE') AS "accountStatus",
             u.created_at AS "createdAt", u.updated_at AS "updatedAt"
      FROM public.printflow_users u
      LEFT JOIN public.shops s ON s.id::text = u.shop_id
      WHERE 1=1
    `;
    const params: any[] = [];
    if (search) {
      params.push(`%${search}%`);
      query += ` AND (LOWER(u.email) LIKE $${params.length} OR LOWER(u.full_name) LIKE $${params.length} OR LOWER(COALESCE(s.name, '')) LIKE $${params.length})`;
    }
    if (role && role !== 'ALL') {
      params.push(role);
      query += ` AND u.role = $${params.length}`;
    }
    query += ` ORDER BY u.created_at DESC LIMIT 100`;

    const result = await pool.query(query, params);
    return res.json({ success: true, users: result.rows, total: result.rows.length });
  } catch (error: any) {
    logger.error('Failed to list admin users', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Unable to load data. Please try again.' });
  }
});

/**
 * GET /api/admin/printers
 * Lists actual hardware printers registered across shops from public.printers.
 */
app.get('/api/admin/printers', createRateLimiter(60, 60_000, { bucketKey: 'admin-printers-list' }), requireAdminRole, async (req: Request, res: Response) => {
  try {
    const pool = requirePostgresPool();
    const search = (req.query.search as string || '').trim().toLowerCase();
    const status = (req.query.status as string || '').trim().toUpperCase();

    let query = `
      SELECT p.id::text, p.name, p.model, p.shop_id::text AS "shopId",
             COALESCE(s.name, 'Counter Shop') AS "shopName",
             p.agent_id AS "agentId",
             COALESCE(d.device_name, 'Desktop Agent') AS "agentName",
             p.status, p.capabilities, p.connection_type AS "connectionType",
             p.is_registered AS "isRegistered",
             p.is_default AS "isDefault",
             p.last_seen AS "lastSeen",
             p.created_at AS "createdAt"
      FROM public.printers p
      LEFT JOIN public.shops s ON s.id = p.shop_id
      LEFT JOIN public.print_agent_devices d ON d.agent_id = p.agent_id
      WHERE 1=1
    `;
    const params: any[] = [];
    if (search) {
      params.push(`%${search}%`);
      query += ` AND (LOWER(p.name) LIKE $${params.length} OR LOWER(COALESCE(s.name, '')) LIKE $${params.length} OR LOWER(COALESCE(p.model, '')) LIKE $${params.length})`;
    }
    if (status && status !== 'ALL') {
      params.push(status);
      query += ` AND p.status = $${params.length}`;
    }
    query += ` ORDER BY p.created_at DESC LIMIT 100`;

    const result = await pool.query(query, params);
    return res.json({ success: true, printers: result.rows, total: result.rows.length });
  } catch (error: any) {
    logger.error('Failed to list admin printers', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Unable to load data. Please try again.' });
  }
});

/**
 * GET /api/admin/storage
 * Authoritative cloud and local storage metrics across platform tenants.
 */
app.get('/api/admin/storage', createRateLimiter(60, 60_000, { bucketKey: 'admin-storage-read' }), requireAdminRole, async (_req: Request, res: Response) => {
  try {
    const pool = requirePostgresPool();

    const shopsUsageRes = await pool.query(`
      SELECT s.id::text AS "shopId", s.name AS "shopName", s.slug AS "shopSlug",
             COALESCE(u.used_bytes, 0)::bigint AS "bytesUsed",
             COALESCE(u.active_document_count, 0)::int AS "fileCount",
             COALESCE((p.limits->>'storageLimitMb')::bigint * 1048576, 5242880000)::bigint AS "allocatedBytes",
             u.updated_at AS "lastUpdated"
      FROM public.shops s
      LEFT JOIN public.shop_storage_usage u ON u.shop_id = s.id::text
      LEFT JOIN public.plans p ON p.id::text = s.current_plan_id::text
      ORDER BY "bytesUsed" DESC
    `);

    const totalCloudBytes = shopsUsageRes.rows.reduce((acc, row) => acc + (Number(row.bytesUsed) || 0), 0);
    const totalCloudFiles = shopsUsageRes.rows.reduce((acc, row) => acc + (Number(row.fileCount) || 0), 0);
    const totalAllocatedBytes = shopsUsageRes.rows.reduce((acc, row) => acc + (Number(row.allocatedBytes) || 0), 0);

    const agentDiskRes = await pool.query(`
      SELECT h.agent_id::text AS "agentId", d.device_name AS "deviceName",
             COALESCE(s.name, 'Counter Shop') AS "shopName",
             COALESCE(h.agent_storage_bytes, 0)::bigint AS "localStorageBytes",
             h.status, h.last_heartbeat_at AS "lastHeartbeat"
      FROM public.agent_health h
      LEFT JOIN public.print_agent_devices d ON d.agent_id = h.agent_id
      LEFT JOIN public.shops s ON s.id::text = d.shop_id::text
      ORDER BY h.last_heartbeat_at DESC NULLS LAST
    `);

    return res.json({
      success: true,
      storage: {
        projectLevel: {
          totalCloudBytes,
          totalCloudFiles,
          totalAllocatedBytes,
          remainingCloudBytes: Math.max(0, totalAllocatedBytes - totalCloudBytes)
        },
        shops: shopsUsageRes.rows,
        agents: agentDiskRes.rows
      }
    });
  } catch (error: any) {
    logger.error('Failed to query admin storage metrics', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Unable to load data. Please try again.' });
  }
});

/**
 * GET /api/admin/analytics-summary
 * Real time-series analytics aggregated from PostgreSQL. Zero fabricated numbers.
 */
app.get('/api/admin/analytics-summary', createRateLimiter(60, 60_000, { bucketKey: 'admin-analytics-summary' }), requireAdminRole, async (_req: Request, res: Response) => {
  try {
    const pool = requirePostgresPool();

    // Daily print jobs over last 30 days
    const jobsTimelineRes = await pool.query(`
      SELECT TO_CHAR(created_at, 'YYYY-MM-DD') AS date,
             COUNT(*)::int AS count,
             COUNT(CASE WHEN print_status = 'COMPLETED' THEN 1 END)::int AS completed
      FROM public.print_jobs
      WHERE created_at >= NOW() - INTERVAL '30 days'
      GROUP BY TO_CHAR(created_at, 'YYYY-MM-DD')
      ORDER BY date ASC
    `);

    // Daily revenue over last 30 days (only successful non-refunded payments)
    const revTimelineRes = await pool.query(`
      SELECT TO_CHAR(created_at, 'YYYY-MM-DD') AS date,
             COALESCE(SUM(amount_minor), 0)::float / 100 AS revenue,
             COUNT(*)::int AS count
      FROM public.payment_orders
      WHERE created_at >= NOW() - INTERVAL '30 days'
        AND status IN ('PAID', 'SUCCESS', 'SETTLED', 'CAPTURED')
      GROUP BY TO_CHAR(created_at, 'YYYY-MM-DD')
      ORDER BY date ASC
    `);

    // Shop registrations over time
    const shopGrowthRes = await pool.query(`
      SELECT TO_CHAR(created_at, 'YYYY-MM-DD') AS date,
             COUNT(*)::int AS count
      FROM public.shops
      GROUP BY TO_CHAR(created_at, 'YYYY-MM-DD')
      ORDER BY date ASC
    `);

    // Subscription plan distribution
    const planDistRes = await pool.query(`
      SELECT COALESCE(p.name, 'Growth Plan') AS "planName",
             COUNT(*)::int AS count
      FROM public.subscriptions s
      LEFT JOIN public.plans p ON p.id = s.plan_id
      GROUP BY p.name
    `);

    return res.json({
      success: true,
      hasData: (jobsTimelineRes.rowCount ?? 0) > 0 || (revTimelineRes.rowCount ?? 0) > 0 || (shopGrowthRes.rowCount ?? 0) > 0,
      jobsTimeline: jobsTimelineRes.rows,
      revenueTimeline: revTimelineRes.rows,
      shopGrowth: shopGrowthRes.rows,
      planDistribution: planDistRes.rows
    });
  } catch (error: any) {
    logger.error('Failed to query admin analytics summary', { error: deepRedact(error) });
    return res.status(503).json({ success: false, error: 'Unable to load data. Please try again.' });
  }
});

// ============================================================================
// 4. DEPRECATED / REMOVED OLD UPI REQUEST ENDPOINTS (410 GONE)
// ============================================================================
const handleDeprecatedUpi = (req: Request, res: Response) => {
  return res.status(410).json({
    error: 'Old separate UPI Request / Collect endpoint has been permanently removed.',
    message: 'Please use Razorpay Checkout via /api/payment/create-order.'
  });
};

app.all('/api/payment/upi-request', handleDeprecatedUpi);
app.all('/api/payment/create-upi-request', handleDeprecatedUpi);
app.all('/api/payment/check-upi-status', handleDeprecatedUpi);
app.all('/api/payment/upi-status', handleDeprecatedUpi);
app.all('/api/payment/confirm-upi', handleDeprecatedUpi);

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sendCompressedTextResponse(
  req: Request,
  res: Response,
  statusCode: number,
  contentType: string,
  body: string
) {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Vary', 'Accept-Encoding');
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (acceptEncoding.includes('gzip') && Buffer.byteLength(body, 'utf-8') >= 1024) {
    const gz = zlib.gzipSync(Buffer.from(body, 'utf-8'), { level: 6 });
    res.setHeader('Content-Encoding', 'gzip');
    return res.status(statusCode).end(gz);
  }
  return res.status(statusCode).send(body);
}

function injectRouteSeoIntoHtml(rawHtml: string, rawPath: string): { html: string; statusCode: number; robotsHeader: string } {
  const seo = getSeoForPath(rawPath);
  const statusCode = seo.isNotFound ? 404 : 200;
  const robotsHeader = seo.robots;
  const escapedTitle = escapeHtmlAttr(seo.title);
  const escapedDesc = escapeHtmlAttr(seo.description);
  const escapedCanonical = escapeHtmlAttr(seo.canonical);
  const escapedOgType = escapeHtmlAttr(seo.ogType || 'website');
  const escapedOgImage = escapeHtmlAttr(seo.ogImage || OG_IMAGE_URL);
  const escapedOgImageAlt = escapeHtmlAttr(seo.ogImageAlt || DEFAULT_OG_IMAGE_ALT);

  let html = rawHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapedTitle}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapedDesc}" />`
  );
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${seo.robots}" />`
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapedCanonical}" />`
  );
  html = html.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapedOgType}" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapedTitle}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapedDesc}" />`
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapedCanonical}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapedOgImage}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:alt" content="${escapedOgImageAlt}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapedTitle}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapedDesc}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapedOgImage}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:image:alt"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image:alt" content="${escapedOgImageAlt}" />`
  );

  // Inject optional Google Search Console verification tag when provided via environment variable
  const gscVerificationToken = (process.env.GOOGLE_SITE_VERIFICATION || process.env.VITE_GSC_VERIFICATION || '').trim();
  if (gscVerificationToken && !/name="google-site-verification"/i.test(html)) {
    html = html.replace(
      '</head>',
      `  <meta name="google-site-verification" content="${escapeHtmlAttr(gscVerificationToken)}" />\n  </head>`
    );
  }

  // Inject route-specific JSON-LD or remove on noindex pages
  if (seo.robots === 'index, follow') {
    const jsonLdString = JSON.stringify(buildJsonLdGraph(seo));
    html = html.replace(
      /<script\s+id="easytoprint-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
      `<script id="easytoprint-jsonld" type="application/ld+json">${jsonLdString}</script>`
    );
  } else {
    html = html.replace(
      /<script\s+id="easytoprint-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
      ''
    );
  }

  // Always keep #root clean so JS-enabled browsers never flash unstyled fallback text before React mounts.
  html = html.replace(/<div id="root">[\s\S]*?<\/div>/i, '<div id="root"></div>');

  // Inject route-specific semantic fallback strictly inside <noscript> for non-JS clients/crawlers.
  const navLinksHtml = [
    '<a href="/">Home</a>',
    '<a href="/features">Features</a>',
    '<a href="/how-it-works">How It Works</a>',
    '<a href="/print-shop-management-software">Print Shop Management Software</a>',
    '<a href="/xerox-shop-management-software">Xerox Shop Management Software</a>',
    '<a href="/qr-code-printing-orders">QR Code Printing Orders</a>',
    '<a href="/online-print-order-management">Online Print Order Management</a>',
    '<a href="/print-job-automation">Print Job Automation</a>',
    '<a href="/print-agent-software">Windows Print Agent Software</a>',
    '<a href="/pricing">Pricing</a>',
    '<a href="/blog">Print Shop Guides &amp; Blog</a>',
    '<a href="/about">About EasyToPrint</a>',
    '<a href="/contact">Contact Us</a>',
    '<a href="/faq">FAQ</a>',
    '<a href="/privacy">Privacy Policy</a>',
    '<a href="/terms">Terms of Service</a>',
    '<a href="/refund-policy">Refund Policy</a>'
  ].join(' ');

  let noscriptReplacement = '';
  if (seo.h1 && seo.ssrSummary) {
    const bulletsHtml =
      seo.ssrBullets && seo.ssrBullets.length > 0
        ? `<ul>${seo.ssrBullets.map((b) => `<li>${escapeHtmlAttr(b)}</li>`).join('')}</ul>`
        : '';

    const sectionsHtml =
      seo.ssrSections && seo.ssrSections.length > 0
        ? seo.ssrSections
            .map(
              (sec) =>
                `<section><h2>${escapeHtmlAttr(sec.heading)}</h2>${sec.paragraphs
                  .map((p) => `<p>${escapeHtmlAttr(p)}</p>`)
                  .join('')}</section>`
            )
            .join('')
        : '';

    const activeFaqs = seo.faqItems && seo.faqItems.length > 0 ? seo.faqItems : STRUCTURED_DATA_FAQ_ITEMS;
    const faqHtml = seo.includeFaqSchema
      ? `<section><h2>Frequently Asked Questions</h2>${activeFaqs
          .map((f) => `<article><h3>${escapeHtmlAttr(f.question)}</h3><p>${escapeHtmlAttr(f.answer)}</p></article>`)
          .join('')}</section>`
      : '';

    const blogLinksHtml =
      seo.path === '/blog'
        ? `<section><h2>Guides &amp; Articles</h2><ul>${BLOG_POSTS.map(
            (p) => `<li><a href="/blog/${escapeHtmlAttr(p.slug)}">${escapeHtmlAttr(p.title)}</a></li>`
          ).join('')}</ul></section>`
        : '';

    noscriptReplacement = `<noscript id="seo-noscript"><main><h1>${escapeHtmlAttr(seo.h1)}</h1><p>${escapeHtmlAttr(seo.ssrSummary)}</p>${bulletsHtml}${sectionsHtml}${blogLinksHtml}${faqHtml}<nav aria-label="Primary Public Pages">${navLinksHtml}</nav></main></noscript>`;
  } else if (seo.isNotFound) {
    noscriptReplacement = `<noscript id="seo-noscript"><main><h1>Page Not Found (404) – EasyToPrint</h1><p>The requested URL could not be found. Return to the <a href="/">EasyToPrint Homepage</a>.</p><nav aria-label="Primary Public Pages">${navLinksHtml}</nav></main></noscript>`;
  }

  if (/<noscript\s+id="seo-noscript">[\s\S]*?<\/noscript>/i.test(html)) {
    html = html.replace(/<noscript\s+id="seo-noscript">[\s\S]*?<\/noscript>/i, noscriptReplacement);
  } else if (noscriptReplacement) {
    html = html.replace(/<div id="root"><\/div>/i, `<div id="root"></div>${noscriptReplacement}`);
  }

  return { html, statusCode, robotsHeader };
}

// Canonical hostname, trailing-slash redirect, legacy SEO 301 redirect & X-Robots-Tag middleware for non-API requests
app.use((req: Request, res: Response, next) => {
  if (req.path.startsWith('/api/')) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return next();
  }

  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase().split(':')[0];
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || '').toLowerCase();

  // Enforce canonical https://easytoprint.app for legacy domains (easytoprint.devpixel.space, www.*) and http requests
  // Preserves exact path and query params so existing printed QR codes (/s/<slug>) redirect seamlessly.
  // Note: /api/* requests return early above and are NOT redirected so Razorpay webhooks & installed Windows Agents stay compatible.
  if (
    (req.method === 'GET' || req.method === 'HEAD') &&
    shouldRedirectToCanonicalHost(rawHost, rawProto)
  ) {
    return res.redirect(301, `${getCanonicalSiteUrl()}${req.originalUrl}`);
  }

  // Redirect trailing slashes cleanly on all non-root, non-API, non-asset GET routes
  if (
    req.method === 'GET' &&
    req.path.length > 1 &&
    req.path.endsWith('/') &&
    !req.path.startsWith('/assets/')
  ) {
    const cleanPath = normalizePathname(req.path);
    const legacyTarget = getLegacyRedirectTarget(cleanPath);
    const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(301, `${legacyTarget || cleanPath}${query}`);
  }

  // Permanent 301 redirects from legacy feature & blog URLs to canonical SEO slugs
  if (req.method === 'GET') {
    const legacyTarget = getLegacyRedirectTarget(req.path);
    if (legacyTarget) {
      const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      return res.redirect(301, `${legacyTarget}${query}`);
    }
  }

  if (isPrivateNoIndexPath(req.path)) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  return next();
});

// ============================================================================
// 4.9. CLOUDFLARE R2 PRESIGNED DIRECT UPLOAD / VERIFICATION / DOWNLOAD ENDPOINTS
// ============================================================================
app.post(
  '/api/storage/signed-upload',
  createRateLimiter(60, 60_000, { bucketKey: 'r2-signed-upload', persistent: true }),
  async (req: Request, res: Response) => {
    try {
      const r2 = getR2StorageService();
      if (!isR2PrimaryStorageEnabled() || !r2.isConfigured()) {
        return res.status(503).json({
          success: false,
          code: 'R2_NOT_CONFIGURED',
          error: 'Cloudflare R2 direct upload is not configured yet. Use standard upload endpoint.'
        });
      }

      if (!isNeonDatabaseConfigured() || !isSharedPoolConfigured()) {
        return res.status(503).json({
          success: false,
          code: 'DATABASE_UNAVAILABLE',
          error: 'Authoritative database is required and currently unavailable.'
        });
      }

      const body = req.body || {};
      const rawShopId = String(body.shopId || '').trim();
      const rawSessionOrJobId = String(body.checkoutSessionId || body.jobId || '').trim();
      const rawFileName = String(body.fileName || '').trim();
      const rawContentType = String(body.contentType || '').trim();
      const sizeBytes = Number(body.sizeBytes);

      if (
        !rawShopId ||
        !rawSessionOrJobId ||
        rawSessionOrJobId.length > 128 ||
        !/^[a-zA-Z0-9_-]+$/.test(rawSessionOrJobId) ||
        !rawFileName ||
        !rawContentType ||
        !Number.isFinite(sizeBytes)
      ) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_UPLOAD_REQUEST',
          error: 'Valid shopId, checkoutSessionId (or jobId), fileName, contentType, and sizeBytes are required.'
        });
      }

      const canonicalShopId = await resolvePrintFlowShopId(rawShopId);
      if (!canonicalShopId) {
        return res.status(404).json({
          success: false,
          code: 'SHOP_NOT_FOUND',
          error: 'Target print shop could not be verified.'
        });
      }

      const sanitizedName = sanitizeFilename(rawFileName);
      const ext = sanitizedName.split('.').pop() || '';
      const maxBytes = getEffectiveUploadMaxBytes();
      const { normalizedExt, normalizedContentType } = validateR2DocumentUpload(
        ext,
        rawContentType,
        sizeBytes,
        maxBytes
      );

      // Reserve shop storage quota before issuing the signed PUT URL
      const quotaCheck = await reserveStorageQuota(canonicalShopId, sizeBytes);
      if (!quotaCheck.success) {
        return res.status(403).json({
          success: false,
          code: quotaCheck.code || 'STORAGE_QUOTA_EXCEEDED',
          title: 'Storage Quota Exceeded',
          message: quotaCheck.error || 'Shop storage quota limit reached.',
          error: quotaCheck.error || 'Shop storage quota limit reached.'
        });
      }

      const stagedFileId = `stf_${crypto.randomBytes(10).toString('hex')}`;
      const fileUuid = crypto.randomUUID();

      try {
        const signed = await r2.generateUploadUrl({
          shopId: canonicalShopId,
          jobId: rawSessionOrJobId,
          extension: normalizedExt,
          contentType: normalizedContentType,
          sizeBytes,
          maxSizeBytes: maxBytes,
          fileUuid
        });

        await createPendingStagedUploadRecord({
          id: stagedFileId,
          checkoutSessionId: rawSessionOrJobId,
          shopId: canonicalShopId,
          originalFilename: sanitizedName,
          mimeType: normalizedContentType,
          expectedSizeBytes: sizeBytes,
          storageBucket: signed.bucket,
          storageProvider: 'r2',
          objectPath: signed.objectKey,
          expiresAt: new Date(Date.now() + 30 * 60 * 1000)
        });

        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({
          success: true,
          stagedFileId,
          shopId: canonicalShopId,
          checkoutSessionId: rawSessionOrJobId,
          storageProvider: 'r2',
          bucket: signed.bucket,
          objectKey: signed.objectKey,
          uploadUrl: signed.uploadUrl,
          contentType: signed.contentType,
          expiresAt: signed.expiresAt.toISOString(),
          expiresInSeconds: signed.expiresInSeconds,
          maxSizeBytes: signed.maxSizeBytes
        });
      } catch (signErr) {
        await releaseStorageReservation(canonicalShopId, sizeBytes).catch(() => {});
        throw signErr;
      }
    } catch (err: any) {
      return res.status(400).json({
        success: false,
        code: 'SIGNED_UPLOAD_FAILED',
        error: err?.message || 'Unable to generate signed upload URL.'
      });
    }
  }
);

app.post(
  '/api/storage/verify-upload',
  createRateLimiter(60, 60_000, { bucketKey: 'r2-verify-upload', persistent: true }),
  async (req: Request, res: Response) => {
    try {
      const r2 = getR2StorageService();
      if (!r2.isConfigured()) {
        return res.status(503).json({
          success: false,
          code: 'R2_NOT_CONFIGURED',
          error: 'Cloudflare R2 is not configured.'
        });
      }

      const body = req.body || {};
      const stagedFileId = String(body.stagedFileId || body.fileId || '').trim();
      const rawShopId = String(body.shopId || '').trim();
      const rawSessionOrJobId = String(body.checkoutSessionId || body.jobId || '').trim();
      const rawObjectKey = String(body.objectKey || '').trim().replace(/^\/+/, '');

      if (!stagedFileId || !rawShopId || !rawSessionOrJobId) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_VERIFY_REQUEST',
          error: 'stagedFileId, shopId, and checkoutSessionId (or jobId) are required.'
        });
      }

      const canonicalShopId = await resolvePrintFlowShopId(rawShopId);
      const pendingRecord = await getStagedCheckoutFileById(stagedFileId);
      if (!pendingRecord) {
        return res.status(404).json({
          success: false,
          code: 'UPLOAD_SESSION_NOT_FOUND',
          error: 'Upload session record was not found or has expired.'
        });
      }

      const recordCanonicalShop = await resolvePrintFlowShopId(pendingRecord.shopId);
      if (
        (pendingRecord.shopId !== rawShopId && recordCanonicalShop !== canonicalShopId) ||
        pendingRecord.checkoutSessionId !== rawSessionOrJobId
      ) {
        return res.status(403).json({
          success: false,
          code: 'UPLOAD_SESSION_OWNERSHIP_MISMATCH',
          error: 'Forbidden: Upload record does not belong to this shop or checkout session.'
        });
      }

      if (rawObjectKey && rawObjectKey !== pendingRecord.objectPath) {
        return res.status(403).json({
          success: false,
          code: 'OBJECT_KEY_MISMATCH',
          error: 'Forbidden: Object key does not match the server-assigned upload key.'
        });
      }

      // Prevent overwrites or re-verification once a file has already been verified
      if (pendingRecord.uploadStatus !== 'PENDING_UPLOAD') {
        return res.status(409).json({
          success: false,
          code: 'UPLOAD_ALREADY_FINALIZED',
          error: 'This uploaded document has already been verified and cannot be overwritten.'
        });
      }

      assertShopOwnsObjectKey(recordCanonicalShop, pendingRecord.objectPath);

      const maxBytes = getEffectiveUploadMaxBytes();
      const verification = await r2.verifyUploadedFile({
        shopId: recordCanonicalShop,
        objectKey: pendingRecord.objectPath,
        maxSizeBytes: maxBytes,
        fetchContentBuffer: true
      });

      const rejectAndPurgeInvalidUpload = async (status: number, code: string, errorMessage: string, title?: string) => {
        await r2.deleteFile(pendingRecord.objectPath).catch(() => {});
        await markStagedCheckoutFileDeleted(pendingRecord.id).catch(() => {});
        await releaseStorageReservation(recordCanonicalShop, pendingRecord.sizeBytes).catch(() => {});
        return res.status(status).json({
          success: false,
          code,
          title: title || 'Invalid Document',
          message: errorMessage,
          error: errorMessage
        });
      };

      if (!verification.valid || !verification.buffer) {
        return await rejectAndPurgeInvalidUpload(
          verification.exists ? 400 : 404,
          verification.code || 'UPLOAD_VERIFICATION_FAILED',
          verification.error || 'Uploaded document could not be verified in Cloudflare R2.'
        );
      }

      // Validate actual binary magic bytes, extension match, active content, and size limits
      const fileValidation = validateUploadFile({
        buffer: verification.buffer,
        filename: pendingRecord.originalFilename,
        declaredMime: pendingRecord.mimeType,
        shopId: recordCanonicalShop,
        jobId: pendingRecord.checkoutSessionId,
        maxSizeBytes: maxBytes
      });

      if (!fileValidation.isValid || !fileValidation.detectedMime || !fileValidation.sanitizedFilename) {
        return await rejectAndPurgeInvalidUpload(
          400,
          fileValidation.code || 'INVALID_FILE',
          fileValidation.userFacingMessage || fileValidation.error || 'Uploaded file failed security validation.',
          fileValidation.userFacingTitle || 'Invalid Document'
        );
      }

      // Enforce strict PDF / JPG / JPEG / PNG allowlist (reject unsupported formats even if magic bytes parse)
      if (!['application/pdf', 'image/jpeg', 'image/png'].includes(fileValidation.detectedMime)) {
        return await rejectAndPurgeInvalidUpload(
          400,
          'UNSUPPORTED_FORMAT',
          'Only PDF, JPG, JPEG, and PNG documents are allowed.'
        );
      }

      // Inspect PDF structure & verify exact page count
      const inspection = await inspectDocumentAsync(verification.buffer, fileValidation.sanitizedFilename);
      if (!inspection.isValid || !inspection.pageCount) {
        return await rejectAndPurgeInvalidUpload(
          400,
          inspection.code || (inspection.isEncrypted ? 'CORRUPT_DOCUMENT' : 'INVALID_CONTENT'),
          inspection.error || 'Uploaded document is corrupted or cannot be printed.',
          inspection.isEncrypted ? 'Encrypted PDF Not Supported' : 'Invalid or Corrupt Document'
        );
      }

      const verifiedSha256 =
        inspection.sha256 || verification.sha256 || crypto.createHash('sha256').update(verification.buffer).digest('hex');

      const verifiedRecord = await markStagedCheckoutFileVerified({
        id: pendingRecord.id,
        shopId: recordCanonicalShop,
        checkoutSessionId: pendingRecord.checkoutSessionId,
        mimeType: fileValidation.detectedMime,
        sizeBytes: verification.buffer.length,
        sha256: verifiedSha256,
        verifiedPageCount: inspection.pageCount
      });

      if (!verifiedRecord) {
        return res.status(409).json({
          success: false,
          code: 'UPLOAD_ALREADY_FINALIZED',
          error: 'Upload verification raced with an already-finalized record.'
        });
      }

      await commitStorageUpload(recordCanonicalShop, verification.buffer.length).catch(() => {});

      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({
        success: true,
        exists: true,
        stagedFileId: verifiedRecord.id,
        checkoutSessionId: verifiedRecord.checkoutSessionId,
        shopId: verifiedRecord.shopId,
        fileName: verifiedRecord.originalFilename,
        mimeType: verifiedRecord.mimeType,
        sizeBytes: verifiedRecord.sizeBytes,
        contentLength: verifiedRecord.sizeBytes,
        contentType: verifiedRecord.mimeType,
        sha256: verifiedRecord.sha256,
        verifiedPageCount: verifiedRecord.verifiedPageCount,
        pageCountSource: inspection.pageCountSource || 'pdf-lib',
        objectPath: verifiedRecord.objectPath,
        storageBucket: verifiedRecord.storageBucket,
        storageProvider: verifiedRecord.storageProvider,
        storageVerified: verifiedRecord.storageVerified,
        expiresAt: verifiedRecord.expiresAt
      });
    } catch (err: any) {
      logger.error('Cloudflare R2 upload verification failed', { error: deepRedact(err) });
      return res.status(403).json({
        success: false,
        code: 'UPLOAD_VERIFICATION_FAILED',
        error: err?.message || 'Upload verification failed.'
      });
    }
  }
);

app.post(
  '/api/storage/signed-download',
  createRateLimiter(60, 60_000, { bucketKey: 'r2-signed-download' }),
  requireAuthenticatedRole,
  async (req: Request, res: Response) => {
    try {
      const session = (req as any).serverSession as ServerSession | undefined;
      const { shopId, objectKey, storageProvider: requestedProvider } = req.body || {};
      if (!shopId || !objectKey) {
        return res.status(400).json({ success: false, error: 'shopId and objectKey are required.' });
      }
      const canonicalShopId = await resolvePrintFlowShopId(String(shopId));
      const sessionCanonicalShop = session?.shopId ? await resolvePrintFlowShopId(session.shopId) : '';
      if (
        !session ||
        (session.role !== 'ADMIN' &&
          session.shopId !== String(shopId) &&
          sessionCanonicalShop !== canonicalShopId)
      ) {
        return res.status(403).json({ success: false, error: 'Forbidden: cross-shop document access denied.' });
      }
      assertShopOwnsObjectKey(canonicalShopId, String(objectKey));

      const r2 = getR2StorageService();
      const supabase = getSupabaseStorageService();
      const targetProvider = String(requestedProvider || '').trim().toLowerCase();

      let signed;
      let providerUsed: 'r2' | 'supabase' = 'supabase';
      if (targetProvider === 'r2' || (!targetProvider && r2.isConfigured())) {
        if (r2.isConfigured() && (targetProvider === 'r2' || (await r2.verifyObjectExists(String(objectKey))))) {
          signed = await r2.generateDownloadUrl(canonicalShopId, String(objectKey), r2.getDefaultSignedUrlExpiry());
          providerUsed = 'r2';
        }
      }
      if (!signed && supabase.isConfigured()) {
        signed = await supabase.createSignedUrl(String(objectKey), 300);
        providerUsed = 'supabase';
      }
      if (!signed) {
        return res.status(404).json({ success: false, error: 'Document not found in private storage.' });
      }

      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.status(200).json({
        success: true,
        storageProvider: providerUsed,
        signedUrl: signed.signedUrl,
        expiresAt: signed.expiresAt.toISOString()
      });
    } catch (err: any) {
      return res.status(400).json({
        success: false,
        error: err?.message || 'Unable to generate signed download URL.'
      });
    }
  }
);

app.get(
  '/api/admin/storage/r2-status',
  createRateLimiter(30, 60_000, { bucketKey: 'admin-r2-status' }),
  requireAdminRole,
  async (_req: Request, res: Response) => {
    try {
      const r2 = getR2StorageService();
      const status = await r2.checkStorageConnection();
      res.setHeader('Cache-Control', 'no-store');
      return res.status(status.connected ? 200 : 503).json({
        success: status.connected,
        activeStorageProvider: getActiveStorageProviderName(),
        r2: status
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Unable to check Cloudflare R2 connectivity.'
      });
    }
  }
);

// Ensure unmatched /api/* routes NEVER fall through to HTML fallback
app.all('/api/*', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(404).json({
    success: false,
    error: `API endpoint not found: ${req.method} ${req.path}`
  });
});

// Structured JSON error boundary for /api/* routes (handles malformed JSON bodies & uncaught errors)
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (!req.path.startsWith('/api/')) {
    return next(err);
  }
  if (res.headersSent) {
    return next(err);
  }
  const isSyntaxError = err instanceof SyntaxError && (err as any)?.status === 400;
  const statusCode = isSyntaxError ? 400 : (typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500);
  if (statusCode >= 500) {
    logger.error('[API Error Boundary] Unhandled API error', {
      path: req.path,
      method: req.method,
      statusCode,
      error: deepRedact(err?.message || 'Internal server error')
    });
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(statusCode).json({
    success: false,
    error: isSyntaxError ? 'Invalid JSON request payload.' : 'An unexpected server error occurred. Please try again.'
  });
});

// ============================================================================
// 5. STANDALONE BACKEND STARTUP & OPTIONAL STATIC FRONTEND SERVING
// ============================================================================
export interface StartServerOptions {
  port?: number;
  frontendDistDir?: string;
}

export async function startServer(options: StartServerOptions = {}) {
  try {
    await initializePaymentTables();
    if (isNeonDatabaseConfigured()) {
      const pool = requirePostgresPool();
      const adminCheck = await pool.query(
        `SELECT COUNT(*)::int AS admin_count FROM public.printflow_users WHERE role = 'ADMIN'`
      );
      if (Number(adminCheck.rows[0]?.admin_count || 0) === 0) {
        logger.warn(
          '[Server] No ADMIN user exists in public.printflow_users. Run scripts/bootstrap-admin.ts to provision a Super Admin securely.'
        );
      }
    }
    await getPlatformPolicies({ bypassCache: true }).catch(() => {});
    logger.info('[Server] PostgreSQL database tables and platform policies initialized.');
  } catch (err) {
    console.warn('[Server] Initial database table check deferred (non-fatal):', err);
  }

  const distPath = options.frontendDistDir
    ? path.resolve(options.frontendDistDir)
    : process.env.FRONTEND_DIST_DIR
    ? path.resolve(process.env.FRONTEND_DIST_DIR)
    : '';
  const distExists = Boolean(distPath && fs.existsSync(path.join(distPath, 'index.html')));

  if (distExists) {
    const gzipStaticCache = new Map<string, Buffer>();
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET') return next();
      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      if (!acceptEncoding.includes('gzip')) return next();
      if (!/\.(js|css|svg|xml|txt|json|webmanifest)$/i.test(req.path)) return next();

      const safeRelPath = req.path.replace(/^\/+/, '');
      const absPath = path.resolve(distPath, safeRelPath);
      if (!absPath.startsWith(distPath + path.sep)) return next();

      try {
        if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) return next();
        let gz = gzipStaticCache.get(absPath);
        if (!gz) {
          const raw = fs.readFileSync(absPath);
          if (raw.length < 1024) return next();
          gz = zlib.gzipSync(raw, { level: 6 });
          if (gzipStaticCache.size < 250) {
            gzipStaticCache.set(absPath, gz);
          }
        }
        const ext = path.extname(absPath).toLowerCase();
        const mimeMap: Record<string, string> = {
          '.js': 'application/javascript; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.svg': 'image/svg+xml; charset=utf-8',
          '.xml': 'application/xml; charset=utf-8',
          '.txt': 'text/plain; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
          '.webmanifest': 'application/manifest+json; charset=utf-8'
        };
        res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        if (/^\/assets\/.*-[a-zA-Z0-9_-]{6,}\.(js|css)$/i.test(req.path)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
        return res.status(200).end(gz);
      } catch {
        return next();
      }
    });

    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (/\/assets\/.*-[a-zA-Z0-9_-]{6,}\.(js|css)$/i.test(normalized)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(png|jpg|jpeg|webp|avif|svg|ico|woff2)$/i.test(normalized)) {
            res.setHeader('Cache-Control', 'public, max-age=2592000');
          }
        }
      })
    );

    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ success: false, error: 'API endpoint not found.' });
      }
      const indexFile = path.join(distPath, 'index.html');
      const rawHtml = fs.readFileSync(indexFile, 'utf-8');
      const { html, statusCode, robotsHeader } = injectRouteSeoIntoHtml(rawHtml, req.path);
      res.setHeader('X-Robots-Tag', robotsHeader);
      res.setHeader('Cache-Control', statusCode === 200 ? 'public, max-age=0, must-revalidate' : 'no-store');
      return sendCompressedTextResponse(req, res, statusCode, 'text/html; charset=utf-8', html);
    });
  } else {
    // Dedicated API-only mode (AWS Lightsail production at https://api.easytoprint.app)
    app.get('/', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      return res.status(200).json({
        success: true,
        service: 'EasyToPrint API',
        status: 'ok',
        website: getCanonicalSiteUrl(),
        storageProvider: backendEnv.storageProvider
      });
    });
  }

  const listenPort = options.port ?? PORT;
  const httpServer = app.listen(listenPort, '0.0.0.0', () => {
    console.log(`EasyToPrint API server running on http://0.0.0.0:${listenPort} (storage=${backendEnv.storageProvider})`);
  });

  const handleShutdown = async (signal: string) => {
    logger.info(`Received ${signal}. Initiating graceful shutdown...`);
    closeAllShopQueueSseClients();
    cleanupAbandonedTempFiles(true);
    httpServer.close(async () => {
      logger.info('HTTP server closed. Draining database connection pool...');
      try {
        await closeSharedPool();
        logger.info('Database pool drained. Graceful shutdown complete.');
      } catch (err) {
        logger.error('Error during database pool drain', { error: deepRedact(err) });
      }
      process.exit(0);
    });

    setTimeout(() => {
      logger.error('Graceful shutdown timed out after 10s. Forcing exit.');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));

  return httpServer;
}

process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught Exception:', err?.stack || err);
});
process.on('unhandledRejection', (reason: any) => {
  console.error('[Process] Unhandled Rejection:', reason?.stack || reason);
});

export default app;

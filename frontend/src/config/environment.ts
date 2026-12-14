/**
 * Centralized Frontend Environment Configuration (Vite)
 *
 * Single source of truth for public EasyToPrint runtime URLs.
 * - Production website:   https://easytoprint.app
 * - Production API base:  https://api.easytoprint.app/api
 * - Production Socket:    https://api.easytoprint.app
 * - Official Webhook URL: https://easytoprint.app/api/payment/webhook
 *
 * SECURITY: Only public `VITE_*` variables are read here. Private backend secrets
 * (DATABASE_URL, JWT_SECRET, Razorpay secrets, R2 credentials, SMTP passwords, etc.)
 * are strictly excluded from frontend code.
 */

export const OFFICIAL_PRODUCTION_APP_URL = 'https://easytoprint.app';
export const OFFICIAL_PRODUCTION_API_ORIGIN = 'https://api.easytoprint.app';
export const OFFICIAL_PRODUCTION_API_URL = 'https://api.easytoprint.app/api';
export const OFFICIAL_PRODUCTION_SOCKET_URL = 'https://api.easytoprint.app';
export const OFFICIAL_WEBHOOK_URL = 'https://easytoprint.app/api/payment/webhook';

export interface FrontendEnvironment {
  appName: string;
  appEnv: 'development' | 'staging' | 'production';
  appUrl: string;
  apiUrl: string;
  apiOrigin: string;
  socketUrl: string;
  isProduction: boolean;
  isDevelopment: boolean;
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]']);

function readViteEnv(): Record<string, string | undefined> {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    if (metaEnv && typeof metaEnv === 'object') {
      return metaEnv;
    }
  } catch {
    // Non-Vite Node/test runtime fallback
  }
  return {};
}

function stripTrailingSlashes(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

export function stripApiSuffix(rawUrl: string): string {
  const clean = stripTrailingSlashes(rawUrl);
  return clean.replace(/\/api$/i, '');
}

export function ensureApiSuffix(rawUrl: string): string {
  const origin = stripApiSuffix(rawUrl);
  return origin ? `${origin}/api` : '/api';
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    LOCAL_HOSTNAMES.has(lower) ||
    /^192\.168\./.test(lower) ||
    /^10\./.test(lower) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)
  );
}

function isSameOriginPreviewHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower.endsWith('.run.app') ||
    lower.endsWith('.aistudio.google') ||
    lower.endsWith('.googleusercontent.com')
  );
}

/**
 * Validates and resolves the active frontend runtime configuration.
 * Guards against Mixed Content (`http://` on `https://` pages) and prevents
 * `localhost` URLs from leaking into production builds.
 */
export function resolveFrontendEnvironment(): FrontendEnvironment {
  const raw = readViteEnv();
  const mode = (raw.VITE_APP_ENV || raw.MODE || 'production').toLowerCase();
  const appEnv: FrontendEnvironment['appEnv'] =
    mode === 'development' || mode === 'dev'
      ? 'development'
      : mode === 'staging'
      ? 'staging'
      : 'production';

  const appName = (raw.VITE_APP_NAME || 'EasyToPrint').trim() || 'EasyToPrint';
  const loc = typeof window !== 'undefined' && window.location ? window.location : null;
  const pageHost = (loc?.hostname || '').toLowerCase();
  const isPageLocal = pageHost ? isLocalHostname(pageHost) : appEnv === 'development';
  const isPreviewHost = pageHost ? isSameOriginPreviewHost(pageHost) : false;

  const rawAppUrl = stripTrailingSlashes(raw.VITE_APP_URL || '');
  const rawApiInput = stripTrailingSlashes(raw.VITE_API_URL || raw.VITE_API_BASE_URL || '');
  const rawSocketInput = stripTrailingSlashes(raw.VITE_SOCKET_URL || '');

  // In single-origin cloud preview environments (e.g. AI Studio .run.app), route API calls to same origin
  if (isPreviewHost && loc) {
    const previewOrigin = stripTrailingSlashes(loc.origin);
    return {
      appName,
      appEnv,
      appUrl: previewOrigin,
      apiOrigin: previewOrigin,
      apiUrl: `${previewOrigin}/api`,
      socketUrl: previewOrigin,
      isProduction: false,
      isDevelopment: true,
    };
  }

  const sameLocalOrigin = isPageLocal && loc ? stripTrailingSlashes(loc.origin) : '';

  let resolvedAppUrl = rawAppUrl || sameLocalOrigin || OFFICIAL_PRODUCTION_APP_URL;
  let resolvedApiOrigin = stripApiSuffix(
    rawApiInput || sameLocalOrigin || OFFICIAL_PRODUCTION_API_ORIGIN
  );
  let resolvedSocketUrl = stripApiSuffix(rawSocketInput || resolvedApiOrigin);

  // Enforce production URL safety when running on a public HTTPS origin
  if (!isPageLocal && loc) {
    try {
      const apiParsed = new URL(resolvedApiOrigin, loc.origin);
      if (isLocalHostname(apiParsed.hostname) || apiParsed.hostname === 'printflow.devpixel.space') {
        resolvedApiOrigin = OFFICIAL_PRODUCTION_API_ORIGIN;
      } else if (loc.protocol === 'https:' && apiParsed.protocol === 'http:') {
        apiParsed.protocol = 'https:';
        resolvedApiOrigin = stripTrailingSlashes(apiParsed.origin);
      } else {
        resolvedApiOrigin = stripTrailingSlashes(apiParsed.origin);
      }
    } catch {
      resolvedApiOrigin = OFFICIAL_PRODUCTION_API_ORIGIN;
    }

    try {
      const socketParsed = new URL(resolvedSocketUrl, loc.origin);
      if (isLocalHostname(socketParsed.hostname) || socketParsed.hostname === 'printflow.devpixel.space') {
        resolvedSocketUrl = OFFICIAL_PRODUCTION_SOCKET_URL;
      } else if (loc.protocol === 'https:' && socketParsed.protocol === 'http:') {
        socketParsed.protocol = 'https:';
        resolvedSocketUrl = stripTrailingSlashes(socketParsed.origin);
      } else {
        resolvedSocketUrl = stripTrailingSlashes(socketParsed.origin);
      }
    } catch {
      resolvedSocketUrl = OFFICIAL_PRODUCTION_SOCKET_URL;
    }

    try {
      const appParsed = new URL(resolvedAppUrl, loc.origin);
      if (isLocalHostname(appParsed.hostname)) {
        resolvedAppUrl = OFFICIAL_PRODUCTION_APP_URL;
      }
    } catch {
      resolvedAppUrl = OFFICIAL_PRODUCTION_APP_URL;
    }
  }

  return {
    appName,
    appEnv,
    appUrl: resolvedAppUrl,
    apiOrigin: resolvedApiOrigin,
    apiUrl: ensureApiSuffix(resolvedApiOrigin),
    socketUrl: resolvedSocketUrl,
    isProduction: appEnv === 'production',
    isDevelopment: appEnv === 'development',
  };
}

/**
 * Validates required environment values at startup and warns loudly in dev if misconfigured.
 */
export function validateFrontendEnvironment(env: FrontendEnvironment): void {
  const missing: string[] = [];
  if (!env.appName) missing.push('VITE_APP_NAME');
  if (!env.appUrl) missing.push('VITE_APP_URL');
  if (!env.apiUrl) missing.push('VITE_API_URL');
  if (!env.socketUrl) missing.push('VITE_SOCKET_URL');

  if (missing.length > 0) {
    throw new Error(`[EasyToPrint Config] Missing required frontend configuration: ${missing.join(', ')}`);
  }

  if (env.isProduction && /localhost|127\.0\.0\.1/i.test(env.apiUrl)) {
    throw new Error('[EasyToPrint Config] Production build cannot target a localhost VITE_API_URL.');
  }
}

export const env: FrontendEnvironment = resolveFrontendEnvironment();
validateFrontendEnvironment(env);

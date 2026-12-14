/**
 * Frontend API Base URL Configuration & Resilient Network Fetch Helper
 *
 * Guarantees:
 * 1. Prevents Mixed-Content ("Failed to fetch") by never allowing an `http://` API URL
 *    when the frontend is served over `https://`, and never calling `localhost` / `127.0.0.1`
 *    from a deployed production hostname.
 * 2. Uses centralized `VITE_API_URL` (e.g. `https://api.easytoprint.app/api`) cleanly without
 *    ever duplicating `/api/api/...` segments.
 * 3. Provides `fetchWithRetry` with AbortController timeout and safe retry behavior
 *    (never blindly retrying non-idempotent payment or print submission calls).
 * 4. Keeps bearer JWT token strictly in JS memory (never `localStorage` or `sessionStorage`).
 */

import {
  OFFICIAL_PRODUCTION_API_ORIGIN,
  stripApiSuffix,
} from '../config/environment';

export const DEFAULT_PRODUCTION_API_URL = OFFICIAL_PRODUCTION_API_ORIGIN;

const STATIC_FRONTEND_HOSTS = new Set([
  'easytoprint.app',
  'www.easytoprint.app',
]);

export interface RuntimeLocationLike {
  protocol: string;
  hostname: string;
  host: string;
  origin: string;
}

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onUnauthorizedResponse(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

export function resolveApiBaseUrlForRuntime(
  rawEnvUrl?: string,
  pageLocation?: RuntimeLocationLike | null
): string {
  const candidate = typeof rawEnvUrl === 'string' ? stripApiSuffix(rawEnvUrl) : '';
  const pageHost = (pageLocation?.hostname || '').toLowerCase();
  const isCloudflarePagesPreview = pageHost.endsWith('.pages.dev');
  const isStaticFrontend = STATIC_FRONTEND_HOSTS.has(pageHost) || isCloudflarePagesPreview;
  const isSingleOriginPreview =
    pageHost.endsWith('.run.app') ||
    pageHost.endsWith('.aistudio.google') ||
    pageHost.endsWith('.googleusercontent.com');

  if (isSingleOriginPreview) {
    return '';
  }

  if (!candidate) {
    if (isStaticFrontend) {
      return DEFAULT_PRODUCTION_API_URL;
    }
    return '';
  }

  if (pageLocation) {
    const pageProtocol = pageLocation.protocol;
    const isPageLocal =
      pageHost === 'localhost' ||
      pageHost === '127.0.0.1' ||
      pageHost === '0.0.0.0';

    try {
      const parsed = new URL(candidate, pageLocation.origin);

      if (
        parsed.hostname === 'printflow.devpixel.space' ||
        parsed.host === pageLocation.host
      ) {
        return isStaticFrontend ? DEFAULT_PRODUCTION_API_URL : '';
      }

      const isTargetLocalOrPrivate =
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '0.0.0.0' ||
        /^192\.168\./.test(parsed.hostname) ||
        /^10\./.test(parsed.hostname) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(parsed.hostname);

      if (!isPageLocal && isTargetLocalOrPrivate) {
        return isStaticFrontend ? DEFAULT_PRODUCTION_API_URL : '';
      }

      if (pageProtocol === 'https:' && parsed.protocol === 'http:') {
        if (isTargetLocalOrPrivate) {
          return isStaticFrontend ? DEFAULT_PRODUCTION_API_URL : '';
        }
        parsed.protocol = 'https:';
        return parsed.origin.replace(/\/+$/, '');
      }

      return parsed.origin.replace(/\/+$/, '');
    } catch {
      return isStaticFrontend ? DEFAULT_PRODUCTION_API_URL : '';
    }
  }

  return candidate;
}

export function getApiBaseUrl(): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env || {};
    const rawEnvUrl =
      metaEnv.VITE_API_URL ||
      metaEnv.VITE_API_BASE_URL ||
      '';

    const loc = typeof window !== 'undefined' && window.location ? window.location : null;
    return resolveApiBaseUrlForRuntime(rawEnvUrl, loc);
  } catch {
    // Non-Vite or Node environments
  }
  return '';
}

/**
 * Resolves an API endpoint path cleanly against the configured API origin.
 * Supports both `/api/shop/dashboard` and `/shop/dashboard` without duplicating `/api`.
 */
export function apiUrl(endpoint: string): string {
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
    return endpoint;
  }
  const normalizedPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const withApiPrefix = normalizedPath.startsWith('/api/') || normalizedPath === '/api'
    ? normalizedPath
    : `/api${normalizedPath}`;
  const baseOrigin = getApiBaseUrl();
  return `${baseOrigin}${withApiPrefix}`;
}

export interface RetryFetchOptions {
  retries?: number;
  maxAttempts?: number;
  timeoutMs?: number;
  initialBackoffMs?: number;
  backoffDelaysMs?: number[];
  allowNonIdempotentRetry?: boolean;
  onRetry?: (attempt: number, errorMessage: string) => void;
}

const NON_IDEMPOTENT_MUTATION_PATHS = [
  '/api/create-order',
  '/api/verify-payment',
  '/api/payment/',
  '/api/subscriptions/checkout',
  '/api/print-jobs',
];

function isRunningOnStaticFrontendHost(): boolean {
  try {
    if (typeof window !== 'undefined' && window.location) {
      const host = window.location.hostname.toLowerCase();
      return STATIC_FRONTEND_HOSTS.has(host) || host.endsWith('.pages.dev');
    }
  } catch {
    // ignore
  }
  return false;
}

function isProtectedNonIdempotentRequest(endpoint: string, method: string): boolean {
  const upper = method.toUpperCase();
  if (upper === 'GET' || upper === 'HEAD' || upper === 'OPTIONS') return false;
  return NON_IDEMPOTENT_MUTATION_PATHS.some((prefix) => endpoint.includes(prefix));
}

/**
 * Resilient fetch wrapper with AbortController timeout and safe retry behavior.
 * Automatically disables retries on payment/print creation mutations unless
 * `allowNonIdempotentRetry` is explicitly enabled with an idempotency key.
 */
export async function fetchWithRetry(
  endpoint: string,
  options: RequestInit = {},
  retryConfig: RetryFetchOptions = {}
): Promise<Response> {
  const method = (options.method || 'GET').toUpperCase();
  const blockAutoRetry =
    !retryConfig.allowNonIdempotentRetry && isProtectedNonIdempotentRequest(endpoint, method);
  const requestedAttempts = Math.max(1, retryConfig.maxAttempts ?? retryConfig.retries ?? 3);
  const maxAttempts = blockAutoRetry ? 1 : requestedAttempts;
  const timeoutMs = retryConfig.timeoutMs ?? 15000;
  const initialBackoffMs = retryConfig.initialBackoffMs ?? 1000;
  const backoffDelays = retryConfig.backoffDelaysMs;

  const cleanEndpoint = endpoint.startsWith('http://') || endpoint.startsWith('https://')
    ? endpoint
    : endpoint.startsWith('/')
      ? endpoint
      : `/${endpoint}`;

  const primaryUrl = endpoint.startsWith('http://') || endpoint.startsWith('https://')
    ? endpoint
    : apiUrl(cleanEndpoint);

  const allowSameOriginFallback = !isRunningOnStaticFrontendHost();
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const externalSignal = options.signal;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const targetUrl =
      allowSameOriginFallback && attempt > 1 && primaryUrl !== cleanEndpoint && cleanEndpoint.startsWith('/')
        ? cleanEndpoint
        : primaryUrl;

    try {
      const response = await fetch(targetUrl, {
        ...options,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);

      if ([502, 503, 504].includes(response.status) && attempt < maxAttempts) {
        const delayMs = backoffDelays?.[attempt - 1] ?? (initialBackoffMs * Math.pow(2, attempt - 1));
        retryConfig.onRetry?.(attempt, `Server temporarily busy (HTTP ${response.status}). Retrying...`);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }

      return response;
    } catch (err: any) {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
      lastError = err;

      if (externalSignal?.aborted) {
        throw err;
      }

      if (attempt < maxAttempts) {
        const delayMs = backoffDelays?.[attempt - 1] ?? (initialBackoffMs * Math.pow(2, attempt - 1));
        const reason = err?.name === 'AbortError'
          ? 'Request timed out'
          : 'Network connection interrupted';
        retryConfig.onRetry?.(attempt, `${reason}. Retrying (${attempt}/${maxAttempts - 1})...`);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
    }
  }

  if ((lastError as any)?.name === 'AbortError') {
    throw new Error(`Server request timed out after ${Math.round(timeoutMs / 1000)}s. Please check your internet connection and tap Retry.`);
  }
  const rawMsg = String((lastError as any)?.message || '');
  if (/failed to fetch|networkerror|load failed/i.test(rawMsg)) {
    throw new Error('Network connection interrupted while contacting the print server. Your payment is safe — please tap Retry below.');
  }
  throw lastError instanceof Error ? lastError : new Error('Could not reach print server. Please tap Retry.');
}

let inMemoryAccessToken: string | null = null;

export function clearLegacyAccessTokenStorage(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('printflow_access_token');
    }
  } catch {
    // Restricted storage contexts
  }
}

export function setInMemoryAccessToken(token: string | null): void {
  inMemoryAccessToken = typeof token === 'string' && token.trim() ? token.trim() : null;
  clearLegacyAccessTokenStorage();
}

export function getAuthToken(): string | null {
  return inMemoryAccessToken;
}

let cachedCsrfToken: { token: string; fetchedAt: number } | null = null;
const CSRF_CACHE_TTL_MS = 25 * 60 * 1000;

async function getOrFetchCsrfToken(): Promise<string | null> {
  if (cachedCsrfToken && Date.now() - cachedCsrfToken.fetchedAt < CSRF_CACHE_TTL_MS) {
    return cachedCsrfToken.token;
  }
  try {
    const res = await fetch(apiUrl('/api/csrf-token'), {
      method: 'GET',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.success && typeof data.csrfToken === 'string') {
      cachedCsrfToken = { token: data.csrfToken, fetchedAt: Date.now() };
      return data.csrfToken;
    }
  } catch {
    // Non-fatal fallback: X-Requested-With + Origin checks still apply
  }
  return null;
}

export async function authenticatedFetch(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const url = apiUrl(endpoint);
  const token = getAuthToken();
  const method = (options.method || 'GET').toUpperCase();

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !headers.has('X-CSRF-Token')) {
    const csrfToken = await getOrFetchCsrfToken();
    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken);
    }
  }

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: options.credentials || 'include',
  });

  if (response.status === 401 && token && !endpoint.includes('/auth/login')) {
    notifyUnauthorized();
  }

  return response;
}

export interface ParsedApiResponse<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  contentType: string;
  isHtml: boolean;
  isEmpty: boolean;
  redirected: boolean;
}

export function isJsonMediaType(contentType: string): boolean {
  const mime = (contentType || '').split(';')[0].trim().toLowerCase();
  return mime === 'application/json' || mime === 'application/problem+json' || /^application\/[a-z0-9.+-]+\+json$/i.test(mime);
}

export async function parseJsonResponse<T = any>(response: Response): Promise<ParsedApiResponse<T>> {
  const status = response.status;
  const contentType = response.headers.get('content-type') || '';
  const mime = contentType.split(';')[0].trim().toLowerCase();
  const redirected = Boolean(response.redirected);

  if (status === 204 || status === 205 || status === 304) {
    return {
      ok: response.ok,
      status,
      data: null,
      contentType,
      isHtml: false,
      isEmpty: true,
      redirected,
    };
  }

  let rawText = '';
  try {
    rawText = await response.text();
  } catch {
    return {
      ok: false,
      status,
      data: null,
      error: `Failed to read response body from server (HTTP ${status}).`,
      contentType,
      isHtml: false,
      isEmpty: true,
      redirected,
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: response.ok,
      status,
      data: null,
      error: response.ok ? undefined : `Server returned an empty error response (HTTP ${status}).`,
      contentType,
      isHtml: false,
      isEmpty: true,
      redirected,
    };
  }

  const looksLikeHtml =
    mime === 'text/html' ||
    mime === 'application/xhtml+xml' ||
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed);

  if (looksLikeHtml) {
    return {
      ok: false,
      status,
      data: null,
      error: response.ok
        ? 'API request returned an HTML page instead of JSON. Ensure /api routes are served by the EasyToPrint backend server.'
        : `Server returned an HTML error page (HTTP ${status}). Please verify backend API routing.`,
      contentType,
      isHtml: true,
      isEmpty: false,
      redirected,
    };
  }

  if (!isJsonMediaType(contentType)) {
    if (status === 401 || status === 403) {
      return {
        ok: false,
        status,
        data: null,
        error: status === 401 ? 'Authentication required. Please sign in again.' : 'Access denied for this request.',
        contentType,
        isHtml: false,
        isEmpty: false,
        redirected,
      };
    }

    return {
      ok: false,
      status,
      data: null,
      error: response.ok
        ? `Unexpected response format from server (${mime || 'unknown content type'}).`
        : `Server returned error (HTTP ${status}). Please try again.`,
      contentType,
      isHtml: false,
      isEmpty: false,
      redirected,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    const errorMessage =
      !response.ok
        ? ((parsed as any)?.error || (parsed as any)?.detail || (parsed as any)?.message || `Request failed with status ${status}.`)
        : undefined;

    return {
      ok: response.ok,
      status,
      data: parsed,
      error: errorMessage,
      contentType,
      isHtml: false,
      isEmpty: false,
      redirected,
    };
  } catch {
    return {
      ok: false,
      status,
      data: null,
      error: `Server returned malformed JSON response (HTTP ${status}).`,
      contentType,
      isHtml: false,
      isEmpty: false,
      redirected,
    };
  }
}

export async function safeJsonFetch<T = any>(
  endpoint: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T; error?: string }> {
  try {
    const response = await authenticatedFetch(endpoint, options);
    const parsed = await parseJsonResponse<T>(response);
    return {
      ok: parsed.ok,
      status: parsed.status,
      data: (parsed.data ?? ({} as T)),
      error: parsed.error,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      data: {} as T,
      error: err?.message || 'Network connection failure.',
    };
  }
}

/**
 * Frontend API Base URL Configuration & Resilient Network Fetch Helper
 *
 * Guarantees:
 * 1. Prevents Mixed-Content ("Failed to fetch") by never allowing an `http://` API URL
 *    when the frontend is served over `https://`, and never calling `localhost` / `127.0.0.1`
 *    from a deployed production hostname.
 * 2. Supports VITE_API_BASE_URL, VITE_API_URL, and NEXT_PUBLIC_API_URL, defaulting to
 *    same-origin relative `/api/...` paths.
 * 3. Provides `fetchWithRetry` with a 15-second AbortController timeout and 3-attempt
 *    exponential backoff (1s, 2s, 4s) plus automatic same-origin fallback.
 */

export const DEFAULT_PRODUCTION_API_URL = 'https://api.easytoprint.app';

const STATIC_FRONTEND_HOSTS = new Set([
  'easytoprint.app',
  'www.easytoprint.app'
]);

export interface RuntimeLocationLike {
  protocol: string;
  hostname: string;
  host: string;
  origin: string;
}

export function resolveApiBaseUrlForRuntime(
  rawEnvUrl?: string,
  pageLocation?: RuntimeLocationLike | null
): string {
  const candidate = typeof rawEnvUrl === 'string' ? rawEnvUrl.trim().replace(/\/+$/, '') : '';
  const pageHost = (pageLocation?.hostname || '').toLowerCase();

  // P0-05: When frontend is deployed on static hosting (Appwrite Sites at easytoprint.app),
  // default all /api/* traffic to the dedicated Express backend at https://api.easytoprint.app
  // if VITE_API_BASE_URL was not explicitly overridden.
  if (!candidate) {
    if (STATIC_FRONTEND_HOSTS.has(pageHost)) {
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

      // 1. Block retired printflow domain or same-host redundant absolute URL
      if (
        parsed.hostname === 'printflow.devpixel.space' ||
        parsed.host === pageLocation.host
      ) {
        return STATIC_FRONTEND_HOSTS.has(pageHost) ? DEFAULT_PRODUCTION_API_URL : '';
      }

      // 2. Block calling localhost / private IP from a public deployed domain
      const isTargetLocalOrPrivate =
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '0.0.0.0' ||
        /^192\.168\./.test(parsed.hostname) ||
        /^10\./.test(parsed.hostname) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(parsed.hostname);

      if (!isPageLocal && isTargetLocalOrPrivate) {
        return STATIC_FRONTEND_HOSTS.has(pageHost) ? DEFAULT_PRODUCTION_API_URL : '';
      }

      // 3. Prevent Mixed Content (http:// API called from https:// page)
      if (pageProtocol === 'https:' && parsed.protocol === 'http:') {
        if (isTargetLocalOrPrivate) {
          return STATIC_FRONTEND_HOSTS.has(pageHost) ? DEFAULT_PRODUCTION_API_URL : '';
        }
        parsed.protocol = 'https:';
        return parsed.origin.replace(/\/+$/, '');
      }

      return parsed.origin.replace(/\/+$/, '');
    } catch {
      return STATIC_FRONTEND_HOSTS.has(pageHost) ? DEFAULT_PRODUCTION_API_URL : '';
    }
  }

  return candidate;
}

export function getApiBaseUrl(): string {
  try {
    const metaEnv = (import.meta as any)?.env || {};
    const rawEnvUrl =
      metaEnv.VITE_API_BASE_URL ||
      metaEnv.VITE_API_URL ||
      metaEnv.NEXT_PUBLIC_API_URL ||
      '';

    const loc = typeof window !== 'undefined' && window.location ? window.location : null;
    return resolveApiBaseUrlForRuntime(rawEnvUrl, loc);
  } catch {
    // Non-Vite or node environments
  }
  return '';
}

export function apiUrl(endpoint: string): string {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${getApiBaseUrl()}${cleanEndpoint}`;
}

export interface RetryFetchOptions {
  retries?: number;
  maxAttempts?: number;
  timeoutMs?: number;
  initialBackoffMs?: number;
  backoffDelaysMs?: number[];
  onRetry?: (attempt: number, errorMessage: string) => void;
}

function isRunningOnStaticFrontendHost(): boolean {
  try {
    if (typeof window !== 'undefined' && window.location) {
      return STATIC_FRONTEND_HOSTS.has(window.location.hostname.toLowerCase());
    }
  } catch {
    // ignore
  }
  return false;
}

/**
 * Resilient fetch wrapper with 15-second AbortController timeout,
 * 3-attempt exponential backoff (1s, 2s, 4s), and safe retry behavior.
 */
export async function fetchWithRetry(
  endpoint: string,
  options: RequestInit = {},
  retryConfig: RetryFetchOptions = {}
): Promise<Response> {
  const maxAttempts = Math.max(1, retryConfig.maxAttempts ?? retryConfig.retries ?? 3);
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
  let lastError: any = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    // On split static-frontend deployments (easytoprint.app -> api.easytoprint.app),
    // never fall back to same-origin /api/* because Appwrite Sites returns index.html.
    const targetUrl =
      allowSameOriginFallback && attempt > 1 && primaryUrl !== cleanEndpoint && cleanEndpoint.startsWith('/')
        ? cleanEndpoint
        : primaryUrl;

    try {
      const response = await fetch(targetUrl, {
        ...options,
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      // Retry on transient gateway errors (502, 503, 504) if attempts remain
      if ([502, 503, 504].includes(response.status) && attempt < maxAttempts) {
        const delayMs = backoffDelays?.[attempt - 1] ?? (initialBackoffMs * Math.pow(2, attempt - 1));
        retryConfig.onRetry?.(attempt, `Server temporarily busy (HTTP ${response.status}). Retrying...`);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }

      return response;
    } catch (err: any) {
      clearTimeout(timeoutId);
      lastError = err;

      if (attempt < maxAttempts) {
        const delayMs = backoffDelays?.[attempt - 1] ?? (initialBackoffMs * Math.pow(2, attempt - 1)); // 1000ms, 2000ms, 4000ms
        const reason = err?.name === 'AbortError'
          ? 'Request timed out'
          : 'Network connection interrupted';
        retryConfig.onRetry?.(attempt, `${reason}. Retrying (${attempt}/${maxAttempts - 1})...`);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
    }
  }

  if (lastError?.name === 'AbortError') {
    throw new Error(`Server request timed out after ${Math.round(timeoutMs / 1000)}s. Please check your internet connection and tap Retry.`);
  }
  const rawMsg = String(lastError?.message || '');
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
const CSRF_CACHE_TTL_MS = 25 * 60 * 1000; // 25 minutes

async function getOrFetchCsrfToken(): Promise<string | null> {
  if (cachedCsrfToken && Date.now() - cachedCsrfToken.fetchedAt < CSRF_CACHE_TTL_MS) {
    return cachedCsrfToken.token;
  }
  try {
    const res = await fetch(apiUrl('/api/csrf-token'), {
      method: 'GET',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' }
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

  const fetchOptions: RequestInit = {
    ...options,
    headers,
    credentials: options.credentials || 'include'
  };

  return fetch(url, fetchOptions);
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

/**
 * Checks whether a Content-Type header represents a valid JSON media type
 * (e.g. application/json, application/problem+json, application/vnd.api+json).
 */
export function isJsonMediaType(contentType: string): boolean {
  const mime = (contentType || '').split(';')[0].trim().toLowerCase();
  return mime === 'application/json' || mime === 'application/problem+json' || /^application\/[a-z0-9.+-]+\+json$/i.test(mime);
}

/**
 * Safely inspects HTTP status, Content-Type, empty bodies, and HTML fallbacks
 * before parsing JSON. Never calls response.json() blindly and never logs sensitive data.
 */
export async function parseJsonResponse<T = any>(response: Response): Promise<ParsedApiResponse<T>> {
  const status = response.status;
  const contentType = response.headers.get('content-type') || '';
  const mime = contentType.split(';')[0].trim().toLowerCase();
  const redirected = Boolean(response.redirected);

  // Handle empty-body status codes cleanly without attempting JSON.parse
  if (status === 204 || status === 205 || status === 304) {
    return {
      ok: response.ok,
      status,
      data: null,
      contentType,
      isHtml: false,
      isEmpty: true,
      redirected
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
      redirected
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
      redirected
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
      redirected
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
        redirected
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
      redirected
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
      redirected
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
      redirected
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
      error: parsed.error
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      data: {} as T,
      error: err?.message || 'Network connection failure.'
    };
  }
}


/**
 * Centralized EasyToPrint Domain & URL Configuration
 *
 * Isomorphic module safe for both Node.js/Express (server.ts) and Vite/React browser builds.
 * Uses ONLY the existing `APP_BASE_URL` environment variable (no new env variables introduced).
 * Consolidates canonical public URLs, legacy domain 301 redirects, QR code origins,
 * and Razorpay webhook transition references into a single source of truth.
 */

export const OFFICIAL_SITE_URL = 'https://easytoprint.app';
export const OFFICIAL_HOSTNAME = 'easytoprint.app';
export const OFFICIAL_API_URL = 'https://api.easytoprint.app';
export const OFFICIAL_API_HOSTNAME = 'api.easytoprint.app';

export const PREVIOUS_PRODUCTION_DOMAIN = 'easytoprint.devpixel.space';
export const PREVIOUS_PRODUCTION_URL = 'https://easytoprint.devpixel.space';

/**
 * Legacy EasyToPrint hostnames that should permanently redirect (HTTP 301)
 * to https://easytoprint.app on public GET/HEAD routes (preserving paths & query params,
 * including printed shop QR codes at /s/<slug>).
 */
export const LEGACY_REDIRECT_HOSTS: ReadonlySet<string> = new Set([
  'easytoprint.devpixel.space',
  'www.easytoprint.devpixel.space',
  'printflow.devpixel.space',
  'www.printflow.devpixel.space',
  'www.easytoprint.app'
]);

/**
 * Origins allowed in CORS/CSRF allowlists for split frontend/backend production hosting
 * (https://easytoprint.app -> https://api.easytoprint.app) and legacy domain cutover.
 */
export const TRANSITION_ALLOWED_ORIGINS: readonly string[] = [
  'https://easytoprint.app',
  'https://www.easytoprint.app',
  'https://api.easytoprint.app',
  'https://easytoprint.devpixel.space',
  'https://printflow.devpixel.space'
];

function readAppBaseUrlEnv(): string {
  try {
    const proc = (globalThis as any)?.process;
    if (proc && proc.env && typeof proc.env.APP_BASE_URL === 'string') {
      return proc.env.APP_BASE_URL.trim();
    }
  } catch {
    // Browser environment without process polyfill
  }

  return '';
}

export function normalizeOriginUrl(rawUrl: string | undefined | null, fallback = OFFICIAL_SITE_URL): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;

  try {
    const parsed = new URL(
      trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`
    );
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return fallback;
  }
}

/**
 * Returns the canonical public website base URL (`https://easytoprint.app` by default).
 * Reads ONLY the existing `APP_BASE_URL` environment variable.
 */
export function getCanonicalSiteUrl(): string {
  const resolved = normalizeOriginUrl(readAppBaseUrlEnv(), OFFICIAL_SITE_URL);
  try {
    const hostname = new URL(resolved).hostname.toLowerCase();
    if (LEGACY_REDIRECT_HOSTS.has(hostname)) {
      return OFFICIAL_SITE_URL;
    }
  } catch {
    return OFFICIAL_SITE_URL;
  }
  return resolved;
}

/**
 * Resolves the base origin used when generating NEW shop QR codes and shareable storefront links.
 * - On production or legacy production hosts, always uses the official canonical domain (`https://easytoprint.app`)
 *   so newly printed counter stands point permanently to the official domain.
 * - On localhost or ephemeral preview hosts, preserves `window.location.origin` so local testing works seamlessly.
 */
export function getShopQrBaseUrl(): string {
  const canonical = getCanonicalSiteUrl();

  if (typeof window === 'undefined' || !window.location) {
    return canonical;
  }

  const host = window.location.hostname.toLowerCase();
  const isLocalOrPreview =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.endsWith('.run.app') ||
    host.endsWith('.vercel.app');

  if (isLocalOrPreview) {
    return window.location.origin.replace(/\/+$/, '');
  }

  if (host === OFFICIAL_HOSTNAME || LEGACY_REDIRECT_HOSTS.has(host)) {
    return canonical;
  }

  return canonical;
}

/**
 * Builds the canonical customer storefront URL for a given shop slug.
 */
export function buildShopPortalUrl(shopSlug?: string | null): string {
  const cleanSlug = (shopSlug || 'shop').trim().replace(/^\/+|\/+$/g, '') || 'shop';
  return `${getShopQrBaseUrl()}/s/${cleanSlug}`;
}

/**
 * Returns the currently active Razorpay webhook endpoint.
 * Preserves the existing verified live webhook URL until the new domain endpoint
 * is verified in production and switched over in the Razorpay Dashboard.
 */
export function getActiveRazorpayWebhookUrl(): string {
  return `${PREVIOUS_PRODUCTION_URL}/api/payment/webhook`;
}

/**
 * Returns the target Razorpay webhook endpoint on the official domain (for post-verification cutover).
 */
export function getRecommendedRazorpayWebhookUrl(): string {
  return `${OFFICIAL_API_URL}/api/payment/webhook`;
}

/**
 * Checks whether an incoming HTTP request host/protocol should be 301-redirected
 * to the official canonical HTTPS domain (`https://easytoprint.app`).
 */
export function shouldRedirectToCanonicalHost(rawHost: string, rawProto: string): boolean {
  const host = (rawHost || '').toLowerCase().split(':')[0].trim();
  const proto = (rawProto || '').toLowerCase().trim();
  if (!host) return false;

  if (LEGACY_REDIRECT_HOSTS.has(host)) {
    return true;
  }

  if (host === OFFICIAL_HOSTNAME && proto === 'http') {
    return true;
  }

  return false;
}

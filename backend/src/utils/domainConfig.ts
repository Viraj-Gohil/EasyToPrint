/**
 * Centralized EasyToPrint Domain & URL Configuration (Backend)
 *
 * Official Production Website:  https://easytoprint.app
 * Official Production Backend:  https://api.easytoprint.app
 * Official API Base URL:        https://api.easytoprint.app/api
 * Official Razorpay Webhook:    https://easytoprint.app/api/payment/webhook
 */

export const OFFICIAL_SITE_URL = 'https://easytoprint.app';
export const OFFICIAL_HOSTNAME = 'easytoprint.app';
export const OFFICIAL_API_URL = 'https://api.easytoprint.app';
export const OFFICIAL_API_BASE_URL = 'https://api.easytoprint.app/api';
export const OFFICIAL_API_HOSTNAME = 'api.easytoprint.app';
export const OFFICIAL_WEBHOOK_URL = 'https://easytoprint.app/api/payment/webhook';

export const PREVIOUS_PRODUCTION_DOMAIN = 'easytoprint.devpixel.space';
export const PREVIOUS_PRODUCTION_URL = 'https://easytoprint.devpixel.space';

export const LEGACY_REDIRECT_HOSTS: ReadonlySet<string> = new Set([
  'easytoprint.devpixel.space',
  'www.easytoprint.devpixel.space',
  'printflow.devpixel.space',
  'www.printflow.devpixel.space',
  'www.easytoprint.app',
]);

export const TRANSITION_ALLOWED_ORIGINS: readonly string[] = [
  'https://easytoprint.app',
  'https://www.easytoprint.app',
  'https://api.easytoprint.app',
  'https://easytoprint.devpixel.space',
  'https://printflow.devpixel.space',
];

function readConfiguredAppUrl(): string {
  const raw =
    process.env.APP_URL ||
    process.env.FRONTEND_URL ||
    process.env.APP_BASE_URL ||
    '';
  return raw.trim();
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

export function getCanonicalSiteUrl(): string {
  const resolved = normalizeOriginUrl(readConfiguredAppUrl(), OFFICIAL_SITE_URL);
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

export function getShopQrBaseUrl(): string {
  return getCanonicalSiteUrl();
}

export function buildShopPortalUrl(shopSlug?: string | null): string {
  const cleanSlug = (shopSlug || 'shop').trim().replace(/^\/+|\/+$/g, '') || 'shop';
  return `${getShopQrBaseUrl()}/s/${cleanSlug}`;
}

export function getActiveRazorpayWebhookUrl(): string {
  return (process.env.RAZORPAY_WEBHOOK_URL || OFFICIAL_WEBHOOK_URL).trim();
}

export function getRecommendedRazorpayWebhookUrl(): string {
  return OFFICIAL_WEBHOOK_URL;
}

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

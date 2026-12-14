/**
 * Centralized EasyToPrint Domain & URL Configuration (Frontend)
 *
 * Official Production Website:  https://easytoprint.app
 * Official Production Backend:  https://api.easytoprint.app
 * Official API Base URL:        https://api.easytoprint.app/api
 * Official Razorpay Webhook:    https://easytoprint.app/api/payment/webhook
 */

import {
  OFFICIAL_PRODUCTION_APP_URL,
  OFFICIAL_PRODUCTION_API_ORIGIN,
  OFFICIAL_PRODUCTION_API_URL,
  OFFICIAL_WEBHOOK_URL,
  env,
} from '../config/environment';

export const OFFICIAL_SITE_URL = OFFICIAL_PRODUCTION_APP_URL;
export const OFFICIAL_HOSTNAME = 'easytoprint.app';
export const OFFICIAL_API_URL = OFFICIAL_PRODUCTION_API_ORIGIN;
export const OFFICIAL_API_BASE_URL = OFFICIAL_PRODUCTION_API_URL;
export const OFFICIAL_API_HOSTNAME = 'api.easytoprint.app';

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
  const resolved = normalizeOriginUrl(env.appUrl, OFFICIAL_SITE_URL);
  try {
    const hostname = new URL(resolved).hostname.toLowerCase();
    if (LEGACY_REDIRECT_HOSTS.has(hostname) || hostname === 'localhost' || hostname === '127.0.0.1') {
      return OFFICIAL_SITE_URL;
    }
  } catch {
    return OFFICIAL_SITE_URL;
  }
  return resolved;
}

/**
 * Resolves the base origin used when generating NEW shop QR codes and shareable storefront links.
 * On production or legacy hosts, always uses `https://easytoprint.app`.
 * On localhost or ephemeral preview hosts, preserves `window.location.origin` for testing.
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
    host.endsWith('.pages.dev');

  if (isLocalOrPreview) {
    return window.location.origin.replace(/\/+$/, '');
  }

  if (host === OFFICIAL_HOSTNAME || LEGACY_REDIRECT_HOSTS.has(host)) {
    return canonical;
  }

  return canonical;
}

export function buildShopPortalUrl(shopSlug?: string | null): string {
  const cleanSlug = (shopSlug || 'shop').trim().replace(/^\/+|\/+$/g, '') || 'shop';
  return `${getShopQrBaseUrl()}/s/${cleanSlug}`;
}

export function buildShopPrintUrl(shopSlug?: string | null): string {
  const cleanSlug = (shopSlug || 'shop').trim().replace(/^\/+|\/+$/g, '') || 'shop';
  return `${getShopQrBaseUrl()}/print/${cleanSlug}`;
}

export function getActiveRazorpayWebhookUrl(): string {
  return OFFICIAL_WEBHOOK_URL;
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

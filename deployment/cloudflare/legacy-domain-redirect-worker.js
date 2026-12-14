/**
 * Cloudflare Worker — Legacy Domain Permanent Redirect (Backward-Compatible QR Codes)
 *
 * Attach to route: easytoprint.devpixel.space/* and www.easytoprint.devpixel.space/*
 *
 * Behavior:
 * - Permanently redirects (HTTP 301) all customer/shop/marketing URLs — including previously
 *   printed counter QR codes at /s/:shopSlug and /print/:shopSlug — to https://easytoprint.app
 *   preserving exact path and query parameters.
 * - Forwards legacy /api/* traffic transparently to https://api.easytoprint.app/api/* during
 *   the transition window so already-installed Windows Print Agents continue operating cleanly.
 */

const NEW_FRONTEND_ORIGIN = 'https://easytoprint.app';
const NEW_API_ORIGIN = 'https://api.easytoprint.app';

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // Keep legacy /api/* requests functioning during transition
    if (url.pathname.startsWith('/api/')) {
      const upstream = new URL(`${url.pathname}${url.search}`, NEW_API_ORIGIN);
      const forwardedRequest = new Request(upstream.toString(), request);
      return fetch(forwardedRequest);
    }

    // Permanent 301 redirect for all web & printed QR code paths
    const destination = new URL(`${url.pathname}${url.search}`, NEW_FRONTEND_ORIGIN);
    return Response.redirect(destination.toString(), 301);
  },
};

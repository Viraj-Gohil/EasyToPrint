/**
 * Cloudflare Worker Entrypoint for EasyToPrint Frontend (easytoprint.app)
 *
 * Static assets, all 27 prerendered SEO routes, images, PDF.js workers, and
 * React SPA navigation routes (/shop/login, /admin/login, /login, /shop/dashboard,
 * /s/:shopSlug, /print/:shopId, /track-print, etc.) are served directly by
 * Cloudflare Workers Static Assets (`not_found_handling: "single-page-application"`).
 *
 * This Worker runs first ONLY for `/api` and `/api/*` (`run_worker_first`) so:
 * 1. Official Razorpay webhooks (`POST /api/payment/webhook`) are proxied with exact
 *    unmodified raw body bytes and HMAC signature headers to `https://api.easytoprint.app`.
 * 2. API and webhook routes on the frontend origin are NEVER served with frontend HTML.
 */
import { onRequest as handlePaymentWebhook } from './functions/api/payment/webhook';

interface WorkerEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

function buildApiNoCacheJson(
  body: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      Pragma: 'no-cache',
      'X-Robots-Tag': 'noindex, nofollow',
      ...extraHeaders,
    },
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // Official Razorpay webhook forwarder (POST raw-body proxy, 405 on other methods)
    if (pathname === '/api/payment/webhook' || pathname === '/api/payment/webhook/') {
      return handlePaymentWebhook({ request });
    }

    // Never return frontend SPA HTML for /api or /api/* requests on the frontend origin
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return buildApiNoCacheJson(
        {
          success: false,
          error: 'API route not found on frontend origin. Use https://api.easytoprint.app/api.',
        },
        404
      );
    }

    // Delegate any other request to Cloudflare Workers Static Assets
    return env.ASSETS.fetch(request);
  },
};

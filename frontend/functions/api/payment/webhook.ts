/**
 * Cloudflare Pages Function — Official Razorpay Webhook Forwarder
 *
 * Public Endpoint:   https://easytoprint.app/api/payment/webhook
 * Upstream Backend:  https://api.easytoprint.app/api/payment/webhook
 *
 * Guarantees:
 * - Accepts POST requests only (405 for other methods).
 * - Preserves the exact raw request body bytes for HMAC-SHA256 signature verification.
 * - Preserves x-razorpay-signature and x-razorpay-event-id headers without alteration.
 * - Forwards ONLY allowlisted headers to a fixed trusted backend URL (prevents SSRF).
 * - Prevents proxy loops via x-easytoprint-webhook-proxy guard header.
 * - Never exposes webhook secrets to the frontend.
 * - Never caches webhook requests or responses (Cache-Control: no-store).
 */

const UPSTREAM_WEBHOOK_URL = 'https://api.easytoprint.app/api/payment/webhook';
const PROXY_LOOP_HEADER = 'x-easytoprint-webhook-proxy';
const PROXY_LOOP_VALUE = 'cloudflare-pages-v1';
const UPSTREAM_TIMEOUT_MS = 25000;

interface PagesFunctionContext {
  request: Request;
}

function buildNoCacheHeaders(extra?: Record<string, string>): Headers {
  const headers = new Headers({
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Pragma: 'no-cache',
    'X-Robots-Tag': 'noindex, nofollow',
    ...extra,
  });
  return headers;
}

function jsonResponse(body: Record<string, unknown>, status: number, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: buildNoCacheHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    }),
  });
}

export async function onRequestPost(context: PagesFunctionContext): Promise<Response> {
  const { request } = context;

  // Prevent proxy loops if misconfigured DNS/routing points back to Cloudflare Pages
  if (request.headers.get(PROXY_LOOP_HEADER)) {
    return jsonResponse(
      { success: false, error: 'Webhook proxy loop detected.' },
      508
    );
  }

  let rawBody: ArrayBuffer;
  try {
    rawBody = await request.arrayBuffer();
  } catch {
    return jsonResponse(
      { success: false, error: 'Unable to read raw webhook payload.' },
      400
    );
  }

  // Forward ONLY required headers — never forward arbitrary cookies or internal headers
  const forwardHeaders = new Headers();
  const contentType = request.headers.get('content-type') || 'application/json';
  forwardHeaders.set('content-type', contentType);
  forwardHeaders.set(PROXY_LOOP_HEADER, PROXY_LOOP_VALUE);

  const razorpaySignature = request.headers.get('x-razorpay-signature');
  if (razorpaySignature) {
    forwardHeaders.set('x-razorpay-signature', razorpaySignature);
  }

  const razorpayEventId = request.headers.get('x-razorpay-event-id');
  if (razorpayEventId) {
    forwardHeaders.set('x-razorpay-event-id', razorpayEventId);
  }

  const userAgent = request.headers.get('user-agent');
  if (userAgent) {
    forwardHeaders.set('user-agent', userAgent);
  }

  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for');
  if (clientIp) {
    forwardHeaders.set('x-forwarded-for', clientIp);
  }
  forwardHeaders.set('x-forwarded-proto', 'https');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstreamResponse = await fetch(UPSTREAM_WEBHOOK_URL, {
      method: 'POST',
      headers: forwardHeaders,
      body: rawBody,
      redirect: 'manual',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const responseBody = await upstreamResponse.arrayBuffer();
    const responseContentType =
      upstreamResponse.headers.get('content-type') || 'application/json; charset=utf-8';

    return new Response(responseBody, {
      status: upstreamResponse.status,
      headers: buildNoCacheHeaders({
        'Content-Type': responseContentType,
      }),
    });
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return jsonResponse(
      {
        success: false,
        error: isTimeout
          ? 'Upstream payment webhook handler timed out.'
          : 'Unable to reach upstream payment webhook handler.',
      },
      isTimeout ? 504 : 502
    );
  }
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  if (context.request.method.toUpperCase() === 'POST') {
    return onRequestPost(context);
  }
  return jsonResponse(
    { success: false, error: 'Method Not Allowed. Razorpay webhooks require POST.' },
    405,
    { Allow: 'POST' }
  );
}

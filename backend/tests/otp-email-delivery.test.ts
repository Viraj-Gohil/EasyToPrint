import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveOtpFromAddress, sendOtpEmail } from '../src/services/otpEmailService';

test('resolveOtpFromAddress uses support@easytoprint.app default and honors EMAIL_FROM', () => {
  const prev = process.env.EMAIL_FROM;
  try {
    delete process.env.EMAIL_FROM;
    assert.equal(resolveOtpFromAddress(), 'EasyToPrint Support <support@easytoprint.app>');

    process.env.EMAIL_FROM = 'EasyToPrint <noreply@easytoprint.app>';
    assert.equal(resolveOtpFromAddress(), 'EasyToPrint <noreply@easytoprint.app>');
  } finally {
    if (prev === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = prev;
  }
});

test('sendOtpEmail sends VERIFY_EMAIL and PASSWORD_RESET templates via Resend HTTPS API', async () => {
  const prevKey = process.env.RESEND_API_KEY;
  const prevFrom = process.env.EMAIL_FROM;
  const origFetch = globalThis.fetch;

  const capturedBodies: any[] = [];
  try {
    process.env.RESEND_API_KEY = 're_test_mock_key';
    delete process.env.EMAIL_FROM;

    globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body || '{}')));
      return new Response(JSON.stringify({ id: 'email_123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;

    const verifyRes = await sendOtpEmail('shop@example.com', '654321', 'VERIFY_EMAIL');
    assert.equal(verifyRes.delivered, true);
    assert.equal(verifyRes.provider, 'resend');
    assert.equal(capturedBodies[0].subject, 'Verify Your EasyToPrint Account');
    assert.equal(capturedBodies[0].from, 'EasyToPrint Support <support@easytoprint.app>');
    assert.ok(capturedBodies[0].html.includes('654321'));

    const resetRes = await sendOtpEmail('shop@example.com', '123456', 'PASSWORD_RESET');
    assert.equal(resetRes.delivered, true);
    assert.equal(capturedBodies[1].subject, 'Reset Your EasyToPrint Password');
    assert.ok(capturedBodies[1].html.includes('123456'));
  } finally {
    globalThis.fetch = origFetch;
    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
    if (prevFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = prevFrom;
  }
});

test('sendOtpEmail returns clear failure when neither Resend nor SMTP is configured', async () => {
  const prevKey = process.env.RESEND_API_KEY;
  const prevHost = process.env.SMTP_HOST;
  try {
    delete process.env.RESEND_API_KEY;
    delete process.env.SMTP_HOST;

    const res = await sendOtpEmail('shop@example.com', '111222', 'VERIFY_EMAIL');
    assert.equal(res.delivered, false);
    assert.ok(res.error && res.error.length > 0);
  } finally {
    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
    if (prevHost === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = prevHost;
  }
});

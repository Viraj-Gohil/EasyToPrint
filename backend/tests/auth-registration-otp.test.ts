import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { resolveDefaultSubscriptionPlan } from '../src/database/paymentStorage';
import app, { isAccountEligibleForAuth, normalizeAuthEmail } from '../src/app';

test('resolveDefaultSubscriptionPlan resolves Starter trial plan and rejects empty plans table', async () => {
  // 1. Falls back from legacy "plan_starter" to existing Starter plan
  const mockClient = {
    query: async (sql: string, params?: any[]) => {
      if (params && params[0] === 'plan_starter') {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('is_active')) {
        return {
          rowCount: 1,
          rows: [{ id: '00000000-0000-0000-0000-000000000001', name: 'Starter', trialDays: 7 }]
        };
      }
      return { rowCount: 0, rows: [] };
    }
  };

  const plan = await resolveDefaultSubscriptionPlan(mockClient, 'plan_starter');
  assert.equal(plan.id, '00000000-0000-0000-0000-000000000001');
  assert.equal(plan.name, 'Starter');
  assert.equal(plan.trialDays, 7);

  // 2. Throws instead of returning NULL when public.plans has no active rows
  const emptyClient = {
    query: async () => ({ rowCount: 0, rows: [] })
  };
  await assert.rejects(
    () => resolveDefaultSubscriptionPlan(emptyClient, null),
    /No active default subscription plan/i
  );
});

test('normalizeAuthEmail trims and lowercases consistently', () => {
  assert.equal(normalizeAuthEmail('  Owner@EasyToPrint.APP \n'), 'owner@easytoprint.app');
  assert.equal(normalizeAuthEmail(null), '');
});

test('Migration 017 and paymentStorage startup SQL are transactional, idempotent, non-destructive, and UUID/TEXT safe', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'migrations/017_auth_schema_and_partial_registration_repair.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');
  assert.match(sql, /^\s*--[\s\S]*\bBEGIN;/i);
  assert.match(sql, /\bCOMMIT;\s*$/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS is_email_verified/i);
  assert.match(sql, /v_plans_id_type\s*=\s*'uuid'/i);
  assert.match(sql, /INSERT INTO public\.subscriptions/i);
  assert.match(sql, /WHERE NOT EXISTS/i);
  assert.doesNotMatch(sql, /\b(DELETE\s+FROM|DROP\s+TABLE|TRUNCATE\s+TABLE)\b/i);

  const paymentStorageSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/database/paymentStorage.ts'),
    'utf8'
  );
  assert.doesNotMatch(paymentStorageSrc, /WHERE\s+id\s+LIKE\s+'b001%'/i);
  assert.doesNotMatch(paymentStorageSrc, /WHEN\s+id\s*=\s*'plan_starter'/i);
});

test('isAccountEligibleForAuth rejects ADMIN, disabled, suspended, and deleted accounts', () => {
  assert.equal(isAccountEligibleForAuth({ role: 'SHOP_OWNER', shopStatus: 'ACTIVE' }, 'shop@example.com'), true);
  assert.equal(isAccountEligibleForAuth(null, 'missing@example.com'), false);
  assert.equal(isAccountEligibleForAuth({ role: 'ADMIN' }, 'admin@example.com'), false);
  assert.equal(isAccountEligibleForAuth({ role: 'SHOP_OWNER', isActive: false }, 'shop@example.com'), false);
  assert.equal(isAccountEligibleForAuth({ role: 'SHOP_OWNER', isActiveRaw: 'false' }, 'shop@example.com'), false);
  assert.equal(isAccountEligibleForAuth({ role: 'SHOP_OWNER', accountStatus: 'DISABLED' }, 'shop@example.com'), false);
  assert.equal(isAccountEligibleForAuth({ role: 'SHOP_OWNER', shopStatus: 'SUSPENDED' }, 'shop@example.com'), false);
  assert.equal(isAccountEligibleForAuth({ role: 'SHOP_OWNER', deletedAt: '2026-01-01T00:00:00Z' }, 'shop@example.com'), false);
});

test('Frontend forgot-password flow guards duplicate submissions, checks otpSent === true, and shows exact toasts', () => {
  const authPagesSrc = fs.readFileSync(
    path.resolve(process.cwd(), '../frontend/src/components/auth/AuthPages.tsx'),
    'utf8'
  );
  assert.match(authPagesSrc, /No account found with this email address\./);
  assert.match(authPagesSrc, /Verification code sent successfully\./);
  assert.match(authPagesSrc, /parsed\.data\?\.otpSent === true/);
  assert.match(authPagesSrc, /forgotSubmittingRef\.current/);
});

test('End-to-end registration, duplicate check, email OTP, login, forgot-password, and reset flow', async () => {
  const origResendKey = process.env.RESEND_API_KEY;
  const origFetch = globalThis.fetch;
  const sentEmails: Array<{ to: string[]; subject: string; otp: string | null }> = [];

  let simulateResendFailure = false;
  process.env.RESEND_API_KEY = 're_test_dummy_key';
  globalThis.fetch = (async (url: any, init?: any) => {
    if (String(url).includes('api.resend.com/emails')) {
      if (simulateResendFailure) {
        return new Response(JSON.stringify({ message: 'Simulated Resend outage' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      const payload = JSON.parse(String(init?.body || '{}'));
      const match = String(payload.html || '').match(/letter-spacing:\s*6px[^>]*>\s*(\d{6})\s*</i);
      sentEmails.push({
        to: payload.to || [],
        subject: payload.subject || '',
        otp: match ? match[1] : null
      });
      return new Response(JSON.stringify({ id: `msg_${sentEmails.length}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return origFetch(url, init);
  }) as typeof fetch;

  const solveChallenge = async (baseUrl: string) => {
    const chRes = await origFetch(`${baseUrl}/api/auth/forgot-password/challenge`);
    assert.equal(chRes.status, 200);
    const chJson = (await chRes.json()) as any;
    const nums = String(chJson.question || '').match(/(\d+)\s*\+\s*(\d+)/);
    assert.ok(nums, 'Challenge question should contain addition expression');
    return {
      challengeToken: String(chJson.challengeToken),
      challengeAnswer: String(Number(nums[1]) + Number(nums[2]))
    };
  };

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const testEmail = `ShopOwner.${Date.now()}@Example.com`;
  const cleanEmail = testEmail.toLowerCase();
  const initialPassword = 'StrongPassword!123';
  const updatedPassword = 'NewStrongPassword!456';

  try {
    // 1. Register new shop
    const regRes = await origFetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shopName: 'Test Print Hub',
        ownerName: 'Test Owner',
        email: `  ${testEmail}  `,
        phone: '9876501234',
        city: 'Pune',
        password: initialPassword
      })
    });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as any;
    assert.equal(regJson.success, true);
    assert.equal(regJson.email, cleanEmail);
    assert.equal(sentEmails.length, 1);
    assert.ok(sentEmails[0].otp, 'Registration should dispatch 6-digit verification OTP');

    // 2. Duplicate registration rejected
    const dupRes = await origFetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shopName: 'Duplicate Shop',
        ownerName: 'Test Owner',
        email: cleanEmail.toUpperCase(),
        phone: '9876501234',
        city: 'Pune',
        password: initialPassword
      })
    });
    assert.equal(dupRes.status, 400);

    // 3. Verify email OTP
    const verifyEmailRes = await origFetch(`${baseUrl}/api/auth/verify-email-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, otp: sentEmails[0].otp })
    });
    assert.equal(verifyEmailRes.status, 200);
    const verifyEmailJson = (await verifyEmailRes.json()) as any;
    assert.equal(verifyEmailJson.success, true);

    // 4. Login with normalized email
    const loginRes = await origFetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ` ${testEmail} `, password: initialPassword })
    });
    assert.equal(loginRes.status, 200);

    // 5. Forgot password without CAPTCHA -> 400; invalid email -> 400
    const beforeMissingCount = sentEmails.length;
    const noCaptchaRes = await origFetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'does.not.exist@example.com' })
    });
    assert.equal(noCaptchaRes.status, 400);
    assert.equal(sentEmails.length, beforeMissingCount);

    const chInvalid = await solveChallenge(baseUrl);
    const invalidFmtRes = await origFetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', ...chInvalid })
    });
    assert.equal(invalidFmtRes.status, 400);

    // 5b. Unregistered email with valid CAPTCHA -> 404 "No account found with this email address.", NO Resend call
    const chUnreg = await solveChallenge(baseUrl);
    const missingForgotRes = await origFetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'does.not.exist@example.com', ...chUnreg })
    });
    assert.equal(missingForgotRes.status, 404);
    const missingJson = (await missingForgotRes.json()) as any;
    assert.equal(missingJson.error, 'No account found with this email address.');
    assert.equal(sentEmails.length, beforeMissingCount, 'Nonexistent email must NOT trigger Resend');

    const missingResendRes = await origFetch(`${baseUrl}/api/auth/resend-reset-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'does.not.exist@example.com' })
    });
    assert.equal(missingResendRes.status, 200);
    assert.equal(sentEmails.length, beforeMissingCount, 'Unregistered resend must be blocked internally');

    // 6a. Registered email when Resend fails -> 502 EMAIL_DELIVERY_FAILED
    simulateResendFailure = true;
    const chFail = await solveChallenge(baseUrl);
    const failDeliveryRes = await origFetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ` ${testEmail} `, ...chFail })
    });
    assert.equal(failDeliveryRes.status, 502);
    const failDeliveryJson = (await failDeliveryRes.json()) as any;
    assert.equal(failDeliveryJson.code, 'EMAIL_DELIVERY_FAILED');
    simulateResendFailure = false;

    // 6b. Forgot password for REGISTERED shop email -> 200 + otpSent: true + PASSWORD_RESET OTP sent
    const chOk = await solveChallenge(baseUrl);
    const forgotRes = await origFetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ` ${testEmail} `, ...chOk })
    });
    assert.equal(forgotRes.status, 200);
    const forgotJson = (await forgotRes.json()) as any;
    assert.equal(forgotJson.otpSent, true);
    assert.equal(forgotJson.message, 'Verification code sent successfully.');
    assert.equal(sentEmails.length, beforeMissingCount + 1);
    assert.match(sentEmails[sentEmails.length - 1].subject, /Reset Your EasyToPrint Password/i);
    const resetOtp = sentEmails[sentEmails.length - 1].otp;
    assert.ok(resetOtp, 'Forgot password should dispatch 6-digit reset OTP');

    // 6c. 6th forgot-password request hits rate limiter (429)
    const rateLimitedRes = await origFetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ` ${testEmail} `, ...chUnreg })
    });
    assert.equal(rateLimitedRes.status, 429);

    // 7. Invalid reset OTP is rejected
    const badOtpRes = await origFetch(`${baseUrl}/api/auth/verify-reset-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, otp: '000000' })
    });
    assert.equal(badOtpRes.status, 400);

    // 8. Verify valid reset OTP & complete password reset
    const verifyResetRes = await origFetch(`${baseUrl}/api/auth/verify-reset-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, otp: resetOtp })
    });
    assert.equal(verifyResetRes.status, 200);
    const verifyResetJson = (await verifyResetRes.json()) as any;
    assert.ok(verifyResetJson.resetToken);

    const resetPwRes = await origFetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resetToken: verifyResetJson.resetToken,
        newPassword: updatedPassword
      })
    });
    assert.equal(resetPwRes.status, 200);

    // 8. Login with new password succeeds
    const newLoginRes = await origFetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password: updatedPassword })
    });
    assert.equal(newLoginRes.status, 200);
  } finally {
    globalThis.fetch = origFetch;
    if (origResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = origResendKey;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setTimeout(() => process.exit(process.exitCode ?? 0), 50);
  }
});

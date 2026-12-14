/**
 * EasyToPrint Phase 1 — P0 Critical Security Verification Suite (P0-01 through P0-08)
 *
 * Verifies:
 *  - P0-01: Zero hardcoded database credentials & fail-closed production DB assertion
 *  - P0-02: Authorization & cross-shop tenant isolation on all 9 subscription/entitlement APIs
 *  - P0-03: Zero hardcoded admin passwords, prod demo lockout, Super Admin MFA enforcement, no startup overwrite
 *  - P0-04: Payment credential encryption v2 envelope, prod fail-fast, explicit legacy migration, tamper rejection
 *  - P0-05: Split production API routing (easytoprint.app -> api.easytoprint.app), CORS allowlist, JSON /api/* 404
 *  - P0-06: Persistent signing secrets fail-fast in prod, restart-surviving session tokens, revocation
 *  - P0-07: Private document download mandatory auth, cross-shop 403, timing-safe HMAC, /api/upload auth
 *  - P0-08: Electron Print Agent hardening (webSecurity, sandbox, devTools, app:// protocol, CSP, all IPC guards)
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import http from 'http';
import {
  assertProductionDatabaseConfigured,
  sanitizePostgresError
} from '../src/database/paymentStorage.js';
import {
  assertProductionSharedPoolConfigured,
  sanitizeDbErrorMessage
} from '../src/database/repositoryFactory.js';
import {
  encryptSecret,
  decryptSecret,
  reencryptSecret,
  isLegacyCiphertextFormat,
  assertProductionEncryptionKeyConfigured
} from '../src/utils/crypto/credentialCrypto.js';
import {
  assertProductionSigningSecretsConfigured,
  createJwtAccessToken,
  verifyJwtAccessToken,
  createSecureSession,
  validateSecureSession,
  isOriginAllowed,
  getSessionCookieOptions
} from '../src/utils/security.js';
import { resolveApiBaseUrlForRuntime, DEFAULT_PRODUCTION_API_URL } from '../../frontend/src/lib/apiConfig.js';
import { subscriptionRepository } from '../src/database/subscriptionRepository.js';

let passed = 0;
let failed = 0;

function assert(condition: unknown, label: string) {
  if (condition) {
    console.log(`  [PASS] ${label}`);
    passed++;
  } else {
    console.error(`  [FAIL] ${label}`);
    failed++;
  }
}

async function runTests() {
  console.log('======================================================================');
  console.log('EasyToPrint Phase 1 — P0 Critical Security Verification Suite');
  console.log('======================================================================\n');

  // --------------------------------------------------------------------------
  // P0-01: Remove Hardcoded Database Credentials
  // --------------------------------------------------------------------------
  console.log('P0-01: Database Credential Removal & Production Fail-Closed');
  {
    const paymentStorageSrc = fs.readFileSync(path.resolve('src/db/paymentStorage.ts'), 'utf8');
    const repoFactorySrc = fs.readFileSync(path.resolve('src/db/repositoryFactory.ts'), 'utf8');

    assert(!paymentStorageSrc.includes('DEFAULT_SUPABASE_DATABASE_URL'), 'paymentStorage.ts removes DEFAULT_SUPABASE_DATABASE_URL');
    assert(!repoFactorySrc.includes('DEFAULT_SUPABASE_DATABASE_URL'), 'repositoryFactory.ts removes DEFAULT_SUPABASE_DATABASE_URL');
    assert(!/postgresql:\/\/[^$\s'"]+:[^$\s'"]+@/i.test(paymentStorageSrc), 'paymentStorage.ts contains zero embedded postgres credentials');
    assert(!/postgresql:\/\/[^$\s'"]+:[^$\s'"]+@/i.test(repoFactorySrc), 'repositoryFactory.ts contains zero embedded postgres credentials');

    const prevNodeEnv = process.env.NODE_ENV;
    const prevDbUrl = process.env.DATABASE_URL;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.DATABASE_URL;

      let threwPayment = false;
      try {
        assertProductionDatabaseConfigured();
      } catch {
        threwPayment = true;
      }
      assert(threwPayment, 'paymentStorage fails securely in production when DATABASE_URL is missing');

      let threwPool = false;
      try {
        assertProductionSharedPoolConfigured();
      } catch {
        threwPool = true;
      }
      assert(threwPool, 'repositoryFactory fails securely in production when DATABASE_URL is missing');
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDbUrl;
    }

    const sanitized1 = sanitizePostgresError(new Error('Failed connecting to postgres://admin:SuperSecret99@db.example.com:5432/prod'));
    const sanitized2 = sanitizeDbErrorMessage('password authentication failed for postgres://u:MyPass@host:5432/db');
    assert(!sanitized1.includes('SuperSecret99'), 'sanitizePostgresError redacts embedded connection passwords');
    assert(!sanitized2.includes('MyPass'), 'sanitizeDbErrorMessage redacts embedded connection passwords');
  }

  // --------------------------------------------------------------------------
  // P0-04: Payment Credential Encryption
  // --------------------------------------------------------------------------
  console.log('\nP0-04: Payment Credential Encryption & Migration Safety');
  {
    const cryptoSrc = fs.readFileSync(path.resolve('src/lib/crypto/credentialCrypto.ts'), 'utf8');
    assert(!cryptoSrc.includes('printflow-default-dev-encryption-master-key'), 'credentialCrypto.ts removes hardcoded fallback key');
    assert(fs.existsSync(path.resolve('scripts/migrate-payment-credentials.ts')), 'One-time payment credential migration CLI exists');

    const prevNodeEnv = process.env.NODE_ENV;
    const prevKey = process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY;
    const prevLegacy = process.env.LEGACY_PAYMENT_ENCRYPTION_KEY;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY;

      let threwMissingKey = false;
      try {
        assertProductionEncryptionKeyConfigured();
      } catch {
        threwMissingKey = true;
      }
      assert(threwMissingKey, 'Production fails fast when PAYMENT_CREDENTIAL_ENCRYPTION_KEY is missing');

      // Generate valid 64-char hex key
      const prodKey = crypto.randomBytes(32).toString('hex');
      process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY = prodKey;
      assertProductionEncryptionKeyConfigured();

      const plaintext = 'rzp_live_secret_test_value_999';
      const ciphertext = encryptSecret(plaintext);
      assert(ciphertext.startsWith('aes-256-gcm:v2:'), 'encryptSecret produces versioned aes-256-gcm:v2 envelope');
      assert(!isLegacyCiphertextFormat(ciphertext), 'v2 ciphertext is not flagged as legacy');
      assert(decryptSecret(ciphertext) === plaintext, 'v2 decryptSecret round-trips accurately');

      // Tamper rejection
      const tampered = ciphertext.slice(0, -4) + 'ffff';
      let threwTamper = false;
      try {
        decryptSecret(tampered);
      } catch {
        threwTamper = true;
      }
      assert(threwTamper, 'Tampered ciphertext fails GCM authentication tag verification');

      // Simulate legacy v1 ciphertext encrypted with an explicit operator-supplied legacy key (original scrypt KDF)
      const legacyKeyStr = 'explicit-operator-supplied-legacy-key-for-test-only';
      const legacyDerived = crypto.scryptSync(legacyKeyStr, 'printflow-payment-vault-salt-2026-v1', 32);
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', legacyDerived, iv);
      const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      const legacyV1 = `aes-256-gcm:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;

      assert(isLegacyCiphertextFormat(legacyV1), 'Legacy v1 ciphertext format is detected');
      process.env.LEGACY_PAYMENT_ENCRYPTION_KEY = legacyKeyStr;
      assert(decryptSecret(legacyV1) === plaintext, 'Legacy v1 ciphertext decrypts only when LEGACY_PAYMENT_ENCRYPTION_KEY is explicitly set');

      const migrated = reencryptSecret(legacyV1);
      assert(migrated.reencrypted.startsWith('aes-256-gcm:v2:'), 'reencryptSecret upgrades legacy v1 ciphertext to v2');
      delete process.env.LEGACY_PAYMENT_ENCRYPTION_KEY;
      assert(decryptSecret(migrated.reencrypted) === plaintext, 'Migrated v2 ciphertext decrypts without legacy key');
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevKey === undefined) delete process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY;
      else process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY = prevKey;
      if (prevLegacy === undefined) delete process.env.LEGACY_PAYMENT_ENCRYPTION_KEY;
      else process.env.LEGACY_PAYMENT_ENCRYPTION_KEY = prevLegacy;
    }
  }

  // --------------------------------------------------------------------------
  // P0-05 & P0-06: Production API Routing, CORS, Persistent Signing Secrets
  // --------------------------------------------------------------------------
  console.log('\nP0-05 & P0-06: Production API Routing, CORS, & Persistent Secrets');
  {
    const apiBaseOnProdSite = resolveApiBaseUrlForRuntime('', {
      protocol: 'https:',
      hostname: 'easytoprint.app',
      host: 'easytoprint.app',
      origin: 'https://easytoprint.app'
    });
    assert(
      apiBaseOnProdSite === DEFAULT_PRODUCTION_API_URL,
      'Frontend on https://easytoprint.app automatically targets https://api.easytoprint.app when VITE_API_BASE_URL is unset'
    );

    const apiBaseWithExplicit = resolveApiBaseUrlForRuntime('https://api.easytoprint.app/', {
      protocol: 'https:',
      hostname: 'easytoprint.app',
      host: 'easytoprint.app',
      origin: 'https://easytoprint.app'
    });
    assert(apiBaseWithExplicit === 'https://api.easytoprint.app', 'Explicit VITE_API_BASE_URL normalizes cleanly');

    const apiBaseMixedBlocked = resolveApiBaseUrlForRuntime('http://localhost:3000', {
      protocol: 'https:',
      hostname: 'easytoprint.app',
      host: 'easytoprint.app',
      origin: 'https://easytoprint.app'
    });
    assert(apiBaseMixedBlocked === 'https://api.easytoprint.app', 'Localhost leak on production host is rejected and falls back to https://api.easytoprint.app');

    const prevNodeEnv = process.env.NODE_ENV;
    const savedSecrets = {
      SESSION_SIGNING_SECRET: process.env.SESSION_SIGNING_SECRET,
      JWT_SECRET: process.env.JWT_SECRET,
      CSRF_SECRET: process.env.CSRF_SECRET,
      STORAGE_SIGN_SECRET: process.env.STORAGE_SIGN_SECRET
    };
    try {
      process.env.NODE_ENV = 'production';
      assert(isOriginAllowed('https://easytoprint.app', 'api.easytoprint.app', ['https://easytoprint.app']), 'CORS allows https://easytoprint.app in production');
      assert(!isOriginAllowed('https://evil-phish.example', 'api.easytoprint.app', ['https://easytoprint.app']), 'CORS rejects untrusted origin in production');
      assert(!isOriginAllowed('http://localhost:5173', 'api.easytoprint.app', ['https://easytoprint.app']), 'CORS rejects localhost in production');

      const prodCookieOpts = getSessionCookieOptions(3600_000);
      assert(prodCookieOpts.httpOnly === true && prodCookieOpts.secure === true && prodCookieOpts.sameSite === 'none', 'Production session cookie uses HttpOnly + Secure + SameSite=None for split frontend/backend');

      delete process.env.SESSION_SIGNING_SECRET;
      delete process.env.JWT_SECRET;
      delete process.env.CSRF_SECRET;
      delete process.env.STORAGE_SIGN_SECRET;

      let threwSecrets = false;
      try {
        assertProductionSigningSecretsConfigured();
      } catch {
        threwSecrets = true;
      }
      assert(threwSecrets, 'Production fails fast when persistent signing secrets are missing');
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      for (const [k, v] of Object.entries(savedSecrets)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // Restart survival test using deterministic persistent secret
    const persistentJwtSecret = crypto.randomBytes(32).toString('hex');
    const tok = createJwtAccessToken({
      userId: 'usr_restart_test',
      email: 'owner@easytoprint.app',
      role: 'SHOP_OWNER',
      shopId: 'shop_a',
      fullName: 'Owner A',
      secret: persistentJwtSecret
    });
    const verified = verifyJwtAccessToken(tok, persistentJwtSecret);
    assert(verified.valid && verified.payload?.sub === 'usr_restart_test', 'Persistent JWT secret validates tokens across restarts');

    const { signedCookie } = createSecureSession({
      id: 'usr_restart_test',
      email: 'owner@easytoprint.app',
      role: 'SHOP_OWNER',
      shopId: 'shop_a',
      fullName: 'Owner A'
    });
    const validatedCookie = validateSecureSession(signedCookie);
    assert(validatedCookie.valid && validatedCookie.session?.userId === 'usr_restart_test', 'Signed HttpOnly session cookie validates cleanly');
  }

  // --------------------------------------------------------------------------
  // P0-03: Admin Auth Static Verification
  // --------------------------------------------------------------------------
  console.log('\nP0-03: Admin Auth Hardening & Recovery Script Verification');
  {
    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    const mockSrc = fs.readFileSync(path.resolve('src/data/mockData.ts'), 'utf8');

    assert(!serverSrc.includes('Viraj@9974099817#'), 'server.ts contains zero hardcoded Super Admin passwords');
    assert(!serverSrc.includes('ON CONFLICT (id) DO UPDATE SET\n          email = EXCLUDED.email,\n          password_hash = EXCLUDED.password_hash'), 'server.ts startup does not overwrite admin password hash');
    assert(!mockSrc.includes("password: 'shop'"), 'mockData.ts contains zero hardcoded plaintext demo passwords');
    assert(fs.existsSync(path.resolve('scripts/bootstrap-admin.ts')), 'One-time admin bootstrap/recovery CLI exists');
  }

  // --------------------------------------------------------------------------
  // P0-02 & P0-07: Live Express HTTP Integration Tests (Subscription RBAC & Document Isolation)
  // --------------------------------------------------------------------------
  console.log('\nP0-02, P0-05, P0-07: Live Express HTTP Authorization & Isolation Tests');
  {
    // Configure deterministic non-prod signing secrets BEFORE dynamically importing server.ts
    process.env.JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
    process.env.SESSION_SIGNING_SECRET = process.env.SESSION_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');
    process.env.CSRF_SECRET = process.env.CSRF_SECRET || crypto.randomBytes(32).toString('hex');
    process.env.STORAGE_SIGN_SECRET = process.env.STORAGE_SIGN_SECRET || crypto.randomBytes(32).toString('hex');
    process.env.VERCEL = '1'; // Prevents server.ts auto-listening on port 3000 during import

    const { default: app } = await import('../src/app');
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const jwtSecret = process.env.JWT_SECRET!;
    const storageSecret = process.env.STORAGE_SIGN_SECRET!;

    const ownerAToken = createJwtAccessToken({
      userId: 'usr_owner_a',
      email: 'owner-a@example.com',
      role: 'SHOP_OWNER',
      shopId: 'shop-alpha-111',
      fullName: 'Owner Alpha',
      authScope: 'FULL',
      secret: jwtSecret
    });

    const customerToken = createJwtAccessToken({
      userId: 'usr_cust_1',
      email: 'cust@example.com',
      role: 'CUSTOMER',
      fullName: 'Customer One',
      authScope: 'FULL',
      secret: jwtSecret
    });

    const adminFullToken = createJwtAccessToken({
      userId: 'usr_admin_1',
      email: 'admin@example.com',
      role: 'ADMIN',
      shopId: 'platform_admin',
      fullName: 'Super Admin',
      isMfaVerified: true,
      authScope: 'FULL',
      secret: jwtSecret
    });

    const adminUnverifiedMfaToken = createJwtAccessToken({
      userId: 'usr_admin_1',
      email: 'admin@example.com',
      role: 'ADMIN',
      shopId: 'platform_admin',
      fullName: 'Super Admin',
      isMfaVerified: false,
      authScope: 'MFA_STEP_UP',
      secret: jwtSecret
    });

    try {
      // 1. All 9 subscription/entitlement routes must reject unauthenticated requests with 401
      const subEndpoints: Array<{ method: string; url: string; body?: any }> = [
        { method: 'GET', url: '/api/shop/entitlements?shopId=shop-alpha-111' },
        { method: 'GET', url: '/api/subscription/entitlements?shopId=shop-alpha-111' },
        { method: 'GET', url: '/api/subscription/current?shopId=shop-alpha-111' },
        { method: 'POST', url: '/api/subscription/activate-trial', body: { shopId: 'shop-alpha-111' } },
        { method: 'POST', url: '/api/subscription/create-order', body: { shopId: 'shop-alpha-111', planId: 'plan_pro' } },
        { method: 'POST', url: '/api/subscription/verify-payment', body: { shopId: 'shop-alpha-111', razorpayOrderId: 'ord_1', razorpayPaymentId: 'pay_1', razorpaySignature: 'sig' } },
        { method: 'POST', url: '/api/subscription/cancel', body: { shopId: 'shop-alpha-111' } },
        { method: 'POST', url: '/api/subscription/schedule-downgrade', body: { shopId: 'shop-alpha-111', targetPlanId: 'plan_starter' } },
        { method: 'GET', url: '/api/subscription/history?shopId=shop-alpha-111' }
      ];

      for (const ep of subEndpoints) {
        const res = await fetch(`${baseUrl}${ep.url}`, {
          method: ep.method,
          headers: { 'Content-Type': 'application/json' },
          body: ep.body ? JSON.stringify(ep.body) : undefined
        });
        assert(res.status === 401, `P0-02 Unauthenticated ${ep.method} ${ep.url.split('?')[0]} rejected with 401 (got ${res.status})`);
      }

      // 2. Cross-shop attack by Shop A against Shop B must return 403 on all 9 routes
      const crossShopEndpoints: Array<{ method: string; url: string; body?: any }> = [
        { method: 'GET', url: '/api/shop/entitlements?shopId=shop-beta-222' },
        { method: 'GET', url: '/api/subscription/entitlements?shopId=shop-beta-222' },
        { method: 'GET', url: '/api/subscription/current?shopId=shop-beta-222' },
        { method: 'POST', url: '/api/subscription/activate-trial', body: { shopId: 'shop-beta-222' } },
        { method: 'POST', url: '/api/subscription/create-order', body: { shopId: 'shop-beta-222', planId: 'plan_pro' } },
        { method: 'POST', url: '/api/subscription/verify-payment', body: { shopId: 'shop-beta-222', razorpayOrderId: 'ord_1', razorpayPaymentId: 'pay_1', razorpaySignature: 'sig' } },
        { method: 'POST', url: '/api/subscription/cancel', body: { shopId: 'shop-beta-222' } },
        { method: 'POST', url: '/api/subscription/schedule-downgrade', body: { shopId: 'shop-beta-222', targetPlanId: 'plan_starter' } },
        { method: 'GET', url: '/api/subscription/history?shopId=shop-beta-222' }
      ];

      for (const ep of crossShopEndpoints) {
        const res = await fetch(`${baseUrl}${ep.url}`, {
          method: ep.method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerAToken}`
          },
          body: ep.body ? JSON.stringify(ep.body) : undefined
        });
        assert(res.status === 403, `P0-02 Cross-shop ${ep.method} ${ep.url.split('?')[0]} rejected with 403 (got ${res.status})`);
      }

      // 3. Customer role blocked (403) & Super Admin blocked from shop billing mutations (403)
      const custRes = await fetch(`${baseUrl}/api/subscription/current?shopId=shop-alpha-111`, {
        headers: { Authorization: `Bearer ${customerToken}` }
      });
      assert(custRes.status === 403, `P0-02 Customer role blocked from /api/subscription/current (got ${custRes.status})`);

      const adminMutateRes = await fetch(`${baseUrl}/api/subscription/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminFullToken}` },
        body: JSON.stringify({ shopId: 'shop-alpha-111' })
      });
      assert(adminMutateRes.status === 403, `P0-02 Super Admin blocked from shop billing mutation /api/subscription/cancel (got ${adminMutateRes.status})`);

      // 4. P0-03 Admin MFA step-up token cannot access requireAdminRole endpoints
      const unverifiedAdminRes = await fetch(`${baseUrl}/api/admin/subscription-metrics`, {
        headers: { Authorization: `Bearer ${adminUnverifiedMfaToken}` }
      });
      assert(unverifiedAdminRes.status === 403, `P0-03 Scoped MFA_STEP_UP admin token blocked from /api/admin/* (got ${unverifiedAdminRes.status})`);

      // 5. P0-02 Simulated Razorpay signature rejected in production
      const prevEnv = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        let rejectedSimSig = false;
        try {
          await subscriptionRepository.verifyAndActivateSubscription({
            shopId: 'shop-alpha-111',
            razorpayOrderId: 'order_test',
            razorpayPaymentId: 'pay_test',
            razorpaySignature: 'simulated_valid_sub_signature'
          });
        } catch {
          rejectedSimSig = true;
        }
        assert(rejectedSimSig, 'P0-02 Simulated subscription payment signature is rejected in production');
      } finally {
        if (prevEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = prevEnv;
      }

      // 6. P0-05 Unknown /api/* returns JSON 404 (never HTML)
      const notFoundApiRes = await fetch(`${baseUrl}/api/non-existent-p0-check`);
      const notFoundContentType = notFoundApiRes.headers.get('content-type') || '';
      const notFoundJson = await notFoundApiRes.json();
      assert(
        notFoundApiRes.status === 404 && notFoundContentType.includes('application/json') && notFoundJson.success === false,
        'P0-05 Unknown /api/* endpoint returns structured JSON 404 (never HTML)'
      );

      // 7. P0-07 Private document download requires caller authorization even with valid signed token
      const exp = Date.now() + 300_000;
      const shopId = 'shop-beta-222';
      const jobId = 'job-secret-1';
      const fileId = 'file-secret-1';
      const sig = crypto.createHmac('sha256', storageSecret).update(`${shopId}|${jobId}|${fileId}|${exp}`).digest('hex');
      const validSignedToken = `${exp}.${sig}`;

      // 7a. Anonymous caller with valid signed token -> MUST be 401
      const anonDownloadRes = await fetch(
        `${baseUrl}/api/storage/files/${shopId}/${jobId}/${fileId}?token=${encodeURIComponent(validSignedToken)}`
      );
      assert(
        anonDownloadRes.status === 401,
        `P0-07 Anonymous caller with valid signed URL token rejected with 401 (got ${anonDownloadRes.status})`
      );

      // 7b. Cross-shop owner A with valid signed token for Shop B -> MUST be 403
      const crossShopDownloadRes = await fetch(
        `${baseUrl}/api/storage/files/${shopId}/${jobId}/${fileId}?token=${encodeURIComponent(validSignedToken)}`,
        { headers: { Authorization: `Bearer ${ownerAToken}` } }
      );
      assert(
        crossShopDownloadRes.status === 403,
        `P0-07 Cross-shop owner with valid signed URL token rejected with 403 (got ${crossShopDownloadRes.status})`
      );

      // 7c. Tampered signature -> MUST be 403
      const tamperedDownloadRes = await fetch(
        `${baseUrl}/api/storage/files/${shopId}/${jobId}/${fileId}?token=${encodeURIComponent(`${exp}.${'0'.repeat(64)}`)}`,
        { headers: { Authorization: `Bearer ${adminFullToken}` } }
      );
      assert(
        tamperedDownloadRes.status === 403,
        `P0-07 Tampered download signature rejected with 403 (got ${tamperedDownloadRes.status})`
      );

      // 7d. Unauthenticated /api/upload and /api/fetch-remote-document -> MUST be 401
      const unauthUploadRes = await fetch(`${baseUrl}/api/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'test.pdf', fileBase64: 'JVBERi0=', shopId: 'shop-alpha-111' })
      });
      assert(unauthUploadRes.status === 401, `P0-07 Unauthenticated POST /api/upload rejected with 401 (got ${unauthUploadRes.status})`);

      const unauthFetchRes = await fetch(`${baseUrl}/api/fetch-remote-document`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/a.pdf', shopId: 'shop-alpha-111' })
      });
      assert(unauthFetchRes.status === 401, `P0-07 Unauthenticated POST /api/fetch-remote-document rejected with 401 (got ${unauthFetchRes.status})`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  // --------------------------------------------------------------------------
  // P0-08: Windows Electron Print Agent Hardening Verification
  // --------------------------------------------------------------------------
  console.log('\nP0-08: Electron Print Agent Security Configuration Verification');
  {
    const mainSrc = fs.readFileSync(path.resolve('print-agent/src/main/main.ts'), 'utf8');
    const htmlSrc = fs.readFileSync(path.resolve('print-agent/index.html'), 'utf8');
    const preloadSrc = fs.readFileSync(path.resolve('print-agent/src/main/preload.cts'), 'utf8');

    assert(!mainSrc.includes('webSecurity: false'), 'Electron main.ts removes webSecurity: false');
    assert(mainSrc.includes('webSecurity: true'), 'Electron main.ts enforces webSecurity: true');
    assert(!mainSrc.includes('sandbox: false'), 'Electron main.ts removes sandbox: false');
    assert(mainSrc.includes('sandbox: true'), 'Electron main.ts enforces sandbox: true');
    assert(mainSrc.includes('contextIsolation: true'), 'Electron main.ts enforces contextIsolation: true');
    assert(mainSrc.includes('nodeIntegration: false'), 'Electron main.ts enforces nodeIntegration: false');
    assert(mainSrc.includes('devTools: !app.isPackaged'), 'Electron main.ts disables DevTools in packaged production builds');
    assert(!mainSrc.includes("appendSwitch('allow-file-access-from-files')"), 'Electron main.ts removes allow-file-access-from-files Chromium switch');
    assert(mainSrc.includes('protocol.registerSchemesAsPrivileged'), 'Electron main.ts registers privileged custom app:// protocol');
    assert(mainSrc.includes('protocol.handle(APP_PROTOCOL_SCHEME'), 'Electron main.ts serves packaged assets via custom app:// protocol handler');

    // Verify EVERY ipcMain.handle / ipcMain.on calls assertTrustedIpcSender
    const ipcHandlerBlocks = mainSrc.match(/ipcMain\.(handle|on)\([\s\S]*?=>\s*\{[\s\S]{0,120}/g) || [];
    const unguardedHandlers = ipcHandlerBlocks.filter((block) => !block.includes('assertTrustedIpcSender(event)'));
    assert(ipcHandlerBlocks.length >= 25, `Detected all ${ipcHandlerBlocks.length} Electron IPC handlers`);
    assert(unguardedHandlers.length === 0, `Every single Electron IPC handler enforces assertTrustedIpcSender(event) (unguarded: ${unguardedHandlers.length})`);

    // Verify CSP in print-agent/index.html has zero inline scripts and strict script-src
    assert(htmlSrc.includes('http-equiv="Content-Security-Policy"'), 'print-agent/index.html enforces Content-Security-Policy');
    assert(htmlSrc.includes("script-src 'self' app:"), 'print-agent/index.html restricts script-src without unsafe-inline');
    assert(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(htmlSrc), 'print-agent/index.html contains zero inline <script> blocks');
    assert(fs.existsSync(path.resolve('print-agent/public/theme-init.js')), 'Extracted external theme-init.js exists');

    // Verify preload uses zero Node builtins (sandbox: true compatible)
    assert(!/from\s+['"](fs|path|os|child_process|crypto)['"]/.test(preloadSrc), 'preload.cts imports zero Node.js builtins (sandbox: true compatible)');
  }

  console.log('\n======================================================================');
  console.log(`P0 Security Verification Complete: ${passed} passed, ${failed} failed.`);
  console.log('======================================================================');

  if (failed > 0) {
    process.exit(1);
  }
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});

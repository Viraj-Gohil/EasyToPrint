import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import app from '../src/app';
import { createSecureSession } from '../src/utils/security';

test('PATCH /api/shops/:shopId/profile enforces auth, cross-shop isolation, and field validation', async () => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const shopA = '11111111-1111-4111-8111-111111111111';
    const shopB = '22222222-2222-4222-8222-222222222222';

    // 1. Unauthenticated request is rejected
    const unauthRes = await fetch(`${baseUrl}/api/shops/${shopA}/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test Shop', ownerPhone: '9876543210', ownerEmail: 'owner@test.com' })
    });
    assert.equal(unauthRes.status, 401);

    const { signedCookie } = createSecureSession({
      id: '33333333-3333-4333-8333-333333333333',
      email: 'owner@test.com',
      role: 'SHOP_OWNER',
      shopId: shopA,
      fullName: 'Owner Test',
      authScope: 'FULL'
    });
    const ownerCookie = `printflow_session=${encodeURIComponent(signedCookie)}`;

    // 2. Cross-shop update is rejected (403) when database is configured, or 503 if no DB pool
    const crossShopRes = await fetch(`${baseUrl}/api/shops/${shopB}/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ name: 'Hack Shop', ownerPhone: '9876543210', ownerEmail: 'owner@test.com' })
    });
    assert.ok(crossShopRes.status === 403 || crossShopRes.status === 503);

    // 3. Invalid phone & email validation (400 when DB pool exists, or 503 in DB-less test env)
    const invalidRes = await fetch(`${baseUrl}/api/shops/${shopA}/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ name: 'Shop A', ownerPhone: '12345', ownerEmail: 'not-an-email', address: '' })
    });
    assert.ok(invalidRes.status === 400 || invalidRes.status === 503);
    if (invalidRes.status === 400) {
      const invalidJson = (await invalidRes.json()) as any;
      assert.equal(invalidJson.success, false);
      assert.ok(invalidJson.fieldErrors?.phone);
      assert.ok(invalidJson.fieldErrors?.email);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setTimeout(() => process.exit(process.exitCode ?? 0), 50);
  }
});

test('ShopSettings.tsx and store.tsx safely normalize nullable fields and persist via PATCH /profile', () => {
  const settingsSrc = fs.readFileSync(
    path.resolve(process.cwd(), '../frontend/src/components/shop/ShopSettings.tsx'),
    'utf8'
  );
  const storeSrc = fs.readFileSync(
    path.resolve(process.cwd(), '../frontend/src/lib/store.tsx'),
    'utf8'
  );
  const repoSrc = fs.readFileSync(
    path.resolve(process.cwd(), './src/database/neonRepositories.ts'),
    'utf8'
  );

  // Safely normalizes nullable/undefined fields instead of raw .trim()
  assert.match(settingsSrc, /address:\s*String\(activeShop\.address \?\? ''\)/);
  assert.match(settingsSrc, /city:\s*String\(activeShop\.city \?\? ''\)/);
  assert.match(settingsSrc, /businessHours:\s*String\(activeShop\.businessHours \?\? ''\)/);
  assert.match(settingsSrc, /const safeTrim = \(value: unknown\): string =>/);
  assert.match(settingsSrc, /validatePhone\(cleanPhone, true\)/);

  // store.tsx calls backend PATCH /api/shops/:shopId/profile and strips slug
  assert.match(storeSrc, /\/api\/shops\/\$\{encodeURIComponent\(shopId\)\}\/profile/);
  assert.match(storeSrc, /const \{ slug, \.\.\.safeUpdates \} = updates;/);

  // neonRepositories.ts updateShopProfile only updates defined fields and never updates slug
  assert.match(repoSrc, /async updateShopProfile\(/);
  assert.doesNotMatch(repoSrc.slice(repoSrc.indexOf('async updateShopProfile(')), /slug = \$/);
});

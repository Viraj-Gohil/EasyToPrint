import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import app from '../src/app';
import { activeServerSessions, createSecureSession, getSessionCookieOptions } from '../src/utils/security';
import { authenticatePrintAgent, pairPrintAgent } from '../src/database/paymentStorage';

test('Frontend regenerateAgentToken uses authenticatedFetch (no same-origin credentials)', () => {
  const storePath = path.resolve(process.cwd(), '../frontend/src/lib/store.tsx');
  const src = fs.readFileSync(storePath, 'utf8');
  assert.doesNotMatch(src, /credentials:\s*['"]same-origin['"]/);
  assert.match(src, /authenticatedFetch\(`\/api\/agent\/\$\{encodeURIComponent\(agentId\)\}\/rotate-token`/);
});

test('Session cookie options support cross-origin production requests', () => {
  const origEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    const opts = getSessionCookieOptions();
    assert.equal(opts.httpOnly, true);
    assert.equal(opts.secure, true);
    assert.equal(opts.sameSite, 'none');
  } finally {
    process.env.NODE_ENV = origEnv;
  }
});

test('Agent token rotation enforces shop-owner auth, cross-tenant isolation, session persistence, and old-token revocation', async () => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const shopA = `shop_tok_a_${Date.now()}`;
  const shopB = `shop_tok_b_${Date.now()}`;
  const agentA = `agent_${shopA}`;

  try {
    // 1. Unauthenticated rotate-token is rejected with 401
    const unauthRes = await fetch(`${baseUrl}/api/agent/${agentA}/rotate-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentId: agentA, shopId: shopA })
    });
    assert.equal(unauthRes.status, 401);

    // 2. Create authenticated shop owner session & simulate backend restart by clearing activeServerSessions
    const { signedCookie } = createSecureSession({
      id: `usr_${Date.now()}`,
      email: `owner_${Date.now()}@example.com`,
      role: 'SHOP_OWNER',
      shopId: shopA,
      fullName: 'Shop A Owner',
      authScope: 'FULL'
    });
    activeServerSessions.clear();

    const cookieHeader = `printflow_session=${encodeURIComponent(signedCookie)}`;

    // 3. Session persists after simulated restart
    const sessRes = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal(sessRes.status, 200);
    const sessJson = (await sessRes.json()) as any;
    assert.equal(sessJson.success, true);
    assert.equal(sessJson.user.shopId, shopA);

    // 4. First token generation succeeds for own shop
    const rot1Res = await fetch(`${baseUrl}/api/agent/${agentA}/rotate-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader
      },
      body: JSON.stringify({ agentId: agentA, shopId: shopA, deviceName: 'COUNTER-PC01' })
    });
    assert.equal(rot1Res.status, 200);
    const rot1Json = (await rot1Res.json()) as any;
    assert.equal(rot1Json.success, true);
    const firstToken = rot1Json.newAuthToken;
    assert.ok(firstToken && firstToken.startsWith('agt_tok_'));

    // 5. Cross-shop token generation is blocked with 403
    const crossShopRes = await fetch(`${baseUrl}/api/agent/agent_${shopB}/rotate-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader
      },
      body: JSON.stringify({ agentId: `agent_${shopB}`, shopId: shopB })
    });
    assert.equal(crossShopRes.status, 403);

    // 6. Regenerating token revokes firstToken and activates secondToken
    const rot2Res = await fetch(`${baseUrl}/api/agent/${agentA}/rotate-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader
      },
      body: JSON.stringify({ agentId: agentA, shopId: shopA, deviceName: 'COUNTER-PC01' })
    });
    assert.equal(rot2Res.status, 200);
    const rot2Json = (await rot2Res.json()) as any;
    const secondToken = rot2Json.newAuthToken;
    assert.ok(secondToken && secondToken !== firstToken);

    const oldAuth = await authenticatePrintAgent({ agentId: agentA, token: firstToken, targetShopId: shopA });
    assert.equal(oldAuth.valid, false);

    // 6b. Pairing via /api/agent/pair with OLD revoked token or random token is rejected with 401
    const pairOldRes = await fetch(`${baseUrl}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: shopA, authToken: firstToken, deviceName: 'COUNTER-PC01' })
    });
    assert.equal(pairOldRes.status, 401);

    const pairRandomRes = await fetch(`${baseUrl}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: shopA, authToken: 'agt_tok_invalid_random_token_123456', deviceName: 'COUNTER-PC01' })
    });
    assert.equal(pairRandomRes.status, 401);

    // 6c. Pairing via /api/agent/pair with NEW token against DIFFERENT shop is rejected with 401
    const pairWrongShopRes = await fetch(`${baseUrl}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: shopB, authToken: secondToken, deviceName: 'COUNTER-PC01' })
    });
    assert.equal(pairWrongShopRes.status, 401);

    // 6d. Pairing via /api/agent/pair with NEW token against own shop succeeds
    const pairNewRes = await fetch(`${baseUrl}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: shopA, authToken: secondToken, deviceName: 'COUNTER-PC01', agentId: agentA })
    });
    assert.equal(pairNewRes.status, 200);
    const pairNewJson = (await pairNewRes.json()) as any;
    assert.equal(pairNewJson.success, true);
    assert.equal(pairNewJson.status, 'ONLINE');

    const newAuth = await authenticatePrintAgent({ agentId: agentA, token: secondToken, targetShopId: shopA });
    assert.equal(newAuth.valid, true);
    assert.equal(newAuth.shopId, shopA);

    // 7. Heartbeat with new token succeeds & active-status shows ONLINE
    const hbRes = await fetch(`${baseUrl}/api/agent/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-agent-id': agentA,
        'x-agent-token': secondToken
      },
      body: JSON.stringify({ shopId: shopA, printers: [] })
    });
    assert.equal(hbRes.status, 200);

    const statusRes = await fetch(`${baseUrl}/api/agent/active-status?shopId=${encodeURIComponent(shopA)}`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as any;
    assert.equal(statusJson.status, 'ONLINE');

    // 8. Automatic device handover revokes old device session
    const pairedNew = await pairPrintAgent({
      shopId: shopA,
      token: secondToken,
      deviceName: 'COUNTER-PC02',
      agentId: `agent_${shopA}_pc02`
    });
    assert.ok(pairedNew);
    const oldDeviceAfterHandover = await authenticatePrintAgent({
      agentId: agentA,
      token: secondToken,
      targetShopId: shopA
    });
    assert.equal(oldDeviceAfterHandover.valid, false);
    assert.equal(oldDeviceAfterHandover.code, 'SESSION_REPLACED');

    // 9. Website-controlled remote disconnect revokes active device & rejects heartbeat/re-pair
    const remoteDiscRes = await fetch(`${baseUrl}/api/agent/disconnect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader
      },
      body: JSON.stringify({ shopId: shopA })
    });
    assert.equal(remoteDiscRes.status, 200);

    const postDiscHbRes = await fetch(`${baseUrl}/api/agent/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-agent-id': pairedNew.agentId,
        'x-agent-token': secondToken
      },
      body: JSON.stringify({ shopId: shopA, printers: [] })
    });
    assert.equal(postDiscHbRes.status, 403);
    const postDiscHbJson = (await postDiscHbRes.json()) as any;
    assert.equal(postDiscHbJson.code, 'REVOKED');

    // Explicit re-pairing with the still-valid shop pairing token creates a fresh session
    const postDiscPairRes = await fetch(`${baseUrl}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: shopA, authToken: secondToken, deviceName: 'COUNTER-PC02' })
    });
    assert.equal(postDiscPairRes.status, 200);

    // 10. Regenerating token after remote disconnect allows clean reconnection
    const rot3Res = await fetch(`${baseUrl}/api/agent/${agentA}/rotate-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader
      },
      body: JSON.stringify({ agentId: agentA, shopId: shopA, deviceName: 'COUNTER-PC02' })
    });
    assert.equal(rot3Res.status, 200);
    const thirdToken = ((await rot3Res.json()) as any).newAuthToken;
    const reconnectRes = await fetch(`${baseUrl}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: shopA, authToken: thirdToken, deviceName: 'COUNTER-PC02', agentId: agentA })
    });
    assert.equal(reconnectRes.status, 200);

    // 11. Graceful app shutdown (/api/agent/offline) marks OFFLINE without revoking token
    const offlineRes = await fetch(`${baseUrl}/api/agent/offline`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-agent-id': agentA,
        'x-agent-token': thirdToken
      },
      body: JSON.stringify({ shopId: shopA })
    });
    assert.equal(offlineRes.status, 200);

    const statusAfterClose = await fetch(`${baseUrl}/api/agent/active-status?shopId=${encodeURIComponent(shopA)}`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal(statusAfterClose.status, 200);
    const statusAfterCloseJson = (await statusAfterClose.json()) as any;
    assert.equal(statusAfterCloseJson.status, 'OFFLINE');

    // Reopening app with preserved token brings agent back ONLINE
    const reopenHbRes = await fetch(`${baseUrl}/api/agent/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-agent-id': agentA,
        'x-agent-token': thirdToken
      },
      body: JSON.stringify({ shopId: shopA, printers: [] })
    });
    assert.equal(reopenHbRes.status, 200);

    // 12. Pairing with leading/trailing whitespace trims cleanly & active-status reflects DISCONNECTED after remote disconnect
    const trimmedPairRes = await fetch(`${baseUrl}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: `  ${shopA}  `, authToken: `  ${thirdToken}  `, deviceName: 'DESKTOP-SYNC-PC', agentId: agentA })
    });
    assert.equal(trimmedPairRes.status, 200);

    const discSyncRes = await fetch(`${baseUrl}/api/agent/disconnect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ shopId: shopA })
    });
    assert.equal(discSyncRes.status, 200);

    const statusAfterDisc = await fetch(`${baseUrl}/api/agent/active-status?shopId=${encodeURIComponent(shopA)}`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal(statusAfterDisc.status, 200);
    const statusAfterDiscJson = (await statusAfterDisc.json()) as any;
    assert.equal(statusAfterDiscJson.connected, false);
    assert.equal(statusAfterDiscJson.printersCount, 0);

    // 15. Re-login with SAME valid pairing token after remote disconnect succeeds, then manual M2M logout revokes session while keeping token reusable
    const rePairAfterRemoteDisc = await fetch(`${baseUrl}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: shopA, authToken: thirdToken, deviceName: 'DESKTOP-SYNC-PC', agentId: agentA })
    });
    assert.equal(rePairAfterRemoteDisc.status, 200);

    const manualLogoutRes = await fetch(`${baseUrl}/api/agent/disconnect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-agent-id': agentA,
        'x-agent-token': thirdToken
      },
      body: JSON.stringify({ shopId: shopA })
    });
    assert.equal(manualLogoutRes.status, 200);

    // Revoked session heartbeat must be rejected after manual logout
    const revokedHbRes = await fetch(`${baseUrl}/api/agent/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-agent-id': agentA,
        'x-agent-token': thirdToken
      },
      body: JSON.stringify({ shopId: shopA, printers: [] })
    });
    assert.ok(revokedHbRes.status === 401 || revokedHbRes.status === 403);

    // Repeated login -> logout -> login with the SAME valid pairing token must succeed
    for (let cycle = 0; cycle < 2; cycle++) {
      const reLoginRes = await fetch(`${baseUrl}/api/agent/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shopId: shopA, authToken: thirdToken, deviceName: 'DESKTOP-SYNC-PC', agentId: agentA })
      });
      assert.equal(reLoginRes.status, 200);

      const cycleHb = await fetch(`${baseUrl}/api/agent/heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-agent-id': agentA,
          'x-agent-token': thirdToken
        },
        body: JSON.stringify({ shopId: shopA, printers: [] })
      });
      assert.equal(cycleHb.status, 200);

      const cycleLogout = await fetch(`${baseUrl}/api/agent/disconnect`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-agent-id': agentA,
          'x-agent-token': thirdToken
        },
        body: JSON.stringify({ shopId: shopA })
      });
      assert.equal(cycleLogout.status, 200);
    }

    // Old rotated token (secondToken) remains permanently rejected even when current session is logged out
    const staleOldTokenRes = await fetch(`${baseUrl}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: shopA, authToken: secondToken, deviceName: 'DESKTOP-SYNC-PC', agentId: agentA })
    });
    assert.equal(staleOldTokenRes.status, 401);

    // 13. ShopPrintAgent.tsx uses synchronized displayDeviceName in both banner and Device Host card
    const shopAgentSrc = fs.readFileSync(
      path.resolve(process.cwd(), '../frontend/src/components/shop/ShopPrintAgent.tsx'),
      'utf8'
    );
    assert.match(shopAgentSrc, /const displayDeviceName = activeDeviceInfo\?\.deviceName \|\| lastKnownDeviceName \|\| shopAgent\.deviceName;/);
    assert.match(shopAgentSrc, /<strong>Device Host:<\/strong> \{displayDeviceName\}/);

    // 14. Desktop Agent main.ts terminates on Close (X) instead of hiding to tray
    const mainTsSrc = fs.readFileSync(
      path.resolve(process.cwd(), '../desktop-agent/src/main/main.ts'),
      'utf8'
    );
    assert.doesNotMatch(mainTsSrc, /EasyToPrint Running in Background/);
    assert.match(mainTsSrc, /gracefulShutdownAndQuit/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setTimeout(() => process.exit(process.exitCode ?? 0), 50);
  }
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  OFFICIAL_SITE_URL,
  OFFICIAL_HOSTNAME,
  PREVIOUS_PRODUCTION_URL,
  getCanonicalSiteUrl,
  getShopQrBaseUrl,
  buildShopPortalUrl,
  getActiveRazorpayWebhookUrl,
  getRecommendedRazorpayWebhookUrl,
  shouldRedirectToCanonicalHost
} from '../src/utils/domainConfig.ts';
import {
  CANONICAL_DOMAIN,
  buildRobotsTxt,
  buildSitemapXml,
  getSeoForPath
} from '../src/utils/seoConfig.ts';
import { isOriginAllowed } from '../src/utils/security.ts';
import { getAppBaseUrl } from '../src/services/subscriptionEmailService.ts';
import {
  OFFICIAL_AGENT_SERVER_URL,
  PREVIOUS_AGENT_SERVER_URL,
  getDefaultAgentServerUrl,
  normalizeAgentServerUrl,
  buildAgentPortalUrl
} from '../../desktop-agent/src/shared/agentDomainConfig.ts';

const ALLOWED_ENV_VARS = [
  'APP_BASE_URL',
  'DATABASE_URL',
  'EMAIL_FROM',
  'NODE_ENV',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'RESEND_API_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_STORAGE_BUCKET',
  'SUPABASE_URL'
].sort();

function withEnv(overrides: Record<string, string | undefined>, fn: () => void) {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(prev)) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
  }
}

function testStrictExistingEnvVariablesOnly() {
  const rootDir = path.resolve(process.cwd());
  const envExampleContent = fs.readFileSync(path.join(rootDir, '.env.example'), 'utf-8');
  const parsedKeys = envExampleContent
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split('=')[0].trim())
    .sort();

  assert.deepEqual(
    parsedKeys,
    ALLOWED_ENV_VARS,
    '.env.example must contain ONLY the exact 11 existing environment variables'
  );
  assert.ok(
    envExampleContent.includes('APP_BASE_URL=https://easytoprint.app'),
    '.env.example must set APP_BASE_URL=https://easytoprint.app'
  );
  assert.ok(
    envExampleContent.includes('EMAIL_FROM="EasyToPrint Support <support@update.devpixel.space>"'),
    '.env.example must preserve EMAIL_FROM unchanged'
  );

  // Verify no newly invented env variables appear in migrated domain/backend/agent config modules
  const forbiddenEnvNames = [
    'NEXT_PUBLIC_SITE_URL',
    'SITE_URL',
    'FRONTEND_URL',
    'API_BASE_URL',
    'NEXT_PUBLIC_API_URL',
    'RAZORPAY_WEBHOOK_URL',
    'COOKIE_DOMAIN',
    'VITE_SITE_URL',
    'VITE_AGENT_DEFAULT_SERVER_URL'
  ];
  const checkedFiles = [
    'src/lib/domainConfig.ts',
    'server.ts',
    'src/lib/security.ts',
    'print-agent/src/shared/agentDomainConfig.ts'
  ];

  for (const relPath of checkedFiles) {
    const content = fs.readFileSync(path.join(rootDir, relPath), 'utf-8');
    for (const forbidden of forbiddenEnvNames) {
      const pattern = new RegExp(`\\b${forbidden}\\b`);
      assert.equal(
        pattern.test(content),
        false,
        `${relPath} must not introduce new environment variable ${forbidden}`
      );
    }
  }

  console.log('  ✅ Strict 11-variable environment compliance (zero new env vars) PASS');
}

function testCanonicalDomainConfig() {
  withEnv({ APP_BASE_URL: undefined }, () => {
    assert.equal(OFFICIAL_SITE_URL, 'https://easytoprint.app');
    assert.equal(OFFICIAL_HOSTNAME, 'easytoprint.app');
    assert.equal(PREVIOUS_PRODUCTION_URL, 'https://easytoprint.devpixel.space');
    assert.equal(getCanonicalSiteUrl(), 'https://easytoprint.app');
    assert.equal(getShopQrBaseUrl(), 'https://easytoprint.app');
    assert.equal(buildShopPortalUrl('shree-ganesh'), 'https://easytoprint.app/s/shree-ganesh');
    assert.equal(buildShopPortalUrl('/shree-ganesh/'), 'https://easytoprint.app/s/shree-ganesh');
    assert.equal(getAppBaseUrl(), 'https://easytoprint.app');
  });

  withEnv({ APP_BASE_URL: 'https://easytoprint.app/' }, () => {
    assert.equal(getCanonicalSiteUrl(), 'https://easytoprint.app');
    assert.equal(buildShopPortalUrl('demo-shop'), 'https://easytoprint.app/s/demo-shop');
  });

  console.log('  ✅ Canonical domain, QR URL, and APP_BASE_URL resolution PASS');
}

function testRedirectRules() {
  // Legacy domains & www -> must 301 redirect to https://easytoprint.app
  assert.equal(shouldRedirectToCanonicalHost('easytoprint.devpixel.space', 'https'), true);
  assert.equal(shouldRedirectToCanonicalHost('www.easytoprint.devpixel.space', 'https'), true);
  assert.equal(shouldRedirectToCanonicalHost('printflow.devpixel.space', 'https'), true);
  assert.equal(shouldRedirectToCanonicalHost('www.printflow.devpixel.space', 'https'), true);
  assert.equal(shouldRedirectToCanonicalHost('www.easytoprint.app', 'https'), true);
  assert.equal(shouldRedirectToCanonicalHost('easytoprint.app', 'http'), true);

  // Already canonical HTTPS or local dev -> must NOT redirect
  assert.equal(shouldRedirectToCanonicalHost('easytoprint.app', 'https'), false);
  assert.equal(shouldRedirectToCanonicalHost('localhost:3000', 'http'), false);
  assert.equal(shouldRedirectToCanonicalHost('127.0.0.1:3000', 'http'), false);
  assert.equal(shouldRedirectToCanonicalHost('easytoprint-preview.run.app', 'https'), false);

  console.log('  ✅ Canonical 301 redirect rules PASS (preserves old QR codes without redirect loops)');
}

function testOriginAndCorsValidation() {
  const allowed = ['https://easytoprint.app', 'http://localhost:3000'];

  // New official domain + www
  assert.equal(isOriginAllowed('https://easytoprint.app', undefined, allowed), true);
  assert.equal(isOriginAllowed('https://www.easytoprint.app', undefined, allowed), true);
  assert.equal(isOriginAllowed('https://shop.easytoprint.app', undefined, allowed), true);

  // Transition compatibility for legacy domain & localhost
  assert.equal(isOriginAllowed('https://easytoprint.devpixel.space', undefined, allowed), true);
  assert.equal(isOriginAllowed('https://www.easytoprint.devpixel.space', undefined, allowed), true);
  assert.equal(isOriginAllowed('http://localhost:3000', undefined, allowed), true);

  // Untrusted domains & unrelated devpixel.space subdomains must be blocked
  assert.equal(isOriginAllowed('https://evil.example.com', undefined, allowed), false);
  assert.equal(isOriginAllowed('https://unrelated.devpixel.space', undefined, allowed), false);
  assert.equal(isOriginAllowed('https://easytoprint.app.evil.com', undefined, allowed), false);

  console.log('  ✅ Origin/CORS allowlist & unrelated subdomain rejection PASS');
}

function testRazorpayWebhookSafety() {
  // Must preserve existing verified webhook URL until replaced & verified in Razorpay Dashboard
  assert.equal(
    getActiveRazorpayWebhookUrl(),
    'https://easytoprint.devpixel.space/api/payment/webhook'
  );
  assert.equal(
    getRecommendedRazorpayWebhookUrl(),
    'https://easytoprint.app/api/payment/webhook'
  );

  console.log('  ✅ Razorpay webhook safety preservation (no new env var) PASS');
}

function testSeoAndPublicAssets() {
  assert.equal(CANONICAL_DOMAIN, 'https://easytoprint.app');

  const homeSeo = getSeoForPath('/');
  assert.equal(homeSeo.canonical, 'https://easytoprint.app/');
  assert.equal(Boolean(homeSeo.ogImage?.startsWith('https://easytoprint.app/')), true);

  const robots = buildRobotsTxt();
  assert.ok(robots.includes('Sitemap: https://easytoprint.app/sitemap.xml'));
  assert.ok(!robots.includes('easytoprint.devpixel.space'));

  const sitemap = buildSitemapXml();
  assert.ok(sitemap.includes('<loc>https://easytoprint.app/</loc>'));
  assert.ok(!sitemap.includes('easytoprint.devpixel.space'));

  const rootDir = path.resolve(process.cwd());
  const publicRobots = fs.readFileSync(path.join(rootDir, 'public/robots.txt'), 'utf-8');
  assert.ok(publicRobots.includes('Sitemap: https://easytoprint.app/sitemap.xml'));
  assert.ok(!publicRobots.includes('easytoprint.devpixel.space'));

  const publicSitemap = fs.readFileSync(path.join(rootDir, 'public/sitemap.xml'), 'utf-8');
  assert.ok(publicSitemap.includes('<loc>https://easytoprint.app/</loc>'));
  assert.ok(!publicSitemap.includes('easytoprint.devpixel.space'));

  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf-8');
  assert.ok(indexHtml.includes('<link rel="canonical" href="https://easytoprint.app/" />'));
  assert.ok(indexHtml.includes('content="https://easytoprint.app/"'));
  assert.ok(indexHtml.includes('hkITMmoMyZiB1tjiq3KcCQpC8AqmyC_xFk46N4OK4fY'));

  const vercelJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf-8'));
  const hostRedirects = (vercelJson.redirects || []).filter((r: any) => Array.isArray(r.has));
  assert.equal(hostRedirects.length, 3, 'Expected 3 host-level domain redirects in vercel.json');
  for (const r of hostRedirects) {
    assert.equal(r.permanent, true);
    assert.ok(String(r.source).includes('(?!api/)'), 'Vercel host redirects must exclude /api/*');
    assert.equal(r.destination, 'https://easytoprint.app/:path');
  }

  console.log('  ✅ SEO metadata, robots.txt, sitemap.xml, index.html, and vercel.json PASS');
}

function testWindowsAgentDomainCompatibility() {
  withEnv(
    {
      AGENT_DEFAULT_SERVER_URL: undefined,
      APP_BASE_URL: undefined
    },
    () => {
      assert.equal(OFFICIAL_AGENT_SERVER_URL, 'https://easytoprint.app');
      assert.equal(PREVIOUS_AGENT_SERVER_URL, 'https://easytoprint.devpixel.space');
      assert.equal(getDefaultAgentServerUrl(), 'https://easytoprint.app');

      // New installs default to easytoprint.app
      assert.equal(normalizeAgentServerUrl(''), 'https://easytoprint.app');
      assert.equal(normalizeAgentServerUrl(undefined), 'https://easytoprint.app');

      // Existing installed agents pointing to easytoprint.devpixel.space keep working without breakage
      assert.equal(
        normalizeAgentServerUrl('https://easytoprint.devpixel.space/'),
        'https://easytoprint.devpixel.space'
      );

      // Retired printflow.devpixel.space upgrades cleanly to easytoprint.app
      assert.equal(
        normalizeAgentServerUrl('https://printflow.devpixel.space'),
        'https://easytoprint.app'
      );

      // Localhost dev URLs are preserved
      assert.equal(normalizeAgentServerUrl('http://localhost:3000/'), 'http://localhost:3000');

      // External portal links build cleanly
      assert.equal(
        buildAgentPortalUrl(undefined, '/shop/subscription'),
        'https://easytoprint.app/shop/subscription'
      );
      assert.equal(
        buildAgentPortalUrl('https://easytoprint.devpixel.space', '/shop/subscription'),
        'https://easytoprint.devpixel.space/shop/subscription'
      );
    }
  );

  withEnv({ AGENT_DEFAULT_SERVER_URL: undefined, APP_BASE_URL: 'https://easytoprint.app/' }, () => {
    assert.equal(getDefaultAgentServerUrl(), 'https://easytoprint.app');
  });

  console.log('  ✅ Windows Electron Agent defaults & backward compatibility PASS');
}

async function main() {
  console.log('Running EasyToPrint Strict-Env Domain Migration Verification Suite...\n');
  testStrictExistingEnvVariablesOnly();
  testCanonicalDomainConfig();
  testRedirectRules();
  testOriginAndCorsValidation();
  testRazorpayWebhookSafety();
  testSeoAndPublicAssets();
  testWindowsAgentDomainCompatibility();
  console.log('\n🎉 All domain migration & strict env verification checks passed!');
}

main().catch((err) => {
  console.error('❌ Domain migration test failed:', err);
  process.exit(1);
});

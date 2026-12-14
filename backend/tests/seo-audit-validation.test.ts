import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CANONICAL_DOMAIN,
  PUBLIC_SEO_ROUTES,
  LEGACY_SEO_REDIRECTS,
  getSeoForPath,
  getLegacyRedirectTarget,
  buildJsonLdGraph,
  buildSitemapXml,
  buildRobotsTxt,
  isPrivateNoIndexPath
} from '../src/utils/seoConfig.js';
import { FEATURE_LANDING_PAGES } from '../src/utils/featurePagesData.js';
import { BLOG_POSTS } from '../src/utils/blogData.js';
import { ADMIN_BASE_PATH } from '../src/utils/adminConfig.js';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    throw err;
  }
}

console.log('Running EasyToPrint SEO Audit Validation Suite...\n');

test('Homepage has exact target title and meta description', () => {
  const home = getSeoForPath('/');
  assert.equal(home.title, 'EasyToPrint | QR Code Printing & Print Shop Automation');
  assert.equal(
    home.description,
    'EasyToPrint simplifies document printing with QR code uploads, digital print queues, and print shop management tools. Explore smarter printing.'
  );
  assert.equal(home.canonical, `${CANONICAL_DOMAIN}/`);
  assert.equal(home.robots, 'index, follow');
});

test('All 6 canonical feature landing pages exist and are registered', () => {
  const expectedPaths = [
    '/print-shop-management-software',
    '/xerox-shop-management-software',
    '/qr-code-printing-orders',
    '/online-print-order-management',
    '/print-job-automation',
    '/print-agent-software'
  ];
  assert.equal(FEATURE_LANDING_PAGES.length, 6);
  for (const p of expectedPaths) {
    const seo = getSeoForPath(p);
    assert.equal(seo.robots, 'index, follow');
    assert.equal(seo.canonical, `${CANONICAL_DOMAIN}${p}`);
    assert.ok(seo.faqItems && seo.faqItems.length >= 3, `${p} must define page-specific FAQs`);
  }
});

test('All 10 requested SEO blog articles exist with WebP + JPG images and ALT tags', () => {
  const expectedSlugs = [
    'best-print-shop-management-software-in-india',
    'how-to-digitize-your-xerox-shop-in-2026',
    'how-qr-code-printing-orders-work',
    'how-to-automate-a-digital-printing-business',
    'benefits-of-online-printing-orders-for-local-print-shops',
    'how-to-manage-multiple-printers-in-a-printing-shop',
    'traditional-xerox-shop-vs-digital-print-shop',
    'how-to-reduce-manual-work-in-a-photocopy-business',
    'how-online-payments-improve-print-shop-operations',
    'complete-guide-to-print-shop-automation'
  ];
  assert.equal(BLOG_POSTS.length, 10);
  for (const slug of expectedSlugs) {
    const post = BLOG_POSTS.find((b) => b.slug === slug);
    assert.ok(post, `Missing blog slug: ${slug}`);
    assert.ok(post.imageWebp.endsWith('.webp'), `Blog ${slug} must use WebP image`);
    assert.ok(post.imageAlt.length > 20, `Blog ${slug} must have descriptive ALT text`);
    assert.ok(post.imageWidth > 0 && post.imageHeight > 0, `Blog ${slug} must define width & height`);
    assert.ok(fs.existsSync(path.resolve('public', post.imageWebp.replace(/^\//, ''))), `Missing asset: ${post.imageWebp}`);
    assert.ok(fs.existsSync(path.resolve('public', post.imageJpg.replace(/^\//, ''))), `Missing asset: ${post.imageJpg}`);
  }
});

test('Crawlable legal pages (/privacy, /terms, /refund-policy) are indexable with unique metadata', () => {
  for (const p of ['/privacy', '/terms', '/refund-policy']) {
    const seo = getSeoForPath(p);
    assert.equal(seo.robots, 'index, follow');
    assert.equal(seo.canonical, `${CANONICAL_DOMAIN}${p}`);
    assert.ok(seo.title.includes('EasyToPrint'));
  }
});

test('Zero duplicate titles or meta descriptions across all 27 public routes', () => {
  const routes = Object.values(PUBLIC_SEO_ROUTES);
  assert.equal(routes.length, 27, `Expected 27 canonical public routes, got ${routes.length}`);
  const titles = new Set<string>();
  const descs = new Set<string>();
  for (const r of routes) {
    assert.ok(!titles.has(r.title), `Duplicate title found: ${r.title}`);
    assert.ok(!descs.has(r.description), `Duplicate description found: ${r.description}`);
    assert.ok(r.title.length >= 35 && r.title.length <= 75, `Title length check failed (${r.title.length}): ${r.title}`);
    assert.ok(
      r.description.length >= 110 && r.description.length <= 175,
      `Description length check failed (${r.description.length}): ${r.description}`
    );
    titles.add(r.title);
    descs.add(r.description);
  }
});

test('All 7 legacy feature & blog URLs resolve to valid canonical 301 redirect targets', () => {
  const entries = Object.entries(LEGACY_SEO_REDIRECTS);
  assert.equal(entries.length, 7);
  for (const [oldPath, newPath] of entries) {
    assert.equal(getLegacyRedirectTarget(oldPath), newPath);
    assert.equal(getLegacyRedirectTarget(`${oldPath}/`), newPath);
    assert.ok(PUBLIC_SEO_ROUTES[newPath], `Redirect target not in PUBLIC_SEO_ROUTES: ${newPath}`);
  }
});

test('Private dashboards, auth routes, agent, customer QR flows, and admin paths are strictly noindex, nofollow', () => {
  const privatePaths = [
    '/auth/login',
    '/auth/register',
    '/login',
    '/register',
    '/shop/dashboard',
    '/shop/print-jobs',
    '/dashboard',
    '/admin',
    '/admin/storage',
    `${ADMIN_BASE_PATH}/dashboard`,
    '/agent',
    '/agent/status',
    '/customer',
    '/customer/orders',
    '/track-print',
    '/s/demo-shop',
    '/print/demo-shop'
  ];
  for (const p of privatePaths) {
    assert.equal(isPrivateNoIndexPath(p), true, `${p} must be classified private`);
    const seo = getSeoForPath(p);
    assert.equal(seo.robots, 'noindex, nofollow', `${p} must be noindex, nofollow`);
  }

  // Ensure public routes sharing prefixes (/print-*, /sitemap.xml) are NEVER marked private
  for (const pub of [
    '/print-shop-management-software',
    '/print-job-automation',
    '/print-agent-software',
    '/sitemap.xml'
  ]) {
    assert.equal(isPrivateNoIndexPath(pub), false, `${pub} must NOT be classified private`);
  }
});

test('Unknown URLs return 404 flag and noindex, nofollow', () => {
  const seo = getSeoForPath('/non-existent-random-page-xyz');
  assert.equal(seo.isNotFound, true);
  assert.equal(seo.robots, 'noindex, nofollow');
});

test('JSON-LD schemas are valid, complete for rich results, and contain zero fabricated ratings/reviews/addresses', () => {
  const homeGraph = buildJsonLdGraph(getSeoForPath('/')) as { '@context': string; '@graph': Array<Record<string, unknown>> };
  const homeStr = JSON.stringify(homeGraph);
  assert.equal(homeGraph['@context'], 'https://schema.org');
  assert.ok(homeStr.includes('"@type":"Organization"'));
  assert.ok(homeStr.includes('"@type":"WebSite"'));
  assert.ok(homeStr.includes('"@type":"SoftwareApplication"'));
  assert.ok(homeStr.includes('"@type":"FAQPage"'));
  assert.ok(homeStr.includes('"@type":"AggregateOffer"'), 'SoftwareApplication must include required AggregateOffer');
  assert.ok(homeStr.includes('"@type":"Offer"'), 'Homepage SoftwareApplication AggregateOffer must include Offer items');
  assert.ok(!homeStr.includes('aggregateRating'), 'Must not contain fabricated aggregateRating');
  assert.ok(!homeStr.includes('reviewCount'), 'Must not contain fabricated reviewCount');
  assert.ok(!homeStr.includes('98765 43210'), 'Must not contain placeholder phone number');
  assert.ok(!homeStr.includes('easytoprint.devpixel.space'), 'Must not contain legacy domain');

  // Verify EVERY route that includes SoftwareApplication has valid required offers property
  for (const route of Object.values(PUBLIC_SEO_ROUTES)) {
    const graph = buildJsonLdGraph(route) as { '@graph': Array<Record<string, unknown>> };
    const sw = graph['@graph'].find((n) => n['@type'] === 'SoftwareApplication');
    if (route.includeSoftwareSchema) {
      assert.ok(sw, `Missing SoftwareApplication on ${route.path}`);
      assert.ok(sw.offers && typeof sw.offers === 'object', `SoftwareApplication missing required offers on ${route.path}`);
      assert.ok(sw.applicationCategory, `SoftwareApplication missing applicationCategory on ${route.path}`);
      assert.ok(sw.operatingSystem, `SoftwareApplication missing operatingSystem on ${route.path}`);
    } else if (sw) {
      assert.ok(sw.offers && typeof sw.offers === 'object', `SoftwareApplication missing required offers on ${route.path}`);
    }
  }

  const pricingGraph = buildJsonLdGraph(getSeoForPath('/pricing'));
  assert.ok(JSON.stringify(pricingGraph).includes('"@type":"Offer"'));

  const blogGraph = buildJsonLdGraph(getSeoForPath('/blog/how-qr-code-printing-orders-work'));
  assert.ok(JSON.stringify(blogGraph).includes('"@type":"Article"'));
  assert.ok(JSON.stringify(blogGraph).includes('"@type":"BreadcrumbList"'));
});

test('index.html JSON-LD parses cleanly and matches buildJsonLdGraph("/") exactly', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf-8');
  assert.ok(!indexHtml.includes('easytoprint.devpixel.space'), 'index.html must not contain legacy domain');
  assert.ok(indexHtml.includes('href="/manifest.webmanifest"'), 'index.html must link manifest.webmanifest');
  assert.ok(indexHtml.includes('<html lang="en-IN">'), 'index.html must specify lang="en-IN"');
  const match = indexHtml.match(/<script[^>]*id="easytoprint-jsonld"[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(match, 'index.html must contain #easytoprint-jsonld script');
  const parsed = JSON.parse(match[1]);
  const expected = buildJsonLdGraph(getSeoForPath('/'));
  assert.deepEqual(parsed, expected, 'index.html JSON-LD must match buildJsonLdGraph("/")');
});

test('public/manifest.webmanifest is valid JSON with existing icon assets', () => {
  const manifestPath = path.resolve('public/manifest.webmanifest');
  assert.ok(fs.existsSync(manifestPath), 'public/manifest.webmanifest must exist');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as {
    name: string;
    short_name: string;
    start_url: string;
    icons: Array<{ src: string }>;
  };
  assert.equal(manifest.short_name, 'EasyToPrint');
  assert.equal(manifest.start_url, '/');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 1);
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.resolve('public', icon.src.replace(/^\//, ''))), `Missing manifest icon: ${icon.src}`);
  }
});

test('Static public/sitemap.xml and public/robots.txt match dynamic builders byte-for-byte', () => {
  const staticSitemap = fs.readFileSync(path.resolve('public/sitemap.xml'), 'utf-8');
  const dynamicSitemap = buildSitemapXml('2026-12-11');
  assert.equal(staticSitemap, dynamicSitemap);
  assert.equal((staticSitemap.match(/<loc>/g) || []).length, 27);
  for (const forbidden of ['/admin', ADMIN_BASE_PATH, '/shop/', '/dashboard', '/login', '/auth', '/agent', '/customer', '/payment', '/checkout', '/api/']) {
    assert.ok(!staticSitemap.includes(forbidden), `sitemap.xml must exclude ${forbidden}`);
  }

  const staticRobots = fs.readFileSync(path.resolve('public/robots.txt'), 'utf-8');
  const dynamicRobots = buildRobotsTxt();
  assert.equal(staticRobots, dynamicRobots);
  assert.ok(!staticRobots.includes(ADMIN_BASE_PATH), 'robots.txt must not leak obscured admin path');
  assert.ok(staticRobots.includes('User-agent: *'));
  assert.ok(staticRobots.includes('Allow: /'));
  assert.ok(staticRobots.includes('Allow: /assets/'));
  for (const requiredDisallow of [
    'Disallow: /admin/',
    'Disallow: /shop/',
    'Disallow: /dashboard/',
    'Disallow: /auth/',
    'Disallow: /login/',
    'Disallow: /agent/',
    'Disallow: /customer/',
    'Disallow: /api/'
  ]) {
    assert.ok(staticRobots.includes(requiredDisallow), `robots.txt missing ${requiredDisallow}`);
  }
  assert.ok(staticRobots.includes(`Sitemap: ${CANONICAL_DOMAIN}/sitemap.xml`));

  // Verify robots.txt disallow rules never block public pages, /assets/, or /sitemap.xml
  const disallowRules = staticRobots
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('Disallow:'))
    .map((l) => l.slice('Disallow:'.length).trim())
    .filter(Boolean);

  const mustRemainCrawlable = [
    ...Object.keys(PUBLIC_SEO_ROUTES),
    '/assets/easytoprint-logo.svg',
    '/assets/index-bundle.js',
    '/assets/index-bundle.css',
    '/sitemap.xml'
  ];
  for (const urlPath of mustRemainCrawlable) {
    const blockedBy = disallowRules.find((rule) => urlPath.startsWith(rule));
    assert.equal(blockedBy, undefined, `Public path ${urlPath} accidentally blocked by Disallow: ${blockedBy}`);
  }
});

test('vercel.json headers serve robots.txt/sitemap.xml cleanly and never mark public routes noindex', () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf-8'));
  const headers = vercelCfg.headers as Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
  assert.ok(headers.some((h) => h.source === '/robots.txt' && h.headers.some((x) => x.value.includes('text/plain'))));
  assert.ok(headers.some((h) => h.source === '/sitemap.xml' && h.headers.some((x) => x.value.includes('application/xml'))));

  const noindexRules = headers.filter((h) => h.headers.some((x) => x.key === 'X-Robots-Tag' && x.value.includes('noindex')));
  assert.ok(noindexRules.length >= 2, 'vercel.json should include segment-safe noindex header rules');

  // Compile simplified regex check for each Vercel source pattern against public pages
  for (const rule of noindexRules) {
    const regexStr = '^' + rule.source.replace('/:path\\*', '(?:/.*)?') + '$';
    const re = new RegExp(regexStr);
    for (const pub of [
      '/',
      '/sitemap.xml',
      '/robots.txt',
      '/print-shop-management-software',
      '/print-job-automation',
      '/print-agent-software',
      '/features',
      '/pricing',
      '/blog'
    ]) {
      assert.equal(re.test(pub), false, `vercel.json noindex source "${rule.source}" must NOT match ${pub}`);
    }
  }
});

test('No fabricated placeholder phone numbers exist in public marketing components', () => {
  const filesToCheck = [
    'src/components/layout/Footer.tsx',
    'src/components/layout/FooterLegalModal.tsx',
    'src/components/layout/Navbar.tsx',
    'src/components/layout/NavbarModals.tsx',
    'src/components/public/PublicSeoPages.tsx',
    'src/components/landing/LandingPage.tsx',
    'index.html'
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.resolve(rel), 'utf-8');
    assert.ok(!content.includes('98765 43210') && !content.includes('9876543210'), `Placeholder phone found in ${rel}`);
  }
});

test('Homepage heading hierarchy, Footer semantics, and mobile CSS safety rules', () => {
  const landing = fs.readFileSync(path.resolve('src/components/landing/LandingPage.tsx'), 'utf-8');
  const h1Matches = landing.match(/<h1[\s>][\s\S]*?<\/h1>/g) || [];
  assert.equal(h1Matches.length, 1, 'LandingPage.tsx must have exactly one H1');
  const normalizedH1 = h1Matches[0]
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
  assert.equal(
    normalizedH1,
    'EasyToPrint — Smart Online Printing & Print Shop Automation',
    'LandingPage H1 must match required SEO heading'
  );
  for (const requiredH2 of [
    'Smart Printing Features',
    'How EasyToPrint Works',
    'Print Documents in Three Simple Steps',
    'Simplify Your Print Shop Operations',
    'Transparent Print Shop Pricing Plans',
    'Start Automating Your Print Shop Today'
  ]) {
    assert.ok(landing.includes(requiredH2), `LandingPage missing required H2 section: ${requiredH2}`);
  }

  const footer = fs.readFileSync(path.resolve('src/components/layout/Footer.tsx'), 'utf-8');
  assert.equal((footer.match(/<h[1-6][\s>]/g) || []).length, 0, 'Footer should not pollute page H1-H6 heading outline');

  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf-8');
  assert.ok(css.includes('overflow-x: clip'), 'index.css must guard against horizontal overflow');
  assert.ok(css.includes('font-size: 16px'), 'index.css must prevent iOS Safari input auto-zoom on mobile');
});

test('Prerendered dist/ SEO routes exist with valid unique titles, canonicals, and JSON-LD (when dist/ is built)', () => {
  const distDir = path.resolve('dist');
  if (!fs.existsSync(distDir)) {
    return;
  }
  const seenTitles = new Set<string>();
  for (const route of Object.values(PUBLIC_SEO_ROUTES)) {
    const filePath =
      route.path === '/'
        ? path.join(distDir, 'index.html')
        : path.join(distDir, route.path.replace(/^\//, ''), 'index.html');
    assert.ok(fs.existsSync(filePath), `Missing prerendered HTML for ${route.path}: ${filePath}`);
    const html = fs.readFileSync(filePath, 'utf-8');
    assert.ok(html.includes(`<link rel="canonical" href="${route.canonical}"`), `Missing canonical in ${filePath}`);
    const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/);
    assert.ok(titleMatch, `Missing <title> in ${filePath}`);
    assert.ok(!seenTitles.has(titleMatch[1]), `Duplicate prerendered title in ${filePath}: ${titleMatch[1]}`);
    seenTitles.add(titleMatch[1]);
    const jsonLdMatch = html.match(/<script[^>]*id="easytoprint-jsonld"[^>]*>([\s\S]*?)<\/script>/);
    assert.ok(jsonLdMatch, `Missing JSON-LD in ${filePath}`);
    const parsed = JSON.parse(jsonLdMatch[1]) as { '@graph': Array<Record<string, unknown>> };
    const sw = parsed['@graph'].find((n) => n['@type'] === 'SoftwareApplication');
    if (route.includeSoftwareSchema) {
      assert.ok(sw && sw.offers, `Prerendered SoftwareApplication missing offers in ${filePath}`);
    }
  }
});

console.log(`\nAll ${passed} SEO audit validation tests passed!`);

import fs from 'node:fs';
import path from 'node:path';
import {
  PUBLIC_SEO_ROUTES,
  OG_IMAGE_URL,
  DEFAULT_OG_IMAGE_ALT,
  STRUCTURED_DATA_FAQ_ITEMS,
  buildJsonLdGraph,
  buildRobotsTxt,
  buildSitemapXml,
  type RouteSeoMetadata
} from '../src/lib/seoConfig.ts';
import { BLOG_POSTS } from '../src/lib/blogData.ts';

function escapeHtml(val: string): string {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildStaticSemanticMainHtml(seo: RouteSeoMetadata): string {
  const h1 = escapeHtml(seo.h1 || seo.title);
  const summary = escapeHtml(seo.ssrSummary || seo.description);

  const bulletsHtml =
    seo.ssrBullets && seo.ssrBullets.length > 0
      ? `<ul style="color:#4B554D;line-height:1.7;padding-left:1.25rem;margin-top:1rem;">${seo.ssrBullets
          .map((b) => `<li>${escapeHtml(b)}</li>`)
          .join('')}</ul>`
      : '';

  const sectionsHtml =
    seo.ssrSections && seo.ssrSections.length > 0
      ? seo.ssrSections
          .map(
            (sec) =>
              `<section style="margin-top:1.75rem;"><h2 style="font-size:1.5rem;font-weight:700;margin:0 0 0.5rem;">${escapeHtml(
                sec.heading
              )}</h2>${sec.paragraphs
                .map((p) => `<p style="color:#4B554D;line-height:1.6;margin:0 0 0.75rem;">${escapeHtml(p)}</p>`)
                .join('')}</section>`
          )
          .join('')
      : '';

  const activeFaqs = seo.faqItems && seo.faqItems.length > 0 ? seo.faqItems : STRUCTURED_DATA_FAQ_ITEMS;
  const faqHtml = seo.includeFaqSchema
    ? `<section style="margin-top:2rem;"><h2 style="font-size:1.5rem;font-weight:700;margin:0 0 0.75rem;">Frequently Asked Questions</h2>${activeFaqs
        .map(
          (f) =>
            `<article style="margin-bottom:1rem;"><h3 style="font-size:1.05rem;font-weight:700;margin:0 0 0.25rem;">${escapeHtml(
              f.question
            )}</h3><p style="color:#4B554D;line-height:1.6;margin:0;">${escapeHtml(f.answer)}</p></article>`
        )
        .join('')}</section>`
    : '';

  const blogLinksHtml =
    seo.path === '/blog'
      ? `<section style="margin-top:1.75rem;"><h2 style="font-size:1.5rem;font-weight:700;margin:0 0 0.75rem;">Print Shop Guides &amp; Articles</h2><ul style="padding-left:1.25rem;line-height:1.8;">${BLOG_POSTS.map(
          (post) => `<li><a href="/blog/${escapeHtml(post.slug)}" style="color:#007A1F;">${escapeHtml(post.title)}</a></li>`
        ).join('')}</ul></section>`
      : '';

  const navLinks = [
    ['/', 'Home'],
    ['/features', 'Features'],
    ['/how-it-works', 'How It Works'],
    ['/pricing', 'Pricing'],
    ['/print-shop-management-software', 'Print Shop Software'],
    ['/xerox-shop-management-software', 'Xerox Shop Software'],
    ['/qr-code-printing-orders', 'QR Code Printing Orders'],
    ['/online-print-order-management', 'Online Print Order Management'],
    ['/print-job-automation', 'Print Job Automation'],
    ['/print-agent-software', 'Windows Print Agent'],
    ['/blog', 'Blog'],
    ['/about', 'About'],
    ['/contact', 'Contact'],
    ['/faq', 'FAQ'],
    ['/privacy', 'Privacy Policy'],
    ['/terms', 'Terms of Service'],
    ['/refund-policy', 'Refund Policy']
  ]
    .map(([href, label]) => `<a href="${href}" style="color:#007A1F;font-weight:600;">${label}</a>`)
    .join(' ');

  return `<main id="main-content" style="max-width:80rem;margin:0 auto;padding:3rem 1.25rem;font-family:-apple-system,BlinkMacSystemFont,sans-serif;color:#111111;">
        <h1 style="font-size:2.25rem;font-weight:800;line-height:1.15;margin:0 0 1rem;">${h1}</h1>
        <p style="font-size:1.125rem;color:#4B554D;line-height:1.65;max-width:46rem;margin:0 0 1.25rem;">${summary}</p>
        ${bulletsHtml}
        ${sectionsHtml}
        ${blogLinksHtml}
        ${faqHtml}
        <nav aria-label="Primary Public Pages" style="margin-top:2rem;display:flex;flex-wrap:wrap;gap:0.75rem;font-size:0.875rem;">${navLinks}</nav>
      </main>`;
}

function renderRouteHtml(templateHtml: string, seo: RouteSeoMetadata): string {
  const escapedTitle = escapeHtml(seo.title);
  const escapedDesc = escapeHtml(seo.description);
  const escapedCanonical = escapeHtml(seo.canonical);
  const escapedRobots = escapeHtml(seo.robots);
  const escapedOgType = escapeHtml(seo.ogType || 'website');
  const escapedOgImage = escapeHtml(seo.ogImage || OG_IMAGE_URL);
  const escapedOgImageAlt = escapeHtml(seo.ogImageAlt || DEFAULT_OG_IMAGE_ALT);

  let html = templateHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapedTitle}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapedDesc}" />`
  );
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapedRobots}" />`
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapedCanonical}" />`
  );
  html = html.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapedOgType}" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapedTitle}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapedDesc}" />`
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapedCanonical}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapedOgImage}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:alt" content="${escapedOgImageAlt}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapedTitle}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapedDesc}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapedOgImage}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:image:alt"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image:alt" content="${escapedOgImageAlt}" />`
  );

  const jsonLdString = JSON.stringify(buildJsonLdGraph(seo));
  html = html.replace(
    /<script\s+id="easytoprint-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script id="easytoprint-jsonld" type="application/ld+json">${jsonLdString}</script>`
  );

  const semanticMain = buildStaticSemanticMainHtml(seo);
  html = html.replace(
    /<div id="root">[\s\S]*?<\/div>\s*<noscript id="seo-noscript">[\s\S]*?<\/noscript>/i,
    `<div id="root">${semanticMain}</div>\n    <noscript id="seo-noscript">${semanticMain}</noscript>`
  );

  return html;
}

function main() {
  const distDir = path.resolve('dist');
  const distIndexPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(distIndexPath)) {
    throw new Error(`Cannot prerender SEO routes: ${distIndexPath} does not exist. Run vite build first.`);
  }

  const templateHtml = fs.readFileSync(distIndexPath, 'utf-8');
  let generatedCount = 0;

  for (const seo of Object.values(PUBLIC_SEO_ROUTES)) {
    if (seo.robots !== 'index, follow') continue;
    const routeHtml = renderRouteHtml(templateHtml, seo);
    if (seo.path === '/') {
      fs.writeFileSync(distIndexPath, routeHtml, 'utf-8');
    } else {
      const routeDir = path.join(distDir, seo.path.replace(/^\/+/, ''));
      fs.mkdirSync(routeDir, { recursive: true });
      fs.writeFileSync(path.join(routeDir, 'index.html'), routeHtml, 'utf-8');
    }
    generatedCount++;
  }

  // Keep robots.txt and sitemap.xml inside dist/ and public/ byte-identical to seoConfig builders
  const robotsTxt = buildRobotsTxt();
  const sitemapXml = buildSitemapXml('2026-12-11');
  fs.writeFileSync(path.join(distDir, 'robots.txt'), robotsTxt, 'utf-8');
  fs.writeFileSync(path.join(distDir, 'sitemap.xml'), sitemapXml, 'utf-8');

  console.log(`[SEO Prerender] Generated static indexable HTML for ${generatedCount} public routes + synced robots.txt & sitemap.xml.`);
}

main();

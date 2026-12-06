import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// The app's private pages are listed in four places. If a route is added to App.tsx and not to the others,
// the server would 404 it on refresh and crawlers would be allowed in. This test keeps them in step.
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

const appRoots = [...read('src/App.tsx').matchAll(/<Route path="([a-z-]+)/g)].map((m) => m[1]).filter((r) => r !== 'mobile');
const htaccessRoots = read('public/.htaccess').match(/RewriteRule \^\(([a-z|-]+)\)\(\/\.\*\)\?\$ index\.html/)![1].split('|');
const viteRoots = read('vite.config.ts').match(/\/\^\\\/\(([a-z|-]+)\)\(\\\/\.\*\)\?\$\//)![1].split('|');
const robotsDisallow = [...read('public/robots.txt').matchAll(/^Disallow: \/([a-z-]+)$/gm)].map((m) => m[1]);

describe('public front vs private app', () => {
  it('finds the app routes', () => expect(appRoots.length).toBeGreaterThan(10));
  it.each(appRoots)('/%s loads the app on the server and in the service worker', (r) => {
    expect(htaccessRoots).toContain(r);
    expect(viteRoots).toContain(r);
  });
  it.each(appRoots)('/%s is closed to crawlers', (r) => {
    expect(robotsDisallow.some((d) => r === d || r.startsWith(`${d}-`) || r.startsWith(`${d}/`))).toBe(true);
  });
  it('homepage has one h1, JSON-LD and links to about, contact and terms', () => {
    const html = read('index.html');
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
    expect(ld['@graph'].map((n: { '@type': string }) => n['@type'])).toEqual(expect.arrayContaining(['Organization', 'LocalBusiness', 'WebSite']));
    for (const p of ['/about/', '/contact/', '/terms/', 'mailto:', 'tel:']) expect(html).toContain(p);
    expect(html).not.toContain('noindex');
  });
  it('robots.txt declares content signals and the sitemap', () => {
    const robots = read('public/robots.txt');
    expect(robots).toMatch(/^Content-Signal: .*ai-train=no/m);
    expect(robots).toMatch(/^Sitemap: https:\/\/www\.barakahims\.com\/sitemap\.xml$/m);
    expect(robots).not.toMatch(/^Disallow: \/$/m);
  });
});

// Usage: node e2e/shots.mjs <outDir> [route ...]  — screenshots against vite preview on :4173 with mocked data.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { fixtures, installMock } from './mock.mjs';
const out = process.argv[2]; const routes = process.argv.slice(3).length ? process.argv.slice(3) : ['/'];
const browser = await chromium.launch();
const variants = [
  { name: 'desktop', ctx: { viewport: { width: 1440, height: 900 } } },
  { name: 'phone', ctx: { ...devices['iPhone 13'] } },
];
const dark = process.env.DARK === '1';
const errors = [];
for (const v of variants) {
  const ctx = await browser.newContext({ ...v.ctx, colorScheme: dark ? 'dark' : 'light' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${v.name}] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|fonts\.g/.test(m.text())) errors.push(`[${v.name}] console: ${m.text()}`); });
  const db = fixtures(Number(process.env.N || 400));
  await installMock(page, db, { loggedIn: process.env.LOGGEDOUT !== '1', missing: (process.env.MISSING || '').split(',').filter(Boolean) });
  if (process.env.LANG_AR === '1') await page.addInitScript(() => localStorage.setItem('bims_lang', 'ar'));
  for (const r of routes) {
    await page.goto('http://localhost:4173' + r, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    const file = `${out}/${v.name}${dark ? '-dark' : ''}${r.replace(/[/?=&]+/g, '_') || '_'}.png`;
    await page.screenshot({ path: file, fullPage: v.name === 'desktop' ? false : false });
    console.log('saved', file);
  }
  await ctx.close();
}
await browser.close();
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');

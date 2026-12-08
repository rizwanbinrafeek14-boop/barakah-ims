// Checks a page with liquid glass on it the way a visitor sees it, at desktop size (1440 x 900 at 2x) and phone size
// (390 x 844 at 3x).
//
// The glass (liquid-glass.js): the hero with the tile at rest and held mid-drag, a real mouse drag on desktop, and the
// redraw: the hero with the tile moved off it must match the same hero with the glass removed, or visitors would see a
// different page under the glass. It also redraws the page as Safari's canvas would (no canvas filters) and says if
// Safari would fall back, and checks that a deep dome's headline is heavy enough to show through it.
// CSS frost (frost.css): each .liquid-frost element must have its blur, and none of its own background, corners or
// shadow covering the veil.
//
//   npm install --prefix scripts                    once, from the skill's folder (Google Chrome must be installed)
//   node scripts/shot.mjs <page.html | http://localhost:3000/> [out-folder] [--root <folder>]
//
// A file is served over http from --root (default: the folder you run this from, which must contain the page and
// everything it loads), because WebGL can't read a photo on a file:// page. Frames go to out-folder (default
// ./glass-shots): <size>-rest.png and <size>-held.png for the glass, <size>-frost.png for CSS frost, and
// <size>-redraw-diff.png where the redraw differs. Exits with 1 if anything fell back, differs or failed.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const args = process.argv.slice(2);
const rootAt = args.indexOf('--root');
const root = path.resolve(rootAt >= 0 ? args.splice(rootAt, 2)[1] : '.');
const [target, outArg] = args;
if (!target) { console.log('usage: node scripts/shot.mjs <page.html | url> [out-folder] [--root <folder>]'); process.exit(2); }
const out = path.resolve(outArg || 'glass-shots');
fs.mkdirSync(out, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };
let url = target, server = null;
if (!/^https?:\/\//.test(target)) {
  const file = path.resolve(target);
  if (!file.startsWith(root + path.sep)) { console.log(`${file} isn't inside ${root}: pass --root <a folder holding the page and what it loads>`); process.exit(2); }
  server = http.createServer((req, res) => {
    let f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/${path.relative(root, file).split(path.sep).join('/')}`;
}

const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
});
let failed = false;
const sizes = [['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }],
               ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }]];
for (const [name, opts] of sizes) {
  const context = await browser.newContext(opts);
  const page = await context.newPage();
  const notes = [];
  page.on('console', (m) => { if (m.text().startsWith('liquid-glass')) notes.push(m.text()); });
  page.on('pageerror', (e) => notes.push(`page error: ${e.message}`));
  await page.goto(url, { waitUntil: 'load' });

  // What the page has: a glass that has settled (React's StrictMode attaches twice), or only CSS frost.
  const kind = await page.waitForFunction(() => {
    const g = window.LiquidGlass && LiquidGlass.instances[0];
    if (g && !g.element.liquidGlassPending) return 'glass';
    if (!window.LiquidGlass && document.querySelector('.liquid-frost') && performance.now() > 5000) return 'frost';
    return false;
  }, null, { timeout: 20000, polling: 100 }).then((h) => h.jsonValue(), () => null);
  if (!kind) {
    console.log(`${name}: no glass after 20 s: is liquid-glass.js loaded and the hero marked with data-glass or attached? (or frost.css on a .liquid-frost element)`, notes);
    failed = true; await context.close(); continue;
  }
  if (kind === 'glass') {        // the same glass still there half a second later
    await page.waitForTimeout(500);
    await page.waitForFunction(() => !!(window.LiquidGlass && LiquidGlass.instances[0] && !LiquidGlass.instances[0].element.liquidGlassPending), null, { timeout: 20000, polling: 100 });
  }
  await page.evaluate(() => document.fonts.ready);
  const lines = [];

  if (kind === 'glass') {
    const info = await page.evaluate(() => {
      const g = LiquidGlass.instances[0], t = g.tile;
      g.element.scrollIntoView({ block: 'start' });
      return { look: g.look, fallback: g.fallback, size: Math.round(t.size), x: t.x, y: t.y, stroke: t.stroke, glasses: LiquidGlass.instances.length };
    });
    const hero = await page.evaluateHandle(() => LiquidGlass.instances[0].element);
    await page.evaluate(() => LiquidGlass.instances[0].pose({ x: -99999, y: -99999 }));   // the page alone, as the glass redrew it
    await page.waitForTimeout(100);
    const redrawn = await hero.screenshot();
    await page.evaluate(({ x, y }) => LiquidGlass.instances[0].pose({ x, y }), info);
    await page.waitForTimeout(100);
    await hero.screenshot({ path: path.join(out, `${name}-rest.png`) });
    await page.evaluate(({ x, y }) => LiquidGlass.instances[0].pose({ x, y, scale: 1.044, angle: -1.5 }), info);
    await page.waitForTimeout(100);
    await hero.screenshot({ path: path.join(out, `${name}-held.png`) });
    lines.push(`${info.look}, tile ${info.size} px, ${info.fallback ? 'FELL BACK to the frosted CSS tile' : 'WebGL glass'}${info.glasses > 1 ? `, ${info.glasses} glasses (checked the first)` : ''}`);
    if (info.fallback) failed = true;
    if (name === 'desktop') {      // a real drag: the tile must lift, follow the mouse and land
      await page.evaluate(() => LiquidGlass.instances[0].release());
      const box = await hero.boundingBox();
      const sx = box.x + info.x, sy = box.y + info.y;
      await page.mouse.move(sx, sy); await page.mouse.down();
      for (let i = 1; i <= 10; i++) { await page.mouse.move(sx - i * 12, sy + i * 4); await page.waitForTimeout(16); }
      await page.waitForTimeout(250);
      const held = await page.evaluate(() => LiquidGlass.instances[0].tile);
      await page.mouse.up(); await page.waitForTimeout(700);
      const landed = await page.evaluate(() => LiquidGlass.instances[0].tile);
      const ok = held.scale > 1.02 && Math.abs(landed.x - (info.x - 120)) < 2 && Math.abs(landed.scale - 0.994) < 0.005;
      lines.push(ok ? 'drag: lifts, follows and lands' : `drag: NOT RIGHT (held scale ${held.scale.toFixed(3)}, landed at ${Math.round(landed.x)}, ${Math.round(landed.y)})`);
      if (!ok) failed = true;
      if (!info.fallback) {        // the same page as Safari's canvas would draw it
        const why = await page.evaluate(() => LiquidGlass.instances[0].audit({ filter: false, fontVariantCaps: false }));
        lines.push(why ? `SAFARI WILL FALL BACK: ${why}` : 'Safari: same redraw');
        if (why) failed = true;
      }
    }
    if (info.look === 'dome' && info.stroke && info.stroke < 0.11) {
      lines.push(`DOME TOO THIN: the headline's strokes are ${Math.round(info.stroke * 100)} % of the tile, under 11 %, so it reads as a flat block (use frost or prism)`);
      failed = true;
    }
    // The redraw against the real page: remove the glass and compare.
    await page.evaluate(() => LiquidGlass.instances[0].destroy());
    await page.waitForTimeout(150);
    if (info.fallback) lines.push('not redrawn (the frosted tile shows the page itself)');
    else {
      const plain = await hero.screenshot();
      const cmp = await page.evaluate(compare, [redrawn.toString('base64'), plain.toString('base64'), opts.deviceScaleFactor >= 2.5 ? 2 : 1]);
      if (cmp.share > 0.0005) {
        fs.writeFileSync(path.join(out, `${name}-redraw-diff.png`), Buffer.from(cmp.diff, 'base64'));
        lines.push(`REDRAW DIFFERS from the page on ${(cmp.share * 100).toFixed(2)} % of the hero (red in ${name}-redraw-diff.png)`);
        failed = true;
      } else lines.push('redraw matches the page');
    }
  }

  // CSS frost: each .liquid-frost element keeps the veil's look, none of it covered by its own styles.
  const frost = await page.evaluate(() => [...document.querySelectorAll('.liquid-frost')].map((el) => {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    const side = parseFloat(cs.getPropertyValue('--side')) || 0, want = side * 0.2311, radius = parseFloat(cs.borderTopLeftRadius) || 0;
    const blur = (cs.backdropFilter && cs.backdropFilter !== 'none' ? cs.backdropFilter : cs.webkitBackdropFilter) || 'none';
    const alpha = (cs.backgroundColor.match(/rgba?\(([^)]+)\)/) || [, '0,0,0,0'])[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat)[3] ?? 1;
    const problems = [];
    if (!/blur\(/.test(blur)) problems.push('no backdrop-filter blur (is frost.css loaded?)');
    if (alpha > 0.1) problems.push(`its own background-color (${cs.backgroundColor}) covers the veil`);
    if (cs.backgroundImage !== 'none') problems.push('its own background-image covers the veil');
    if (Math.abs(radius - want) > 1.5) problems.push(`its own border-radius (${Math.round(radius)} px) replaces the tile's (${Math.round(want)} px)`);
    if (!/inset/.test(cs.boxShadow)) problems.push("its own box-shadow replaces the veil's rim");
    return { blur, problems, box: [r.left, r.top, r.width, r.height] };
  }));
  if (frost.length) {
    const [x, y, w, h] = frost[0].box, pad = 48;
    const clip = { x: Math.max(0, x - pad), y: Math.max(0, y - pad), width: Math.min(opts.viewport.width, w + 2 * pad), height: Math.min(opts.viewport.height, h + 2 * pad) };
    if (clip.width > 0 && clip.height > 0) await page.screenshot({ path: path.join(out, `${name}-frost.png`), clip });
    const problems = frost.flatMap((f, i) => f.problems.map((p) => `.liquid-frost #${i + 1}: ${p}`));
    lines.push(`CSS frost on ${frost.length} element${frost.length > 1 ? 's' : ''} (${frost[0].blur})${problems.length ? `: ${problems.join('; ')}` : ', nothing covers it'}`);
    if (problems.length) failed = true;
  }
  console.log(`${name}: ${lines.join(', ')}`);
  for (const n of notes) console.log(`  ${n}`);
  await context.close();
}
await browser.close();
if (server) server.close();
console.log(`frames in ${out}`);
process.exit(failed ? 1 : 0);

// Runs in the page. A pixel of one picture counts as different only if it is more than 32 levels from every pixel
// within r pixels of it in the other, both ways round (r grows with the screen's density): text that lands a fraction
// of a CSS pixel apart passes, a lost pattern or colour doesn't.
async function compare([a64, b64, r]) {
  const bitmap = async (b64) => createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
  const [A, B] = await Promise.all([bitmap(a64), bitmap(b64)]);
  const w = Math.min(A.width, B.width), h = Math.min(A.height, B.height);
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(A, 0, 0); const a = x.getImageData(0, 0, w, h).data;
  x.clearRect(0, 0, w, h); x.drawImage(B, 0, 0); const b = x.getImageData(0, 0, w, h).data;
  const off = (p, q, yy, xx) => {          // how far pixel (xx, yy) of p sits outside the range of q round it
    const i = (yy * w + xx) * 4; let worst = 0;
    for (let ch = 0; ch < 3; ch++) {
      let lo = 255, hi = 0;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const y2 = Math.min(h - 1, Math.max(0, yy + dy)), x2 = Math.min(w - 1, Math.max(0, xx + dx)), v = q[(y2 * w + x2) * 4 + ch];
        if (v < lo) lo = v; if (v > hi) hi = v;
      }
      const v = p[i + ch]; worst = Math.max(worst, v < lo ? lo - v : v > hi ? v - hi : 0);
    }
    return worst;
  };
  const diff = new ImageData(w, h); let bad = 0;
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const i = (yy * w + xx) * 4, d = Math.max(off(a, b, yy, xx), off(b, a, yy, xx));
    if (d > 32) { bad++; diff.data[i] = 255; diff.data[i + 1] = 0; diff.data[i + 2] = 0; }
    else { diff.data[i] = b[i] * 0.35; diff.data[i + 1] = b[i + 1] * 0.35; diff.data[i + 2] = b[i + 2] * 0.35; }
    diff.data[i + 3] = 255;
  }
  x.putImageData(diff, 0, 0);
  const blob = await c.convertToBlob({ type: 'image/png' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { share: bad / (w * h), diff: btoa(bin) };
}

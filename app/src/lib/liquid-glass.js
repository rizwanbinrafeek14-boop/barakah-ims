/**
 * liquid-glass.js: real refracting glass on the web, with no libraries.
 *
 * CSS backdrop-filter can only blur. This draws the area's background itself in a WebGL2 canvas behind the area,
 * so it knows every pixel behind each glass shape and can bend it: a curved rim, a rainbow fringe and a moving
 * highlight. Elements inside the area marked `data-glass` become glass.
 *
 *   import { createLiquidGlass } from './liquid-glass.js';
 *   const glass = createLiquidGlass(areaElement, { colors: { base: '#eef2f8', blobs: ['#f3c98b', '#b9d3f5', '#cfc6f2'] } });
 *   glass.set({ bend: 1.6 });  glass.refresh();  glass.destroy();
 *
 * Per element (optional):
 *   CSS custom property --glass-tint: "r,g,b,a" (0-255, alpha 0-1): colour mixed into the glass, for legible text.
 *
 * Options: rimWidth 38, bend 1.4, dispersion 0.22, zoom 1.06, highlight 0.9, tame 0.7 (how much bright spots inside the
 *   glass are dimmed so light text stays readable; lower it on pale pages with dark text),
 *   colors { base, blobs[3] } (hex) for the animated glow, image (URL, scaled to cover; the glow is used while it
 *   loads or if it fails), fixed (true: the canvas covers the viewport, for a whole-page background),
 *   selector ('[data-glass]').
 */

const MAX = 12;

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;          // area size in CSS px
uniform float uDpr, uTime;
uniform int uCount;
uniform vec4 uRect[${MAX}]; // centre x, centre y (y up), half width, half height, in CSS px
uniform float uRad[${MAX}];
uniform vec4 uTint[${MAX}];
uniform vec2 uLight;
uniform float uRim, uBend, uDisp, uZoom, uHi, uTame;
uniform int uMode;          // 0 glow, 1 image
uniform sampler2D uImg;
uniform vec2 uImgSize;
uniform vec3 uBase, uC1, uC2, uC3;

float sdRR(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 bg(vec2 p) {
  if (uMode == 1) {
    float s = max(uRes.x / uImgSize.x, uRes.y / uImgSize.y);
    vec2 size = uImgSize * s;
    vec2 uv = (p - (uRes - size) * 0.5) / size;
    uv.y = 1.0 - uv.y;
    return texture(uImg, clamp(uv, 0.0, 1.0)).rgb;
  }
  vec2 uv = p / uRes;
  vec2 k = vec2(uRes.x / uRes.y, 1.0);
  float t = uTime;
  vec2 c1 = vec2(0.22 + 0.18 * sin(t * 0.11), 0.72 + 0.16 * cos(t * 0.13));
  vec2 c2 = vec2(0.80 + 0.15 * cos(t * 0.09), 0.28 + 0.18 * sin(t * 0.12 + 1.0));
  vec2 c3 = vec2(0.55 + 0.22 * sin(t * 0.07 + 2.0), 0.90 + 0.12 * cos(t * 0.10 + 0.5));
  vec3 c = uBase;
  vec2 d;
  d = (uv - c1) * k; c = mix(c, uC1, 0.90 * exp(-dot(d, d) * 4.5));
  d = (uv - c2) * k; c = mix(c, uC2, 0.85 * exp(-dot(d, d) * 5.5));
  d = (uv - c3) * k; c = mix(c, uC3, 0.80 * exp(-dot(d, d) * 6.5));
  return c;
}

void main() {
  vec2 p = gl_FragCoord.xy / uDpr;
  float best = 1e9;
  int bi = -1;
  float shadow = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uCount) break;
    vec4 R = uRect[i];
    float r = min(uRad[i], min(R.z, R.w));
    float d = sdRR(p - R.xy, R.zw, r);
    if (d < best) { best = d; bi = i; }
    float ds = sdRR(p - R.xy + vec2(0.0, 7.0), R.zw, r); // the same shape, 7px lower
    shadow = max(shadow, (1.0 - smoothstep(-4.0, 20.0, ds)) * 0.2);
  }
  vec3 col = bg(p) * (1.0 - shadow);
  if (bi >= 0 && best < 1.0) {
    vec4 R = uRect[bi];
    float r = min(uRad[bi], min(R.z, R.w));
    vec2 lp = p - R.xy;
    float inside = -best;
    float rim = min(uRim, min(R.z, R.w));
    float t = clamp(inside / rim, 0.0, 1.0);
    float m = 1.0 - sqrt(1.0 - (1.0 - t) * (1.0 - t)); // 1 at the edge, 0 by rimWidth: a curved lens
    float r2 = min(r + rim * 0.5, min(R.z, R.w));      // rounder copy, so the bend flows around corners
    vec2 e = vec2(1.0, 0.0);
    vec2 n = vec2(sdRR(lp + e.xy, R.zw, r2) - sdRR(lp - e.xy, R.zw, r2),
                  sdRR(lp + e.yx, R.zw, r2) - sdRR(lp - e.yx, R.zw, r2));
    n = length(n) > 1e-5 ? normalize(n) : vec2(0.0);
    vec2 base = R.xy + lp / uZoom;
    vec2 off = -n * m * rim * uBend;
    vec3 g = vec3(bg(base + off * (1.0 - uDisp)).r, bg(base + off).g, bg(base + off * (1.0 + uDisp)).b);
    g -= max(g - 0.58, 0.0) * uTame;                   // tame bright spots so light text stays readable
    g = mix(g, uTint[bi].rgb, uTint[bi].a);
    vec2 L = normalize(uLight - R.xy + vec2(1e-3));
    float edge = 1.0 - smoothstep(0.0, 2.2, inside);
    g += uHi * edge * (pow(max(dot(n, L), 0.0), 5.0) + 0.35 * pow(max(dot(n, -L), 0.0), 5.0));
    col = mix(col, g, clamp(0.5 - best, 0.0, 1.0));    // 1px anti-aliased edge
  }
  o = vec4(col, 1.0);
}`;

const DEFAULTS = {
  rimWidth: 38, bend: 1.4, dispersion: 0.22, zoom: 1.06, highlight: 0.9, tame: 0.7,
  colors: { base: '#eef2f8', blobs: ['#f3c98b', '#b9d3f5', '#cfc6f2'] },
  image: null, fixed: false, selector: '[data-glass]',
};

const FROST_CSS = `.lg-frost{background:rgba(255,255,255,.08)!important;-webkit-backdrop-filter:blur(18px) saturate(1.6);backdrop-filter:blur(18px) saturate(1.6);box-shadow:inset 0 1px 0 rgba(255,255,255,.35)!important}`;

function hex(h) {
  const s = String(h).replace('#', '');
  const f = s.length === 3 ? s.split('').map((c) => c + c).join('') : s.padEnd(6, '0');
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255);
}

function injectFrostCss() {
  if (document.getElementById('lg-frost-css')) return;
  const st = document.createElement('style');
  st.id = 'lg-frost-css';
  st.textContent = FROST_CSS;
  document.head.appendChild(st);
}

function readMeta(el) {
  const cs = getComputedStyle(el);
  const rad = cs.borderTopLeftRadius || '0';
  const tint = cs.getPropertyValue('--glass-tint').split(',').map(Number);
  return {
    el,
    radPct: rad.endsWith('%') ? parseFloat(rad) : null,
    radPx: rad.endsWith('%') ? 0 : parseFloat(rad) || 0,
    tint: tint.length === 4 && tint.every(Number.isFinite) ? [tint[0] / 255, tint[1] / 255, tint[2] / 255, tint[3]] : [0, 0, 0, 0],
  };
}

/**
 * @param {HTMLElement} area
 * @param {Partial<typeof DEFAULTS>} [options]
 */
export function createLiquidGlass(area, options = {}) {
  const opt = { ...DEFAULTS, ...options, colors: { ...DEFAULTS.colors, ...(options.colors || {}) } };
  const mq = (q) => window.matchMedia && window.matchMedia(q).matches;
  const reduced = mq('(prefers-reduced-motion: reduce)');
  const saved = new Map(); // element -> its own inline background and box-shadow, restored on destroy
  const frosted = new Set();
  let meta = [];
  let listDirty = true;

  const frost = (el, on) => {
    if (on && !frosted.has(el)) { el.classList.add('lg-frost'); frosted.add(el); }
    if (!on && frosted.has(el)) { el.classList.remove('lg-frost'); frosted.delete(el); }
  };
  const clearEl = (el) => {
    if (saved.has(el)) return;
    saved.set(el, [el.style.background, el.style.boxShadow]);
    el.style.background = 'transparent';
    el.style.boxShadow = 'none';
  };
  const restoreAll = () => {
    saved.forEach(([b, s], el) => { el.style.background = b; el.style.boxShadow = s; });
    saved.clear();
    frosted.forEach((el) => el.classList.remove('lg-frost'));
    frosted.clear();
  };

  const mo = new MutationObserver(() => { listDirty = true; if (!gl) frostAll(); });
  mo.observe(area, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-glass'] });
  function frostAll() { area.querySelectorAll(opt.selector).forEach((el) => frost(el, true)); }

  // People who asked for less transparency keep the page's own solid surfaces.
  if (mq('(prefers-reduced-transparency: reduce)')) {
    mo.disconnect();
    return { set() {}, refresh() {}, destroy() {} };
  }

  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'low-power' });

  if (!gl) {
    injectFrostCss();
    frostAll();
    return { set(o) { Object.assign(opt, o); }, refresh() { frostAll(); }, destroy() { mo.disconnect(); restoreAll(); } };
  }

  // ---- GL setup
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aLoc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(aLoc);
  gl.vertexAttribPointer(aLoc, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  ['uRes', 'uDpr', 'uTime', 'uCount', 'uRect', 'uRad', 'uTint', 'uLight', 'uRim', 'uBend', 'uDisp', 'uZoom', 'uHi', 'uTame', 'uMode', 'uImg', 'uImgSize', 'uBase', 'uC1', 'uC2', 'uC3']
    .forEach((n) => { U[n] = gl.getUniformLocation(prog, n); });
  const tex = gl.createTexture();
  let mode = 0;
  let imgSize = [1, 1];

  const applyColors = () => {
    const b = opt.colors.blobs || [];
    gl.uniform3fv(U.uBase, hex(opt.colors.base));
    gl.uniform3fv(U.uC1, hex(b[0] || opt.colors.base));
    gl.uniform3fv(U.uC2, hex(b[1] || opt.colors.base));
    gl.uniform3fv(U.uC3, hex(b[2] || opt.colors.base));
  };
  const loadImage = (url) => {
    mode = 0;
    if (!url) return;
    const img = new Image();
    if (new URL(url, location.href).origin !== location.origin) img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (dead) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      imgSize = [img.naturalWidth, img.naturalHeight];
      mode = 1;
      dirty = true;
      wake();
    };
    img.onerror = () => console.warn(`liquid-glass: could not load ${url}, using the glow`);
    img.src = url;
  };
  gl.uniform1i(U.uImg, 0);
  applyColors();
  loadImage(opt.image);

  // ---- canvas and area styles (restored on destroy)
  const areaStyle = [area.style.position, area.style.isolation];
  if (!opt.fixed && getComputedStyle(area).position === 'static') area.style.position = 'relative';
  area.style.isolation = 'isolate';
  Object.assign(canvas.style, { position: opt.fixed ? 'fixed' : 'absolute', inset: '0', width: '100%', height: '100%', zIndex: '-1', pointerEvents: 'none', display: 'block' });
  canvas.setAttribute('aria-hidden', 'true');
  area.prepend(canvas);

  // ---- state
  const rects = new Float32Array(MAX * 4);
  const rads = new Float32Array(MAX);
  const tints = new Float32Array(MAX * 4);
  const prev = new Float32Array(MAX * 4 + 4);
  let W = 0, H = 0, dpr = 1, raf = 0, last = 0, dirty = true, dead = false;
  let onScreen = true;
  const light = [0, 1e5]; // pointer in area px, y up; starts top-left
  let lightSet = false;

  const onPointer = (e) => {
    const o = opt.fixed ? { left: 0, top: 0 } : area.getBoundingClientRect();
    light[0] = e.clientX - o.left;
    light[1] = H - (e.clientY - o.top);
    lightSet = true;
    dirty = true;
  };
  window.addEventListener('pointermove', onPointer, { passive: true });

  const io = new IntersectionObserver((es) => { onScreen = es.some((x) => x.isIntersecting); wake(); });
  io.observe(area);
  const onVis = () => wake();
  document.addEventListener('visibilitychange', onVis);
  const onLost = (e) => { e.preventDefault(); stop(); injectFrostCss(); restoreAll(); frostAll(); };
  canvas.addEventListener('webglcontextlost', onLost);

  function collect() {
    listDirty = false;
    meta = [...area.querySelectorAll(opt.selector)].map(readMeta);
    meta.forEach((m) => clearEl(m.el));
    dirty = true;
  }

  function frame(now) {
    raf = 0;
    if (!running()) return;
    raf = requestAnimationFrame(frame);
    if (listDirty) collect();

    const box = opt.fixed ? { left: 0, top: 0, width: innerWidth, height: innerHeight } : area.getBoundingClientRect();
    const nd = Math.min(window.devicePixelRatio || 1, 1.5);
    if (box.width !== W || box.height !== H || nd !== dpr) {
      W = box.width; H = box.height; dpr = nd;
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (!lightSet) light[1] = H;
      dirty = true;
    }

    let n = 0;
    for (const m of meta) {
      const r = m.el.getBoundingClientRect();
      const x = r.left - box.left, y = r.top - box.top;
      const off = r.width < 1 || r.height < 1 || x + r.width < 0 || y + r.height < 0 || x > W || y > H;
      if (off) continue;
      if (n >= MAX) { frost(m.el, true); continue; } // more shapes on screen than the shader takes: CSS frost
      frost(m.el, false);
      const hw = r.width / 2, hh = r.height / 2;
      rects.set([x + hw, H - (y + hh), hw, hh], n * 4);
      rads[n] = m.radPct != null ? (m.radPct / 100) * Math.min(r.width, r.height) : m.radPx;
      tints.set(m.tint, n * 4);
      n++;
    }

    // Draw only when something moved, or ~30 times a second while the glow animates.
    let changed = dirty;
    for (let i = 0; i < n * 4 && !changed; i++) if (prev[i] !== rects[i]) changed = true;
    if (prev[MAX * 4] !== n) changed = true;
    const animate = mode === 0 && !reduced && now - last > 33;
    if (!changed && !animate) return;
    prev.set(rects); prev[MAX * 4] = n;
    dirty = false;
    last = now;

    gl.uniform2f(U.uRes, W, H);
    gl.uniform1f(U.uDpr, dpr);
    gl.uniform1f(U.uTime, reduced ? 20 : now / 1000);
    gl.uniform1i(U.uCount, n);
    gl.uniform4fv(U.uRect, rects);
    gl.uniform1fv(U.uRad, rads);
    gl.uniform4fv(U.uTint, tints);
    gl.uniform2f(U.uLight, light[0], light[1]);
    gl.uniform1f(U.uRim, opt.rimWidth);
    gl.uniform1f(U.uBend, opt.bend);
    gl.uniform1f(U.uDisp, opt.dispersion);
    gl.uniform1f(U.uZoom, opt.zoom);
    gl.uniform1f(U.uHi, opt.highlight);
    gl.uniform1f(U.uTame, opt.tame);
    gl.uniform1i(U.uMode, mode);
    gl.uniform2f(U.uImgSize, imgSize[0], imgSize[1]);
    if (mode === 1) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function running() { return !dead && onScreen && !document.hidden; }
  function wake() { if (!raf && running()) raf = requestAnimationFrame(frame); }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
  wake();

  return {
    set(o = {}) {
      const img = 'image' in o && o.image !== opt.image;
      Object.assign(opt, o, o.colors ? { colors: { ...opt.colors, ...o.colors } } : {});
      if (o.colors) applyColors();
      if (img) loadImage(opt.image);
      listDirty = true; // re-read radii and tints (a theme switch changes --glass-tint)
      wake();
    },
    refresh() { listDirty = true; wake(); },
    destroy() {
      dead = true;
      stop();
      mo.disconnect(); io.disconnect();
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('webglcontextlost', onLost);
      gl.deleteTexture(tex); gl.deleteBuffer(buf); gl.deleteProgram(prog);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
      [area.style.position, area.style.isolation] = areaStyle;
      restoreAll();
    },
  };
}

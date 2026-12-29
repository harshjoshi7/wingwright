/*
 * The pictures must not depend on the graphics card. The GLSL standard leaves the result open for some calls: smoothstep with
 * its edges the wrong way round, pow of a negative number, normalize of a zero vector, sqrt or log of a negative number. One card then draws what was
 * meant and the next one draws black. Here every shader of the site runs with these calls watched, and a pixel that relies
 * on an open result turns magenta. The haze is also compared with the exact formula for the air between two heights.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..'), TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.avif': 'image/avif', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
  fs.readFile(f, (e, d) => { if (e || !f.startsWith(ROOT)) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
});
let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

/** Runs in the page before anything else: watches the calls and counts magenta pixels in the finished picture. */
function watch() {
  const T = ['float', 'vec2', 'vec3', 'vec4'], any = (t, c) => (t === 'float' ? c : `any(${c})`), cmp = (t, f, a, b) => (t === 'float' ? `(${a} ${{ lessThan: '<', lessThanEqual: '<=', greaterThanEqual: '>=' }[f]} ${b})` : `${f}(${a}, ${b})`);
  const help = `\nfloat wwBad = 0.;\n` + T.map((t) => `
    ${t} wwSmooth(${t} a, ${t} b, ${t} x) { if (${any(t, cmp(t, 'greaterThanEqual', 'a', 'b'))}) wwBad = 1.; return smoothstep(a, b, x); }
    ${t} wwPow(${t} x, ${t} y) { if (${any(t, cmp(t, 'lessThan', 'x', `${t}(0.)`))}) wwBad = 1.; ${t} z = max(-y, ${t}(0.)); if (${any(t, cmp(t, 'lessThanEqual', 'x + 1. - sign(z)', `${t}(0.)`))}) wwBad = 1.; return pow(x, y); }
    ${t} wwSqrt(${t} x) { if (${any(t, cmp(t, 'lessThan', 'x', `${t}(0.)`))}) wwBad = 1.; return sqrt(x); }
    ${t} wwLog2(${t} x) { if (${any(t, cmp(t, 'lessThanEqual', 'x', `${t}(0.)`))}) wwBad = 1.; return log2(x); }
    ${t} wwNorm(${t} x) { if (dot(x, x) == 0.) wwBad = 1.; return normalize(x); }`).join('') + T.slice(1).map((t) => `
    ${t} wwSmooth(float a, float b, ${t} x) { return wwSmooth(${t}(a), ${t}(b), x); }`).join('') + '\n';
  const own = WebGL2RenderingContext.prototype.shaderSource, kind = WebGL2RenderingContext.prototype.getShaderParameter;
  window.wwShaders = 0; window.wwErrors = [];
  WebGL2RenderingContext.prototype.shaderSource = function (sh, src) {
    const vertex = kind.call(this, sh, this.SHADER_TYPE) === this.VERTEX_SHADER;
    if (/#version 300 es/.test(src) && /void\s+main\s*\(\s*(void)?\s*\)/.test(src)) {
      let at = 0; const p = /precision\s+\w+\s+\w+\s*;/g; for (let m; (m = p.exec(src));) at = m.index + m[0].length;
      const names = { smoothstep: 'wwSmooth', pow: 'wwPow', sqrt: 'wwSqrt', log2: 'wwLog2', normalize: 'wwNorm' };
      const rest = src.slice(at).replace(/\b(smoothstep|pow|sqrt|log2|normalize)(?=\s*\()/g, (n) => names[n]).replace(/void\s+main\s*\(\s*(void)?\s*\)/, 'void wwMain()');
      src = src.slice(0, at) + help + (vertex ? 'out float wwSeen;\n' : 'in float wwSeen;\n') + rest + (vertex ? '\nvoid main() { wwMain(); wwSeen = wwBad; }\n' : '\nvoid main() { wwMain(); if (wwBad + wwSeen > 0.) gl_FragColor = vec4(1., 0., 1., 1.); }\n');
      window.wwShaders++;
    }
    return own.call(this, sh, src);
  };
  const link = WebGL2RenderingContext.prototype.linkProgram;
  WebGL2RenderingContext.prototype.linkProgram = function (pr) { link.call(this, pr); if (!this.getProgramParameter(pr, this.LINK_STATUS)) this.getAttachedShaders(pr).forEach((s) => { const l = this.getShaderInfoLog(s); if (l) window.wwErrors.push(l.slice(0, 300)); }); };
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (k, o) { const gl = /webgl/.test(k), c = get.call(this, k, gl ? { ...o, preserveDrawingBuffer: true } : o); if (gl && c) this.ww3d = true; return c; };
  window.wwMagenta = (sel) => { const c = document.querySelector(sel), s = document.createElement('canvas'); s.width = c.width; s.height = c.height; const g = s.getContext('2d'); g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, s.width, s.height).data; let n = 0, seen = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 200 && d[i + 1] < 70 && d[i + 2] > 200) n++; if (d[i] + d[i + 1] + d[i + 2] > 30) seen++; } return { n, seen: seen / (d.length / 4) }; };
}

const TASKS = [
  { name: 'simulator by day', page: 'fly/', async run(p, look) {
    await look('start page');
    await p.evaluate(() => { document.getElementById('mGo').click(); __sim.paused = true; }); await look('on the approach');
    await p.evaluate(() => { document.getElementById('btnRunway').click(); __sim.paused = true; }); await look('on the runway, with tyre marks');
  } },
  { name: 'simulator at night', page: 'fly/', async run(p, look) {
    await p.evaluate(() => { document.getElementById('mGo').click(); __sim.paused = true; const t = document.getElementById('time'); t.value = 21; t.dispatchEvent(new Event('input')); }); await look('approach over lit streets');
    await p.evaluate(() => { __sim.paused = false; __sim.x[2] = -(__sim.known(__sim.x[0], __sim.x[1]) + 12); __sim.x[5] = 60; }); await p.waitForFunction(() => __sim.crashed, null, { timeout: 150000 }); await look('fire and smoke');
  } },
  { name: 'simulator over water', page: 'fly/', async run(p, look) {
    await p.evaluate(() => { const a = document.getElementById('airport'), i = [...a.options].findIndex((o) => /LXGB/.test(o.textContent)); a.value = i; a.dispatchEvent(new Event('change')); });
    await p.waitForFunction(() => __sim.place.icao === 'LXGB' && __sim.land.there && __sim.land.uniforms.uCover.value.image.width > 1, null, { timeout: 150000 });
    await p.evaluate(() => { document.getElementById('mGo').click(); __sim.paused = true; __sim.x[2] -= 300; }); await look('sea and haze');
  } },
  { name: 'hangar and test lab', page: '', canvas: '#stage canvas, canvas#stage, #view canvas, canvas', async run(p, look) {
    for (const mode of ['hangar', 'lab', 'bench']) { await p.evaluate((m) => document.querySelector(`[data-mode=${m}]`).click(), mode); await look(mode); }
  } },
];

async function task(browser, base, t) {
  const p = await (await browser.newContext({ viewport: { width: 480, height: 360 } })).newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message)); await p.addInitScript(watch); await p.addInitScript(() => { localStorage.setItem('ww-seen', '1'); });
  try {
    await p.goto(base + t.page, { waitUntil: 'domcontentloaded', timeout: 150000 });
    await p.waitForFunction((fly) => (fly ? window.__sim && __sim.land && __sim.land.there && __sim.land.uniforms.uMid.value.image.width > 1 : window.WWHangar && document.body.classList.contains('loaded')), !!t.page, { timeout: 90000 });
    await t.run(p, async (what) => {
      await p.waitForTimeout(2500);
      let r; for (let i = 0; i < 15 && !(r && r.length && r.every((x) => x.n > 0 || x.seen > 0.3)); i++) { if (i) await p.waitForTimeout(1000); r = await p.evaluate(() => { const c = [...document.querySelectorAll('canvas')].filter((x) => x.offsetWidth > 200 && x.ww3d); c.forEach((x, i) => { x.dataset.ww = i; }); return c.map((x, i) => window.wwMagenta(`[data-ww="${i}"]`)); }); }      // a slow computer needs longer for the first picture
      say(r.length > 0 && r.every((x) => x.n === 0 && x.seen > 0.3), `${t.name}, ${what}: ${r.map((x) => `${x.n} magenta pixels, ${Math.round(100 * x.seen)} % of the picture drawn`).join('; ')}`);
      if (process.env.PICTURES) await p.screenshot({ path: path.join(process.env.PICTURES, `${t.name}-${what}.png`.replace(/[ ,]+/g, '-')) });
    });
    const s = await p.evaluate(() => ({ n: window.wwShaders, e: window.wwErrors }));
    say(s.n > 5 && !s.e.length && !errors.length, `${t.name}: ${s.n} shaders watched ${s.e.concat(errors).slice(0, 3).join(' | ')}`);
    if (t.name === 'simulator by day') await haze(p);
  } catch (e) { say(false, `${t.name}: ${e.message.slice(0, 300)}`); }
  await p.context().close();
}

/** inAir from the simulator itself, white seen through the air against a black sky: what is left is exp(-distance * haze * mean density). */
async function haze(p) {
  const off = await p.evaluate(async () => {
    const { AIR_GLSL } = await import('./js/sky.js'), c = new OffscreenCanvas(1, 1), g = c.getContext('webgl2'), pr = g.createProgram();
    const sh = (type, src) => { const s = g.createShader(type); g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(s)); g.attachShader(pr, s); };
    sh(g.VERTEX_SHADER, '#version 300 es\nprecision highp float;\nvoid main() { gl_Position = vec4(0., 0., 0., 1.); gl_PointSize = 1.; }');
    sh(g.FRAGMENT_SHADER, `#version 300 es\nprecision highp float;\n#define texture2D texture\nuniform vec3 cameraPosition; uniform vec3 to; out vec4 o;\n#define gl_FragColor o\n${AIR_GLSL}\nvoid main() { o = vec4(inAir(vec3(1.), to), 1.); }`);
    g.linkProgram(pr); if (!g.getProgramParameter(pr, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(pr)); g.useProgram(pr);
    const at = (n) => g.getUniformLocation(pr, n); g.uniform3f(at('uSun'), 0, 1, 0); g.uniform1f(at('uHaze'), 1 / 30000); let worst = 0, where = '';
    for (const y0 of [0, 5, 160, 900, 4000, 12000]) for (const y1 of [0, 3, 140, 180, 1500, 8000]) for (const far of [50, 3000, 40000]) {
      const dy = y1 - y0, d = Math.hypot(far, dy), thin = Math.abs(dy) < 1e-6 ? Math.exp(-y0 / 2200) : 2200 * (Math.exp(-y0 / 2200) - Math.exp(-y1 / 2200)) / dy, px = new Uint8Array(4);
      g.uniform3f(at('cameraPosition'), 0, y0, 0); g.uniform3f(at('to'), far, dy, 0); g.drawArrays(g.POINTS, 0, 1); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
      const e = Math.abs(px[0] / 255 - Math.exp(-d / 30000 * thin)); if (e > worst) { worst = e; where = `eye ${y0} m, ground ${y1} m, ${far} m away`; }
    }
    return { worst, where };
  });
  say(off.worst < 0.01, `haze against the exact formula: at most ${(100 * off.worst).toFixed(2)} % off (${off.where})`);
}

server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/`, only = process.argv[2];
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  await Promise.all(TASKS.filter((t) => !only || t.name.includes(only)).map((t) => task(browser, base, t)));
  await browser.close(); server.close(); console.log(failed ? `${failed} failed` : 'All shader checks passed'); process.exit(failed ? 1 : 0);
});

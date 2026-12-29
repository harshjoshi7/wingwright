/*
 * The first thing a visitor does with an aircraft on the screen is to turn it with the mouse. Every screen is opened in a new
 * browser profile, as after a fresh load, and must follow the very first drag wherever no panel covers the view.
 * The one thing in the view that a drag moves by itself is the sheet of air in the test lab: a drag that takes hold of it has to move it.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..'), TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
  fs.readFile(f, (e, d) => { if (e || !f.startsWith(ROOT)) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
});

// what the browser remembers from the last visit, and the way in
const LAB = ['foil', 'air', 'wing', 'body'];
const SCREENS = [
  { name: 'start page of a new visitor', memory: {} },
  { name: 'hangar', memory: { 'ww-seen': 1, 'ww-mode': 'hangar' } },
  { name: 'engineering bench', memory: { 'ww-seen': 1, 'ww-mode': 'bench' } },
  ...LAB.map((s) => ({ name: `test lab, ${s}, from the hangar`, memory: { 'ww-seen': 1, 'ww-lab': s }, click: '[data-mode=lab]', lab: s })),
  ...LAB.map((s) => ({ name: `test lab, ${s}, by its link`, memory: { 'ww-seen': 1, 'ww-lab': s }, query: '?view=lab', lab: s })),
];
const SIZES = [[1081, 839], [1600, 900]];

let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

async function check(browser, base, s, [width, height]) {
  const ctx = await browser.newContext({ viewport: { width, height } }), p = await ctx.newPage(), errors = [], label = `${s.name}, ${width} x ${height}`;
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    await p.addInitScript((m) => {
      Object.entries(m).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
      // the picture itself is not needed, and drawing it without a graphics card takes most of the time
      for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {};
    }, s.memory);
    await p.goto(base + (s.query || ''), { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p.waitForFunction(() => window.WWHangar && window.WWLab && document.body.classList.contains('loaded'), null, { timeout: 60000 });
    await p.evaluate(() => { WWHangar.view.controls.enableDamping = false; });   // no coasting: each drag shows its whole effect at once and none carries over into the next
    if (s.click) await p.click(s.click);
    if (s.lab) await p.waitForFunction((k) => WWLab.station === k, s.lab);
    await p.waitForTimeout(1500);
    // points where nothing but the view, or an invisible layer over it, is under the mouse
    const at = await p.evaluate(() => {
      const panel = '.topbar, .tag-card, .side, .tray, .stations, .lab-more, .lab-ck, .lab-side, .vtools, .legend, .titleblock, .grip, .home-head, .doors, .toast', out = [];
      const box = document.getElementById('stage').getBoundingClientRect(), boxes = [...document.querySelectorAll(panel)].map((e) => e.getBoundingClientRect()).filter((b) => b.width);
      for (const v of [0.3, 0.45, 0.6, 0.75]) for (const u of [0.2, 0.4, 0.55, 0.7, 0.85]) { const x = box.left + u * box.width, y = box.top + v * box.height; if (y < innerHeight - 10 && !boxes.some((b) => x > b.left - 8 && x < b.right + 8 && y > b.top - 8 && y < b.bottom + 8)) out.push([x, y]); }
      return out;
    });
    const state = () => p.evaluate((foil) => (foil ? +document.getElementById('foil-a').value : WWHangar.view.controls.getAzimuthalAngle()), s.lab === 'foil');
    const sheet = () => p.evaluate(() => document.querySelector('.air-grip').getAttribute('aria-valuenow'));
    // the airfoil station has no aircraft: there a drag up or down tilts the airfoil
    const [dx, dy, least, what] = s.lab === 'foil' ? [0, 30, 0.5, 'tilt the airfoil'] : [50, 0, 0.05, 'turn the aircraft'], pts = s.lab === 'foil' ? at.slice(0, 1) : at, still = [];
    for (const [x, y] of pts) {
      const a = await state(); await p.mouse.move(x, y); await p.mouse.down(); const held = await p.evaluate(() => document.body.classList.contains('pulling')), was = held && await sheet(); await p.mouse.move(x + dx / 2, y + dy / 2); await p.mouse.move(x + dx, y + dy); await p.mouse.up();
      let moved = false; for (let i = 0; i < 20 && !moved; i++) { moved = held ? await sheet() !== was : Math.abs(await state() - a) >= least; if (!moved) await p.waitForTimeout(50); }
      if (!moved) still.push(`${Math.round(x)},${Math.round(y)}`);
    }
    say(pts.length && !still.length, `${label}: ${pts.length - still.length} of ${pts.length} drags ${what}${still.length ? ', not from ' + still.join(' ') : ''}`);
    if (errors.length) say(false, `${label}: ${errors[0]}`);
  } catch (e) { say(false, `${label}: ${e.message.split('\n')[0]}`); }
  await ctx.close();
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const jobs = SIZES.flatMap((z) => SCREENS.map((s) => [s, z]));
  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) { const [s, z] = jobs.shift(); await check(browser, base, s, z); } }));
  await browser.close(); server.close();
  console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
})();

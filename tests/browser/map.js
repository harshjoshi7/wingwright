/*
 * The map in the simulator. Wherever the aircraft is, the small map must show the runway and name the right distance and
 * heading; the large one must open, move, zoom and close, and hold the flight meanwhile; neither may cover another control.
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

async function open(browser, base, options) {
  const p = await (await browser.newContext(options)).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(60000);
  // the picture of the world is not needed, and drawing it without a graphics card takes most of the time
  await p.addInitScript(() => { for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {}; });
  await p.route(/arcgisonline/, (r) => r.abort());
  await p.goto(base + 'fly/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__map && __sim.land && __sim.land.there);
  await p.click('#mGo'); await p.waitForFunction(() => __map.where && document.querySelector('#mini b').textContent);
  return { p, errors, close: () => p.context().close() };
}
/** Puts the aircraft somewhere, level, on a heading in degrees. */
const put = (p, N, E, hdg, h = 3500) => p.evaluate(([n, e, d, z]) => { const x = __sim.x, a = d * Math.PI / 360; x[0] = n; x[1] = e; x[2] = -z; x[9] = Math.cos(a); x[10] = x[11] = 0; x[12] = Math.sin(a); }, [N, E, hdg, h]);
const frames = (p, n = 3) => p.evaluate((k) => new Promise((done) => { const f = () => (k-- ? requestAnimationFrame(f) : done()); f(); }), n);

// everywhere: distance, heading and range at all five airports, both runway ends, from close by to the edge of the scenery
async function lost(browser, base) {
  const { p, errors, close } = await open(browser, base, { viewport: { width: 1081, height: 839 } }), wrong = []; let n = 0;
  await p.evaluate(() => { __sim.paused = true; });
  for (let i = 0; i < 5; i++) for (const end of [0, 1]) {
    await p.evaluate(([a, b]) => { for (const [id, v] of [['airport', a], ['end', b]]) { const e = document.getElementById(id); e.value = String(v); e.dispatchEvent(new Event('change')); } __sim.paused = true; }, [i, end]);
    for (const [N, E, hdg] of [[900, 2500, 10], [-9000, 7000, 200], [26000, -31000, 95], [-60000, 60000, 300]]) {
      await put(p, N, E, hdg); await p.waitForTimeout(210); await frames(p); n++;
      await p.waitForFunction(() => [1.5, 3, 6, 12, 24, 36, 60].includes(__map.range / 1852), null, { timeout: 15000 });      // the range glides to its new value, slowly on a slow computer
      const s = await p.evaluate(() => {
        const S = __sim, id = S.end ? S.place.he : S.place.le, away = S.end ? S.strip.L - S.strip.dispB - 300 : S.strip.dispA + 300, t = S.strip.point(away, 0), m = S.strip.point(S.strip.L / 2, 0), dN = t.N - S.x[0], dE = t.E - S.x[1];
        return { text: document.querySelector('#mini b').textContent + ' ' + document.querySelector('#mini i').textContent, want: `Runway ${id.id} ${(Math.hypot(dN, dE) / 1852).toFixed(1)} nm, heading ${String(Math.round(Math.atan2(dE, dN) * 180 / Math.PI + 360) % 360).padStart(3, '0')}°`, share: Math.hypot(m.N - S.x[0], m.E - S.x[1]) / __map.range, place: S.place.icao };
      });
      if (s.text !== s.want) wrong.push(`${s.place}: "${s.text}" instead of "${s.want}"`); if (s.share > 0.86) wrong.push(`${s.place} ${N},${E}: the runway is off the small map (${s.share.toFixed(2)} of its range)`);
    }
  }
  say(!wrong.length, `runway, distance and heading from ${n} places at five airports${wrong.length ? ': ' + wrong.slice(0, 4).join('; ') : ''}`); say(!errors.length, `there: ${errors.length} errors ${errors[0] || ''}`); await close();
}

// the large map: opened, moved, zoomed and closed as a pilot does it
async function large(browser, base) {
  const { p, errors, close } = await open(browser, base, { viewport: { width: 1081, height: 839 } }), st = () => p.evaluate(() => ({ open: __map.open, seen: !!document.getElementById('map').offsetWidth, paused: __sim.paused, k: __map.view.k, N: __map.view.N, E: __map.view.E, yoke: __input.mouseYoke, line: document.querySelector('#map header p').textContent }));
  await put(p, 14000, 26000, 200); await p.keyboard.press('m'); await frames(p); let a = await st();
  say(a.open && a.seen && a.paused && !a.yoke, 'M opens the large map and the flight waits'); say(/is 1\d\.\d nm away\. Turn right to heading 2\d\d°, about \d+ minutes at this speed\./.test(a.line), `it says where the runway is: "${a.line}"`);
  const b = await p.locator('#mapBox canvas').boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await p.mouse.move(x, y); await p.mouse.wheel(0, -240); await frames(p); let c = await st(); say(c.k > a.k * 1.3 && Math.abs(c.N - a.N) < 500, 'the wheel zooms in on the pointer');
  await p.mouse.down(); await p.mouse.move(x + 60, y); await p.mouse.move(x + 120, y); await p.mouse.up(); await frames(p); let d = await st(); say(Math.abs((c.E - d.E) * c.k - 120) < 2 && Math.abs(c.N - d.N) < 1, 'the map follows the mouse');
  await p.click('#mapBox button >> nth=1'); await frames(p); say((await st()).k < d.k, 'the minus button zooms out'); await p.click('#mapBox button >> nth=2'); await frames(p); d = await st(); say(Math.abs(d.k / a.k - 1) < 0.05, 'the last button shows aircraft and runway again');
  await p.keyboard.press('p'); await frames(p); const f = await st(); await p.keyboard.press('m'); await frames(p); const g = await st(); say(f.open && !f.paused && !g.open && !g.paused, 'P flies on with the map open, M closes it');
  await p.click('#mini'); await frames(p); await p.keyboard.press('Escape'); await frames(p); d = await st(); say(!d.open && !d.paused, 'a click on the small map opens it, Escape closes it and the flight goes on');
  await p.keyboard.press('p'); await p.keyboard.press('m'); await frames(p); await p.click('#mapClose'); await frames(p); say((await st()).paused, 'a flight paused before stays paused'); await p.keyboard.press('p');
  await p.keyboard.press('m'); await p.click('#map footer button'); await frames(p, 6); await p.waitForTimeout(200); const h = await p.evaluate(() => ({ open: __map.open, away: __map.where().away / 1852, paused: __sim.paused })); say(!h.open && !h.paused && Math.abs(h.away - 3) < 0.3, `the button puts the aircraft on the final, ${h.away.toFixed(1)} nm out`);
  await p.keyboard.press('j'); await frames(p); say((await st()).yoke, 'J switches the mouse yoke'); await p.keyboard.press('j');
  await put(p, 0, 52000, 90); await frames(p, 6); const told = () => p.evaluate(() => `${__sim.message?.msg}: ${__sim.message?.sub}`); const one = await told(); await put(p, 0, 58500, 90); await frames(p, 6); const two = await told();
  say(/The scenery ends ahead: Turn (left|right) to 27\d°/.test(one) && /There is no more scenery here: Turn/.test(two), `flying out of the scenery: "${one}"`);
  await p.keyboard.press('m'); await frames(p); await p.evaluate(() => { __sim.paused = false; }); await put(p, 3000, 3000, 90, -500); await p.waitForFunction(() => __sim.crashed); await frames(p, 4); d = await st(); say(!d.open, 'a crash closes the map');
  say(!errors.length, `large map: ${errors.length} errors ${errors[0] || ''}`); await close();
}

// on every screen: nothing else under the small map, and the large one inside the window with all its buttons in reach
async function fits(browser, base, name, options) {
  const { p, errors, close } = await open(browser, base, options);
  const hit = () => p.evaluate(() => {
    const box = (e) => e.getBoundingClientRect(), m = document.getElementById('mini'), parts = [m.querySelector('canvas'), m.querySelector('span')].map(box), out = [];
    if (!m.offsetWidth) return ['the small map is missing'];
    for (const e of document.querySelectorAll('#keys button, #acts button, #strip button, #counters > div, #touch button, #tThrottle, #tStick, #tRudder, #pBar button, #pRead, #pInfo, #attrib, #panel')) { const r = box(e), s = getComputedStyle(e); if (!r.width || s.visibility === 'hidden') continue; for (const q of parts) if (r.left < q.right - 1 && r.right > q.left + 1 && r.top < q.bottom - 1 && r.bottom > q.top + 1) out.push(e.id || e.textContent.trim().slice(0, 20)); }
    const d = document.getElementById('dials'), r = box(d); if (r.width) { const n = innerWidth && r.width > r.height * 2.4 ? 6 : 3, w = r.width / n, c = document.createElement('i'); c.remove(); const size = r.height / (6 / n) - 30; for (let i = 0; i < n; i++) { const x = r.left + w * (i + 0.5); for (const q of parts) if (x - size / 2 < q.right && x + size / 2 > q.left && r.top < q.bottom && r.bottom > q.top) out.push(`dial ${i + 1}`); } }
    for (const q of parts) if (q.left < 0 || q.top < 0 || q.right > innerWidth || q.bottom > innerHeight) out.push('the edge of the window');
    return out;
  });
  const a = await hit(); say(!a.length, `${name}: the small map covers nothing${a.length ? ', but ' + a.join(', ') : ''}`);
  if (options.hasTouch) {      // the credit grows by a line when the first close-up photo arrives
    await p.evaluate(() => { __sim.land.stats.photos = 1; }); await p.waitForFunction(() => !document.getElementById('esri').hidden); await frames(p, 1); const c = await hit(); say(!c.length, `${name}, with close-up photos: the small map covers nothing${c.length ? ', but ' + c.join(', ') : ''}`);
  }
  if (!options.hasTouch) { await p.evaluate(() => document.getElementById('btnMore').click()); await frames(p, 6); const c = await hit(); say(!c.length, `${name}, settings open: the small map covers nothing${c.length ? ', but ' + c.join(', ') : ''}`); }
  await p.evaluate(() => document.getElementById('mini').click()); await frames(p);
  const b = await p.evaluate(() => { const out = [], m = document.getElementById('map').getBoundingClientRect(); if (m.left < 0 || m.top < 0 || m.right > innerWidth + 1 || m.bottom > innerHeight + 1) out.push('it leaves the window'); for (const e of document.querySelectorAll('#map button, #map h2, #map p')) { const r = e.getBoundingClientRect(); if (r.left < m.left || r.right > m.right + 1 || r.bottom > m.bottom + 1 || e.scrollWidth > e.clientWidth + 1) out.push(`${e.textContent || e.title || e.tagName} does not fit`); if (e.tagName === 'BUTTON') { const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!e.contains(t)) out.push(`${e.textContent} is covered`); } } if (document.querySelector('#mapBox').clientHeight < 150) out.push('too low'); return out; });
  say(!b.length, `${name}: the large map fits${b.length ? ', but ' + b.join(', ') : ''}`); say(!errors.length, `${name}: ${errors.length} errors ${errors[0] || ''}`); await close();
}

server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/`, browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const phone = (width, height) => ({ viewport: { width, height }, isMobile: true, hasTouch: true }), pc = (width, height) => ({ viewport: { width, height } });
  const jobs = [() => lost(browser, base), () => large(browser, base),
    ...[[1081, 839], [1366, 650], [1920, 960], [1280, 720], [900, 700]].map(([w, h]) => () => fits(browser, base, `computer ${w} x ${h}`, pc(w, h))),
    ...[[390, 844], [844, 390], [360, 640], [667, 375], [820, 1180], [1180, 820]].map(([w, h]) => () => fits(browser, base, `touch ${w} x ${h}`, phone(w, h)))];
  const next = async () => { while (jobs.length) { const j = jobs.shift(); try { await j(); } catch (e) { say(false, e.message.split('\n')[0]); } } };
  await Promise.all([next(), next(), next()]);
  await browser.close(); server.close(); console.log(failed ? `${failed} checks failed` : 'all good'); process.exit(failed ? 1 : 0);
});

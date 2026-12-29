/*
 * Where the aircraft is drawn. A stability mode played in the engineering bench is a motion in flight: at every moment, in every
 * view and for very different designs the aircraft must be high above the land, wholly in the picture and clear of the panels.
 * On the ground, in the hangar, the bench and the test lab, it must stand on the floor or hang above it, never in it.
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
let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

const DESIGNS = [
  { name: 'four-seat trainer', preset: 'trainer4' }, { name: 'two-seat trainer', preset: 'trainer2' }, { name: 'motor glider', preset: 'motorglider' }, { name: 'low-wing tourer', preset: 'tourer' },
  { name: 'very long wing', preset: 'motorglider', set: { span: 24, area: 24, taper: 0.4 } },
  { name: 'short and stubby', preset: 'trainer4', set: { span: 8, area: 17, taper: 1, fusLength: 6.6, hArm: 3.9 } },
  { name: 'long fuselage', preset: 'tourer', set: { fusLength: 12, hArm: 7.5 } },
  { name: 'tail-heavy, unstable in pitch', preset: 'trainer4', set: { xWing: 2.05, hArea: 1.6 } },
  { name: 'tiny fin, unstable in yaw', preset: 'trainer4', set: { vHeight: 0.5, dihedralDeg: 0 } },
];
const MODES = ['sp', 'ph', 'dr', 'roll', 'spiral'], VIEWS = ['iso', 'top', 'side', 'front'];

async function open(browser, base, options, query = '?view=bench') {
  const p = await (await browser.newContext(options)).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(60000);
  await p.addInitScript(() => { for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {}; localStorage.setItem('ww-seen', '1'); });      // the picture is not needed
  await p.goto(base + query); await p.waitForFunction(() => window.WWHangar && document.body.classList.contains('loaded'));
  await p.evaluate(async () => {
    const T = await import('three'), view = WWHangar.view, ray = new T.Raycaster(), v = new T.Vector3();
    /** The aircraft as drawn now: height of its lowest point over what lies below it, its place in the picture, and the panels it runs into. */
    window.__drawn = () => {
      view.scene.updateMatrixWorld(true); view.camera.updateMatrixWorld(true); const s = document.getElementById('stage').getBoundingClientRect(), b = [1e9, 1e9, -1e9, -1e9]; let low = Infinity, behind = false;
      view.craft.grp.traverse((o) => { let q = o; while (q) { if (!q.visible) return; q = q.parent; } const g = o.isMesh && !(o.material.transparent && o.material.opacity < 0.6) && o.geometry.attributes.position; if (!g) return; for (let i = 0; i < g.count; i += g.count > 3000 ? 7 : 1) { v.fromBufferAttribute(g, i).applyMatrix4(o.matrixWorld); low = Math.min(low, v.y); v.project(view.camera); if (v.z > 1) behind = true; const x = s.left + (v.x + 1) / 2 * s.width, y = s.top + (1 - v.y) / 2 * s.height; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } });
      const away = new Set(); view.rig.traverse((o) => away.add(o)); const c = view.rig.position; ray.set(new T.Vector3(c.x, c.y + 4, c.z), new T.Vector3(0, -1, 0)); ray.far = 1e5; ray.camera = view.camera;
      const solid = []; view.scene.traverse((o) => { if (o.isMesh && !away.has(o) && o.receiveShadow | o.geometry.type === 'PlaneGeometry' && !o.material.transparent) solid.push(o); });
      const hit = ray.intersectObjects(solid, false)[0], over = [...document.querySelectorAll('.vtools > *, .modepanel, .titleblock')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.left < b[2] - 2 && r.right > b[0] + 2 && r.top < b[3] - 2 && r.bottom > b[1] + 2; }).map((e) => e.className);
      return { above: hit ? low - hit.point.y : null, in: !behind && b[0] >= s.left - 1 && b[1] >= s.top - 1 && b[2] <= s.right + 1 && b[3] <= s.bottom + 1, wide: (b[2] - b[0]) / s.width, tall: (b[3] - b[1]) / s.height, over, box: b.map(Math.round) };
    };
  });
  return { p, errors, close: () => p.context().close() };
}
const load = (p, d) => p.evaluate((o) => { const s = Object.assign({}, WW_PRESETS[o.preset]); delete s.name; delete s.note; WWApp.load(o.preset, s, Object.assign({}, s, o.set)); return !!WWApp.result.dyn; }, d);

/** Every motion of every design in every view, at seven moments. */
async function motions(browser, base, size, list, phone) {
  const { p, errors, close } = await open(browser, base, Object.assign({ viewport: size, reducedMotion: 'reduce' }, phone ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {})), at = `${size.width} x ${size.height}`;
  for (const d of list) {
    if (!await load(p, d)) { say(false, `${d.name}: no flyable cruise point, so no motions to look at`); continue; }
    const r = await p.evaluate(async ([modes, views]) => {
      const bad = [], sel = document.getElementById('mode-sel'); let n = 0, least = Infinity, small = 1; const unstable = modes.filter((m) => WWApp.result.dyn[m].re > 0);
      for (const m of modes) {
        sel.value = m; sel.dispatchEvent(new Event('change'));
        for (const w of views) { document.querySelector(`[data-view=${w}]`).click(); let big = 0; for (const f of [0, 0.08, 0.2, 0.35, 0.5, 0.75, 1]) { WWApp.seek(f); await new Promise(requestAnimationFrame); const o = __drawn(); n++; least = Math.min(least, o.above ?? -1); big = Math.max(big, o.wide, o.tall); if (!(o.above > 300) || !o.in || o.over.length) bad.push(`${m} ${w} at ${f}: ${o.above == null ? 'no land below' : Math.round(o.above) + ' m up'}${o.in ? '' : ', cut off ' + o.box}${o.over.length ? ', behind ' + o.over : ''}`); } small = Math.min(small, big); if (big < 0.2) bad.push(`${m} ${w}: only ${(big * 100).toFixed(0)} % of the picture`); }
      }
      sel.value = ''; sel.dispatchEvent(new Event('change')); await new Promise(requestAnimationFrame); const g = __drawn(); return { bad, n, least, small, unstable, ground: g.above, in: g.in };
    }, [MODES, VIEWS]);
    say(!r.bad.length, `${d.name}, ${at}: ${r.n} moments, at least ${Math.round(r.least)} m above the land, ${(r.small * 100).toFixed(0)} % of the picture or more${r.unstable.length ? `, unstable: ${r.unstable}` : ''}${r.bad.length ? `; ${r.bad.length} wrong: ` + r.bad.slice(0, 5).join('; ') : ''}`);
    say(Math.abs(r.ground) < 0.06 && r.in, `${d.name}, ${at}: afterwards it stands on the hangar floor (${(r.ground * 100).toFixed(1)} cm)${r.in ? '' : ', but is cut off'}`);
  }
  say(!errors.length, `${at}: ${errors.length} errors ${errors[0] || ''}`); await close();
}

/** Played as a visitor sees it, with the camera moving: the land flows by, and the aircraft stays in the picture. */
async function played(browser, base) {
  const { p, errors, close } = await open(browser, base, { viewport: { width: 1081, height: 839 } });
  for (const m of MODES) {
    await p.selectOption('#mode-sel', m); await p.waitForTimeout(300);
    await p.evaluate(async () => { const c = WWHangar.view.camera.position, a = c.clone(); for (let i = 0, still = 0; i < 80 && still < 3; i++) { await new Promise((ok) => setTimeout(ok, 250)); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); still = c.distanceTo(a) < 1e-3 ? still + 1 : 0; a.copy(c); } });      // the camera has arrived, also on a slow computer
    const r = await p.evaluate(async () => { const wrong = [], w = WWHangar.world, t0 = document.getElementById('mp-note').textContent; let moved = 0, last = null; for (let i = 0; i < 12; i++) { await new Promise((ok) => setTimeout(ok, 120)); const o = __drawn(), c = w.at; if (last) moved += Math.hypot(c.x - last.x, c.y - last.y); last = c; if (!o.in || !(o.above > 300) || o.over.length) wrong.push(`${o.box} ${o.above} ${o.over}`); } return { wrong, moved, ran: document.getElementById('mp-note').textContent !== t0 }; });
    say(!r.wrong.length && r.moved > 0 && r.ran, `${m} played: in the picture all the time, and the land flows by${r.wrong.length ? ': ' + r.wrong[0] : r.moved ? '' : ', but the land stands still'}`);
  }
  say(!errors.length, `played: ${errors.length} errors ${errors[0] || ''}`); await close();
}

/** The hangar, the bench and the four stations of the test lab. */
async function parked(browser, base) {
  const { p, errors, close } = await open(browser, base, { viewport: { width: 1081, height: 839 }, reducedMotion: 'reduce' }, '?view=hangar');
  for (const d of DESIGNS) {
    await load(p, d); const got = [];
    for (const [name, mode, station] of [['hangar', 'hangar'], ['bench', 'bench'], ['airfoil', 'lab', 'foil'], ['air loads', 'lab', 'air'], ['wing', 'lab', 'wing'], ['fuselage', 'lab', 'body']]) {
      await p.evaluate(([m, s]) => { WWHangar.mode(m); if (s) document.querySelector(`#stations [data-st=${s}]`).click(); }, [mode, station]); await p.waitForTimeout(250); const o = await p.evaluate(() => __drawn()); got.push([name, o.above]);
    }
    const bad = got.filter(([n, a]) => a == null || a < -0.02 || (['hangar', 'bench'].includes(n) && a > 0.06)); say(!bad.length, `${d.name}: lowest point over the floor [cm] ${got.map(([n, a]) => `${n} ${a == null ? 'no floor' : (a * 100).toFixed(1)}`).join(', ')}`);
  }
  say(!errors.length, `parked: ${errors.length} errors ${errors[0] || ''}`); await close();
}

server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/`, browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const jobs = {
    first: () => motions(browser, base, { width: 1081, height: 839 }, DESIGNS.slice(0, 5)), second: () => motions(browser, base, { width: 1081, height: 839 }, DESIGNS.slice(5)),
    wide: () => motions(browser, base, { width: 1600, height: 900 }, [DESIGNS[1], DESIGNS[4]]), phone: () => motions(browser, base, { width: 390, height: 760 }, [DESIGNS[1], DESIGNS[4]], true), played: () => played(browser, base), parked: () => parked(browser, base),
  };
  const asked = (process.argv[2] || Object.keys(jobs).join()).split(','); try { for (const j of asked) await jobs[j](); } catch (e) { say(false, e.message); }
  await browser.close(); server.close(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
});

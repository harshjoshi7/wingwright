/*
 * A design must look the same in the simulator as in the hangar. Very different designs are made in the hangar, handed over with
 * the Fly button, and compared point by point: the same shape within 5 mm, the same colours and pictures of the paint, wheels that stand on the flight
 * model's contact points, and control surfaces that move the way the flight model means.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..'), TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.avif': 'image/avif', '.png': 'image/png' };
const server = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
  fs.readFile(f, (e, d) => { if (e || !f.startsWith(ROOT)) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
});
let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

const DESIGNS = [
  { name: 'four-seat trainer', preset: 'trainer4', paint: { theme: 'flames' } },
  { name: 'two-seat trainer', preset: 'trainer2', paint: 1 },
  { name: 'motor glider', preset: 'motorglider', paint: { theme: 'tiger', tip: '#22aa66', finish: 'satin' } },
  { name: 'low-wing tourer with folding gear', preset: 'tourer', paint: { theme: 'splinter', colors: ['#ffffff', '#123456', '#654321', '#abcdef'], finish: 'metal' } },
  { name: 'short, wide and stubby', preset: 'trainer4', paint: 4, set: { span: 8, area: 17, taper: 1, fusWidth: 1.5, fusLength: 6.6, hArm: 3.9, propDiam: 2.6, dihedralDeg: 6 } },
  { name: 'long low wing, thick tail', preset: 'trainer4', paint: 2, set: { wingMount: 'low', span: 14, area: 17, taper: 0.35, naca: '4415', washoutDeg: -5, hTc: 0.16, vTc: 0.17, vHeight: 2.2, ailIn: 0.4, ailChord: 0.35, rudChord: 0.5 } },
  { name: 'high wing far forward', preset: 'trainer4', paint: 2, set: { xWing: 1.7, hArm: 5.39 } },
  { name: 'low wing far back, tail behind the body', preset: 'tourer', paint: 0, set: { xWing: 4.2, hArm: 5 } },
  { name: 'section from the test lab', preset: 'trainer4', paint: 1, foil: true },
];

/** Runs in the page: every point of the drawn aircraft in the hangar's axes, and its colours. */
function survey(grp, skip) {
  grp.updateWorldMatrix(true, true); const inv = grp.matrixWorld.clone().invert(), pts = [], cols = [], known = new Map();
  const print = (cv) => { if (!known.has(cv)) { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let h = 7; for (let i = 0; i < d.length; i += 37) h = (h * 31 + d[i]) | 0; known.set(cv, h); } return known.get(cv); };
  grp.traverse((o) => {
    if (!o.geometry || skip.includes(o)) return; const m = inv.clone().multiply(o.matrixWorld), p = o.geometry.attributes.position, v = o.position.clone(); cols.push(`${o.material.color.getHexString()}${o.material.map ? ` picture ${print(o.material.map.image)}` : ''}`);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); pts.push(+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)); }
  });
  return { pts, cols: [...new Set(cols)].sort() };
}
/** Largest distance from a point of A to the nearest point of B, up to 5 cm. */
function apart(A, B, but = () => false) {
  const C = 0.05, map = new Map(), key = (x, y, z) => `${x},${y},${z}`, cell = (v) => Math.floor(v / C); let worst = 0, at = null;
  for (let i = 0; i < B.length; i += 3) { const k = key(cell(B[i]), cell(B[i + 1]), cell(B[i + 2])); if (!map.has(k)) map.set(k, []); map.get(k).push(i); }
  for (let i = 0; i < A.length; i += 3) {
    const [x, y, z] = [A[i], A[i + 1], A[i + 2]]; if (but(x, y, z)) continue; let d = C;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const j of map.get(key(cell(x) + a, cell(y) + b, cell(z) + c)) || []) d = Math.min(d, Math.hypot(x - B[j], y - B[j + 1], z - B[j + 2]));
    if (d > worst) { worst = d; at = [x, y, z]; }
  }
  return { worst, at };
}

async function check(browser, base, d) {
  const p = await (await browser.newContext({ viewport: { width: 1081, height: 839 } })).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message));
  try {
    await p.addInitScript((q) => {
      Object.entries({ 'ww-seen': 1, 'ww-mode': 'hangar', 'ww-paint': q }).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
      for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {};      // the comparison needs no picture
    }, d.paint);
    await p.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p.waitForFunction(() => window.WWHangar && document.body.classList.contains('loaded'), null, { timeout: 60000 });
    const here = await p.evaluate(({ d, f }) => {
      const list = window.WW_PRESETS, foil = d.foil ? { foil: 'Test section*' + [...window.WWAirfoil.naca('4418')].map((v) => +v.toFixed(4)).join('_') + '*-4.1*-0.09*0.18*1.1' } : {};
      WWHangar.openFree(); WWApp.set({ ...list[d.preset], ...d.set, ...foil }, false); const v = WWHangar.view, c = v.craft; c.prop.rotation.z = 0;
      return { ...new Function(`return (${f})`)()(c.grp, [c.prop.children[3]]), cg: [v.cg.y, v.cg.z] };
    }, { d, f: survey.toString() });
    await p.evaluate(() => document.getElementById('btn-fly').click());
    await p.waitForFunction(() => window.__plane && window.__sim, null, { timeout: 60000 });
    const there = await p.evaluate(({ f }) => {
      const q = __plane.userData.parts, body = __plane.children[0], V = body.position.constructor, still = { de: 0, da: 0, dr: 0 };
      if (!q.move) return null; q.move(still, 0, 0, null, false, 1); q.prop.rotation.z = 0; q.wings.forEach((w) => w.bend(0));
      const out = { ...new Function(`return (${f})`)()(body, [q.prop.children[3], q.cowl]), cg: [body.position.z, body.position.x] };
      // movement of a surface's trailing edge in body axes (y right, z down) when the control is moved by 0.2 rad
      __plane.updateWorldMatrix(true, true); const inv = __plane.matrixWorld.clone().invert();
      const parts = {}; body.traverse((o) => { if (o.userData.turn) (parts[o.uuid] = o); }); const mean = (o) => { o.updateWorldMatrix(true, false); const m = inv.clone().multiply(o.matrixWorld), a = o.geometry.attributes.position, v = new V(), s = [0, 0, 0]; for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(m); s[0] += v.x / a.count; s[1] += v.y / a.count; s[2] += v.z / a.count; } return s; };
      const all = Object.values(parts), moved = (c) => { q.move({ ...still, ...c }, 0, 0, null, false, 1); const r = all.map(mean); q.move(still, 0, 0, null, false, 1); const n = all.map(mean); return all.map((o, i) => ({ at: n[i], d: r[i].map((v, k) => v - n[i][k]) })).filter((x) => Math.hypot(...x.d) > 1e-4); };
      out.elev = moved({ de: 0.2 }); out.ail = moved({ da: 0.2 }); out.rud = moved({ dr: 0.2 });
      out.wheels = q.legs.map((l) => { let low = -99; l.traverse((o) => { if (!o.geometry) return; o.updateWorldMatrix(true, false); const m = inv.clone().multiply(o.matrixWorld), a = o.geometry.attributes.position, v = new V(); for (let i = 0; i < a.count; i++) low = Math.max(low, v.fromBufferAttribute(a, i).applyMatrix4(m).z); }); return low; });
      out.gear = __sim.design.gear.map((g) => g.r); return out;
    }, { f: survey.toString() });
    if (!there) throw Error('the simulator drew its simple substitute instead of the design');
    const a = apart(here.pts, there.pts), b = apart(there.pts, here.pts, (x) => Math.abs(x) < 1e-3);      // the wing is made in two halves there, with a cap in the middle
    say(a.worst < 0.005 && b.worst < 0.005, `${d.name}: ${here.pts.length / 3} points, at most ${(1000 * Math.max(a.worst, b.worst)).toFixed(1)} mm apart${Math.max(a.worst, b.worst) < 0.005 ? '' : ` near ${a.worst > b.worst ? a.at : b.at}`}`);
    say(here.cols.join() === there.cols.join(), `${d.name}: the same ${here.cols.length} colours${here.cols.join() === there.cols.join() ? '' : ` (${here.cols} | ${there.cols})`}`);
    say(Math.hypot(here.cg[0] - there.cg[0], here.cg[1] - there.cg[1]) < 0.002, `${d.name}: turns about the same centre of gravity`);
    say(there.wheels.every((z, i) => Math.abs(z - there.gear[i][2]) < 0.01), `${d.name}: wheels stand on the flight model's contact points (${there.wheels.map((z) => z.toFixed(2))} m below the centre of gravity)`);
    say(there.elev.length === 2 && there.elev.every((x) => x.d[2] > 0) && there.rud.length === 1 && there.rud[0].d[1] < 0 && there.ail.length === 2 && there.ail.every((x) => x.d[2] * x.at[1] > 0), `${d.name}: elevator, ailerons and rudder move the right way`);
    if (errors.length) say(false, `${d.name}: ${errors.slice(0, 2).join(' | ')}`);
  } catch (e) { say(false, `${d.name}: ${(errors[0] || e.message).slice(0, 300)}`); }
  await p.context().close();
}

server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/`, only = process.argv[2], list = DESIGNS.filter((d) => !only || d.name.includes(only));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const next = async () => { const d = list.shift(); if (d) { await check(browser, base, d); await next(); } };
  await Promise.all([next(), next(), next()]);
  await browser.close(); server.close(); console.log(failed ? `${failed} failed` : 'Every design looks the same in both places'); process.exit(failed ? 1 : 0);
});

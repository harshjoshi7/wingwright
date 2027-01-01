/*
 * What touches the ground must be what is drawn. The simulator knows each aircraft as a few points on its outside
 * (fly/js/touch.js for the ready aircraft, js/flysim.js for a design). Here the drawn aircraft are measured:
 *   - no drawn part reaches the ground more than 3 cm before one of those points does, nose up, nose down or banked (5 cm with the wheels up);
 *   - the drawn wheels stand on the runway, neither in it nor above it.
 *   - the boxes that hit parked cars and walls (fly/js/flight.js) hold what is drawn.
 *   node tests/browser/ground.js [aircraft ...]          measure and compare
 *   node tests/browser/ground.js --write                 measure the ready aircraft again and write fly/js/touch.js
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..'), OUT = path.join(ROOT, 'fly/js/touch.js'), D2R = Math.PI / 180, TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
  fs.readFile(f, (e, d) => { if (e || !f.startsWith(ROOT)) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
});
let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

const READY = ['navion', 'c172p', 'c101', 'dr400', 'cub', 'dhc6', 'ask21', 'spitfire', 'p51d', 'f16', 'a320'];
const W = require('../../js/physics.js'), FlySim = require('../../js/flysim.js'), P = require('../../js/presets.js');
const DESIGNS = {
  'four-seat trainer': ['trainer4'], 'two-seat trainer': ['trainer2'], 'motor glider': ['motorglider'], 'low-wing tourer': ['tourer'],
  'short and stubby': ['trainer4', { span: 8, area: 17, taper: 1, fusWidth: 1.5, fusLength: 6.6, hArm: 3.9 }],
  'long tail arm': ['tourer', { hArm: 7.5 }], 'low wing far back, tail behind the body': ['tourer', { xWing: 4.2, hArm: 5 }],
  'long, thick low wing': ['trainer4', { wingMount: 'low', span: 14, area: 17, taper: 0.35, naca: '4415', washoutDeg: -5, dihedralDeg: 1 }],
};
const link = (n) => { const [preset, set] = DESIGNS[n], a = { ...P[preset], ...set }; return '#design=' + Buffer.from(JSON.stringify(FlySim.record(W, a, W.analyse(a), { name: n, link: '' }))).toString('base64url'); };

/** Runs in the page: the drawn points in body axes (x forward, y right, z down), wheels up and wheels down, without what turns or folds. */
async function survey() {
  const { pointsOn, boxesOf } = await import('/fly/js/solid.js?v=test'), S = __sim, __gear = S.design ? S.design.gear.map((g) => g.r) : [[1.9, 0, 1.15], [-0.35, -1.3, 1.15], [-0.35, 1.3, 1.15]], plane = __plane, u = plane.userData, still = { de: 0, da: 0, dr: 0, flap: 0 }, V = __THREE.Vector3, gear = __gear, parts = u.parts || {};
  const legs = (o) => { for (let q = o; q && q !== plane; q = q.parent) { if (parts.legs?.includes(q)) return 'wheel'; if (q === parts.prop || q.userData.r?.t === 'spin') return 'turns'; if (q.userData.r && /"(gear|squat)"/.test(JSON.stringify(q.userData.r))) return 'wheel'; } return ''; };
  const look = (up) => {
    if (u.drive) for (let i = 0; i < 10; i++) u.drive({ c: still, dt: 1, gearUp: up, side: 0, contacts: [] }); else parts.move ? parts.move(still, 0, 0, null, up, 1) : 0;
    plane.updateWorldMatrix(true, true); const inv = plane.matrixWorld.clone().invert(), v = new V(), out = { body: [], wheel: [] };
    plane.traverse((o) => {
      for (let q = o; q && q !== plane; q = q.parent) if (!q.visible) return; if (!o.isMesh || o.material.transparent && o.material.opacity < 0.75 || !o.geometry?.attributes.position) return;
      const kind = legs(o), m = inv.clone().multiply(o.matrixWorld), a = o.geometry.attributes.position; if (kind === 'turns' || o.userData.blur) return;
      for (let i = 0; i < a.count; i++) {
        v.fromBufferAttribute(a, i).applyMatrix4(m); const p = [v.x, v.y, v.z], by = (r) => gear.some((g) => Math.hypot(p[0] - g[0], Math.abs(p[1]) - Math.abs(g[1])) < Math.max(r, 0.3 * g[2]) && p[2] > 0.5 * g[2]), wheel = !up && (kind ? gear.some((g) => Math.hypot(p[0] - g[0], p[1] - g[1]) < 2) : by(0.5));
        out[wheel ? 'wheel' : 'body'].push(p);
      }
    });
    return out;
  };
  // of all points only those that can be the lowest one at some attitude
  const thin = (pts) => { const keep = new Set(); for (let a = -40; a <= 60; a += 2) for (let r = -60; r <= 60; r += 5) { const A = a * Math.PI / 180, R = r * Math.PI / 180, d = [-Math.sin(A) * Math.cos(R), Math.sin(R), Math.cos(A) * Math.cos(R)]; let b = -1e9, q; for (const p of pts) { const k = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; if (k > b) { b = k; q = p; } } if (q) keep.add(q); } return [...keep]; };
  const down = look(false), up = look(true);
  const low = gear.map((g) => { const near = down.wheel.filter((p) => Math.hypot(p[0] - g[0], p[1] - g[1]) < Math.max(1, 0.35 * g[2])); return near.length ? Math.max(...near.map((p) => p[2])) : null; });
  // how far the main wheels move from hanging free to fully pressed in
  let stroke = 0; if (u.model) { const at = () => { plane.updateWorldMatrix(true, true); const inv = plane.matrixWorld.clone().invert(), v = new V(); let z = -9; plane.traverse((o) => { if (!o.isMesh || legs(o) !== 'wheel') return; const m = inv.clone().multiply(o.matrixWorld), a = o.geometry.attributes.position; for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(m); if (Math.hypot(v.x - gear[1][0], Math.abs(v.y) - Math.abs(gear[1][1])) < Math.max(1, 0.35 * gear[1][2])) z = Math.max(z, v.z); } }); return z; };
    look(false); u.model.now.squat = 0; u.model.rig.set(u.model.now, 0); const a = at(); u.model.now.squat = 1; u.model.rig.set(u.model.now, 0); stroke = a - at(); }
  // the aircraft as boxes, without what turns and without the wheels, which flight.js adds: the body, and one outer wing that stands for both
  const fold = S.design ? S.design.retract : true, half = Math.max(...S.hull.map((p) => Math.abs(p[1]))), last = Math.min(...S.hull.map((p) => p[0])), list = [], body = [], wing = []; look(fold); plane.updateWorldMatrix(true, true); const inv = plane.matrixWorld.clone().invert();
  plane.traverse((o) => { for (let q = o; q && q !== plane; q = q.parent) if (!q.visible) return; if (!o.isMesh || o.material.transparent && o.material.opacity < 0.6 && !o.material.map || !o.geometry?.attributes.position || o.userData.blur || legs(o)) return; list.push({ position: o.geometry.attributes.position, index: o.geometry.index, m: inv.clone().multiply(o.matrixWorld).elements.slice() }); });
  const P = pointsOn(list, 0.15), tyre = (x, y, z) => gear.some((g) => Math.hypot(x - g[0], Math.abs(y) - Math.abs(g[1])) < Math.max(0.5, 0.3 * g[2]) && z > 0.5 * g[2]); for (let i = 0; i < P.length; i += 3) { const [x, y, z] = [P[i], P[i + 1], P[i + 2]]; if (!fold && tyre(x, y, z)) continue; if (Math.abs(y) > 0.4 * half && x > 0.5 * last) wing.push(x, Math.abs(y), z); else body.push(x, y, z); }
  const plain = (l) => l.map((b) => [...b.c, ...b.h].map((v) => +v.toFixed(2))), solid = { body: plain(boxesOf(body, 18)), wing: plain(boxesOf(wing, 8)) };
  // how much of the drawing lies outside the boxes the simulator uses, and how far
  const out = []; for (const l of [body, wing]) for (let i = 0; i < l.length; i += 3) out.push(Math.min(...S.solid.map((b) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, Math.abs(l[i + k] - b.c[k]) - b.h[k])))))); out.sort((a, b) => a - b);
  const [n, m] = gear, share = m[0] / (m[0] - n[0]), pens = S.design ? S.design.gear.map((g, i) => S.design.ac.W * (i ? (1 - share) / 2 : share) / g.k) : null;      // how far each strut gives under the parked aircraft
  return { solid, loose: [out[Math.floor(0.99 * out.length)], out.at(-1)], down: thin(down.body), up: thin(up.body), low, stroke, retract: S.design ? S.design.retract : true, gear, pens, touch: { hard: S.touch.hard, belly: S.touch.belly, skids: S.touch.skids.map((k) => k.r) } };
}
/** How deep the lowest of these points lies below the aircraft's centre, pitched by a and banked by r [deg]. */
const deep = (pts, a, r) => { const A = a * D2R, R = r * D2R, d = [-Math.sin(A), Math.sin(R) * Math.cos(A), Math.cos(R) * Math.cos(A)]; let b = -1e9, q; for (const p of pts) { const k = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; if (k > b) { b = k; q = p; } } return [b, q]; };
/** The fewest points that stand for all: at no attitude does the shape reach more than 1 cm below them. Both sides alike. */
function few(pts, tilt) {
  const both = pts.flatMap((p) => [p, [p[0], -p[1], p[2]]]), got = [];
  for (;;) { let worst = 0.01, at = null; for (const [a, r] of tilt) { const [b, q] = deep(both, a, r), k = got.length ? b - deep(got, a, r)[0] : 9; if (k > worst) { worst = k; at = q; } } if (!at) return got.filter((p) => p[1] >= 0).map((p) => p.map((v) => +v.toFixed(3))); const y = Math.abs(at[1]) < 0.02 ? 0 : Math.abs(at[1]); got.push([at[0], y, at[2]]); if (y) got.push([at[0], -y, at[2]]); }
}
const TILT = []; for (let a = -20; a <= 35; a += 1) for (let r = 0; r <= 45; r += 3) TILT.push([a, r]);
const FLAT = TILT.filter(([a, r]) => a >= -10 && a <= 20 && r <= 30);

(async () => {
  const args = process.argv.slice(2), write = args.includes('--write'), names = args.filter((a) => a !== '--write'), list = names.length ? names : write ? READY : [...READY, ...Object.keys(DESIGNS)], got = {};
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}/fly/`, browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const one = async (n) => {
    const p = await (await browser.newContext({ viewport: { width: 800, height: 500 } })).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message));
    try {
      await p.addInitScript(() => { for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {}; });      // the picture is not needed
      await p.goto(base + (DESIGNS[n] ? link(n) : '#aircraft=' + n), { waitUntil: 'domcontentloaded', timeout: 60000 }); await p.waitForFunction(() => window.__plane && window.__sim, null, { timeout: 60000 });
      const s = got[n] = await p.evaluate(survey); if (write) return;
      const T = s.touch, mirror = (l) => l.flatMap((q) => [q, [q[0], -q[1], q[2]]]), stand = [...T.hard, ...T.skids], wheel = s.gear.map((g, i) => [g[0], g[1], g[2]]);
      // attitudes that the wheels allow: there the outside must not be lower than the points
      const compare = (drawn, known, tilt) => { let worst = -9, text = ''; for (const [a, r] of tilt) for (const k of [r, -r]) { const [b, q] = deep(drawn, a, k), d = b - deep(known, a, k)[0]; if (d > worst) { worst = d; text = `${a}° up, ${k}° bank at ${q.map((v) => v.toFixed(2))}`; } } return [worst, text]; };
      const [w1, t1] = compare(s.down, [...stand, ...wheel], TILT); say(w1 < 0.03, `${n}: with the wheels down the drawn outside is at most ${(100 * w1).toFixed(1)} cm below what touches${w1 < 0.03 ? '' : ` (${t1})`}`);
      if (s.retract && n !== 'navion') { const [w2, t2] = compare(s.up, T.belly, FLAT); say(w2 < 0.05, `${n}: with the wheels up at most ${(100 * w2).toFixed(1)} cm${w2 < 0.05 ? '' : ` (${t2})`}`); }
      say(s.loose[0] < 0.1 && s.loose[1] < 0.25, `${n}: 99 % of the drawing is within ${(100 * s.loose[0]).toFixed(0)} cm of the solid boxes, all of it within ${(100 * s.loose[1]).toFixed(0)} cm`);
      // legs of a design and of the Navion follow the ground by themselves; those of a ready aircraft hang free by the way they give at rest
      if (!DESIGNS[n] && n !== 'navion') { const gap = s.low.map((z, i) => (z === null ? 0 : s.gear[i][2] - s.pens[i] - z)); say(gap.every((g) => Math.abs(g) < 0.03), `${n}: the drawn wheels stand on the runway (${gap.map((g) => `${(100 * g).toFixed(1)}`).join(', ')} cm above it)`); }
      if (errors.length) say(false, `${n}: ${errors.slice(0, 2).join(' | ')}`);
    } catch (e) { say(false, `${n}: ${(errors[0] || e.message).slice(0, 300)}`); }
    await p.context().close();
  };
  const queue = [...list]; await Promise.all([1, 2, 3].map(async () => { while (queue.length) await one(queue.shift()); }));
  if (write) {
    const rows = READY.filter((n) => got[n]).map((n) => { const s = got[n]; return `  ${n}: { stand: ${JSON.stringify(few(s.down, TILT))}, belly: ${s.retract && n !== 'navion' ? JSON.stringify(few(s.up, FLAT)) : 'null'}, stroke: ${+s.stroke.toFixed(3)},\n    solid: ${JSON.stringify(s.solid)} },`; });
    fs.writeFileSync(OUT, `// Written by tests/browser/ground.js --write: do not edit by hand.\n// The lowest points of the ready aircraft as they are drawn, in body axes from the centre of gravity (x forward, y right, z down) [m];\n// a point with y > 0 stands for both sides. stand: with the wheels down, without the wheels. belly: with the wheels up, for those that fold.\n// stroke: how far the drawn main wheels move from hanging free to fully pressed in.\n// solid: the aircraft as boxes without its wheels, [middle x, y, z, half the size]; those of the wing stand for both sides.\nexport const OUTSIDE = {\n${rows.join('\n')}\n};\n`);
    console.log(rows.map((r) => r.slice(0, 900)).join('\n'));
  }
  await browser.close(); server.close(); if (!write) console.log(failed ? `${failed} failed` : 'All passed'); process.exit(failed ? 1 : 0);
})();

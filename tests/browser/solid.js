/*
 * Parts that break off are solid. Test lab: the wing of several designs is pulled until it breaks, and in no picture of the fall may
 * the part reach into the rest of the wing, the body, the tail, the wheels, the strut or the floor. Simulator: a wing breaks in
 * flight and an aircraft crashes, and no part may lie inside another one or inside the aircraft. Also: every flying aircraft shows
 * its propeller, and the wheels stand free.
 *   node tests/browser/solid.js [lab|fly|crash]
 */
'use strict';
const { local } = require('./local.js');
const only = process.argv[2]; let failed = 0; const say = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) failed++; };
const DESIGNS = [
  { name: 'four-seat trainer', preset: 'trainer4' }, { name: 'close ribs', preset: 'trainer4', set: { stRibs: 38 } }, { name: 'long narrow wing', preset: 'motorglider' }, { name: 'low wing', preset: 'tourer' },
  { name: 'short, wide wing', preset: 'trainer2', set: { span: 8, area: 15, taper: 1 } }, { name: 'low wing without strut, long', preset: 'trainer4', set: { wingMount: 'low', struts: false, span: 13 } },
];
/** Deepest place where a box of a reaches into one of b [m]. */
const DEEP = `window.__deep = async () => { const S = await import('/fly/js/solid.js?v=' + window.__stamp); return (a, b) => { let d = 0; for (const p of S.placed(a)) for (const q of S.placed(b)) { const o = S.overlap(p, q); if (o) d = Math.max(d, o.d); } return d; }; };`;

async function lab(s, d) {
  const p = await s.page({ viewport: { width: 1080, height: 840 } }), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(60000); await p.addInitScript(DEEP);
  await p.goto(s.base.replace('/fly/', '/') + '?view=lab'); await p.waitForFunction(() => window.WWLab && window.WWHangar && WWHangar.view.craft);
  await p.evaluate((q) => { WWHangar.openFree(); WWApp.set({ ...WW_PRESETS[q.preset], ...q.set }, false); WWHangar.mode('lab'); WWLab.show('wing'); }, d); await p.waitForFunction(() => { const q = WWLab.made.wing?.state; return q && q.res && q.res.down && !q.busy; });
  await p.click('#wing-pull'); await p.waitForFunction(() => WWLab.made.wing.state.broken?.path);
  const r = await p.evaluate(async () => {
    window.__stamp = 'test'; const deep = await __deep(), { path } = WWLab.made.wing.state.broken, { frames, walls, wall, part, floor } = path, out = { wing: 0, strut: 0, low: 0, moved: 0, start: 0 }, S = await import('/fly/js/solid.js?v=test');
    frames.forEach((f, i) => { const a = { x: f.x, q: f.q, boxes: part.boxes }; const w = Math.max(...walls.map((b) => deep(a, b))); if (!i) out.start = w; if (w > out.wing) { out.wing = w; out.when = i; } for (const b of S.placed(a)) out.low = Math.max(out.low, floor - (b.c[1] - [0, 1, 2].reduce((t, k) => t + b.h[k] * Math.abs(b.A[k][1]), 0))); });
    if (wall) out.strut = deep({ x: frames.at(-1).x, q: frames.at(-1).q, boxes: part.boxes }, wall); const a = frames[0], b = frames.at(-1); out.moved = Math.hypot(b.x[0] - a.x[0], b.x[1] - a.x[1], b.x[2] - a.x[2]); out.rest = frames.findIndex((q, i) => q === frames[i + 1]) / 60; out.at = b.x; return out;
  });
  say(r.wing < 0.03, `${d.name}: the part stays outside the aircraft (deepest ${(100 * r.wing).toFixed(1)} cm in picture ${r.when ?? 0}, ${(100 * r.start).toFixed(1)} at the start)`); say(r.low < 0.06, `${d.name}: and above the floor (${(100 * r.low).toFixed(1)} cm below at most)`);
  say(r.strut < 0.03, `${d.name}: it does not lie inside its strut (${(100 * r.strut).toFixed(1)} cm)`); say(r.moved > 0.5 && r.rest > 0, `${d.name}: it has fallen ${r.moved.toFixed(1)} m, to ${r.at.map((v) => v.toFixed(1))}, and lies still after ${r.rest.toFixed(1)} s`);
  // the propeller turns in flight, and the wheels are as wide as tyres and not covered
  const v = await p.evaluate(() => { const c = WWHangar.view.craft; c.prop.userData.spin(0.9, 1); const fast = c.prop.children[3].visible && c.prop.children[3].material.opacity === 1 && !c.prop.children[1].visible; c.prop.userData.spin(0, 0); return { fast, slow: !c.prop.children[3].visible && c.prop.children[1].visible }; });
  say(v.fast && v.slow, `${d.name}: blades at rest, blur when it turns`); say(!errors.length, `${d.name}: ${errors.length} errors ${errors[0] || ''}`); await p.close();
}

const PROPS = { c172p: 1, dr400: 1, dhc6: 2, cub: 1, spitfire: 1, p51d: 1 };
/** A flight in the simulator, 900 m up at V [m/s], with an own design or a ready aircraft. */
async function flying(s, name, own, V) {
  const c = await s.browser.newContext({ viewport: { width: 700, height: 500 } }), p = await c.newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(90000); await p.route('https://**/*', (r) => r.abort()); await p.addInitScript(DEEP);
  await p.addInitScript(() => { localStorage.setItem('ww-seen', '1'); for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {}; });
  if (own) { await p.goto(s.base.replace('/fly/', '/'), { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.WWHangar && document.body.classList.contains('loaded')); await p.evaluate((n) => { WWHangar.openFree(); WWApp.set({ ...WW_PRESETS[n] }, false); document.getElementById('btn-fly').click(); }, name); } else await p.goto(`${s.base}#aircraft=${name}`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__sim?.land?.there && document.body.classList.contains('ready-to-fly')); await p.evaluate(() => { if (__menu.on) document.getElementById('mGo').click(); }); await p.waitForFunction(() => !__menu.on);
  await p.evaluate(async (v) => { window.__stamp = 'test'; const deep = await __deep(), S = __sim, q = S.x; S.setAssisted(false); q[2] = -(S.known(q[0], q[1]) + 900); q.splice(3, 10, v, 0, 2, 0, 0, 0, 1, 0, 0, 0); __input.throttle = 0.7; const D = window.__see = { hull: 0, pair: 0, n: 0, near: 1e9 };
    const look = () => { const w = __wreck, all = [...w.shed, ...w.pieces]; if (all.length) { D.n++; if (w.hull && !w.on) for (const k of w.shed) { const d = deep(k.part, w.hull); D.first ??= d; if (D.n > 6) D.hull = Math.max(D.hull, d); D.near = Math.min(D.near, Math.hypot(...k.part.x.map((v, i) => v - w.hull.x[i]))); D.far = Math.hypot(...k.part.x.map((v, i) => v - w.hull.x[i])); } all.forEach((a, i) => all.forEach((b, j) => { if (j > i) { const d = deep(a.part, b.part); if (d > D.pair) { D.pair = d; D.at = [i, j, D.n]; } } })); } requestAnimationFrame(look); }; look(); }, V);
  return { p, errors, c };
}
async function fly(s, name, own, V, load) {
  const { p, errors, c } = await flying(s, name, own, V), tag = `${name} at ${V} m/s, wing gone at ${load} g`; await p.waitForTimeout(500);
  const disc = await p.evaluate(() => { let n = 0, o = 0; __plane.traverseVisible((q) => { if (q.userData.blur) { n++; o = q.material.opacity; } }); return [n, o]; }); if (own) say(disc[0] === 1 && disc[1] > 0.9, `${name}: the propeller shows as a blur in flight (${disc})`);
  if (PROPS[name]) { const own = await p.evaluate(() => { const n = []; __plane.traverse((q) => { if ('disc' in q.userData) n.push(q.visible); }); return n; }); say(disc[0] === PROPS[name] && disc[1] > 0.9 && own.every((v) => !v), `${name}: ${disc[0]} blurred propellers, and the ${own.length} blades and discs of its file are away`); await c.close(); return; }
  await p.evaluate((g) => { const S = __sim; S.load = g; S.loseWing(1, { flutter: false, eas: 60, what: 'front spar cap' }); }, load); await p.waitForFunction(() => __see.far > 25); const r = await p.evaluate(() => ({ ...__see, shed: __wreck.shed.length, boxes: __wreck.shed[0].part.boxes.length, half: __wreck.shed[0].part.half }));
  say(r.shed === 1 && r.hull < 0.12, `${tag}: it never lies inside the aircraft (deepest ${(100 * r.hull).toFixed(1)} cm, ${(100 * r.first).toFixed(1)} at the break; ${r.n} pictures, half size ${r.half.map((v) => v.toFixed(2))})`); say(!errors.length, `${tag}: ${errors.length} errors ${errors[0] || ''}`); await c.close();
}
async function crash(s, name, own, V, dive) {
  const { p, errors, c } = await flying(s, name, own, V), tag = `${name} at ${V} m/s, ${dive}° down`;
  await p.evaluate(([v, d]) => { const q = __sim.x, b = -d * Math.PI / 360; q[2] = -(__sim.known(q[0], q[1]) + 40); q.splice(3, 10, v, 0, 0, 0, 0, 0, Math.cos(b), 0, Math.sin(b), 0); }, [V, dive]); await p.waitForFunction(() => __wreck.on && __wreck.pieces.length); await p.waitForFunction(() => __wreck.rest || __wreck.t > 45);
  const r = await p.evaluate(() => ({ ...__see, rest: __wreck.rest, t: __wreck.t, pieces: __wreck.pieces.length })); say(r.rest, `${tag}: ${r.pieces} pieces lie still after ${r.t.toFixed(0)} s`); say(r.pair < 0.2, `${tag}: no piece lies inside another (deepest ${(100 * r.pair).toFixed(1)} cm, ${r.at})`); say(!errors.length, `${tag}: ${errors.length} errors ${errors[0] || ''}`); await c.close();
}

(async () => {
  const s = await local(), run = async (list, n) => { for (let i = 0; i < list.length; i += n) await Promise.all(list.slice(i, i + n).map((f) => f().catch((e) => say(false, e.message)))); };
  if (!only || only === 'lab') await run(DESIGNS.map((d) => () => lab(s, d)), 3);
  if (!only || only === 'fly') await run([() => fly(s, 'trainer4', true, 60, 6.4), () => fly(s, 'tourer', true, 70, -4), () => fly(s, 'motorglider', true, 45, 7), () => fly(s, 'f16', false, 200, 9), ...Object.keys(PROPS).map((n) => () => fly(s, n, false, 60))], 2);
  if (!only || only === 'crash') await run([() => crash(s, 'trainer4', true, 55, 25), () => crash(s, 'c172p', false, 60, 40), () => crash(s, 'a320', false, 120, 10)], 2);
  await s.close(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
})();

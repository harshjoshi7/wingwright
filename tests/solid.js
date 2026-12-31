/*
 * Broken parts are solid (fly/js/solid.js, debris.js): boxes fitted to a shape hold all of it, overlap is found in any attitude, and
 * parts thrown at each other or at a wall never end up inside or behind. Without their boxes the same parts do pass through, so
 * the test would notice.   node tests/solid.js
 */
'use strict';
const path = require('path'), { pathToFileURL } = require('url'), at = (f) => pathToFileURL(path.join(__dirname, '..', 'fly', 'js', f)).href;
let failed = 0, passed = 0; const check = (name, ok, got) => { if (ok) passed++; else { failed++; console.log(`FAIL ${name}: ${got}`); } };
let seed = 7; const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + seed / 2147483647 * (b - a); };
(async () => {
  const { boxesOf, overlap, placed, meet } = await import(at('solid.js')), { Part, together } = await import(at('debris.js'));
  // boxes: every point inside, and a swept wing with its strut is not one big box
  const P = []; for (let i = 0; i < 6000; i++) { const s = rnd(0, 5); if (i % 3) P.push(s, 0.1 * s + rnd(-0.1, 0.1), 0.3 * s + rnd(0, 1.4 - 0.1 * s)); else P.push(s / 2, -1 + 0.4 * s / 2 + rnd(-0.03, 0.03), rnd(0, 0.06)); }
  const B = boxesOf(P, 6); let out = 0; for (let i = 0; i < P.length; i += 3) if (!B.some((b) => b.c.every((c, d) => Math.abs(P[i + d] - c) <= b.h[d] + 1e-9))) out++; check('all points lie in the boxes', out === 0, out);
  const room = (l) => l.reduce((t, b) => t + 8 * b.h[0] * b.h[1] * b.h[2], 0); check('the boxes lie close to the shape', B.length <= 6 && room(B) < 0.45 * room(boxesOf(P, 1)), room(B) / room(boxesOf(P, 1)));
  // overlap against a count of points inside both
  const q = () => { const v = [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)], l = Math.hypot(...v); return v.map((k) => k / l); }; let wrong = 0, met = 0;
  for (let n = 0; n < 400; n++) { const [a, b] = [0, 1].map(() => placed({ x: [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)], q: q(), boxes: [{ c: [0, 0, 0], h: [rnd(0.1, 1), rnd(0.1, 1), rnd(0.1, 0.5)] }] })[0]); let both = false; for (let k = 0; k < 600 && !both; k++) { const u = a.h.map((h) => rnd(-h, h)), p = [0, 1, 2].map((i) => a.c[i] + u.reduce((t, v, e) => t + v * a.A[e][i], 0)), d = p.map((v, i) => v - b.c[i]); both = b.A.every((e, i) => Math.abs(e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) < b.h[i]); } const o = overlap(a, b); if (o) met++; if (both && !o) wrong++; }
  check('overlaps are found', wrong === 0 && met > 50 && met < 350, `${wrong} missed, ${met} found`);
  // a wing thrown at a tail and at another part, at speeds as in flight
  const wing = (x, v, w, solid = true) => new Part({ half: [2.5, 0.1, 0.7], x, v, w, q: q(), load: 20, boxes: solid ? [{ c: [0, 0, 0], h: [2.5, 0.1, 0.7] }] : null }), sky = { ground: () => -1e4 }, tail = { fixed: true, x: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0], boxes: [{ c: [0, 0, 0], h: [1.7, 0.1, 0.5] }, { c: [0, 0.8, 0.2], h: [0.08, 0.8, 0.5] }] };
  const deep = (a, b) => { let d = 0; for (const i of placed(a)) for (const j of placed(b)) d = Math.max(d, overlap(i, j)?.d ?? 0); return d; }; let worst = 0, struck = 0, ghost = 0, lost = 0;
  for (let n = 0; n < 60; n++) { const V = rnd(5, 28), from = [rnd(-1, 1), rnd(-0.5, 1), -6], spin = [rnd(-4, 4), rnd(-4, 4), rnd(-4, 4)], p = wing(from, [0, 0, V], spin), g = wing(from, [0, 0, V], spin, false); let hit = false; for (let k = 0; k < 60; k++) { together([{ part: p, field: sky }], 1 / 60, [tail]); const d = deep(p, tail); worst = Math.max(worst, d); if (p.hard > 1) hit = true; together([{ part: g, field: sky }], 1 / 60, [tail]); g.boxes = p.boxes; ghost = Math.max(ghost, deep(g, tail)); g.boxes = null; } if (hit) struck++; if (!Number.isFinite(p.x[0] + p.w[0])) lost++; }
  check('a wing never lies deep in the tail it strikes', worst < 0.13 && struck > 20 && !lost, `${worst.toFixed(3)} m, ${struck} strikes, ${lost} lost`); check('without boxes it would', ghost > 0.3, ghost);
  let two = 0; for (let n = 0; n < 40; n++) { const a = wing([-4, 5, 0], [rnd(2, 12), 0, 0], [rnd(-3, 3), 0, 1]), b = wing([4, 5, rnd(-0.4, 0.4)], [-rnd(2, 12), 0, 0], [0, 1, 0]), floor = { ground: () => 0 }; if (deep(a, b) > 0) continue; for (let k = 0; k < 1200; k++) { together([{ part: a, field: floor }, { part: b, field: floor }], 1 / 60); two = Math.max(two, deep(a, b)); } check('both come to rest', a.still && b.still, `${a.speed} ${b.speed}`); check('apart', deep(a, b) < 0.03, deep(a, b)); }
  check('two parts never lie deep in each other', two < 0.15, two);
  // no push out of nothing: what one body gains the other loses
  const a = wing([0, 0, 0], [3, 0, 0], [0, 0, 0]), b = wing([0, 0.15, 0], [-3, 0, 0], [0, 0, 0]); a.q = [0, 0, 0, 1]; b.q = [0, 0, 0, 1]; a.v[1] = 2; const sum = () => [0, 1, 2].map((i) => a.v[i] * a.m + b.v[i] * b.m), s0 = sum(); meet(a, b); check('impulse is kept', sum().every((v, i) => Math.abs(v - s0[i]) < 1e-6 * a.m), sum()); check('and they part', a.v[1] - b.v[1] < 0.01, a.v[1] - b.v[1]);
  console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();

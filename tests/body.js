/* Source panels of js/body.js against exact solutions: a sphere and a slender spheroid, and the lattice's wash against its own downwash. */
const path = require('path'), J = path.join(__dirname, '../js/'), B = require(J + 'body.js'), L = require(J + 'lattice.js');
let bad = 0, n = 0; const ok = (what, got, want, tol) => { n++; const good = Math.abs(got - want) <= tol; if (!good) bad++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}: ${(+got).toFixed(4)} (${(+want).toFixed(4)} +- ${tol})`); };
const spheroid = (a, ni, nj) => B.create((i, j) => { const t = Math.PI * i / ni, f = 2 * Math.PI * (j % nj) / nj; return [-a * Math.cos(t), Math.sin(t) * Math.cos(f), Math.sin(t) * Math.sin(f)]; }, ni, nj), wind = (b, v) => { const o = new Float64Array(3 * b.panels.length); b.panels.forEach((p, i) => o.set(v, 3 * i)); return o; };
const s = spheroid(1, 24, 24); let e = 0, r = s.solve(wind(s, [1, 0, 0])); s.panels.forEach((p, i) => { const x = p.c[0] / Math.hypot(...p.c); e = Math.max(e, Math.abs(r.speed[i] - 1.5 * Math.sqrt(1 - x * x))); });
ok('Sphere: speed at every panel, largest error', e, 0, 0.01);
ok('Sphere: pressure coefficient at the widest place', 1 - r.speed[12 * 24] ** 2, -1.25, 0.05); ok('Sphere: as much air goes in as comes out', s.panels.reduce((t, p, i) => t + p.A * r.sources[i], 0), 0, 1e-3);
const off = [[0, 1.5, 0], [0, 0, 2], [-1.5, 0, 0]], air = s.at(off, new Float64Array(off.flatMap(() => [1, 0, 0])), r.sources);      // exact: 1 + 1 / 2r^3 beside it, 1 - 1 / r^3 ahead
ok('Air beside the sphere, 1.5 radii out', air[0], 1 + 0.5 / 1.5 ** 3, 0.01); ok('Air above it, 2 radii out', air[3], 1 + 0.5 / 8, 0.01); ok('Air ahead of it, 1.5 radii out', air[6], 1 - 1 / 1.5 ** 3, 0.01);
r = s.solve(wind(s, [0, 0, 1])); ok('Sphere: the same from below', Math.max(...r.speed), 1.5, 0.03);
// prolate spheroid 6 : 1, Lamb's inertia factor k = 0.045 along and 0.918 across; peak speed 1 + k
const q = spheroid(6, 30, 20); r = q.solve(wind(q, [1, 0, 0])); ok('Spheroid 6 : 1, along: peak speed', r.speed[15 * 20], 1.045, 0.01); r = q.solve(wind(q, [0, 0, 1])); ok('Spheroid 6 : 1, across: peak speed at the middle', Math.max(...r.speed.slice(15 * 20, 16 * 20)), 1.918 * Math.cos(Math.PI / 20), 0.01);
// elliptic wing in the far wake: downwash 2 w with w = CL / (pi A)
const wing = { name: 'wing', at: (y) => { const c = Math.max(0.02, Math.sqrt(1 - y * y)); return { x: -0.25 * c, y: 5 * y, z: 0, c, twist: 0 }; }, lo: -1, hi: 1, ns: 40, nc: 2, slope: () => 0 }, lat = L.create([wing], { S: 2 * 5 * Math.PI / 4, b: 10, c: 0.85, x: 0, z: 0 }), a = lat.run({ alpha: 0.05 }), A = 100 / (2 * 5 * Math.PI / 4);
ok('Wash far behind an elliptic wing / 2 CL / (pi A)', -lat.wash([[200, 0, 0]], 0.01)(a.gamma)[2] / (2 * a.CL / (Math.PI * A)), 1, 0.03);
console.log(`\n${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);

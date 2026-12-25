/* The finite-element wing against beam theory, published flutter results and its own design rules. Run: node tests/structure.js */
'use strict';
const path = require('path'), js = (f) => require(path.join(__dirname, '../js', f)), S = js('structure.js'), W = js('physics.js'), P = js('presets.js'), X = js('analysis.js');
let bad = 0; const ok = (name, pass, note) => { if (!pass) bad++; console.log(`${pass ? '  ok ' : 'FAIL '} ${name}${note ? '  ' + note : ''}`); };
const near = (name, got, want, tol, u) => ok(name, Math.abs(got - want) <= tol * Math.abs(want), `${got.toPrecision(4)}, expected ${want.toPrecision(4)} ${u || ''} (within ${tol * 100} %)`);

// 1. Straight box beam, 6 m long, 0.2 m deep, with a load at the tip
const c = 2, L = 6, H = 0.1, t = 1e-3, E = 72.4e9;
const M = S.mesh({ half: L, y0: 0, chord: () => c, xq: () => 0.5, z: () => 0, twist: () => 0, upper: () => 0.05, lower: () => -0.05 }, { mat: 'al2024', cap: 400, skin: 1, web: 1, str: 3, strA: 0.001, rib: 0.3, strut: null, capShape: () => 1 });
const I = (0.70 - 0.08) * c * t * H * H * 2 + 2 * t * Math.hypot(0.08 * c, H) * H * H / 3 + 1.7 * t * (2 * H) ** 3 / 12 + 2.8 * 400e-6 * H * H;
const r = S.solve(M, { air: [{ x: 0.5, y: L, F: 1000 }], n: 0 }, { linear: true }), sh = S.shape(M, r.u), i = M.rods.findIndex((q) => q.kind === 'cap' && q.top && q.bay === 5 && q.f < 0.5);
near('tip deflection, beam theory', sh[sh.length - 1].h, 1000 * L ** 3 / 3 / E / I, 0.03, 'm');
near('spar cap stress, beam theory', r.B[i], -1000 * (L - (M.ys[5] + M.ys[6]) / 2) * H / I, 0.03, 'Pa');
ok('the forces are in balance', Math.abs(r.lift - 1000) < 1e-6);
// Stress and strain carried to the corners of the panels, as the contours show them
{
  const f = S.nodal(M, r), row = M.per + 1, top = 4 * (6 * row + M.m - 1 - M.front), web = 4 * (6 * row + M.per - 1), want = (y) => -1000 * (L - y) * H / I, q = (a, k) => a[k], eq = (k) => S.equal.stress(f.sx[k], f.sy[k], f.t[k]), en = (k) => S.equal.strain(f.ex[k], f.ey[k], f.g[k], M.mat.nu);
  near('contour value in the upper skin at a rib, beam theory', q(f.sx, top), want(M.ys[6]), 0.03, 'Pa'); near('the same value from the next bay', f.sx[top - 4 * row + 1], f.sx[top], 1e-6, 'Pa');
  near('spar web stress at the upper cap, beam theory', f.sx[web + 3], want(M.ys[6]), 0.04, 'Pa'); near('and at the lower cap, in tension', f.sx[web], -want(M.ys[6]), 0.04, 'Pa'); near('spar cap at the same rib', f.rod[2 * M.rods.findIndex((k) => k.bay === 6)], want(M.ys[6]), 0.03, 'Pa');
  near('equivalent strain is equivalent stress over E', en(top) * E, eq(top), 1e-5, 'Pa'); near('one-way tension: both equal the plain values', S.equal.strain(1e-3, -0.33e-3, 0, 0.33), 1e-3, 1e-6);
  let V = 0; for (let k = 0; k < row; k++) { const e = M.quads[6 * row + k], o = 4 * (6 * row + k), [n0, , , n3] = e.n; V += (f.t[o] + f.t[o + 3]) / 2 * e.t * (M.nodes[n3][2] - M.nodes[n0][2]); } near('shear stress round the section adds up to the load', V, 1000, 0.03, 'N');
}
// 2. First bending frequency of the same beam with 30 kg/m
const m = new Float64Array(M.nodes.length); for (let k = 0; k <= M.nb; k++) { const w = 30 * L / M.nb * (k === 0 || k === M.nb ? 0.5 : 1); [M.U(2), M.L(2), M.U(M.m - 1), M.L(M.m - 1)].forEach((j) => { m[M.N(k, j)] += w / 4; }); }
near('first bending frequency, beam theory', S.modes(M, { m }, 3)[0].hz, 1.8751 ** 2 * Math.sqrt(E * I / (30 * L ** 4)) / 2 / Math.PI, 0.03, 'Hz');

// 3. Flutter of the Goland wing (1945), the usual benchmark: 137 m/s, 70.7 rad/s
{
  const Lg = 6.096, b = 0.9144, mg = 35.72, Ia = 8.64, xa = 0.2 * b, EI = 9.77e6, GJ = 0.987e6, n = 80, dy = Lg / n, beta = [1.8751041, 4.6940911, 7.8547574], N = 6, w = [], K = Array.from({ length: N }, () => new Array(N).fill(0)), strips = [];
  const phi = (j, y) => { const B = beta[j] / Lg, s = (Math.sinh(beta[j]) - Math.sin(beta[j])) / (Math.cosh(beta[j]) + Math.cos(beta[j])); return Math.cosh(B * y) - Math.cos(B * y) - s * (Math.sinh(B * y) - Math.sin(B * y)); };
  for (let j = 0; j < 3; j++) w.push(beta[j] ** 2 * Math.sqrt(EI / mg / Lg ** 4)); for (let j = 0; j < 3; j++) w.push((j + 0.5) * Math.PI / Lg * Math.sqrt(GJ / Ia));
  for (let k = 0; k < n; k++) {
    const y = (k + 0.5) * dy, h = [0, 1, 2].map((j) => phi(j, y)).concat([0, 0, 0]), q = [0, 0, 0].concat([0, 1, 2].map((j) => Math.sin((j + 0.5) * Math.PI * y / Lg)));
    for (let a = 0; a < N; a++) for (let d = 0; d < N; d++) K[a][d] += dy * (mg * h[a] * h[d] + Ia * q[a] * q[d] - mg * xa * (h[a] * q[d] + q[a] * h[d]));
    strips.push({ b, dy, e: 1, h: h.map((v, j) => v + q[j] * 0.08 * 2 * b), t: q });
  }
  const f = S.flutter({ w, M: K, strips }, 1.225, 220, 60); near('Goland wing, flutter speed', f.vf, 137.2, 0.02, 'm/s'); near('Goland wing, flutter frequency', f.wf, 70.7, 0.03, 'rad/s');
}

// 4. The presets: strong enough for their own flight envelope, free of flutter to 1.2 times dive speed (CS 23.629)
for (const [key, ac] of Object.entries(P)) {
  const q = W.analyse(ac), lat = X.lattice(ac, q), st = X.structure(ac, q), e = X.corners(q).map((k) => X.loadCase(ac, lat, st, k.V, 1.5 * k.n)), u = Math.min(...e.map((k) => k.res.ultimate)), y = 1.5 * Math.min(...e.map((k) => k.res.yield)), d = X.dynamics(ac, lat, st, 2 * q.vn.vd), b = X.breaking(ac, lat, st, q.vn.va, 1, 5);
  ok(`${key}: carries 1.5 times every limit load`, u >= 1 && y >= 1, `reserve ${u.toFixed(2)} at that load, both wings ${(2 * st.mass.total).toFixed(0)} kg`);
  ok(`${key}: no flutter below 1.2 times dive speed`, !(Math.min(d.vf || 1e9, d.vd || 1e9) < 1.2 * q.vn.vd), d.vf ? `${d.vf.toFixed(0)} m/s, dive speed ${q.vn.vd.toFixed(0)}` : 'none found up to twice dive speed');
  near(`${key}: breaking load agrees with the reserve`, X.loadCase(ac, lat, st, q.vn.va, b.n).res.ultimate, 1, 0.03);
}
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);

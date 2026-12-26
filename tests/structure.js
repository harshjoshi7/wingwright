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

// 4. Wings the designer lays out: any number of spars and ribs, against beam theory for the sections they really have
{
  const box = (o, cant) => S.mesh({ half: L, y0: 0, chord: () => c, xq: () => 0.5, z: () => 0, twist: () => 0, upper: () => 0.05, lower: () => -0.05 }, Object.assign({ mat: 'al2024', cap: 400, skin: 1, web: 1, str: 3, strA: 40, strut: null, capShape: () => 1 }, o));
  // second moment of area of the first bay, counted from the sheets and bars that carry load along the span
  const inertia = (M) => { let I = 0; const at = (k) => M.nodes[k]; M.quads.forEach((q) => { if (q.bay !== 0) return; const a = at(q.n[0]), b = at(q.n[3]); I += q.t * Math.hypot(a[0] - b[0], a[2] - b[2]) * (a[2] ** 2 + a[2] * b[2] + b[2] ** 2) / 3; }); M.rods.forEach((r) => { if (r.bay === 0) I += r.A * at(r.n[0])[2] ** 2; }); return I; };
  for (const [spars, ribs, front, rear] of [[1, 8, 0.3, 0.7], [2, 4, 0.2, 0.6], [3, 7, 0.25, 0.7], [5, 21, 0.15, 0.75]]) {
    const M = box({ spars, ribs, front, rear }), I = inertia(M), r = S.solve(M, { air: [{ x: 0.5, y: L, F: 1000 }], n: 0 }, { linear: true }), sh = S.shape(M, r.u), bay = Math.round(M.nb / 3), k = M.rods.findIndex((q) => q.kind === 'cap' && q.top && q.bay === bay && q.spar === 0), name = `${spars} ${spars > 1 ? 'spars' : 'spar'}, ${ribs} ribs`;
    ok(`${name}: as many as asked for, where they were asked for`, M.spars.length === spars && M.ribs.length === ribs && Math.abs(M.f[M.spars[0]] - front) < 1e-9 && Math.abs(M.f[M.m - 1] - rear) < 1e-9);
    near(`${name}: tip deflection, beam theory`, sh[sh.length - 1].h, 1000 * L ** 3 / 3 / E / I, 0.04, 'm'); near(`${name}: spar cap stress, beam theory`, r.B[k], -1000 * (L - (M.ys[bay] + M.ys[bay + 1]) / 2) * H / I, 0.05, 'Pa');
  }
  // the diaphragms between far ribs weigh nothing and hold the shape only: ribs are weighed once each
  const a = box({ ribs: 4 }), b = box({ ribs: 16 }), wa = S.masses(a).part, wb = S.masses(b).part; near('16 ribs weigh four times as much as 4', wb.ribs / wa.ribs, 4, 1e-9); near('and the skin stays the same', wb.skin, wa.skin, 1e-9, 'kg');
  // Euler: a slender stringer held at half the distance carries four times the stress. Redshaw: a square panel buckles at a factor of 4, a flat one half as long as wide at 6.25
  near('stringers between ribs, Euler', S.column(M.mat, 40e-6, 0.4) / S.column(M.mat, 40e-6, 0.8), 4, 1e-6); near('and in numbers: 0.8 m, pin-jointed at a fixity of 2', S.column(M.mat, 40e-6, 0.8), 2 * Math.PI ** 2 * E * 0.36 * 40e-6 / 0.64, 1e-3, 'Pa');
  const plate = Math.PI ** 2 * E / 12 / (1 - 0.33 ** 2) * (1e-3 / 0.2) ** 2; near('square panel between two ribs, plate theory', S.wrinkle(M.mat, 1e-3, 0.2, 0.2, Infinity), 4 * plate, 0.01, 'Pa'); near('ribs at half the stringer distance', S.wrinkle(M.mat, 1e-3, 0.1, 0.2, Infinity), 6.25 * plate, 0.01, 'Pa');
}

// 5. A real wing with other layouts: the lift asked for is there at any load, and the breaking load is where the reserve is one
{
  const ac = P.trainer4, q = W.analyse(ac), lat = X.lattice(ac, q), lay = (o) => { const w = Object.assign({}, ac, o); return [w, X.structure(w, q)]; };
  const [, base] = lay({}), [, same] = lay({ stRibs: 15 }); ok('15 ribs or 36 cm between them: the same wing', same.M.ribs.length === base.M.ribs.length && Math.abs(same.mass.total - base.mass.total) < 0.02 * base.mass.total, `${(2 * same.mass.total).toFixed(1)} and ${(2 * base.mass.total).toFixed(1)} kg`);
  const c12 = X.loadCase(ac, lat, base, q.vn.va, 12); near('12 g: the wing lifts what was asked for', c12.aero.CL * c12.q * ac.area, 12 * ac.mtow * 9.80665, 0.01, 'N');
  for (const o of [{ stSpars: 1, stRibs: 12 }, { stSpars: 3, stRibs: 9 }, { stRibs: 7 }]) {
    const [w, st] = lay(o), name = `${o.stSpars || 2} ${o.stSpars === 1 ? 'spar' : 'spars'}, ${o.stRibs} ribs`, b = X.breaking(w, lat, st, q.vn.va, 1, 5), first = X.breaking(w, lat, st, q.vn.va, 1, 4, true);
    near(`${name}: breaking load agrees with the reserve`, X.loadCase(w, lat, st, q.vn.va, b.n).res.ultimate, 1, 0.03); ok(`${name}: stringers bow no later than the wing breaks`, first.n <= b.n * 1.02, `${first.n.toFixed(1)} and ${b.n.toFixed(1)} g`);
  }
  const [w1] = lay({}), sized = [...X.layouts(w1, q, [1], [20])].filter(Boolean).pop(), [w2, st2] = lay(sized.set), up = X.breaking(w2, lat, st2, q.vn.va, 1, 6, true).n, need = 1.5 * Math.max(...X.corners(q).map((k) => k.n));
  ok('a wing from the comparison carries what the rules ask for, stringers straight', up > 0.98 * need && st2.M.spars.length === 1 && st2.M.ribs.length === 20, `${up.toFixed(2)} g, asked for ${need.toFixed(2)}, ${(2 * st2.mass.total).toFixed(0)} kg`); near('and weighs what the chart says', st2.mass.total, sized.mass, 2e-3, 'kg');
}

// 6. The presets: strong enough for their own flight envelope, free of flutter to 1.2 times dive speed (CS 23.629)
for (const [key, ac] of Object.entries(P)) {
  const q = W.analyse(ac), lat = X.lattice(ac, q), st = X.structure(ac, q), e = X.corners(q).map((k) => X.loadCase(ac, lat, st, k.V, 1.5 * k.n)), u = Math.min(...e.map((k) => k.res.ultimate)), y = 1.5 * Math.min(...e.map((k) => k.res.yield)), d = X.dynamics(ac, lat, st, 2 * q.vn.vd), b = X.breaking(ac, lat, st, q.vn.va, 1, 5);
  ok(`${key}: carries 1.5 times every limit load`, u >= 1 && y >= 1, `reserve ${u.toFixed(2)} at that load, both wings ${(2 * st.mass.total).toFixed(0)} kg`);
  ok(`${key}: no flutter below 1.2 times dive speed`, !(Math.min(d.vf || 1e9, d.vd || 1e9) < 1.2 * q.vn.vd), d.vf ? `${d.vf.toFixed(0)} m/s, dive speed ${q.vn.vd.toFixed(0)}` : 'none found up to twice dive speed');
  near(`${key}: breaking load agrees with the reserve`, X.loadCase(ac, lat, st, q.vn.va, b.n).res.ultimate, 1, 0.03);
}
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);

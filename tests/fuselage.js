/*
 * Checks of the fuselage structure (js/fuselage.js) against closed solutions: rings, tubes, buckling, pressure, and the
 * rules the loads come from. Then the bodies of the four aircraft. Run: node tests/fuselage.js
 */
'use strict';
const F = require('../js/fuselage.js'), S = require('../js/structure.js'), W = require('../js/physics.js'), P = require('../js/presets.js'), A = require('../js/analysis.js'), L = require('../js/lattice.js');
let bad = 0;
function check(name, got, want, tol, unit) { const e = want ? Math.abs(got / want - 1) : Math.abs(got), ok = e <= tol; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${(+got).toPrecision(5)}${unit ? ' ' + unit : ''}, expected ${(+want).toPrecision(5)} (${want ? (100 * e).toFixed(2) + ' %' : e.toExponential(1)})`); }
function truth(name, ok, note) { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? ': ' + note : ''}`); }
const oval = (a, b) => () => (t) => [a * Math.cos(t), b * Math.sin(t)], al = S.MATERIALS.al2024, max = (v) => v.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

console.log('\n1. Closed rings');
{
  const R = 0.6, n = 120, Q = 1000, C = F.around(oval(R, R)(), n), up = new Float64Array(n), q = new Float64Array(n); up[0] = Q;
  for (let k = 0; k < n; k++) q[k] = Q / (Math.PI * R) * Math.cos(Math.PI / 2 - 2 * Math.PI * (k + 0.5) / n);
  const a = F.ring(C, null, up, q); check('Load at the crown held by the shear of the skin: moment under it / WR (NACA ARR L5H23: 0.239)', Math.abs(a.M[0]) / (Q * R), 3 / (4 * Math.PI), 0.005);
  const f = new Float64Array(n); f[0] = Q; f[n / 2] = -Q; const b = F.ring(C, null, f, null), d = F.sway(C, b.M, 1);
  check('Two opposite loads: moment under a load / WR', Math.abs(b.M[0]) / (Q * R), 1 / Math.PI, 0.005); check('Two opposite loads: moment half way / WR', Math.abs(b.M[n / 4]) / (Q * R), 0.5 - 1 / Math.PI, 0.005);
  check('Two opposite loads: growth in height x EI / WR^3', (d[1] - d[n + 1]) / (Q * R ** 3), Math.PI / 4 - 2 / Math.PI, 0.005); check('Two opposite loads: loss in width x EI / WR^3', (d[3 * n / 2] - d[n / 2]) / (Q * R ** 3), 2 / Math.PI - 0.5, 0.005);
}

/** Straight tube under loads, in the terms of the model. */
const tube = (o) => { const g = F.geometry({ at: o.at || oval(o.R, o.R), n: o.n, frames: o.frames, strong: [{ z: 0, name: 'a', solid: true }, { z: o.L, name: 'b', solid: true }] }); return F.model(g, { mat: al, skin: o.t, strA: o.A || 0, depth: o.h || 0.04, cap: 1e-4 }); };
console.log('\n2. Bending and shear of a tube');
{
  const R = 0.5, t = 0.001, Lt = 4, Q = 20, T = tube({ R, t, n: 0, frames: 9, L: Lt }), mid = { P: [{ z: 0, F: Q / 2 }, { z: Lt / 2, F: -Q }, { z: Lt, F: Q / 2 }] }, r = F.solve(T, mid, { lin: true }), I = Math.PI * R ** 3 * t, s = r.sec[(T.g.bay.length >> 1) - 1][1];
  check('Second moment of the thin tube', s.I, I, 0.005, 'm4'); check('Bending stress in the middle, M R / I', max(s.sig), Q * Lt / 4 * R / I, 0.005, 'Pa'); check('Shear flow at half height, V / (pi R)', max(r.sec[2][0].flow), Q / 2 / (Math.PI * R), 0.01, 'N/m');
  check('Sag in the middle, F L^3 / 48 E I', -r.w[T.g.st.length >> 1], Q * Lt ** 3 / (48 * al.E * I), 0.01, 'm'); check('Loads balance at the far end (moment left over)', r.beam.left[1], 0, 1e-9, 'Nm');
  const n = 16, As = 1e-4, U = tube({ R, t, n, A: As, frames: 9, L: Lt }), u = F.solve(U, mid, { lin: true }).sec[3][0]; check(`With ${n} stringers: I + n A R^2 / 2`, u.I, I + n * As * R * R / 2, 0.005, 'm4');
  const V = 1000, w = F.section(U, U.g.st[3], U.cr[3][0], 0, V, true); let sum = 0; for (let k = 0; k < U.g.NP; k++) { const p = U.g.st[3].p, j = (k + 1) % U.g.NP; sum += w.flow[k] * (p[2 * j + 1] - p[2 * k + 1]); } check('The shear flows add up to the shear', Math.abs(sum), V, 1e-9, 'N');
}
{
  // a cone: part of the shear runs along the slanting sides. Beam theory (Bruhn A15): shear in the skin = V - 2 M tan / D for the thin cone
  const at = (z) => (a) => { const R = 0.6 - 0.1 * z; return [R * Math.cos(a), R * Math.sin(a)]; }, T = tube({ at, L: 4, n: 0, frames: 9, t: 0.001 }), q = T.g.st[20], R = 0.6 - 0.1 * q.z, M = -3000, V = 1000, s = F.section(T, q, T.cr[20][0], M, V, true); check('Cone: shear left for the skin, V + M tan / R', s.shear, V + M * 0.1 / R, 0.01, 'N');
}

console.log('\n3. Buckling');
{
  const R = 0.5, t = 0.0008, T = tube({ R, t, n: 0, frames: 9, L: 4 }), M = 1000, s = F.section(T, T.g.st[5], T.cr[5][0], M, 0), sc = s.wr.reduce((a, b) => Math.min(a, b)) * M * R / (Math.PI * R ** 3 * t);
  check('Plain tube in bending: about half the classical 0.605 E t / R', sc, 0.3025 * al.E * t / R, 0.12, 'Pa');
  const A1 = 40e-6, l = 0.9; check('Stringer between far frames: Euler with end fixity 2', S.column(al, A1, l), 2 * Math.PI ** 2 * al.E * 0.36 * A1 / l ** 2, 0.001, 'Pa');
  const U = tube({ R, t, n: 16, A: 60e-6, frames: 9, L: 4 }), lim = (B) => { let a = 0, b = 1e6; for (let i = 0; i < 40; i++) { const m = (a + b) / 2, s = F.section(B, B.g.st[5], B.cr[5][0], m, 0); if (max(s.sig) < B.column[5]) a = m; else b = m; } return a; }, m = lim(U), s2 = F.section(U, U.g.st[5], U.cr[5][0], m, 0);
  truth('Stiffened tube: skin wrinkles long before the stringers bow', s2.wr.some((v) => v < 0.7), `moment at which a stringer bows ${(m / 1e3).toFixed(1)} kNm, skin at ${(100 * Math.min(...s2.wr)).toFixed(0)} % of it`); truth('Wrinkled skin still carries a part', s2.eta.some((v) => v < 0.95 && v > 0.12));
  // Shanley: a body whose frames have exactly the stiffness asked for is just stable
  const soft = tube({ R, t, n: 16, A: 60e-6, frames: 9, L: 4, h: 0.012 }), r = F.solve(soft, { P: [{ z: 0, F: 5000 }, { z: 2, F: -10000 }, { z: 4, F: 5000 }] }), f = soft.g.frames[4], Mf = 5000 * f.z; check('Frame stiffness asked for (Shanley), M D^2 / (16000 E L)', soft.frame.I / r.rings[4].k, Mf * (2 * R) ** 2 / (16000 * al.E * 0.5), 0.01, 'm4');
}

console.log('\n4. Cabin pressure');
{
  const R = 0.8, t = 0.001, p = 40e3, T = tube({ R, t, n: 0, frames: 5, L: 3 }); T.frame.own = 0; const r = F.solve(T, { P: [], p, zone: [0, 3] }), c = F.nodal(T, r), i = 4 * (T.g.bay.length >> 1) * T.g.NP;
  check('Round tube: hoop stress p R / t', c.sh[i], p * R / t, 0.05, 'Pa'); check('Round tube: lengthwise stress p R / 2t', c.sz[i], p * R / (2 * t), 0.01, 'Pa');
  const O = tube({ at: oval(0.66, 0.6), t, n: 0, frames: 5, L: 3, h: 0.05 }), o = F.solve(O, { P: [], p, zone: [0, 3] }), Lf = 3 / 4; const g = O.g.frames[2]; g.name = null; const M = o.rings[2].M; check('Oval frame: bending moment about p L (a^2 - b^2) / 4', max(M), p * Lf * (0.66 ** 2 - 0.6 ** 2) / 4, 0.06, 'Nm');
  check('Pressure difference between 2,400 m and 11,000 m in the standard atmosphere, and back', F.heightFor(101325 * (1 - 2.25577e-5 * 2400) ** 5.25588 - 22632, 2400), 11000, 0.001, 'm');
}

console.log('\n5. The four aircraft');
const all = Object.keys(P).map((k) => { const ac = P[k], r = W.analyse(ac), lat = A.lattice(ac, r), st = A.structure(ac, r), t1 = F.tailLoad(ac, lat, L.trim, r.vn.va, 1), t2 = F.tailLoad(ac, lat, L.trim, r.vn.va, r.vn.nPos), b = (t2 - t1) / (r.vn.nPos - 1), o = { tail: [t1 - b, b], wing: 2 * st.mass.total }; return { k, ac, r, o, B: F.ofAircraft(ac, r, o) }; });
all.forEach(({ k, ac, r, o, B }) => {
  const C = B.cargo, on = C.list.reduce((a, i) => a + i.m, 0) + B.mass.total + C.off; check(`${k}: masses on the body and the wing add up to the take-off mass`, on, r.model.wb.to.m, 1e-6, 'kg');
  const pay = ['front', 'rear', 'bag'].reduce((a, q) => { const i = r.model.wb.items.find((x) => x.k === q); return a + (i ? i.m : 0); }, 0); truth(`${k}: cabin, systems and doors have a sensible mass`, C.list.find((i) => /Cabin/.test(i.name)).m > 0.1 * ac.massEmpty, `${C.list.find((i) => /Cabin/.test(i.name)).m.toFixed(0)} kg of ${ac.massEmpty} kg empty, payload ${pay.toFixed(0)} kg`);
  for (const m of Object.keys(F.MOMENTS)) { const q = F.load(B, 'pull', 1, m); check(`${k}: at 1 g wing and tail carry the weight of the body, ${F.MOMENTS[m]}`, q.spars.a + q.spars.b + q.tail, (on - C.off) * 9.80665, 1e-6, 'N'); }
  for (const c of F.cases(B)) for (const m of c === 'pull' ? Object.keys(F.MOMENTS) : [undefined]) { const s = F.run(B, c, F.required(B, c).limit, m), big = max(s.beam.M); truth(`${k}: ${c} ${m || ''} loads close`, Math.abs(s.beam.left[0]) < 1e-6 * B.W && Math.abs(s.beam.left[1]) < 1e-6 * big, `largest moment ${(big / 1e3).toFixed(1)} kNm`); }
  truth(`${k}: carries 1.5 times the loads in service`, F.holds(B), F.cases(B).map((c) => `${c} ${F.breaking(B, c).x.toFixed(2)} of ${F.required(B, c).ultimate.toFixed(2)}`).join(', '));
  const est = F.statistic(ac, r, B); truth(`${k}: weight near Raymer's statistics for the whole fuselage`, B.mass.total > 0.45 * est && B.mass.total < 1.3 * est, `${B.mass.total.toFixed(0)} kg against ${est.toFixed(0)} kg`);
});
{
  const { ac, r, o, B } = all[0]; check('Skyhawk class: sink rate of the rules, 4.4 (W/S)^(1/4) ft/s', B.gear.v, 4.4 * (B.W / 4.44822 / (ac.area / 0.09290304)) ** 0.25 * 0.3048, 0.002, 'm/s'); check('Sink rate from gear load and back', F.sinkRate(B.gear, F.gearLoad(B.gear, 3)), 3, 1e-9, 'm/s');
  check('Pitch acceleration, 39 n (n - 1.5) / V', B.pitch, 39 * r.vn.nPos * (r.vn.nPos - 1.5) / (r.vn.va / 0.514444), 1e-9, 'rad/s2');
  const run = (set) => { const it = F.size(Object.assign({}, ac, set), r, o); let s; do s = it.next(); while (!s.done); return s.value; }, a = run({}), b = run({ bdPress: 23 }), S1 = F.ofAircraft(Object.assign({}, ac, a.set), r, o);
  truth('Sized body holds and is lighter', F.holds(S1) && a.mass < B.mass.total, `${a.mass.toFixed(1)} kg against ${B.mass.total.toFixed(1)} kg`); truth('A pressure cabin in this oval body costs a lot of weight', b.mass > 1.5 * a.mass, `${b.mass.toFixed(1)} kg against ${a.mass.toFixed(1)} kg`);
  const less = F.ofAircraft(Object.assign({}, ac, a.set, { bdStrA: a.set.bdStrA - 2 }), r, o); truth('Smaller stringers than the sized ones do not hold', !F.holds(less));
}
console.log(bad ? `\n${bad} checks failed` : '\nAll fuselage checks passed'); process.exit(bad ? 1 : 0);

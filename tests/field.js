/* Air round an airfoil in real units: js/field.js against the isentropic table, boundary-layer integrals, momentum and measured ideas. */
const fs = require('fs'), path = require('path'), J = path.join(__dirname, '../js/'), W = require(J + 'physics.js'), AF = require(J + 'airfoil.js'), F2 = require(J + 'flow2d.js'), F = require(J + 'field.js');
let bad = 0, n = 0; const ok = (what, got, want, tol) => { n++; const good = Math.abs(got - want) <= tol; if (!good) bad++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}: ${(+got).toPrecision(5)} (${(+want).toPrecision(5)} +- ${tol})`); }, yes = (what, v) => { n++; if (!v) bad++; console.log(`${v ? 'ok  ' : 'FAIL'} ${what}`); };
const buf = fs.readFileSync(J + 'airfoil-net.bin'), net = AF.unpack(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));

// isentropic flow, NACA Report 1135 table I
[[0.3, 0.9395, 0.9823], [0.5, 0.843, 0.9524], [0.8, 0.656, 0.8865]].forEach(([M, p, T]) => { const s = W.isa(5000), A = F.air(W, 5000, M * s.a); ok(`p / p0 at Mach ${M}`, A.p / A.p0, p, 1e-4); ok(`T / T0 at Mach ${M}`, A.T / A.T0, T, 1e-4); });
// standard atmosphere at 8,000 ft (ICAO Doc 7488): 752.6 hPa, -0.85 degrees C
{ const A = F.air(W, 2438.4, 60); ok('Outside pressure at 8,000 ft, hPa', A.p / 100, 752.62, 0.05); ok('Outside temperature at 8,000 ft, degrees C', A.T - 273.15, -0.85, 0.01); }
// undisturbed air reads as itself, the stagnation point as p0 and T0
{ const A = F.air(W, 3000, 150), a = F.state(A, 0, 1), b = F.state(A, 1, 1), c = F.state(A, -1, 0); ok('Free stream speed', a.V, 150, 1e-6); ok('Free stream temperature', a.T, A.T, 1e-9); ok('Stagnation pressure / p0', b.p / A.p0, 1, 0.001); ok('Stagnation temperature / T0', b.T / A.T0, 1, 0.0005); yes('Wall in fast air is warmer than that air and colder than T0', c.T > F.state(A, -1, 1).T && c.T < A.T0 && c.V === 0); }
// slow air: dp = q cp, and Bernoulli
{ const A = F.air(W, 0, 30), s = F.state(A, -1.2, 1); ok('Slow air: pressure from Bernoulli, Pa', s.p - A.p, -1.2 * A.q, 0.02 * A.q); ok('Slow air: speed ratio', s.V / 30, Math.sqrt(2.2), 0.005); }
// boundary layer: the profile gives back the thicknesses it was made from
[[0.002, 1.4], [0.01, 2.2], [0.004, 3]].forEach(([th, H]) => { const L = F.layer(th, H); let a = 0, b = 0; const N = 20000; for (let i = 0; i < N; i++) { const u = Math.pow((i + 0.5) / N, L.e); a += (1 - u) * L.d / N; b += u * (1 - u) * L.d / N; } ok(`Layer H ${H}: displacement thickness`, a / (th * H), 1, 0.002); ok(`Layer H ${H}: momentum thickness`, b / th, 1, 0.002); });

const k = AF.naca('2412'), fl = F2.create(AF, k, { n: 46 });
[[2438.4, 61.2, 2], [2438.4, 61.2, 12], [6000, 110, 4]].forEach(([h, V, al]) => {
  const A = F.air(W, h, V), op = AF.evaluate(net, k, al, A.rho * V * 1.5 / A.mu, { mach: A.M, bl: true, xtrU: 0.05, xtrL: 0.05 }), sol = fl.solve({ alpha: al, bl: op, cl: op.cl * Math.sqrt(1 - A.M ** 2) }), S = F.section(AF, k, fl, sol, op, al), tag = `NACA 2412, ${al} deg, Mach ${A.M.toFixed(2)}`;
  let L = 0; fl.panels.forEach((p, i) => { const s = F.state(A, sol.cp[i], 1); L -= (s.p - A.p) * (p.ny * Math.cos(al * Math.PI / 180) - p.nx * Math.sin(al * Math.PI / 180)) * p.L; }); ok(`${tag}: lift from the surface pressures / lift coefficient`, L / A.q / op.cl, 1, 0.05);
  // momentum lost in the wake two chords behind is the drag
  const w = S.dent(2); let m = 0; for (let y = -1; y < 1; y += 5e-4) { const u = 1 - w.A * Math.exp(-0.5 * ((y - w.mid) / w.s) ** 2); m += u * (1 - u) * 5e-4; } ok(`${tag}: momentum lost in the wake / drag`, 2 * m / op.cd, 1, 0.02);
  // close to the surface the field runs into the surface pressure
  let e = 0; [0.05, 0.2, 0.5, 0.8].forEach((x) => { const i = fl.panels.findIndex((p, j) => p.ny > 0 && fl.panels[j + 1] && fl.panels[j + 1].cx < x), p = fl.panels[i], o = {}; S.at(p.cx + p.nx * 2e-3, p.cy + p.ny * 2e-3, o); e = Math.max(e, Math.abs(o.cp - sol.cp[i])); }); yes(`${tag}: field meets the surface pressure (${e.toFixed(3)})`, e < 0.08);
  // and does not jump on the way out
  let j = 0; const p = fl.panels[30], o = {}; let last = null; for (let d = 0.0005; d < 0.12; d += 0.0005) { S.at(p.cx + p.nx * d, p.cy + p.ny * d, o); if (last != null) j = Math.max(j, Math.abs(o.cp - last)); last = o.cp; } yes(`${tag}: no jump away from the surface (${j.toFixed(3)})`, j < 0.05 * Math.max(1, -Math.min(...sol.cp)));
});
// same section, same true airspeed, twice as high: pressure differences fall with the density
{ const at = (h) => { const A = F.air(W, h, 60), s = F.state(A, -1, 1); return [(A.p - s.p) / A.rho, A.T - s.T]; }, a = at(0), b = at(6000); ok('Suction per air density is the same at 6,000 m', b[0] / a[0], 1, 0.01); ok('Cooling is the same at 6,000 m', b[1] / a[1], 1, 0.01); }
// extreme suction, where the compressibility rule breaks down: still suction, never the stagnation pressure
{ const A = F.air(W, 8000, 113.2), p = [-2, -5, -8, -12, -20, -40].map((cp) => F.state(A, cp, 1)); yes('Extreme suction: pressure only falls', p.every((s, i) => s.p < A.p && (!i || s.p <= p[i - 1].p + 1e-9))); yes('Extreme suction: the coefficient fits the pressure', p.every((s) => Math.abs(A.p + A.q * s.cp - s.p) < 1)); }
yes('Round steps', F.step(0, 100, 10) === 10 && F.step(700, 780, 14) === 10 && F.step(0, 0.23, 10) === 0.025);
console.log(`\n${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);

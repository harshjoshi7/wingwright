/* The panel model of the whole aircraft against textbook wings and published Cessna 172 values. Run: node tests/lattice.js */
'use strict';
const fs = require('fs'), path = require('path'), js = (f) => require(path.join(__dirname, '../js', f)), D = Math.PI / 180;
const L = js('lattice.js'), W = js('physics.js'), A = js('airfoil.js'), P = js('presets.js'), X = js('analysis.js');
let bad = 0; const ok = (name, pass, note) => { if (!pass) bad++; console.log(`${pass ? '  ok ' : 'FAIL '} ${name}${note ? '  ' + note : ''}`); };
const near = (name, got, want, tol) => ok(name, Math.abs(got - want) <= tol * Math.abs(want), `${got.toFixed(3)}, expected ${want} (within ${tol * 100} %)`);
const wing = (at, ref, ns, nc, more) => L.create([Object.assign({ name: 'wing', lo: -1, hi: 1, ns, nc, slope: () => 0, at }, more)], Object.assign({ c: 1, x: 0, z: 0 }, ref));

// 1. Swept wing, 45 degrees, aspect ratio 5: Bertin and Smith's worked vortex-lattice example, 4 panels a side
near('swept wing, lift slope', wing((e) => ({ x: Math.abs(e) * 2.5, y: e * 2.5, z: 0, c: 1, twist: 0 }), { S: 5, b: 5 }, 8, 1, { even: true }).run({ alpha: D }).CL / Math.sin(D), 3.443, 0.002);
// 2. Elliptic wing: least possible induced drag. A very long wing: two-dimensional lift
const el = wing((e) => { const c = Math.max(1e-3, Math.sqrt(1 - e * e)); return { x: -0.25 * c, y: e * 4, z: 0, c, twist: 0 }; }, { S: Math.PI * 2, b: 8 }, 60, 6).run({ alpha: 4 * D });
near('elliptic wing, span efficiency', el.CL ** 2 / (Math.PI * 64 / (Math.PI * 2) * el.CDi), 1, 0.01);
near('very long wing, lift slope', wing((e) => ({ x: 0, y: e * 100, z: 0, c: 1, twist: 0 }), { S: 200, b: 200 }, 40, 6).run({ alpha: 4 * D }).CL / Math.sin(4 * D), 2 * Math.PI, 0.03);

// 3. Cessna 172 at cruise against the values used by the UIUC flight-dynamics model (Scott and Selig, after Roskam)
const ac = P.trainer4, r = W.analyse(ac), lat = X.lattice(ac, r), d = L.derivatives(lat, L.trim(lat, r.cruise.CL));
const UIUC = { CLa: [5.143, 0.05], Cma: [-0.89, 0.15], Cmq: [-12.4, 0.1], CLde: [0.43, 0.05], Cmde: [-1.28, 0.08], Cnb: [0.065, 0.12], Clb: [-0.089, 0.2], Clp: [-0.47, 0.1], Cnr: [-0.099, 0.15], Clr: [0.096, 0.25], Cndr: [0.0657, 0.12] };
Object.entries(UIUC).forEach(([k, [v, tol]]) => near(`Cessna 172 ${k}`, Math.sign(v) * Math.abs(d[k]), v, tol));
ok('signs', d.CLa > 0 && d.Cma < 0 && d.Cnb > 0 && d.Clb < 0 && d.Clp < 0 && d.Cnr < 0 && d.Cmde < 0 && d.Clda > 0);

// 4. Every preset: trims at cruise, and stalls near the lift the bench uses
const raw = fs.readFileSync(path.join(__dirname, '../js/airfoil-net.bin')), net = A.unpack(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
for (const [key, a] of Object.entries(P)) {
  const q = W.analyse(a), l = X.lattice(a, q), t = l.run(L.trim(l, q.cruise.CL)), Vs = q.envSL.vs, sec = L.sections(l, A, net, X.sectionOf(a), Vs * 1.1, 1.461e-5, { hTc: a.hTc, vTc: a.vTc, clmaxFactor: A.CLMAX_FACTOR });
  let start = null, best = 0; for (let al = 0; al <= 20; al += 2) { start = l.runViscous({ alpha: al * D, trim: true }, sec, start); best = Math.max(best, start.CL); }
  ok(`${key}: trimmed at cruise`, Math.abs(t.CL - q.cruise.CL) < 1e-6); near(`${key}: largest trimmed lift, against the bench`, best, +q.model.CLmaxTrim.toFixed(3), 0.1);
}
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);

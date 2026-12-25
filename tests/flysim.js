/* Checks the "Fly this design" record (js/flysim.js): node tests/flysim.js (exit code 1 on failure).
 * How the designs then fly is tested in the simulator's repository, tests/js/check_design.mjs. */
const path = require('path');
const js = (f) => require(path.join(__dirname, '..', 'js', f));
const W = js('physics.js'), P = js('presets.js'), F = js('flysim.js'), X = js('analysis.js');
let pass = 0, fail = 0;
const ok = (c, n, d) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${d ? ` (${d})` : ''}`); };
const near = (n, got, want, tol) => ok(Math.abs(got - want) <= tol * Math.abs(want), n, `${got.toPrecision(5)} vs ${want.toPrecision(5)}`);
for (const k of Object.keys(P)) {
  const ac = P[k], r = W.analyse(ac), d = F.record(W, ac, r, { c172: P.trainer4, name: ac.name, link: '#p=' + k, analysis: X.forFlight(ac, r) }), a = d.aero, cr = r.cruise;
  const al = cr.alphaRoot - ac.incidenceDeg * Math.PI / 180, de = cr.elevDeg * Math.PI / 180;
  near(`${k}: lift coefficient at the cruise trim`, a.CL0 + a.CLa * al + a.CLde * de, cr.CL, 1e-4);
  ok(Math.abs(a.Cm0 + a.Cma * al + a.Cmde * de) < 1e-5, `${k}: pitching moment is zero at the cruise trim`);
  near(`${k}: fitted drag at cruise`, a.CDp + a.K * cr.CL * cr.CL, cr.CD, 0.03);
  const T = d.thrust.T[0], i = d.thrust.V.indexOf(40), p = W.levelPoint(r.model, 0, 40);
  near(`${k}: full-throttle thrust at 40 m/s`, T[i], p.Pavail / 40, 1e-4);
  ok(a.Clda < 0 && a.Cndr < 0 && a.CYdr > 0 && a.Cmde < 0 && a.Clp < 0, `${k}: signs follow the simulator (+da rolls left, +dr yaws left)`);
  const u = F.link(d), back = JSON.parse(Buffer.from(u.split('#design=')[1], 'base64url').toString('utf8'));
  ok(JSON.stringify(back) === JSON.stringify(d) && u.length < 4000, `${k}: the link carries the whole record`, `${u.length} characters`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/* Control surfaces: hinge moments against thin-airfoil theory, the C172 calibration, and what a bigger surface must do. Run: node tests/surfaces.js */
'use strict';
const path = require('path'), js = (f) => require(path.join(__dirname, '../js', f)), W = js('physics.js'), P = js('presets.js'), X = js('analysis.js'), F = js('flysim.js'), L = js('lattice.js');
let bad = 0; const ok = (name, pass, note) => { if (!pass) bad++; console.log(`${pass ? '  ok ' : 'FAIL '} ${name}${note ? '  ' + note : ''}`); };
const near = (name, got, want, tol) => ok(name, Math.abs(got - want) <= tol * Math.abs(want), `${got.toPrecision(4)}, expected ${want.toPrecision(4)} (within ${tol * 100} %)`);
const base = P.trainer4, run = (o) => W.analyse(Object.assign({}, base, o)), r0 = run({}), c0 = r0.ctl;

// 1. Hinge moments. A flap as deep as the airfoil is the airfoil itself: lift 2 pi alpha at the quarter chord about the leading edge
near('hinge moment of an all-moving surface, dCh/dalpha', W.hingeMoment(0.9999).a, -Math.PI / 2, 0.01); near('and dCh/ddelta', W.hingeMoment(0.9999).d, -Math.PI / 2, 0.01);
{ // a small flap: closed form of the alpha part, 4 int (x - xh) sqrt((1 - x) / x) dx / E^2
  const E = 0.3, xh = 0.7, n = 200000; let I = 0; for (let i = 0; i < n; i++) { const x = xh + E * (i + 0.5) / n; I += 4 * (x - xh) * Math.sqrt((1 - x) / x) * E / n; } near('hinge moment due to angle of attack, 30 % flap', W.hingeMoment(E).a, -I / E / E, 1e-3); }

// 2. Calibration and defaults
near('aileron power of the C172S, UIUC model', c0.Clda, 0.178, 1e-5);
{ const bare = Object.assign({}, base); Object.keys(W.SURFACES).forEach((k) => delete bare[k]); const b = W.analyse(bare); ok('a design without control-surface inputs flies as before', ['rate', 't60', 'pull', 'free', 'wind'].every((k) => Math.abs(b.ctl[k] - c0[k]) < 1e-12) && b.field.takeoff.total === r0.field.takeoff.total); }
ok('stick fixed, the elevator size does not move the neutral point', run({ elevChord: 0.55 }).model.stab.SM === r0.model.stab.SM);
ok('stock aircraft meet CS 23.157 and 23.233 and can hold the stall', Object.values(P).every((p) => { const c = W.analyse(p).ctl; return c.t60 < 4 && c.wind > c.windMin && c.pullSpare > 0 && c.free > 0; }));

// 3. Bigger does more
const up = (name, o, f, sign) => { const v = f(run(o)), v0 = f(r0); ok(name, sign * (v - v0) > 0, `${v0.toPrecision(3)} to ${v.toPrecision(3)}`); };
up('deeper ailerons roll faster', { ailChord: 0.35 }, (r) => r.ctl.rate, 1); up('longer ailerons roll faster', { ailIn: 0.4 }, (r) => r.ctl.rate, 1); up('and leave less flap, so a longer take-off', { ailIn: 0.4 }, (r) => r.field.takeoff.total, 1);
up('a bigger elevator needs less travel at the stall', { elevChord: 0.55 }, (r) => r.ctl.pull, -1); up('and is less stable with the stick let go', { elevChord: 0.55 }, (r) => r.ctl.free, -1);
up('a smaller rudder holds less crosswind', { rudChord: 0.2 }, (r) => r.ctl.wind, -1);
ok('too little elevator is flagged', run({ elevMax: 12 }).warnings.some((w) => /^Elevator too small/.test(w.text))); ok('tiny ailerons are flagged', run({ ailChord: 0.1, ailIn: 0.85, ailMax: 8 }).warnings.some((w) => /^Slow in roll/.test(w.text)));

// 4. The panel model and the flight record see the same sizes
{ const der = (o) => { const ac = Object.assign({}, base, o), r = W.analyse(ac), lat = X.lattice(ac, r); return L.derivatives(lat, L.trim(lat, r.cruise.CL)); }, d0 = der({}), d1 = der({ ailIn: 0.4, elevChord: 0.55, rudChord: 0.25 });
  ok('panel model: aileron, elevator and rudder power follow the sizes', Math.abs(d1.Clda) > 1.1 * Math.abs(d0.Clda) && Math.abs(d1.Cmde) > 1.05 * Math.abs(d0.Cmde) && Math.abs(d1.Cndr) < 0.95 * Math.abs(d0.Cndr), `${d0.Clda.toFixed(3)} to ${d1.Clda.toFixed(3)}, ${d0.Cmde.toFixed(2)} to ${d1.Cmde.toFixed(2)}, ${d0.Cndr.toFixed(3)} to ${d1.Cndr.toFixed(3)}`); }
{ const ac = Object.assign({}, base, { ailMax: 12, elevMax: 25, rudMax: 22, ailChord: 0.2 }), rec = F.record(W, ac, W.analyse(ac), {}); ok('flight record carries sizes and travel', rec.limits.da === 12 && rec.limits.de === 25 && rec.limits.dr === 22 && rec.geom.surf[2] === 0.2 && rec.predict.helix > 0); }
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);

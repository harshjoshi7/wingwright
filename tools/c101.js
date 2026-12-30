/*
 * Flight model of the CASA C-101EB jet trainer for the simulator: writes fly/aircraft/c101.json, in the format of js/flysim.js.
 * Run: node tools/c101.js
 *
 * Published (flugzeuginfo.net, C-101EB): span 10.60 m, wing area 20.0 m2, length 12.25 m, height 4.25 m, thrust 15.6 kN, 370 kt,
 * ceiling 12,500 m. Published for the C-101CC, which has the same wing (Wikipedia): stall 99 kt flaps up and 89 kt flaps down,
 * unstick speed 115 kt, +7.5/-3.9 g at 4,500 kg, never-exceed speed 450 kt.
 * Measured on the 3D model of OpenC101: taper, dihedral, position of wing and wheels, size of tailplane and fin.
 * Calculated here: stability and control from the panel model (js/lattice.js), the wing structure that carries the published
 * load factors (js/structure.js), and from it bending and flutter.
 * Assumed: NACA 2415 in place of the wing's own 15 % section, centre of gravity 12 % of the mean chord ahead of the neutral
 * point, radii of gyration, how thrust falls with speed and height, drag rise near Mach 0.76. Parasite drag is what makes the
 * published top speed come out at sea level with that thrust.
 */
'use strict';
const fs = require('fs'), path = require('path'), js = (f) => require(path.join(__dirname, '../js', f));
const W = js('physics.js'), P = js('presets.js'), A = js('analysis.js'), L = js('lattice.js'), G0 = 9.80665, KT = 0.514444, D2R = Math.PI / 180;
const m = 4500, S = 20, b = 10.6, T0 = 15600, NOSE = 6.45;                         // NOSE: from the model's origin to the tip of its nose
const at = (cg) => Object.assign({}, P.tourer, {
  wingMount: 'low', struts: false, span: b, area: S, taper: 0.6, washoutDeg: -2, incidenceDeg: 1, naca: '2415', foil: '', clmax: 1.6, dihedralDeg: 5,
  xWing: NOSE - 0.32, fusLength: 12.25, fusWidth: 1.1, hArea: 4.24, hSpan: 4.12, hArm: 4.34, tailIncDeg: -1,
  vArea: 2.46 * 4.84 / 4.34, vHeight: 1.68,                                                // the fin stands 0.5 m behind the tailplane: same moment at the tailplane's arm
  massEmpty: 3500, massFront: 100, massRear: 100, massBag: 0, massFuel: 800, fuelCap: 1800, massReserve: 200, mtow: m, xEmpty: cg, xFront: cg, xRear: cg, xBag: cg, xFuel: cg,
  powerSL: 1.5e6, propDiam: 2.6, propPitch: 4.5, propRpm: 1900, altitude: 3000, cruiseTAS: 154,       // the propeller only lets the bench find a cruise point; nothing of it is used
  stMat: 'al2024', stSkin: 1.2, stWeb: 1.2, stCap: 800, stStr: 6, stStrA: 80, stRib: 0.4,
});
const q = 0.5 * 1.225, W0 = m * G0, CL = W0 / (0.5 * W.isa(3000).rho * 154 ** 2 * S);
// neutral point, then the centre of gravity ahead of it
let ac = at(6.1), r = W.analyse(ac), lat = A.lattice(ac, r), d = L.derivatives(lat, L.trim(lat, CL)); const c = r.model.geom.mac, cg = d.xnp - 0.12 * c;
ac = at(cg); r = W.analyse(ac); lat = A.lattice(ac, r); d = L.derivatives(lat, L.trim(lat, CL));
const lift = (kt) => W0 / (q * (kt * KT) ** 2 * S), CLmax = lift(99), dCL = lift(89) - CLmax;

// turbofan, bypass ratio about 2.8: falls with Mach number and with density to the power 0.7
const thrust = (V, h) => { const a = W.isa(h), M = V / a.a; return T0 * Math.pow(a.rho / 1.225, 0.7) * (M < 0.4 ? 1 - 0.71 * M : Math.max(0.4, 0.836 - 0.3 * M)); };
const K = 1 / (Math.PI * b * b / S * 0.8), MCR = 0.76 - Math.cbrt(0.1 / 80), wave = (M) => 20 * Math.max(0, M - MCR) ** 4, vTop = 370 * KT;
const CDp = thrust(vTop, 0) / (q * vTop ** 2 * S) - K * (W0 / (q * vTop ** 2 * S)) ** 2;
const drag = (V, h) => { const a = W.isa(h), Q = 0.5 * a.rho * V * V * S, cl = W0 / Q; return Q * (CDp + K * cl * cl + wave(V / a.a)); };
const H = [0, 1500, 3000, 4500, 6000, 7500, 9000, 10500, 12000], V = []; for (let v = 0; v <= 300; v += 20) V.push(v);
const best = H.map((h) => { let roc = -99, vy = null, vmax = null; const vs = Math.sqrt(2 * W0 / (W.isa(h).rho * S * CLmax)); for (let v = 1.1 * vs; v < 300; v += 0.25) { const e = (thrust(v, h) - drag(v, h)) * v / W0; if (e > roc) { roc = e; vy = v; } if (e >= 0) vmax = v; } return { roc, vy, vmax }; });
// take-off roll with the flaps up, lift-off at the published unstick speed
const roll = (h) => { const rho = W.isa(h).rho, vL = 115 * KT * Math.sqrt(1.225 / rho); let v = 0, x = 0; while (v < vL) { const Q = 0.5 * rho * v * v * S, a = (thrust(v, h) - Q * (CDp + K * 0.01) - 0.03 * Math.max(0, W0 - Q * 0.1)) / m; v += a * 0.02; x += v * 0.02; } return x; };

// the wing that carries +7.5/-3.9 g with the usual factor of 1.5, no gust case above that
const va = 99 * KT * Math.sqrt(7.5), vn = { va, vc: 350 * KT, vd: 450 * KT, nPos: 7.5, nNeg: -3.9, gust: { vc: { up: 5, down: -3 } } }, rs = Object.assign({}, r, { vn });
let step, it = A.size(ac, rs); do step = it.next(); while (!step.done); if (!step.value) throw new Error('no wing found');
ac = Object.assign({}, ac, step.value.set); const X = A.forFlight(ac, rs, { lat });

const [Ix, Iy] = [m * (b * 0.22 / 2) ** 2, m * (12.25 * 0.30 / 2) ** 2], rig = js('flysim.js').record(W, P.trainer4, W.analyse(P.trainer4), { name: '', link: '', c172: P.trainer4 }).aero.Clda / (-L.derivatives(A.lattice(P.trainer4, W.analyse(P.trainer4)), {}).Clda);
const alpha0 = L.trim(lat, CL).alpha, Clda = -Math.abs(d.Clda) * rig, x = cg - NOSE;             // rig: how much the bench's aileron estimate stays below the panel model
const out = {
  v: 1, name: 'CASA C-101EB Aviojet', link: '', jet: true, model: 'c101', m, Ix, Iy, Iz: 0.97 * (Ix + Iy), S, b, c,
  aero: { CL0: CL - d.CLa * alpha0, CLa: d.CLa, CLq: d.CLq, CLadot: 0.3 * d.CLq, CLde: d.CLde, CDp, K, Mcr: MCR, Cm0: -d.Cma * alpha0, Cma: d.Cma, Cmq: d.Cmq, Cmadot: 0.4 * d.Cmq, Cmde: d.Cmde,
    CYb: d.CYb, CYp: d.CYp, CYr: d.CYr, CYdr: X.controls.CYdr, Clb: d.Clb, Clp: d.Clp, Clr: d.Clr, Clda, Cldr: X.controls.Cldr, Cnb: d.Cnb, Cnp: d.Cnp, Cnr: d.Cnr, Cnda: Clda * X.controls.yawPerRoll, Cndr: X.controls.Cndr },
  CLmax, flaps: { dCL, cdTO: 0.02, cdL: 0.07 }, thrust: { h: H, V, T: H.map((h) => V.map((v) => thrust(v, h))) }, limits: { de: 20, da: 20, dr: 20 }, spool: 1.4, brake: 0.045,
  gear: { nose: [x + 4.62, 1.61], main: [x - 0.25, 1.59, 1.645], retract: true }      /* the wheels as drawn, 1.57 m below the centre of gravity, plus what the struts give at rest */,
  geom: { xNose: cg, L: 12.25, w: 1.1, high: false, struts: false, xWing: cg - ac.xWing, taper: 0.6, dihedral: 5, inc: 1, xTail: cg - ac.xWing - ac.hArm, hArea: ac.hArea, hSpan: ac.hSpan, vArea: 2.46, vHeight: 1.68, propD: 1 },
  cruise: { h: 7620, V: 300 * KT, a: null },
  predict: { h: H, roc: best.map((e) => e.roc), vy: best.map((e) => e.vy), vmax: best.map((e) => e.vmax), vsEAS: 99 * KT, toRoll: H.map((h) => (h > 5000 ? null : roll(h))), vLof: 115 * KT },
  struct: Object.assign({}, X.struct, { limit: [7.5, -3.9], breaks: X.struct.breaks.map((n) => n * 7.5 / X.struct.limit[0]) }),          // for 4,500 kg, the mass that flies
};
fs.writeFileSync(path.join(__dirname, '../fly/aircraft/c101.json'), JSON.stringify(out, (k, v) => (typeof v === 'number' ? (Number.isFinite(v) ? +v.toPrecision(5) : null) : v)) + '\n');
console.log(`centre of gravity ${cg.toFixed(2)} m from the nose tip, main wheels ${(NOSE + 0.25 - cg).toFixed(2)} m behind it; CDp ${CDp.toFixed(4)}, CLmax ${CLmax.toFixed(2)} + ${dCL.toFixed(2)}`);
console.log('climb ft/min', best.map((e) => Math.round(e.roc / 0.00508)).join(' '), '| top speed kt TAS', best.map((e) => (e.vmax ? Math.round(e.vmax / KT) : '-')).join(' '), '| roll', Math.round(roll(0)), 'm');
console.log('wing', JSON.stringify(step.value), JSON.stringify(X.struct)); console.log(JSON.stringify(out.aero, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)), 'aileron ratio', rig.toFixed(2));

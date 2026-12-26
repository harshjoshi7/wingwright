/*
 * Wingwright validation script.  Run:  node tests/validate.js
 * Compares the physics core with published reference values, closed-form
 * solutions and independent unit checks. Exit code 1 on any failure.
 */
'use strict';
const path = require('path');
const W = require(path.join(__dirname, '..', 'js', 'physics.js'));
const PRESETS = require(path.join(__dirname, '..', 'js', 'presets.js'));

let pass = 0, fail = 0;
const out = [];
function check(group, name, got, want, tol, mode) {
  const rel = mode !== 'abs';
  const err = rel ? Math.abs(got - want) / Math.abs(want) : Math.abs(got - want);
  const ok = Number.isFinite(got) && err <= tol;
  ok ? pass++ : fail++;
  out.push(`${ok ? 'PASS' : 'FAIL'}  [${group}] ${name}: got ${fmt(got)}, ref ${fmt(want)}, ` +
    `${rel ? 'rel err ' + (err * 100).toFixed(3) + '%' : 'abs err ' + err.toExponential(2)} (tol ${rel ? +(tol * 100).toPrecision(3) + '%' : tol})`);
}
function truthy(group, name, cond, detail) {
  cond ? pass++ : fail++;
  out.push(`${cond ? 'PASS' : 'FAIL'}  [${group}] ${name}${detail ? ' (' + detail + ')' : ''}`);
}
function band(group, name, got, lo, hi, unit) {
  const ok = got >= lo && got <= hi;
  ok ? pass++ : fail++;
  out.push(`${ok ? 'PASS' : 'FAIL'}  [${group}] ${name}: ${fmt(got)} ${unit || ''} within [${lo}, ${hi}]`);
}
function fmt(x) { return Math.abs(x) >= 1e4 || (Math.abs(x) < 1e-3 && x !== 0) ? x.toExponential(5) : (+x.toPrecision(6)).toString(); }

// -------------------------------------------------------------------- 1. ISA
// Reference: ICAO Doc 7488/3 Standard Atmosphere / U.S. Standard Atmosphere 1976 tables (geopotential altitude).
const isaRef = [
  // h [m], T [K], p [Pa], rho [kg/m^3]
  [0, 288.15, 101325, 1.22500],
  [1000, 281.65, 89874.6, 1.11164],
  [5000, 255.65, 54019.9, 0.736116],
  [11000, 216.65, 22632.1, 0.363918],
  [15000, 216.65, 12044.6, 0.193674],
  [20000, 216.65, 5474.89, 0.0880349],
];
for (const [h, T, p, rho] of isaRef) {
  const a = W.isa(h);
  check('ISA', `T at ${h} m`, a.T, T, 1e-5);
  check('ISA', `p at ${h} m`, a.p, p, 5e-5);
  check('ISA', `rho at ${h} m`, a.rho, rho, 5e-5);
}
check('ISA', 'speed of sound at sea level', W.isa(0).a, 340.294, 1e-5);
check('ISA', 'Sutherland viscosity at sea level', W.isa(0).mu, 1.7894e-5, 2e-4);
check('ISA', 'speed of sound at 11 km', W.isa(11000).a, 295.070, 1e-5);

// ------------------------------------------------------- 2. Thin-airfoil theory
// Anderson, Fundamentals of Aerodynamics, Example 4.6: NACA 2412 zero-lift angle -2.077 deg.
const af2412 = W.thinAirfoil('2412');
check('Thin airfoil', 'NACA 2412 alpha_L0 [deg] (Anderson Ex. 4.6)', af2412.alphaL0 / W.DEG, -2.077, 0.002, 'abs');
check('Thin airfoil', 'NACA 2412 c_l at 3 deg = 2pi(alpha - alpha_L0)', 2 * Math.PI * (3 * W.DEG - af2412.alphaL0), 0.5566, 0.001);
// Independent check of Cm_c/4: direct midpoint integration in x of
//   Cm_c/4 = -(pi/4)(A1 - A2), using dtheta = dx / sqrt(x(1-x)) form.
(function () {
  const m = 0.02, p = 0.4, n = 400000;
  const dz = (x) => (x < p ? 2 * m / (p * p) * (p - x) : 2 * m / ((1 - p) * (1 - p)) * (p - x));
  let A1 = 0, A2 = 0;
  for (let i = 0; i < n; i++) {
    const th = (i + 0.5) * Math.PI / n, x = (1 - Math.cos(th)) / 2;
    A1 += dz(x) * Math.cos(th); A2 += dz(x) * Math.cos(2 * th);
  }
  A1 *= 2 / n; A2 *= 2 / n; // (2/pi) * (pi/n)
  check('Thin airfoil', 'NACA 2412 Cm_c/4 vs independent midpoint integration', af2412.cmc4, Math.PI / 4 * (A2 - A1), 1e-4);
})();
check('Thin airfoil', 'NACA 0012 alpha_L0 is zero', W.thinAirfoil('0012').alphaL0, 0, 1e-12, 'abs');
check('Thin airfoil', 'NACA 4412 alpha_L0 = 2 x NACA 2412 (linear in camber)', W.thinAirfoil('4412').alphaL0, 2 * af2412.alphaL0, 1e-9);
truthy('Thin airfoil', 'invalid code "2012" (camber with p = 0) rejected', W.parseNaca('2012') === null);

// --------------------------------------------------------- 3. Lifting line
// (a) Elliptic planform: exact LLT result e = 1 and CL_alpha = a0 / (1 + a0/(pi AR)) (Anderson Sec. 5.3.1).
(function () {
  const b = 10, S = 12.5, a0 = 2 * Math.PI, AR = b * b / S, c0 = 4 * S / (Math.PI * b);
  const llt = W.liftingLine({ span: b, area: S, a0, alphaL0: -2 * W.DEG, twist: 0, chord: (e) => c0 * Math.sqrt(1 - e * e), N: 40 });
  check('Lifting line', 'elliptic wing CL_alpha = a0/(1+a0/(pi AR))', llt.CLalpha, a0 / (1 + a0 / (Math.PI * AR)), 1e-6);
  check('Lifting line', 'elliptic wing span efficiency e = 1', llt.spanEff(0.5), 1, 1e-6);
  check('Lifting line', 'elliptic wing CDi = CL^2/(pi AR)', llt.CDiFromCL(0.8), 0.64 / (Math.PI * AR), 1e-6);
  // Elliptic lift => constant section cl along the span
  const al = llt.alphaForCL(0.6);
  check('Lifting line', 'elliptic wing: section cl uniform (root vs 80 % span)', llt.sectionCl(al, 0.8), llt.sectionCl(al, 0.05), 1e-6);
})();
// (b) Rectangular wing AR 6, a0 = 2pi: induced-drag factor delta from Anderson Fig. 5.20 (approx. 0.05, read from graph).
(function () {
  const b = 6, S = 6, a0 = 2 * Math.PI;
  const llt = W.liftingLine({ span: b, area: S, a0, alphaL0: 0, twist: 0, chord: () => 1, N: 60 });
  const delta = 1 / llt.spanEff(0.5) - 1;
  band('Lifting line', 'rectangular AR 6 delta (Anderson Fig. 5.20, graph reading ~0.05)', delta, 0.03, 0.07);
  check('Lifting line', 'rectangular AR 6 CL_alpha vs Helmbold formula (cross-method, 3 %)', llt.CLalpha, W.helmbold(6, a0), 0.03);
  // Taper ratio near 0.3-0.4 gives the smallest induced drag for an untwisted wing (Anderson Fig. 5.20)
  const dOf = (lam) => {
    const cr = 2 * S / (b * (1 + lam));
    const l = W.liftingLine({ span: b, area: S, a0, alphaL0: 0, twist: 0, chord: (e) => cr * (1 - (1 - lam) * e), N: 60 });
    return 1 / l.spanEff(0.5) - 1;
  };
  const d35 = dOf(0.35), d10 = dOf(1.0), d15 = dOf(0.15);
  truthy('Lifting line', 'delta(taper 0.35) < delta(taper 1.0) and < delta(taper 0.15)', d35 < d10 && d35 < d15,
    `delta 0.15/0.35/1.0 = ${d15.toFixed(4)}/${d35.toFixed(4)}/${d10.toFixed(4)}`);
  // Grid convergence
  const l40 = W.liftingLine({ span: b, area: S, a0, alphaL0: 0, twist: 0, chord: () => 1, N: 40 });
  const l80 = W.liftingLine({ span: b, area: S, a0, alphaL0: 0, twist: 0, chord: () => 1, N: 80 });
  check('Lifting line', 'grid convergence CL_alpha N=40 vs N=80', l40.CLalpha, l80.CLalpha, 1e-3);
})();
// (c) Washout moves the stall inboard (qualitative textbook behaviour)
(function () {
  const base = { ...PRESETS.trainer4 };
  const m0 = W.buildModel({ ...base, washoutDeg: 0 });
  const m3 = W.buildModel({ ...base, washoutDeg: -4 });
  truthy('Lifting line', 'washout moves first-stall station inboard', m3.stall.eta <= m0.stall.eta,
    `eta untwisted ${m0.stall.eta.toFixed(2)}, 4 deg washout ${m3.stall.eta.toFixed(2)}`);
})();

// ------------------------------------------------------- 4. Skin friction
// Prandtl-Schlichting 0.455/(log10 Re)^2.58 compared with the independent Karman-Schoenherr
// relation 0.242/sqrt(Cf) = log10(Re Cf) (both in Schlichting, Boundary-Layer Theory); they agree to ~2 %.
function schoenherr(Re) {
  let cf = 0.003;
  for (let i = 0; i < 200; i++) cf = Math.pow(0.242 / Math.log10(Re * cf), 2);
  return cf;
}
for (const Re of [1e6, 1e7, 1e8]) {
  check('Skin friction', `Cf turbulent Re = ${Re.toExponential(0)} vs Karman-Schoenherr`, W.cfTurbulent(Re, 0), schoenherr(Re), 0.03);
}
check('Skin friction', 'Torenbeek fuselage wetted area tends to pi D L for slender body', W.fuselageWetted(100, 1) / (Math.PI * 100), 1, 0.015);
check('Skin friction', 'fuselage as long as it is wide: the skin of a sphere', W.fuselageWetted(2, 2) / (Math.PI * 4), 1, 1e-3);
truthy('Skin friction', 'a wider fuselage of the same length never has less skin', Array.from({ length: 21 }, (_, i) => W.fuselageWetted(4, 0.5 + 0.1 * i)).every((v, i, a) => !i || v > a[i - 1]));

// ---------------------------------------- 5. Performance numerics vs closed form
// Anderson, Introduction to Flight, "CP-1" light aircraft: b = 35.8 ft, S = 174 ft^2,
// W = 2950 lb, CD0 = 0.025, e = 0.8.  Published (L/D)max = 13.6.
(function () {
  const ft = 0.3048, lbf = 4.4482216;
  const b = 35.8 * ft, S = 174 * ft * ft, Wt = 2950 * lbf, CD0 = 0.025, e = 0.8;
  const AR = b * b / S, K = 1 / (Math.PI * e * AR), rho = W.isa(0).rho;
  const D = (V) => { const q = 0.5 * rho * V * V, CL = Wt / (q * S); return q * S * (CD0 + K * CL * CL); };
  const md = W.goldenMin(D, 15, 120, 1e-6);
  check('Performance', 'CP-1 (L/D)max (Anderson: 13.6)', Wt / md.f, 13.6, 0.005);
  check('Performance', 'CP-1 V at min drag vs sqrt(2W/(rho S) sqrt(K/CD0))', md.x, Math.sqrt(2 * Wt / (rho * S) * Math.sqrt(K / CD0)), 1e-4);
  const mp = W.goldenMin((V) => D(V) * V, 15, 120, 1e-6);
  check('Performance', 'V at min power = V_md / 3^(1/4)', mp.x, md.x / Math.pow(3, 0.25), 1e-4);
  const clmp = Wt / (0.5 * rho * mp.x * mp.x * S);
  check('Performance', 'CL at min power = sqrt(3 CD0 / K)', clmp, Math.sqrt(3 * CD0 / K), 1e-4);
})();

// ------------------------------------------------------------ 6. Propulsion
check('Propulsion', 'Gagg-Ferrar lapse at sea level = 1', W.pistonLapse(1), 1, 1e-12, 'abs');
(function () {
  const P = 100e3, rho = 1.225, D = 1.9, A = Math.PI * D * D / 4;
  const pr = W.propeller(P, 1e-6, rho, D, 1.0);
  check('Propulsion', 'actuator disk static thrust T = (2 rho A P^2)^(1/3)', pr.T, Math.cbrt(2 * rho * A * P * P), 1e-4);
  const fast = W.propeller(P, 120, rho, D, 0.85);
  truthy('Propulsion', 'efficiency approaches profile factor at high speed', fast.eta < 0.85 && fast.eta > 0.8, 'eta = ' + fast.eta.toFixed(4));
  // ideal efficiency also equals 2 / (1 + sqrt(1 + T/(q A))) (Glauert form of momentum theory)
  const V = 50, pi = W.propeller(P, V, rho, D, 1.0), q = 0.5 * rho * V * V;
  check('Propulsion', 'ideal efficiency matches 2/(1+sqrt(1+T/(qA)))', pi.eta, 2 / (1 + Math.sqrt(1 + pi.T / (q * A))), 1e-6);
})();

// ------------------------------------------------- 7. Breguet unit consistency
// SI computation vs the same case in US units: c = 0.4505 lb/(hp h) = 274 g/kWh.
(function () {
  const eta = 0.8, LD = 10, ratio = 1.1;
  const cSI = 274 / 3.6e9;                                   // kg/J
  const R_SI = eta / (W.G0 * cSI) * LD * Math.log(ratio);    // m
  const cUS = (274 / 1000 / 0.45359237) / (1 / 0.745699872) / (550 * 3600); // lb/(hp h) -> 1/ft
  const R_US = eta / cUS * LD * Math.log(ratio) * 0.3048;    // m
  check('Breguet', 'prop range SI vs US-unit evaluation', R_SI, R_US, 1e-6);
})();

// ------------------------------------- 8. Blade-element propeller physics checks
// Momentum theory bounds any real propeller: eta <= ideal actuator-disk efficiency at the same CT,
// eta_i = 2 / (1 + sqrt(1 + 8 CT / (pi J^2)))  (McCormick 1995, ch. 6).
(function () {
  const blade = { blades: 2, pitchRatio: 60 / 76, c75: 0.0768, alphaL0: -4.29 * W.DEG };
  let worst = -1, below = true;
  for (let J = 0.2; J <= 0.9; J += 0.05) {
    const b = W.bemtPoint(J, blade, 0);
    if (b.CT <= 0) continue;
    const ideal = 2 / (1 + Math.sqrt(1 + 8 * b.CT / (Math.PI * J * J)));
    worst = Math.max(worst, b.eta - ideal);
    if (b.eta > ideal) below = false;
  }
  truthy('Propeller', 'BEMT efficiency below the ideal actuator-disk limit for J 0.2-0.9', below, 'largest eta - eta_ideal = ' + worst.toFixed(3));
  const s = W.bemtPoint(0, blade, 0);
  truthy('Propeller', 'static (J = 0) thrust and power positive', s.CT > 0 && s.CP > 0, `CT ${s.CT.toFixed(3)}, CP ${s.CP.toFixed(3)}`);
  const af = W.propActivityFactor(0.0768);
  band('Propeller', 'activity factor for c/D = 0.077 at 0.75R (typical light-aircraft blades 80-110)', af, 80, 110);
})();

// ------------------------- 9. Cessna 172S model versus handbook (POH Section 5)
// Three inputs are calibrated by tools/calibrate_c172.js: propeller blade chord (to the handbook
// static rpm), section zero-lift angle (to the handbook power-coefficient data) and the lumped
// struts/cooling/other drag area (to handbook cruise speeds). Everything else in this block is a prediction. Limits record the agreement achieved;
// the climb and ceiling limits are deliberately one-sided: the model is still optimistic there.
(function () {
  const POH = require(path.join(__dirname, '..', 'js', 'c172s_poh.js'));
  const VAL = require(path.join(__dirname, '..', 'js', 'validation.js'));
  const v = VAL.compare(W, PRESETS.trainer4, POH);
  band('C172S vs POH (calibrated)', 'propeller Cp(J), rms error vs handbook-implied values', v.rms.cpPct, 0, 5, '%');
  band('C172S vs POH (calibrated)', 'cruise true airspeed, rms error over 37 table points', v.rms.kt, 0, 1.5, 'kt');
  band('C172S vs POH (predicted)', 'cruise shaft power, rms error', v.rms.mcp, 0, 3, '% MCP');
  band('C172S vs POH (consistency: bsfc 274 g/kWh is handbook-derived)', 'cruise fuel flow, rms error', v.rms.gph, 0, 0.6, 'US gal/h');
  const sl = v.climb[0], top = v.climb[v.climb.length - 1];
  band('C172S vs POH (predicted)', 'max rate of climb at sea level, model / POH (730 ft/min)', sl.fpmBest / sl.fpmP, 0.9, 1.2);
  band('C172S vs POH (predicted)', 'max rate of climb at 12,000 ft, model - POH (220 ft/min)', top.fpmBest - top.fpmP, -60, 60, 'ft/min');
  band('C172S vs POH (predicted)', 'service ceiling, model / POH (14,000 ft)', v.ceiling.model / v.ceiling.poh, 0.9, 1.15);
  band('C172S vs POH (predicted)', 'clean stall speed, model EAS / POH CAS (53 kt)', v.stall.model / v.stall.poh, 0.95, 1.08);
  band('C172S vs POH (calibrated)', 'full-throttle static rpm (POH approx. 2300-2400)', v.staticRpm.model, 2300, 2400, 'rpm');
  const dy = v.dyn, rd = dy.refDer;
  check('C172 vs published derivatives (predicted)', 'C_m,delta_e', dy.own.der.lon.Cmde, rd.lon.Cmde, 0.10);
  check('C172 vs published derivatives (predicted)', 'C_L,alpha', dy.own.der.lon.CLa, rd.lon.CLa, 0.10);
  check('C172 vs published derivatives (predicted)', 'C_m,q', dy.own.der.lon.Cmq, rd.lon.Cmq, 0.15);
  check('C172 vs published derivatives (predicted)', 'C_m,alphadot', dy.own.der.lon.Cmad, rd.lon.Cmad, 0.15);
  check('C172 vs published derivatives (predicted)', 'C_m,alpha (CG of the published set not stated)', dy.own.der.lon.Cma, rd.lon.Cma, 0.20);
  check('C172 vs published derivatives (predicted)', 'C_l,beta', dy.own.der.lat.Clb, rd.lat.Clb, 0.10);
  check('C172 vs published derivatives (predicted)', 'C_l,p', dy.own.der.lat.Clp, rd.lat.Clp, 0.10);
  check('C172 vs published derivatives (predicted)', 'C_Y,beta', dy.own.der.lat.CYb, rd.lat.CYb, 0.15);
  check('C172 vs published derivatives (predicted)', 'C_n,r', dy.own.der.lat.Cnr, rd.lat.Cnr, 0.25);
  band('C172 vs published derivatives (predicted)', 'C_n,beta, model / published (fuselage term uncertain)', dy.own.der.lat.Cnb / rd.lat.Cnb, 0.5, 1.2);
  check('C172 vs published derivatives (predicted)', 'model inertias vs published, scaled to the same mass: I_yy', dy.own.inertia.Iyy, dy.inertiaRefScaled.Iyy, 0.01);
  check('C172 vs published derivatives (predicted)', 'short-period frequency, own vs published derivatives', dy.own.sp.wn, dy.ref.sp.wn, 0.10);
  check('C172 vs published derivatives (predicted)', 'short-period damping', dy.own.sp.zeta, dy.ref.sp.zeta, 0.10);
  check('C172 vs published derivatives (predicted)', 'Dutch roll frequency', dy.own.dr.wn, dy.ref.dr.wn, 0.20);
  check('C172 vs published derivatives (predicted)', 'Dutch roll damping', dy.own.dr.zeta, dy.ref.dr.zeta, 0.15);
  check('C172 vs published derivatives (predicted)', 'roll-mode time constant', dy.own.roll.tau, dy.ref.roll.tau, 0.10);
  const lvl = dy.own.fq;
  check('C172 vs published derivatives (predicted)', 'all five modes meet MIL-F-8785C Level 1, Class I cruise', [lvl.sp, lvl.ph, lvl.dr, lvl.roll, lvl.spiral].every(Boolean) ? 1 : 0, 1, 0);
  const wb = v.wb;
  check('C172S vs POH (W&B)', 'sample loading problem (Fig. 6-3): take-off weight 2,550 lb', wb.sample.lb, wb.sample.pohLb, 1e-9);
  check('C172S vs POH (W&B)', 'sample loading problem: CG = 112.8/2.550 = 44.24 in', wb.sample.cgIn, wb.sample.pohCgIn, 1e-9);
  check('C172S vs POH (W&B)', 'sample loading problem is within the normal envelope (handbook step 10)', wb.sample.ok ? 1 : 0, 1, 0);
  check('C172S vs POH (predicted)', 'mean aerodynamic chord from span, area and taper vs 58.80 in (Fig. 6-1)', wb.macIn, wb.pohMacIn, 0.01);
  check('C172S vs POH (W&B)', 'preset forward limit at 2,550 lb maps to FS 41.0 in', wb.fwdLimitIn, 41.0, 0.002);
  check('C172S vs POH (W&B)', 'preset aft limit maps to FS 47.3 in', wb.aftLimitIn, 47.3, 0.002);
  band('C172S vs POH (W&B)', 'preset take-off CG inside the handbook range 41.0-47.3 in', wb.toCgIn, 41.0, 47.3, 'in');
  band('C172S vs POH (predicted)', 'model stick-fixed neutral point aft of the handbook aft CG limit (static margin there, % MAC)', wb.smAft * 100, 5, 20);
  check('C172S vs POH (predicted)', 'design cruising speed V_C vs V_NO 126 KCAS', v.limits.vc, v.limits.poh.vno, 0.02);
  check('C172S vs POH (predicted)', '0.9 V_D vs V_NE 160 KCAS', v.limits.vne, v.limits.poh.vne, 0.02);
  check('C172S vs POH (predicted)', 'limit load factors +3.8 g', v.limits.nPos, v.limits.poh.nPos, 1e-9);
  check('C172S vs POH (predicted)', 'limit load factors -1.52 g', v.limits.nNeg, v.limits.poh.nNeg, 1e-9);
  band('C172S vs POH (predicted)', 'manoeuvring speed V_A, model / POH 102 KCAS', v.limits.va / v.limits.poh.va, 0.97, 1.08);
  // Field lengths: the model is short of the handbook by a near-constant factor at every altitude.
  // Limits record the present agreement (model / POH) so that regressions are caught.
  const f0 = v.field[0];
  band('C172S vs POH (predicted)', 'short-field take-off ground roll, SL ISA, model / POH 960 ft', f0.toRollM / f0.toRollP, 0.75, 1.1);
  band('C172S vs POH (predicted)', 'short-field take-off over 50 ft, SL ISA, model / POH 1633 ft', f0.toTotM / f0.toTotP, 0.7, 1.1);
  band('C172S vs POH (predicted)', 'short-field landing ground roll, SL ISA, model / POH 575 ft', f0.ldRollM / f0.ldRollP, 0.7, 1.1);
  band('C172S vs POH (predicted)', 'short-field landing over 50 ft, SL ISA, model / POH 1335 ft', f0.ldTotM / f0.ldTotP, 0.6, 1.1);
  const f8 = v.field[v.field.length - 1];
  band('C172S vs POH (predicted)', 'take-off ground roll growth SL -> 8,000 ft, model / POH ratio', (f8.toRollM / f0.toRollM) / (f8.toRollP / f0.toRollP), 0.9, 1.1);
})();

// ------------------------------------------ 11. V-n diagram (14 CFR 23.333-23.341)
(function () {
  const LBF = 0.45359237 * W.G0, FT2 = 0.09290304, KT = 0.514444;
  // n+ formula branch above the 3.8 cap: W = 12,500 lb -> 2.1 + 24000/22500 = 3.16667
  const m = W.buildModel(PRESETS.trainer4);
  const heavy = W.vnDiagram(m, 0, 12500 * LBF);
  check('V-n', 'n+ = 2.1 + 24000/(W+10000) at 12,500 lb (23.337)', heavy.nPos, 2.1 + 24000 / 22500, 1e-12);
  check('V-n', 'n- = -0.4 n+ (23.337)', heavy.nNeg, -0.4 * heavy.nPos, 1e-12);
  const v = W.vnDiagram(m, 0);
  check('V-n', 'n+ capped at 3.8 at 2,550 lb', v.nPos, 3.8, 1e-12);
  // V_C,min = 33 sqrt(W/S) knots with W/S in lb/ft^2 (23.335), evaluated independently in US units
  const wsPsf = (PRESETS.trainer4.mtow * W.G0 / LBF) / (PRESETS.trainer4.area / FT2); // design max take-off weight
  check('V-n', 'V_C = 33 sqrt(W/S) (US units)', v.vc / KT, 33 * Math.sqrt(wsPsf), 1e-9);
  check('V-n', 'V_D = 1.40 V_C,min (W/S < 20 psf)', v.vd / KT, 1.4 * 33 * Math.sqrt(wsPsf), 1e-9);
  // gust: SI form against the 23.341 US form dn = Kg Ude V a / (498 W/S), V in KEAS, Ude ft/s
  const dnUS = v.Kg * 50 * (v.vc / KT) * v.a / (498 * wsPsf);
  check('V-n', 'gust increment at V_C: SI form vs 23.341 constant 498', v.gust.vc.up - 1, dnUS, 2e-3);
  // mass ratio in US units: mu = 2 (W/S) / (rho c a g), slug/ft^3, ft, ft/s^2
  const muUS = 2 * wsPsf / (0.0023769 * (v.cbar / 0.3048) * v.a * 32.174);
  check('V-n', 'gust mass ratio: SI vs US units', v.mu, muUS, 2e-4);
})();

// ------------------------------------- 12. Take-off ground roll: integrator check
// Raymer (ch. 17) closed form with thrust taken at 0.7 V_LOF: S_G = ln[(K_T + K_A V^2)/K_T] / (2 g K_A),
// K_T = T/W - mu, K_A = rho/(2 W/S) (mu C_L - C_D0 - K C_L^2). Same inputs, independent method.
(function () {
  const ac = PRESETS.trainer4, m = W.buildModel(ac), fp = W.fieldPerformance(m, 0);
  const vL = fp.takeoff.vLof, rho = W.RHO0, Wt = m.W, S = ac.area, mu = W.FIELD.muRoll;
  const T = W.propOperate(m.prop, ac.powerSL, 1, 0.7 * vL, rho, 'full').T;
  const dCL = W.FIELD.toFlapShare * ac.flapDCLmax, CL = m.llt.CL(ac.incidenceDeg * W.DEG) + dCL;
  const c0 = W.parasiteDrag(ac, m.geom, W.isa(0), 0.7 * vL).cd0 + W.flapCD0(W.FIELD.flapTO);
  const phi = W.groundEffect(ac.wingMount === 'low' ? 1.0 : 2.2, ac.span);
  const cdi = phi * (m.llt.CDiFromCL(CL) / m.sFus + m.K_VISC * c0 * CL * CL);
  const KT_ = T / Wt - mu, KA = rho / (2 * Wt / S) * (mu * CL - c0 - cdi);
  const sg = Math.log((KT_ + KA * vL * vL) / KT_) / (2 * W.G0 * KA);
  check('Take-off', 'numerical ground roll vs Raymer closed form (thrust at 0.7 V_LOF)', fp.takeoff.groundRoll - W.FIELD.rotateTime * vL, sg, 0.05);
})();

// ------------------------------------------- 13. Weight and balance (POH Section 6)
(function () {
  // envelope in handbook units: MAC 58.80 in from FS 25.90; limits from POH Section 2
  const pm = (inch) => 100 * (inch - 25.9) / 58.8;
  const base = { massEmpty: 1500, xEmpty: 40, massFront: 0, xFront: 37, massRear: 0, xRear: 73, massBag: 0, xBag: 95,
    massFuel: 0, xFuel: 48, massReserve: 0, mtow: 2550, cgFwdLight: pm(35), massFwdBreak: 1950, cgFwdMtow: pm(41), cgAft: pm(47.3) };
  const wbAt = (lb, inch) => W.weightBalance(Object.assign({}, base, { massEmpty: lb, xEmpty: inch }), 58.8, 25.9).to;
  const toIn = (pct) => 25.9 + pct / 100 * 58.8;
  const f = W.weightBalance(base, 58.8, 25.9).fwdLimitAt;
  check('W&B', 'forward limit at 1,800 lb = 35.0 in (Section 2)', toIn(f(1800)), 35.0, 1e-12);
  check('W&B', 'forward limit at 2,250 lb = 38.0 in (straight line 35.0 -> 41.0)', toIn(f(2250)), 38.0, 1e-12);
  check('W&B', 'forward limit at 2,550 lb = 41.0 in', toIn(f(2550)), 41.0, 1e-12);
  check('W&B', '2,550 lb at FS 40.9 is outside (forward)', wbAt(2550, 40.9).fwdOk ? 0 : 1, 1, 0);
  check('W&B', '2,550 lb at FS 41.1 is inside', wbAt(2550, 41.1).ok ? 1 : 0, 1, 0);
  check('W&B', '2,000 lb at FS 47.4 is outside (aft)', wbAt(2000, 47.4).aftOk ? 0 : 1, 1, 0);
  check('W&B', '2,560 lb is over maximum take-off weight', wbAt(2560, 44).massOk ? 0 : 1, 1, 0);
  // moment arithmetic against an independent hand sum: two items
  const two = W.weightBalance(Object.assign({}, base, { massFront: 340, xFront: 37 }), 58.8, 25.9).to;
  check('W&B', 'two-item CG (1500 lb @ 40 + 340 lb @ 37)', two.x, (1500 * 40 + 340 * 37) / 1840, 1e-12);
  // fuel burn: landing keeps the reserve only
  const fb = W.weightBalance(Object.assign({}, base, { massFuel: 300, massReserve: 50 }), 58.8, 25.9);
  check('W&B', 'landing mass = take-off mass - (fuel - reserve)', fb.landing.m, fb.to.m - 250, 1e-12);
  check('W&B', 'zero-fuel mass = take-off mass - fuel', fb.zfm.m, fb.to.m - 300, 1e-12);
})();

// ----------------------------------------- 14. Trim and dynamic stability: methods
(function () {
  // eigenvalue solver: matrix with known eigenvalues -1, -2, -0.5 +/- 3i (block diagonal, rotated)
  const A = [[-1, 0, 0, 0], [0, -2, 0, 0], [0, 0, -0.5, 3], [0, 0, -3, -0.5]];
  const R = [[1, 2, 0, 1], [0, 1, 1, 0], [1, 0, 1, 2], [0, 1, 0, 1]];
  const Rinv = (function inv(M) { // Gauss-Jordan
    const n = M.length, X = M.map((r, i) => r.concat(Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))));
    for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(X[r][c]) > Math.abs(X[p][c])) p = r; [X[c], X[p]] = [X[p], X[c]];
      const d = X[c][c]; X[c] = X[c].map((v) => v / d); for (let r = 0; r < n; r++) if (r !== c) { const f = X[r][c]; X[r] = X[r].map((v, j) => v - f * X[c][j]); } }
    return X.map((r) => r.slice(n)); })(R);
  const mul = (X, Y) => X.map((r, i) => Y[0].map((_, j) => r.reduce((s2, _x, k) => s2 + X[i][k] * Y[k][j], 0)));
  const B = mul(mul(R, A), Rinv);
  const ev = W.polyRoots(W.charPoly(B)).map((l) => [l.re, l.im]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  check('Dynamics', 'eigenvalues of a similarity-transformed matrix: -2', ev[0][0], -2, 1e-9);
  check('Dynamics', 'eigenvalues: -1', ev[1][0], -1, 1e-9);
  check('Dynamics', 'eigenvalues: real part -0.5 of the complex pair', ev[2][0], -0.5, 1e-9);
  check('Dynamics', 'eigenvalues: imaginary part 3 of the complex pair', Math.abs(ev[2][1]), 3, 1e-9);
  // elevator effectiveness: thin-airfoil tau at E = 0.5 is 1 - (pi/2 - 1)/pi, times 0.85
  check('Trim', 'elevator effectiveness at c_e/c = 0.5', W.elevatorTau(0.5), 0.85 * (1 - (Math.PI / 2 - 1) / Math.PI), 1e-12);
  // trim: pitching moment about the CG is zero, computed independently from the forces
  const ac = PRESETS.trainer4, m = W.buildModel(ac), pt = W.levelPoint(m, ac.altitude, ac.cruiseTAS);
  const t = m.trim, qS = pt.q * ac.area, Lw = pt.CLw * qS, Lt = pt.Lt;
  const M = qS * t.cbar * t.cm + Lw * t.d - Lt * (t.lt - t.d);
  check('Trim', 'pitching moment about the CG at the cruise trim (N m, ref = weight x 1 m)', M + m.W, m.W, 1e-9);
  check('Trim', 'wing + tail lift = weight', Lw + Lt, m.W, 1e-9);
  // stick-fixed neutral point: the CG at which the elevator angle to trim does not change with C_L,
  // found from the trim equations; and C_m,alpha from the wing and tail moments about the CG
  for (const k of Object.keys(PRESETS)) {
    const p = PRESETS[k], mk = W.buildModel(p), s = mk.stab, c = mk.geom.mac, lt = mk.trim.lt, dk = mk.trim.d;
    const slope = (d) => W.trimAt(mk, 0.6, d).elev - W.trimAt(mk, 0.4, d).elev;
    const dNp = W.bisect(slope, -c, 3 * c);
    check('Stability', `${k}: neutral point (% MAC) vs zero elevator-trim gradient`, s.npPctMac, 25 + 100 * dNp / c, 1e-9);
    check('Stability', `${k}: static margin (% MAC)`, 100 * s.SM, 100 * (dNp - dk) / c, 1e-9);
    const cma = (s.aW * dk - s.etaT * p.hArea / p.area * s.aT * (1 - s.downwash) * (lt - dk)) / c;
    check('Stability', `${k}: C_m,alpha vs wing and tail moments about the CG`,
      W.stabilityDerivatives(mk, W.levelPoint(mk, p.altitude, p.cruiseTAS)).lon.Cma, cma, 1e-9);
  }
  // classic approximations (Nelson ch. 4-5) against the full 4x4 solution, C172S cruise
  const d = W.dynamicModes(m, ac.altitude, ac.cruiseTAS), Al = d.Alon, At = d.Alat, u0 = ac.cruiseTAS;
  const Za = Al[1][1] * u0, Ma = Al[2][1] * u0, Mq = Al[2][2];
  // short period: omega^2 ~ Z_a M_q / u0 - M_a (with M_alphadot folded into the row, approximate)
  band('Dynamics', 'short-period frequency vs approximation sqrt(Z_a M_q/u0 - M_a)', d.sp.wn / Math.sqrt(Za * Mq / u0 - Ma), 0.9, 1.1);
  band('Dynamics', 'phugoid frequency vs Lanchester sqrt(2) g/u0', d.ph.wn / (Math.SQRT2 * W.G0 / u0), 0.85, 1.15);
  check('Dynamics', 'roll-mode time constant vs -1/L_p', d.roll.tau, -1 / At[1][1], 0.08);
  band('Dynamics', 'Dutch roll frequency vs sqrt(N_b + Y_b N_r/u0)', d.dr.wn / Math.sqrt(At[2][0] + At[0][0] * At[2][2]), 0.85, 1.15);
  // eigenvectors satisfy A v = lambda v (residual relative to |lambda|)
  const cm = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
  [['sp', Al], ['ph', Al], ['dr', At], ['roll', At], ['spiral', At]].forEach(([k, Am]) => {
    const md = d[k], lam = [md.re, md.im]; let res = 0;
    for (let i = 0; i < 4; i++) {
      let sAv = [0, 0]; for (let j = 0; j < 4; j++) sAv = [sAv[0] + Am[i][j] * md.vec[j][0], sAv[1] + Am[i][j] * md.vec[j][1]];
      const lv = cm(lam, md.vec[i]); res = Math.max(res, Math.hypot(sAv[0] - lv[0], sAv[1] - lv[1]));
    }
    check('Dynamics', `${k} eigenvector: |A v - lambda v| / |lambda| (ref = 1 + residual)`, 1 + res / Math.hypot(lam[0], lam[1]), 1, 1e-10);
  });
  // mode histories used by the 3D animation obey the kinematics they integrate
  const KT = 0.514444, dt = 1e-4, Hp = W.modeHistory(d, 'ph', 5 * KT, 0), Hd = W.modeHistory(d, 'dr', 5 * Math.PI / 180, 0);
  const a0 = Hp(7), a1 = Hp(7 + dt), am = Hp(7 - dt), b0 = Hd(1.3), b1 = Hd(1.3 + dt), bm = Hd(1.3 - dt);
  check('Dynamics', 'phugoid starts at the reference amplitude, 5 kt', Hp(0).u / KT, 5, 1e-10);
  check('Dynamics', 'phugoid history: dh/dt = u0 theta - w', (a1.h - am.h) / (2 * dt), u0 * a0.theta - a0.w, 1e-6);
  check('Dynamics', 'Dutch roll history: dpsi/dt = r', (b1.psi - bm.psi) / (2 * dt), b0.r, 1e-6);
  check('Dynamics', 'Dutch roll history: dy/dt = u0 (psi + beta)', (b1.y - bm.y) / (2 * dt), u0 * (b0.psi + b0.beta), 1e-6);
  check('Dynamics', 'Dutch roll amplitude after one period = exp(sigma T)', Hd(d.dr.period).beta / Hd(0).beta, Math.exp(d.dr.re * d.dr.period), 1e-9);
  // a tail-heavy aircraft has an eigenvalue above zero: one of the two listed pitch modes must be that one, and miss Level 1
  for (const xEmpty of [3, 3.2, 3.4]) {
    const y = W.analyse(Object.assign({}, PRESETS.trainer4, { xEmpty })).dyn, worst = Math.max(...y.lonEig.map((l) => l.re));
    const key = y.sp.re > y.ph.re ? 'sp' : 'ph';
    check('Dynamics', `empty CG at ${xEmpty} m: the unstable eigenvalue is a listed mode`, y[key].re, worst, 1e-12);
    truthy('Dynamics', `empty CG at ${xEmpty} m: and that mode misses Level 1`, !y.fq[key]);
  }
})();

// ------------------------------------------------------------ 15. Payload-range
(function () {
  const ac = PRESETS.trainer4, pr = W.payloadRange(ac), r = W.analyse(ac);
  check('Payload-range', 'current loading reproduces the analysis range (nm)', pr.current.range, r.range.rangeCruise / 1852, 1e-9);
  check('Payload-range', 'reserve-only point has zero range', 1 + pr.mtowLine[0].range, 1, 1e-9);
  pr.mtowLine.forEach((p, i) => { if (i % 4 === 0) check('Payload-range', `MTOW line point ${i}: empty + payload + fuel = MTOW`, ac.massEmpty + p.payload + p.fuel, ac.mtow, 1e-12); });
  check('Payload-range', 'full-tank point: payload = MTOW - empty - capacity', pr.pFull, ac.mtow - ac.massEmpty - ac.fuelCap, 1e-12);
  const rs = pr.capLine.map((p) => p.range);
  band('Payload-range', 'range rises as payload falls at full tanks (min step, nm)', Math.min(...rs.slice(1).map((v, i) => v - rs[i])), 0, 1e9);
  // Breguet check at the pilot-only point: same eta, L/D, bsfc as the model's own cruise point
  const a = Object.assign({}, ac, { massFront: pr.pilotOnly.payload * ac.massFront / (ac.massFront + ac.massRear + ac.massBag), massRear: pr.pilotOnly.payload * ac.massRear / (ac.massFront + ac.massRear + ac.massBag), massBag: pr.pilotOnly.payload * ac.massBag / (ac.massFront + ac.massRear + ac.massBag), massFuel: pr.pilotOnly.fuel });
  const m = W.buildModel(a), cr = W.levelPoint(m, a.altitude, a.cruiseTAS), W0 = m.W, W1 = W0 - (a.massFuel - a.massReserve) * W.G0;
  check('Payload-range', 'pilot-only range equals Breguet with the cruise-point eta and L/D (nm)', pr.pilotOnly.range, cr.etaProp / (W.G0 * a.bsfc / 3.6e9) * cr.LD * Math.log(W0 / W1) / 1852, 1e-9);
})();

// --------------------------------- 10. Whole-aircraft sanity bands (not validation)
(function () {
  const r = W.analyse(PRESETS.trainer4);
  // Effective CD0 includes the calibrated lumped drag allowance, which also absorbs installation
  // losses (cowl blockage, slipstream scrubbing) that the isolated-propeller model leaves out.
  band('C172S sanity', 'effective cruise CD0 (incl. lumped installation losses)', r.cruise.cd0, 0.025, 0.040);
  band('C172S sanity', 'cruise power, % of rated', r.cruise.powerFracRated * 100, 55, 85, '%');
  band('C172S sanity', 'static margin', r.model.stab.SM, 0.05, 0.35);
  for (const k of Object.keys(PRESETS)) {
    const a = W.analyse(PRESETS[k]);
    const vals = [a.cruise.LD, a.envSL.rocMax, a.range.rangeMax, a.range.enduranceMax, a.model.stab.SM, a.ceil.service];
    truthy('Robustness', `preset ${k}: all key outputs finite`, vals.every(Number.isFinite));
    truthy('Robustness', `preset ${k}: cruise range and endurance available at the preset cruise speed`,
      a.range.cruiseFlyable && Number.isFinite(a.range.rangeCruise) && Number.isFinite(a.range.enduranceCruise));
    // 15 m/s is below every preset's clean stall speed: the cruise point cannot be flown,
    // so cruise range, endurance and fuel flow must be withheld, while best-range values stay.
    const slow = W.analyse(Object.assign({}, PRESETS[k], { cruiseTAS: 15 }));
    truthy('Infeasible cruise', `preset ${k} at 15 m/s: flagged stalled`, slow.cruise.stalled);
    truthy('Infeasible cruise', `preset ${k} at 15 m/s: cruise range/endurance/fuel flow unavailable`,
      !slow.range.cruiseFlyable && [slow.range.rangeCruise, slow.range.enduranceCruise, slow.range.fuelFlow].every(Number.isNaN));
    truthy('Infeasible cruise', `preset ${k} at 15 m/s: best-range result still available`, Number.isFinite(slow.range.rangeMax));
  }
})();

// ------------------------------------------------ envelope and range over the feasible speeds
// With a speed-dependent propeller efficiency, the maximum range is the maximum of eta*L/D over the
// speeds at which level flight is possible, and the maximum level speed is the top of that set.
// 4 presets x 8 power levels x 4 altitudes x 3 fuel states = 384 configurations, each compared with a
// dense brute-force speed grid; the cruise speed is varied to check that the maximum does not move.
(function () {
  const G0 = 9.80665, TOL = 1e-6, NG = 240;
  const powers = [0.3, 0.35, 0.45, 0.6, 0.8, 1, 1.5, 2.5], alts = [0, 1500, 3000, 4500];
  let n = 0, nFeas = 0, nNone = 0, nCapped = 0, vmaxBad = 0, gridOutside = 0, maxLow = 0, cruiseOver = 0,
      maxMoved = 0, noneBad = 0, reserveBad = 0, worst = 0, firstBad = [];
  const bad = (s) => { if (firstBad.length < 5) firstBad.push(s); };
  for (const k of Object.keys(PRESETS)) for (const pf of powers) for (const h of alts) for (const fuel of ['full', 'half', 'reserve']) {
    const base = PRESETS[k], res = base.massReserve;
    const massFuel = fuel === 'full' ? base.massFuel : fuel === 'half' ? res + 0.5 * (base.massFuel - res) : res;
    const ac = Object.assign({}, base, { powerSL: base.powerSL * pf, altitude: h, massFuel });
    const m = W.buildModel(ac), env = W.envelopeAt(m, h), re = W.rangeEndurance(m, h, ac.cruiseTAS);
    const c = ac.bsfc / 3.6e9, lnW = Math.log(re.W0 / re.W1), tag = `${k} x${pf} h${h} ${fuel}`;
    const inSet = (V) => env.feasible.some(([a, b]) => V >= a - 1e-6 && V <= b + 1e-6);
    n++;
    let top = -Infinity, best = -Infinity;
    for (let i = 0; i <= NG; i++) {
      const V = env.vs + (160 - env.vs) * i / NG, p = W.levelPoint(m, h, V, m.W);
      if (p.stalled || p.Pavail < p.Preq) continue;
      top = V; best = Math.max(best, p.etaProp * p.LD / (G0 * c) * lnW);
      if (!inSet(V)) { gridOutside++; bad(`${tag}: flyable ${V.toFixed(3)} m/s outside the feasible set`); }
    }
    if (top > -Infinity) {
      nFeas++;
      if (!(env.vmax >= top - 1e-9)) { vmaxBad++; bad(`${tag}: vmax ${env.vmax} below flyable ${top}`); }
      if (env.vmaxCapped) { nCapped++; if (env.vmax !== 160) { vmaxBad++; bad(`${tag}: capped vmax ${env.vmax}`); } }
      if (!(re.rangeMax >= best * (1 - TOL) - 1e-9)) { maxLow++; firstBad.unshift(`${tag}: max range ${re.rangeMax} < grid ${best}`); }
      // Cruise speeds across the flyable range: cruise range never above the maximum, maximum unchanged.
      for (const f of [0, 0.15, 0.4, 0.7, 1]) {
        const [a, b] = env.feasible[Math.min(env.feasible.length - 1, Math.floor(f * env.feasible.length))];
        const V = a + (b - a) * (f === 1 ? 1 : (f * 7) % 1), r2 = W.rangeEndurance(m, h, V);
        if (!Object.is(r2.rangeMax, re.rangeMax) || !Object.is(r2.enduranceMax, re.enduranceMax) || !Object.is(r2.vRange, re.vRange)) { maxMoved++; bad(`${tag}: maximum moved at cruise ${V}`); }
        if (r2.cruiseFlyable) {
          const over = re.rangeMax > 0 ? r2.rangeCruise / re.rangeMax - 1 : r2.rangeCruise - re.rangeMax;
          worst = Math.max(worst, over);
          if (over > TOL) { cruiseOver++; bad(`${tag}: cruise ${r2.rangeCruise} at ${V} > max ${re.rangeMax}`); }
        }
      }
    } else {
      nNone++;
      if (env.feasible.length || !Number.isNaN(env.vmax) || !Number.isNaN(re.rangeMax) || !Number.isNaN(re.enduranceMax) || re.cruiseFlyable) {
        noneBad++; bad(`${tag}: no flyable speed but results reported`);
      }
    }
    // endurance is NaN when no flyable speed is at or above 1.2 Vs (then it is unavailable, not zero)
    const endurOK = re.enduranceMax === 0 || (Number.isNaN(re.enduranceMax) && !(env.vmax >= 1.2 * env.vs));
    if (fuel === 'reserve' && top > -Infinity && !(re.rangeMax === 0 && endurOK && (!re.cruiseFlyable || re.rangeCruise === 0))) {
      reserveBad++; bad(`${tag}: reserve-only fuel gave range ${re.rangeMax}`);
    }
  }
  truthy('Feasible envelope', `${n} configurations (>= 384) checked against a ${NG + 1}-point speed grid`, n >= 384,
    `${nFeas} flyable, ${nNone} with no level flight, ${nCapped} capped at 160 m/s`);
  truthy('Feasible envelope', 'test set covers flyable and not-flyable cases', nFeas > 0 && nNone > 0);
  {   // capped: tourer at 4x rated power is still flyable at the 160 m/s search limit
    const ac = Object.assign({}, PRESETS.tourer, { powerSL: 4 * PRESETS.tourer.powerSL, altitude: 0 }), m = W.buildModel(ac);
    const e = W.envelopeAt(m, 0), re = W.rangeEndurance(m, 0, 150);
    truthy('Feasible envelope', 'tourer at 4x power: max level speed capped at the 160 m/s search limit and flagged',
      e.vmax === 160 && e.vmaxCapped && Number.isFinite(re.rangeMax) && re.rangeCruise <= re.rangeMax * (1 + TOL));
  }
  truthy('Feasible envelope', 'every flyable grid speed lies inside a reported feasible interval', gridOutside === 0, `${gridOutside} outside`);
  truthy('Feasible envelope', 'max level speed is at or above every flyable grid speed', vmaxBad === 0, `${vmaxBad} bad`);
  truthy('Feasible envelope', 'no flyable speed: vmax, max range and endurance withheld (NaN)', noneBad === 0, `${noneBad} bad`);
  truthy('Range', 'max range at or above eta*L/D range at every flyable grid speed', maxLow === 0, `${maxLow} low`);
  truthy('Range', 'cruise range never exceeds max range (rel. tol 1e-6)', cruiseOver === 0, `${cruiseOver} over; worst ${worst.toExponential(2)}`);
  truthy('Range', 'changing only the cruise speed leaves max range, endurance and their speeds unchanged', maxMoved === 0, `${maxMoved} moved`);
  truthy('Range', 'reserve-only fuel: max range and endurance are zero', reserveBad === 0, `${reserveBad} bad`);
  if (firstBad.length) out.push('      first problems: ' + firstBad.join(' | '));

  // Near the absolute ceiling the feasible set shrinks to a narrow interval; above it there is none.
  for (const k of Object.keys(PRESETS)) {
    const m = W.buildModel(PRESETS[k]), hc = W.ceilings(m).absolute;
    if (!Number.isFinite(hc)) continue;
    const below = W.envelopeAt(m, hc - 30), above = W.envelopeAt(m, hc + 200);
    const reB = W.rangeEndurance(m, hc - 30, PRESETS[k].cruiseTAS);
    const width = below.feasible.reduce((s, [a, b]) => s + b - a, 0);
    truthy('Near ceiling', `preset ${k}, 30 m below the absolute ceiling (${hc.toFixed(0)} m): narrow feasible set, vmax and max range found`,
      width > 0 && width < 15 && Number.isFinite(below.vmax) && Number.isFinite(reB.rangeMax), `width ${width.toFixed(2)} m/s`);
    truthy('Near ceiling', `preset ${k}, 200 m above the absolute ceiling: no level flight, vmax NaN`,
      above.feasible.length === 0 && Number.isNaN(above.vmax));
  }
  // The below-stall cruise warning at 15 m/s is kept.
  for (const k of Object.keys(PRESETS)) {
    const a = W.analyse(Object.assign({}, PRESETS[k], { cruiseTAS: 15 }));
    truthy('Infeasible cruise', `preset ${k} at 15 m/s: below-stall warning shown`, a.warnings.some((w) => /below the clean stall speed/.test(w.text)));
  }
  // The max-L/D speed is reported separately from the best-range speed (variable eta_p).
  const r4 = W.analyse(PRESETS.trainer4).range;
  truthy('Range', 'max-L/D speed reported separately from the best-range speed', Number.isFinite(r4.vMaxLD) && Number.isFinite(r4.vRange),
    `V(L/D)max ${r4.vMaxLD.toFixed(2)}, V best range ${r4.vRange.toFixed(2)} m/s`);
})();

// ------------------------------------------------------- OpenFLIGHT export (js/openflight.js)
(function () {
  const O = require(path.join(__dirname, '..', 'js', 'openflight.js'));
  const DEG = Math.PI / 180;
  for (const k of Object.keys(PRESETS)) {
    const ac = PRESETS[k], r = W.analyse(ac), y = O.toYaml(W, ac, r, { id: 'WW_' + k, date: 'test' }), L = y.model, t = L.rt;
    // every derivative OpenFLIGHT's linear model imports is written, as a finite number
    const missing = O.RUNTIME_KEYS.filter((key) => !new RegExp('^  ' + key + ': -?[0-9.e+-]+$', 'm').test(y.text));
    truthy('OpenFLIGHT export', `preset ${k}: all ${O.RUNTIME_KEYS.length} linear-model keys written as numbers`, missing.length === 0, missing.join(', '));
    truthy('OpenFLIGHT export', `preset ${k}: no NaN, undefined or Infinity in the file`, !/NaN|undefined|Infinity/.test(y.text));
    // the exported linear model reproduces the Wingwright cruise trim
    const a = L.trim.alphaB, de = L.trim.de;
    check('OpenFLIGHT export', `preset ${k}: CL at trim alpha and elevator = cruise CL`, t.CL_0 + t.CL_alpha * a + t.CL_delta_e * de, r.cruise.CL, 1e-12);
    check('OpenFLIGHT export', `preset ${k}: Cm at trim alpha and elevator = 0`, 1 + t.Cm0 + t.Cm_alpha * a + t.Cm_de_per_deg / DEG * de, 1, 1e-12);
    check('OpenFLIGHT export', `preset ${k}: fitted polar gives cruise CD`, t.CD0 + r.cruise.CL ** 2 / (Math.PI * L.ref.A * L.ref.e), r.cruise.CD, 1e-12);
    check('OpenFLIGHT export', `preset ${k}: wing-body neutral point excludes the tail (wing a.c., no fuselage term)`,
      +/x_wing_body_neutral_point: (\S+)/.exec(O.toYaml(W, ac, r, {}).text)[1], ac.xWing, 1e-5);
    check('OpenFLIGHT export', `preset ${k}: Cm_q_hat = Cm_q + Cm_alpha_dot`, t.Cm_q_hat, r.dyn.der.lon.Cmq + r.dyn.der.lon.Cmad, 1e-12);
    // signs in OpenFLIGHT's convention: right stick roll right, right pedal nose right, stick back nose up
    truthy('OpenFLIGHT export', `preset ${k}: signs (Cl_da > 0, Cn_dr > 0, Cm_de < 0, Cm_alpha < 0, Cn_beta > 0, damping < 0)`,
      t.Cl_da_per_deg > 0 && t.Cn_dr_per_deg > 0 && t.Cm_de_per_deg < 0 && t.Cm_alpha < 0 && t.Cn_beta > 0 && t.Cl_p_hat < 0 && t.Cm_q_hat < 0 && t.Cn_r_hat < 0);
  }
  // stock C172S against the UIUC C172 linear model (Scott & Selig 2000, Roskam-based)
  const ac = PRESETS.trainer4, L = O.linearModel(W, ac, W.analyse(ac), ac), t = L.rt, U = O.UIUC;
  check('OpenFLIGHT export', 'C172S aileron Cl_da equals the UIUC value it is calibrated to (/rad)', t.Cl_da_per_deg / DEG, U.Clda, 1e-5);
  check('OpenFLIGHT export', 'C172S rudder Cn_dr vs UIUC (/rad, not calibrated)', t.Cn_dr_per_deg / DEG, U.Cndr, 0.05, 'rel');
  check('OpenFLIGHT export', 'C172S rudder roll Cl_dr vs UIUC (magnitude, /rad)', -t.Cl_delta_r, U.Cldr, 0.05, 'rel');
  check('OpenFLIGHT export', 'C172S rudder side force CY_dr vs UIUC (magnitude, /rad)', -t.CY_delta_r, U.CYdr, 0.2, 'rel');
  check('OpenFLIGHT export', 'C172S elevator Cm_de vs UIUC (/rad)', t.Cm_de_per_deg / DEG, U.Cmde, 0.05, 'rel');
})();

// --------------------------------------------------------- wing-weight estimate for changed wings
(function () {
  const b = PRESETS.trainer4, G = 'Wing weight';
  // Raymer's general-aviation wing equation in lb and ft, written out here independently of physics.js
  const raymer = (S, A, taper, tc, mtowKg) => {
    const lb = mtowKg / 0.45359237, nz = 1.5 * Math.min(3.8, 2.1 + 24000 / (lb + 10000));
    return 0.45359237 * 0.036 * Math.pow(S / 0.09290304, 0.758) * 1.02 * Math.pow(A, 0.6) * 1.02 * Math.pow(taper, 0.04) * Math.pow(100 * tc, -0.3) * Math.pow(nz * lb, 0.49);
  };
  const mBase = raymer(b.area, b.span * b.span / b.area, b.taper, 0.12, b.mtow);
  check(G, 'C172S preset wing estimate against the equation written out (kg)', W.wingMass(b), mBase, 1e-12);
  for (const k of Object.keys(PRESETS)) truthy(G, `preset ${k}: unchanged wing adds exactly nothing`, W.buildModel(PRESETS[k]).wb.wingDelta === 0);
  const wide = Object.assign({}, b, { span: 1.5 * b.span }), off = Object.assign({}, wide, { wingWeight: 0 });
  const dm = raymer(b.area, 2.25 * b.span * b.span / b.area, b.taper, 0.12, b.mtow) - mBase;
  const on = W.analyse(wide), no = W.analyse(off);
  check(G, 'span x1.5: take-off mass rises by the estimated wing mass (kg)', on.model.mass - no.model.mass, dm, 1e-9);
  check(G, 'at constant area the wing mass scales with span^1.2', W.wingMass(wide) / W.wingMass(b), Math.pow(1.5, 1.2), 1e-12);
  check(G, 'switched off: take-off mass is the sum of the entered masses', no.model.mass, b.massEmpty + b.massFront + b.massRear + b.massBag + b.massFuel, 1e-12);
  const wb = on.model.wb, w0 = no.model.wb;
  check(G, 'CG: moment change = added mass at 40 % of the MAC', wb.to.moment - w0.to.moment, dm * (wb.xLeMac + 0.4 * wb.mac), 1e-9);
  truthy(G, 'heavier wing: lower climb, range and ceiling than with the switch off',
    on.envSL.rocMax < no.envSL.rocMax && on.range.rangeMax < no.range.rangeMax && on.ceil.service < no.ceil.service);
  truthy(G, 'shorter wing is lighter', W.buildModel(Object.assign({}, b, { span: 0.8 * b.span })).wb.wingDelta < 0);
  truthy(G, 'only wing geometry, section and maximum take-off mass change it',
    ['cruiseTAS', 'altitude', 'massFuel', 'powerSL', 'washoutDeg', 'massEmpty'].every((k) => W.buildModel(Object.assign({}, b, { [k]: b[k] * 1.1 })).wb.wingDelta === 0));
  const pr = W.payloadRange(wide), p = pr.mtowLine[0];
  check(G, 'payload-range: empty + wing change + payload + fuel = MTOW', b.massEmpty + dm + p.payload + p.fuel, b.mtow, 1e-12);
  check(G, 'payload-range: current loading matches the analysis range (nm)', pr.current.range, on.range.rangeCruise / 1852, 1e-9);
})();
// ------------------------------------------------- 12. No design may give numbers that are none
(function () {
  const G = 'Extreme designs', fine = (r) => [r.model.mass, r.model.wb.to.pct, r.cruise.CD, r.cruise.LD, r.envSL.vs, r.envSL.rocMax].every(Number.isFinite) && r.ceil.absolute >= r.ceil.service;   // above 12,000 m a ceiling reads Infinity
  for (const w of [2, 2.01, 2.2, 2.5]) {
    const r = W.analyse(Object.assign({}, PRESETS.trainer4, { fusLength: 4, fusWidth: w }));
    truthy(G, `fuselage 4 m long and ${w} m wide: numbers everywhere and a ceiling below the stock one`, fine(r) && r.ceil.service < W.analyse(PRESETS.trainer4).ceil.service, `${r.ceil.service.toFixed(0)} m`);
  }
  const g = PRESETS.motorglider, tiny = Object.assign({}, g, { wingWeight: 1, span: 5, area: 5, massFront: 0, massBag: 0, massFuel: 0, massReserve: 0, massEmpty: 150 }), t = W.analyse(tiny);
  truthy(G, 'smallest wing on the smallest empty mass: more than half of it is left', fine(t) && t.model.mass > 75 && t.model.mass < 150, `${t.model.mass.toFixed(1)} kg`);
  truthy(G, 'an unchanged wing adds nothing to a light aircraft either', W.buildModel(Object.assign({}, g, { wingWeight: 1, massEmpty: 150 })).wb.wingDelta === 0);
  const far = W.analyse(Object.assign({}, PRESETS.trainer4, { hArm: 1.5, xEmpty: 8 }));
  truthy(G, 'CG far behind a short tail arm: numbers, and a warning', fine(far) && far.warnings.some((w) => /tail cannot balance/.test(w.text)));
})();
console.log(out.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

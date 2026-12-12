/*
 * Calibrate the three uncertain Cessna 172S inputs against the handbook, then report how the
 * calibrated model compares with handbook data it was NOT fitted to.
 *
 *   1. Propeller blade chord (propC75) to the handbook static rpm, and section zero-lift
 *      angle (propAlphaL0Deg): least-squares fit of the
 *      blade-element power coefficient Cp(J) to the Cp(J) implied by the handbook cruise
 *      table (power, rpm and true airspeed together; no airframe drag involved).
 *   2. "Struts, cooling, other" drag area (otherDA): least-squares fit of the predicted
 *      true airspeed at each handbook rpm to the handbook cruise speeds.
 *
 * Cruise power, fuel flow, climb rate, service ceiling and stall speed are then predicted.
 * Run: node tools/calibrate_c172.js      (prints values to copy into js/presets.js)
 */
'use strict';
const WW = require('../js/physics.js');
const PRESETS = require('../js/presets.js');
const POH = require('../js/c172s_poh.js');
const VAL = require('../js/validation.js');

const KT = 0.514444;
const base = PRESETS.trainer4;
const D = base.propDiam;

// ---- step 1: propeller blade chord and section zero-lift angle
// The zero-lift angle is fitted to the handbook-implied Cp(J) (cruise table). The chord sets the
// static power absorption, so it is chosen to give the handbook's full-throttle static speed of
// "approximately 2300 - 2400 RPM" (Section 4, Take-off power check): target 2350 rpm.
const pts = VAL.cpPoints(WW, POH, D);
const cpErrFor = (c75) => (aL0Deg) => {
  const blade = { blades: base.propBlades, pitchRatio: base.propPitch / D, c75, alphaL0: aL0Deg * WW.DEG };
  return Math.sqrt(pts.reduce((s, p) => s + Math.pow((WW.bemtPoint(p.J, blade, 0).CP - p.Cp) / p.Cp, 2), 0) / pts.length);
};
const fitAL0 = (c75) => WW.goldenMin(cpErrFor(c75), -10, 0, 1e-3).x;
const staticRpm = (c75) => {
  const ac = Object.assign({}, base, { propC75: c75, propAlphaL0Deg: fitAL0(c75) });
  const m = WW.buildModel(ac);
  return WW.propOperate(m.prop, ac.powerSL, 1, 0, WW.RHO0, 'full').rpm;
};
const c75 = +WW.bisect((c) => staticRpm(c) - POH.staticRpm, 0.05, 0.11, 18).toFixed(4);
const aL0 = fitAL0(c75);
console.log('Step 1  blade chord c/D at 0.75R = %s (activity factor %s per blade) -> static %s rpm (handbook %s)',
  c75, WW.propActivityFactor(c75).toFixed(0), staticRpm(c75).toFixed(0), POH.staticRpm);
console.log('        section zero-lift angle = %s deg   (rms Cp error %s %%, %d points)', aL0.toFixed(2), (100 * cpErrFor(c75)(aL0)).toFixed(2), pts.length);

// ---- step 2: lumped drag allowance from handbook cruise speeds
const ac1 = Object.assign({}, base, { propC75: c75, propAlphaL0Deg: +aL0.toFixed(2) });
const ktErr = (da) => {
  const m = WW.buildModel(Object.assign({}, ac1, { otherDA: da }));
  return Math.sqrt(POH.cruise.reduce((s, [ft, rpm, , kt]) => s + Math.pow(VAL.cruiseAtRpm(WW, m, ft, rpm).V / KT - kt, 2), 0) / POH.cruise.length);
};
const other = WW.goldenMin(ktErr, 0, 0.6, 1e-4).x;
console.log('Step 2  struts/cooling/other drag area = %s m^2   (rms KTAS error %s kt)', other.toFixed(3), ktErr(other).toFixed(2));

// ---- independent checks
const ac2 = Object.assign({}, ac1, { otherDA: +other.toFixed(3) });
const r = VAL.compare(WW, ac2, POH);
console.log('Check   cruise power rms %s %%MCP, fuel flow rms %s US gal/h', r.rms.mcp.toFixed(2), r.rms.gph.toFixed(2));
console.log('Check   max rate of climb (ft/min):  alt   POH   model@POH-speed   model-best   model Vy KEAS');
for (const c of r.climb) {
  console.log('        %s %s %s %s %s', String(c.ft).padStart(13), String(c.fpmP).padStart(5), c.fpmAtPoh.toFixed(0).padStart(17),
    c.fpmBest.toFixed(0).padStart(12), c.vyKeas.toFixed(1).padStart(14));
}
console.log('Check   service ceiling: POH %s ft, model %s ft', r.ceiling.poh, r.ceiling.model.toFixed(0));
console.log('Check   clean stall: POH %s KCAS, model %s KEAS', r.stall.poh, r.stall.model.toFixed(1));
console.log('\nPreset values:  propC75: %s, propAlphaL0Deg: %s, otherDA: %s', ac2.propC75, ac2.propAlphaL0Deg, ac2.otherDA);

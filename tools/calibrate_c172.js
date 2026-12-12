/*
 * Calibrate the two uncertain Cessna 172S inputs against the handbook, then report how the
 * calibrated model compares with handbook data it was NOT fitted to.
 *
 *   1. Propeller section zero-lift angle (propAlphaL0Deg): least-squares fit of the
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

// ---- step 1: propeller zero-lift angle from handbook Cp(J)
const pts = VAL.cpPoints(WW, POH, D);
const cpErr = (aL0Deg) => {
  const blade = { blades: base.propBlades, pitchRatio: base.propPitch / D, c75: base.propC75, alphaL0: aL0Deg * WW.DEG };
  return Math.sqrt(pts.reduce((s, p) => s + Math.pow((WW.bemtPoint(p.J, blade, 0).CP - p.Cp) / p.Cp, 2), 0) / pts.length);
};
const aL0 = WW.goldenMin(cpErr, -10, -2, 1e-3).x;
console.log('Step 1  propeller section zero-lift angle = %s deg   (rms Cp error %s %%, %d points)', aL0.toFixed(2), (100 * cpErr(aL0)).toFixed(2), pts.length);
console.log('        assumed blade chord c/D = %s at 0.75R  ->  activity factor %s per blade', base.propC75, WW.propActivityFactor(base.propC75).toFixed(0));

// ---- step 2: lumped drag allowance from handbook cruise speeds
const ac1 = Object.assign({}, base, { propAlphaL0Deg: +aL0.toFixed(2) });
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
console.log('\nPreset values:  propAlphaL0Deg: %s, otherDA: %s', ac2.propAlphaL0Deg, ac2.otherDA);

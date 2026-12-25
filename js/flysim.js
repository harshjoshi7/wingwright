/*
 * "Fly this design": the current design as an aircraft record for the 6-DOF flight simulator
 * in fly/ (fly/js/design.js reads it).
 *
 * The record travels in the link itself (after #, so it is never sent to a server). It holds:
 *   - the height, true airspeed and angle of attack of the design's cruise,
 *   - mass, inertias, reference sizes and the stability and control derivatives at the cruise point,
 *     in the simulator's (Nelson's) signs: +de trailing edge down, +da rolls left, +dr yaws left;
 *   - a drag polar CD = CDp + K CL^2 fitted to level flight from 1.1 V_s to maximum speed;
 *   - full-throttle thrust against speed and altitude from the blade-element propeller;
 *   - the trimmed clean CL,max, the flaps' extra lift and drag, gear and outline geometry;
 *   - Wingwright's predictions, for the simulator's flight-test card;
 *   - the strength of the wing: limit and breaking load factors, flutter speed, bending.
 * The derivatives and the strength come from the panel model and the finite-element wing (analysis.js) when opts.analysis is
 * given, otherwise the derivatives are the bench's handbook estimates and the wing cannot break. Lift at the cruise point,
 * largest lift, drag and thrust are always the bench's, so that speeds match its datasheet. Aileron effectiveness is
 * the calibrated strip estimate of openflight.js: panel models give ailerons too much.
 *
 * Runs in the browser (window.WWFlySim) and in Node (module.exports).
 */
(function (root) {
  'use strict';
  const OF = typeof module !== 'undefined' && module.exports ? require('./openflight.js') : root.WWOpenFlight;
  const SIM_URL = 'fly/';
  const V_GRID = [0, 10, 20, 30, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 120], H_GRID = [0, 1500, 3000, 4500, 6000];

  // least squares for y = a + b x
  function fitLine(x, y) {
    const n = x.length, mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
    const b = x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / x.reduce((s, v) => s + (v - mx) ** 2, 0);
    return [my - b * mx, b];
  }

  /** Aircraft record. W = physics API, ac = design, r = W.analyse(ac). */
  function record(W, ac, r, opts) {
    const o = opts || {}, L = OF.linearModel(W, ac, r), m = r.model, rt = L.rt, DEG = Math.PI / 180;
    const X = o.analysis, I = r.dyn.inertia, lon = Object.assign({}, r.dyn.der.lon, X && X.lon), lat = Object.assign({}, r.dyn.der.lat, X && X.lat);
    // the cruise trim (angle of attack, elevator) stays the bench's, whichever derivatives are used
    const { alphaB, de: deTrim, CL: CLtrim } = L.trim, CL0 = CLtrim - lon.CLa * alphaB - lon.CLde * deTrim, Cm0 = -lon.Cma * alphaB - lon.Cmde * deTrim;
    const Clda = -rt.Cl_da_per_deg / DEG, rud = X ? X.controls : { CYdr: -rt.CY_delta_r, Cldr: -rt.Cl_delta_r, Cndr: -rt.Cn_dr_per_deg / DEG, yawPerRoll: 0 };
    const dyn = X ? W.dynamicModes(m, ac.altitude, ac.cruiseTAS, X) : r.dyn, size = W.surfacesOf(ac);

    const cl2 = [], cd = [], vLo = 1.1 * r.envSL.vs, vHi = Number.isFinite(r.envSL.vmax) ? r.envSL.vmax : 2.5 * r.envSL.vs;
    for (let i = 0; i <= 20; i++) { const p = W.levelPoint(m, 0, vLo + (vHi - vLo) * i / 20); cl2.push(p.CL * p.CL); cd.push(p.CD); }
    const [CDp, K] = fitLine(cl2, cd);

    const thrust = H_GRID.map((h) => { const a = W.isa(h); return V_GRID.map((V) => W.propOperate(m.prop, ac.powerSL, W.pistonLapse(a.sigma), V, a.rho, 'full').T); });
    const env = H_GRID.map((h) => W.envelopeAt(m, h));
    // take-off roll with the flaps up, as the simulator flies it
    const mUp = W.buildModel(Object.assign({}, ac, { flapDCLmax: 0 })), to = H_GRID.map((h) => W.fieldPerformance(mUp, h).takeoff);

    // gear where the 3D view draws it; the main wheels at least 0.3 m behind the CG so that it stands on its nose wheel
    const sw = ac.fusWidth / 1.12, x = m.wb.to.x, xMain = Math.max(ac.xWing + 0.5, x + 0.3);
    // tall enough for 0.18 m (7 in) of propeller ground clearance, the CS/FAR 23.925 nose-wheel minimum
    const zGear = Math.max(1.20 * sw, ac.propDiam / 2 + 0.25);
    const d = {
      v: 1, name: o.name || 'Wingwright design', link: o.link || '',
      m: m.mass, Ix: I.Ixx, Iy: I.Iyy, Iz: I.Izz, S: ac.area, b: ac.span, c: m.geom.mac,
      aero: {
        CL0, CLa: lon.CLa, CLq: lon.CLq, CLadot: lon.CLad, CLde: lon.CLde, CDp, K,
        Cm0, Cma: lon.Cma, Cmq: lon.Cmq, Cmadot: lon.Cmad, Cmde: lon.Cmde,
        CYb: lat.CYb, CYp: lat.CYp, CYr: lat.CYr, CYdr: rud.CYdr,
        Clb: lat.Clb, Clp: lat.Clp, Clr: lat.Clr, Clda, Cldr: rud.Cldr,
        Cnb: lat.Cnb, Cnp: lat.Cnp, Cnr: lat.Cnr, Cnda: Clda * rud.yawPerRoll, Cndr: rud.Cndr,
      },
      CLmax: m.CLmaxTrim,
      flaps: { dCL: m.trim.airplaneCL(m.CLmaxFlap) - m.CLmaxTrim, cdTO: W.flapShare(ac) * W.flapCD0(W.FIELD.flapTO), cdL: W.flapShare(ac) * W.flapCD0(W.FIELD.flapLand) },
      cruise: { h: ac.altitude, V: ac.cruiseTAS, a: alphaB },
      limits: { de: size.elevMax, da: size.ailMax, dr: size.rudMax },
      thrust: { h: H_GRID, V: V_GRID, T: thrust },
      gear: { nose: [x - 0.95 * ac.fusLength / 8.28, zGear], main: [x - xMain, 1.27 * sw, zGear], retract: ac.gearDA <= 0.02 },
      geom: {
        xNose: x, L: ac.fusLength, w: ac.fusWidth, high: ac.wingMount !== 'low', struts: !!ac.struts, xWing: x - ac.xWing, taper: ac.taper,
        dihedral: ac.dihedralDeg || 0, inc: ac.incidenceDeg, xTail: x - ac.xWing - ac.hArm, hArea: ac.hArea, hSpan: ac.hSpan,
        vArea: ac.vArea, vHeight: ac.vHeight, propD: ac.propDiam, surf: [size.ailIn, size.ailOut, size.ailChord, size.elevChord, size.rudChord],
      },
      predict: {
        h: H_GRID, roc: env.map((e) => e.rocMax), vy: env.map((e) => e.vy), vmax: env.map((e) => (Number.isFinite(e.vmax) ? e.vmax : null)),
        vsEAS: r.envSL.vsEAS, toRoll: to.map((t) => (t.possible ? t.groundRoll : null)), vLof: to[0].vLof,
        phugoid: dyn.ph.period, dutch: dyn.dr.period, helix: Clda * size.ailMax * DEG / lat.Clp,
      },
    };
    if (X) d.struct = X.struct;
    return JSON.parse(JSON.stringify(d, (k, v) => (typeof v === 'number' ? (Number.isFinite(v) ? +v.toPrecision(5) : null) : v)));
  }

  /** Link that opens the simulator with this design loaded. */
  function link(d) {
    const bytes = new TextEncoder().encode(JSON.stringify(d));
    return SIM_URL + '#design=' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  const API = { record, link, SIM_URL };
  root.WWFlySim = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

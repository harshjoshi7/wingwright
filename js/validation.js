/*
 * Model-versus-handbook comparison for the Cessna 172S preset.
 * Used by the page's Validation panel, by tests/validate.js and by tools/calibrate_c172.js.
 */
(function (root) {
  'use strict';
  const KT = 0.514444, FT = 0.3048, FPM = 0.00508, IN = 0.0254, LB = 0.45359237;

  function interpRow(row, J) {
    const f = Math.max(0, Math.min(row.length - 1.0001, J / 0.025)), i = Math.floor(f), u = f - i;
    return row[i] * (1 - u) + row[i + 1] * u;
  }

  /** Level flight at a fixed-pitch rpm: thrust = drag. Returns TAS and shaft power. */
  function cruiseAtRpm(WW, model, ft, rpm) {
    const h = ft * FT, atm = WW.isa(h), n = rpm / 60, D = model.prop.D, t = model.prop.tables;
    const thrust = (V) => interpRow(t.CT[0], V / (n * D)) * atm.rho * n * n * Math.pow(D, 4);
    const V = WW.bisect((v) => thrust(v) - WW.levelPoint(model, h, v).D, 30, 100, 40);
    const P = interpRow(t.CP[0], V / (n * D)) * atm.rho * n * n * n * Math.pow(D, 5);
    return { V, P };
  }

  function kiasToKcas(cal, kias) {
    for (let i = 1; i < cal.length; i++) {
      if (kias <= cal[i][0]) {
        const u = (kias - cal[i - 1][0]) / (cal[i][0] - cal[i - 1][0]);
        return cal[i - 1][1] + u * (cal[i][1] - cal[i - 1][1]);
      }
    }
    return kias;
  }

  /** Handbook-implied propeller power coefficients (independent of airframe drag). */
  function cpPoints(POH, D) {
    return POH.cruise.map(([ft, rpm, pc, kt]) => {
      const n = rpm / 60, V = kt * KT, rho = isaRho(ft * FT);
      return { ft, rpm, J: V / (n * D), Cp: pc / 100 * POH.mcpW / (rho * n * n * n * Math.pow(D, 5)) };
    });
  }
  let isaRho = null;

  function compare(WW, ac, POH) {
    isaRho = (h) => WW.isa(h).rho;
    const model = WW.buildModel(ac);
    const D = model.prop.D;
    const lbPerGal = 6.0, kgPerLb = 0.45359237;
    const cruise = POH.cruise.map(([ft, rpm, mcp, kt, gph]) => {
      const c = cruiseAtRpm(WW, model, ft, rpm);
      const kgph = ac.bsfc / 3.6e9 * c.P * 3600;
      return { ft, rpm, ktP: kt, ktM: c.V / KT, mcpP: mcp, mcpM: 100 * c.P / POH.mcpW, gphP: gph, gphM: kgph / (lbPerGal * kgPerLb) };
    });
    const cp = cpPoints(POH, D).map((p) => Object.assign(p, { CpM: WW.bemtPoint(p.J, model.prop.blade, 0).CP }));
    const climb = POH.climb.map(([ft, kias, fpm]) => {
      const h = ft * FT, atm = WW.isa(h);
      const tas = kiasToKcas(POH.cal, kias) * KT / Math.sqrt(atm.sigma);
      const env = WW.envelopeAt(model, h);
      return { ft, kias, fpmP: fpm, fpmAtPoh: WW.levelPoint(model, h, tas).roc / FPM, fpmBest: env.rocMax / FPM,
        vyKeas: env.vy * Math.sqrt(atm.sigma) / KT };
    });
    const ceil = WW.ceilings(model);
    const envSL = WW.envelopeAt(model, 0);
    // take-off and landing along the ISA temperature line (handbook columns interpolated)
    const tempAt = (ft) => 15 - 0.0019812 * ft;
    const colInterp = (vals, tC) => {
      const T = POH.fieldTempsC, f = Math.max(0, Math.min(T.length - 1.0001, (tC - T[0]) / (T[1] - T[0]))), i = Math.floor(f), u = f - i;
      return vals[i] * (1 - u) + vals[i + 1] * u;
    };
    const field = POH.takeoff.map((row, k) => {
      const ft = row[0], tC = tempAt(ft), fp = WW.fieldPerformance(model, ft * FT), ld = POH.landing[k];
      return { ft, tC,
        toRollP: colInterp(row[1], tC), toTotP: colInterp(row[2], tC), ldRollP: colInterp(ld[1], tC), ldTotP: colInterp(ld[2], tC),
        toRollM: fp.takeoff.groundRoll / FT, toTotM: fp.takeoff.total / FT, ldRollM: fp.landing.groundRoll / FT, ldTotM: fp.landing.total / FT };
    });
    const vn = WW.vnDiagram(model, 0);
    const stat = WW.propOperate(model.prop, ac.powerSL, 1, 0, WW.RHO0, 'full');
    // weight and balance: handbook sample loading run through the same weightBalance() code, in
    // handbook units (inches, pounds; take-off = ramp minus start/taxi fuel), then model checks
    const P = POH.wb, pm = (inch) => 100 * (inch - P.leMacIn) / P.macIn, it = P.sample.items;
    const arm = (i) => it[i][2] * 1000 / it[i][1];
    const fuelLb = it[1][1] + it[5][1], fuelArm = (it[1][2] + it[5][2]) * 1000 / fuelLb;
    const sampleAc = { massEmpty: it[0][1], xEmpty: arm(0), massFront: it[2][1], xFront: arm(2), massRear: it[3][1], xRear: arm(3),
      massBag: it[4][1], xBag: arm(4), massFuel: fuelLb, xFuel: fuelArm, massReserve: fuelLb,
      mtow: P.normal.mtowLb, cgFwdLight: pm(P.normal.fwdLightIn), massFwdBreak: P.normal.breakLb, cgFwdMtow: pm(P.normal.fwdMtowIn), cgAft: pm(P.normal.aftIn) };
    const sample = WW.weightBalance(sampleAc, P.macIn, P.leMacIn).to;
    const xFw = model.stab.xLeMac - P.leMacIn * IN;          // model position of the handbook datum
    const toIn = (x) => (x - xFw) / IN;
    const wbm = model.wb;
    // dynamic stability: our estimated derivatives against the published set, and the modes
    // from each set at the same flight condition with the same inertias
    function dynCompare() {
      const own = WW.dynamicModes(model, ac.altitude, ac.cruiseTAS);
      const ref = WW.dynamicModes(model, ac.altitude, ac.cruiseTAS, { lon: POH.deriv.lon, lat: POH.deriv.lat });
      const SLUG_FT2 = 1.3558179, I = POH.deriv.inertiaSlugFt2, mRef = I.weightLb * LB;
      const inertia = { Ixx: I.Ixx * SLUG_FT2 * model.mass / mRef, Iyy: I.Iyy * SLUG_FT2 * model.mass / mRef, Izz: I.Izz * SLUG_FT2 * model.mass / mRef };
      return { own, ref, refDer: POH.deriv, inertiaRefScaled: inertia, source: POH.deriv.source };
    }
    const wb = {
      sample: { lb: sample.m, cgIn: sample.x, ok: sample.ok, pohLb: P.sample.takeoff[0], pohCgIn: P.sample.takeoff[1] * 1000 / P.sample.takeoff[0] },
      macIn: model.geom.mac / IN, pohMacIn: P.macIn,
      toLb: wbm.to.m / LB, toCgIn: toIn(wbm.to.x), ldgCgIn: toIn(wbm.landing.x),
      fwdLimitIn: toIn(model.stab.xLeMac + wbm.to.fwdLimit / 100 * model.geom.mac), aftLimitIn: toIn(model.stab.xLeMac + ac.cgAft / 100 * model.geom.mac),
      npIn: toIn(model.stab.xNp), npPct: model.stab.npPctMac, aftPohPct: pm(P.normal.aftIn), smAft: model.stab.smAftLimit,
    };
    const rms = (arr, a, b) => Math.sqrt(arr.reduce((s, p) => s + Math.pow(p[a] - p[b], 2), 0) / arr.length);
    return {
      cruise, cp, climb, field, wb, dyn: dynCompare(),
      limits: { poh: POH.limits, vc: vn.vc / KT, vne: vn.vne / KT, va: vn.va / KT, nPos: vn.nPos, nNeg: vn.nNeg },
      staticRpm: { poh: POH.staticRpm, model: stat.rpm, thrust: stat.T },
      ceiling: { poh: POH.ceilingFt, model: ceil.service / FT },
      stall: { poh: POH.stallKCAS.up, model: envSL.vsEAS / KT },
      rms: {
        kt: rms(cruise, 'ktM', 'ktP'), mcp: rms(cruise, 'mcpM', 'mcpP'), gph: rms(cruise, 'gphM', 'gphP'),
        cpPct: 100 * Math.sqrt(cp.reduce((s, p) => s + Math.pow((p.CpM - p.Cp) / p.Cp, 2), 0) / cp.length),
        fpm: rms(climb, 'fpmBest', 'fpmP'),
      },
    };
  }

  const API = { compare, cruiseAtRpm, cpPoints: (WW, POH, D) => { isaRho = (h) => WW.isa(h).rho; return cpPoints(POH, D); }, kiasToKcas };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.WW_VAL = API;
})(typeof self !== 'undefined' ? self : this);

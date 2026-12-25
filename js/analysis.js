/*
 * One analysis of a whole design: air loads from the lattice, stress and flutter from the structure, and what
 * the simulator needs from both. The bench (bench numbers) stays with physics.js; this file joins the other three.
 * Runs in the browser (window.WWAnalysis) and in Node (module.exports).
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, G0 = 9.80665, RHO0 = 1.225;
  const W = node ? require('./physics.js') : root.WW, AF = node ? require('./airfoil.js') : root.WWAirfoil, L = node ? require('./lattice.js') : root.WWLattice, S = node ? require('./structure.js') : root.WWStructure;

  /** Kulfan weights of the wing section. */
  const shapes = {};
  const sectionOf = (ac) => (ac.foil ? W.parseFoil(ac.foil).k : shapes[ac.naca] || (shapes[ac.naca] = AF.naca(ac.naca)));

  /** Lattice at cruise Mach number about the take-off centre of gravity. r = W.analyse(ac). */
  function lattice(ac, r, o) { return L.ofAircraft(ac, r.model.geom, r.model.wb.to.x, AF, sectionOf(ac), Object.assign({ mach: r.cruise.mach }, o)); }

  /** Structural model with its masses. The wing tanks count as empty for strength: fuel in the wing relieves it. */
  function structure(ac, r) { const M = S.ofAircraft(ac, r.model.geom, AF, sectionOf(ac)); return { M, mass: S.masses(M, S.fuelOf(ac, 0)) }; }

  /** The wing at speed V (EAS) and load factor n at maximum take-off mass, with its own twist fed back into the air load. */
  function loadCase(ac, lat, st, V, n, o) {
    const q = 0.5 * RHO0 * V * V, CL = n * ac.mtow * G0 / (q * ac.area), strips = lat.strips; let s0 = {}, z, x, shape = null;
    for (let i = 0; i < (o && o.rigid ? 1 : 2); i++) {
      if (shape) { const ys = st.M.ys, d = new Float64Array(strips.length); strips.forEach((s, j) => { if (s.name !== 'wing') return; const y = Math.abs(s.y); let k = 0; while (k < ys.length - 2 && y > ys[k + 1]) k++; const f = Math.max(0, (y - ys[k]) / (ys[k + 1] - ys[k])); d[j] = shape[k].twist + f * (shape[k + 1].twist - shape[k].twist); }); s0 = { decamber: d }; }
      x = lat.run(L.trim(lat, CL, s0)); z = S.solve(st.M, { air: S.airLoad(lat, x, q), n, mass: st.mass }, { eta: z ? z.eta : o && o.eta }); shape = S.shape(st.M, z.u);
    }
    return { V, n, q, aero: x, sol: z, shape, res: S.reserves(st.M, z) };
  }

  /** Corner cases of the flight envelope (V-n diagram, CS/FAR 23.333 to 23.341). */
  function corners(r) {
    const v = r.vn; return [{ name: 'Pull-up at manoeuvring speed', V: v.va, n: v.nPos }, { name: 'Pull-up at dive speed', V: v.vd, n: v.nPos }, { name: 'Upward gust at cruise', V: v.vc, n: v.gust.vc.up },
      { name: 'Push-over at manoeuvring speed', V: v.va, n: v.nNeg }, { name: 'Downward gust at cruise', V: v.vc, n: v.gust.vc.down }];
  }
  const envelope = (ac, r, lat, st) => corners(r).map((c) => Object.assign(c, loadCase(ac, lat, st, c.V, c.n)));

  /** Load factor at which the wing gives way at speed V: sign +1 or -1. */
  function breaking(ac, lat, st, V, sign, guess) {
    let n = guess || sign * 4, c, eta; for (let i = 0; i < 5; i++) { c = loadCase(ac, lat, st, V, n, { eta }); eta = c.sol.eta; const k = c.res.ultimate; if (Math.abs(k - 1) < 0.01) break; n *= Math.max(0.3, Math.min(3, k)); } return { n, what: c.res.what, at: c.res.at, sol: c };
  }

  /** Wing modes, and flutter and divergence speed (EAS, sea level) up to vmax. */
  function dynamics(ac, lat, st, vmax, o) {
    const mass = S.masses(st.M, S.fuelOf(ac, (o && o.fuel) || 0)), md = S.modes(st.M, mass, 5), a = lat.run({ alpha: 0.05 }), b = lat.run({ alpha: 0 }), ys = st.M.ys;
    const strips = []; lat.strips.forEach((s, i) => {
      if (s.name !== 'wing' || s.y < ys[0]) return; let k = 0; while (k < ys.length - 2 && s.y > ys[k + 1]) k++; const f = (s.y - ys[k]) / (ys[k + 1] - ys[k]), at = (m, c) => m.shape[k][c] + f * (m.shape[k + 1][c] - m.shape[k][c]);
      strips.push({ b: s.c / 2, dy: s.w, e: (a.cl[i] - b.cl[i]) / 0.05 / (2 * Math.PI), h: md.map((m) => at(m, 'h')), t: md.map((m) => at(m, 'twist')) });
    });
    return Object.assign({ modes: md, mass }, S.flutter({ w: md.map((m) => m.w), strips }, RHO0, vmax, 60));
  }

  /**
   * Lightest spar and skin that carry 1.5 times the envelope with 2 % to spare, solved at that load because wrinkled skin
   * makes the stresses grow faster than the load. Yields { set, mass, reserve } while it searches (a generator, so that a
   * page can draw in between) and returns the settings found.
   */
  const GAUGES = [0.5, 0.6, 0.8, 1.0, 1.2, 1.6, 2.0, 2.5, 3.2];
  function* size(ac, r) {
    const lat = lattice(ac, r), c = corners(r), up = c.slice(0, 3).reduce((a, b) => (b.n > a.n + 0.05 ? b : a)), down = c.slice(3).reduce((a, b) => (b.n < a.n ? b : a)); let best = null;
    for (const g of GAUGES) {
      const t = Object.assign({}, ac, { stSkin: g, stWeb: Math.max(0.5, best ? best.set.stWeb * 0.8 : 0.5), stCap: best ? best.set.stCap : 200, stStrut: ac.stStrut || S.DEFAULTS.stStrut }); let ok = false, st, eta = [], w;
      for (let i = 0; i < 14; i++) {
        st = structure(t, r); const res = [up, down].map((q, j) => { const x = loadCase(t, lat, st, q.V, 1.5 * q.n, { rigid: true, eta: eta[j] }); eta[j] = x.sol.eta; return x.res; }), k = (f) => Math.min(...res.map(f)); w = k((x) => Math.min(x.ultimate, 1.5 * x.yield)) / 1.02; yield { set: t, mass: st.mass.total, reserve: w };
        const least = (kind) => Math.min(...res.map((x) => Math.min(...(kind === 'web' || kind === 'skin' ? x.quad.filter((_, n) => st.M.quads[n].kind === kind) : x.rod)))) / 1.02, web = least('web'), skin = least('skin'), rod = least('rod'), strut = st.M.strut ? Math.min(...res.map((x) => (x.what.startsWith('strut') ? x.ultimate : 9))) / 1.02 : 9;
        if (skin < 1 && t.stCap > 60 && i > 6) break;
        const now = Math.min(web, skin, rod, strut); ok = now >= 0.995; if (ok && (rod < 1.05 || t.stCap <= 60)) break;
        if (web < 1) t.stWeb = Math.min(6, t.stWeb * Math.min(1.6, 1.02 / web)); if (strut < 1) t.stStrut *= 1.03 / strut;
        const need = Math.min(rod, skin); if (need < 0.995 || need > 1.05) t.stCap = Math.max(60, Math.min(6000, t.stCap * Math.max(0.5, Math.min(2.2, Math.pow(1 / need, need < 1 ? 1.4 : 1.1))))); if (need > 1.05 && t.stCap <= 60 && web >= 1 && strut >= 1) { ok = true; break; }
      }
      if (ok) { const m = st.mass.total; if (best && m > best.mass) break; best = { mass: m, set: { stSkin: g, stWeb: +t.stWeb.toFixed(2), stCap: Math.ceil(t.stCap), stStrut: Math.ceil(t.stStrut) } }; }
    }
    return best;
  }

  /**
   * What the simulator needs: derivatives at the cruise point in the simulator's (Nelson's) signs, the same set for
   * W.dynamicModes, and the strength of the wing. Load factors are for the mass that is flown (the wing breaks at a load, not at a g).
   */
  function forFlight(ac, r, o) {
    const lat = (o && o.lat) || lattice(ac, r), st = (o && o.st) || structure(ac, r), d = L.derivatives(lat, L.trim(lat, r.cruise.CL)), core = r.dyn.der.lon, u = d.CYdr < 0 ? -1 : 1, v = r.vn, k = ac.mtow / r.model.mass;
    const lon = { CLa: d.CLa, Cma: d.Cma, CLq: d.CLq, Cmq: d.Cmq, CLde: d.CLde, Cmde: d.Cmde, CDa: core.CDa * d.CLa / core.CLa }, side = { CYb: d.CYb, Clb: d.Clb, Cnb: d.Cnb, CYp: d.CYp, Clp: d.Clp, Cnp: d.Cnp, CYr: d.CYr, Clr: d.Clr, Cnr: d.Cnr };
    const up = breaking(ac, lat, st, v.va, 1, 1.5 * v.nPos), down = breaking(ac, lat, st, v.va, -1, 1.5 * v.nNeg), dyn = dynamics(ac, lat, st, 2 * v.vd), tip = up.sol.shape[up.sol.shape.length - 1].h;
    return { lon, lat: side, controls: { CYdr: u * d.CYdr, Cldr: u * d.Cldr, Cndr: u * d.Cndr, yawPerRoll: d.Cnda / d.Clda },
      struct: { limit: [v.nPos * k, v.nNeg * k], breaks: [up.n * k, down.n * k], where: [up.what, down.what], vd: v.vd, vf: Math.min(dyn.vf || Infinity, dyn.vd || Infinity), hz: dyn.modes[0].hz, tip: tip / (up.n * k), wing: 2 * st.mass.total } };
  }

  const API = { sectionOf, lattice, structure, loadCase, corners, envelope, breaking, dynamics, size, forFlight };
  root.WWAnalysis = API;
  if (node) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

/*
 * Pressure, speed and temperature of the air around the aircraft, in real units at any altitude.
 *
 * The panel methods (flow2d.js, lattice.js, body.js) give an incompressible pressure coefficient. Here it gets its
 * compressibility correction (Karman and Tsien) and becomes pressure, temperature, speed and Mach number through the
 * isentropic relations of a perfect gas, from the standard atmosphere at the chosen height. Close to the surface and in
 * the wake friction slows the air and warms it: boundary layer from the airfoil analysis, temperature with a recovery
 * factor of 0.89. The surface is taken as insulated and the air as dry.
 *
 * Runs in the browser (window.WWField) and in Node (module.exports).
 */
(function (root) {
  'use strict';
  const G = 1.4, R = 287.05287, CP = G * R / (G - 1), RECOVERY = 0.89;

  /** Outside air and flight condition. W: physics.js, h [m], V true airspeed [m/s]. */
  function air(W, h, V) {
    const s = W.isa(h), M = V / s.a, k = 1 + 0.2 * M * M;
    return { h, V, T: s.T, p: s.p, rho: s.rho, a: s.a, mu: s.mu, M, q: 0.5 * s.rho * V * V, T0: s.T * k, p0: s.p * Math.pow(k, 3.5) };
  }
  /** Pressure coefficient at Mach M from the incompressible one. The rule breaks down in extreme suction, where its divisor
   *  passes zero: held above zero there, it stays suction, and state() stops it at the lowest pressure. */
  function karmanTsien(cp, M) { const b = Math.sqrt(Math.max(0.05, 1 - M * M)); return cp / Math.max(0.05, b + M * M / (1 + b) * cp / 2); }

  /**
   * State of the air where the incompressible pressure coefficient is cp. slow = speed over that of the frictionless flow
   * at the same place (below 1 in a boundary layer or a wake). out: { cp, p, T, V, M }.
   */
  function state(A, cp, slow, out) {
    const o = out || {}, c = karmanTsien(cp, A.M), low = 0.05 * A.p, p = Math.max(low, Math.min(A.p0, A.p + A.q * c)), Te = A.T0 * Math.pow(p / A.p0, (G - 1) / G), V2 = Math.max(0, 2 * CP * (A.T0 - Te)), f = slow == null ? 1 : slow;
    o.cp = p === low ? (low - A.p) / A.q : c; o.p = p; o.V = Math.sqrt(V2) * Math.abs(f); o.T = Te + (f === 1 ? 0 : RECOVERY * V2 * (1 - f * f) / (2 * CP)); o.M = o.V / Math.sqrt(G * R * o.T); return o;
  }

  /**
   * Boundary layer with momentum thickness th and shape factor H as a power law, u/ue = (y/d)^e: thickness d and exponent e
   * that give back the same th and H.
   */
  function layer(th, H) { const e = Math.max(0.06, (Math.min(9, H) - 1) / 2); return { e, d: th * (1 + e) * (1 + 2 * e) / e }; }

  /**
   * Air round an airfoil: flow = WWFlow2D.create(...) after solve(), sol = its result, op = AF.evaluate(..., { bl: true }),
   * alpha [deg]. at(bx, by, out) in body axes (chords) fills out.cp, out.slow and out.in (inside the airfoil); trail(bx)
   * is the height of the middle of the wake there.
   */
  function section(AF, k, flow, sol, op, alpha) {
    const P = flow.panels, N = P.length, X = AF.BL_X, f = [0, 0, 0], NEAR = 0.035, nT = 240, up = new Float64Array(nT + 1), lo = new Float64Array(nT + 1);
    for (let i = 0; i <= nT; i++) { const x = (i / nT) ** 2; up[i] = AF.surface(k, x, 1); lo[i] = AF.surface(k, x, -1); }
    const look = (t, x) => { const s = Math.sqrt(x) * nT, i = Math.min(nT - 1, Math.floor(s)); return t[i] + (s - i) * (t[i + 1] - t[i]); };
    // boundary layers, tabulated along the chord
    const bl = [op.upper, op.lower].map((s) => X.map((x, i) => layer(s.theta[i], s.H[i]))), blAt = (side, x) => { const L = bl[side > 0 ? 0 : 1], q = Math.max(0, Math.min(X.length - 1.001, x * X.length - 0.5)), i = Math.floor(q), t = q - i; return { d: L[i].d + t * (L[i + 1].d - L[i].d), e: L[i].e + t * (L[i + 1].e - L[i].e) }; };
    const dmax = Math.max(NEAR, ...bl[0].map((b) => b.d), ...bl[1].map((b) => b.d)) + 0.01, m = X.length - 1;
    // wake: a Gaussian dent in the speed. It starts with the momentum loss and shape of the two layers at the trailing edge,
    // ends with the momentum loss of the drag (cd / 2) and widens with the root of the distance, as measured wakes do
    const te = [op.upper, op.lower].map((s) => { const L = layer(s.theta[m], s.H[m]); return { th: s.theta[m], ds: s.theta[m] * Math.min(9, s.H[m]), y: L.d * (1 + L.e) / (2 * (2 + L.e)) }; }), th0 = te[0].th + te[1].th, ds0 = te[0].ds + te[1].ds, H0 = Math.max(1.05, Math.min(3.35, ds0 / th0)), mid = (te[0].ds * te[0].y - te[1].ds * te[1].y) / ds0, thW = Math.max(1e-4, op.cd / 2), P4 = Math.sqrt(4 * Math.PI);
    /** Depth A, width s and momentum thickness th of the wake, x chords behind the trailing edge. */
    const dent = (x) => { const th = thW + (th0 - thW) * Math.exp(-x / 0.2), h = 1 / (1 / (H0 - 1) + P4 * Math.sqrt(0.09 * th * x) / th); return { A: Math.SQRT2 * h / (1 + h), s: th * (1 + h) * (1 + h) / (P4 * h), th, mid }; };
    // the wake follows the streamline from the trailing edge, traced in tunnel axes (nose-up about the quarter chord)
    const ca = Math.cos(alpha * Math.PI / 180), sa = Math.sin(alpha * Math.PI / 180), w0 = flow.trace(alpha, 0.25 + 0.754 * ca, -0.754 * sa, 3.2), WX = w0.x.map((x, i) => 0.25 + (x - 0.25) * ca - w0.y[i] * sa), WY = w0.x.map((x, i) => (x - 0.25) * sa + w0.y[i] * ca);
    const trail = (x) => { const n = WX.length - 1; if (x <= WX[0]) return WY[0]; if (x >= WX[n]) return WY[n]; let a = 0, b = n; while (b - a > 1) { const c = (a + b) >> 1; if (WX[c] > x) b = c; else a = c; } return WY[a] + (WY[b] - WY[a]) * (x - WX[a]) / Math.max(1e-9, WX[b] - WX[a]); };
    function at(x, y, out) {
      flow.at(x, y, f); out.in = false; out.slow = 1; let cp = 1 - (f[0] * f[0] + f[1] * f[1]);
      if (x > 0 && x < 1 && y < look(up, x) && y > look(lo, x)) { out.in = true; out.cp = 1; return out; }
      if (f[2] < dmax) {
        // nearest panel, distance and place along it
        let best = 1e9, bi = 0, bs = 0; for (let i = 0; i < N; i++) { const p = P[i], dx = x - p.x, dy = y - p.y, s = Math.max(0, Math.min(p.L, dx * p.tx + dy * p.ty)), ex = dx - s * p.tx, ey = dy - s * p.ty, d = ex * ex + ey * ey; if (d < best) { best = d; bi = i; bs = s; } }
        const d = Math.sqrt(best), p = P[bi], q = bs / p.L - 0.5, j = Math.max(0, Math.min(N - 1, bi + (q > 0 ? 1 : -1))), t = Math.abs(q), dj = 0.5 * (p.L + P[j].L), cs = j === bi ? sol.cp[bi] : sol.cp[bi] + (sol.cp[j] - sol.cp[bi]) * Math.min(1, t * p.L / dj);
        if (d < NEAR) { flow.at(p.x + bs * p.tx + p.nx * NEAR, p.y + bs * p.ty + p.ny * NEAR, f); const far = 1 - (f[0] * f[0] + f[1] * f[1]), r = d / NEAR, on = x > 1 ? Math.max(0, 1 - (x - 1) / 0.03) : 1; cp = on * (cs + (far - cs) * r) + (1 - on) * cp; }
        if (x < 1) { const b = blAt(bi < N / 2 ? 1 : -1, p.x + bs * p.tx); if (d < b.d) out.slow = Math.pow(d / b.d, b.e); }
      }
      if (x >= 1) { const w = dent(x - 1); out.slow = Math.min(out.slow, 1 - Math.min(0.97, w.A) * Math.exp(-0.5 * ((y - trail(x) - w.mid) / w.s) ** 2)); }
      out.cp = Math.max(-12, cp); return out;
    }
    return { at, dent, trail, layerAt: blAt };
  }

  /**
   * Pressure coefficients on the skin of wing, tail and fin: every strip of the lattice gets the pressures of its section at
   * its own lift, angle and Reynolds number. lat = lattice, r = lat.runViscous(...), A = air(...); shapes and flows (panel
   * flows without a field) by the names wing, tail, fin. Returns at(strip, u, side) with u along the chord, side 1 above or
   * starboard, and low, the lowest value.
   */
  function skin(AF, net, lat, r, A, shapes, flows, o) {
    const beta = Math.sqrt(1 - A.M * A.M), S = lat.strips, out = [], tag = {}; let low = 0;
    S.forEach((s, i) => {
      const a = r.ae[i] * 180 / Math.PI, key = [s.name, s.c.toFixed(4), a.toFixed(4), r.cl[i].toFixed(5)].join(); if (tag[key]) { out.push(tag[key]); return; }
      const op = AF.evaluate(net, shapes[s.name], a, Math.max(5e4, A.rho * A.V * s.c / A.mu), Object.assign({ mach: A.M, bl: true }, o)), f = flows[s.name], sol = f.solve({ alpha: a, bl: op, cl: r.cl[i] * beta }), N = f.panels.length, h = N / 2, up = [], lo = [];
      for (let j = 0; j < h; j++) { up.push([f.panels[h - 1 - j].cx, s.q * sol.cp[h - 1 - j]]); lo.push([f.panels[h + j].cx, s.q * sol.cp[h + j]]); } sol.cp.forEach((v) => { low = Math.min(low, s.q * v); }); out.push(tag[key] = { up, lo, a, cl: r.cl[i] });
    });
    const read = (t, u) => { const n = t.length - 1; if (u <= t[0][0]) return t[0][1]; if (u >= t[n][0]) return t[n][1]; let a = 0, b = n; while (b - a > 1) { const c = (a + b) >> 1; if (t[c][0] > u) b = c; else a = c; } return t[a][1] + (t[b][1] - t[a][1]) * (u - t[a][0]) / (t[b][0] - t[a][0]); };
    return { strips: out, low, at: (i, u, side) => read(side > 0 ? out[i].up : out[i].lo, u) };
  }

  /** What can be drawn, with the unit shown. get(state, air) in that unit; the outside air is the middle of the colours. */
  const KT = 0.514444;
  const SHOW = {
    speed: { name: 'Speed', unit: 'kt', d: 0, get: (s) => s.V / KT, free: (A) => A.V / KT, low: 'slower', high: 'faster', mid: 'flight speed' },
    pressure: { name: 'Pressure', unit: 'hPa', d: 1, get: (s) => s.p / 100, free: (A) => A.p / 100, low: 'lower', high: 'higher' },
    temp: { name: 'Temperature', unit: '°C', d: 1, get: (s) => s.T - 273.15, free: (A) => A.T - 273.15, low: 'colder', high: 'warmer' },
    mach: { name: 'Mach number', brief: 'Mach', unit: '', d: 3, get: (s) => s.M, free: (A) => A.M, low: 'slower', high: 'faster', mid: 'flight Mach number' },
  };
  /** Round step so that lo to hi has about n of them. */
  function step(lo, hi, n) { const r = (hi - lo) / n, p = Math.pow(10, Math.floor(Math.log10(r))); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= r); }

  const API = { G, R, CP, air, karmanTsien, state, layer, section, skin, SHOW, step };
  root.WWField = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

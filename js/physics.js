/*
 * Wingwright physics core.
 * Pure functions, strict SI internally (m, m^2, kg, N, W, Pa, K, s, rad).
 * Runs in the browser (window.WW) and in Node (module.exports) for validation.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- constants
  const G0 = 9.80665;          // standard gravity, m/s^2
  const R_AIR = 287.05287;     // specific gas constant of air, J/(kg K)
  const GAMMA = 1.4;
  const T0 = 288.15;           // ISA sea-level temperature, K
  const P0 = 101325;           // ISA sea-level pressure, Pa
  const RHO0 = P0 / (R_AIR * T0);
  const LAPSE = -0.0065;       // troposphere lapse rate, K/m
  const H_TROP = 11000;        // tropopause (geopotential), m
  const H_MAX = 20000;         // top of model, m
  const T11 = T0 + LAPSE * H_TROP;
  const P11 = P0 * Math.pow(T11 / T0, -G0 / (LAPSE * R_AIR));
  const DEG = Math.PI / 180;

  // ------------------------------------------------------------ ISA atmosphere
  /** ICAO / US-1976 standard atmosphere, geopotential altitude h in m (0..20 km). */
  function isa(h) {
    if (!(h >= -500 && h <= H_MAX)) throw new RangeError('ISA altitude out of range: ' + h);
    let T, p;
    if (h <= H_TROP) {
      T = T0 + LAPSE * h;
      p = P0 * Math.pow(T / T0, -G0 / (LAPSE * R_AIR));
    } else {
      T = T11;
      p = P11 * Math.exp(-G0 * (h - H_TROP) / (R_AIR * T11));
    }
    const rho = p / (R_AIR * T);
    const mu = 1.458e-6 * Math.pow(T, 1.5) / (T + 110.4); // Sutherland
    const a = Math.sqrt(GAMMA * R_AIR * T);
    return { h, T, p, rho, mu, a, sigma: rho / RHO0 };
  }

  // ------------------------------------------------- NACA 4-digit thin airfoil
  function parseNaca(code) {
    const s = String(code).trim();
    if (!/^\d{4}$/.test(s)) return null;
    const m = +s[0] / 100, p = +s[1] / 10, t = +s.slice(2) / 100;
    if (m > 0 && (p <= 0 || p >= 1)) return null;
    if (t < 0.04 || t > 0.3) return null;
    return { code: s, m, p, t };
  }

  function simpson(f, a, b, n) {
    if (n % 2) n++;
    const h = (b - a) / n;
    let s = f(a) + f(b);
    for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
    return s * h / 3;
  }

  /**
   * Thin-airfoil theory for a NACA 4-digit mean line.
   * alpha_L0 = -(1/pi) Int dz/dx (cos th - 1) dth ; Cm_c/4 = (pi/4)(A2 - A1).
   */
  function thinAirfoil(code) {
    const af = parseNaca(code);
    if (!af) throw new Error('Invalid NACA 4-digit code: ' + code);
    if (af.m === 0) return { alphaL0: 0, cmc4: 0, A1: 0, A2: 0, t: af.t };
    const { m, p } = af;
    const slope = (th) => {
      const x = (1 - Math.cos(th)) / 2;
      return x < p ? 2 * m / (p * p) * (p - x) : 2 * m / ((1 - p) * (1 - p)) * (p - x);
    };
    const thp = Math.acos(1 - 2 * p); // kink of the mean line: integrate each side separately
    const I = (g) => simpson(g, 0, thp, 600) + simpson(g, thp, Math.PI, 600);
    const alphaL0 = -I((th) => slope(th) * (Math.cos(th) - 1)) / Math.PI;
    const A1 = 2 / Math.PI * I((th) => slope(th) * Math.cos(th));
    const A2 = 2 / Math.PI * I((th) => slope(th) * Math.cos(2 * th));
    return { alphaL0, cmc4: Math.PI / 4 * (A2 - A1), A1, A2, t: af.t };
  }

  /**
   * Wing section chosen in the test lab. It replaces ac.naca, which stays the section the other inputs belong to:
   * "name*18 Kulfan weights, _ between them*zero-lift angle [deg]*moment*thickness*profile drag over that of ac.naca".
   * Returns { name, k, alphaL0 [rad], cmc4, t, drag }, or null when there is none.
   */
  const foils = {};
  function parseFoil(s) {
    if (!s) return null;
    if (foils[s]) return foils[s];
    const p = String(s).split('*'), k = (p[1] || '').split('_').map(Number), v = p.slice(2).map(Number);
    if (p.length !== 6 || !/^[\p{L}\p{N} .,()+/-]{1,40}$/u.test(p[0]) || k.length !== 18 || !k.every((w) => Math.abs(w) <= 2)) return null;
    if (!(Math.abs(v[0]) <= 15 && Math.abs(v[1]) <= 0.4 && v[2] >= 0.04 && v[2] <= 0.3 && v[3] >= 0.2 && v[3] <= 5)) return null;
    return (foils[s] = { name: p[0], k, alphaL0: v[0] * DEG, cmc4: v[1], t: v[2], drag: v[3] });
  }
  const thickness = (ac) => (parseFoil(ac.foil) || parseNaca(ac.naca)).t;

  // ------------------------------------------------------------ wing geometry
  /** Straight-tapered wing with an unswept quarter-chord line. */
  function wingGeometry(span, area, taper) {
    const AR = span * span / area;
    const cr = 2 * area / (span * (1 + taper));
    const ct = taper * cr;
    const mac = 2 / 3 * cr * (1 + taper + taper * taper) / (1 + taper);
    const yMac = span / 6 * (1 + 2 * taper) / (1 + taper);
    return { span, area, taper, AR, cr, ct, mac, yMac };
  }

  // ------------------------------------------------------------ linear solver
  function solveLinear(A, b) {
    const n = b.length;
    const M = A.map((row, i) => row.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-14) throw new Error('Singular matrix');
      [M[c], M[piv]] = [M[piv], M[c]];
      for (let r = c + 1; r < n; r++) {
        const f = M[r][c] / M[c][c];
        if (f === 0) continue;
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n];
      for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
      x[r] = s / M[r][r];
    }
    return x;
  }

  // -------------------------------------------------- Prandtl lifting line
  /**
   * Glauert's solution of Prandtl's lifting-line equation for a symmetric wing.
   *   sum_n A_n sin(n th) [4b/(a0 c) + n/sin th] = alpha(th) - alpha_L0
   * Unknowns: odd A_n only. y = -(b/2) cos th.
   * Twist: local geometric angle = alpha_root + twist * |2y/b| (twist < 0 is washout).
   * The solution is linear in alpha_root: A_n = alpha_root * U_n + V_n.
   *
   * opts: { span, area, a0, alphaL0, twist (rad), chord(eta) [m], N }
   */
  function liftingLine(opts) {
    const b = opts.span, S = opts.area, a0 = opts.a0;
    const AR = b * b / S;
    const N = opts.N || 40;
    const n = (j) => 2 * j + 1;
    const M = [], rU = [], rV = [];
    for (let i = 1; i <= N; i++) {
      const th = i * Math.PI / (2 * N);
      const eta = Math.abs(Math.cos(th));
      const c = opts.chord(eta);
      const row = [];
      for (let j = 0; j < N; j++) {
        const nn = n(j);
        row.push(Math.sin(nn * th) * (4 * b / (a0 * c) + nn / Math.sin(th)));
      }
      M.push(row);
      rU.push(1);
      rV.push(opts.twist * eta - opts.alphaL0);
    }
    const U = solveLinear(M, rU);
    const V = solveLinear(M, rV);
    const piA = Math.PI * AR;

    const coeffs = (alpha) => U.map((u, j) => alpha * u + V[j]);
    const CL = (alpha) => piA * (alpha * U[0] + V[0]);
    const alphaForCL = (cl) => (cl / piA - V[0]) / U[0];
    const CDi = (alpha) => coeffs(alpha).reduce((s, A, j) => s + n(j) * A * A, 0) * piA;
    const CDiFromCL = (cl) => CDi(alphaForCL(cl));
    const spanEff = (cl) => (Math.abs(cl) < 1e-9 ? NaN : cl * cl / (piA * CDiFromCL(cl)));

    // local section lift coefficient at spanwise station eta = |2y/b| (0..1, exclusive of 1)
    const sectionParts = (eta) => {
      const th = Math.acos(eta);
      const c = opts.chord(eta);
      let su = 0, sv = 0;
      for (let j = 0; j < N; j++) {
        const s = Math.sin(n(j) * th);
        su += U[j] * s; sv += V[j] * s;
      }
      return { u: 4 * b * su / c, v: 4 * b * sv / c, c };
    };
    const sectionCl = (alpha, eta) => {
      const q = sectionParts(eta);
      return alpha * q.u + q.v;
    };

    /** Critical-section stall: the wing CL at which the first section reaches cl_max. */
    function stallOnset(clmax, stations) {
      const K = stations || 160;
      let best = { alpha: Infinity, eta: NaN };
      for (let k = 0; k < K; k++) {
        const eta = (k + 0.5) / K * 0.98; // avoid the singular tip station
        const q = sectionParts(eta);
        if (q.u <= 0) continue;
        const al = (clmax - q.v) / q.u;
        if (al < best.alpha) best = { alpha: al, eta };
      }
      return { alpha: best.alpha, eta: best.eta, CLmax: CL(best.alpha) };
    }

    return {
      AR, U, V, N,
      CLalpha: piA * U[0],
      CL0: piA * V[0],
      CL, alphaForCL, CDi, CDiFromCL, spanEff, sectionCl, stallOnset,
    };
  }

  /** Helmbold / DATCOM lift-curve slope for a low-speed unswept finite wing (per rad). */
  function helmbold(AR, a0) {
    return Math.PI * AR / (1 + Math.sqrt(1 + Math.pow(Math.PI * AR / a0, 2)));
  }

  // --------------------------------------------------- parasite drag buildup
  /** Prandtl-Schlichting turbulent flat-plate skin friction with Raymer's Mach term. */
  function cfTurbulent(Re, M) {
    return 0.455 / (Math.pow(Math.log10(Re), 2.58) * Math.pow(1 + 0.144 * M * M, 0.65));
  }
  const SKIN_K = 0.634e-5; // smooth paint roughness height, m (Raymer Table 12.5)
  function effectiveRe(rho, V, l, mu) {
    const Re = rho * V * l / mu;
    const Rcut = 38.21 * Math.pow(l / SKIN_K, 1.053);
    return Math.min(Re, Rcut);
  }
  function liftingSurfaceFF(tc, M, xcm) {
    return (1 + 0.6 / xcm * tc + 100 * Math.pow(tc, 4)) * (1.34 * Math.pow(Math.max(M, 1e-3), 0.18));
  }
  function fuselageWetted(L, D) {
    const f = L / D, slender = f > 2 ? f * Math.pow(1 - 2 / f, 2 / 3) * (1 + 1 / (f * f)) : 0;                    // Torenbeek
    // Torenbeek's fit falls to nothing at f = 2. An ellipsoid of the same length and width has more skin below f = 6.
    const g = Math.max(f, 1.0001), e = Math.sqrt(1 - 1 / (g * g));
    return Math.PI * D * D * Math.max(slender, 0.5 * (1 + g / e * Math.asin(e)));
  }

  /** Least trimmed lift carried on with. A CG far behind a short tail arm needs so much tail load that no lift is left. */
  const CL_FLOOR = 0.1;

  /** Component drag buildup, returns { cd0, parts:[{name, DA}] } where DA = D/q in m^2. */
  function parasiteDrag(ac, geom, atm, V) {
    const M = V / atm.a;
    const t = parseNaca(ac.naca).t;
    const parts = [];
    const foil = parseFoil(ac.foil);
    const comp = (name, swet, lref, FF, Q) => {
      const Re = effectiveRe(atm.rho, V, lref, atm.mu);
      const Cf = cfTurbulent(Re, M);
      parts.push({ name, swet, Re, Cf, FF, Q, DA: Cf * FF * Q * swet });
    };
    const sExp = Math.max(0.5 * ac.area, ac.area - geom.cr * ac.fusWidth);
    comp('Wing', sExp * (1.977 + 0.52 * t), geom.mac, liftingSurfaceFF(t, M, 0.3) * (foil ? foil.drag : 1), 1.0);
    comp('Fuselage', fuselageWetted(ac.fusLength, ac.fusWidth), ac.fusLength,
      1 + 60 / Math.pow(ac.fusLength / ac.fusWidth, 3) + ac.fusLength / ac.fusWidth / 400, 1.0);
    comp('Horizontal tail', ac.hArea * (1.977 + 0.52 * ac.hTc), ac.hArea / ac.hSpan,
      liftingSurfaceFF(ac.hTc, M, 0.3), 1.04);
    comp('Vertical tail', ac.vArea * (1.977 + 0.52 * ac.vTc), ac.vArea / ac.vHeight,
      liftingSurfaceFF(ac.vTc, M, 0.3), 1.04);
    parts.push({ name: 'Landing gear', DA: ac.gearDA });
    parts.push({ name: 'Struts, cooling, other', DA: ac.otherDA });
    const sum = parts.reduce((s, p) => s + p.DA, 0);
    const leak = 0.05 * sum; // leakage & protuberances (Raymer: ~2-10 %)
    parts.push({ name: 'Leakage & protuberances (5 %)', DA: leak });
    return { cd0: (sum + leak) / ac.area, parts };
  }

  // ------------------------------------------------------------- propulsion
  /** Gagg-Ferrar normally aspirated piston lapse: P/P0 = 1.132 sigma - 0.132. */
  function pistonLapse(sigma) { return Math.max(0, 1.132 * sigma - 0.132); }

  /**
   * Actuator-disk (momentum theory) propeller with a constant profile-loss factor.
   * Ideal power Pi = etaProfile * Pshaft = T (V + w), T = 2 rho A (V + w) w.
   */
  function propeller(Pshaft, V, rho, diameter, etaProfile) {
    const A = Math.PI * diameter * diameter / 4;
    const Pi = etaProfile * Pshaft;
    if (Pi <= 0) return { T: 0, w: 0, eta: 0, Pavail: 0 };
    const f = (w) => 2 * rho * A * (V + w) * (V + w) * w - Pi;
    let lo = 0, hi = 1;
    while (f(hi) < 0) hi *= 2;
    for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid; }
    const w = (lo + hi) / 2;
    const T = Pi / (V + w);
    return { T, w, eta: T * V / Pshaft, Pavail: T * V };
  }

  // ------------------------------------------------ blade-element propeller
  /*
   * Blade-element momentum theory (Glauert) with Prandtl tip loss, as set out in
   * McCormick, "Aerodynamics, Aeronautics and Flight Mechanics", 2nd ed. (1995), ch. 6.
   * Blade: constant geometric pitch P, so beta(x) = atan(P / (pi D x)), x = r/R.
   * Section: cl = a (alpha - alphaL0), cl capped at clmax, cd = cd0 + k (cl - clmd)^2,
   * with a flat-plate drag rise past stall. Compressibility is neglected: the Cessna 172S
   * handbook cruise data give the same Cp at equal J across tip Mach 0.63-0.83.
   * Results are non-dimensional: CT = T/(rho n^2 D^4), CP = P/(rho n^3 D^5), J = V/(n D).
   */
  const PROP_SECTION = { a: 5.7, cd0: 0.008, k: 0.0167, clmd: 0.4, clmax: 1.25 };
  const PROP_HUB = 0.2; // spinner radius / tip radius
  function propChordRatio(x, c75) { // c/D: mild linear taper, rounded tip; equals c75 at x = 0.75
    let c = c75 * (1.25 - x / 3);
    if (x > 0.9) c *= Math.sqrt(Math.max(0, 1 - Math.pow((x - 0.9) / 0.1, 2)));
    return c;
  }
  /** Activity factor per blade, AF = (1e5/16) * integral of (c/D) x^3 dx from hub to tip. */
  function propActivityFactor(c75) {
    return 1e5 / 16 * simpson((x) => propChordRatio(x, c75) * x * x * x, PROP_HUB, 1, 200);
  }

  function bemtPoint(J, blade, dBeta) {
    const S = PROP_SECTION, B = blade.blades, N = 24;
    const R = 0.5, Om = 2 * Math.PI, V = J; // D = 1, n = 1, rho = 1
    const pD = blade.pitchRatio, aL0 = blade.alphaL0;
    const dx = (1 - PROP_HUB) / N;
    let CT = 0, CQ = 0;
    for (let i = 0; i < N; i++) {
      const x = PROP_HUB + (i + 0.5) * dx, r = x * R, c = propChordRatio(x, blade.c75);
      const beta = Math.atan(pD / (Math.PI * x)) + (dBeta || 0);
      let wa = 0.05 * Om * r + 0.1 * V, wt = 0;
      let dT = 0, dQ = 0;
      for (let it = 0; it < 300; it++) {
        const Ua = V + wa, Ut = Om * r - wt;
        const W2 = Ua * Ua + Ut * Ut, phi = Math.atan2(Ua, Ut), alpha = beta - phi;
        let cl = S.a * (alpha - aL0), cd;
        const alphaStall = aL0 + S.clmax / S.a;
        // past stall: lift held at the stall value, drag rising towards flat-plate drag
        // C_D,max = 1.2 at 90 deg (Viterna & Corrigan 1982 form, sin^2 of angle from zero lift)
        const postStall = (clS, aS) => {
          const cdS = S.cd0 + S.k * Math.pow(clS - S.clmd, 2);
          const s2 = Math.pow(Math.sin(alpha - aL0), 2), s2s = Math.pow(Math.sin(aS - aL0), 2);
          return cdS + (1.2 - cdS) * Math.max(0, s2 - s2s) / (1 - s2s);
        };
        if (cl > S.clmax) { cl = S.clmax; cd = postStall(S.clmax, alphaStall); }
        else if (cl < -0.8) { cl = -0.8; cd = postStall(-0.8, aL0 - 0.8 / S.a); }
        else cd = S.cd0 + S.k * Math.pow(cl - S.clmd, 2);
        const Cn = cl * Math.cos(phi) - cd * Math.sin(phi), Cq = cl * Math.sin(phi) + cd * Math.cos(phi);
        const sphi = Math.max(Math.sin(phi), 1e-4);
        const F = 2 / Math.PI * Math.acos(Math.min(1, Math.exp(-B / 2 * (1 - x) / (x * sphi))));
        dT = B * 0.5 * W2 * c * Cn;            // per unit radius
        dQ = B * 0.5 * W2 * c * Cq * r;
        const Fm = Math.max(F, 0.05);
        const waN = Math.max(0, dT) / (4 * Math.PI * r * Math.max(Ua, 1e-3) * Fm);
        const wtN = dQ / r / (4 * Math.PI * r * Math.max(Ua, 1e-3) * Fm);
        const dw = Math.abs(waN - wa) + Math.abs(wtN - wt);
        wa += 0.25 * (waN - wa); wt += 0.25 * (wtN - wt);
        if (dw < 1e-7) break;
      }
      CT += dT * dx * R; CQ += dQ * dx * R;
    }
    const CP = Om * CQ;
    return { J, CT, CP, eta: CP > 0 ? CT * J / CP : 0 };
  }

  const J_GRID = []; for (let j = 0; j <= 56; j++) J_GRID.push(j * 0.025);
  const DB_GRID = []; for (let k = -6; k <= 12; k++) DB_GRID.push(k * 2.5 * DEG);
  const propCache = new Map();
  /** Ct(J), Cp(J) tables for a blade, at blade-angle offsets dBeta (one offset if fixed pitch). */
  function propTables(blade) {
    const key = [blade.blades, blade.pitchRatio, blade.c75, blade.alphaL0, blade.variable].join('|');
    if (propCache.has(key)) return propCache.get(key);
    const dbs = blade.variable ? DB_GRID : [0];
    const t = { dbs, J: J_GRID, CT: dbs.map((db) => J_GRID.map((J) => bemtPoint(J, blade, db).CT)) };
    t.CP = dbs.map((db) => J_GRID.map((J) => bemtPoint(J, blade, db).CP));
    if (propCache.size > 40) propCache.clear();
    propCache.set(key, t);
    return t;
  }
  function interpJ(row, J) {
    const h = 0.025, f = Math.max(0, Math.min(J_GRID.length - 1.0001, J / h)), i = Math.floor(f), u = f - i;
    return row[i] * (1 - u) + row[i + 1] * u;
  }
  function interpTable(t, J, db) {
    if (t.dbs.length === 1) return { CT: interpJ(t.CT[0], J), CP: interpJ(t.CP[0], J) };
    const h = 2.5 * DEG, f = Math.max(0, Math.min(t.dbs.length - 1.0001, (db - t.dbs[0]) / h)), i = Math.floor(f), u = f - i;
    return {
      CT: interpJ(t.CT[i], J) * (1 - u) + interpJ(t.CT[i + 1], J) * u,
      CP: interpJ(t.CP[i], J) * (1 - u) + interpJ(t.CP[i + 1], J) * u,
    };
  }

  /**
   * Engine + propeller operating point.
   * Fixed pitch: rpm settles where the full-throttle engine power (constant torque, so
   * P = P_rated * lapse * n / n_rated) equals the power the propeller absorbs, capped at
   * the rated rpm. Constant speed: rpm held at rated, blade angle set to absorb the power.
   * mode 'full' = full throttle; mode {T} = part throttle delivering thrust T.
   */
  function propOperate(prop, Prated, lapse, V, rho, mode) {
    const D = prop.D, nR = prop.rpm / 60, t = prop.tables;
    const Pfull = (n) => Prated * lapse * n / nR;
    const coeff = (n, db) => interpTable(t, V / (n * D), db);
    const out = (n, db) => {
      const c = coeff(n, db);
      const T = c.CT * rho * n * n * Math.pow(D, 4), P = c.CP * rho * n * n * n * Math.pow(D, 5);
      return { n, rpm: n * 60, J: V / (n * D), T, P, eta: P > 0 ? T * V / P : 0, dBeta: db, PfullAtN: Pfull(n) };
    };
    if (lapse <= 0) return { n: 0, rpm: 0, J: 0, T: 0, P: 0, eta: 0, dBeta: 0, PfullAtN: 0 };
    if (!prop.variable) {
      if (mode === 'full') {
        const g = (n) => out(n, 0).P - Pfull(n);
        if (g(nR) <= 0) return out(nR, 0);       // would overspeed: hold rated rpm
        return out(bisect(g, 0.15 * nR, nR, 30), 0);
      }
      const g = (n) => out(n, 0).T - mode.T;
      if (g(1.3 * nR) < 0) return Object.assign(out(1.3 * nR, 0), { short: true });
      return out(bisect(g, 0.05 * nR, 1.3 * nR, 30), 0);
    }
    const lo = t.dbs[0], hi = t.dbs[t.dbs.length - 1];
    if (mode === 'full') {
      const g = (db) => out(nR, db).P - Pfull(nR);
      if (g(hi) < 0) return out(nR, hi);
      if (g(lo) > 0) return out(nR, lo);
      return out(nR, bisect(g, lo, hi, 26));
    }
    const nC = prop.cruiseRpm / 60; // governed cruise rpm
    const g = (db) => out(nC, db).T - mode.T;
    if (g(hi) < 0) return Object.assign(out(nC, hi), { short: true });
    if (g(lo) > 0) return out(nC, lo);
    return out(nC, bisect(g, lo, hi, 26));
  }

  // -------------------------------------------------------------- utilities
  function goldenMin(f, a, b, tol) {
    const g = (Math.sqrt(5) - 1) / 2;
    let c = b - g * (b - a), d = a + g * (b - a), fc = f(c), fd = f(d);
    while (b - a > (tol || 1e-4)) {
      if (fc < fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = f(c); }
      else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = f(d); }
    }
    const x = (a + b) / 2;
    return { x, f: f(x) };
  }
  function bisect(f, a, b, iters) {
    let fa = f(a);
    for (let k = 0; k < (iters || 80); k++) {
      const m = (a + b) / 2, fm = f(m);
      if ((fm > 0) === (fa > 0)) { a = m; fa = fm; } else b = m;
    }
    return (a + b) / 2;
  }

  // --------------------------------------------------------------- wing weight
  /*
   * Wing structure mass [kg], Raymer's general-aviation statistical equation (Aircraft Design, ch. 15;
   * lb, ft): W = 0.036 S^0.758 W_fw^0.0035 A^0.6 q^0.006 taper^0.04 (100 t/c)^-0.3 (N_z W_dg)^0.49, unswept,
   * N_z = 1.5 n+ (23.337), W_dg = maximum take-off mass. The fuel and dynamic-pressure factors are held
   * at their C172S cruise value, 1.02 each, so that loading and cruise speed do not change the wing.
   */
  function wingMass(ac) {
    const lb = ac.mtow / 0.45359237, nz = 1.5 * Math.min(3.8, 2.1 + 24000 / (lb + 10000));
    const tc = Math.max(thickness(ac), 0.01);
    return 0.45359237 * 0.036 * Math.pow(ac.area / 0.09290304, 0.758) * 1.02 * Math.pow(ac.span * ac.span / ac.area, 0.6) * 1.02 *
      Math.pow(ac.taper, 0.04) * Math.pow(100 * tc, -0.3) * Math.pow(nz * lb, 0.49);
  }
  /** Estimated wing mass change from the preset's own wing (ac.wingRef), 0 when switched off. The entered
   *  empty mass already contains the original wing, so only the difference is added. ac.stK: mass of the
   *  structure chosen in the test lab over that of the preset's structure, from the finite-element model.
   *  The original wing is no more than WING_MOST of the entered empty mass (14 to 35 % in the presets). For a lighter
   *  aircraft the estimate shrinks in proportion, so that a smaller wing never takes off more than was there. */
  const WING_MOST = 0.45;
  function wingMassDelta(ac) {
    if (!ac.wingWeight || !ac.wingRef) return 0;
    const ref = wingMass(ac.wingRef);
    return (wingMass(ac) * (ac.stK || 1) - ref) * Math.min(1, WING_MOST * ac.massEmpty / ref);
  }

  // -------------------------------------------------------- weight and balance
  /*
   * Loading from discrete stations: m = sum(m_i), x_cg = sum(m_i x_i)/m. Stations are metres aft of
   * the nose; CG is also given in % of the wing MAC, (x - x_LE,MAC)/c_MAC.
   * CG envelope (normal-category style, as in the C172S handbook): forward limit cgFwdLight
   * (% MAC) at or below massFwdBreak, straight line to cgFwdMtow at mtow; aft limit cgAft at all
   * masses; maximum take-off mass mtow. Three conditions are checked: take-off (all fuel),
   * landing (fuel burned down to the reserve) and zero fuel.
   */
  function weightBalance(ac, mac, xLeMac) {
    const wingDelta = wingMassDelta(ac), body = ac.bdMass || 0;                    // body: another fuselage structure, from the test lab
    const items = [
      { k: 'empty', m: ac.massEmpty + body, x: body ? (ac.massEmpty * ac.xEmpty + body * 0.42 * ac.fusLength) / (ac.massEmpty + body) : ac.xEmpty },
      { k: 'front', m: ac.massFront, x: ac.xFront },
      { k: 'rear', m: ac.massRear, x: ac.xRear },
      { k: 'bag', m: ac.massBag, x: ac.xBag },
      { k: 'fuel', m: ac.massFuel, x: ac.xFuel },
      { k: 'wing', m: wingDelta, x: xLeMac + 0.4 * mac },          // wing structure CG at 40 % MAC (Raymer)
    ];
    const pct = (x) => 100 * (x - xLeMac) / mac;
    const sum = (list) => {
      const m = list.reduce((s, i) => s + i.m, 0), mx = list.reduce((s, i) => s + i.m * i.x, 0);
      const x = m > 0 ? mx / m : NaN;
      return { m, moment: mx, x, pct: pct(x) };
    };
    const fwdLimitAt = (m) => {
      if (m <= ac.massFwdBreak || ac.mtow <= ac.massFwdBreak) return ac.cgFwdLight;
      return ac.cgFwdLight + (ac.cgFwdMtow - ac.cgFwdLight) * (m - ac.massFwdBreak) / (ac.mtow - ac.massFwdBreak);
    };
    const check = (c) => {
      c.fwdLimit = fwdLimitAt(c.m);
      c.aftLimit = ac.cgAft;
      c.fwdOk = c.pct >= c.fwdLimit - 1e-9;
      c.aftOk = c.pct <= c.aftLimit + 1e-9;
      c.massOk = c.m <= ac.mtow + 1e-9;
      c.ok = c.fwdOk && c.aftOk && c.massOk;
      return c;
    };
    const burn = Math.max(0, ac.massFuel - Math.min(ac.massReserve, ac.massFuel));
    const to = check(sum(items));
    const landing = check(sum(items.map((i) => (i.k === 'fuel' ? { k: 'fuel', m: i.m - burn, x: i.x } : i))));
    const zfm = check(sum(items.filter((i) => i.k !== 'fuel')));
    const mLow = Math.min(ac.massFwdBreak, zfm.m, ac.massEmpty + body + wingDelta) * 0.95;
    const envelope = [[ac.cgFwdLight, mLow], [ac.cgFwdLight, Math.min(ac.massFwdBreak, ac.mtow)], [ac.cgFwdMtow, ac.mtow],
      [ac.cgAft, ac.mtow], [ac.cgAft, mLow], [ac.cgFwdLight, mLow]];
    return { items, wingDelta, to, landing, zfm, burn, fwdLimitAt, envelope, pct, mtowMargin: ac.mtow - to.m, xLeMac, mac };
  }

  // -------------------------------------------------------- aircraft model
  /**
   * Build the altitude-independent part of the model (geometry, lifting line, stability).
   */
  function buildModel(ac) {
    const geom = wingGeometry(ac.span, ac.area, ac.taper);
    const af = parseFoil(ac.foil) || thinAirfoil(ac.naca);
    const llt = liftingLine({
      span: ac.span, area: ac.area, a0: ac.a0, alphaL0: af.alphaL0,
      twist: ac.washoutDeg * DEG,
      chord: (eta) => geom.cr * (1 - (1 - ac.taper) * eta),
    });
    const stall = llt.stallOnset(ac.clmax);
    const CLmaxClean = stall.CLmax;
    const CLmaxFlap = CLmaxClean + flapDCL(ac);

    // fuselage lift-carryover / span-efficiency factor (Kroo) and viscous drag-due-to-lift
    const sFus = 1 - 2 * Math.pow(ac.fusWidth / ac.span, 2);
    const K_VISC = 0.38;

    // static stability: stick-fixed neutral point of wing + tail (no fuselage term), the CG at which
    // their lift increments balance: h_n = h_ac + eta_t V_H (a_t/a)(1 - de/da), a = whole-aircraft slope
    const ARh = ac.hSpan * ac.hSpan / ac.hArea;
    const aT = helmbold(ARh, ac.a0);
    const aW = llt.CLalpha;
    const downwash = 2 * aW / (Math.PI * llt.AR);
    const etaT = 0.9;
    const VH = ac.hArea * ac.hArm / (ac.area * geom.mac);
    const kT = etaT * (ac.hArea / ac.area) * (aT / aW) * (1 - downwash); // tail / wing lift-curve slope
    const npShift = kT / (1 + kT) * ac.hArm / geom.mac;     // fraction of MAC aft of wing a.c.
    const xAc = ac.xWing;                                   // unswept quarter chord => a.c. at x_qc
    const xNp = xAc + npShift * geom.mac;
    const xLeMac = xAc - 0.25 * geom.mac;
    const wb = weightBalance(ac, geom.mac, xLeMac);
    const SM = (xNp - wb.to.x) / geom.mac;

    const mass = wb.to.m;

    // longitudinal trim (wing + tail, moments about the CG; thrust line through the CG; fuselage
    // pitching moment neglected). Tail lift Lt = (W d + q S c Cm_ac)/l_t with d = x_cg - x_ac and
    // l_t the a.c.-to-a.c. tail arm, so the wing carries CL_w = CL (1 - d/l_t) - c Cm_ac/l_t.
    const trim = {
      d: wb.to.x - xAc, lt: ac.hArm, cm: af.cmc4, cbar: geom.mac,
      tau: elevatorTau(surfacesOf(ac).elevChord),
      it: (ac.tailIncDeg || 0) * DEG,
    };
    trim.wingCL = (CL) => CL * (1 - trim.d / trim.lt) - trim.cbar * trim.cm / trim.lt;
    trim.airplaneCL = (CLw) => (CLw + trim.cbar * trim.cm / trim.lt) / (1 - trim.d / trim.lt);
    const prop = {
      D: ac.propDiam, rpm: ac.propRpm, cruiseRpm: ac.propCruiseRpm || ac.propRpm,
      variable: ac.propType === 'cs', blades: ac.propBlades,
      blade: { blades: ac.propBlades, pitchRatio: ac.propPitch / ac.propDiam, c75: ac.propC75,
               alphaL0: ac.propAlphaL0Deg * DEG, variable: ac.propType === 'cs' },
    };
    prop.tables = propTables(prop.blade);
    prop.AF = propActivityFactor(ac.propC75);
    return {
      ac, geom, af, llt, stall, CLmaxClean, CLmaxFlap, sFus, K_VISC, prop, trim,
      CLmaxTrim: Math.max(CL_FLOOR, trim.airplaneCL(CLmaxClean)), CLmaxFlapTrim: Math.max(CL_FLOOR, trim.airplaneCL(CLmaxFlap)),
      stab: { ARh, aT, aW, downwash, etaT, VH, npShift, xAc, xNp, SM, xLeMac,
              npPctMac: 100 * (xNp - xLeMac) / geom.mac,
              smAftLimit: (xNp - xLeMac) / geom.mac - ac.cgAft / 100,
              smFwdLimit: (xNp - xLeMac) / geom.mac - ac.cgFwdLight / 100 },
      wb, mass, W: mass * G0,
    };
  }

  /** Total drag coefficient at a lift coefficient, for a given CD0. */
  function dragCoeff(model, CL, cd0) {
    return cd0 + model.llt.CDiFromCL(CL) / model.sFus + model.K_VISC * cd0 * CL * CL;
  }

  /** Steady level-flight point at altitude h, true airspeed V, weight W. */
  /*
   * Primary control surfaces. A design without these inputs has the sizes below: chords as a share of the surface they
   * are hinged to, aileron ends as a share of the semi-span, travel in degrees (Cessna 172 travel, UIUC model).
   * The flaps fill the wing inboard of the ailerons, so longer ailerons leave less flap.
   */
  const SURFACES = { ailChord: 0.26, ailIn: 0.54, ailOut: 0.95, elevChord: 0.4, rudChord: 0.4, elevMax: 28, ailMax: 20, rudMax: 16 };
  function surfacesOf(ac) { const o = {}; for (const k in SURFACES) o[k] = ac[k] == null ? SURFACES[k] : ac[k]; return o; }
  /** Flapped wing area over that of the standard flap, which ends at 54 % of the semi-span. */
  function flapShare(ac) {
    const y0 = Math.min(0.5, ac.fusWidth / ac.span), F = (y) => y - (1 - ac.taper) * y * y / 2;
    return Math.max(0, (F(surfacesOf(ac).ailIn) - F(y0)) / (F(SURFACES.ailIn) - F(y0)));
  }
  function flapDCL(ac) { return ac.flapDCLmax * flapShare(ac); }
  /**
   * Hinge moment of a plain flap of chord ratio E from thin-airfoil theory (Glauert), per rad and on the flap's own
   * chord: a = dCh/dalpha, d = dCh/ddelta. Their ratio says how far a free surface trails with the wind.
   */
  const hinges = {};
  function hingeMoment(E) {
    const key = E.toFixed(4); if (hinges[key]) return hinges[key];
    const th = Math.acos(2 * E - 1), xh = 1 - E, n = 400; let a = 0, d = 0;
    for (let i = 0; i < n; i++) {
      const t = th + (Math.PI - th) * (i + 0.5) / n, x = (1 - Math.cos(t)) / 2, w = (x - xh) * Math.sin(t) / 2 * (Math.PI - th) / n, cot = 1 / Math.tan(t / 2);
      a += 4 * cot * w; d += (4 * (1 - th / Math.PI) * cot + 4 / Math.PI * Math.log(Math.abs(Math.sin((t + th) / 2) / Math.sin((t - th) / 2)))) * w;
    }
    return (hinges[key] = { a: -a / (E * E), d: -d / (E * E) });
  }
  /** Aileron power Cl_da per rad from strip theory, without the correction K_AIL. */
  function stripClda(model) {
    const ac = model.ac, c = surfacesOf(ac), b2 = ac.span / 2, I = (e) => { const y = e * b2; return model.geom.cr * (y * y / 2 + (ac.taper - 1) * y * y * y / (3 * b2)); };
    return 2 * model.stab.aW * elevatorTau(c.ailChord) / (ac.area * ac.span) * (I(c.ailOut) - I(c.ailIn));
  }
  // makes strip theory give the 0.178 /rad of the UIUC Cessna 172 model on the C172S preset (tests/surfaces.js)
  const K_AIL = 0.526032;
  /**
   * What the control surfaces can do, sea level, take-off mass. der = derivatives to use, from the panel model for
   * example; without it those of stabilityDerivatives. env = envelopeAt(model, 0).
   *   roll: steady roll rate at cruise, and the time from 30 deg one way to 30 deg the other at 1.3 V_s, flaps up (CS 23.157(c): 4 s);
   *   pitch: elevator needed to hold the stall with the CG at its forward limits, out of the travel there is;
   *   free: static margin with the stick let go, when a plain elevator without balance trails with the wind;
   *   wind: crosswind that full rudder or full aileron can hold in a sideslip at touchdown, 1.15 V_s0 (CS 23.233: 0.2 V_s0).
   */
  function controlPower(model, env, inertia, der) {
    const ac = model.ac, c = surfacesOf(ac), s = model.stab, g = model.geom, vSlow = 1.3 * env.vs, b = ac.span;
    const lat = (der && der.lat) || stabilityDerivatives(model, levelPoint(model, 0, vSlow)).lat, Clda = K_AIL * stripClda(model), da = c.ailMax * DEG;
    const helix = Clda * da / -lat.Clp, tau = 2 * vSlow * inertia.Ixx / (0.5 * RHO0 * vSlow * vSlow * ac.area * b * b * -lat.Clp), pSlow = helix * 2 * vSlow / b;
    const t60 = bisect((t) => pSlow * (t - tau * (1 - Math.exp(-t / tau))) - 60 * DEG, 0, 60, 40);
    // elevator at the stall, CG at the forward limits
    const need = [ac.cgFwdLight, ac.cgFwdMtow].map((pct) => { const d = (pct / 100 - 0.25) * g.mac, t = model.trim; return -trimAt(model, (model.CLmaxClean + t.cbar * t.cm / t.lt) / (1 - d / t.lt), d).elev / DEG; });
    const pull = Math.max(...need);
    // stick free: the tail's lift slope shrinks by 1 - tau Ch_a / Ch_d
    const h = hingeMoment(c.elevChord), F = 1 - model.trim.tau * h.a / h.d, k = s.etaT * (ac.hArea / ac.area) * (s.aT * F / s.aW) * (1 - s.downwash), free = s.SM - s.npShift + k / (1 + k) * ac.hArm / g.mac;
    // steady sideslip near the runway
    const av = helmbold(1.55 * ac.vHeight * ac.vHeight / ac.vArea, ac.a0), CYdr = s.etaT * (ac.vArea / ac.area) * av * elevatorTau(c.rudChord), Cndr = CYdr * ac.hArm / b, Cldr = CYdr * (0.36 * ac.fusWidth + 0.4 * ac.vHeight) / b;
    const bRud = lat.Cnb > 0 ? Cndr * c.rudMax * DEG / lat.Cnb : Infinity, roll = Math.abs(lat.Clb) + Cldr * (lat.Cnb > 0 ? lat.Cnb / Cndr : 0), bAil = roll > 0 ? Clda * da / roll : Infinity, beta = Math.min(bRud, bAil, 25 * DEG), vTD = 1.15 * env.vs0;
    return { c, Clda, Cndr, helix, rate: helix * 2 * ac.cruiseTAS / b, tau, t60, pull, pullSpare: c.elevMax - pull, free, fixed: s.SM, F, hinge: h, beta, byRudder: bRud <= bAil, wind: vTD * Math.sin(beta), windMin: 0.2 * env.vs0 };
  }
  /** Flap-effectiveness factor dalpha/ddelta of a plain elevator: thin-airfoil theory times 0.85 for real-flow losses. */
  function elevatorTau(E) {
    const th = Math.acos(2 * Math.min(Math.max(E, 0.01), 0.99) - 1);
    return 0.85 * (1 - (th - Math.sin(th)) / Math.PI);
  }
  /** Trim at airplane lift coefficient CL: wing and tail lift, tail drag, elevator angle. */
  function trimAt(model, CL, d) {
    const ac = model.ac, t = model.trim, s = model.stab;
    const dd = d == null ? t.d : d;
    const CLw = CL * (1 - dd / t.lt) - t.cbar * t.cm / t.lt, CLtS = CL - CLw;                     // tail lift on wing area
    const St = ac.hArea, CLt = CLtS * ac.area / (s.etaT * St);       // tail CL at eta_t q
    const CDtrim = s.etaT * (St / ac.area) * CLt * CLt / (Math.PI * 0.8 * s.ARh); // tail induced drag, e_t = 0.8
    const alphaRoot = model.llt.alphaForCL(CLw);
    const alphaFus = alphaRoot - ac.incidenceDeg * DEG;
    const eps = s.downwash * CLw / s.aW;                             // downwash proportional to wing lift
    const alphaT = alphaFus + t.it - eps;
    const elev = (CLt / s.aT - alphaT) / t.tau;                       // trailing edge down positive
    return { CLw, CLtS, CLt, CDtrim, alphaRoot, alphaT, elev };
  }

  function levelPoint(model, h, V, W) {
    const ac = model.ac;
    const atm = isa(h);
    W = W || model.W;
    const q = 0.5 * atm.rho * V * V;
    const CL = W / (q * ac.area);
    const pd = parasiteDrag(ac, model.geom, atm, V);
    const tr = trimAt(model, CL);
    const CD = dragCoeff(model, tr.CLw, pd.cd0) + tr.CDtrim;
    const D = q * ac.area * CD;
    const Preq = D * V;
    const lapse = pistonLapse(atm.sigma);
    const full = propOperate(model.prop, ac.powerSL, lapse, V, atm.rho, 'full');
    const req = propOperate(model.prop, ac.powerSL, lapse, V, atm.rho, { T: D });
    const CDi = model.llt.CDiFromCL(tr.CLw) / model.sFus + model.K_VISC * pd.cd0 * tr.CLw * tr.CLw + tr.CDtrim;
    const shaftReq = req.short ? Infinity : req.P;
    return {
      h, V, atm, q, CL, CD, cd0: pd.cd0, CDi, LD: CL / CD, D, Preq,
      Pshaft: full.P, Pavail: full.T * V, rpmFull: full.rpm, etaFull: full.eta,
      etaProp: req.eta, rpm: req.rpm, J: req.J, shaftReq,
      roc: (full.T * V - Preq) / W,
      throttle: shaftReq / Math.max(req.PfullAtN, 1e-6),
      powerFracRated: shaftReq / ac.powerSL,
      mach: V / atm.a, Re: atm.rho * V * model.geom.mac / atm.mu,
      alphaRoot: tr.alphaRoot, stalled: tr.CLw > model.CLmaxClean,
      CLw: tr.CLw, CLt: tr.CLt, Lt: tr.CLtS * q * ac.area, CDtrim: tr.CDtrim, elevDeg: tr.elev / DEG, alphaTailDeg: tr.alphaT / DEG,
      parts: pd.parts,
    };
  }

  const V_TOP = 160; // upper bound of speed searches, m/s
  const N_GRID = 96; // speed samples for the feasible-set scan

  /** A level-flight point can be flown: above the clean stall and with enough power. */
  function flyable(p) { return !p.stalled && p.Pavail >= p.Preq; }

  /*
   * Speeds at which level flight is possible at (h, W), as a list of [lo, hi] intervals.
   * With a variable propeller efficiency the excess power Pavail - Preq need not be largest at
   * the minimum-power speed, and the feasible set can be narrow, so it is found by scanning a
   * speed grid from the stall speed to V_TOP, adding the refined maximum-excess-power speed to the
   * samples, and bisecting every change of feasibility. Margin = excess power, or -Infinity if stalled.
   */
  function feasibleSpeeds(model, h, W, vs) {
    const margin = (V) => { const p = levelPoint(model, h, V, W); return p.stalled ? -Infinity : p.Pavail - p.Preq; };
    const V = [], M = [];
    for (let i = 0; i <= N_GRID; i++) { const v = vs + (V_TOP - vs) * i / N_GRID; V.push(v); M.push(margin(v)); }
    let k = 0;
    for (let i = 1; i < M.length; i++) if (M[i] > M[k]) k = i;
    const pe = goldenMin((v) => -margin(v), V[Math.max(0, k - 1)], V[Math.min(N_GRID, k + 1)], 1e-4);
    let vPE = V[k], ePE = M[k];
    if (-pe.f > ePE) { vPE = pe.x; ePE = -pe.f; }
    if (vPE !== V[k]) { const j = vPE > V[k] ? k + 1 : k; V.splice(j, 0, vPE); M.splice(j, 0, ePE); }
    // Where the margin is near zero (within 5 % of the largest excess power) the excess-power curve
    // can cross zero more than once inside one grid cell (the propeller tables give small ripples),
    // so such cells are subdivided 16 times before the feasibility changes are located.
    const near = 0.05 * Math.max(Math.abs(ePE), 1);
    for (let i = V.length - 1; i > 0; i--) {
      if (Math.min(Math.abs(M[i - 1]), Math.abs(M[i])) >= near) continue;
      const a = V[i - 1], b = V[i], vs2 = [], ms2 = [];
      for (let s = 1; s < 16; s++) { const v = a + (b - a) * s / 16; vs2.push(v); ms2.push(margin(v)); }
      V.splice(i, 0, ...vs2); M.splice(i, 0, ...ms2);
    }
    const ok = M.map((m) => m >= 0), intervals = [];
    const edge = (a, b) => bisect((v) => (margin(v) >= 0 ? 1 : -1), a, b, 40);
    let lo = ok[0] ? V[0] : null;
    for (let i = 1; i < V.length; i++) {
      if (ok[i] === ok[i - 1]) continue;
      const x = edge(V[i - 1], V[i]);
      if (ok[i]) lo = x; else { intervals.push([lo, x]); lo = null; }
    }
    if (lo !== null) intervals.push([lo, V_TOP]);
    return { intervals, vMaxExcess: vPE, maxExcess: ePE, capped: ok[ok.length - 1] };
  }

  /*
   * Maximise f(V) over the feasible intervals (restricted to V >= vMin). f can have kinks and more
   * than one local peak (a constant-speed propeller reaching its blade-angle limit), so each
   * interval is scanned coarsely, every local peak of the scan is rescanned finely, and the best
   * fine sample is refined by golden section; the interval end points are included.
   * Returns { V, f } or null when no feasible speed exists.
   */
  function maxOverIntervals(intervals, f, vMin) {
    let best = null;
    const take = (v, y) => { if (y === undefined) y = f(v); if (Number.isFinite(y) && (!best || y > best.f)) best = { V: v, f: y }; };
    const scan = (a, b, n) => { const xs = [], ys = []; for (let i = 0; i <= n; i++) { const x = a + (b - a) * i / n; xs.push(x); ys.push(f(x)); take(x, ys[i]); } return { xs, ys }; };
    const val = (y) => (Number.isFinite(y) ? y : -Infinity);
    for (const [a0, b] of intervals) {
      const a = Math.max(a0, vMin || 0);
      if (!(b >= a)) continue;
      if (b === a) { take(a); continue; }
      const n = 24, c = scan(a, b, n);
      for (let i = 0; i <= n; i++) {
        const y = val(c.ys[i]);
        if (y === -Infinity || (i > 0 && val(c.ys[i - 1]) > y) || (i < n && val(c.ys[i + 1]) > y)) continue; // local peaks only
        const lo = c.xs[Math.max(0, i - 1)], hi = c.xs[Math.min(n, i + 1)], m = 32, fine = scan(lo, hi, m);
        let k = 0;
        for (let j = 1; j <= m; j++) if (val(fine.ys[j]) > val(fine.ys[k])) k = j;
        take(goldenMin((v) => -f(v), fine.xs[Math.max(0, k - 1)], fine.xs[Math.min(m, k + 1)], 1e-6).x);
      }
    }
    return best;
  }

  /** Envelope at one altitude: stall, min drag, min power, best climb, max level speed. */
  function envelopeAt(model, h, W) {
    W = W || model.W;
    const atm = isa(h);
    const S = model.ac.area;
    const vs = Math.sqrt(2 * W / (atm.rho * S * model.CLmaxTrim));
    const vs0 = Math.sqrt(2 * W / (atm.rho * S * model.CLmaxFlapTrim));
    const pt = (V) => levelPoint(model, h, V, W);
    const md = goldenMin((V) => pt(V).D, vs, V_TOP, 1e-3);
    const mp = goldenMin((V) => pt(V).Preq, vs, V_TOP, 1e-3);
    const bc = goldenMin((V) => -pt(V).roc, vs, V_TOP, 1e-3);
    const rocMax = -bc.f;
    // Max level speed: upper end of the highest feasible interval (NaN if level flight is impossible).
    const fs = feasibleSpeeds(model, h, W, vs);
    const last = fs.intervals[fs.intervals.length - 1];
    const vmax = last ? last[1] : NaN, vmaxCapped = !!last && fs.capped;
    return {
      h, vs, vs0, vsEAS: vs * Math.sqrt(atm.sigma), vs0EAS: vs0 * Math.sqrt(atm.sigma),
      vmd: md.x, LDmax: W / md.f, vmp: mp.x, Pmin: mp.f,
      vy: bc.x, rocMax, vmax, vmaxCapped,
      feasible: fs.intervals, vMaxExcess: fs.vMaxExcess, maxExcess: fs.maxExcess,
    };
  }

  /** Absolute (ROC = 0) and service (ROC = 0.508 m/s, 100 ft/min) ceilings. */
  function ceilings(model, W) {
    const roc = (h) => {   // best rate of climb only (same search as envelopeAt, without the feasible-set scan)
      const w = W || model.W, vs = Math.sqrt(2 * w / (isa(h).rho * model.ac.area * model.CLmaxTrim));
      return -goldenMin((V) => -levelPoint(model, h, V, w).roc, vs, V_TOP, 1e-3).f;
    };
    const top = 12000;
    const find = (target) => {
      if (roc(0) <= target) return 0;
      if (roc(top) > target) return Infinity;
      return bisect((h) => roc(h) - target, 0, top, 22);
    };
    return { absolute: find(0), service: find(0.508) };
  }

  /** Breguet range and endurance for a piston-propeller aircraft. */
  function rangeEndurance(model, h, Vcruise) {
    const ac = model.ac;
    const c = ac.bsfc / 3.6e9;                  // g/kWh -> kg/J
    const fuelBurn = Math.max(0, ac.massFuel - ac.massReserve);
    const W0 = model.W, W1 = W0 - fuelBurn * G0;
    const lnW = Math.log(W0 / W1);
    const atm = isa(h);

    // Max range: the propeller efficiency varies with speed, so maximise eta_p * L/D over the speeds
    // at which level flight is possible (not at the (L/D)max speed, which is reported separately as
    // vMaxLD). The result does not depend on the chosen cruise speed. Each Breguet result is
    // reported only if its operating point can be flown (above the clean stall, enough power);
    // otherwise NaN, which the page shows as unavailable.
    const env = envelopeAt(model, h, W0);
    const pt = (V) => levelPoint(model, h, V, W0);
    const rangeOpt = maxOverIntervals(env.feasible, (V) => { const p = pt(V); return p.etaProp * p.LD; });
    const rangeMax = rangeOpt ? rangeOpt.f / (G0 * c) * lnW : NaN;

    // Max endurance: maximise eta * CL^1.5/CD over the feasible speeds, flown no slower than 1.2 Vs
    const vs = Math.sqrt(2 * W0 / (atm.rho * ac.area * model.CLmaxTrim));
    const endur = maxOverIntervals(env.feasible, (V) => { const p = pt(V); return p.etaProp * Math.pow(p.CL, 1.5) / p.CD; }, 1.2 * vs);
    const enduranceMax = endur
      ? endur.f / (G0 * c) * Math.sqrt(2 * atm.rho * ac.area) * (1 / Math.sqrt(W1) - 1 / Math.sqrt(W0))
      : NaN;
    const clEndurance = endur ? 2 * W0 / (atm.rho * ac.area * endur.V * endur.V) : NaN;

    // At the chosen cruise speed (constant L/D and eta approximation)
    const cr = levelPoint(model, h, Vcruise, W0);
    const cruiseFlyable = flyable(cr);
    const rangeCruise = cruiseFlyable ? cr.etaProp / (G0 * c) * cr.LD * lnW : NaN;
    const enduranceCruise = rangeCruise / Vcruise;
    const fuelFlow = cruiseFlyable ? c * cr.Preq / Math.max(cr.etaProp, 1e-6) * 3600 : NaN; // kg/h

    return { fuelBurn, W0, W1, rangeMax, vRange: rangeOpt ? rangeOpt.V : NaN, vMaxLD: env.vmd,
             vEndurance: endur ? endur.V : NaN, enduranceMax, clEndurance,
             rangeCruise, enduranceCruise, fuelFlow, cruiseFlyable };
  }

  /*
   * Payload-range diagram at the preset cruise altitude and speed. Payload = occupants + baggage
   * (pilot included), redistributed in the current loading's proportions. Two boundaries:
   * the MTOW line (take-off at MTOW, fuel from the reserve up to tank capacity) and the
   * fuel-capacity line (full tanks, payload from the MTOW-limited value down to zero).
   * CG limits are not re-checked along the lines.
   */
  function payloadRange(ac, n) {
    n = n || 8;
    const oew = ac.massEmpty + (ac.bdMass || 0) + wingMassDelta(ac), cap = ac.fuelCap != null ? ac.fuelCap : ac.massFuel, res = Math.min(ac.massReserve, cap);
    const pNow = ac.massFront + ac.massRear + ac.massBag;
    const share = pNow > 0 ? [ac.massFront / pNow, ac.massRear / pNow, ac.massBag / pNow] : [1, 0, 0];
    const rangeAt = (payload, fuel) => {
      const a = Object.assign({}, ac, { massFront: payload * share[0], massRear: payload * share[1], massBag: payload * share[2], massFuel: fuel });
      try { const m = buildModel(a); return rangeEndurance(m, a.altitude, a.cruiseTAS).rangeCruise / 1852; } catch (e) { return NaN; }
    };
    const pAtRes = Math.max(0, ac.mtow - oew - res);
    const fuelTop = Math.min(cap, ac.mtow - oew);              // tanks can be filled only up to MTOW
    const mtowLine = [];
    for (let i = 0; i <= n; i++) {
      const fuel = res + (fuelTop - res) * i / n, payload = Math.max(0, ac.mtow - oew - fuel);
      mtowLine.push({ payload, fuel, range: rangeAt(payload, fuel) });
    }
    const pFull = Math.max(0, ac.mtow - oew - cap), capLine = [];
    if (cap <= ac.mtow - oew) for (let i = 0; i <= n; i++) {
      const payload = pFull * (1 - i / n);
      capLine.push({ payload, fuel: cap, range: rangeAt(payload, cap) });
    }
    // one occupant at the FAA standard 170 lb (77 kg), tanks as full as MTOW allows
    const pPilot = Math.min(77.1, pAtRes), fPilot = Math.min(cap, ac.mtow - oew - pPilot);
    return { oew, cap, reserve: res, pMax: pAtRes, pFull, mtowLine, capLine,
      pilotOnly: { payload: pPilot, fuel: fPilot, range: rangeAt(pPilot, fPilot) },
      current: { payload: pNow, fuel: ac.massFuel, range: rangeAt(pNow, ac.massFuel) } };
  }

  // ------------------------------------------------------------ V-n diagram
  /*
   * Normal-category flight envelope after 14 CFR Part 23 as in effect before Amendment 23-64
   * (2017), now carried by ASTM F3116: sections 23.333 (envelope), 23.335 (design speeds),
   * 23.337 (limit manoeuvre load factors) and 23.341 (gust load factors).
   * All speeds are equivalent airspeeds. US-unit formulas are evaluated in SI:
   *   V_C,min = k_C sqrt(W/S) with W/S in lb/ft^2, V in knots; k_C = 33, falling linearly
   *             to 28.6 at W/S = 100 lb/ft^2.
   *   V_D,min = max(1.25 V_C, k_D V_C,min); k_D = 1.40, falling linearly to 1.35 at 100 lb/ft^2.
   *   n+ = 2.1 + 24000/(W_lb + 10000), not above 3.8; n- = -0.4 n+.
   *   Gust: dn = rho0 V_EAS U_de a K_g / (2 W/S),  K_g = 0.88 mu/(5.3 + mu),
   *         mu = 2 (W/S)/(rho c a g); U_de = 15.24 m/s at V_C, 7.62 m/s at V_D (SL-20,000 ft).
   *   (The handbook constant 498 in 23.341 is 2/(rho0 * 1.6878) in slug-ft-knot units.)
   */
  const LB = 0.45359237, FT2 = 0.09290304, KT = 0.514444;
  function vnDiagram(model, h, W) {
    const ac = model.ac;
    W = W || (ac.mtow ? ac.mtow * G0 : model.W); // design maximum take-off weight (23.335, 23.337)
    const S = ac.area, atm = isa(h || 0);
    const wsPsf = W / G0 / LB / (S / FT2);
    const wlb = W / G0 / LB;
    const kC = wsPsf <= 20 ? 33 : 33 - (33 - 28.6) * (Math.min(wsPsf, 100) - 20) / 80;
    const kD = wsPsf <= 20 ? 1.40 : 1.40 - 0.05 * (Math.min(wsPsf, 100) - 20) / 80;
    const vcMin = kC * Math.sqrt(wsPsf) * KT;
    const vc = vcMin;
    const vd = Math.max(1.25 * vc, kD * vcMin);
    const nPos = Math.min(3.8, 2.1 + 24000 / (wlb + 10000));
    const nNeg = -0.4 * nPos;
    // trimmed airplane values; wing negative CL,max = -0.6 x clean (assumption)
    const CLmax = model.CLmaxTrim, CLneg = model.trim.airplaneCL(-0.6 * model.CLmaxClean);
    const vs1 = Math.sqrt(2 * W / (RHO0 * S * CLmax));
    const vsNeg = Math.sqrt(2 * W / (RHO0 * S * -CLneg));
    const va = vs1 * Math.sqrt(nPos);
    const vg = vsNeg * Math.sqrt(-nNeg);
    // gust
    const a = model.llt.CLalpha, cbar = S / ac.span, ws = W / S;
    const mu = 2 * ws / (atm.rho * cbar * a * G0);
    const Kg = 0.88 * mu / (5.3 + mu);
    const dn = (V, U) => RHO0 * V * U * a * Kg / (2 * ws);
    const UC = 15.24, UD = 7.62;
    const gust = { vc: { up: 1 + dn(vc, UC), down: 1 - dn(vc, UC) }, vd: { up: 1 + dn(vd, UD), down: 1 - dn(vd, UD) } };
    // manoeuvre envelope polygon (V EAS m/s, n)
    const env = [];
    // stall lines n = (V/V_s)^2 from the origin, so 1 g is reached at V_s1
    for (let k = 0; k <= 40; k++) { const v = va * k / 40; env.push([v, Math.pow(v / vs1, 2)]); }
    env.push([vd, nPos], [vd, 0], [vc, nNeg]);
    for (let k = 40; k >= 0; k--) { const v = Math.min(vg, vc) * k / 40; env.push([v, -Math.pow(v / vsNeg, 2)]); }
    // combined design envelope: manoeuvre and gust, whichever is larger at each speed
    const gustAt = (V, sgn) => {
      if (V <= vc) return 1 + sgn * dn(V, UC);
      const f = (V - vc) / (vd - vc), nc = 1 + sgn * dn(vc, UC), nd = 1 + sgn * dn(vd, UD);
      return nc + f * (nd - nc);
    };
    const nLimitAt = (V) => {
      const stall = Math.pow(V / vs1, 2), stallNeg = -Math.pow(V / vsNeg, 2);
      const manPos = V <= vd ? nPos : NaN;
      const manNeg = V <= vc ? nNeg : nNeg * (1 - (V - vc) / (vd - vc));
      const up = Math.min(stall, Math.max(manPos, gustAt(V, 1)));
      const down = Math.max(stallNeg, Math.min(manNeg, gustAt(V, -1)));
      return { up, down };
    };
    const nDesignPos = Math.max(nPos, gust.vc.up, gust.vd.up);
    const nDesignNeg = Math.min(nNeg, gust.vc.down, gust.vd.down);
    return { W, wsPsf, vs1, vsNeg, va, vg, vc, vd, vne: 0.9 * vd, nPos, nNeg, CLneg, mu, Kg, a, cbar, gust, env,
      gustAt, nLimitAt, nDesignPos, nDesignNeg, ultimatePos: 1.5 * nDesignPos, ultimateNeg: 1.5 * nDesignNeg };
  }

  // -------------------------------------------------- take-off and landing
  /*
   * Raymer, "Aircraft Design: A Conceptual Approach", ch. 17 (take-off and landing analysis),
   * with the ground roll integrated numerically instead of the closed-form average:
   *   m dV/dt = T - D - mu_r (W - L),  ds = V dt.
   * Thrust comes from the blade-element propeller at full throttle (fixed-pitch rpm found
   * from the engine/propeller power match at each speed). Drag uses the aircraft polar with
   * flap drag (Raymer eq. 12.61, plain/slotted flap) and McCormick's ground-effect factor
   * on induced drag. Lift-off at 1.1 V_s(take-off flaps); transition arc at 1.15 V_s with
   * n = 1.2; then a steady climb to 50 ft. Landing: power-off glide at 1.3 V_s0 from 50 ft,
   * flare arc at 1.23 V_s0, touch-down at 1.15 V_s0, 1 s free roll, then braking.
   */
  const FIELD = {
    muRoll: 0.04,          // rolling friction, dry paved runway (Raymer Table 17.1: 0.03-0.05)
    muBrake: 0.4,          // with brakes, dry paved runway (Raymer Table 17.1: 0.3-0.5)
    toFlapShare: 0.4,      // fraction of the full-flap CLmax increment available with take-off flap
    flapChord: 0.3, flapSpan: 0.5, flapTO: 10 * DEG, flapLand: 30 * DEG,
    rotateTime: 1.0, freeRollTime: 1.0, obstacle: 15.24,
  };
  function flapCD0(delta) { return 0.9 * Math.pow(FIELD.flapChord, 1.38) * FIELD.flapSpan * Math.pow(Math.sin(delta), 2); }
  function groundEffect(hWing, span) { const r = Math.pow(16 * hWing / span, 2); return r / (1 + r); }

  function fieldPerformance(model, h, W) {
    const ac = model.ac;
    W = W || model.W;
    const m = W / G0, atm = isa(h || 0), rho = atm.rho, S = ac.area, lapse = pistonLapse(atm.sigma);
    const hWing = ac.wingMount === 'low' ? 1.0 : 2.2; // wing height above the runway, m (assumption)
    const phi = groundEffect(hWing, ac.span);
    const dCLflapTO = FIELD.toFlapShare * flapDCL(ac), dCLflapL = flapDCL(ac), share = flapShare(ac);
    const cd0 = (V) => parasiteDrag(ac, model.geom, atm, Math.max(V, 5)).cd0;
    const cdi = (CL, c0) => model.llt.CDiFromCL(CL) / model.sFus + model.K_VISC * c0 * CL * CL;
    const clRoll0 = model.llt.CL(ac.incidenceDeg * DEG);
    const thrust = (V) => propOperate(model.prop, ac.powerSL, lapse, V, rho, 'full').T;

    // --- take-off
    const CLmaxTO = model.trim.airplaneCL(model.CLmaxClean + dCLflapTO);
    const vsTO = Math.sqrt(2 * W / (rho * S * CLmaxTO));
    const vLof = 1.1 * vsTO;
    const clRollTO = clRoll0 + dCLflapTO;
    let s = 0, t = 0, V = 0;
    const dV = 0.1;
    while (V < vLof) {
      const acc = (Vx) => {
        const q = 0.5 * rho * Vx * Vx, c0 = cd0(Vx) + share * flapCD0(FIELD.flapTO);
        const D = q * S * (c0 + phi * cdi(clRollTO, c0)), L = q * S * clRollTO;
        return (thrust(Vx) - D - FIELD.muRoll * Math.max(0, W - L)) / m;
      };
      const a1 = acc(V), a2 = acc(V + dV);
      if (a1 <= 0 || a2 <= 0) return { takeoff: { possible: false, vsTO, vLof }, landing: landing() };
      const am = 0.5 * (a1 + a2);
      s += (V + dV / 2) * dV / am; t += dV / am; V += dV;
    }
    const sRot = FIELD.rotateTime * vLof;
    const vTR = 1.15 * vsTO;
    const R = vTR * vTR / (0.2 * G0);
    const c0TR = cd0(vTR) + share * flapCD0(FIELD.flapTO);
    const clTR = 2 * W / (rho * vTR * vTR * S);
    const DTR = 0.5 * rho * vTR * vTR * S * (c0TR + cdi(clTR, c0TR));
    const sinG = (thrust(vTR) - DTR) / W;
    const takeoff = { possible: true, vsTO, vLof, v50: vTR, groundRoll: s + sRot, rollTime: t, climbGradient: sinG };
    if (sinG <= 0) Object.assign(takeoff, { total: Infinity });
    else {
      const gam = Math.asin(Math.min(0.99, sinG)), hTR = R * (1 - Math.cos(gam));
      let sTR, sC;
      if (hTR >= FIELD.obstacle) { sTR = Math.sqrt(R * R - Math.pow(R - FIELD.obstacle, 2)); sC = 0; }
      else { sTR = R * Math.sin(gam); sC = (FIELD.obstacle - hTR) / Math.tan(gam); }
      Object.assign(takeoff, { transition: sTR, climb: sC, total: s + sRot + sTR + sC });
    }

    // --- landing
    function landing() {
      const CLmaxL = model.trim.airplaneCL(model.CLmaxClean + dCLflapL);
      const vs0 = Math.sqrt(2 * W / (rho * S * CLmaxL));
      const vApp = 1.3 * vs0, vF = 1.23 * vs0, vTD = 1.15 * vs0;
      const c0A = cd0(vApp) + share * flapCD0(FIELD.flapLand);
      const clA = 2 * W / (rho * vApp * vApp * S);
      const gam = Math.atan((c0A + cdi(clA, c0A)) / clA); // power-off glide
      const Rf = vF * vF / (0.2 * G0), hF = Rf * (1 - Math.cos(gam));
      const sA = Math.max(0, FIELD.obstacle - hF) / Math.tan(gam), sF = Rf * Math.sin(gam);
      const sFR = FIELD.freeRollTime * vTD;
      const clRollL = clRoll0 + dCLflapL;
      let sB = 0, Vb = vTD;
      const dec = (Vx) => {
        const q = 0.5 * rho * Vx * Vx, c0 = cd0(Vx) + share * flapCD0(FIELD.flapLand);
        const D = q * S * (c0 + phi * cdi(clRollL, c0)), L = q * S * clRollL;
        return (D + FIELD.muBrake * Math.max(0, W - L)) / m;
      };
      while (Vb > 0) {
        const v2 = Math.max(0, Vb - dV), am = 0.5 * (dec(Vb) + dec(v2));
        sB += (Vb + v2) / 2 * (Vb - v2) / am; Vb = v2;
      }
      return { vs0, vApp, vTD, glideDeg: gam / DEG, air: sA + sF, groundRoll: sFR + sB, total: sA + sF + sFR + sB };
    }
    return { takeoff, landing: landing(), h: h || 0 };
  }

  // ------------------------------------------------- dynamic stability
  /*
   * Small-perturbation equations about steady level flight, stability axes, Ixz = 0, controls
   * fixed (Nelson, "Flight Stability and Automatic Control", 2nd ed., ch. 4-5; Etkin & Reid).
   * Derivative estimates (per rad):
   *   longitudinal: CL_alpha = a_w + eta_t a_t (S_t/S)(1 - de/da); Cm_alpha = -CL_alpha SM (same
   *   neutral point as the static margin); Cm_q = -2.2 eta_t a_t V_H l_t/c (tail, +10 % fuselage);
   *   Cm_alphadot = -2 eta_t a_t V_H (l_t/c) de/da; CL_q = 2 eta_t a_t V_H; CL_alphadot = CL_q de/da;
   *   thrust for constant power, dT/dV = -T/V; Cm_u = CL_u = CD_u = 0 (low Mach).
   *   lateral-directional: fin lift slope (Helmbold, effective aspect ratio 1.55 h_v^2/S_v);
   *   sidewash eta_v(1 + ds/db) = 0.724 + 3.06 (S_v/S)/2 + 0.4 z_w/d + 0.009 A (Nelson);
   *   fuselage CY_beta = -2 S_0/S, S_0 = 0.8 (pi/4) w d; fuselage Cn_beta = -1.3 Vol/(S b) (d/w),
   *   Vol = 0.45 w d L (Raymer); Cl_beta = dihedral -(a_w Gamma/6)(1+2 lambda)/(1+lambda) +
   *   wing-fuselage 1.2 sqrt(A)(z_wf/b)((d+w)/b) (Raymer) + fin CY_beta,v z_v/b;
   *   Cl_p = -(a0/8) pi A/(pi A + 2 a0) (lifting line, elliptic loading); Cn_p = -CL/8;
   *   Cl_r = CL/4 - 2 (l_v z_v/b^2) CY_beta,v; Cn_r = -CD0/4 + 2 (l_v/b)^2 CY_beta,v;
   *   CY_r = -2 (l_v/b) CY_beta,v; CY_p = 2 (z_v/b) CY_beta,v.
   *   Assumed geometry: fuselage depth d = 1.2 w; fin arm l_v = tailplane arm; fin a.c. height
   *   z_v = 0.3 d + 0.4 h_v; wing root quarter chord z_w = -0.4 d (high wing) or +0.4 d (low).
   * Inertias from Roskam's non-dimensional radii of gyration (inputs rgx, rgy, rgz).
   */
  function stabilityDerivatives(model, pt) {
    const ac = model.ac, s = model.stab, g = model.geom, t = model.trim;
    const S = ac.area, b = ac.span, A = g.AR, lam = ac.taper, cbar = g.mac;
    const CL = pt.CL, CLw = pt.CLw, CD = pt.CD, cd0 = pt.cd0;
    const aW = s.aW, aT = s.aT, eta = s.etaT, de = s.downwash, VH = s.VH, lt = ac.hArm;
    const lon = {};
    lon.CLa = aW + eta * aT * (ac.hArea / S) * (1 - de);
    lon.Cma = -lon.CLa * s.SM;
    lon.Cmq = -2.2 * eta * aT * VH * lt / cbar;
    lon.Cmad = -2 * eta * aT * VH * (lt / cbar) * de;
    lon.CLq = 2 * eta * aT * VH;
    lon.CLad = lon.CLq * de;
    // dCD/dalpha from the polar slope at this point
    const dCL = 1e-4, cdAt = (cl) => dragCoeff(model, t.wingCL(cl), cd0);
    lon.CDa = (cdAt(CL + dCL) - cdAt(CL - dCL)) / (2 * dCL) * lon.CLa;
    lon.Cmde = -eta * VH * aT * t.tau;
    lon.CLde = eta * (ac.hArea / S) * aT * t.tau;
    // lateral-directional
    const w = ac.fusWidth, dF = 1.2 * w, L = ac.fusLength;
    const Sv = ac.vArea, hv = ac.vHeight, lv = lt, zv = 0.3 * dF + 0.4 * hv;
    const av = helmbold(1.55 * hv * hv / Sv, ac.a0);
    const zw = (ac.wingMount === 'low' ? 0.4 : -0.4) * dF;
    const sidewash = 0.724 + 3.06 * (Sv / S) / 2 + 0.4 * zw / dF + 0.009 * A;
    const CYbv = -av * sidewash * Sv / S;
    const lat = {};
    lat.CYb = CYbv - 2 * 0.8 * (Math.PI / 4) * w * dF / S;
    lat.Cnb = (Sv * lv / (S * b)) * av * sidewash - 1.3 * (0.45 * w * dF * L) / (S * b) * (dF / w);
    const gam = (ac.dihedralDeg || 0) * DEG;
    lat.Clb = -(aW * gam / 6) * (1 + 2 * lam) / (1 + lam) + 1.2 * Math.sqrt(A) * (zw / b) * ((dF + w) / b) + CYbv * zv / b;
    lat.Clp = -(ac.a0 / 8) * Math.PI * A / (Math.PI * A + 2 * ac.a0);
    lat.Cnp = -CLw / 8;
    lat.Clr = CLw / 4 - 2 * (lv * zv / (b * b)) * CYbv;
    lat.Cnr = -cd0 / 4 + 2 * Math.pow(lv / b, 2) * CYbv;
    lat.CYr = -2 * (lv / b) * CYbv;
    lat.CYp = 2 * (zv / b) * CYbv;
    return { lon, lat, CL, CD, av, sidewash, CYbv };
  }

  // eigenvalues of a small real matrix: Faddeev-LeVerrier polynomial, Durand-Kerner roots
  function charPoly(A) {
    const n = A.length, I = (k) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? k : 0)));
    const mul = (X, Y) => X.map((r, i) => r.map((_, j) => r.reduce((s, _x, k) => s + X[i][k] * Y[k][j], 0)));
    const c = [1]; let M = I(0);
    for (let k = 1; k <= n; k++) {
      const AM = mul(A, M.map((r, i) => r.map((v, j) => v + (i === j ? c[k - 1] : 0))));
      M = M.map((r, i) => r.map((v, j) => v + (i === j ? c[k - 1] : 0)));
      const tr = AM.reduce((s, r, i) => s + r[i], 0);
      c.push(-tr / k);
      M = AM;
    }
    return c; // lambda^n + c1 lambda^(n-1) + ... + cn
  }
  function polyRoots(c) {
    const n = c.length - 1;
    const cm = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
    const cd = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
    const scale = Math.max(1, ...c.slice(1).map((v) => Math.pow(Math.abs(v), 1 / n)));
    let z = Array.from({ length: n }, (_, k) => [scale * 0.9 * Math.cos(2 * Math.PI * k / n + 0.4), scale * 0.9 * Math.sin(2 * Math.PI * k / n + 0.4)]);
    const P = (x) => c.reduce((acc, ck) => { const m = cm(acc, x); return [m[0] + ck, m[1]]; }, [0, 0]);
    for (let it = 0; it < 500; it++) {
      let delta = 0;
      z = z.map((zi, i) => {
        let den = [1, 0];
        z.forEach((zj, j) => { if (j !== i) den = cm(den, [zi[0] - zj[0], zi[1] - zj[1]]); });
        const step = cd(P(zi), den);
        delta = Math.max(delta, Math.hypot(step[0], step[1]));
        return [zi[0] - step[0], zi[1] - step[1]];
      });
      if (delta < 1e-13 * scale) break;
    }
    return z.map(([re, im]) => ({ re, im: Math.abs(im) < 1e-9 * scale ? 0 : im }));
  }
  // complex helpers for eigenvectors and mode histories: numbers are [re, im]
  const cx = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1]], sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
    mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
    div: (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; },
    abs: (a) => Math.hypot(a[0], a[1]), arg: (a) => Math.atan2(a[1], a[0]),
    exp: (a) => { const e = Math.exp(a[0]); return [e * Math.cos(a[1]), e * Math.sin(a[1])]; },
  };
  // eigenvector of real matrix A for eigenvalue lam = [re, im], by inverse iteration
  function eigenvector(A, lam) {
    const n = A.length, sh = [lam[0] + 1e-7 * (1 + Math.hypot(lam[0], lam[1])), lam[1]];
    const M = A.map((r, i) => r.map((a, j) => (i === j ? cx.sub([a, 0], sh) : [a, 0])));
    // complex LU with partial pivoting
    const P = [...Array(n).keys()];
    for (let k = 0; k < n; k++) {
      let piv = k; for (let i = k + 1; i < n; i++) if (cx.abs(M[i][k]) > cx.abs(M[piv][k])) piv = i;
      [M[k], M[piv]] = [M[piv], M[k]]; [P[k], P[piv]] = [P[piv], P[k]];
      for (let i = k + 1; i < n; i++) { M[i][k] = cx.div(M[i][k], M[k][k]); for (let j = k + 1; j < n; j++) M[i][j] = cx.sub(M[i][j], cx.mul(M[i][k], M[k][j])); }
    }
    let v = Array.from({ length: n }, (_, i) => [1, 0.1 * i]);
    for (let it = 0; it < 4; it++) {
      const y = P.map((pi) => v[pi]);
      for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) y[i] = cx.sub(y[i], cx.mul(M[i][j], y[j]));
      for (let i = n - 1; i >= 0; i--) { for (let j = i + 1; j < n; j++) y[i] = cx.sub(y[i], cx.mul(M[i][j], y[j])); y[i] = cx.div(y[i], M[i][i]); }
      const big = y.reduce((b, c) => (cx.abs(c) > cx.abs(b) ? c : b), [0, 0]);
      v = y.map((c) => cx.div(c, big));
    }
    return v;
  }
  /*
   * Time history of one mode, x(t) = Re(c v e^(lambda t)), with the complex scale c chosen so that
   * the reference state starts at amplitude `amp` with zero phase. Adds the kinematic quantities the
   * 3D view needs: longitudinal height change h (dh/dt = u0 theta - w) and forward displacement
   * relative to the trim-speed frame (dx/dt = u); lateral heading psi (dpsi/dt = r) and sideways
   * displacement y (dy/dt = u0 (psi + beta)). Each is an exact integral of the modal solution.
   */
  function modeHistory(dyn, key, amp, refIndex) {
    const m = dyn[key], lam = [m.re, m.im], v = m.vec, u0 = dyn.V;
    const c = cx.div([amp, 0], v[refIndex]), cv = v.map((z) => cx.mul(c, z));
    const lon = key === 'sp' || key === 'ph';
    let extra;
    if (lon) extra = { h: cx.div(cx.sub(cx.mul([u0, 0], cv[3]), cv[1]), lam), x: cx.div(cv[0], lam) };
    else { const psi = cx.div(cv[2], lam); extra = { psi, y: cx.div(cx.mul([u0, 0], cx.add(psi, cv[0])), lam) }; }
    return function at(t) {
      const e = cx.exp([lam[0] * t, lam[1] * t]), re = (z) => cx.mul(z, e)[0];
      if (lon) return { u: re(cv[0]), w: re(cv[1]), q: re(cv[2]), theta: re(cv[3]), h: re(extra.h), x: re(extra.x), alpha: re(cv[1]) / u0 };
      return { beta: re(cv[0]), p: re(cv[1]), r: re(cv[2]), phi: re(cv[3]), psi: re(extra.psi), y: re(extra.y) };
    };
  }
  function modeOf(l) {
    const wn = Math.hypot(l.re, l.im), zeta = wn > 0 ? -l.re / wn : 0;
    return { re: l.re, im: Math.abs(l.im), wn, zeta, period: l.im ? 2 * Math.PI / Math.abs(l.im) : Infinity,
      tHalf: l.re < 0 ? Math.log(2) / -l.re : Infinity, tDouble: l.re > 0 ? Math.log(2) / l.re : Infinity, tau: l.re ? -1 / l.re : Infinity };
  }

  function dynamicModes(model, h, V, override) {
    const ac = model.ac, atm = isa(h), pt = levelPoint(model, h, V);
    const der = stabilityDerivatives(model, pt);
    const lon = Object.assign({}, der.lon, override && override.lon), lat = Object.assign({}, der.lat, override && override.lat);
    const m = model.mass, S = ac.area, b = ac.span, cbar = model.geom.mac, u0 = V, q = pt.q, g0 = G0;
    const span = b, Lf = ac.fusLength;
    const Ixx = m * Math.pow(span * ac.rgx / 2, 2), Iyy = m * Math.pow(Lf * ac.rgy / 2, 2), Izz = m * Math.pow((span + Lf) / 2 * ac.rgz / 2, 2);
    const CL = pt.CL, CD = pt.CD, qS = q * S;
    // longitudinal, states [u, w, q, theta]
    const Xu = -3 * CD * qS / (m * u0);                  // drag 2CD + constant-power thrust CD
    const Xw = -(lon.CDa - CL) * qS / (m * u0);
    const Zu = -2 * CL * qS / (m * u0);
    const Zw = -(lon.CLa + CD) * qS / (m * u0);
    const Zwd = -lon.CLad * cbar / (2 * u0) * qS / (m * u0);
    const Zq = -lon.CLq * cbar / (2 * u0) * qS / m;
    const Mw = lon.Cma * qS * cbar / (u0 * Iyy);
    const Mwd = lon.Cmad * cbar / (2 * u0) * qS * cbar / (u0 * Iyy);
    const Mq = lon.Cmq * cbar / (2 * u0) * qS * cbar / Iyy;
    const k = 1 / (1 - Zwd);
    const rowW = [Zu * k, Zw * k, (u0 + Zq) * k, 0];
    const Alon = [
      [Xu, Xw, 0, -g0],
      rowW,
      [Mwd * rowW[0], Mw + Mwd * rowW[1], Mq + Mwd * rowW[2], 0],
      [0, 0, 1, 0],
    ];
    // lateral, states [beta, p, r, phi]
    const Yb = lat.CYb * qS / m, Yp = lat.CYp * qS * b / (2 * m * u0), Yr = lat.CYr * qS * b / (2 * m * u0);
    const Lb = lat.Clb * qS * b / Ixx, Lp = lat.Clp * qS * b * b / (2 * Ixx * u0), Lr = lat.Clr * qS * b * b / (2 * Ixx * u0);
    const Nb = lat.Cnb * qS * b / Izz, Np = lat.Cnp * qS * b * b / (2 * Izz * u0), Nr = lat.Cnr * qS * b * b / (2 * Izz * u0);
    const Alat = [
      [Yb / u0, Yp / u0, -(1 - Yr / u0), g0 / u0],
      [Lb, Lp, Lr, 0],
      [Nb, Np, Nr, 0],
      [0, 1, 0, 0],
    ];
    const lonEig = polyRoots(charPoly(Alon)), latEig = polyRoots(charPoly(Alat));
    // identify: longitudinal by magnitude; lateral: complex pair = Dutch roll, largest real = roll
    const byMag = lonEig.slice().sort((a, b2) => Math.hypot(b2.re, b2.im) - Math.hypot(a.re, a.im));
    let spL = byMag[0], phL = byMag[3].im ? byMag[3] : byMag[2];
    // CG behind the neutral point: the pairs split into real roots and one of them grows. List that one, not its stable partner
    byMag.forEach((l, i) => { if (!l.im && l.re > 0) { if (spL.im || (!phL.im && i > 1)) phL = l; else spL = l; } });
    const sp = modeOf(spL), ph = modeOf(phL);
    sp.vec = eigenvector(Alon, [sp.re, sp.im]); ph.vec = eigenvector(Alon, [ph.re, ph.im]);
    const cplx = latEig.filter((l) => l.im > 0), reals = latEig.filter((l) => l.im === 0).sort((a, b2) => Math.abs(b2.re) - Math.abs(a.re));
    let dr, roll, spiral;
    if (cplx.length === 1 && reals.length === 2) { dr = modeOf(cplx[0]); roll = modeOf(reals[0]); spiral = modeOf(reals[1]); }
    else { // degenerate cases: sort all by magnitude
      const all = latEig.slice().sort((a, b2) => Math.hypot(b2.re, b2.im) - Math.hypot(a.re, a.im));
      roll = modeOf(all[0]); dr = modeOf(all[1]); spiral = modeOf(all[3]);
    }
    dr.vec = eigenvector(Alat, [dr.re, dr.im]); roll.vec = eigenvector(Alat, [roll.re, 0]); spiral.vec = eigenvector(Alat, [spiral.re, 0]);
    // MIL-F-8785C, Class I, Category B (cruise), Level 1
    const fq = {
      sp: sp.zeta >= 0.30 && sp.zeta <= 2.0,
      ph: ph.zeta >= 0.04,
      dr: dr.zeta >= 0.08 && dr.zeta * dr.wn >= 0.15 && dr.wn >= 0.4,
      roll: roll.tau > 0 && roll.tau <= 1.4,
      spiral: spiral.re <= 0 || spiral.tDouble >= 20,
    };
    return { h, V, pt, der: { lon, lat }, inertia: { Ixx, Iyy, Izz }, Alon, Alat, lonEig, latEig, sp, ph, dr, roll, spiral, fq };
  }

  /** Full analysis for one aircraft definition. */
  function analyse(ac) {
    const model = buildModel(ac);
    const cruise = levelPoint(model, ac.altitude, ac.cruiseTAS);
    const envSL = envelopeAt(model, 0);
    const envCr = envelopeAt(model, ac.altitude);
    const ceil = ceilings(model);
    const range = rangeEndurance(model, ac.altitude, ac.cruiseTAS);
    const vn = vnDiagram(model, 0);
    const field = fieldPerformance(model, ac.fieldElev || 0);
    let dyn = null;
    try { if (!cruise.stalled) dyn = dynamicModes(model, ac.altitude, ac.cruiseTAS); } catch (e) { dyn = null; }
    const Ixx = model.mass * Math.pow(ac.span * ac.rgx / 2, 2), ctl = controlPower(model, envSL, { Ixx });
    const warnings = [];
    if (model.CLmaxTrim <= CL_FLOOR) warnings.push({ level: 'bad', text: 'The tail cannot balance the wing with this CG and tail arm: hardly any lift is left. Move the CG forward or the tail aft.' });
    const slim = ac.fusLength / ac.fusWidth;
    if (slim < 4) warnings.push({ level: 'warn', text: `Fuselage only ${slim.toFixed(1)} times as long as it is wide: the drag estimate is rough below 4.` });
    if (model.stab.SM < 0) warnings.push({ level: 'bad', text: 'Statically unstable: CG is aft of the neutral point.' });
    else if (model.stab.SM < 0.05) warnings.push({ level: 'warn', text: 'Static margin below 5 % MAC: very light pitch stability.' });
    else if (model.stab.SM > 0.35) warnings.push({ level: 'warn', text: 'Static margin above 35 % MAC: very nose-heavy, large trim loads.' });
    if (cruise.stalled) warnings.push({ level: 'bad', text: 'Cruise speed is below the clean stall speed at this weight and altitude.' });
    else if (cruise.V < 1.3 * envCr.vs) warnings.push({ level: 'warn', text: 'Cruise speed is within 30 % of the stall speed.' });
    if (cruise.Pavail < cruise.Preq) warnings.push({ level: 'bad', text: 'Not enough power for level flight at the chosen cruise speed and altitude.' });
    else if (cruise.throttle > 0.95) warnings.push({ level: 'warn', text: 'Cruise needs more than 95 % of the power available at this altitude.' });
    if (cruise.mach > 0.4) warnings.push({ level: 'warn', text: 'Mach above 0.4: incompressible lifting-line results lose accuracy.' });
    const wb = model.wb;
    if (!wb.to.massOk) warnings.push({ level: 'bad', text: `Take-off mass ${wb.to.m.toFixed(0)} kg is above the maximum take-off mass (${ac.mtow.toFixed(0)} kg).` });
    [['take-off', wb.to], ['landing', wb.landing], ['zero-fuel', wb.zfm]].forEach(([n, c]) => {
      if (!c.fwdOk) warnings.push({ level: 'bad', text: `CG at ${n} (${c.pct.toFixed(1)} % MAC) is forward of the limit (${c.fwdLimit.toFixed(1)} % MAC).` });
      if (!c.aftOk) warnings.push({ level: 'bad', text: `CG at ${n} (${c.pct.toFixed(1)} % MAC) is aft of the limit (${c.aftLimit.toFixed(1)} % MAC).` });
    });
    if (model.stab.smAftLimit < 0.05) warnings.push({ level: 'warn', text: `Aft CG limit leaves ${(model.stab.smAftLimit * 100).toFixed(1)} % MAC static margin: move the limit forward or the neutral point aft.` });
    if (ac.fuelCap != null && ac.massFuel > ac.fuelCap + 1e-9) warnings.push({ level: 'bad', text: 'Fuel on board exceeds the usable tank capacity.' });
    if (ac.massReserve > ac.massFuel) warnings.push({ level: 'warn', text: 'Reserve fuel exceeds fuel on board: no range available.' });
    if (ceil.absolute === 0) warnings.push({ level: 'bad', text: 'Cannot climb at sea level at this weight.' });
    const stallEta = model.stall.eta;
    if (stallEta > 0.6) warnings.push({ level: 'warn', text: 'Stall begins on the outer wing (' + Math.round(stallEta * 100) + ' % semi-span): poor aileron effectiveness at stall. More washout or less taper helps.' });
    if (field.takeoff.possible === false || !Number.isFinite(field.takeoff.total)) warnings.push({ level: 'bad', text: 'Cannot take off: not enough thrust to accelerate or climb with take-off flap at this field elevation.' });
    if (dyn) {
      const lv = [['short period', dyn.fq.sp], ['phugoid', dyn.fq.ph], ['Dutch roll', dyn.fq.dr], ['roll mode', dyn.fq.roll], ['spiral', dyn.fq.spiral]].filter((x) => !x[1]).map((x) => x[0]);
      const osc = [['sp', 'short period'], ['ph', 'phugoid'], ['dr', 'Dutch roll']].filter(([k]) => dyn[k].re > 0 && (dyn[k].im || k === 'dr')).map((x) => x[1]);
      const div = [dyn.sp, dyn.ph].find((m) => m.re > 0 && !m.im);
      if (div) warnings.push({ level: 'bad', text: `Pitch diverges at cruise, controls fixed: a disturbance doubles every ${div.tDouble.toFixed(div.tDouble < 10 ? 1 : 0)} s.` });
      if (osc.length) warnings.push({ level: 'bad', text: 'Dynamically unstable oscillatory mode at cruise (' + osc.join(', ') + ').' });
      else if (lv.length && !div) warnings.push({ level: 'warn', text: 'Outside MIL-F-8785C Level 1 (Class I, cruise): ' + lv.join(', ') + '.' });
    }
    if (ctl.pullSpare < 0) warnings.push({ level: 'warn', text: `Elevator too small: holding the stall with the CG at the forward limit takes ${ctl.pull.toFixed(0)}° up and there are ${ctl.c.elevMax}°.` });
    if (ctl.t60 > 4) warnings.push({ level: 'warn', text: `Slow in roll: ${ctl.t60.toFixed(1)} s from 30° of bank to 30° the other way on approach, CS-23 allows 4 s. Use bigger ailerons.` });
    if (ctl.wind < ctl.windMin) warnings.push({ level: 'warn', text: `Rudder and ailerons hold only ${(ctl.wind / 0.514444).toFixed(0)} kt of crosswind at touchdown, CS-23 asks for ${(ctl.windMin / 0.514444).toFixed(0)} kt.` });
    if (model.stab.SM > 0 && ctl.free < 0) warnings.push({ level: 'warn', text: 'Unstable with the stick let go: a plain elevator this large trails with the wind. Make it smaller or move the CG forward.' });
    return { model, cruise, envSL, envCr, ceil, range, vn, field, dyn, ctl, warnings };
  }

  const API = {
    G0, R_AIR, GAMMA, T0, P0, RHO0, DEG,
    isa, parseNaca, parseFoil, thinAirfoil, wingGeometry, liftingLine, helmbold, cfTurbulent,
    effectiveRe, fuselageWetted, liftingSurfaceFF, parasiteDrag, pistonLapse, propeller,
    goldenMin, bisect, wingMass, weightBalance, buildModel, trimAt, elevatorTau, SURFACES, surfacesOf, flapShare, flapDCL, hingeMoment, stripClda, K_AIL, controlPower, stabilityDerivatives, dynamicModes, charPoly, polyRoots, eigenvector, modeHistory, payloadRange, dragCoeff, levelPoint, envelopeAt, ceilings,
    rangeEndurance, analyse, solveLinear,
    bemtPoint, propTables, propOperate, propActivityFactor, PROP_SECTION,
    vnDiagram, fieldPerformance, FIELD, flapCD0, groundEffect,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.WW = API;
})(typeof self !== 'undefined' ? self : this);

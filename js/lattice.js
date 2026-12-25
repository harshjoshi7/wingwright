/*
 * Vortex lattice of the whole aircraft: wing, tailplane and fin as horseshoe vortices, with the airfoil polars
 * on top for drag and stall. The same idea as AVL and XFLR5.
 *
 * Axes: x aft from the nose, y starboard, z up (metres). Angles in radians unless named *Deg.
 * Bound vortex at 1/4 and flow-tangency point at 3/4 of each panel; trailing legs straight aft (Drela, Flight
 * Vehicle Aerodynamics, ch. 6). Camber, twist and control deflection turn the panel normals. Induced drag from
 * the far wake (Trefftz plane). Mach number through the Prandtl-Glauert stretching.
 * Signs of the results of run(): body axes x forward, y right, z down. p rolls right, q nose up, r yaws right;
 * da > 0 rolls right, de > 0 trailing edge down (nose down), dr > 0 trailing edge to starboard (yaws left).
 *
 * Stall: every strip is given the section lift its polar allows (decambering, van Dam 1999), so the wing stalls
 * strip by strip. The fuselage is not in the lattice; its moments are slender-body estimates added at the end.
 *
 * Runs in the browser (window.WWLattice) and in Node (module.exports).
 */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, PI4 = 1 / (4 * Math.PI);
  const ETA_T = 0.9;            // dynamic pressure at the tail / free stream, as in physics.js
  const GAIN = 0.85;            // controls turn the flow less than an ideal hinge does (also physics.js, elevatorTau)
  const SURFACES = { ailChord: 0.26, ailIn: 0.54, ailOut: 0.95, elevChord: 0.4, rudChord: 0.4 };      // sizes of a design without its own, as in physics.js

  // --------------------------------------------------------------- geometry
  /** Camber-line slope dz/dx of a Kulfan airfoil. */
  function camberSlope(AF, k) {
    const c = (x) => (AF.surface(k, x, 1) + AF.surface(k, x, -1)) / 2;
    return (x) => { const h = 1e-3, a = Math.max(0.002, x - h), b = Math.min(0.998, x + h); return (c(b) - c(a)) / (b - a); };
  }

  /**
   * Surfaces of a Wingwright aircraft. o.section = { slope(x) } for the wing camber line.
   * Heights follow the drawing: wing on top of or below the cabin, tailplane on the fuselage axis, fin above it.
   */
  function surfacesOf(ac, g, o) {
    const w = ac.fusWidth, d = 1.2 * w, high = ac.wingMount !== 'low', zW = (high ? 0.5 : -0.4) * d, b2 = ac.span / 2;
    const tan = Math.tan((ac.dihedralDeg || 0) * D2R), sweep = Math.tan((ac.sweepDeg || 0) * D2R), xT = ac.xWing + ac.hArm;
    const wing = (eta) => {
      const s = Math.abs(eta), c = g.cr * (1 - (1 - ac.taper) * s);
      return { x: ac.xWing + s * b2 * sweep - (g.xAcShift || 0) - 0.25 * c, y: eta * b2, z: zW + s * b2 * tan, c, twist: (ac.incidenceDeg + ac.washoutDeg * s) * D2R };
    };
    const crh = 2 * ac.hArea / (ac.hSpan * 1.6), tail = (eta) => { const c = crh * (1 - 0.4 * Math.abs(eta)); return { x: xT - 0.25 * c, y: eta * ac.hSpan / 2, z: 0.15 * d, c, twist: (ac.tailIncDeg || 0) * D2R }; };
    // the fin reaches down to the tailplane through the tail cone, which acts as an end plate
    const crv = 2 * ac.vArea / (ac.vHeight * 1.55), z0 = 0.15 * d, h = ac.vHeight, ext = 0.2 * d;
    const fin = (eta) => { const z = z0 + eta * (h + ext), s = Math.max(0, (z - z0 - ext) / h), c = crv * (1 - 0.45 * s); return { x: xT + 0.25 * crv - 0.5 * c, y: 0, z, c, twist: 0 }; };
    const size = (k) => (ac[k] == null ? SURFACES[k] : ac[k]), hinge = 1 - size('ailChord'), inner = size('ailIn'), outer = size('ailOut'), E = 1 - size('elevChord');
    return [
      { name: 'wing', at: wing, lo: -1, hi: 1, ns: o.ns || 32, nc: o.nc || 6, slope: o.slope || (() => 0),
        controls: { da: { hinge, gain: (e) => (Math.abs(e) > inner && Math.abs(e) < outer ? -Math.sign(e) : 0) }, df: { hinge: 1 - SURFACES.ailChord, gain: (e) => (Math.abs(e) < inner && Math.abs(e) * b2 > w / 2 ? 1 : 0) } } },
      { name: 'tail', q: ETA_T, at: tail, lo: -1, hi: 1, ns: o.nsTail || 12, nc: 4, slope: () => 0, controls: { de: { hinge: E, gain: () => 1 } } },
      { name: 'fin', q: ETA_T, at: fin, lo: 0, hi: 1, ns: o.nsFin || 7, nc: 4, slope: () => 0, controls: { dr: { hinge: 1 - size('rudChord'), gain: (e) => (e * (h + ext) > ext ? 1 : 0) } } },
    ];
  }

  /** Strip edges: finer towards the free ends, with an edge on the centre line. */
  function edges(s) {
    const e = []; const full = s.lo < 0, n = full ? s.ns / 2 : s.ns;
    for (let i = 0; i <= n; i++) e.push(s.even ? i / n : Math.sin(Math.PI / 2 * i / n));
    return full ? e.slice(1).reverse().map((v) => -v).concat(e) : e;
  }

  // ----------------------------------------------------------------- kernel
  // velocity at r of a unit horseshoe A -> B with both legs running to x = +infinity; core2 softens the legs
  const V3 = new Float64Array(3);
  function horseshoe(rx, ry, rz, ax, ay, az, bx, by, bz, bound, core2) {
    const a1 = rx - ax, a2 = ry - ay, a3 = rz - az, b1 = rx - bx, b2 = ry - by, b3 = rz - bz;
    const A = Math.sqrt(a1 * a1 + a2 * a2 + a3 * a3 + core2), B = Math.sqrt(b1 * b1 + b2 * b2 + b3 * b3 + core2);
    let u = 0, v = 0, w = 0;
    if (bound) {
      const q = A * B + a1 * b1 + a2 * b2 + a3 * b3, f = q > 1e-12 ? (1 / A + 1 / B) / q : 0;
      u = (a2 * b3 - a3 * b2) * f; v = (a3 * b1 - a1 * b3) * f; w = (a1 * b2 - a2 * b1) * f;
    }
    const fa = 1 / (Math.max(A - a1, 1e-9 * A) * A), fb = 1 / (Math.max(B - b1, 1e-9 * B) * B);
    v += a3 * fa - b3 * fb; w += -a2 * fa + b2 * fb;
    V3[0] = u * PI4; V3[1] = v * PI4; V3[2] = w * PI4;
  }

  // ----------------------------------------------------------------- linear algebra
  function factor(A, n) {
    const p = new Int32Array(n);
    for (let c = 0; c < n; c++) {
      let m = c, big = Math.abs(A[c * n + c]); for (let r = c + 1; r < n; r++) { const v = Math.abs(A[r * n + c]); if (v > big) { big = v; m = r; } }
      p[c] = m; if (m !== c) for (let k = 0; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[m * n + k]; A[m * n + k] = t; }
      const d = 1 / A[c * n + c];
      for (let r = c + 1; r < n; r++) {
        const f = A[r * n + c] *= d; if (f === 0) continue;
        const o = r * n, q = c * n; for (let k = c + 1; k < n; k++) A[o + k] -= f * A[q + k];
      }
    }
    return p;
  }
  function solve(A, p, n, b) {
    for (let c = 0; c < n; c++) { const m = p[c]; if (m !== c) { const t = b[c]; b[c] = b[m]; b[m] = t; } }
    for (let r = 1; r < n; r++) { let s = b[r]; const o = r * n; for (let k = 0; k < r; k++) s -= A[o + k] * b[k]; b[r] = s; }
    for (let r = n - 1; r >= 0; r--) { let s = b[r]; const o = r * n; for (let k = r + 1; k < n; k++) s -= A[o + k] * b[k]; b[r] = s / A[o + r]; }
    return b;
  }

  // ---------------------------------------------------------------- lattice
  /**
   * surfaces: see surfacesOf. ref: { S, b, c, x (moment point), z }. o: { mach }.
   */
  function create(surfaces, ref, o) {
    o = o || {}; const mach = Math.min(0.8, o.mach || 0), beta = Math.sqrt(1 - mach * mach), strips = [], P = [];
    surfaces.forEach((s, si) => {
      const e = edges(s);
      for (let j = 0; j < e.length - 1; j++) {
        // tangency points halfway in the same sine spacing: the far-wake drag needs it
        const m = s.even ? (e[j] + e[j + 1]) / 2 : Math.sin((Math.asin(e[j]) + Math.asin(e[j + 1])) / 2), L = s.at(e[j]), R = s.at(e[j + 1]), M = s.at(m), dy = R.y - L.y, dz = R.z - L.z, w = Math.hypot(dy, dz);
        const st = { surf: si, name: s.name, q: s.q || 1, eta: m, c: (L.c + R.c) / 2, w, y: M.y, z: M.z, xLE: M.x, twist: M.twist, n0: [0, -dz / w, dy / w], first: P.length, n: s.nc, area: w * (L.c + R.c) / 2, L, R };
        for (let i = 0; i < s.nc; i++) {
          const f0 = i / s.nc, f1 = (i + 1) / s.nc, fb = f0 + 0.25 / s.nc, fc = f0 + 0.75 / s.nc, th = M.twist - s.slope(fc);
          const gain = {}; Object.entries(s.controls || {}).forEach(([k, c]) => {
            // a hinge inside the panel turns it by the share of its slope at the tangency point
            const on = Math.max(0, Math.min(1, (f1 - c.hinge) / (f1 - f0))); if (on && c.gain(m)) gain[k] = GAIN * on * c.gain(m);
          });
          P.push({ strip: strips.length, f0, f1, ax: L.x + fb * L.c, ay: L.y, az: L.z, bx: R.x + fb * R.c, by: R.y, bz: R.z,
            cx: M.x + fc * M.c, cy: M.y, cz: M.z, mx: M.x + fb * M.c, nx: Math.sin(th), ny: st.n0[1] * Math.cos(th), nz: st.n0[2] * Math.cos(th),
            tx: Math.cos(th), ty: -st.n0[1] * Math.sin(th), tz: -st.n0[2] * Math.sin(th), dx: (f1 - f0) * M.c, gain });
        }
        strips.push(st);
      }
    });
    const n = P.length, A = new Float64Array(n * n), W = [new Float64Array(n * n), new Float64Array(n * n), new Float64Array(n * n)];
    for (let i = 0; i < n; i++) {
      const p = P[i], si = strips[p.strip].surf;
      for (let j = 0; j < n; j++) {
        const q = P[j], other = strips[q.strip].surf !== si, core = other ? (0.5 * strips[q.strip].w) ** 2 : 0;
        horseshoe(p.cx / beta, p.cy, p.cz, q.ax / beta, q.ay, q.az, q.bx / beta, q.by, q.bz, true, core);
        A[i * n + j] = V3[0] / beta * p.nx + V3[1] * p.ny + V3[2] * p.nz;
        horseshoe(p.mx / beta, p.cy, p.cz, q.ax / beta, q.ay, q.az, q.bx / beta, q.by, q.bz, i !== j, core);
        W[0][i * n + j] = V3[0] / beta; W[1][i * n + j] = V3[1]; W[2][i * n + j] = V3[2];
      }
    }
    const piv = factor(A, n);
    // far wake: normal wash at every strip from every strip's pair of trailing legs
    const m = strips.length, T = new Float64Array(m * m);
    for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) {
      const s = strips[i], q = strips[j], core = q.surf !== s.surf ? (0.5 * q.w) ** 2 : 0; let v = 0, w = 0;
      [[q.L, -1], [q.R, 1]].forEach(([e, g]) => { const dy = s.y - e.y, dz = s.z - e.z, r2 = dy * dy + dz * dz + core; v += -g * -dz / r2; w += -g * dy / r2; });
      T[i * m + j] = (v * s.n0[1] + w * s.n0[2]) / (2 * Math.PI);
    }

    /** Free stream plus rotation at a point, in units of the flight speed. */
    function onset(s, x, y, z, out) {
      const a = s.alpha || 0, b = s.beta || 0, wx = -2 * (s.p || 0) / ref.b, wy = 2 * (s.q || 0) / ref.c, wz = -2 * (s.r || 0) / ref.b;
      const rx = x - ref.x, ry = y, rz = z - ref.z;
      out[0] = Math.cos(a) * Math.cos(b) - (wy * rz - wz * ry); out[1] = -Math.sin(b) - (wz * rx - wx * rz); out[2] = Math.sin(a) * Math.cos(b) - (wx * ry - wy * rx);
    }
    const V = new Float64Array(3);
    /**
     * State s: alpha, beta [rad], p, q, r (pb/2V, qc/2V, rb/2V), de, da, dr, df [rad], decamber (per strip, rad).
     * Returns coefficients in stability axes (lift, drag, side) and body-axis moments about ref, with strip data.
     */
    function run(s) {
      const g = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const p = P[i]; onset(s, p.cx, p.cy, p.cz, V); let th = s.decamber ? s.decamber[p.strip] : 0;
        for (const k in p.gain) if (s[k]) th += p.gain[k] * s[k];
        g[i] = -(V[0] * p.nx + V[1] * p.ny + V[2] * p.nz) - th * (V[0] * p.tx + V[1] * p.ty + V[2] * p.tz);
      }
      solve(A, piv, n, g);
      let X = 0, Y = 0, Z = 0, L = 0, M = 0, N = 0; const G = new Float64Array(m), cl = new Float64Array(m), cmq = new Float64Array(m), dcp = new Float64Array(n), fz = new Float64Array(m);
      for (let i = 0; i < n; i++) {
        const p = P[i]; onset(s, p.mx, p.cy, p.cz, V); let u = V[0], v = V[1], w = V[2]; const o2 = i * n, W0 = W[0], W1 = W[1], W2 = W[2];
        for (let j = 0; j < n; j++) { u += W0[o2 + j] * g[j]; v += W1[o2 + j] * g[j]; w += W2[o2 + j] * g[j]; }
        const st = strips[p.strip], lx = p.bx - p.ax, ly = p.by - p.ay, lz = p.bz - p.az, k = 2 * g[i] * st.q;   // force / dynamic pressure
        const fx = k * (v * lz - w * ly), fy = k * (w * lx - u * lz), f3 = k * (u * ly - v * lx), rx = p.mx - ref.x, ry = p.cy, rz = p.cz - ref.z;
        X += fx; Y += fy; Z += f3; L += ry * f3 - rz * fy; M += rz * fx - rx * f3; N += rx * fy - ry * fx;
        const fn = fy * st.n0[1] + f3 * st.n0[2]; G[p.strip] += g[i]; fz[p.strip] += fn;
        cmq[p.strip] -= fn * (p.mx - st.xLE - 0.25 * st.c); dcp[i] = 2 * g[i] / p.dx;
      }
      let Di = 0; for (let i = 0; i < m; i++) { let w = 0; for (let j = 0; j < m; j++) w += T[i * m + j] * G[j]; Di += G[i] * w * strips[i].w * strips[i].q; }
      for (let i = 0; i < m; i++) { cl[i] = 2 * G[i] / strips[i].c; cmq[i] /= strips[i].area * strips[i].c; fz[i] /= strips[i].area; }
      const a = s.alpha || 0, S = ref.S;
      return { CL: (Z * Math.cos(a) - X * Math.sin(a)) / S, CDi: Di / S, CY: Y / S, Cl: -L / (S * ref.b), Cm: M / (S * ref.c), Cn: -N / (S * ref.b), gamma: g, G, cl, cn: fz, cm: cmq, dcp, state: s };
    }

    /**
     * With section polars: sec(strip, angle [deg]) -> { cl, cd, cm }. Adds profile drag and stall.
     * Iterates a decambering angle per strip until lattice and polar agree. With s.trim the elevator holds the
     * pitching moment, fuselage included, at zero.
     */
    function runViscous(s, sec, start) {
      s = Object.assign({}, s); s.de = (s.trim && start && start.de) || s.de || 0; start = start && start.decamber;
      const Cmde = s.trim ? (run({ alpha: s.alpha, de: 0.05 }).Cm - run({ alpha: s.alpha, de: -0.05 }).Cm) / 0.1 : 0;
      const th = start ? Float64Array.from(start) : new Float64Array(m), l0 = strips.map((st, i) => sec(i, 0).alphaL0 * D2R);
      let r, err = 0, it = 0;
      for (; it < 80; it++) {
        r = run(Object.assign({}, s, { decamber: th })); err = 0;
        if (s.trim) { const d = -(r.Cm + (this.fus ? this.fus.Cma : 0) * s.alpha) / Cmde; s.de += 0.7 * d; err = Math.abs(d); }
        for (let i = 0; i < m; i++) {
          const ae = r.cl[i] / (2 * Math.PI) * beta - th[i] + l0[i], v = sec(i, ae / D2R), d = (v.cl - r.cl[i]) / (2 * Math.PI);
          th[i] += (it < 30 ? 0.5 : 0.25) * d; err = Math.max(err, Math.abs(d)); r.ae = r.ae || new Float64Array(m); r.ae[i] = ae;
        }
        if (err < 1e-4) break;
      }
      let CDp = 0, Cm = 0; r.cd = new Float64Array(m); r.stalled = new Uint8Array(m);
      for (let i = 0; i < m; i++) { const v = sec(i, r.ae[i] / D2R); r.cd[i] = v.cd; r.stalled[i] = v.stalled ? 1 : 0; CDp += v.cd * strips[i].area * strips[i].q; if (v.dcm) Cm += v.dcm * strips[i].area * strips[i].c * strips[i].n0[2]; }
      r.de = s.de || 0; r.CDp = CDp / ref.S; r.Cm += Cm / (ref.S * ref.c); r.decamber = th; r.iterations = it; r.residual = err;
      return r;
    }
    /**
     * Wash of the whole lattice at other points, such as the fuselage skin: pts = [[x, y, z], ...], core = smoothing radius [m].
     * Returns f(gamma) -> velocity over the free stream, 3 numbers a point.
     */
    function wash(pts, core) {
      const N = pts.length, M = new Float64Array(3 * N * n); pts.forEach((p, i) => { for (let j = 0; j < n; j++) { const q = P[j], o = 3 * (i * n + j); horseshoe(p[0] / beta, p[1], p[2], q.ax / beta, q.ay, q.az, q.bx / beta, q.by, q.bz, true, core * core); M[o] = V3[0] / beta; M[o + 1] = V3[1]; M[o + 2] = V3[2]; } });
      return (g) => { const v = new Float64Array(3 * N); for (let i = 0, o = 0; i < N; i++) { let a = 0, b = 0, c = 0; for (let j = 0; j < n; j++, o += 3) { a += M[o] * g[j]; b += M[o + 1] * g[j]; c += M[o + 2] * g[j]; } v[3 * i] = a; v[3 * i + 1] = b; v[3 * i + 2] = c; } return v; };
    }
    return { strips, panels: P, n, m, ref, mach, run, runViscous, wash };
  }

  // -------------------------------------------------------------- whole aircraft
  /**
   * What the lattice leaves out: the fuselage, per rad. Pitch: Multhopp's strips, pi/2 int w^2 (dbeta/dalpha) dx, with
   * 1.2 ahead of the wing (upwash), 0 along the root chord and rising to 1 - de/da at the tail. Yaw, side force
   * and wing-body dihedral effect: the estimates of physics.js.
   */
  function fuselage(ac, ref, g) {
    const w = ac.fusWidth, d = 1.2 * w, L = ac.fusLength, vol = 0.45 * w * d * L, zw = (ac.wingMount === 'low' ? 0.4 : -0.4) * d, A = ref.b * ref.b / ref.S;
    const x0 = ac.xWing - 0.25 * g.cr, x1 = ac.xWing + 0.75 * g.cr, xt = ac.xWing + ac.hArm, down = Math.min(0.8, 3.2 / A); let I = 0;
    for (let i = 0; i < 60; i++) {
      const x = (i + 0.5) / 60 * L, f = x / L, wx = w * (f < 0.12 ? 0.7 + 2.5 * f : f < 0.45 ? 1 : 1 - 0.85 * (f - 0.45) / 0.55);
      I += wx * wx * (x < x0 ? 1.2 : x < x1 ? 0 : Math.min(1, (x - x1) / (xt - x1)) * (1 - down)) * L / 60;
    }
    return { Cma: Math.PI / 2 * I / (ref.S * ref.c), Cnb: -1.3 * vol / (ref.S * ref.b) * (d / w), CYb: -2 * 0.8 * (Math.PI / 4) * w * d / ref.S, Clb: 1.2 * Math.sqrt(A) * (zw / ref.b) * ((d + w) / ref.b) };
  }

  /** Lattice of a Wingwright design. AF = airfoil.js, k = Kulfan weights of the wing section. */
  function ofAircraft(ac, geom, xcg, AF, k, o) {
    const ref = { S: ac.area, b: ac.span, c: geom.mac, x: xcg, z: 0 };
    const lat = create(surfacesOf(ac, geom, Object.assign({ slope: k ? camberSlope(AF, k) : null }, o)), ref, o);
    lat.fus = fuselage(ac, ref, geom); return lat;
  }

  /**
   * Derivatives about a state in stability axes (x along the flight path), per rad and per unit of pb/2V, qc/2V, rb/2V.
   * da > 0 rolls right, de > 0 trailing edge down, dr > 0 trailing edge to starboard (yaws left).
   */
  function derivatives(lat, s0) {
    const h = 0.01, f = lat.fus || { Cma: 0, Cnb: 0, CYb: 0, Clb: 0 }, ca = Math.cos(s0.alpha || 0), sa = Math.sin(s0.alpha || 0);
    const diff = (step) => {
      const at = (g) => { const s = Object.assign({}, s0); Object.entries(step).forEach(([k, v]) => { s[k] = (s[k] || 0) + g * h * v; }); const r = lat.run(s); return { CL: r.CL, CY: r.CY, Cm: r.Cm, Cl: r.Cl * ca + r.Cn * sa, Cn: r.Cn * ca - r.Cl * sa }; };
      const a = at(1), b = at(-1), d = {}; Object.keys(a).forEach((c) => { d[c] = (a[c] - b[c]) / (2 * h); }); return d;
    };
    const A = diff({ alpha: 1 }), B = diff({ beta: 1 }), P = diff({ p: ca, r: sa }), Q = diff({ q: 1 }), R = diff({ p: -sa, r: ca }), e = diff({ de: 1 }), a = diff({ da: 1 }), r = diff({ dr: 1 }), fl = diff({ df: 1 });
    const d = { CLa: A.CL, Cma: A.Cm + f.Cma, CLq: Q.CL, Cmq: Q.Cm, CLde: e.CL, Cmde: e.Cm, CLdf: fl.CL, Cmdf: fl.Cm,
      CYb: B.CY + f.CYb, Clb: B.Cl + f.Clb, Cnb: B.Cn + f.Cnb, CYp: P.CY, Clp: P.Cl, Cnp: P.Cn, CYr: R.CY, Clr: R.Cl, Cnr: R.Cn,
      CYda: a.CY, Clda: a.Cl, Cnda: a.Cn, CYdr: r.CY, Cldr: r.Cl, Cndr: r.Cn };
    d.sm = -d.Cma / d.CLa; d.xnp = lat.ref.x + d.sm * lat.ref.c;
    return d;
  }

  /** Angle of attack and elevator for a lift coefficient with no pitching moment (linear). */
  function trim(lat, CL, s0) {
    const b = Object.assign({ alpha: 0, de: 0 }, s0), fus = lat.fus ? lat.fus.Cma : 0; let a = b.alpha, e = b.de;
    for (let i = 0; i < 3; i++) {
      const at = (x, y) => { const r = lat.run(Object.assign({}, b, { alpha: x, de: y })); return [r.CL - CL, r.Cm + fus * x]; };
      const f = at(a, e), fa = at(a + 0.01, e), fe = at(a, e + 0.01), j = [(fa[0] - f[0]) / 0.01, (fe[0] - f[0]) / 0.01, (fa[1] - f[1]) / 0.01, (fe[1] - f[1]) / 0.01], D = j[0] * j[3] - j[1] * j[2];
      a -= (j[3] * f[0] - j[1] * f[1]) / D; e -= (-j[2] * f[0] + j[0] * f[1]) / D;
    }
    return Object.assign({}, b, { alpha: a, de: e });
  }

  /**
   * Section data for runViscous. net = unpacked network, k = wing section, V [m/s], nu [m2/s].
   * Polars at a few Reynolds numbers, straight lines between; thickness-only sections for tail and fin.
   */
  function sections(lat, AF, net, k, V, nu, o) {
    o = o || {}; const step = 1, a0 = -14, na = 41, cache = {};
    const table = (key, shape, Re) => cache[key + Re] || (cache[key + Re] = (() => {
      const pts = []; for (let i = 0; i < na; i++) pts.push(AF.evaluate(net, shape, a0 + i * step, Re, { mach: lat.mach, xtrU: o.xtr, xtrL: o.xtr, ncrit: o.ncrit }));
      const s = AF.summary(pts), cs = o.clmaxFactor || 1;
      // the lift curve is flat at its top: a strip counts as stalled from 98 % of the maximum on
      const i = pts.findIndex((p) => p.alpha > 0 && p.cl >= 0.98 * s.clmax), aS = i > 0 ? pts[i - 1].alpha + step * (0.98 * s.clmax - pts[i - 1].cl) / (pts[i].cl - pts[i - 1].cl) : s.aStall;
      return { pts, alphaL0: s.alphaL0, aStall: aS, clmax: s.clmax * cs, cs };
    })());
    const thin = (t) => AF.naca('00' + String(Math.max(4, Math.min(30, Math.round(t * 100)))).padStart(2, '0')), tails = { tail: thin(o.hTc || 0.09), fin: thin(o.vTc || 0.09) };
    const Rs = [2e5, 4e5, 8e5, 1.6e6, 3.2e6, 6.4e6, 1.28e7];
    const mine = lat.strips.map((s) => {
      const Re = Math.max(Rs[0], Math.min(Rs[6] * 0.999, V * s.c / nu)); let i = 0; while (Re >= Rs[i + 1]) i++; const f = Math.log(Re / Rs[i]) / Math.log(2);
      const sh = s.name === 'wing' ? k : tails[s.name], key = s.name === 'wing' ? 'w' : s.name; return { A: table(key, sh, Rs[i]), B: table(key, sh, Rs[i + 1]), f };
    });
    const read = (t, a) => {
      const x = Math.max(0, Math.min(na - 1.001, (a - a0) / step)), i = Math.floor(x), f = x - i, p = t.pts[i], q = t.pts[i + 1]; let cl = p.cl + f * (q.cl - p.cl); const cd = p.cd + f * (q.cd - p.cd), cm = p.cm + f * (q.cm - p.cm);
      // measured maximum lift is lower than computed: bend the top of the lift curve down to the factor
      if (t.cs < 1 && cl > 0) { const top = t.clmax / t.cs, u = Math.min(1, cl / top); cl *= 1 - (1 - t.cs) * Math.pow(u, 4); }
      return { cl, cd, cm };
    };
    return (i, a) => { const m = mine[i], p = read(m.A, a), q = read(m.B, a), f = m.f; return { cl: p.cl + f * (q.cl - p.cl), cd: p.cd + f * (q.cd - p.cd), cm: p.cm + f * (q.cm - p.cm), alphaL0: m.A.alphaL0 + f * (m.B.alphaL0 - m.A.alphaL0), aStall: m.A.aStall + f * (m.B.aStall - m.A.aStall), stalled: a > m.A.aStall + f * (m.B.aStall - m.A.aStall) }; };
  }

  const API = { surfacesOf, create, ofAircraft, derivatives, trim, sections, camberSlope, fuselage };
  root.WWLattice = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

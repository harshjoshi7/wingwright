/*
 * Air flowing round an airfoil, for the smoke lines of the wind tunnel (lab.js).
 *
 * Source and vortex panels (Hess and Smith), with the boundary layer as a thin source along the surface: a layer
 * that thickens pushes the outer flow away by d(ue delta*)/ds, so a stalled airfoil gets its wide wake. The lift is
 * the one the airfoil analysis gives (o.cl); without it the flow leaves the trailing edge smoothly (Kutta).
 * Lengths in chords, speeds in units of the free stream. Body axes: x from nose to tail, y up.
 *
 * The influence of every panel on a grid is kept, so a new angle of attack costs a few milliseconds.
 * Runs in the browser (window.WWFlow2D) and in Node (module.exports).
 */
(function (root) {
  'use strict';
  const PI2 = 1 / (2 * Math.PI), D2R = Math.PI / 180;

  /** Grid lines from a to b with steps of h between c0 and c1 and steps growing outwards. */
  function lines(a, b, c0, c1, h) {
    const n = Math.round((c1 - c0) / h), g = []; for (let i = 0; i <= n; i++) g.push(c0 + (c1 - c0) * i / n);
    for (let s = h; g[0] > a;) { s *= 1.22; g.unshift(Math.max(a, g[0] - s)); } for (let s = h; g[g.length - 1] < b;) { s *= 1.22; g.push(Math.min(b, g[g.length - 1] + s)); }
    return Float64Array.from(g);
  }

  /** Velocity at (x, y) from a panel of unit source strength. A vortex panel (clockwise) is the same turned by -90 degrees. */
  function source(p, x, y, out) {
    const dx = x - p.x, dy = y - p.y, s = dx * p.tx + dy * p.ty, n = dx * p.nx + dy * p.ny, r1 = s * s + n * n, e = s - p.L, r2 = e * e + n * n;
    const us = 0.5 * PI2 * Math.log(r1 / r2), un = PI2 * Math.atan2(n * p.L, s * e + n * n);
    out[0] = us * p.tx + un * p.nx; out[1] = us * p.ty + un * p.ny; return Math.min(r1, r2);
  }

  function solveLU(A, n) {
    const piv = new Int32Array(n);
    for (let c = 0; c < n; c++) {
      let b = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r * n + c]) > Math.abs(A[b * n + c])) b = r; piv[c] = b;
      if (b !== c) for (let j = 0; j < n; j++) { const t = A[c * n + j]; A[c * n + j] = A[b * n + j]; A[b * n + j] = t; }
      for (let r = c + 1; r < n; r++) { const f = A[r * n + c] /= A[c * n + c]; if (f) for (let j = c + 1; j < n; j++) A[r * n + j] -= f * A[c * n + j]; }
    }
    return (b) => {
      const x = Float64Array.from(b); for (let c = 0; c < n; c++) { const t = x[c]; x[c] = x[piv[c]]; x[piv[c]] = t; }
      for (let r = 1; r < n; r++) { let s = x[r]; for (let j = 0; j < r; j++) s -= A[r * n + j] * x[j]; x[r] = s; }
      for (let r = n - 1; r >= 0; r--) { let s = x[r]; for (let j = r + 1; j < n; j++) s -= A[r * n + j] * x[j]; x[r] = s / A[r * n + r]; }
      return x;
    };
  }

  /** AF: airfoil.js; k: Kulfan weights; o: { n panels a side, grid: false for no field }. */
  function create(AF, k, o) {
    o = o || {}; const w = k.slice(); w[17] = 0;                      // sharp trailing edge
    const pts = AF.coords(w, o.n || 46), N = pts.length - 1, P = [];
    for (let i = 0; i < N; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L; P.push({ x: a[0], y: a[1], L, tx, ty, nx: ty, ny: -tx, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }); }
    // normal and tangential velocity at the middle of every panel; the unknowns are N sources and one vortex strength
    const n = N + 1, An = new Float64Array(N * N), At = new Float64Array(N * N), Bn = new Float64Array(N), Bt = new Float64Array(N), v = [0, 0];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const p = P[i]; if (i === j) { v[0] = 0.5 * p.nx; v[1] = 0.5 * p.ny; } else source(P[j], p.cx, p.cy, v);
      An[i * N + j] = v[0] * p.nx + v[1] * p.ny; At[i * N + j] = v[0] * p.tx + v[1] * p.ty; Bn[i] += v[1] * p.nx - v[0] * p.ny; Bt[i] += v[1] * p.tx - v[0] * p.ty;
    }
    const M = new Float64Array(n * n), H = new Float64Array(N * N);
    for (let i = 0; i < N; i++) { for (let j = 0; j < N; j++) { M[i * n + j] = An[i * N + j]; H[i * N + j] = An[i * N + j]; } M[i * n + N] = Bn[i]; }
    for (let j = 0; j < N; j++) M[N * n + j] = At[j] + At[(N - 1) * N + j]; M[N * n + N] = Bt[0] + Bt[N - 1];
    const kutta = solveLU(M, n), free = solveLU(H, N), per = P.reduce((s, p) => s + p.L, 0);

    // field
    let gx, gy, nx = 0, ny = 0, A, B, Ga, Gb, near, U, V, inside;
    if (o.grid !== false) {
      gx = lines(-1.7, 3, -0.05, 1.06, 0.02); gy = lines(-1.7, 1.7, -0.2, 0.24, 0.0145); nx = gx.length; ny = gy.length; const m = nx * ny;
      A = new Float32Array(m * N); B = new Float32Array(m * N); Ga = new Float32Array(m); Gb = new Float32Array(m); near = new Float32Array(m); U = new Float32Array(m); V = new Float32Array(m); inside = new Uint8Array(m);
      for (let q = 0, r = 0; r < ny; r++) for (let c = 0; c < nx; c++, q++) {
        const x = gx[c], y = gy[r]; let d = 9; for (let j = 0; j < N; j++) { const e = source(P[j], x, y, v); if (e < d) d = e; A[q * N + j] = v[0]; B[q * N + j] = v[1]; Ga[q] += v[1]; Gb[q] -= v[0]; }
        near[q] = Math.sqrt(d); inside[q] = x > 0 && x < 1 && y < AF.surface(w, x, 1) && y > AF.surface(w, x, -1) ? 1 : 0;
      }
    }

    /** Displacement of the boundary layer as normal velocity: o.bl = result of AF.evaluate(..., { bl: true }). */
    function blowing(bl) {
      const vn = new Float64Array(N); if (!bl) return vn;
      const X = AF.BL_X, side = (s) => { const m = s.ue.map((u, i) => Math.abs(u) * Math.min(0.12, s.theta[i] * s.H[i])); return (x) => { const f = Math.max(0, Math.min(X.length - 1.001, x * X.length - 0.5)), i = Math.max(1, Math.min(X.length - 2, Math.round(f))); return x < 0.04 ? 0 : Math.max(-0.02, Math.min(0.25, (m[i + 1] - m[i - 1]) / (X[i + 1] - X[i - 1]))); }; };
      const up = side(bl.upper), lo = side(bl.lower); P.forEach((p, i) => { vn[i] = (i < N / 2 ? up : lo)(p.cx) * Math.abs(p.tx); }); return vn;
    }

    /** o: { alpha [deg], bl, cl }. Returns { cl, cp at the panel middles, gamma }. */
    function solve(q) {
      const a = q.alpha * D2R, ca = Math.cos(a), sa = Math.sin(a), vn = blowing(q.bl), b = new Float64Array(n);
      for (let i = 0; i < N; i++) b[i] = vn[i] - (ca * P[i].nx + sa * P[i].ny); b[N] = -(ca * (P[0].tx + P[N - 1].tx) + sa * (P[0].ty + P[N - 1].ty));
      let x, g; if (q.cl == null) { x = kutta(b); g = x[N]; } else { g = q.cl / (2 * per); x = free(b.subarray(0, N).map((t, i) => t - g * Bn[i])); }
      const cp = new Float64Array(N); for (let i = 0; i < N; i++) { let t = ca * P[i].tx + sa * P[i].ty + g * Bt[i]; for (let j = 0; j < N; j++) t += At[i * N + j] * x[j]; cp[i] = 1 - t * t; }
      if (U) for (let m = 0, r = 0; m < nx * ny; m++, r += N) { if (inside[m]) { U[m] = V[m] = 0; continue; } let u = ca + g * Ga[m], w2 = sa + g * Gb[m]; for (let j = 0; j < N; j++) { u += A[r + j] * x[j]; w2 += B[r + j] * x[j]; } U[m] = u; V[m] = w2; }
      return { cl: 2 * g * per, cp, gamma: g };
    }

    const find = (g, m, x) => { let lo = 0, hi = m - 1; while (hi - lo > 1) { const c = (lo + hi) >> 1; if (g[c] > x) hi = c; else lo = c; } return lo; };
    /** Velocity [u, v] and distance to the surface at a point, body axes. */
    function at(x, y, out) {
      x = Math.max(gx[0], Math.min(gx[nx - 1] - 1e-9, x)); y = Math.max(gy[0], Math.min(gy[ny - 1] - 1e-9, y));
      const c = find(gx, nx, x), r = find(gy, ny, y), s = (x - gx[c]) / (gx[c + 1] - gx[c]), t = (y - gy[r]) / (gy[r + 1] - gy[r]), q = r * nx + c;
      const w0 = (1 - s) * (1 - t), w1 = s * (1 - t), w2 = (1 - s) * t, w3 = s * t, mix = (F) => w0 * F[q] + w1 * F[q + 1] + w2 * F[q + nx] + w3 * F[q + nx + 1];
      out[0] = mix(U); out[1] = mix(V); out[2] = mix(near); return out;
    }

    /**
     * One smoke line in tunnel axes (free stream along +x, airfoil turned nose-up about its quarter chord) from (x0, y0)
     * to x = x1. Returns { x[], y[], t[] }, t being the time the air has taken in chords per free-stream speed.
     */
    function trace(alpha, x0, y0, x1) {
      const a = alpha * D2R, c = Math.cos(a), s = Math.sin(a), X = [x0], Y = [y0], T = [0], f = [0, 0, 0]; let x = x0, y = y0, t = 0;
      const vel = (px, py) => { const qx = px - 0.25, bx = 0.25 + qx * c - py * s, by = qx * s + py * c; at(bx, by, f); const u = f[0] * c + f[1] * s, v2 = -f[0] * s + f[1] * c; f[0] = u; f[1] = v2; return f; };
      for (let i = 0; i < 700 && x < x1; i++) {
        vel(x, y); const sp = Math.hypot(f[0], f[1]), ds = Math.max(0.006, Math.min(0.045, 0.3 * f[2])); let h = ds / Math.max(0.12, sp);
        vel(x + 0.5 * h * f[0], y + 0.5 * h * f[1]); x += h * f[0]; y += h * f[1]; t += h;
        // the grid blurs the last hundredth of a chord: keep the line outside the airfoil
        const qx = x - 0.25, bx = 0.25 + qx * c - y * s; let by = qx * s + y * c;
        if (bx > 0 && bx < 1) { const hi = AF.surface(w, bx, 1) + 0.004, lo = AF.surface(w, bx, -1) - 0.004; if (by < hi && by > lo) { by = by - lo > hi - by ? hi : lo; x = 0.25 + (bx - 0.25) * c + by * s; y = -(bx - 0.25) * s + by * c; if (sp < 0.05) x += 0.004; } }
        X.push(x); Y.push(y); T.push(t);
      }
      return { x: X, y: Y, t: T };
    }
    return { panels: P, solve, at, trace, size: [nx, ny] };
  }

  const API = { create };
  root.WWFlow2D = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

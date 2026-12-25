/*
 * Air speed over a closed body, such as a fuselage: flat source panels on its surface (Hess and Smith, 1967). The oncoming
 * air may differ from panel to panel, so the wash of the wing can be added to it. Frictionless and incompressible.
 *
 * Runs in the browser (window.WWBody) and in Node (module.exports).
 */
(function (root) {
  'use strict';
  const P4 = 1 / (4 * Math.PI), sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.sqrt(dot(a, a));

  /** Flat panel through four corners, given anticlockwise as seen from outside. Two corners may coincide. */
  function panel(q) {
    const c = [0, 1, 2].map((k) => (q[0][k] + q[1][k] + q[2][k] + q[3][k]) / 4), n = cross(sub(q[2], q[0]), sub(q[3], q[1])), A = len(n) / 2; n.forEach((v, k) => { n[k] = v / (2 * A); });
    const p = q.map((r) => { const d = dot(sub(r, c), n); return [r[0] - d * n[0], r[1] - d * n[1], r[2] - d * n[2]]; }), e = [];
    for (let k = 0; k < 4; k++) { const a = p[k], b = p[(k + 1) % 4], d = sub(b, a), L = len(d); if (L > 1e-9) { const o = cross(d, n); e.push({ a, b, L, o: [o[0] / L, o[1] / L, o[2] / L] }); } }
    return { c, n, A, p, e, far: 16 * Math.max(...p.map((r) => dot(sub(r, c), sub(r, c)))) };
  }
  /** Solid angle of a triangle seen from the origin (Van Oosterom and Strackee, 1983). */
  function solid(a, b, c) { const A = len(a), B = len(b), C = len(c); return 2 * Math.atan2(dot(a, cross(b, c)), A * B * C + dot(a, b) * C + dot(a, c) * B + dot(b, c) * A); }
  /** Velocity at x from a panel of unit source strength; self = on the panel itself, outside. */
  function velocity(p, x, self, out) {
    const r = sub(x, p.c), d2 = dot(r, r); if (!self && d2 > p.far) { const f = P4 * p.A / (d2 * Math.sqrt(d2)); out[0] = f * r[0]; out[1] = f * r[1]; out[2] = f * r[2]; return out; }
    out[0] = out[1] = out[2] = 0;
    for (const e of p.e) { const s = len(sub(x, e.a)) + len(sub(x, e.b)), f = P4 * Math.log((s + e.L) / Math.max(1e-12, s - e.L)); out[0] += f * e.o[0]; out[1] += f * e.o[1]; out[2] += f * e.o[2]; }
    let w = 0.5; if (!self) { const q = p.p.map((v) => sub(v, x)); w = -P4 * (solid(q[0], q[1], q[2]) + solid(q[0], q[2], q[3])); }
    out[0] += w * p.n[0]; out[1] += w * p.n[1]; out[2] += w * p.n[2]; return out;
  }

  /**
   * Body from rings of points: point(i, j) -> [x, y, z] for i = 0..ni along the body and j = 0..nj around it (nj = 0 again).
   * Order: with j running round and i running back the normal of (i,j) (i,j+1) (i+1,j+1) (i+1,j) must point outwards; it is turned if not.
   * Returns { panels, ni, nj, solve(onset) } where onset holds the oncoming velocity at every panel centre, 3 numbers each,
   * and solve gives the speed at every centre. at(points, onset, sources) gives the velocity off the body, for the air around it.
   */
  function create(point, ni, nj) {
    const P = []; for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) P.push(panel([point(i, j), point(i, j + 1), point(i + 1, j + 1), point(i + 1, j)]));
    let vol = 0; P.forEach((p) => { vol += dot(p.c, p.n) * p.A / 3; }); if (vol < 0) { P.length = 0; for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) P.push(panel([point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)])); }
    const N = P.length, A = new Float64Array(N * N), U = new Float64Array(3 * N * N), v = [0, 0, 0], piv = new Int32Array(N);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { velocity(P[j], P[i].c, i === j, v); const o = 3 * (i * N + j); U[o] = v[0]; U[o + 1] = v[1]; U[o + 2] = v[2]; A[i * N + j] = dot(v, P[i].n); }
    for (let c = 0; c < N; c++) {
      let b = c; for (let r = c + 1; r < N; r++) if (Math.abs(A[r * N + c]) > Math.abs(A[b * N + c])) b = r; piv[c] = b;
      if (b !== c) for (let j = 0; j < N; j++) { const t = A[c * N + j]; A[c * N + j] = A[b * N + j]; A[b * N + j] = t; }
      const d = 1 / A[c * N + c]; for (let r = c + 1; r < N; r++) { const f = A[r * N + c] *= d; if (f) { const o = r * N, q = c * N; for (let j = c + 1; j < N; j++) A[o + j] -= f * A[q + j]; } }
    }
    function solve(on) {
      const x = new Float64Array(N); for (let i = 0; i < N; i++) { const n = P[i].n; x[i] = -(on[3 * i] * n[0] + on[3 * i + 1] * n[1] + on[3 * i + 2] * n[2]); }
      for (let c = 0; c < N; c++) { const t = x[c]; x[c] = x[piv[c]]; x[piv[c]] = t; }
      for (let r = 1; r < N; r++) { let s = x[r]; for (let j = 0; j < r; j++) s -= A[r * N + j] * x[j]; x[r] = s; }
      for (let r = N - 1; r >= 0; r--) { let s = x[r]; for (let j = r + 1; j < N; j++) s -= A[r * N + j] * x[j]; x[r] = s / A[r * N + r]; }
      const speed = new Float64Array(N); for (let i = 0; i < N; i++) { let a = on[3 * i], b = on[3 * i + 1], c = on[3 * i + 2]; for (let j = 0, o = 3 * i * N; j < N; j++, o += 3) { a += U[o] * x[j]; b += U[o + 1] * x[j]; c += U[o + 2] * x[j]; } speed[i] = Math.sqrt(a * a + b * b + c * c); }
      return { speed, sources: x };
    }
    function at(pts, on, x) {
      const out = new Float64Array(3 * pts.length); pts.forEach((p, i) => { let a = on[3 * i], b = on[3 * i + 1], c = on[3 * i + 2]; for (let j = 0; j < N; j++) { velocity(P[j], p, false, v); a += v[0] * x[j]; b += v[1] * x[j]; c += v[2] * x[j]; } out[3 * i] = a; out[3 * i + 1] = b; out[3 * i + 2] = c; }); return out;
    }
    return { panels: P, ni, nj, solve, at };
  }

  const API = { create };
  root.WWBody = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

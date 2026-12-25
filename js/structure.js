/*
 * Wing structure: a finite-element model of one wing half, built from the design and solved in the browser.
 *
 * Model: ribs at every station; skin, spar webs and ribs are 4-node plane-stress panels with incompatible modes
 * (Wilson, Taylor), spar caps, stringers and the strut are rods. Three displacements a node, banded Cholesky.
 * Two spars at 25 and 70 % chord. A cantilever wing is held at the side of the fuselage; a strut-braced wing hangs
 * there on one bolt a spar, as on the Cessna 172, and the strut takes the rest.
 * Checks: yield at limit load, ultimate at 1.5 x limit (CS/FAR 23.303, 23.305), stringers as columns between
 * the ribs (Johnson-Euler), skin buckling (Redshaw) with the buckled skin carrying only its effective width.
 * Modes: lumped masses, subspace iteration. Flutter: strip theory with Jones' unsteady lift on the wing modes.
 * Not modelled: rivet lines, cut-outs, fuel sloshing, control-surface flutter, the fuselage's own flexibility.
 *
 * Axes: x aft, y starboard, z up. SI units.
 * Runs in the browser (window.WWStructure) and in Node (module.exports).
 */
(function (root) {
  'use strict';
  const G0 = 9.80665;
  // E, nu, density, yield, ultimate, shear ultimate. Metals: MIL-HDBK-5J, sheet, rounded down.
  // Carbon: quasi-isotropic laminate at open-hole allowables, an assumption for conceptual design.
  const MATERIALS = {
    al2024: { name: 'Aluminium 2024-T3', E: 72.4e9, nu: 0.33, rho: 2780, Fy: 290e6, Fu: 434e6, Fsu: 262e6 },
    al6061: { name: 'Aluminium 6061-T6', E: 68.3e9, nu: 0.33, rho: 2710, Fy: 241e6, Fu: 290e6, Fsu: 186e6 },
    al7075: { name: 'Aluminium 7075-T6', E: 71.0e9, nu: 0.33, rho: 2800, Fy: 462e6, Fu: 538e6, Fsu: 317e6 },
    carbon: { name: 'Carbon laminate', E: 52e9, nu: 0.31, rho: 1580, Fy: 260e6, Fu: 290e6, Fsu: 170e6 },
  };
  const FS = 0.25, RS = 0.70, NET = 0.85;      // spar positions; net section left between rivet holes in tension
  const JOINTS = 1.2, SECONDARY = 2.3;         // joints and fittings; leading edge, flaps, ailerons and tips in kg per m2 of wing

  // ---------------------------------------------------------------- mesh
  /**
   * g: { half [m], y0 [m], chord(y), xq(y) quarter chord, z(y), twist(y) [rad], upper(f), lower(f) in chords }
   * s: { mat, cap [mm2], skin, web [mm], str (stringers a side), strA [mm2], rib [m], strut: {y, foot:[x,y,z], A [mm2]} | null, capShape(y) }
   */
  function mesh(g, s) {
    const nb = Math.max(6, Math.min(30, Math.round((g.half - g.y0) / s.rib))), ns = nb + 1, f = [0.08, 0.165, FS];
    for (let i = 1; i <= s.str; i++) f.push(FS + (RS - FS) * i / (s.str + 1));
    f.push(RS); const m = f.length, per = 2 * m + 1, nodes = [], ys = [];
    let js = -1; for (let i = 0; i <= nb; i++) ys.push(g.y0 + (g.half - g.y0) * i / nb);
    if (s.strut) { js = 1; ys.forEach((y, i) => { if (i && Math.abs(y - s.strut.y) < Math.abs(ys[js] - s.strut.y)) js = i; }); }
    ys.forEach((y) => {
      const c = g.chord(y), xq = g.xq(y), z = g.z(y), t = g.twist(y), put = (fx, v) => { const u = (fx - 0.25) * c, w = v * c; nodes.push([xq + u * Math.cos(t) + w * Math.sin(t), y, z - u * Math.sin(t) + w * Math.cos(t)]); };
      for (let i = m - 1; i >= 0; i--) put(f[i], g.upper(f[i])); put(0, 0); for (let i = 0; i < m; i++) put(f[i], g.lower(f[i]));   // round the box: rear spar, over the top, nose, underside
    });
    const F = 2, N = (i, k) => i * per + k, U = (j) => m - 1 - j, L = (j) => m + 1 + j, quads = [], rods = [], mm = 1e-3, mat = MATERIALS[s.mat] || MATERIALS.al2024;
    for (let i = 0; i < nb; i++) {
      const y = (ys[i] + ys[i + 1]) / 2, a = s.cap * 1e-6 * s.capShape(y);
      for (let k = 0; k < per - 1; k++) {
        const top = k < m, fr = top ? (f[m - 1 - k] + (k === m - 1 ? 0 : f[m - 2 - k])) / 2 : (f[k - m] + (k === m ? 0 : f[k - m - 1])) / 2;
        quads.push({ n: [N(i, k), N(i + 1, k), N(i + 1, k + 1), N(i, k + 1)], t: s.skin * mm, kind: 'skin', top, bay: i, f: fr });
      }
      quads.push({ n: [N(i, L(F)), N(i + 1, L(F)), N(i + 1, U(F)), N(i, U(F))], t: s.web * mm, kind: 'web', bay: i, f: FS });
      quads.push({ n: [N(i, L(m - 1)), N(i + 1, L(m - 1)), N(i + 1, U(m - 1)), N(i, U(m - 1))], t: 0.7 * s.web * mm, kind: 'web', bay: i, f: RS });
      [[U(F), 1, true], [L(F), 1, false], [U(m - 1), 0.4, true], [L(m - 1), 0.4, false]].forEach(([k, q, top]) => rods.push({ n: [N(i, k), N(i + 1, k)], A: q * a, kind: 'cap', top, bay: i, f: k === U(F) || k === L(F) ? FS : RS }));
      for (let j = 0; j < m; j++) if (j !== F && j !== m - 1) [[U(j), true], [L(j), false]].forEach(([k, top]) => rods.push({ n: [N(i, k), N(i + 1, k)], A: s.strA * 1e-6, kind: 'stringer', top, bay: i, f: f[j] }));
      rods.push({ n: [N(i, m), N(i + 1, m)], A: 0.5 * s.strA * 1e-6, kind: 'stringer', top: true, bay: i, f: 0 });
    }
    for (let i = 0; i <= nb; i++) {
      const t = Math.max(0.5, s.skin) * mm; quads.push({ n: [N(i, L(0)), N(i, U(0)), N(i, m)], t, kind: 'rib', st: i });
      for (let j = 0; j < m - 1; j++) quads.push({ n: [N(i, L(j)), N(i, L(j + 1)), N(i, U(j + 1)), N(i, U(j))], t, kind: 'rib', st: i });
    }
    const fixed = new Uint8Array(3 * nodes.length), fix = (n, a) => a.forEach((d) => { fixed[3 * n + d] = 1; });
    if (s.strut) [L(F), L(m - 1), U(F), U(m - 1)].forEach((k) => fix(N(0, k), [0, 2])); else for (let k = 0; k < per; k++) fix(N(0, k), [0, 1, 2]);
    // a braced wing hangs on one bolt a spar at half depth: the mean of upper and lower cap cannot move spanwise
    const pins = s.strut ? [[N(0, U(F)), N(0, L(F))], [N(0, U(m - 1)), N(0, L(m - 1))]] : [];
    const strut = s.strut ? { n: N(js, L(F)), foot: s.strut.foot, A: s.strut.A * 1e-6, rho: s.strut.rho || 0.022, st: js, mat: MATERIALS.al2024 } : null;
    return { nodes, ys, quads, rods, strut, pins, per, m, f, nb, ns, front: F, fixed, mat, U, L, N, bw: 6 * per - 1, set: s, g };
  }

  // ------------------------------------------------------------- elements
  /** Panel stiffness in its own plane, turned into the 3 directions: { K (3n x 3n), S (3 x 3n) stress at the centre, area }. */
  function panel(P, t, E, nu, eta) {
    const tri = P.length === 3; if (tri) P = [P[0], P[1], P[2], P[2]];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], un = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const e3 = un(cr(sub(P[2], P[0]), sub(P[3], P[1]))), mid = [0, 1, 2].map((i) => (P[1][i] + P[2][i] - P[0][i] - P[3][i]) / 2), d3 = dot(mid, e3), e1 = un(mid.map((v, i) => v - d3 * e3[i])), e2 = cr(e3, e1);
    const X = P.map((p) => [dot(sub(p, P[0]), e1), dot(sub(p, P[0]), e2)]);
    // a buckled skin keeps only the share eta of its spanwise and shear stiffness
    const q = E / (1 - nu * nu), e = eta == null ? 1 : eta, D = e === 1 ? [q, nu * q, q, E / (2 * (1 + nu))] : [E * e, 0, E, E / (2 * (1 + nu)) * Math.max(e, 0.35)];
    const kuu = Array.from({ length: 8 }, () => new Float64Array(8)), kua = Array.from({ length: 8 }, () => new Float64Array(4)), kaa = Array.from({ length: 4 }, () => new Float64Array(4)); let area = 0;
    const sx = [-1, 1, 1, -1], sy = [-1, -1, 1, 1], jac = (r, s) => { const J = [0, 0, 0, 0], dr = [], ds = []; for (let i = 0; i < 4; i++) { const a = sx[i] * (1 + sy[i] * s) / 4, b = sy[i] * (1 + sx[i] * r) / 4; dr.push(a); ds.push(b); J[0] += a * X[i][0]; J[1] += a * X[i][1]; J[2] += b * X[i][0]; J[3] += b * X[i][1]; } return { J, det: J[0] * J[3] - J[1] * J[2], dr, ds }; };
    const c0 = jac(0, 0), gp = 1 / Math.sqrt(3);
    const B = (o) => { const bx = [], by = []; for (let i = 0; i < 4; i++) { bx.push((o.J[3] * o.dr[i] - o.J[1] * o.ds[i]) / o.det); by.push((-o.J[2] * o.dr[i] + o.J[0] * o.ds[i]) / o.det); } return [bx, by]; };
    const addTo = (K, a, b, na, nb, w) => { for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) K[i][j] += w * (a[0][i] * (D[0] * b[0][j] + D[1] * b[1][j]) + a[1][i] * (D[1] * b[0][j] + D[2] * b[1][j]) + a[2][i] * D[3] * b[2][j]); };
    const strain = (bx, by, n) => { const m = [new Float64Array(2 * n), new Float64Array(2 * n), new Float64Array(2 * n)]; for (let i = 0; i < n; i++) { m[0][2 * i] = bx[i]; m[1][2 * i + 1] = by[i]; m[2][2 * i] = by[i]; m[2][2 * i + 1] = bx[i]; } return m; };
    for (const r of [-gp, gp]) for (const s of [-gp, gp]) {
      const o = jac(r, s), [bx, by] = B(o), w = o.det * t, bu = strain(bx, by, 4); area += o.det; addTo(kuu, bu, bu, 8, 8, w);
      if (tri) continue;
      const k = c0.det / o.det, ar = -2 * r * k / c0.det, as = -2 * s * k / c0.det, ba = strain([c0.J[3] * ar, -c0.J[1] * as], [-c0.J[2] * ar, c0.J[0] * as], 2); addTo(kua, bu, ba, 8, 4, w); addTo(kaa, ba, ba, 4, 4, w);
    }
    if (!tri) {
      const M = kaa.map((r, i) => Array.from(r).concat(Array.from({ length: 8 }, (_, j) => kua[j][i])));
      for (let c = 0; c < 4; c++) { const d = M[c][c]; for (let j = c; j < 12; j++) M[c][j] /= d; for (let r = 0; r < 4; r++) if (r !== c) { const f = M[r][c]; if (f) for (let j = c; j < 12; j++) M[r][j] -= f * M[c][j]; } }
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { let s = 0; for (let k = 0; k < 4; k++) s += kua[i][k] * M[k][4 + j]; kuu[i][j] -= s; }
    }
    const [bx, by] = B(c0), n = tri ? 3 : 4, T = [e1, e2], K = Array.from({ length: 12 }, () => new Float64Array(12)), S = [new Float64Array(12), new Float64Array(12), new Float64Array(12)];
    for (let a = 0; a < 4; a++) for (let i = 0; i < 3; i++) {
      const ex = bx[a] * e1[i], ey = by[a] * e2[i], gm = by[a] * e1[i] + bx[a] * e2[i], at = 3 * Math.min(a, n - 1) + i;
      S[0][at] += D[0] * ex + D[1] * ey; S[1][at] += D[1] * ex + D[2] * ey; S[2][at] += D[3] * gm;
      for (let b = 0; b < 4; b++) for (let j = 0; j < 3; j++) { let v = 0; for (let p = 0; p < 2; p++) for (let r = 0; r < 2; r++) v += T[p][i] * kuu[2 * a + p][2 * b + r] * T[r][j]; K[at][3 * Math.min(b, n - 1) + j] += v; }
    }
    return { K, S, area, n };
  }

  // ------------------------------------------------------------- assembly and solution
  function assemble(M, eta) {
    const nd = 3 * M.nodes.length, w = M.bw + 1, K = new Float64Array(nd * w), { E, nu } = M.mat;
    const put = (n, k) => { for (let a = 0; a < n.length; a++) for (let i = 0; i < 3; i++) { const r = 3 * n[a] + i; for (let b = 0; b < n.length; b++) for (let j = 0; j < 3; j++) { const c = 3 * n[b] + j; if (c <= r) K[r * w + c - r + M.bw] += k[3 * a + i][3 * b + j]; } } };
    M.quads.forEach((q, i) => { const e = eta && eta[i] < 1 ? eta[i] : 1; if (!q.el || e !== q.e) { q.el = panel(q.n.map((k) => M.nodes[k]), q.t, E, nu, e); q.e = e; } put(q.n, q.el.K); });
    M.rods.forEach((r) => { const a = M.nodes[r.n[0]], b = M.nodes[r.n[1]], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d), u = d.map((v) => v / L), k = E * r.A / L; r.L = L; r.u = u; put(r.n, Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) => k * u[i % 3] * u[j % 3] * ((i < 3) === (j < 3) ? 1 : -1)))); });
    if (M.strut) { const s = M.strut, a = M.nodes[s.n], d = [a[0] - s.foot[0], a[1] - s.foot[1], a[2] - s.foot[2]], L = Math.hypot(...d); s.L = L; s.u = d.map((v) => v / L); const k = s.mat.E * s.A / L; for (let i = 0; i < 3; i++) for (let j = 0; j <= i; j++) K[(3 * s.n + i) * w + j - i + M.bw] += k * s.u[i] * s.u[j]; }
    M.pins.forEach(([a, b]) => { [[a, a], [b, b], [Math.max(a, b), Math.min(a, b)]].forEach(([i, j]) => { const r = 3 * i + 1, c = 3 * j + 1; K[r * w + c - r + M.bw] += 2.5e9; }); });
    for (let r = 0; r < nd; r++) if (M.fixed[r]) { for (let c = Math.max(0, r - M.bw); c < r; c++) K[r * w + c - r + M.bw] = 0; for (let q = r + 1; q <= Math.min(nd - 1, r + M.bw); q++) K[q * w + r - q + M.bw] = 0; K[r * w + M.bw] = 1; }
    return K;
  }
  /** In-place Cholesky of the lower band. */
  function cholesky(K, nd, bw) {
    const w = bw + 1;
    for (let r = 0; r < nd; r++) {
      const r0 = Math.max(0, r - bw), o = r * w - r + bw;
      for (let c = r0; c <= r; c++) {
        const p = c * w - c + bw, k0 = Math.max(r0, c - bw); let s = K[o + c]; for (let k = k0; k < c; k++) s -= K[o + k] * K[p + k];
        if (c < r) K[o + c] = s / K[p + c]; else { if (!(s > 0)) throw new Error('The structure is a mechanism.'); K[o + r] = Math.sqrt(s); }
      }
    }
    return K;
  }
  function back(K, nd, bw, b) {
    const w = bw + 1, x = Float64Array.from(b);
    for (let r = 0; r < nd; r++) { const o = r * w - r + bw; let s = x[r]; for (let k = Math.max(0, r - bw); k < r; k++) s -= K[o + k] * x[k]; x[r] = s / K[o + r]; }
    for (let r = nd - 1; r >= 0; r--) { const o = r * w - r + bw, v = x[r] /= K[o + r]; for (let k = Math.max(0, r - bw); k < r; k++) x[k] -= K[o + k] * v; }
    return x;
  }

  // ------------------------------------------------------------- loads and masses
  /** Force F at (x, y) handed to the ribs either side and there to the box without changing force or moment. */
  function spread(M, R, x, y, F) {
    const ys = M.ys; let i = 0; while (i < M.nb - 1 && y > ys[i + 1]) i++; const t = Math.max(0, Math.min(1, (y - ys[i]) / (ys[i + 1] - ys[i])));
    [[i, 1 - t], [i + 1, t]].forEach(([k, s]) => {
      if (!s) return; const f = (x - M.g.xq(y)) / M.g.chord(y) + 0.25, m = M.m, put = (j, q) => { [[M.U(j), 0.6], [M.L(j), 0.4]].forEach(([n, h]) => { R[3 * M.N(k, n) + 2] += F * s * q * h; }); };
      const xf = (j) => M.f[j];
      if (f <= xf(0) || f >= xf(m - 1)) { const a = M.front, q = (f - xf(a)) / (xf(m - 1) - xf(a)); put(m - 1, q); put(a, 1 - q); } else { let j = 0; while (f > xf(j + 1)) j++; const q = (f - xf(j)) / (xf(j + 1) - xf(j)); put(j + 1, q); put(j, 1 - q); }
    });
  }
  /** Nodal masses [kg]: structure with joints, secondary structure behind and ahead of the box, fuel. */
  function masses(M, fuel) {
    const m = new Float64Array(M.nodes.length), part = { caps: 0, skin: 0, webs: 0, ribs: 0, stringers: 0, strut: 0, secondary: 0, fuel: 0 }, rho = M.mat.rho;
    if (!M.quads[0].el) assemble(M);
    M.quads.forEach((q) => { const w = q.el.area * q.t * rho * (q.kind === 'rib' ? 0.7 : 1); part[q.kind === 'skin' ? 'skin' : q.kind === 'web' ? 'webs' : 'ribs'] += w; q.n.forEach((n) => { m[n] += JOINTS * w / q.n.length; }); });
    M.rods.forEach((r) => { const w = r.A * r.L * rho; part[r.kind === 'cap' ? 'caps' : 'stringers'] += w; r.n.forEach((n) => { m[n] += JOINTS * w / 2; }); });
    if (M.strut) { const w = M.strut.A * M.strut.L * M.strut.mat.rho * 1.3; part.strut = w; m[M.strut.n] += w / 2; }
    ['caps', 'skin', 'webs', 'ribs', 'stringers'].forEach((k) => { part[k] *= JOINTS; });
    for (let i = 0; i < M.nb; i++) {
      const y = (M.ys[i] + M.ys[i + 1]) / 2, dy = M.ys[i + 1] - M.ys[i], c = M.g.chord(y), w = SECONDARY * c * dy, share = (k, q, W) => [i, i + 1].forEach((s) => { m[M.N(s, M.U(k))] += W * q / 4; m[M.N(s, M.L(k))] += W * q / 4; });
      part.secondary += w; share(0, 0.25, w); share(M.m - 1, 0.75, w);
      if (fuel && fuel.mass) { const a = Math.max(M.ys[i], fuel.y0), b = Math.min(M.ys[i + 1], fuel.y1); if (b > a) { const F = fuel.mass * (b - a) / (fuel.y1 - fuel.y0); part.fuel += F; share(M.front, 0.5, F); share(M.m - 1, 0.5, F); } }
    }
    let total = 0; Object.entries(part).forEach(([k, v]) => { if (k !== 'fuel') total += v; });
    return { m, part, total };
  }

  // ------------------------------------------------------------- static analysis
  /** Column strength of a cap or stringer between ribs: Johnson below half the yield stress lost, Euler above it. */
  function column(mat, A, L) {
    const r = 0.6 * Math.sqrt(A), l = L / Math.SQRT2 / r, Fe = Math.PI ** 2 * mat.E / (l * l);
    return Fe > mat.Fy / 2 ? mat.Fy * (1 - mat.Fy / (4 * Fe)) : Fe;
  }
  /** Compression a skin bay takes before it wrinkles: flat plate on simple supports plus curvature (Redshaw, halved for imperfections). */
  function wrinkle(mat, t, b, R) {
    const p = (Math.PI * t / b) ** 2, k = 12 * (1 - mat.nu ** 2) * (0.5 * t / R) ** 2; return mat.E / (6 * (1 - mat.nu ** 2)) * (Math.sqrt(k + p * p) + p);
  }

  /**
   * load: { air: [{x, y, F}] newtons, n: load factor, mass: from masses() }. Returns displacements, stresses and
   * reserves. Buckled skins lose stiffness, so a few passes are made (o.linear skips them).
   */
  function solve(M, load, o) {
    o = o || {}; const nd = 3 * M.nodes.length, R = new Float64Array(nd); load.air.forEach((p) => spread(M, R, p.x, p.y, p.F));
    if (load.mass) for (let i = 0; i < M.nodes.length; i++) R[3 * i + 2] -= load.n * G0 * load.mass.m[i];
    let sum = 0; for (let i = 2; i < nd; i += 3) sum += R[i];
    for (let i = 0; i < nd; i++) if (M.fixed[i]) R[i] = 0;
    const mat = M.mat, eta = o.eta ? Float64Array.from(o.eta) : new Float64Array(M.quads.length).fill(1); let u, Q, buckled = 0, pass = 0;
    if (M.bend == null) curvature(M);
    for (;; pass++) {
      u = back(cholesky(assemble(M, eta), nd, M.bw), nd, M.bw, R);
      let change = 0; buckled = 0;
      Q = M.quads.map((q, i) => {
        const s = [0, 0, 0]; q.n.forEach((n, a) => { for (let k = 0; k < 3; k++) { const v = u[3 * n + k], c = 3 * a + k; s[0] += q.el.S[0][c] * v; s[1] += q.el.S[1][c] * v; s[2] += q.el.S[2][c] * v; } });
        const r = { sx: s[0], sy: s[1], t: s[2], vm: Math.sqrt(s[0] * s[0] + s[1] * s[1] - s[0] * s[1] + 3 * s[2] * s[2]), eta: eta[i], wr: Infinity };
        if (q.kind === 'skin') {
          const c = Math.max(0, -s[0] / eta[i]), h = Math.abs(s[2]) / Math.max(eta[i], 0.35), Rc = c / q.cr, Rs = h / q.crs, x = (Rc + Math.sqrt(Rc * Rc + 4 * Rs * Rs)) / 2;   // interaction Rc + Rs^2 = 1
          r.wr = x > 1e-9 ? 1 / x : Infinity; const want = o.linear || x <= 1 ? 1 : Math.max(0.12, Math.sqrt(1 / x)); if (x > 1) buckled++;
          const next = eta[i] + 0.7 * (want - eta[i]); change = Math.max(change, Math.abs(next - eta[i])); q.next = next;
        } else q.next = 1;
        return r;
      });
      if (o.linear || change < 0.03 || pass >= 7) break;
      M.quads.forEach((q, i) => { eta[i] = q.next; });
    }
    const E = mat.E, B = M.rods.map((r) => { const a = 3 * r.n[0], b = 3 * r.n[1]; let e = 0; for (let k = 0; k < 3; k++) e += (u[b + k] - u[a + k]) * r.u[k]; return E * e / r.L; });
    const st = M.strut ? (() => { const s = M.strut; let e = 0; for (let k = 0; k < 3; k++) e += u[3 * s.n + k] * s.u[k]; const N = s.mat.E * s.A * e / s.L; return { N, sigma: N / s.A }; })() : null;
    return { u, Q, B, strut: st, lift: load.air.reduce((a, p) => a + p.F, 0), total: sum, eta, buckled, passes: pass + 1, n: load.n };
  }

  function curvature(M) {
    M.bend = 1; const { E, nu } = M.mat;
    M.quads.forEach((q) => {
      if (q.kind !== 'skin') return; const P = q.n.map((k) => M.nodes[k]), y = P[0][1], c = M.g.chord(y), b = Math.hypot(P[3][0] - P[0][0], P[3][2] - P[0][2]), a = Math.abs(P[1][1] - P[0][1]), h = 0.03, s = q.top ? M.g.upper : M.g.lower, f = Math.max(0.1, q.f);
      const R = c / Math.max(1e-3, Math.abs(s(f + h) - 2 * s(f) + s(f - h)) / (h * h)), sh = Math.min(a, b);
      q.cr = wrinkle(M.mat, q.t, Math.min(a, b), R); q.crs = (5.35 + 4 * (sh / Math.max(a, b)) ** 2) * Math.PI ** 2 * E / (12 * (1 - nu * nu)) * (q.t / sh) ** 2;
    });
  }

  /**
   * Strength reserves of a solution at limit load: how many times that load the part carries (1.5 = just meets
   * the ultimate-load rule). Returns the smallest per element and the one that fails first.
   */
  function reserves(M, r) {
    const { Fy, Fu, Fsu } = M.mat, best = { k: Infinity, what: '', at: null };
    const note = (k, what, bay, extra) => { if (k < best.k) { best.k = k; best.what = what; best.at = Object.assign({ y: bay == null ? null : (M.ys[bay] + M.ys[bay + 1]) / 2 }, extra); } return k; };
    const q = M.quads.map((e, i) => {
      if (e.kind === 'rib') return Infinity; const s = r.Q[i];
      if (e.kind === 'web') return note(Math.min(Fsu / Math.max(1, Math.abs(s.t)), Fu / Math.max(1, s.vm)), e.f < 0.5 ? 'front spar web' : 'rear spar web', e.bay, { quad: i });
      const inPlane = s.sx > 0 ? NET * Fu / Math.max(1, s.vm) : Math.min(Fu / Math.max(1, s.vm), Fsu / Math.max(1, Math.abs(s.t))); return note(inPlane, `${e.top ? 'upper' : 'lower'} skin`, e.bay, { quad: i });
    });
    const b = M.rods.map((e, i) => {
      // caps are held by web and skin, so they fail by yielding; stringers can bow between the ribs
      const s = r.B[i], c = s >= 0 ? NET * Fu : e.kind === 'cap' ? Fy : column(M.mat, e.A, e.L);
      return note(c / Math.max(1, Math.abs(s)), `${e.top ? 'upper' : 'lower'} ${e.kind === 'cap' ? (e.f < 0.5 ? 'front spar cap' : 'rear spar cap') : 'stringer'}${s < 0 && e.kind !== 'cap' ? ' buckling' : ''}`, e.bay, { rod: i });
    });
    if (r.strut) { const s = r.strut.sigma, m = M.strut.mat, l = M.strut.L / M.strut.rho, fe = Math.PI ** 2 * m.E / (l * l); note((s > 0 ? NET * m.Fu : Math.min(m.Fy, fe)) / Math.max(1, Math.abs(s)), s > 0 ? 'strut in tension' : 'strut buckling', null, { strut: true, y: M.ys[M.strut.st] }); }
    // yield is asked for at limit load, so it counts as 1.5 times its reserve
    let yk = Infinity; M.quads.forEach((e, i) => { if (e.kind !== 'rib') yk = Math.min(yk, Fy / Math.max(1, r.Q[i].vm)); }); M.rods.forEach((e, i) => { yk = Math.min(yk, Fy / Math.max(1, Math.abs(r.B[i]))); });
    const wr = M.quads.reduce((a, e, i) => (e.kind === 'skin' ? Math.min(a, r.Q[i].wr) : a), Infinity);
    return { quad: q, rod: b, ultimate: best.k, yield: yk, wrinkle: wr, what: best.what, at: best.at, ok: best.k >= 1.5 && yk >= 1 };
  }

  /**
   * Smooth stress and strain for contour pictures. The panels are most exact in their middle, so the values there are
   * carried to the corners in straight lines, along the span and round the section, and over the edges at the ends.
   * Nothing is averaged across the strut fitting, where the stress jumps, nor shear across a spar. Webs bend with
   * their caps. Returns four values per panel and two per rod: sx, sy, t [Pa]; ex, ey, g; share of the buckling stress of the skin b.
   */
  function nodal(M, r) {
    const n = M.quads.length, { E, nu } = M.mat, G = E / (2 * (1 + nu)), KEY = ['sx', 'sy', 't', 'ex', 'ey', 'g', 'b'], out = { rod: new Float32Array(2 * M.rods.length) }, mid = {}; KEY.forEach((k) => { out[k] = new Float32Array(4 * n); mid[k] = new Float64Array(n); });
    M.quads.forEach((q, i) => { const s = r.Q[i], e = s.eta, whole = !(e < 1); mid.sx[i] = s.sx; mid.sy[i] = s.sy; mid.t[i] = s.t; mid.ex[i] = whole ? (s.sx - nu * s.sy) / E : s.sx / (E * e); mid.ey[i] = whole ? (s.sy - nu * s.sx) / E : s.sy / E; mid.g[i] = s.t / (whole ? G : G * Math.max(e, 0.35)); mid.b[i] = s.wr > 0 && s.wr < Infinity ? 1 / s.wr : 0; });
    /** Values at both ends of each cell of a row from those in the middle: v(i), widths w(i), cut(i) true where cell i starts afresh. */
    const ends = (len, v, w, cut) => {
      const a = new Float64Array(2 * len);
      for (let i = 0; i < len; i++) for (const d of [-1, 1]) { const j = i + d, k = i - d, open = j < 0 || j >= len || cut(d < 0 ? i : j), back = k < 0 || k >= len || cut(d < 0 ? k : i); a[2 * i + (d > 0 ? 1 : 0)] = !open ? (v(i) * w(j) + v(j) * w(i)) / (w(i) + w(j)) : back ? v(i) : v(i) + (v(i) - v(k)) * w(i) / (w(i) + w(k)); }
      return a;
    };
    const nb = M.nb, js = M.strut ? M.strut.st : -1, along = (i) => i === js, dy = (i) => M.ys[i + 1] - M.ys[i], row = M.per + 1, S = M.per - 1, spar = [M.m - 1 - M.front, M.m + 1 + M.front];
    // skin: S strips round the section in every bay, then the two webs (see mesh)
    const wide = []; for (let k = 0; k < S; k++) { const a = M.nodes[k], b = M.nodes[k + 1]; wide.push(Math.hypot(a[0] - b[0], a[2] - b[2])); }
    KEY.forEach((key) => {
      const v = mid[key], o = out[key], cut = key === 't' || key === 'g' ? (k) => k === spar[0] || k === spar[1] : () => false, A = new Float64Array(2 * nb * S);
      for (let k = 0; k < S; k++) { const a = ends(nb, (i) => v[i * row + k], dy, along); for (let i = 0; i < nb; i++) { A[2 * (i * S + k)] = a[2 * i]; A[2 * (i * S + k) + 1] = a[2 * i + 1]; } }
      for (let i = 0; i < nb; i++) for (let e = 0; e < 2; e++) { const a = ends(S, (k) => A[2 * (i * S + k) + e], (k) => wide[k], cut); for (let k = 0; k < S; k++) { const q = 4 * (i * row + k); o[q + (e ? 1 : 0)] = a[2 * k]; o[q + (e ? 2 : 3)] = a[2 * k + 1]; } }
      for (let q = nb * row * 4; q < 4 * n; q++) o[q] = v[q >> 2];
    });
    const R = M.rods.length / nb; for (let j = 0; j < R; j++) { const a = ends(nb, (i) => r.B[i * R + j], dy, along); for (let i = 0; i < nb; i++) for (let e = 0; e < 2; e++) out.rod[2 * (i * R + j) + e] = a[2 * i + e]; }
    for (let w = 0; w < 2; w++) {
      const web = (i) => i * row + S + w, cap = (i, low) => r.B[i * R + 2 * w + low];
      KEY.forEach((key) => { const h = key === 'sx' ? 0.5 : key === 'ex' ? 0.5 / E : 0; for (let low = 0; low < 2; low++) { const a = ends(nb, (i) => mid[key][web(i)] + (low ? -h : h) * (cap(i, 0) - cap(i, 1)), dy, along); for (let i = 0; i < nb; i++) { const q = 4 * web(i); out[key][q + (low ? 0 : 3)] = a[2 * i]; out[key][q + (low ? 1 : 2)] = a[2 * i + 1]; } } });
    }
    for (let q = 0; q < 4 * n; q++) if (out.b[q] < 0) out.b[q] = 0;
    return out;
  }
  /** One number for a state of stress (von Mises), and for the strain that belongs to it: stress over E while the metal is elastic. */
  const equal = { stress: (x, y, t) => Math.sqrt(Math.max(0, x * x + y * y - x * y + 3 * t * t)), strain(x, y, g, nu) { const z = -nu / (1 - nu) * (x + y); return Math.sqrt(((x - y) ** 2 + (y - z) ** 2 + (z - x) ** 2) / 2 + 0.75 * g * g) / (1 + nu); } };

  /** Bending (quarter chord) and twist at every rib from the displacements. */
  function shape(M, u) {
    return M.ys.map((y, i) => {
      const xq = M.g.xq(y); let n = 0, sx = 0, sz = 0, sxx = 0, sxz = 0; for (let k = 0; k < M.per; k++) { const a = M.N(i, k), x = M.nodes[a][0] - xq, z = u[3 * a + 2]; n++; sx += x; sz += z; sxx += x * x; sxz += x * z; }
      const t = (n * sxz - sx * sz) / (n * sxx - sx * sx); return { y, h: (sz - t * sx) / n, twist: -t };
    });
  }

  // ------------------------------------------------------------- vibration
  /** Lowest modes: { w [rad/s], u (mass-normalised) }. */
  function modes(M, mass, count) {
    const nd = 3 * M.nodes.length, p = Math.min(count + 5, 12), K = cholesky(assemble(M), nd, M.bw), mm = new Float64Array(nd); for (let i = 0; i < nd; i++) mm[i] = M.fixed[i] ? 0 : mass.m[(i / 3) | 0];
    let X = Array.from({ length: p }, (_, j) => { const v = new Float64Array(nd); for (let i = 0; i < nd; i++) { const n = (i / 3) | 0, s = ((n / M.per) | 0) / M.nb, d = i % 3, q = M.nodes[n][0] - M.g.xq(M.nodes[n][1]); v[i] = M.fixed[i] ? 0 : d === 2 ? (j % 2 ? q : 1) * Math.sin((((j / 2) | 0) + 0.5) * Math.PI * s) : 0.05 * Math.sin((j + 1) * (i + 1)); } return v; }), lam = new Float64Array(p).fill(1);
    for (let it = 0; it < 40; it++) {
      const Y = X.map((v) => { const f = new Float64Array(nd); for (let i = 0; i < nd; i++) f[i] = mm[i] * v[i]; return { f, y: back(K, nd, M.bw, f) }; });
      const A = Y.map((a) => Y.map((b) => { let s = 0; for (let i = 0; i < nd; i++) s += a.y[i] * b.f[i]; return s; })), B = Y.map((a) => Y.map((b) => { let s = 0; for (let i = 0; i < nd; i++) s += mm[i] * a.y[i] * b.y[i]; return s; }));
      const e = symmetric(A, B), old = lam.slice(); X = e.map((q) => { const v = new Float64Array(nd); q.v.forEach((c, j) => { const y = Y[j].y; for (let i = 0; i < nd; i++) v[i] += c * y[i]; }); return v; }); e.forEach((q, j) => { lam[j] = q.l; });
      let d = 0; for (let j = 0; j < count; j++) d = Math.max(d, Math.abs(lam[j] / old[j] - 1)); if (d < 1e-6) break;
    }
    return X.slice(0, count).map((u, j) => ({ w: Math.sqrt(lam[j]), hz: Math.sqrt(lam[j]) / (2 * Math.PI), u, shape: shape(M, u) }));
  }
  /** Small symmetric problem A x = l B x: Cholesky of B, then Jacobi. Sorted, x' B x = 1. */
  function symmetric(A, B) {
    const n = A.length, L = B.map((r) => r.slice());
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = L[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]; L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-300)) : s / L[j][j]; }
    const inv = (b) => { const x = b.slice(); for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i] -= L[i][k] * x[k]; x[i] /= L[i][i]; } return x; }, C1 = A.map((r) => inv(r)), C = C1[0].map((_, j) => inv(C1.map((r) => r[j]))), V = C.map((_, i) => C.map((_, j) => (i === j ? 1 : 0)));
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0, dg = 0; for (let i = 0; i < n; i++) { dg += C[i][i] ** 2; for (let j = 0; j < i; j++) off += C[i][j] ** 2; } if (off < 1e-24 * dg) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(C[p][q]) < 1e-300) continue; const t0 = (C[q][q] - C[p][p]) / (2 * C[p][q]), t = Math.sign(t0 || 1) / (Math.abs(t0) + Math.sqrt(t0 * t0 + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const a = C[k][p], b = C[k][q]; C[k][p] = c * a - s * b; C[k][q] = s * a + c * b; } for (let k = 0; k < n; k++) { const a = C[p][k], b = C[q][k]; C[p][k] = c * a - s * b; C[q][k] = s * a + c * b; } for (let k = 0; k < n; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = c * a - s * b; V[k][q] = s * a + c * b; }
      }
    }
    return C.map((_, j) => { const x = V.map((r) => r[j]); for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= L[k][i] * x[k]; x[i] /= L[i][i]; } return { l: C[j][j], v: x }; }).sort((a, b) => a.l - b.l);
  }

  // ------------------------------------------------------------- flutter
  /*
   * Modes q with displacement h (up) and twist th (nose up) of the quarter chord at strips of width dy. Section
   * lift and moment about the quarter chord for any motion exp(p t) (Theodorsen, with Jones' C(s), s = p b / V):
   *   L = pi rho b^2 [ -h.. + V th. + (b/2) th.. ] + 2 pi e rho V b C(s) [ -h. + V th + b th. ]
   *   M = -pi rho b^2 [ -(b/2) h.. + V b th. + (3/8) b^2 th.. ]
   *   C(s) = 1 - 0.165 s/(s + 0.0455) - 0.335 s/(s + 0.3).
   * e scales the section lift slope to the finite wing. The roots of det(p^2 M + K - Q(p)) are followed upwards in speed.
   */
  function aero(F, V, p, rho) {
    const n = F.w.length, Z = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (F.M ? [F.M[i][j], 0] : i === j ? [1, 0] : [0, 0]))), p2 = [p[0] * p[0] - p[1] * p[1], 2 * p[0] * p[1]];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const m = Z[i][j][0]; Z[i][j] = [p2[0] * m + (i === j ? F.w[i] ** 2 * (F.M ? F.M[i][i] : 1) : 0), p2[1] * m]; }
    F.strips.forEach((s) => {
      const b = s.b, k = Math.PI * rho * b * b * s.dy, S = [p[0] * b / V, p[1] * b / V], lag = (a, c) => { const d0 = S[0] + c, d = d0 * d0 + S[1] * S[1]; return [a * (S[0] * d0 + S[1] * S[1]) / d, a * (S[1] * d0 - S[0] * S[1]) / d]; };
      const l1 = lag(0.165, 0.0455), l2 = lag(0.335, 0.3), C = [1 - l1[0] - l2[0], -l1[1] - l2[1]], c0 = 2 * Math.PI * (s.e || 1) * rho * V * b * s.dy;
      for (let j = 0; j < n; j++) {
        const h = s.h[j], t = s.t[j], q = [p[0] * (b * t - h) + V * t, p[1] * (b * t - h)];      // -h. + V th + b th.
        const L = [k * (p2[0] * (b / 2 * t - h) + V * p[0] * t) + c0 * (C[0] * q[0] - C[1] * q[1]), k * (p2[1] * (b / 2 * t - h) + V * p[1] * t) + c0 * (C[0] * q[1] + C[1] * q[0])];
        const Mo = [-k * (p2[0] * (3 / 8 * b * b * t - b / 2 * h) + V * b * p[0] * t), -k * (p2[1] * (3 / 8 * b * b * t - b / 2 * h) + V * b * p[1] * t)];
        for (let i = 0; i < n; i++) { Z[i][j][0] -= s.h[i] * L[0] + s.t[i] * Mo[0]; Z[i][j][1] -= s.h[i] * L[1] + s.t[i] * Mo[1]; }
      }
    });
    return Z;
  }
  function det(Z) {
    const n = Z.length; let re = 1, im = 0; const A = Z.map((r) => r.map((c) => c.slice()));
    for (let c = 0; c < n; c++) {
      let m = c; for (let r = c + 1; r < n; r++) if (Math.hypot(...A[r][c]) > Math.hypot(...A[m][c])) m = r; if (m !== c) { [A[m], A[c]] = [A[c], A[m]]; re = -re; im = -im; }
      const [a, b] = A[c][c], d = a * a + b * b; [re, im] = [re * a - im * b, re * b + im * a]; if (!d) return [0, 0];
      for (let r = c + 1; r < n; r++) { const [x, y] = A[r][c], f = [(x * a + y * b) / d, (y * a - x * b) / d]; for (let k = c; k < n; k++) { const [u, v] = A[c][k]; A[r][k][0] -= f[0] * u - f[1] * v; A[r][k][1] -= f[0] * v + f[1] * u; } }
    }
    return [re, im];
  }
  /** F: { w [rad/s], M (generalised mass, default 1), strips: [{ b, dy, e, h: [], t: [] }] }. Speeds up to vmax. */
  function flutter(F, rho, vmax, steps) {
    const n = F.w.length, N = steps || 60, track = F.w.map((w) => [{ V: 0, g: 0, w }]), root = F.w.map((w) => [-1e-3 * w, w]); let vf = null, mode = -1, wf = 0, vd = null, d0 = null;
    const scale = F.w.map((w, i) => w * w * (F.M ? F.M[i][i] : 1)).reduce((a, b) => a * b, 1);
    for (let i = 1; i <= N; i++) {
      const V = vmax * i / N;
      for (let j = 0; j < n; j++) {
        // Newton with a difference step, from where the root was heading
        const T = track[j]; if (T.lost) continue; let p = root[j].slice(); const prev = T[T.length - 2]; if (prev && T.length > 2) { const a = T[T.length - 1]; p = [2 * a.re - prev.re, 2 * a.im - prev.im]; } let ok = false;
        for (let k = 0; k < 40; k++) {
          const d = det(aero(F, V, p, rho)), e = 1e-5 * Math.hypot(...p), q = det(aero(F, V, [p[0] + e, p[1]], rho)), D = [(q[0] - d[0]) / e, (q[1] - d[1]) / e], m = D[0] ** 2 + D[1] ** 2; if (!m) break;
          let s = [-(d[0] * D[0] + d[1] * D[1]) / m, -(d[1] * D[0] - d[0] * D[1]) / m]; const l = Math.hypot(...s), lim = 0.2 * F.w[0]; if (l > lim) s = [s[0] * lim / l, s[1] * lim / l]; p = [p[0] + s[0], p[1] + s[1]]; if (l < 1e-7 * F.w[0]) { ok = true; break; }
        }
        if (!ok || p[1] < 0.02 * F.w[0]) { T.lost = true; continue; }
        const last = T[T.length - 1], g = 2 * p[0] / Math.hypot(...p); root[j] = p; T.push({ V, g, w: p[1], re: p[0], im: p[1] });
        if (g > 0 && last.g <= 0 && T.length > 2) { const v = last.V + (V - last.V) * -last.g / (g - last.g); if (vf == null || v < vf) { vf = v; mode = j; wf = last.w + (p[1] - last.w) * -last.g / (g - last.g); } }
      }
      const d = det(aero(F, V, [0, 0], rho))[0] / scale; if (vd == null && d0 != null && d < 0 && d0 >= 0) vd = vmax * (i - 1 + d0 / (d0 - d)) / N; d0 = d;
    }
    return { vf, mode, wf, vd, track };
  }

  // ------------------------------------------------------------- the design's wing
  const DEFAULTS = { stMat: 'al2024', stCap: 250, stSkin: 0.6, stWeb: 0.8, stStr: 5, stStrA: 40, stRib: 0.35, stStrut: 480 };
  const setting = (ac, k) => (ac[k] == null ? DEFAULTS[k] : ac[k]);

  /** Geometry and settings of a Wingwright design for mesh(). AF, k: airfoil.js and the section's Kulfan weights. */
  function ofAircraft(ac, geom, AF, k) {
    const D = Math.PI / 180, half = ac.span / 2, d = 1.2 * ac.fusWidth, high = ac.wingMount !== 'low', zW = (high ? 0.5 : -0.4) * d, y0 = 0.45 * ac.fusWidth, dih = Math.tan((ac.dihedralDeg || 0) * D), sw = Math.tan((ac.sweepDeg || 0) * D);
    const g = { half, y0, chord: (y) => geom.cr * (1 - (1 - ac.taper) * y / half), xq: (y) => ac.xWing + y * sw - (geom.xAcShift || 0), z: (y) => zW + y * dih, twist: (y) => (ac.incidenceDeg + ac.washoutDeg * y / half) * D, upper: (f) => AF.surface(k, f, 1), lower: (f) => AF.surface(k, f, -1) };
    const braced = !!ac.struts && high, ys = 0.47 * half, strut = braced ? { y: ys, foot: [ac.xWing + 0.12, 0.45 * ac.fusWidth, -0.45 * d], A: setting(ac, 'stStrut') } : null;
    // caps follow the bending moment of an elliptic lift: largest at the root, or at the strut
    const l = (y) => Math.sqrt(Math.max(0, 1 - (y / half) ** 2)), n = 80, hgt = (y) => (g.upper(FS) - g.lower(FS)) * g.chord(y), mo = new Float64Array(n + 1), V = new Float64Array(n + 1);
    for (let i = n - 1; i >= 0; i--) { const dy = (half - y0) / n, y = y0 + (i + 0.5) * dy; V[i] = V[i + 1] + l(y) * dy; mo[i] = mo[i + 1] + (V[i] + V[i + 1]) / 2 * dy; }
    if (braced) { const P = mo[0] / (ys - y0); for (let i = 0; i <= n; i++) { const y = y0 + (half - y0) * i / n; if (y < ys) mo[i] -= P * (ys - y); } }
    let top = 0; const A = Array.from(mo, (m, i) => { const v = Math.abs(m) / hgt(y0 + (half - y0) * i / n); top = Math.max(top, v); return v; });
    const capShape = (y) => { const x = Math.max(0, Math.min(n - 1e-6, (y - y0) / (half - y0) * n)), i = Math.floor(x), v = (A[i] + (x - i) * (A[i + 1] - A[i])) / top; return Math.max(0.18, v); };
    return mesh(g, { mat: setting(ac, 'stMat'), cap: setting(ac, 'stCap'), skin: setting(ac, 'stSkin'), web: setting(ac, 'stWeb'), str: setting(ac, 'stStr'), strA: setting(ac, 'stStrA'), rib: setting(ac, 'stRib'), strut, capShape });
  }
  /** Fuel in the wing between the fuselage and 55 % of the half span, one side. */
  const fuelOf = (ac, share) => ({ mass: (share == null ? 1 : share) * ac.massFuel / 2, y0: 0.45 * ac.fusWidth, y1: 0.275 * ac.span });

  /** Panel forces of a lattice result on the starboard wing, for q = dynamic pressure. */
  function airLoad(lat, r, q) {
    const out = []; lat.panels.forEach((p, i) => { const s = lat.strips[p.strip]; if (s.name === 'wing' && s.y > 0) out.push({ x: p.mx, y: s.y, F: q * r.dcp[i] * p.dx * s.w * s.n0[2] }); }); return out;
  }

  const API = { MATERIALS, DEFAULTS, FS, RS, mesh, panel, assemble, cholesky, back, masses, solve, reserves, nodal, equal, shape, modes, flutter, ofAircraft, fuelOf, airLoad, column, wrinkle };
  root.WWStructure = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

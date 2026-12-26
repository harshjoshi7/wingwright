/*
 * Airfoil analysis: lift, drag, pitching moment, transition and boundary layer of any airfoil shape.
 *
 * The aerodynamics come from NeuralFoil (Peter Sharpe, vendor/LICENSE-NeuralFoil.txt, arXiv 2503.16323), a neural network trained
 * on XFOIL. This file is a plain JavaScript version of its evaluation; js/airfoil-net.bin holds the weights of
 * its "large" network (tools/build_airfoils.py). tests/airfoil.js compares it with the Python package.
 *
 * A shape is 18 Kulfan (CST) numbers: 8 upper weights, 8 lower weights, a leading-edge term and the
 * trailing-edge thickness, y(x) = sqrt(x)(1-x) sum(w_i B_i(x)) + w_le x (1-x)^8.5 +- x t_te/2.
 *
 * Runs in the browser (window.WWAirfoil) and in Node (module.exports).
 */
(function (root) {
  'use strict';
  const BIN = [1, 7, 21, 35, 35, 21, 7, 1], NW = 8, D2R = Math.PI / 180, N_BL = 32, N_OUT = 198;
  const BL_X = Array.from({ length: N_BL }, (_, i) => (i + 0.5) / N_BL);

  // ------------------------------------------------------------------ shape
  const bern = (x, i) => BIN[i] * Math.pow(x, i) * Math.pow(1 - x, NW - 1 - i);
  /** Height of the upper (side = 1) or lower (side = -1) surface at x, in chords. */
  function surface(k, x, side) {
    x = Math.max(0, Math.min(1, x));
    let s = 0; const o = side > 0 ? 0 : NW;
    for (let i = 0; i < NW; i++) s += k[o + i] * bern(x, i);
    return Math.sqrt(x) * (1 - x) * s + k[16] * x * Math.pow(1 - x, 8.5) + side * x * k[17] / 2;
  }
  /** Outline from the upper trailing edge round the nose to the lower trailing edge, n points a side. */
  function coords(k, n) {
    const p = [];
    for (let i = n; i >= 0; i--) { const x = (1 - Math.cos(Math.PI * i / n)) / 2; p.push([x, surface(k, x, 1)]); }
    for (let i = 1; i <= n; i++) { const x = (1 - Math.cos(Math.PI * i / n)) / 2; p.push([x, surface(k, x, -1)]); }
    return p;
  }
  /** Largest thickness and camber with their positions, in chords. */
  function measure(k) {
    const m = { t: 0, xt: 0, c: 0, xc: 0 };
    for (let i = 1; i < 200; i++) {
      const x = i / 200, u = surface(k, x, 1), l = surface(k, x, -1), t = u - l, c = (u + l) / 2;
      if (t > m.t) { m.t = t; m.xt = x; }
      if (Math.abs(c) > Math.abs(m.c)) { m.c = c; m.xc = x; }
    }
    return m;
  }

  /**
   * The section with its thickness ('t') or camber ('c') scaled to v chords. The open trailing edge keeps its height and a
   * section without camber starts from the mean line of a 4412, so the first try lands near v and the next ones on it.
   */
  function scaled(k, what, v) {
    const out = Array.from(k);
    for (let pass = 0; pass < 6; pass++) {
      const m = measure(out); if (Math.abs(m[what] - v) < 2e-6) break;
      const th = [], ca = []; for (let i = 0; i < 8; i++) { th.push((out[i] - out[8 + i]) / 2); ca.push((out[i] + out[8 + i]) / 2); }
      if (what === 't') { const f = v / m.t; for (let i = 0; i < 8; i++) th[i] *= f; }
      else if (Math.abs(m.c) > (pass ? 1e-5 : 0.002)) { const f = v / m.c; for (let i = 0; i < 8; i++) ca[i] *= f; out[16] *= f; }
      else { const s = naca('4412'); for (let i = 0; i < 8; i++) ca[i] = (s[i] + s[8 + i]) / 2 * v / 0.04; }
      for (let i = 0; i < 8; i++) { out[i] = ca[i] + th[i]; out[8 + i] = ca[i] - th[i]; }
    }
    return out;
  }

  /** Points of a NACA 4-digit airfoil (open trailing edge, thickness normal to the mean line). */
  function nacaPoints(code, n) {
    const m = +code[0] / 100, p = +code[1] / 10 || 0.5, t = +code.slice(2) / 100, up = [], lo = [];
    for (let i = 0; i <= n; i++) {
      const x = (1 - Math.cos(Math.PI * i / n)) / 2;
      const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4);
      const q = x <= p ? p * p : (1 - p) * (1 - p);
      const yc = x <= p ? m / q * (2 * p * x - x * x) : m / q * (1 - 2 * p + 2 * p * x - x * x), th = Math.atan(2 * m / q * (p - x));
      up.push([x - yt * Math.sin(th), yc + yt * Math.cos(th)]); lo.push([x + yt * Math.sin(th), yc - yt * Math.cos(th)]);
    }
    return up.reverse().concat(lo.slice(1));
  }

  /** Turns, shifts and scales an outline so that its chord runs from (0,0) to (1,0). */
  function normalise(pts) {
    let p = pts.map((q) => q.slice());
    let area = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; area += a[0] * b[1] - b[0] * a[1]; }
    if (area < 0) p.reverse();                                   // start on the upper side
    const n = p.length, te = [(p[0][0] + p[n - 1][0]) / 2, (p[0][1] + p[n - 1][1]) / 2];
    let le = p[0], best = -1; p.forEach((q) => { const d = Math.hypot(q[0] - te[0], q[1] - te[1]); if (d > best) { best = d; le = q; } });
    const dx = (te[0] - le[0]) / best, dy = (te[1] - le[1]) / best;
    return p.map((q) => { const x = q[0] - le[0], y = q[1] - le[1]; return [(x * dx + y * dy) / best, (y * dx - x * dy) / best]; });
  }

  /** Least-squares Kulfan weights of a normalised outline. */
  function fit(p) {
    let nose = 0; p.forEach((q, i) => { if (q[0] < p[nose][0]) nose = i; });
    const run = (n) => {
      const A = Array.from({ length: n }, () => new Float64Array(n)), b = new Float64Array(n), r = new Float64Array(n);
      p.forEach((q, i) => {
        const x = Math.min(1, Math.max(0, q[0])), up = i <= nose, C = Math.sqrt(x) * (1 - x);
        r.fill(0); for (let j = 0; j < NW; j++) r[(up ? 0 : NW) + j] = C * bern(x, j);
        r[16] = x * Math.pow(1 - x, 8.5); if (n > 17) r[17] = (up ? x : -x) / 2;
        for (let a = 0; a < n; a++) { if (!r[a]) continue; b[a] += r[a] * q[1]; for (let c = 0; c < n; c++) A[a][c] += r[a] * r[c]; }
      });
      let tr = 0; for (let a = 0; a < n; a++) tr = Math.max(tr, A[a][a]);
      for (let a = 0; a < n; a++) A[a][a] += 1e-9 * tr;          // keeps outlines with few points from giving huge weights
      for (let c = 0; c < n; c++) for (let q = c + 1; q < n; q++) { const f = A[q][c] / A[c][c]; for (let j = c; j < n; j++) A[q][j] -= f * A[c][j]; b[q] -= f * b[c]; }
      const w = new Array(n).fill(0); for (let q = n - 1; q >= 0; q--) { let s = b[q]; for (let j = q + 1; j < n; j++) s -= A[q][j] * w[j]; w[q] = s / A[q][q]; }
      return w;
    };
    const k = run(18); return k[17] < 0 ? run(17).concat(0) : k;
  }
  const naca = (code) => (/^\d{4}$/.test(code) ? fit(nacaPoints(code, 160)) : null);

  /** Reads a coordinate file (Selig or Lednicer order). Returns { name, k, error } with the largest misfit in chords. */
  function parseDat(text) {
    const lines = String(text).split(/\r?\n/), rows = []; let name = '';
    lines.forEach((l) => {
      const v = l.trim().split(/[\s,;]+/).map(Number);
      if (v.length === 2 && v.every(Number.isFinite)) rows.push(v); else if (!name && !rows.length && l.trim()) name = l.trim().slice(0, 60);
    });
    let pts = rows;
    if (rows.length && rows[0][0] > 1.5 && rows[0][1] > 1.5) {   // Lednicer: point counts, then upper and lower from the nose
      const n = Math.round(rows[0][0]); pts = rows.slice(1, 1 + n).reverse().concat(rows.slice(2 + n));
    }
    if (pts.length < 12) throw new Error('This file has no airfoil coordinates.');
    const p = normalise(pts), k = fit(p); let nose = 0; p.forEach((q, i) => { if (q[0] < p[nose][0]) nose = i; });
    const error = Math.max(...p.map((q, i) => Math.abs(q[1] - surface(k, q[0], i <= nose ? 1 : -1))));
    if (!(error < 0.02) || !(measure(k).t > 0.02)) throw new Error('This outline could not be read as an airfoil.');
    return { name: name || 'My airfoil', k, error };
  }

  // ---------------------------------------------------------------- network
  function half(h) {
    const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
    return s * (e ? (1 + f / 1024) * Math.pow(2, e - 15) : f * Math.pow(2, -24));
  }
  /** Unpacks js/airfoil-net.bin. */
  function unpack(buffer) {
    const dv = new DataView(buffer), hl = dv.getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, hl)));
    let at = 4 + hl; const f32 = (n) => { const a = new Float64Array(n); for (let i = 0; i < n; i++, at += 4) a[i] = dv.getFloat32(at, true); return a; };
    const mean = f32(26), R = f32(26 * 26), bias = head.layers.map((s) => f32(s[0]));
    const layers = head.layers.map(([no, ni], l) => { const w = new Float32Array(no * ni); for (let i = 0; i < w.length; i++, at += 2) w[i] = half(dv.getUint16(at, true)); return { no, ni, w, b: bias[l] }; });
    return { layers, mean, R, offset: head.offset, floor: head.floor };
  }

  // mirrored airfoil at the opposite angle: same drag, opposite lift. The network sees both and the mean is used.
  const flipIn = (x) => { const y = new Float64Array(26); for (let i = 0; i < 8; i++) { y[i] = -x[8 + i]; y[8 + i] = -x[i]; } y[16] = -x[16]; y[17] = x[17]; y[18] = -x[18]; y[19] = x[19]; y[20] = x[20]; y[21] = x[21]; y[22] = x[22]; y[23] = x[23]; y[24] = x[25]; y[25] = x[24]; return y; };
  const FLIP = (() => { const from = [0, 1, 2, 3, 5, 4], sign = [1, -1, 1, -1, 1, 1]; for (let s = 0; s < 2; s++) for (let q = 0; q < 3; q++) for (let i = 0; i < 32; i++) { from.push(6 + (1 - s) * 96 + q * 32 + i); sign.push(q === 2 ? -1 : 1); } return { from, sign }; })();

  function affine(L, x, n, rows) {
    const { ni, w, b } = L, y = new Float64Array(rows);
    for (let r = 0; r < rows; r++) { let s = b[r]; const o = r * ni; for (let c = 0; c < n; c++) s += w[o + c] * x[c]; y[r] = s; }
    return y;
  }
  const act = (x) => { const y = new Float64Array(x.length); for (let i = 0; i < x.length; i++) y[i] = (x[i] + Math.sqrt(x[i] * x[i] + 1)) / 2; return y; };
  function forward(net, x, rows) {
    const L = net.layers; let h = act(affine(L[0], x, 26, L[0].no));
    for (let i = 1; i < L.length - 1; i += 2) {
      const d = affine(L[i + 1], act(affine(L[i], i === 1 ? h : act(h), h.length, L[i].no)), L[i].no, L[i + 1].no);
      for (let j = 0; j < h.length; j++) h[j] += d[j];
    }
    return affine(L[L.length - 1], h, h.length, rows);
  }

  /**
   * One operating point. alpha [deg], Re on the chord; o: { mach, ncrit, xtrU, xtrL, bl }.
   * Returns { cl, cd, cm (quarter chord), conf 0..1, xtrU, xtrL } and with o.bl the boundary layer at BL_X:
   * { ue (edge speed / free stream), theta, H } for upper and lower.
   */
  function evaluate(net, k, alpha, Re, o) {
    o = o || {}; const a = alpha * D2R, ca = Math.cos(a), x = new Float64Array(26);
    for (let i = 0; i < 17; i++) x[i] = k[i]; x[17] = 50 * k[17];
    x[18] = Math.sin(2 * a); x[19] = ca; x[20] = 1 - ca * ca; x[21] = (Math.log(Re) - 12.5) / 3.5; x[22] = o.mach || 0;
    x[23] = ((o.ncrit == null ? 9 : o.ncrit) - 9) / 4.5; x[24] = o.xtrU == null ? 1 : o.xtrU; x[25] = o.xtrL == null ? 1 : o.xtrL;
    const rows = o.bl ? N_OUT : 6, y1 = forward(net, x, rows), y2 = forward(net, flipIn(x), rows), y = new Float64Array(rows);
    for (let i = 0; i < rows; i++) y[i] = (y1[i] + FLIP.sign[i] * y2[FLIP.from[i]]) / 2;
    let d2 = net.offset; for (let r = 0; r < 26; r++) { let s = 0; for (let c = 0; c < 26; c++) s += net.R[r * 26 + c] * (x[c] - net.mean[c]); d2 += s * s; }
    const lim = (v) => Math.max(0, Math.min(1, v));
    const out = { alpha, cl: y[1] / 2, cd: Math.exp((y[2] - 2) * 2), cm: y[3] / 20, xtrU: lim(y[4]), xtrL: lim(y[5]), conf: 1 / (1 + Math.exp(-(y[0] - d2 / 52))) };
    if (o.bl) {
      const side = (at) => {
        const ue = Array.from(y.slice(at + 64, at + 96));
        return { ue, H: Array.from(y.slice(at + 32, at + 64), (v) => 2.6 * Math.exp(v)), theta: Array.from(y.slice(at, at + 32), (v, i) => (Math.pow(10, v) - 0.1) / (Math.hypot(ue[i], net.floor) * Re)) };
      };
      out.upper = side(6); out.lower = side(102);
    }
    return out;
  }

  /** Sweep of angles with the numbers an aircraft designer reads off it. */
  function polar(net, k, Re, o) {
    o = o || {}; const lo = o.from == null ? -12 : o.from, hi = o.to == null ? 22 : o.to, step = o.step || 0.5, pts = [];
    for (let i = 0, n = Math.round((hi - lo) / step); i <= n; i++) pts.push(evaluate(net, k, lo + i * step, Re, o));
    return Object.assign({ Re, pts }, summary(pts));
  }
  // 1.55 gives the Cessna 172 its handbook stall speed (presets.js); the network says 1.75 for the same section
  const CLMAX_FACTOR = 0.89;
  function summary(pts) {
    // stall: the first lift maximum above the linear range
    let im = pts.length - 1; for (let i = 1; i < pts.length - 1; i++) if (pts[i].alpha > 4 && pts[i].cl >= pts[i - 1].cl && pts[i].cl > pts[i + 1].cl) { im = i; break; }
    const lin = pts.filter((p) => p.alpha >= -2.001 && p.alpha <= 5.001), n = lin.length;
    const ma = lin.reduce((s, p) => s + p.alpha, 0) / n, ml = lin.reduce((s, p) => s + p.cl, 0) / n;
    const slope = lin.reduce((s, p) => s + (p.alpha - ma) * (p.cl - ml), 0) / lin.reduce((s, p) => s + (p.alpha - ma) ** 2, 0);
    let ld = pts[0], cdmin = pts[0]; pts.forEach((p) => { if (p.cl / p.cd > ld.cl / ld.cd) ld = p; if (p.cd < cdmin.cd) cdmin = p; });
    const z = pts.findIndex((p, i) => i > 0 && Math.abs(p.alpha) < 12 && pts[i - 1].cl < 0 && p.cl >= 0);           // where the lift itself passes through zero
    const alphaL0 = z > 0 ? pts[z].alpha - pts[z].cl * (pts[z].alpha - pts[z - 1].alpha) / (pts[z].cl - pts[z - 1].cl) : ma - ml / slope, near = pts.reduce((b, p) => (Math.abs(p.alpha - alphaL0) < Math.abs(b.alpha - alphaL0) ? p : b));
    return { clmax: pts[im].cl, aStall: pts[im].alpha, a0: slope / D2R, alphaL0, cm0: near.cm, cdmin: cdmin.cd, clCdmin: cdmin.cl, ldmax: ld.cl / ld.cd, clLdmax: ld.cl, aLdmax: ld.alpha };
  }

  const API = { surface, coords, measure, scaled, naca, nacaPoints, normalise, fit, parseDat, unpack, evaluate, polar, summary, BL_X, CLMAX_FACTOR };
  root.WWAirfoil = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

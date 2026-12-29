/*
 * Fuselage structure: a thin skin held in shape by lengthwise stringers and ring frames, worked out as a beam.
 *
 * Loads: the body hangs on the wing spars and carries its own masses, the engine, the cabin and the tail. Three cases:
 *   pull   tail load and inertia in a pull-up, with the pitch acceleration at its start and end (14 CFR 23.421, 23.423)
 *   drop   hard landing on the main wheels at a sink rate, wing lift two thirds of the weight (23.473 to 23.479, 23.725)
 *   pump   cabin pressure, for aircraft that have a pressure cabin (23.365)
 * Stress: engineer's theory of bending and VQ/I shear flow on the real cross-section, with the shear that the taper of the
 * tail cone takes up. Buckled skin keeps its effective width. Stringers are columns between frames (Johnson-Euler).
 * Above its buckling stress the skin carries shear by diagonal tension (NACA TN 833), which also presses on the stringers.
 * Frames must be stiff enough to make the stringers buckle between them (Shanley 1949: EI = M D^2 / (16000 L)).
 * Frames at the wing and at the gear are closed elastic rings, loaded at the fittings and held by the shear flow of the skin.
 * Pressure: ring and skin together; an oval frame is bent round by it.
 * Not modelled: windows, doors, the joint with the wing, floor, bulkhead plates, fatigue, twisting, rudder loads.
 *
 * Axes: x starboard, y up, z aft of the spinner tip. SI units. A positive bending moment presses the crown together.
 * Runs in the browser (window.WWFuselage) and in Node (module.exports).
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, S = node ? require('./structure.js') : root.WWStructure;
  const G0 = 9.80665, KT = 0.514444, D2R = Math.PI / 180, NET = 0.85, JOINTS = 1.2, SHANLEY = 1 / 16000, LB = 0.45359237, FT2 = 0.09290304;
  const FLANGE = 0.015, FRAME_T = 0.8e-3, WEB_T = 1e-3, PLATE = 0.8e-3;      // flange width and least sheet of a frame, web of a strong frame, sheet of a solid bulkhead [m]
  const NR = 120;                                                              // points of a ring in the frame calculation

  // ---------------------------------------------------------------- shape
  /*
   * Cessna 172-style fuselage. Stations are my own estimates from published C172S overall dimensions (length 8.28 m,
   * cabin width about 1.1 m, height 2.72 m), in metres for the 8.28 m / 1.12 m baseline, scaled by the length and width inputs.
   * Columns: z aft of spinner tip, half-width, top, bottom (y up from thrust line), squareness.
   */
  const FUS0 = { L: 8.28, W: 1.12, zNose: 0.30 };
  const STATIONS = [
    [0.30, 0.17, 0.16, -0.18, 2.0],
    [0.42, 0.32, 0.25, -0.34, 2.3],
    [0.70, 0.40, 0.32, -0.44, 2.5],
    [1.10, 0.46, 0.38, -0.50, 2.7],
    [1.37, 0.51, 0.42, -0.53, 2.8],
    [1.72, 0.55, 0.73, -0.55, 2.9],
    [2.05, 0.56, 0.92, -0.56, 2.9],
    [2.60, 0.56, 0.95, -0.56, 2.9],
    [3.20, 0.55, 0.95, -0.53, 2.9],
    [3.75, 0.52, 0.93, -0.44, 2.8],
    [4.40, 0.41, 0.72, -0.29, 2.6],
    [5.20, 0.31, 0.53, -0.15, 2.5],
    [6.20, 0.22, 0.43, -0.03, 2.4],
    [7.30, 0.14, 0.37, 0.07, 2.3],
    [8.05, 0.09, 0.33, 0.13, 2.2],
    [8.28, 0.04, 0.28, 0.18, 2.0],
  ];
  /** Monotone (Fritsch-Carlson) cubic through (xs, ys): no overshoot between stations. */
  function monotone(xs, ys) {
    const n = xs.length, d = [], m = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const al = m[i] / d[i], be = m[i + 1] / d[i], s = al * al + be * be;
      if (s > 9) { const k = 3 / Math.sqrt(s); m[i] = k * al * d[i]; m[i + 1] = k * be * d[i]; }
    }
    return (x) => {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0; while (x > xs[i + 1]) i++;
      const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  }
  const col = (k) => STATIONS.map((r) => r[k]);
  const F = { hw: monotone(col(0), col(1)), top: monotone(col(0), col(2)), bot: monotone(col(0), col(3)), sq: monotone(col(0), col(4)) };

  /**
   * Outside shape of a fuselage of length L and width W. fit (from fitOf) moves the cabin and the belly to where the wing needs
   * them: end = length up to the tail, crown and belly = pairs [station of the 8.28 m body, place on this one].
   */
  function shape(L, W, fit) {
    const sz = L / FUS0.L, sw = W / FUS0.W, end = fit ? fit.end : L;
    const along = (knots) => { if (!knots && end === L) return (z) => z / sz; const k = [[FUS0.zNose, FUS0.zNose * sz], ...(knots || [[6.2, 6.2 * sz]]), [FUS0.L, end]]; return monotone(k.map((q) => q[1]), k.map((q) => q[0])); };
    const base = along(fit && fit.crown), low = fit && fit.belly ? along(fit.belly) : base; // station of the 8.28 m body for a place z on this one
    const spinR = 0.17 * sw, spinL = FUS0.zNose * sz;
    const hwZ = (z) => (z < spinL ? spinR * Math.sqrt(Math.max(0, 1 - Math.pow(1 - z / spinL, 2))) : F.hw(base(z)) * sw);
    const topZ = (z) => (z < spinL ? hwZ(z) : F.top(base(z)) * sw);
    const botZ = (z) => (z < spinL ? -hwZ(z) : F.bot(low(z)) * sw);
    const s = {
      sz, sw, spinR, spinL, hwZ, topZ, botZ,
      sqZ: (z) => F.sq(base(z)), L: end,
      /** Where a station of the 8.28 m body lies on this one, and the share of the paint's length at a place z. */
      at: (b) => { if (b <= FUS0.zNose) return b * sz; let lo = 0, hi = end; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (base(m) < b) lo = m; else hi = m; } return (lo + hi) / 2; },
      share: (z) => (z < spinL ? z / sz : base(z)) / FUS0.L,
      hw: (t) => hwZ(t * end), top: (t) => topZ(t * end), bottom: (t) => botZ(t * end),
      yc: (t) => (topZ(t * end) + botZ(t * end)) / 2,
    };
    /** Surface point at station z and section angle a (a = pi/2 is the top), pushed out by off. */
    s.point = (z, a, off = 0) => {
      const w = hwZ(z), tp = topZ(z), bt = botZ(z), c = (tp + bt) / 2, h = (tp - bt) / 2;
      const e = 2 / s.sqZ(z), ca = Math.cos(a), sa = Math.sin(a);
      const tumble = sa > 0 ? 1 - 0.08 * sa : 1;
      const x = w * tumble * Math.sign(ca) * Math.pow(Math.abs(ca), e);
      const y = c + h * Math.sign(sa) * Math.pow(Math.abs(sa), e);
      if (!off) return [x, y, z];
      const r = Math.hypot(x, y - c) || 1;
      return [x + off * x / r, y + off * (y - c) / r, z];
    };
    /** Angle of the skin point at height y on the starboard side of station z. */
    s.angle = (z, y) => { const tp = topZ(z), bt = botZ(z), q = Math.max(-1, Math.min(1, (2 * y - tp - bt) / (tp - bt))); return Math.asin(Math.sign(q) * Math.pow(Math.abs(q), s.sqZ(z) / 2)); };
    return s;
  }

  // ------------------------------------------------------- wing and body
  /** Height of the wing section over its chord line at a share u of the chord, side 1 = upper, in chords. */
  function sectionOf(a) {
    const W = node ? require('./physics.js') : root.WW, AF = node ? require('./airfoil.js') : root.WWAirfoil, foil = W.parseFoil(a.foil); if (foil) return (u, side) => AF.surface(foil.k, u, side);
    const { m, p, t } = W.parseNaca(a.naca) || { m: 0, p: 0.4, t: 0.12 };
    return (u, side) => (m === 0 ? 0 : u < p ? m / (p * p) * (2 * p * u - u * u) : m / ((1 - p) * (1 - p)) * ((1 - 2 * p) + 2 * p * u - u * u)) + side * 5 * t * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
  }
  /**
   * How the body follows the wing, cr = chord at the centre. High wing: the roof runs under the whole wing, so the windscreen moves
   * forward with it and the back of the cabin moves aft. Low wing: the belly stays flat until behind the wing. The body reaches the tailplane.
   */
  function fitOf(a, cr) {
    const sz = a.fusLength / FUS0.L, LE = a.xWing - 0.25 * cr, TE = LE + cr, crh = 2 * a.hArea / (a.hSpan * 1.6), end = Math.max(a.fusLength, a.xWing + a.hArm + 0.62 * crh), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), fit = { end };
    if (a.wingMount !== 'low') {
      const front = clamp(LE - 0.1, 1.35 * sz, 2.05 * sz), rear = clamp(TE - 0.15, 3.75 * sz, Math.max(3.75 * sz, 0.72 * end));
      if (front < 2.05 * sz || rear > 3.75 * sz) fit.crown = [[1.37, front - 0.68 * sz], [2.05, front], [3.75, rear], [4.4, rear + (end - rear) * 0.65 / 4.53]];
    } else {
      const front = clamp(LE, 0.6 * sz, 1.1 * sz), rear = clamp(TE - 0.05, 3.2 * sz, Math.max(3.2 * sz, 0.75 * end));
      if (front < 1.1 * sz || rear > 3.2 * sz) fit.belly = [[1.1, front], [3.2, rear], [4.4, rear + (end - rear) * 1.2 / 5.08]];
    }
    return fit;
  }
  /** Smallest wing position that leaves the propeller 0.1 m free in front of the wing. */
  const leastXWing = (a) => Math.ceil(100 * (0.25 * 2 * a.area / (a.span * (1 + a.taper)) + 0.75 * FUS0.zNose * a.fusLength / FUS0.L + 0.1)) / 100;
  const bodyOf = (a, cr) => shape(a.fusLength, a.fusWidth, fitOf(a, cr));
  /**
   * The wing on the body, at the centre line: y is the height of its quarter chord. The roof ends inside a high wing, half way
   * up its thickness at most, and a low wing stays clear of the belly, along the whole chord. skin(z): height of the side that meets the body, the lower one of a high wing; thick(z): thickness.
   */
  function seat(a, cr, s) {
    const high = a.wingMount !== 'low', f = sectionOf(a), th = (a.incidenceDeg || 0) * D2R, si = Math.sin(th), co = Math.cos(th), line = (side) => { const p = []; for (let i = 0; i <= 240; i++) { const u = (1 - Math.cos(Math.PI * i / 240)) / 2, q = (u - 0.25) * cr, v = f(u, side) * cr; p.push([a.xWing + q * co + v * si, v * co - q * si]); } return p; };
    const under = line(-1), upper = line(1), face = high ? under : upper; let y = -1e9;
    under.forEach(([z, d], i) => { if (z > s.spinL && z < s.L) y = Math.max(y, high ? s.topZ(z) - (d + upper[i][1]) / 2 : s.botZ(z) + 0.02 * s.sw - d); });
    const read = (l, z) => { let i = 0; while (i < 239 && l[i + 1][0] < z) i++; const p = l[i], q = l[i + 1], k = Math.max(0, Math.min(1, (z - p[0]) / (q[0] - p[0] || 1))); return p[1] + k * (q[1] - p[1]); }, skin = (z) => y + read(face, z), thick = (z) => read(upper, z) - read(under, z);
    return { y, high, LE: face[0][0], TE: face[240][0], skin, thick };
  }
  /** Where the parts of an aircraft sit, in the axes of the picture. geom.cr: wing chord at the centre, xcg: centre of gravity behind the nose. */
  function layout(a, geom, xcg) {
    const s = bodyOf(a, geom.cr), root = seat(a, geom.cr, s), wingY = root.y;
    const zTail = a.xWing + a.hArm;
    const tailY = s.yc(Math.min(0.97, zTail / s.L)) + 0.02;
    const crh = 2 * a.hArea / (a.hSpan * 1.6);
    const cv = 2 * a.vArea / (a.vHeight * 1.55);
    const finTE = Math.max(s.L * 0.995, zTail + 0.75 * crh);
    const finBase = s.top(Math.min(0.97, (finTE - cv) / s.L)) - 0.03;
    // the main wheels stand at least 0.3 m behind the centre of gravity, so that the aircraft rests on its nose wheel
    const wheels = { nose: 0.95 * s.sz, main: Math.max(a.xWing + 0.5, xcg + 0.3), track: 1.27 * s.sw };
    return { shape: s, root, wingY, zTail, tailY, crh, cv, finTE, finBase, groundY: ground(s, a), wheels, cgY: s.yc(Math.min(0.9, xcg / s.L)), geom, H: 1.5 * s.sw };
  }
  /** Height of the ground under the parked aircraft: legs long enough for 0.23 m under the propeller (CS 23.925 asks for 0.18 m with a nose wheel). */
  const ground = (s, a) => Math.min(s.botZ(a.xWing) - 0.64 * s.sw, -a.propDiam / 2 - 0.23);
  /** n points at equal steps round a closed outline at(a), from the crown over starboard. */
  function around(at, n) {
    const m = 240, P = [], L = [0]; for (let i = 0; i <= m; i++) { const p = at(Math.PI / 2 - 2 * Math.PI * i / m); P.push(p); if (i) L.push(L[i - 1] + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1])); }
    const out = new Float64Array(2 * n); let j = 0; for (let k = 0; k < n; k++) { const s = L[m] * k / n; while (L[j + 1] < s) j++; const f = (s - L[j]) / (L[j + 1] - L[j] || 1); out[2 * k] = P[j][0] + f * (P[j + 1][0] - P[j][0]); out[2 * k + 1] = P[j][1] + f * (P[j + 1][1] - P[j][1]); }
    return out;
  }

  // ------------------------------------------------------------ closed ring
  /**
   * A closed elastic ring of even stiffness through the points P (x, y, ...). Loads must balance: force at each point
   * (fx, fy per point) and pull along each side (q, force per length in the direction of travel). Returns bending moment and
   * pull at the points and, for a stiffness EI, the movement with the crown held. The three unknowns at the cut follow from least work.
   */
  function ring(P, fx, fy, q) {
    const n = P.length / 2, M0 = new Float64Array(n + 1), NX = new Float64Array(n + 1), NY = new Float64Array(n + 1), X = (k) => P[2 * (k % n)], Y = (k) => P[2 * (k % n) + 1];
    let rx = 0, ry = 0, m = 0;      // force and moment of the loads passed so far about the current point; half of the crown load stands on either side of the cut
    rx = (fx ? fx[0] : 0) / 2; ry = (fy ? fy[0] : 0) / 2; NX[0] = rx; NY[0] = ry;
    for (let k = 0; k < n; k++) {
      const dx = X(k + 1) - X(k), dy = Y(k + 1) - Y(k); m += ry * dx - rx * dy; if (q) { rx += q[k] * dx; ry += q[k] * dy; } M0[k + 1] = m; if (k + 1 < n) { rx += fx ? fx[k + 1] : 0; ry += fy ? fy[k + 1] : 0; } NX[k + 1] = rx; NY[k + 1] = ry;
    }
    // M = M0 + a + b (y - y0) + c (x - x0): least work makes the integral of M times each unit state vanish
    const w = new Float64Array(n); for (let k = 0; k < n; k++) w[k] = (Math.hypot(X(k + 1) - X(k), Y(k + 1) - Y(k)) + Math.hypot(X(k) - X(k + n - 1), Y(k) - Y(k + n - 1))) / 2;
    const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]; for (let k = 0; k < n; k++) { const u = [1, Y(k) - Y(0), X(k) - X(0)], mk = k ? M0[k] : (M0[0] + M0[n]) / 2; for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) A[i][j] += w[k] * u[i] * u[j]; A[i][3] -= w[k] * u[i] * mk; } }
    for (let i = 0; i < 3; i++) { let p = i; for (let r = i + 1; r < 3; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; for (let r = 0; r < 3; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < 4; c++) A[r][c] -= f * A[i][c]; } }
    const a = A[0][3] / A[0][0], b = A[1][3] / A[1][1], c = A[2][3] / A[2][2], M = new Float64Array(n), N = new Float64Array(n);
    // the unit states are a pull b along -x and c along y at the cut
    for (let k = 0; k < n; k++) { M[k] = (k ? M0[k] : (M0[0] + M0[n]) / 2) + a + b * (Y(k) - Y(0)) + c * (X(k) - X(0)); const tx = X(k + 1) - X(k + n - 1), ty = Y(k + 1) - Y(k + n - 1), l = Math.hypot(tx, ty) || 1; N[k] = -((NX[k] - b) * tx + (NY[k] + c) * ty) / l; }
    return { M, N, w };
  }
  /** Movement of the ring points for M / EI, crown held: [dx, dy, ...]. */
  function sway(P, M, EI) {
    const n = P.length / 2, d = new Float64Array(2 * n); let th = 0, u = 0, v = 0;
    for (let k = 1; k < n; k++) { const dx = P[2 * k] - P[2 * k - 2], dy = P[2 * k + 1] - P[2 * k - 1], l = Math.hypot(dx, dy), mid = th + 0.5 * l * M[k - 1] / EI; u -= mid * dy; v += mid * dx; th += l * (M[k - 1] + M[k]) / 2 / EI; d[2 * k] = u; d[2 * k + 1] = v; }
    return d;
  }

  // ----------------------------------------------------------------- model
  /**
   * Geometry: o = { at(z) -> outline function of the angle, z0, z1, n (stringers), frames (in all), strong: [{ z, name, solid }] }.
   * The strong frames stand where they are needed; the others are spread between them, at least one bay a gap.
   */
  function geometry(o) {
    const strong = o.strong.slice().sort((a, b) => a.z - b.z), gaps = strong.slice(1).map((s, i) => s.z - strong[i].z), bays = gaps.map(() => 1);
    for (let left = Math.max(0, Math.round(o.frames) - strong.length); left > 0; left--) { let b = 0; gaps.forEach((g, i) => { if (g / bays[i] > gaps[b] / bays[b] + 1e-9) b = i; }); bays[b]++; }
    const frames = [Object.assign({ st: 0 }, strong[0])], zs = [strong[0].z], bay = [], len = strong[strong.length - 1].z - strong[0].z, step = Math.max(0.05, len / 56);
    gaps.forEach((g, i) => { for (let b = 0; b < bays[i]; b++) { const L = g / bays[i], m = Math.max(1, Math.round(L / step)), a = zs[zs.length - 1]; for (let k = 1; k <= m; k++) { zs.push(a + L * k / m); bay.push(L); } frames.push(b === bays[i] - 1 ? Object.assign({ st: zs.length - 1 }, strong[i + 1]) : { st: zs.length - 1, z: zs[zs.length - 1] }); } });
    const n = Math.max(0, Math.round(o.n)), pan = n || 8, per = Math.max(1, Math.ceil(48 / pan)), NP = pan * per;
    const st = zs.map((z) => { const p = around(o.at(z), NP), ds = new Float64Array(NP); let P = 0, A = 0; for (let k = 0; k < NP; k++) { const j = (k + 1) % NP; ds[k] = Math.hypot(p[2 * j] - p[2 * k], p[2 * j + 1] - p[2 * k + 1]); P += ds[k]; A += (p[2 * j] * p[2 * k + 1] - p[2 * k] * p[2 * j + 1]) / 2; }
      // radius of each panel: its length over the angle it turns through
      const dir = (k) => { const a = 2 * ((k + NP) % NP), b = 2 * ((k + 1 + NP) % NP); return Math.atan2(p[b + 1] - p[a + 1], p[b] - p[a]); }, R = new Float64Array(pan); for (let j = 0; j < pan; j++) { let turn = 0; for (let k = 0; k <= per; k++) { let d = dir(j * per + k - 1) - dir(j * per + k); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; turn += (k && k < per ? 1 : 0.5) * d; } R[j] = Math.min(50, P / pan / Math.max(1e-3, Math.abs(turn))); }
      return { z, p, ds, P, A: Math.abs(A), R }; });
    st.forEach((s, i) => { const a = st[Math.max(0, i - 1)], b = st[Math.min(st.length - 1, i + 1)]; s.lean = new Float64Array(NP); for (let k = 0; k < NP; k++) s.lean[k] = (b.p[2 * k + 1] - a.p[2 * k + 1]) / (b.z - a.z); });
    frames.forEach((f) => { f.P = around(o.at(f.z), NR); f.per = st[f.st].P; f.A = st[f.st].A; });
    return { st, bay, frames, n, pan, per, NP, z0: zs[0], z1: zs[zs.length - 1] };
  }
  /** Section of a frame with the strip of skin it is riveted to: area, second moment, distance to the far side. */
  function frameSection(h, tf, skin) {
    const parts = [[FLANGE * tf, tf / 2, 0], [FLANGE * tf, h - tf / 2, 0], [h * tf, h / 2, h ** 3 * tf / 12], [30 * skin * skin, -skin / 2, 0]], A = parts.reduce((a, p) => a + p[0], 0), y = parts.reduce((a, p) => a + p[0] * p[1], 0) / A;
    return { A, I: parts.reduce((a, p) => a + p[0] * (p[1] - y) ** 2 + p[2], 0), c: Math.max(y, h - y), own: tf * (h + 2 * FLANGE), h };
  }
  /** Strong frame: two caps of area cap on a web, half as deep again as the other frames. */
  function strongSection(h, cap) { const H = 1.5 * h; return { A: 2 * cap + H * WEB_T, I: cap * H * H / 2 + WEB_T * H ** 3 / 12, c: H / 2, own: 2 * cap + H * WEB_T, h: H }; }

  /** s: { mat, skin, strA, depth, cap } in SI. g: from geometry(). Adds sizes, buckling stresses and masses. */
  function model(g, s) {
    const mat = s.mat, nu = mat.nu, D = Math.PI ** 2 * mat.E / (12 * (1 - nu * nu)), B = { g, s, mat, frame: frameSection(s.depth, Math.max(FRAME_T, s.skin), s.skin), strong: strongSection(s.depth, s.cap) };
    // buckling stresses for every panel of every ring of stations, for the frame bay before and behind it
    B.cr = g.bay.map((L, i) => [g.st[i], g.st[i + 1]].map((q) => { const b = q.P / g.pan, c = new Float64Array(g.pan), r = q.P / (2 * Math.PI), sh = Math.min(L, b);
      for (let j = 0; j < g.pan; j++) c[j] = S.wrinkle(mat, s.skin, L, b, q.R[j]);
      // shear: a flat panel between stringers, or a whole tube between frames (NASA SP-8007), whichever holds more
      const Z = L * L / (r * s.skin) * Math.sqrt(1 - nu * nu); return { c, t: Math.max((5.35 + 4 * (sh / Math.max(L, b)) ** 2) * D * (s.skin / sh) ** 2, 0.85 * 0.67 * Z ** 0.75 * D * (s.skin / L) ** 2), b }; }));
    B.column = g.bay.map((L) => S.column(mat, s.strA, L));
    const part = { skin: 0, stringers: 0, frames: 0, strong: 0, plates: 0 }; B.shell = new Float64Array(g.st.length);
    g.bay.forEach((L, i) => { const a = g.st[i], b = g.st[i + 1], dz = b.z - a.z, sk = mat.rho * s.skin * dz * (a.P + b.P) / 2 * JOINTS, sr = mat.rho * s.strA * dz * g.n * JOINTS; part.skin += sk; part.stringers += sr; B.shell[i] += (sk + sr) / 2; B.shell[i + 1] += (sk + sr) / 2; });
    g.frames.forEach((f) => { const k = f.solid ? 'plates' : f.name ? 'strong' : 'frames', m = mat.rho * JOINTS * (f.solid ? PLATE * f.A * 1.5 + B.frame.own * f.per : (f.name ? B.strong : B.frame).own * f.per); f.m = m; part[k] += m; B.shell[f.st] += m; });
    B.mass = { part, total: Object.values(part).reduce((a, b) => a + b, 0) };
    return B;
  }

  // ------------------------------------------------------------------ beam
  /** Shear and moment along the body from forces P = [{ z, F, C }] (up, and couples that press the crown). */
  function beam(B, P) {
    const st = B.g.st, n = st.length, f = new Float64Array(n), c = new Float64Array(n), V = new Float64Array(n - 1), M = new Float64Array(2 * (n - 1));
    P.forEach((p) => {
      if (p.z <= st[0].z) { f[0] += p.F; c[0] += p.F * (st[0].z - p.z) + (p.C || 0); return; } if (p.z >= st[n - 1].z) { f[n - 1] += p.F; c[n - 1] += p.F * (st[n - 1].z - p.z) + (p.C || 0); return; }
      let i = 0; while (st[i + 1].z < p.z - 1e-9) i++; const u = Math.min(1, (p.z - st[i].z) / (st[i + 1].z - st[i].z)); f[i] += p.F * (1 - u); f[i + 1] += p.F * u; c[u < 0.5 ? i : i + 1] += p.C || 0;
    });
    let v = 0, m = 0; for (let i = 0; i < n - 1; i++) { v += f[i]; m += c[i]; V[i] = v; M[2 * i] = m; m += v * (st[i + 1].z - st[i].z); M[2 * i + 1] = m; }
    return { V, M, left: [v + f[n - 1], m + c[n - 1]] };      // left over at the end: nothing, if the loads balance
  }
  /** Adds the two forces at the spars that balance the rest. */
  function hang(P, za, zb) { let R = 0, T = 0; P.forEach((p) => { R += p.F; T += p.F * (zb - p.z) + (p.C || 0); }); const a = -T / (zb - za), b = -R - a; return { a, b }; }

  /**
   * One cross-section under moment M and shear V. Returns stress at the points, shear flow in the sides between them, and for every
   * panel the share of its area that still carries (eta) and how many times this load it takes to buckle it (wr).
   */
  function section(B, q, cr, M, V, lin) {
    const { NP, pan, per, n } = B.g, t = B.s.skin, As = n ? B.s.strA : 0, p = q.p, eta = new Float64Array(pan).fill(1), wr = new Float64Array(pan), sig = new Float64Array(NP), flow = new Float64Array(NP); let y0, I, shear = V;
    for (let pass = 0; ; pass++) {
      let A = 0, Y = 0, YY = 0; for (let k = 0; k < NP; k++) { const a = p[2 * k + 1], b = p[(2 * k + 3) % (2 * NP)], w = eta[(k / per) | 0] * t * q.ds[k]; A += w; Y += w * (a + b) / 2; YY += w * (a * a + a * b + b * b) / 3; if (As && k % per === 0) { A += As; Y += As * a; YY += As * a * a; } }
      y0 = Y / A; I = YY - A * y0 * y0; shear = V;
      for (let k = 0; k < NP; k++) sig[k] = -M * (p[2 * k + 1] - y0) / I;
      // the part of the shear that slanting skin and stringers take up themselves
      for (let k = 0; k < NP; k++) { const j = (k + 1) % NP, w = eta[(k / per) | 0] * t * q.ds[k]; shear += w * (sig[k] * q.lean[k] + sig[j] * q.lean[j]) / 2; if (As && k % per === 0) shear += As * sig[k] * q.lean[k]; }
      let Q = As * (p[1] - y0) / 2, up = 0; for (let k = 0; k < NP; k++) { const a = p[2 * k + 1] - y0, b = p[(2 * k + 3) % (2 * NP)] - y0, w = eta[(k / per) | 0] * t * q.ds[k]; flow[k] = Q + w * (3 * a + b) / 8; up += flow[k] * (b - a); Q += w * (a + b) / 2; if (As && (k + 1) % per === 0) Q += As * b; }
      const f = up ? shear / up : 0; for (let k = 0; k < NP; k++) flow[k] *= f;
      let change = 0; for (let j = 0; j < pan; j++) {
        let c = 0, h = 0; for (let k = j * per; k < (j + 1) * per; k++) { if (n) c -= (sig[k] + sig[(k + 1) % NP]) / 2 / per; else c = Math.max(c, -sig[k], -sig[(k + 1) % NP]); h += Math.abs(flow[k]) / t / per; } const Rc = Math.max(0, c) / cr.c[j], Rs = h / cr.t, x = (Rc + Math.sqrt(Rc * Rc + 4 * Rs * Rs)) / 2; wr[j] = x > 1e-9 ? 1 / x : Infinity;
        const want = lin || !n || x <= 1 || c <= 0 ? 1 : Math.max(0.12, Math.sqrt(1 / x)), next = eta[j] + 0.7 * (want - eta[j]); change = Math.max(change, Math.abs(next - eta[j])); if (!lin) eta[j] = next;
      }
      if (lin || change < 0.02 || pass > 8) break;
    }
    return { sig, flow, eta, wr, I, y0, shear };
  }

  /**
   * The body under a load: { P: forces with zone names, at: [{ frame, F, spots }] loads on strong frames, p: cabin pressure, zone: [z0, z1] }.
   * Returns stresses, movements and how many times this load each part carries (k), smallest first in `least`.
   */
  function solve(B, load, o) {
    const { g, s, mat } = B, { Fy, Fu, Fsu, E } = mat, N = g.bay.length, NP = g.NP, t = s.skin, bm = beam(B, load.P || []), out = { load, beam: bm, sec: [], used: new Float32Array(N * NP), str: new Float32Array(N * Math.max(1, g.n) * 2), press: new Float32Array(N * Math.max(1, g.n) * 2), k: Infinity, what: '', at: null, yield: Infinity, buckled: 0, wrinkle: Infinity };
    const note = (k, what, at) => { if (k < out.k) { out.k = k; out.what = what; out.at = at; } return k; }, pr = load.p || 0, inside = (z) => pr && z > load.zone[0] - 1e-6 && z < load.zone[1] + 1e-6;
    const side = (k) => { const f = k / NP; return f < 0.125 || f > 0.875 ? 'upper' : f > 0.375 && f < 0.625 ? 'lower' : 'side'; };
    // cabin pressure: rings for the frames, and the pull it puts on the skin
    out.rings = g.frames.map((f) => { if (f.solid) return null; const sec = f.name ? B.strong : B.frame, M = new Float64Array(NR), T = new Float64Array(NR); let any = false; (load.at || []).forEach((a) => { if (a.frame !== f) return; any = true; const u = unit(B, f, a.spots); for (let k = 0; k < NR; k++) { M[k] += a.F * u.M[k]; T[k] += a.F * u.N[k]; } });
      if (inside(f.z)) { any = true; const u = puffed(f), wide = width(B, f), part = sec.own / (sec.own + s.skin * wide); for (let k = 0; k < NR; k++) { M[k] += wide * pr * u.M[k]; T[k] += wide * pr * part * u.N[k]; } }
      if (!any) return null; const sg = new Float64Array(NR); let top = 0, w = 0; for (let k = 0; k < NR; k++) { sg[k] = Math.abs(M[k]) * sec.c / sec.I + Math.abs(T[k]) / sec.A; if (sg[k] > top) { top = sg[k]; w = k; } } const k = note(Fy / Math.max(1, top), f.name ? `${f.name} frame` : 'frame bent by the pressure', { z: f.z, frame: g.frames.indexOf(f), arc: w / NR }); out.yield = Math.min(out.yield, Fy / Math.max(1, top)); return { M, T, sg, k, top, EI: E * sec.I }; });
    const hoop = pr ? hoops(B, load) : null; out.hoop = hoop;
    for (let i = 0; i < N; i++) {
      const L = g.bay[i], ends = [0, 1].map((e) => section(B, g.st[i + e], B.cr[i][e], bm.M[2 * i + e], bm.V[i], o && o.lin)); out.sec.push(ends);
      ends.forEach((c, e) => {
        const q = g.st[i + e], zone = inside(g.st[i].z) && inside(g.st[i + 1].z), sl = zone ? pr * q.A / (t * q.P + g.n * s.strA) : 0, z = q.z; c.pull = sl;
        for (let k = 0; k < NP; k++) {
          const j = (k + 1) % NP, sg = Math.abs(c.sig[k]) > Math.abs(c.sig[j]) ? c.sig[k] : c.sig[j], tau = Math.abs(c.flow[k]) / t, h = zone ? hoop[i + e][k] : 0, x = sg + (sg > 0 ? sl : 0), pn = (k / g.per) | 0, tc = B.cr[i][e].t, diag = g.n && tau > tc ? 1 - tc / tau : 0;
          const vm = Math.sqrt(x * x + h * h - x * h + 3 * tau * tau), all = Math.min(Fsu, Fu * (0.597 - 0.097 * diag)); let u = Math.max(vm / (x > 0 || h > 0 ? NET * Fu : Fu), tau / all); note(1 / Math.max(1e-9, u), `${side(k + 0.5)} skin${tau / all > vm / Fu ? ' in shear' : ''}`, { z, arc: (k + 0.5) / NP, bay: i }); out.yield = Math.min(out.yield, Fy / Math.max(1, vm));
          if (!g.n) { u = Math.max(u, 1 / c.wr[pn]); note(c.wr[pn], `${side(k + 0.5)} skin buckling`, { z, arc: (k + 0.5) / NP, bay: i }); }
          out.used[i * NP + k] = Math.max(out.used[i * NP + k], u);
        }
        for (let j = 0; j < g.pan; j++) { if (c.wr[j] < 1) out.buckled++; out.wrinkle = Math.min(out.wrinkle, c.wr[j]); }
        // stringers: bending, plus the push of the folds in buckled skin on either side
        for (let j = 0; j < g.n; j++) {
          const k = j * g.per, b = B.cr[i][e].b, push = [j, (j + g.n - 1) % g.n].reduce((a, m) => { const h = Math.abs(c.flow[m * g.per + (g.per >> 1)]) / t, d = h > B.cr[i][e].t ? 1 - B.cr[i][e].t / h : 0; return a + 0.5 * d * h / (s.strA / (t * b) + 0.5 * (1 - d)); }, 0), v = c.sig[k] > 0 ? c.sig[k] + sl : c.sig[k] - push, u = v > 0 ? v / (NET * Fu) : -v / B.column[i];
          out.str[2 * (i * g.n + j) + e] = u; out.press[2 * (i * g.n + j) + e] = v; note(1 / Math.max(1e-9, u), `${side(k)} stringer${v < 0 ? ' buckling' : ''}`, { z, arc: k / NP, bay: i, str: j });
        }
      });
    }
    // ordinary frames: stiff enough to hold the stringers?
    if (g.n) g.frames.forEach((f, i) => { if (f.solid || f.name) return; const M = Math.max(Math.abs(bm.M[2 * f.st - 1]), Math.abs(bm.M[2 * f.st])), D = f.per / Math.PI, L = width(B, f), k = B.frame.I * E * L / (SHANLEY * Math.max(1, M) * D * D); if (out.rings[i]) out.rings[i].k = Math.min(out.rings[i].k, k); else out.rings[i] = { k, sg: null }; note(k, 'frames too soft to hold the stringers', { z: f.z, frame: i }); });
    move(B, out, load);
    return out;
  }
  /** Half the bay on either side of a frame. */
  function width(B, f) { const z = B.g.frames.map((q) => q.z), i = B.g.frames.indexOf(f); return ((z[i + 1] || z[i]) - (i ? z[i - 1] : z[i])) / 2; }
  /** Strong frame under an upward force of 1 N shared by its fittings, held by the skin. spots: arc shares of the fittings. */
  function unit(B, f, spots) {
    const key = spots.join(), was = f.units || (f.units = {}), id = key + '|' + B.s.skin.toFixed(5) + '|' + (B.s.strA * B.g.n).toFixed(7); if (was[id]) return was[id];
    const P = f.P, n = NR, fx = new Float64Array(n), fy = new Float64Array(n), q = new Float64Array(n), sm = B.s.skin + B.s.strA * B.g.n / f.per; spots.forEach((a) => { const u = ((a % 1) + 1) % 1 * n, k = Math.floor(u), r = u - k; fy[k % n] += (1 - r) / spots.length; fy[(k + 1) % n] += r / spots.length; });
    let y0 = 0, L = 0; for (let k = 0; k < n; k++) { const j = (k + 1) % n, d = Math.hypot(P[2 * j] - P[2 * k], P[2 * j + 1] - P[2 * k + 1]); L += d; y0 += d * (P[2 * j + 1] + P[2 * k + 1]) / 2; } y0 /= L; let Q = 0, up = 0;
    for (let k = 0; k < n; k++) { const j = (k + 1) % n, a = P[2 * k + 1] - y0, b = P[2 * j + 1] - y0, d = Math.hypot(P[2 * j] - P[2 * k], b - a); q[k] = Q + sm * d * (3 * a + b) / 8; Q += sm * d * (a + b) / 2; up += q[k] * (b - a); } for (let k = 0; k < n; k++) q[k] /= -up;
    return (was[id] = ring(P, fx, fy, q));
  }
  /** A frame under a pressure of 1 Pa on a width of 1 m. */
  function puffed(f) {
    if (f.puff) return f.puff; const P = f.P, n = NR, fx = new Float64Array(n), fy = new Float64Array(n);
    for (let k = 0; k < n; k++) { const j = (k + 1) % n, dx = P[2 * j] - P[2 * k], dy = P[2 * j + 1] - P[2 * k + 1]; [k, j].forEach((i) => { fx[i] -= dy / 2; fy[i] += dx / 2; }); } return (f.puff = ring(P, fx, fy, null));      // travel is clockwise seen from behind: outwards is to its left
  }
  /** Hoop stress in the skin at the points of every station inside the pressure cabin. */
  function hoops(B, load) {
    const g = B.g, NP = g.NP, t = B.s.skin, at = g.frames.map((f) => { const u = puffed(f), sec = f.name && !f.solid ? B.strong : B.frame, w = Math.max(0.01, width(B, f)), out = new Float64Array(NP); for (let k = 0; k < NP; k++) { const a = k / NP * NR, i = Math.floor(a), r = a - i; out[k] = load.p * (u.N[i % NR] * (1 - r) + u.N[(i + 1) % NR] * r) / (t + sec.own / w); } return out; });
    return g.st.map((q, i) => { let f = 0; while (f < g.frames.length - 2 && g.frames[f + 1].st < i) f++; const a = g.frames[f], b = g.frames[f + 1], r = (q.z - a.z) / (b.z - a.z), out = new Float64Array(NP); for (let k = 0; k < NP; k++) out[k] = at[f][k] * (1 - r) + at[f + 1][k] * r; return out; });
  }
  /** Movements: bending of the body between and beyond the spars, and the frames out of round. */
  function move(B, r, load) {
    const g = B.g, E = B.mat.E, n = g.st.length, th = new Float64Array(n), w = new Float64Array(n); for (let i = 0; i < n - 1; i++) { const dz = g.st[i + 1].z - g.st[i].z, a = r.beam.M[2 * i] / (E * r.sec[i][0].I), b = r.beam.M[2 * i + 1] / (E * r.sec[i][1].I); th[i + 1] = th[i] + dz * (a + b) / 2; w[i + 1] = w[i] + dz * th[i] + dz * dz * (2 * a + b) / 6; }
    const [ia, ib] = load.hold || [0, n - 1], za = g.st[ia].z, zb = g.st[ib].z, sl = (w[ib] - w[ia]) / (zb - za), w0 = w[ia]; for (let i = 0; i < n; i++) { w[i] -= w0 + sl * (g.st[i].z - za); th[i] -= sl; }
    // ring movement at the points, crown and keel kept level with the beam on average
    const zero = new Float64Array(2 * g.NP), rg = g.frames.map((f, i) => { const q = r.rings[i]; if (!q || !q.M) return zero; const d = sway(f.P, q.M, q.EI), out = new Float64Array(2 * g.NP); let my = 0; for (let k = 0; k < NR; k++) my += d[2 * k + 1] / NR; for (let k = 0; k < g.NP; k++) { const a = k / g.NP * NR, j = Math.floor(a), u = a - j, x = (c) => d[2 * (j % NR) + c] * (1 - u) + d[2 * ((j + 1) % NR) + c] * u; out[2 * k] = x(0); out[2 * k + 1] = x(1) - my; } return out; });
    r.w = w; r.slope = th; r.ringMove = rg; let f = 0; const u = new Float64Array(3 * n * g.NP); g.st.forEach((q, i) => { while (f < g.frames.length - 2 && g.frames[f + 1].st < i) f++; const a = g.frames[f], b = g.frames[f + 1], s = (q.z - a.z) / (b.z - a.z), y0 = r.sec[Math.min(i, n - 2)][i === n - 1 ? 1 : 0].y0;
      for (let k = 0; k < g.NP; k++) { const o = 3 * (i * g.NP + k); u[o] = rg[f][2 * k] * (1 - s) + rg[f + 1][2 * k] * s; u[o + 1] = w[i] + rg[f][2 * k + 1] * (1 - s) + rg[f + 1][2 * k + 1] * s; u[o + 2] = -th[i] * (q.p[2 * k + 1] - y0); } }); r.u = u;
  }

  // --------------------------------------------------------------- aircraft
  const DEFAULTS = { bdMat: 'al2024', bdSkin: 0.6, bdStr: 14, bdStrA: 40, bdFrames: 16, bdFrame: 40, bdCap: 120, bdGear: 0.32, bdPress: 0, bdMass: 0 };
  const KEYS = Object.keys(DEFAULTS), value = (ac, k) => (ac[k] == null ? DEFAULTS[k] : ac[k]);

  /** Where things stand along the body: firewall, spars, gear, end of the cabin, tailplane. geom: from the bench (root chord cr). */
  function places(ac, geom) {
    const sh = bodyOf(ac, geom.cr), high = ac.wingMount !== 'low', fire = sh.at(1.56), crh = 2 * ac.hArea / (ac.hSpan * 1.6), tail = Math.min(0.93 * sh.L, ac.xWing + ac.hArm), end = Math.min(0.97 * sh.L, tail + 0.55 * crh);
    const fs = Math.max(fire + 0.1, ac.xWing + ((ac.stFront == null ? 0.25 : ac.stFront) - 0.25) * geom.cr), rs = Math.max(fs + 0.25, ac.xWing + ((ac.stRear == null ? 0.7 : ac.stRear) - 0.25) * geom.cr), gear = ac.xWing + 0.5, cabin = Math.max(rs + 0.2, sh.at(4.42));
    return { sh, high, fire, fs, rs, gear, onBody: high, cabin, tail: Math.max(tail, cabin + 0.3), end: Math.max(end, cabin + 0.5), h: -ground(sh, ac), fixed: !(ac.gearDA <= 0.02) };
  }
  /** Mass of what the body carries: [{ name, m, z, half }] spread evenly over z - half to z + half, and the wing with its fuel. Raymer's statistics for engine and tail. */
  function cargo(ac, r, B, pl, wing) {
    const wb = r.model.wb, by = (k) => wb.items.find((i) => i.k === k) || { m: 0, x: 0 }, e = by('empty'), d = by('wing'), empty = e.m + d.m, xe = (e.m * e.x + d.m * d.x) / empty, q = 0.5 * r.cruise.atm.rho * r.cruise.V ** 2 / 47.88026, nW = 1.5 * r.vn.nPos * ac.mtow / LB;
    const tr = ac.hSpan ** 2 / ac.hArea, vr = ac.vHeight ** 2 / ac.vArea, ht = 0.016 * nW ** 0.414 * q ** 0.168 * (ac.hArea / FT2) ** 0.896 * (100 * ac.hTc) ** -0.12 * tr ** 0.043 * 0.6 ** -0.02 * LB, vt = 0.073 * nW ** 0.376 * q ** 0.122 * (ac.vArea / FT2) ** 0.873 * (100 * ac.vTc) ** -0.49 * vr ** 0.357 * 0.6 ** 0.039 * LB;
    const dry = 0.9e-3 * ac.powerSL, eng = 2.575 * (dry / LB) ** 0.922 * LB, main = 0.038 * ac.mtow, nose = 0.012 * ac.mtow;
    const list = [{ name: 'Engine and propeller', m: eng, z: 0.55 * pl.fire, half: 0 }, { name: 'Nose gear', m: nose, z: 0.95 * pl.sh.sz, half: 0 }, { name: 'Tail', m: ht + vt, z: pl.tail + 0.1, half: 0 }]; if (pl.onBody) list.push({ name: 'Main gear', m: main, z: pl.gear, half: 0 });
    const xw = wb.xLeMac + 0.4 * wb.mac, offs = [{ m: wing, z: xw }].concat(pl.onBody ? [] : [{ m: main, z: pl.gear }]); let shell = 0, ms = 0; B.shell.forEach((m, i) => { shell += m; ms += m * B.g.st[i].z; });
    let left = empty - shell, mz = empty * xe - ms; list.concat(offs).forEach((i) => { left -= i.m; mz -= i.m * i.z; });
    if (left > 1) { const z = Math.max(0.3 * pl.fire, Math.min(pl.tail, mz / left)), half = z > pl.fire ? Math.min(z - pl.fire, 1.2 * pl.sh.sz) : 0; list.push({ name: 'Cabin, systems, doors', m: left, z, half }); }
    [['front', 'Front seats'], ['rear', 'Rear seats'], ['bag', 'Baggage']].forEach(([k, name]) => { const i = by(k); if (i.m > 0) list.push({ name, m: i.m, z: i.x, half: 0.25 }); });
    return { list, off: offs.reduce((a, i) => a + i.m, 0) + by('fuel').m, m: wb.to.m, x: wb.to.x, engine: eng };
  }
  /** Tail load [N, up] in steady flight at load factor n and speed V, from the lattice of the whole aircraft; trim balances it with the elevator. */
  function tailLoad(ac, lat, trim, V, n) { const q = 0.5 * 1.225 * V * V, x = lat.run(trim(lat, n * ac.mtow * G0 / (q * ac.area))); return lat.strips.reduce((a, s, i) => a + (s.name === 'tail' ? q * x.cn[i] * s.area * s.n0[2] : 0), 0); }

  /**
   * Body of a design. r = W.analyse(ac), o: { wing: mass of the wing structure [kg], tail: [load at n = 0, change per g] at the manoeuvring speed }.
   */
  function ofAircraft(ac, r, o) {
    const pl = places(ac, r.model.geom), pr = value(ac, 'bdPress') * 1e3, solid = (z, name) => ({ z, name, solid: true }), strong = [solid(pl.fire, 'firewall'), { z: pl.fs, name: 'front spar' }, { z: pl.rs, name: 'rear spar' }, solid(pl.tail, 'tailplane'), solid(pl.end, 'end')];
    if (pl.onBody) { const near = strong.find((s) => !s.solid && Math.abs(s.z - pl.gear) < 0.08); if (near) { near.gear = true; pl.gear = near.z; } else strong.push({ z: pl.gear, name: 'gear', gear: true }); } if (pr) strong.push(solid(pl.cabin, 'pressure bulkhead'));
    const key = JSON.stringify([ac.fusLength, ac.fusWidth, fitOf(ac, r.model.geom.cr), value(ac, 'bdStr'), value(ac, 'bdFrames'), strong.map((s) => [s.z, s.name])]); let g = o && o.geo; if (!g || g.key !== key) { g = geometry({ at: (z) => (a) => pl.sh.point(z, a), n: value(ac, 'bdStr'), frames: value(ac, 'bdFrames'), strong }); g.key = key; }
    const B = model(g, { mat: S.MATERIALS[value(ac, 'bdMat')], skin: value(ac, 'bdSkin') / 1e3, strA: value(ac, 'bdStrA') / 1e6, depth: value(ac, 'bdFrame') / 1e3, cap: value(ac, 'bdCap') / 1e6 });
    const frame = (n) => g.frames.find((f) => f.name === n || (n === 'gear' && f.gear)); B.pl = pl; B.vn = r.vn; B.W = r.model.wb.to.m * G0; B.cargo = cargo(ac, r, B, pl, o && o.wing != null ? o.wing : 0.1 * ac.mtow); B.Iyy = ac.mtow * (ac.fusLength * ac.rgy / 2) ** 2; B.tail = (o && o.tail) || [0, 0];
    // fittings, as shares of the way round from the crown: a strut-braced wing hangs its load low on the front frame
    const arc = (z, a) => { const m = 360, at = (i) => pl.sh.point(z, Math.PI / 2 - 2 * Math.PI * i / m); let L = 0, h = 0; for (let i = 1; i <= m; i++) { const p = at(i - 1), q = at(i), d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (i <= (90 - a) / 360 * m) h += d; L += d; } return h / L; }, both = (z, a) => { const u = arc(z, a); return [u, 1 - u]; };
    B.spots = { front: both(pl.fs, pl.high ? (ac.struts ? -38 : 48) : -48), rear: both(pl.rs, pl.high ? 48 : -48), gear: pl.onBody ? both(pl.gear, -50) : null }; B.fr = { front: frame('front spar'), rear: frame('rear spar'), gear: pl.onBody ? frame('gear') : null }; B.hold = [B.fr.front.st, B.fr.rear.st];
    // sink rate and gear (23.473): 0.51 (W/S)^(1/4) m/s, between 7 and 10 ft/s
    const v = Math.max(2.134, Math.min(3.048, 0.51 * (B.W / ac.area) ** 0.25)), eta = pl.fixed ? 0.5 : 0.75, travel = value(ac, 'bdGear'); B.gear = { v, eta, travel, lift: 2 / 3, onBody: pl.onBody };
    const lim = r.vn.nPos, Vk = r.vn.va / KT; B.pitch = 39 * lim / Vk * Math.max(0, lim - 1.5); B.press = pr; B.zone = [pl.fire, pr ? frame('pressure bulkhead').z : pl.cabin];
    return B;
  }
  /** Gear load over weight for a sink rate v: the energy goes into the travel of the gear, which works at efficiency eta (23.725). And back. */
  const gearLoad = (G, v) => v * v / (2 * G0 * G.eta * G.travel) + (1 - G.lift) / G.eta;
  const sinkRate = (G, N) => Math.sqrt(Math.max(0, (N - (1 - G.lift) / G.eta) * 2 * G0 * G.eta * G.travel));
  /** Loads in service of each case and with the safety factor of 1.5, in the case's own measure: g, gear load over weight, Pa. */
  function required(B, c) { const g = B.vn.gust, lim = c === 'pull' ? Math.max(B.vn.nPos, g.vc.up, g.vd ? g.vd.up : 0) : c === 'drop' ? Math.max(2, 2.67 - B.gear.lift, gearLoad(B.gear, B.gear.v)) : 1.33 * B.press; return { limit: lim, ultimate: 1.5 * lim }; }

  const MOMENTS = { start: 'as the pull begins', hold: 'while the pull is held', stop: 'as the pull is stopped' };
  /** Forces on the body for case c at x (see required). m: moment of the pull-up. */
  function load(B, c, x, m) {
    if (c === 'pump') return { P: [], p: x, zone: B.zone, hold: B.hold, arrows: [] };
    const C = B.cargo, P = [], pl = B.pl; let n, al = 0, tail = 0, share = 0;
    if (c === 'pull') {
      // up to the limit as in flight: the pull starts from 1 g and turns the aircraft the faster the harder it is; beyond it all loads grow together
      const L = B.vn.nPos, over = x > L || L <= 1.5, turn = over ? x / L : Math.max(0, x * (x - 1.5)) / (L * (L - 1.5)), g = Math.min(1, x); share = x / L;
      al = (m === 'start' ? 1 : m === 'stop' ? -1 : 0) * B.pitch * turn; n = m !== 'start' ? x : over ? share : g; tail = (over ? share * (B.tail[0] + B.tail[1] * (m === 'start' ? 1 : L)) : B.tail[0] + B.tail[1] * n) - B.Iyy * al / (pl.tail - C.x);
    }
    else { const G = B.gear, V = x * B.W; n = x + G.lift; al = -(V * (pl.gear - C.x) + 0.25 * V * pl.h) / B.Iyy; }
    const at = (z) => n - al * (z - C.x) / G0, put = (m0, z, name) => P.push({ z, F: -m0 * G0 * at(z), name });
    B.shell.forEach((m0, i) => put(m0, B.g.st[i].z)); C.list.forEach((i) => { if (!i.half) put(i.m, i.z, i.name); else for (let k = 0; k < 8; k++) put(i.m / 8, i.z + i.half * ((k + 0.5) / 4 - 1), i.name); });
    if (c === 'pull') P.push({ z: pl.tail, F: tail, name: 'Tail load' }); const rings = [];
    if (c === 'drop' && B.gear.onBody) { const V = x * B.W; P.push({ z: pl.gear, F: V, C: -0.25 * V * pl.h, name: 'Wheels' }); rings.push({ frame: B.fr.gear, F: V, spots: B.spots.gear }); }
    const h = hang(P, pl.fs, pl.rs); P.push({ z: pl.fs, F: h.a, name: 'Front spar' }, { z: pl.rs, F: h.b, name: 'Rear spar' }); rings.push({ frame: B.fr.front, F: h.a, spots: B.spots.front }, { frame: B.fr.rear, F: h.b, spots: B.spots.rear });
    return { P, at: rings, hold: B.hold, n, al, tail, spars: h, p: c === 'pull' ? B.press * share : 0, zone: B.zone };
  }
  /** The case at x: for the pull-up the worst of its three moments. */
  function run(B, c, x, m) {
    if (c !== 'pull' || m) { const s = solve(B, load(B, c, x, m)); s.moment = m; s.x = x; return s; }
    return ['hold', 'start', 'stop'].map((k) => run(B, c, x, k)).reduce((a, b) => (b.k < a.k ? b : a));
  }
  /** The load at which the first part fails, in the measure of the case, with what fails and where. */
  function breaking(B, c, m) {
    let x = required(B, c).ultimate, lo = 0, hi = Infinity, best = null; if (!(x > 0)) return null;
    for (let i = 0; i < 24; i++) { const s = run(B, c, x, m); if (!best || Math.abs(s.k - 1) < Math.abs(best.k - 1)) best = s; if (Math.abs(s.k - 1) < 0.003) break; if (s.k > 1) lo = Math.max(lo, x); else hi = Math.min(hi, x); let y = x * Math.max(0.3, Math.min(3, s.k)); if (y <= lo || y >= hi) y = hi < Infinity ? (lo + hi) / 2 : 2 * lo; if (hi / Math.max(lo, 1e-9) < 1.002) break; x = y; }
    return { x: best.x, what: best.what, at: best.at, moment: best.moment, sol: best };
  }
  const cases = (B) => (B.press ? ['pull', 'drop', 'pump'] : ['pull', 'drop']);
  /** Does the body carry 1.5 times the loads in service, without lasting bends at those loads themselves? */
  const holds = (B) => cases(B).every((c) => { const q = required(B, c); return run(B, c, q.ultimate).k >= 1 && run(B, c, q.limit).yield >= 1; });

  // ---------------------------------------------------------------- sizing
  const GAUGE = [0.5, 0.6, 0.8, 1, 1.2, 1.6, 2, 2.5, 3.2, 4];      // sheet sold by the thickness [mm]
  /**
   * Lightest body that carries the loads, with the number of stringers and frames as chosen. Goes through the sheet gauges; for
   * each it finds the smallest stringers and frames that hold, then deeper frames with lighter caps for as long as that saves
   * weight. A generator, so that a page can draw in between.
   */
  function* size(ac, r, o) {
    let best = null; const geo = {}, make = (set) => { const B = ofAircraft(Object.assign({}, ac, set), r, Object.assign({}, o, { geo: geo.g })); geo.g = B.g; return B; }, none = !(value(ac, 'bdStr') > 0), LOW = { bdStrA: none ? 0 : 15, bdFrame: 20, bdCap: 30 }, STEP = { bdStrA: 1, bdFrame: 5, bdCap: 10 };
    /** Smallest value of setting k that holds, everything else as in set. */
    function* least(set, k) { let a = 0, b = Math.round((set[k] - LOW[k]) / STEP[k]); while (a < b) { const c = (a + b) >> 1; if (holds(make(Object.assign({}, set, { [k]: LOW[k] + c * STEP[k] })))) b = c; else a = c + 1; yield { best }; } return LOW[k] + b * STEP[k]; }
    for (const t of GAUGE) {
      const set = { bdSkin: t, bdStrA: none ? 0 : 200, bdFrame: 140, bdCap: 2000 }; if (best && make(Object.assign({}, set, LOW)).mass.total > best.mass) break; yield { best }; if (!holds(make(set))) continue;
      // the frames first, under strong stringers: heavy frames would relieve the body by their own weight and hide what it needs
      const low = yield* least(set, 'bdFrame'); let was = Infinity;
      for (let h = low; h <= 140; h = 5 * Math.ceil(1.3 * h / 5)) {
        const cap = yield* least(Object.assign({}, set, { bdFrame: h }), 'bdCap'); let here = Infinity;
        for (const c of [cap, cap + STEP.bdCap * Math.ceil(0.12 * cap / STEP.bdCap)]) { const q = Object.assign({}, set, { bdFrame: h, bdCap: c }); if (best && make(Object.assign({}, q, { bdStrA: LOW.bdStrA })).mass.total >= best.mass) continue; if (!none) q.bdStrA = yield* least(q, 'bdStrA'); const m = make(q).mass.total; here = Math.min(here, m); if (!best || m < best.mass) best = { mass: m, set: q }; }
        if (here >= was || here === Infinity) break; was = here;
      }
    }
    return best;
  }
  /** Lightest bodies for several numbers of stringers and frames. */
  function* layouts(ac, r, o, strs, frames) { for (const n of strs) for (const k of frames) { const set = { bdStr: n, bdFrames: k }, it = size(Object.assign({}, ac, set), r, o); let s; do { s = it.next(); if (!s.done) yield null; } while (!s.done); yield { str: n, frames: k, mass: s.value ? s.value.mass : null, set: s.value ? Object.assign(set, s.value.set) : set }; } }

  /** Raymer's statistical weight of a light-aircraft fuselage (5th ed., 15.3.3), with doors and windows as usual for the class [kg]. */
  function statistic(ac, r, B) {
    const pl = B.pl, q = 0.5 * r.cruise.atm.rho * r.cruise.V ** 2 / 47.88026, n = 60; let S0 = 0, V0 = 0; for (let i = 0; i < n; i++) { const z = ac.fusLength * (i + 0.5) / n, p = around((a) => pl.sh.point(z, a), 48); let P = 0, A = 0; for (let k = 0; k < 48; k++) { const j = (k + 1) % 48; P += Math.hypot(p[2 * j] - p[2 * k], p[2 * j + 1] - p[2 * k + 1]); A += (p[2 * j] * p[2 * k + 1] - p[2 * k] * p[2 * j + 1]) / 2; } S0 += P * ac.fusLength / n; if (z > B.zone[0] && z < B.zone[1]) V0 += Math.abs(A) * ac.fusLength / n; }
    return LB * (0.052 * (S0 / FT2) ** 1.086 * (1.5 * r.vn.nPos * ac.mtow / LB) ** 0.177 * (ac.hArm / 0.3048) ** -0.051 * (r.cruise.CL / r.cruise.CD || 10) ** -0.072 * q ** 0.241 + (B.press ? 11.9 * (V0 / 0.0283168 * B.press / 6894.76) ** 0.271 : 0));
  }

  /** Height at which the air inside still feels like `cabin` metres, for a pressure difference dp [Pa] (standard atmosphere). */
  function heightFor(dp, cabin) { const p = (h) => (h < 11000 ? 101325 * (1 - 2.25577e-5 * h) ** 5.25588 : 22632 * Math.exp(-(h - 11000) / 6341.6)), want = p(cabin) - dp; let a = cabin, b = 25000; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (p(m) > want) a = m; else b = m; } return a; }

  /**
   * Values for contour pictures: four corners a panel (station i, point k), (i+1, k), (i+1, k+1), (i, k+1).
   * sz, sh, t [Pa]: lengthwise, hoop, shear; e: lengthwise strain; b: share of the buckling load.
   */
  function nodal(B, r) {
    const { NP, per, pan } = B.g, N = B.g.bay.length, t = B.s.skin, { E, nu } = B.mat, out = {}; ['sz', 'sh', 't', 'e', 'eh', 'b'].forEach((k) => { out[k] = new Float32Array(4 * N * NP); });
    for (let i = 0; i < N; i++) [0, 1].forEach((e) => {
      const c = r.sec[i][e], h = r.hoop && c.pull ? r.hoop[i + e] : null, et = (k) => { const j = (k / per) | 0; return k % per ? c.eta[j] : (c.eta[j] + c.eta[(j + pan - 1) % pan]) / 2; }, bk = (k) => { const j = (k / per) | 0, a = 1 / c.wr[j]; return k % per ? a : (a + 1 / c.wr[(j + pan - 1) % pan]) / 2; };
      for (let k = 0; k < NP; k++) [k, (k + 1) % NP].forEach((p, s) => { const o = 4 * (i * NP + k) + (e ? (s ? 2 : 1) : (s ? 3 : 0)), hs = h ? h[p] : 0, sz = c.sig[p] * (c.sig[p] < 0 ? et(p) : 1) + c.pull; out.sz[o] = sz; out.sh[o] = hs; out.t[o] = (c.flow[p] + c.flow[(p + NP - 1) % NP]) / 2 / t; out.e[o] = (c.sig[p] + c.pull - nu * hs) / E; out.eh[o] = (hs - nu * (c.sig[p] + c.pull)) / E; out.b[o] = bk(p); });
    });
    return out;
  }

  const API = { shape, bodyOf, fitOf, leastXWing, layout, FUS0, around, ring, sway, geometry, model, frameSection, strongSection, beam, hang, section, solve, nodal, DEFAULTS, KEYS, value, places, cargo, tailLoad, ofAircraft, gearLoad, sinkRate, required, load, run, breaking, cases, holds, size, layouts, statistic, heightFor, MOMENTS, GAUGE };
  root.WWFuselage = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

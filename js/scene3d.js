/*
 * Wingwright 3D view: procedural aircraft built from the current inputs.
 * Axes: x = spanwise (starboard +), y = up, z = aft distance from the nose (m).
 */
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';

const WW = window.WW;
const COL = {
  body: 0xd5d8dc, surf: 0xe6e7e9, dark: 0x2a2e35, tyre: 0x1b1d21,
  mod: 0xff7a3d, base: 0x8fb4d6, np: 0x8fb4d6, cg: 0xf2f0ea,
};
const D2R = Math.PI / 180;

// ---------------------------------------------------------------- helpers
function nacaLoop(code, n) {
  const af = WW.parseNaca(code) || { m: 0, p: 0, t: 0.12 };
  const { m, p, t } = af;
  const yc = (x) => (m === 0 ? 0 : x < p ? m / (p * p) * (2 * p * x - x * x)
    : m / ((1 - p) * (1 - p)) * ((1 - 2 * p) + 2 * p * x - x * x));
  const yt = (x) => 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const xs = [];
  for (let i = 0; i <= n; i++) xs.push(0.5 * (1 + Math.cos(Math.PI * i / n))); // 1 -> 0
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push([xs[i], yc(xs[i]) + yt(xs[i])]);
  for (let i = n - 1; i >= 1; i--) pts.push([xs[i], yc(xs[i]) - yt(xs[i])]);
  return pts;
}

/** Outline of the wing section, chosen in the test lab or NACA 4-digit, in the order of nacaLoop. */
function wingLoop(a, n) {
  const foil = WW.parseFoil(a.foil);
  return foil ? window.WWAirfoil.coords(foil.k, n).slice(0, -1) : nacaLoop(a.naca, n);
}

/**
 * Outline cut at the hinge, for the part of a wing that carries a control surface (points behind the hinge gather on it),
 * and the outline of that control surface with its rounded nose, in the same number of points as `loop`.
 */
function cutAt(loop, xh) {
  const n = loop.length / 2, sides = { 1: loop.slice(0, n + 1), '-1': [loop[0]].concat(loop.slice(n).reverse()) };    // trailing to leading edge, upper and lower
  const surf = (u, side) => { const list = sides[side]; let i = 0; while (i < list.length - 2 && list[i + 1][0] > u) i++; const p = list[i], q = list[i + 1], f = (p[0] - u) / Math.max(1e-9, p[0] - q[0]); return p[1] + f * (q[1] - p[1]); };
  const top = surf(xh, 1), bot = surf(xh, -1), mid = (top + bot) / 2, r = (top - bot) / 2, flap = [], N = 10, K = 5;
  for (let i = 0; i <= N; i++) { const u = 1 - (1 - xh) * i / N; flap.push([u, surf(u, 1)]); }
  for (let i = 1; i < K; i++) { const t = Math.PI * i / K; flap.push([xh - r * Math.sin(t), mid + r * Math.cos(t)]); }
  for (let i = N; i >= 1; i--) { const u = 1 - (1 - xh) * i / N; flap.push([u, surf(u, -1)]); }
  return { box: loop.map(([u, v], i) => (u > xh ? [xh, i <= n ? top : bot] : [u, v])), flap, mid, xh };
}
/** Stations of a whole wing from its centre to both tips; between e0 and e1 of the half span it is cut out for a control surface. */
function cutLoft(at, loop, cut, e0, e1, n) {
  const half = [], seg = (a, b, k, l) => { for (let i = 0; i <= k; i++) half.push([a + (b - a) * i / k, l]); };
  if (e0 > 0) seg(0, e0, n[0], loop); seg(e0, e1, n[1], cut.box); if (e1 < 1) seg(e1, 1, n[2], loop);
  return half.slice(1).reverse().map(([e, l]) => [-e, l]).concat(half).map(([e, l]) => Object.assign(at(e), { loop: l }));
}

/** Lofted lifting surface through stations; vertical=true builds a fin. A station may bring its own outline (st.loop). */
function liftingSurface(loop, stations, vertical, colors) {
  const P = loop.length, pos = [], col = [], idx = [];
  stations.forEach((st, i) => {
    const c = st.chord, th = st.twist || 0, zq = st.zLE + 0.25 * c;
    const ccol = colors ? colors[i] : null;
    (st.loop || loop).forEach(([u, v]) => {
      const uq = (u - 0.25) * c, vv = v * c;
      if (vertical) pos.push(vv, st.h + st.s, zq + uq);
      else pos.push(st.s, st.h - uq * Math.sin(th) + vv * Math.cos(th), zq + uq * Math.cos(th) + vv * Math.sin(th));
      if (ccol) col.push(ccol.r, ccol.g, ccol.b);
    });
  });
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < P; j++) {
      const a = i * P + j, b = i * P + (j + 1) % P, c = (i + 1) * P + j, d = (i + 1) * P + (j + 1) % P;
      idx.push(a, c, b, b, c, d);
    }
  }
  // end caps
  [0, stations.length - 1].forEach((i) => {
    let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < P; j++) { cx += pos[3 * (i * P + j)]; cy += pos[3 * (i * P + j) + 1]; cz += pos[3 * (i * P + j) + 2]; }
    const ci = pos.length / 3;
    pos.push(cx / P, cy / P, cz / P);
    if (colors) { const cc = colors[i]; col.push(cc.r, cc.g, cc.b); }
    for (let j = 0; j < P; j++) idx.push(ci, i * P + j, i * P + (j + 1) % P);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/*
 * Cessna 172-style fuselage. Stations are my own estimates from published C172S
 * overall dimensions (length 8.28 m, cabin width ~1.1 m, height 2.72 m), given in metres
 * for the 8.28 m / 1.12 m baseline and scaled by the length and width inputs.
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

function fuselageShape(L, W) {
  const sz = L / FUS0.L, sw = W / FUS0.W;
  const base = (z) => z / sz; // baseline station for a scaled z
  const spinR = 0.17 * sw, spinL = FUS0.zNose * sz;
  const hwZ = (z) => (z < spinL ? spinR * Math.sqrt(Math.max(0, 1 - Math.pow(1 - z / spinL, 2))) : F.hw(base(z)) * sw);
  const topZ = (z) => (z < spinL ? hwZ(z) : F.top(base(z)) * sw);
  const botZ = (z) => (z < spinL ? -hwZ(z) : F.bot(base(z)) * sw);
  const s = {
    sz, sw, spinR, spinL, hwZ, topZ, botZ,
    sqZ: (z) => F.sq(base(z)),
    hw: (t) => hwZ(t * L), top: (t) => topZ(t * L), bottom: (t) => botZ(t * L),
    yc: (t) => (topZ(t * L) + botZ(t * L)) / 2,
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
  return s;
}

/** Grid surface over z in [z0, z1] and angle in [a0, a1] (functions of fraction allowed). */
function surfacePatch(shape, z0, z1, a0, a1, off, nz = 24, na = 16) {
  const pos = [], idx = [];
  for (let i = 0; i <= nz; i++) {
    const f = i / nz, z = z0 + (z1 - z0) * f;
    const A0 = typeof a0 === 'function' ? a0(f) : a0, A1 = typeof a1 === 'function' ? a1(f) : a1;
    for (let j = 0; j <= na; j++) pos.push(...shape.point(z, A0 + (A1 - A0) * j / na, off));
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < na; j++) {
    const a = i * (na + 1) + j, b = a + 1, c = a + na + 1, d = c + 1;
    idx.push(a, b, c, b, d, c); // outward-facing
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function fuselageGeom(L, shape) {
  const z0 = shape.spinL, NZ = 110, NT = 64;
  return surfacePatch(shape, z0, L, 0, Math.PI * 2, 0, NZ, NT);
}

function rod(p1, p2, r, mat, flat = 1) {
  const a = new THREE.Vector3(...p1), b = new THREE.Vector3(...p2);
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 12);
  if (flat !== 1) g.scale(flat, 1, 1);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  m.castShadow = true;
  return m;
}

const RAMP = [[0, 0x24527a], [0.45, 0x2a9d8f], [0.75, 0xe9c46a], [0.92, 0xf2a93b], [1.0, 0xe63946]];
function ramp(v) {
  v = Math.max(0, Math.min(1.0, v));
  for (let k = 1; k < RAMP.length; k++) {
    if (v <= RAMP[k][0]) {
      const f = (v - RAMP[k - 1][0]) / (RAMP[k][0] - RAMP[k - 1][0]);
      return new THREE.Color(RAMP[k - 1][1]).lerp(new THREE.Color(RAMP[k][1]), f);
    }
  }
  return new THREE.Color(RAMP[RAMP.length - 1][1]);
}
export const LIFT_RAMP = RAMP;

// ------------------------------------------------------------- aircraft
function layout(a, geom) {
  const shape = fuselageShape(a.fusLength, a.fusWidth);
  const high = a.wingMount !== 'low';
  const wingY = high ? shape.topZ(a.xWing) + 0.035 * geom.cr : shape.botZ(a.xWing) + 0.1;
  const zTail = a.xWing + a.hArm;
  const tT = Math.min(0.97, zTail / a.fusLength);
  const tailY = shape.yc(tT) + 0.02;
  const crh = 2 * a.hArea / (a.hSpan * 1.6);
  const cv = 2 * a.vArea / (a.vHeight * 1.55);
  const finTE = Math.max(a.fusLength * 0.995, zTail + 0.75 * crh);
  const finBase = shape.top(Math.min(0.97, (finTE - cv) / a.fusLength)) - 0.03;
  const groundY = shape.botZ(a.xWing) - 0.64 * shape.sw;
  return { shape, wingY, zTail, tailY, crh, cv, finTE, finBase, groundY, geom, H: 1.5 * shape.sw };
}

function bladeGeom(R0, R, chord, thick) {
  const sh = new THREE.Shape();
  const N = 14, pts = [];
  for (let i = 0; i <= N; i++) {
    const r = R0 + (R - R0) * i / N, f = i / N;
    const c = chord * (1 - 0.45 * f) * (f > 0.85 ? Math.sqrt(Math.max(0.05, 1 - Math.pow((f - 0.85) / 0.15, 2))) : 1);
    pts.push([r, c]);
  }
  sh.moveTo(R0, -0.35 * pts[0][1]);
  pts.forEach(([r, c]) => sh.lineTo(r, -0.35 * c));
  for (let i = N; i >= 0; i--) sh.lineTo(pts[i][0], 0.65 * pts[i][1]);
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false });
  g.translate(0, 0, -thick / 2);
  return g; // radial along x, chord along y, thickness along z
}

function buildAircraft(a, res, opts) {
  const grp = new THREE.Group();
  const geom = res.model.geom, Lo = layout(a, geom), S = Lo.shape, sz = S.sz, sw = S.sw;
  const std = (color, rough, metal, extra) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: metal, side: THREE.DoubleSide }, extra || {}));
  const bodyMat = std(0xf4f4f2, 0.36, 0.05, { shadowSide: THREE.BackSide });
  const surfMat = std(0xeeefef, 0.4, 0.08);
  const liftMat = std(0xffffff, 0.5, 0.05, { vertexColors: true });
  const glassMat = std(0x22374a, 0.12, 0.55, { polygonOffset: true, polygonOffsetFactor: -2 });
  const stripeMat = std(opts.paint2 || 0x2b3440, 0.45, 0.2, { polygonOffset: true, polygonOffsetFactor: -2 });
  const accentMat = std(opts.paint || COL.mod, 0.4, 0.1, { polygonOffset: true, polygonOffsetFactor: -2 });
  const darkMat = std(COL.dark, 0.55, 0.35);
  const tyreMat = std(COL.tyre, 0.9, 0.0);
  const add = (m) => { m.castShadow = true; grp.add(m); return m; };

  // fuselage skin
  add(new THREE.Mesh(fuselageGeom(a.fusLength, S), bodyMat));

  // glazing: windscreen, door and rear-side windows, rear (omni-vision) window
  const Z = (z) => z * sz, off = 0.006;
  const G = (z0, z1, a0, a1, mat = glassMat) => add(new THREE.Mesh(surfacePatch(S, Z(z0), Z(z1), a0, a1, off), mat));
  if (a.wingMount !== 'low') {
    G(1.40, 2.02, 0.62, Math.PI - 0.62);
    [1, -1].forEach((sd) => {
      const v = (q) => (typeof q === 'function' ? q : () => q);
      const side = (lo, hi) => (sd > 0 ? [lo, hi] : [(f) => Math.PI - v(hi)(f), (f) => Math.PI - v(lo)(f)]);
      G(2.10, 2.92, ...side(0.16, (f) => 0.95 - 0.25 * Math.pow(1 - f, 3)));
      G(3.00, 3.70, ...side((f) => 0.16 + 0.22 * f, 0.92));
    });
    G(3.86, 4.42, 0.45, Math.PI - 0.45);
  } else {
    // low-wing cabin: one long canopy band
    G(1.40, 3.60, 0.30, Math.PI - 0.30);
  }
  // cheat-line: graphite band with an amber pinstripe, both sides
  [1, -1].forEach((sd) => {
    const r = (lo, hi) => (sd > 0 ? [lo, hi] : [Math.PI - hi, Math.PI - lo]);
    G(0.50, 7.95, ...r(-0.20, -0.05), stripeMat);
    G(0.50, 7.95, ...r(-0.03, 0.0), accentMat);
  });

  // spinner and propeller
  const prop = new THREE.Group();
  const prof = [];
  for (let i = 0; i <= 16; i++) { const f = i / 16; prof.push(new THREE.Vector2(S.spinR * Math.sqrt(Math.max(0, 1 - Math.pow(1 - f, 2))) + 1e-4, f * S.spinL)); }
  const spinner = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), std(0xd9dadc, 0.25, 0.6));
  spinner.geometry.rotateX(Math.PI / 2);
  spinner.castShadow = true; prop.add(spinner);
  const bladeMat = std(0x3a3f46, 0.45, 0.3);
  const tipMat = std(0xe9c46a, 0.5, 0.1);
  [0, Math.PI].forEach((ang) => {
    const hub = new THREE.Group();
    const bl = new THREE.Mesh(bladeGeom(S.spinR * 0.6, a.propDiam / 2, 0.17, 0.03), bladeMat);
    bl.rotation.x = 0.45; // pitch: chord plane turned toward the disc
    const tip = new THREE.Mesh(bladeGeom(a.propDiam / 2 - 0.08, a.propDiam / 2, 0.1, 0.034), tipMat);
    tip.rotation.x = 0.45;
    hub.add(bl, tip); hub.rotation.z = ang; hub.position.z = S.spinL * 0.75;
    bl.castShadow = true; prop.add(hub);
  });
  prop.add(new THREE.Mesh(new THREE.CircleGeometry(a.propDiam / 2, 64),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.03, side: THREE.DoubleSide, depthWrite: false })));
  prop.children[prop.children.length - 1].position.z = S.spinL * 0.75;
  grp.add(prop);
  // cowl air intakes either side of the spinner
  [1, -1].forEach((sd) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), std(0x15181c, 0.8, 0));
    m.scale.set(0.1 * sw, 0.07 * sw, 0.03); m.position.set(sd * 0.21 * sw, 0.02 * sw, Z(0.40)); grp.add(m);
  });

  // wing (its section, linear taper and washout from the inputs) with optional lift colouring
  const NS = 48, wingStations = [], colors = [];
  const llt = res.model.llt;
  const alpha = opts.liftMode === 'alpha' ? opts.liftAlpha : opts.liftMode === 'stall' ? res.model.stall.alpha : llt.alphaForCL(res.cruise.CL);
  const dihedral = (a.dihedralDeg != null ? a.dihedralDeg : (a.wingMount === 'low' ? 5 : 1.7)) * D2R;
  const chordAt = (eta) => geom.cr * (1 - (1 - a.taper) * eta);
  const station = (s) => {
    const eta = Math.abs(2 * s / a.span), c = chordAt(eta);
    return { s, chord: c, zLE: a.xWing - 0.25 * geom.cr, h: Lo.wingY + Math.abs(s) * Math.tan(dihedral), twist: (a.incidenceDeg + a.washoutDeg * eta) * D2R, eta };
  };
  const size = WW.surfacesOf(a), b2 = a.span / 2, wLoop = wingLoop(a, 40), wCut = cutAt(wLoop, 1 - size.ailChord), tone = (e) => ramp(llt.sectionCl(alpha, Math.min(Math.abs(e), 0.98)) / a.clmax);
  const wingAt = (e) => { const st = station(e * b2); st.zLE = a.xWing - 0.25 * st.chord; return st; };     // straight quarter-chord line
  cutLoft(wingAt, wLoop, wCut, size.ailIn, size.ailOut, [12, 9, 3]).forEach((st) => { wingStations.push(st); colors.push(tone(st.eta)); });
  const lift = opts.liftMode !== 'off';
  const wingParts = [add(new THREE.Mesh(liftingSurface(wLoop, wingStations, false, lift ? colors : null), lift ? liftMat : surfMat))];
  // flap hinge lines on the upper surface
  const af = WW.parseNaca(a.naca) || { m: 0, p: 0.4, t: 0.12 }, foil = WW.parseFoil(a.foil);
  const upper = (u) => {
    if (foil) return window.WWAirfoil.surface(foil.k, u, 1);
    const { m, p, t } = af;
    const yc = m === 0 ? 0 : u < p ? m / (p * p) * (2 * p * u - u * u) : m / ((1 - p) * (1 - p)) * ((1 - 2 * p) + 2 * p * u - u * u);
    return yc + 5 * t * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
  };
  const onWing = (s, u) => {
    const st = station(s); const c = st.chord, th = st.twist, zq = a.xWing, uq = (u - 0.25) * c, vv = upper(u) * c + 0.004;
    return new THREE.Vector3(s, st.h - uq * Math.sin(th) + vv * Math.cos(th), zq + uq * Math.cos(th) + vv * Math.sin(th));
  };
  const hingeMat = new THREE.LineBasicMaterial({ color: 0x1b1f24, transparent: true, opacity: 0.55 });
  /**
   * A control surface between two shares of the span that turns about its hinge; turn(rad), trailing edge down (to
   * starboard on the fin) is positive.
   */
  const movers = {};
  const mover = (name, at, e0, e1, cut, o) => {
    const list = []; for (let k = 0; k <= 8; k++) list.push(at(e0 + (e1 - e0) * k / 8));
    const g = liftingSurface(cut.flap, list, o.vertical, o.colors && list.map((st) => tone(st.eta)));
    const hinge = (st) => { const c = st.chord, uq = (cut.xh - 0.25) * c, vv = cut.mid * c, th = st.twist || 0, zq = st.zLE + 0.25 * c; return o.vertical ? new THREE.Vector3(vv, st.h + st.s, zq + uq) : new THREE.Vector3(st.s, st.h - uq * Math.sin(th) + vv * Math.cos(th), zq + uq * Math.cos(th) + vv * Math.sin(th)); };
    const p = hinge(list[0]), axis = hinge(list[8]).sub(p).normalize(); g.translate(-p.x, -p.y, -p.z);
    const m = add(new THREE.Mesh(g, (o.colors ? liftMat : surfMat).clone())); m.position.copy(p); m.userData.turn = (d) => m.quaternion.setFromAxisAngle(axis, o.vertical ? -d : d); movers[name] = m; return m;
  };
  const gap = 0.012 / b2, sRoot = S.hwZ(a.xWing) * 0.92;
  wingParts.push(mover('ailL', wingAt, -size.ailOut + gap, -size.ailIn - gap, wCut, { colors: lift }), mover('ailR', wingAt, size.ailIn + gap, size.ailOut - gap, wCut, { colors: lift }));
  [1, -1].forEach((sd) => {
    const segs = []; for (let k = 0; k <= 12; k++) segs.push(onWing(sd * (sRoot + (size.ailIn * b2 - sRoot) * k / 12), 0.74));
    const l1 = new THREE.Line(new THREE.BufferGeometry().setFromPoints(segs), hingeMat); grp.add(l1); wingParts.push(l1);
  });

  // tailplane (symmetric section, rounded-off tips); the elevator ends where the rounding starts
  const tLoop = nacaLoop('00' + String(Math.round(a.hTc * 100)).padStart(2, '0'), 20), tCut = cutAt(tLoop, 1 - size.elevChord), hst = [];
  const tailAt = (e) => {
    const eta = Math.abs(e), c = Lo.crh * (1 - 0.35 * eta) * (eta > 0.85 ? Math.sqrt(Math.max(0.15, 1 - Math.pow((eta - 0.85) / 0.15, 2))) : 1);
    return { s: e * a.hSpan / 2, chord: c, zLE: Lo.zTail - 0.25 * Lo.crh + 0.3 * Lo.crh * eta * 0.5, h: Lo.tailY, twist: 0 };
  };
  for (let k = -8; k <= 8; k++) hst.push(tailAt(k / 8));
  add(new THREE.Mesh(liftingSurface(tLoop, cutLoft(tailAt, tLoop, tCut, 0, 0.85, [0, 6, 6]), false), surfMat));
  mover('elevL', tailAt, -0.845, -0.02, tCut, {}); mover('elevR', tailAt, 0.02, 0.845, tCut, {});

  // fin (swept leading edge) with dorsal fillet
  const vLoop = nacaLoop('00' + String(Math.round(a.vTc * 100)).padStart(2, '0'), 20), vCut = cutAt(vLoop, 1 - size.rudChord), vst = [], sweep = Math.tan(35 * D2R);
  const finAt = (e) => ({ s: e * a.vHeight, chord: Lo.cv * (1 - 0.45 * e), zLE: Lo.finTE - Lo.cv + e * a.vHeight * sweep, h: Lo.finBase });
  for (let k = 0; k <= 10; k++) vst.push(finAt(k / 10));
  add(new THREE.Mesh(liftingSurface(vCut.box, vst, true), surfMat));
  mover('rud', finAt, 0, 1, vCut, { vertical: true });
  const finLE = Lo.finTE - Lo.cv, zD = finLE - 1.3 * sz;
  const dorsal = new THREE.Shape();
  dorsal.moveTo(zD, S.topZ(zD) - 0.03);
  dorsal.quadraticCurveTo(finLE - 0.1, S.topZ(finLE) + 0.02, finLE + 0.25 * sweep, Lo.finBase + 0.25);
  dorsal.lineTo(finLE + 0.4, Lo.finBase - 0.02);
  dorsal.lineTo(zD, S.topZ(zD) - 0.03);
  const dg = new THREE.ExtrudeGeometry(dorsal, { depth: 0.05, bevelEnabled: false });
  dg.translate(0, 0, -0.025); dg.rotateY(-Math.PI / 2);
  add(new THREE.Mesh(dg, surfMat));
  // tail stripe on the fin (amber band)
  const finBand = [];
  for (let k = 0; k <= 4; k++) {
    const s = a.vHeight * (0.62 + 0.12 * k / 4), c = Lo.cv * (1 - 0.45 * s / a.vHeight);
    finBand.push({ s, chord: c * 1.004, zLE: Lo.finTE - Lo.cv + s * sweep - 0.002, h: Lo.finBase });
  }
  const bandMat = std(opts.paint || COL.mod, 0.4, 0.1), bCut = cutAt(nacaLoop('0010', 16), 1 - size.rudChord), band = (loop) => liftingSurface(loop, finBand, true).scale(1.25, 1, 1), at = movers.rud.position;
  grp.add(new THREE.Mesh(band(bCut.box), bandMat)); movers.rud.add(new THREE.Mesh(band(bCut.flap).translate(-at.x, -at.y, -at.z), bandMat));

  // landing gear: spring-steel mains with wheel fairings, nose oleo
  if (a.gearDA > 0.02) {
    const gy = Lo.groundY, rM = 0.19 * sw, rN = 0.16 * sw;
    const wheel = (x, z, r) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.13, 24), tyreMat);
      w.rotation.z = Math.PI / 2; w.position.set(x, gy + r, z); return add(w);
    };
    const pant = (x, z, r) => {
      const p = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 16), bodyMat);
      p.scale.set(0.12, r * 1.15, r * 2.3); p.position.set(x, gy + r * 1.12, z + r * 0.25); return add(p);
    };
    const zm = a.xWing + 0.5, half = 1.27 * sw;
    [-1, 1].forEach((sd) => {
      wheel(sd * half, zm, rM); pant(sd * half, zm, rM);
      add(rod([sd * S.hwZ(zm) * 0.7, S.botZ(zm) + 0.04, zm - 0.05], [sd * (half - 0.08), gy + rM * 1.4, zm], 0.05, darkMat, 0.35));
    });
    const zn = 0.95 * sz;
    wheel(0, zn, rN); pant(0, zn, rN);
    add(rod([0, S.botZ(zn) + 0.03, zn + 0.08], [0, gy + rN * 1.5, zn], 0.035, darkMat));
  }
  // aerofoil-section wing struts
  if (a.struts && a.wingMount !== 'low') {
    const zs = a.xWing + 0.12;
    [-1, 1].forEach((sd) => wingParts.push(add(rod([sd * S.hwZ(zs) * 0.95, S.botZ(zs) + 0.14, zs],
      [sd * 0.47 * a.span / 2, Lo.wingY + 0.47 * a.span / 2 * Math.tan(dihedral) - 0.01, a.xWing], 0.065, surfMat, 0.35))));
  }
  grp.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  /*
   * Points on the skin for the test lab: s metres along the span (or up the fin), u along the chord, side 1 = upper
   * (starboard on the fin), off metres clear of the surface.
   */
  const symmetric = (tc) => (u) => 5 * tc * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
  const lower = (u) => (foil ? window.WWAirfoil.surface(foil.k, u, -1) : upper(u) - 2 * symmetric(af.t)(u));
  const between = (list, s) => { let i = 0; while (i < list.length - 2 && s > list[i + 1].s) i++; const p = list[i], q = list[i + 1], f = Math.max(0, Math.min(1, (s - p.s) / (q.s - p.s))), m = (k) => p[k] + f * (q[k] - p[k]); return { chord: m('chord'), zLE: m('zLE'), h: m('h') }; };
  const L0 = a.fusLength, skin = {
    wing(s, u, side, off) { const st = station(s), c = st.chord, th = st.twist, uq = (u - 0.25) * c, vv = (side > 0 ? upper(u) : lower(u)) * c + side * off; return new THREE.Vector3(s, st.h - uq * Math.sin(th) + vv * Math.cos(th), a.xWing + uq * Math.cos(th) + vv * Math.sin(th)); },
    /** Point of the plane that cuts the wing at s: u along the chord, v above the chord line, both in chords. */
    plane(s, u, v) { const st = station(s), c = st.chord, th = st.twist, uq = (u - 0.25) * c, vv = v * c; return new THREE.Vector3(s, st.h - uq * Math.sin(th) + vv * Math.cos(th), a.xWing + uq * Math.cos(th) + vv * Math.sin(th)); },
    /** Fuselage: t from the tip of the nose (0) to the tail (1), angle a round it (pi / 2 on top). */
    hull(t, a, off) { return new THREE.Vector3(...S.point(t * L0, a, off)); },
    tail(s, u, side, off) { const st = between(hst, s); return new THREE.Vector3(s, st.h + side * (symmetric(a.hTc)(u) * st.chord + off), st.zLE + u * st.chord); },
    fin(s, u, side, off) { const st = between(vst, s); return new THREE.Vector3(side * (symmetric(a.vTc)(u) * st.chord + off), Lo.finBase + s, st.zLE + u * st.chord); },
  };
  return { grp, Lo, prop, wingParts, skin, movers, size };
}

/** Dashed outline of the baseline aircraft (planform, tail, fin, fuselage plan and side). */
function buildGhost(a, res) {
  const geom = res.model.geom, Lo = layout(a, geom);
  const mat = new THREE.LineDashedMaterial({ color: COL.base, dashSize: 0.18, gapSize: 0.1, transparent: true, opacity: 0.9, depthTest: false });
  const grp = new THREE.Group();
  const line = (pts, closed) => {
    const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p)));
    const l = closed ? new THREE.LineLoop(g, mat) : new THREE.Line(g, mat);
    l.computeLineDistances(); l.renderOrder = 5; grp.add(l);
  };
  const b2 = a.span / 2, dihed = (a.wingMount === 'low' ? 5 : 1.7) * D2R;
  const wy = (s) => Lo.wingY + Math.abs(s) * Math.tan(dihed);
  line([[-b2, wy(b2), a.xWing - 0.25 * geom.ct], [0, wy(0), a.xWing - 0.25 * geom.cr], [b2, wy(b2), a.xWing - 0.25 * geom.ct],
    [b2, wy(b2), a.xWing + 0.75 * geom.ct], [0, wy(0), a.xWing + 0.75 * geom.cr], [-b2, wy(b2), a.xWing + 0.75 * geom.ct]], true);
  const h2 = a.hSpan / 2, cr = Lo.crh, ct = 0.6 * cr, zt = Lo.zTail;
  line([[-h2, Lo.tailY, zt - 0.25 * ct], [0, Lo.tailY, zt - 0.25 * cr], [h2, Lo.tailY, zt - 0.25 * ct],
    [h2, Lo.tailY, zt + 0.75 * ct], [0, Lo.tailY, zt + 0.75 * cr], [-h2, Lo.tailY, zt + 0.75 * ct]], true);
  const sw = Math.tan(35 * D2R);
  line([[0, Lo.finBase, Lo.finTE - Lo.cv], [0, Lo.finBase + a.vHeight, Lo.finTE - Lo.cv + a.vHeight * sw],
    [0, Lo.finBase + a.vHeight, Lo.finTE - Lo.cv + a.vHeight * sw + 0.55 * Lo.cv], [0, Lo.finBase, Lo.finTE]], true);
  const plan = [], side = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, z = t * a.fusLength;
    plan.push([Lo.shape.hw(t), Lo.shape.yc(t), z]);
    side.push([0, Lo.shape.top(t), z]);
  }
  for (let i = 40; i >= 0; i--) {
    const t = i / 40, z = t * a.fusLength;
    plan.push([-Lo.shape.hw(t), Lo.shape.yc(t), z]);
    side.push([0, Lo.shape.bottom(t), z]);
  }
  line(side, true);
  return grp;
}

function checkerSphere(r) {
  const g = new THREE.Group();
  const mats = [new THREE.MeshBasicMaterial({ color: 0x111111, depthTest: false }), new THREE.MeshBasicMaterial({ color: COL.cg, depthTest: false })];
  for (let q = 0; q < 4; q++) {
    for (let h = 0; h < 2; h++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 8, q * Math.PI / 2, Math.PI / 2, h * Math.PI / 2, Math.PI / 2), mats[(q + h) % 2]);
      m.renderOrder = 10; g.add(m);
    }
  }
  return g;
}

// ---------------------------------------------------------------- scene
export function createScene(container, labelLayer) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 4; controls.maxDistance = 80;

  scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x2b2620, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.0);
  sun.position.set(-8, 14, -6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 });
  scene.add(sun); scene.add(sun.target);
  const rim = new THREE.DirectionalLight(0x9fd3d3, 0.6);
  rim.position.set(10, 4, 12); scene.add(rim);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.38 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const grid = new THREE.GridHelper(80, 80, 0x3a414b, 0x252a31);
  scene.add(grid);

  // hooks for the hangar (hangar.js): stage = false hides the bench floor, flight moves the aircraft through a world
  const frameHooks = [], afterHooks = [];
  let stage = true, flight = null, propRate = 0.35, paused = false;
  let craft = null, ghost = null, markers = null, current = null, rig = null, pose = null, cgPt = new THREE.Vector3();
  const opts = { liftMode: 'cruise', ghost: true, markers: true };
  const labels = {};
  function label(key, cls) {
    if (!labels[key]) {
      const d = document.createElement('div');
      d.className = 'tag ' + cls; labelLayer.appendChild(d);
      labels[key] = { el: d, pos: new THREE.Vector3() };
    }
    return labels[key];
  }

  function dispose(obj) {
    if (!obj) return;
    scene.remove(obj);
    obj.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
  }

  let fitted = false, lastKey = '';
  function update(a, res, b, rb, presetKey) {
    current = { a, res, b, rb };
    dispose(rig); dispose(ghost); dispose(markers);
    craft = buildAircraft(a, res, opts);
    // the aircraft hangs in a rig centred on the take-off CG, so mode animation rotates about the CG
    rig = new THREE.Group(); rig.rotation.order = 'YXZ';
    cgPt.set(0, craft.Lo.shape.yc(Math.min(0.9, res.model.wb.to.x / a.fusLength)), res.model.wb.to.x);
    rig.position.copy(cgPt); craft.grp.position.copy(cgPt).negate(); rig.add(craft.grp);
    scene.add(rig);
    const gy = craft.Lo.groundY;
    ground.position.y = gy; grid.position.y = gy + 0.002;
    ghost = buildGhost(b, rb); ghost.visible = opts.ghost; scene.add(ghost);

    markers = new THREE.Group();
    const cgY = craft.Lo.shape.yc(Math.min(0.9, res.model.wb.to.x / a.fusLength));
    const cg = checkerSphere(0.13); cg.position.set(0, cgY, res.model.wb.to.x); markers.add(cg);
    const np = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.26, 20), new THREE.MeshBasicMaterial({ color: COL.np, depthTest: false }));
    np.rotation.x = Math.PI; np.position.set(0, cgY + 0.05, res.model.stab.xNp); np.renderOrder = 10; markers.add(np);
    const dropMat = new THREE.LineDashedMaterial({ color: 0x9aa3ad, dashSize: 0.08, gapSize: 0.06, depthTest: false, transparent: true, opacity: 0.8 });
    [res.model.wb.to.x, res.model.stab.xNp].forEach((z) => {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, cgY, z), new THREE.Vector3(0, gy, z)]), dropMat);
      l.computeLineDistances(); l.renderOrder = 9; markers.add(l);
    });
    markers.visible = opts.markers;
    scene.add(markers);

    label('cg', 'tag-cg').pos.set(0, gy, res.model.wb.to.x);
    label('cg', 'tag-cg').el.textContent = `CG ${res.model.wb.to.x.toFixed(2)} m`;
    label('np', 'tag-np').pos.set(0, gy, res.model.stab.xNp);
    label('np', 'tag-np').el.textContent = `NP ${res.model.stab.xNp.toFixed(2)} m`;
    label('span', 'tag-dim').pos.set(a.span / 2, craft.Lo.wingY + 0.25, a.xWing);
    label('span', 'tag-dim').el.textContent = `b ${a.span.toFixed(2)} m`;

    applyPose();
    const key = presetKey;
    if (stage && (!fitted || key !== lastKey)) { fit(); fitted = true; lastKey = key; }
  }

  const VIEWS = {
    iso: new THREE.Vector3(-1.0, 0.62, -1.05),
    top: new THREE.Vector3(0, 1, 0.0001),
    side: new THREE.Vector3(-1, 0.06, 0),
    front: new THREE.Vector3(0, 0.12, -1),
  };
  let anim = null;
  function frameFor(dir) {
    const a = current.a;
    const size = Math.max(a.span, a.fusLength, a.xWing + a.hArm + 1);
    const target = new THREE.Vector3(0, 0.1, (a.xWing + a.hArm) * 0.5);
    const dist = size * 1.5 * Math.max(1, 0.95 / camera.aspect);
    return { target, pos: target.clone().add(dir.clone().normalize().multiplyScalar(dist)) };
  }
  function fit() { const f = frameFor(VIEWS.iso); camera.position.copy(f.pos); controls.target.copy(f.target); controls.update(); }
  function setView(name) {
    if (!current) return;
    const f = frameFor(VIEWS[name] || VIEWS.iso);
    anim = { t0: performance.now(), p0: camera.position.clone(), q0: controls.target.clone(), p1: f.pos, q1: f.target };
  }
  function setOption(k, v) {
    opts[k] = v;
    if (k === 'ghost' && ghost) ghost.visible = v;
    if (k === 'markers') applyPose();
    if (k === 'liftMode' && current) update(current.a, current.res, current.b, current.rb, lastKey);
  }

  /*
   * Mode animation pose: angles in rad (theta nose-up, phi right-wing-down, psi nose-right) and
   * displacements in m (fwd, right, up), already scaled by the caller. Scene axes: nose toward -z,
   * right wing toward +x, up +y. null returns the aircraft to its trim attitude on the ground.
   */
  function setPose(p) { pose = p; applyPose(); }
  function applyPose() {
    if (!rig || !craft) return;
    ground.visible = stage; grid.visible = stage;
    if (!stage) {
      const f = flight || pose || {};
      rig.rotation.set(f.theta || 0, -(f.psi || 0), -(f.phi || 0));
      rig.position.set(cgPt.x + (f.right || 0), cgPt.y + (f.up || 0), cgPt.z - (f.fwd || 0));
      if (markers) markers.visible = opts.markers && !flight && !pose;
      if (ghost) ghost.visible = opts.ghost && !flight && !pose;
      labelsOn(!pose);
      return;
    }
    if (ghost) ghost.visible = opts.ghost;
    const p = pose, gy = craft.Lo.groundY, lift = p ? 0.32 * current.a.span : 0;
    rig.rotation.set(p ? p.theta : 0, p ? -p.psi : 0, p ? -p.phi : 0);
    rig.position.set(cgPt.x + (p ? p.right : 0), cgPt.y + (p ? p.up : 0), cgPt.z - (p ? p.fwd : 0));
    ground.position.y = gy - lift; grid.position.y = gy - lift + 0.002;
    if (markers) markers.visible = opts.markers && !p;
    labelsOn(!p);
  }
  function labelsOn(on) { ['cg', 'np'].forEach((n) => labels[n] && (labels[n].el.style.display = opts.markers && on ? '' : 'none')); if (labels.span) labels.span.el.style.display = on ? '' : 'none'; }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const v = new THREE.Vector3();
  function tick(now) {
    if (anim) {
      const t = Math.min(1, (now - anim.t0) / 600), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      camera.position.lerpVectors(anim.p0, anim.p1, e);
      controls.target.lerpVectors(anim.q0, anim.q1, e);
      if (t >= 1) anim = null;
    }
    if (controls.enabled) controls.update();
    if (craft && !reduce) craft.prop.rotation.z += propRate;
    if (craft) craft.prop.children[craft.prop.children.length - 1].visible = propRate > 0;   // the disc only when it turns
    frameHooks.forEach((f) => f(now));
    if (!paused) renderer.render(scene, camera);
    const w = container.clientWidth, h = container.clientHeight;
    for (const k in labels) {
      const L = labels[k];
      v.copy(L.pos).project(camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      L.el.style.visibility = vis ? 'visible' : 'hidden';
      L.el.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v.y) / 2 * h).toFixed(1)}px)`;
    }
    afterHooks.forEach((f) => f());
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  return {
    update, setView, setOption, setPose, renderer, scene, camera, controls, sun, fit,
    onFrame(f) { frameHooks.push(f); },
    /** After the picture of a frame is drawn. */
    onDrawn(f) { afterHooks.push(f); },
    /** Bench floor on (true) or off, when another world is drawn around the aircraft. */
    setStage(on) { stage = on; if (on) flight = null; applyPose(); if (on && current) fit(); },
    /** Place the aircraft in a world: metres fwd, up, right; radians theta, phi, psi. null = parked. */
    setFlight(f) { flight = f; applyPose(); },
    setPropRate(r) { propRate = r; },
    /** Stop drawing while something covers the whole view. */
    setPaused(on) { paused = on; },
    get craft() { return craft; }, get rig() { return rig; }, get cg() { return cgPt; },
  };
}

/*
 * The aircraft in 3D, built from the design inputs. The hangar, the test lab and the engineering bench (scene3d.js) and the
 * flight simulator (fly/js/craft.js) all draw a design with this file, so it looks the same everywhere.
 * Axes: x = spanwise (starboard +), y = up, z = aft distance from the nose (m).
 * Each page brings its own three.js under the name 'three', and physics.js, fuselage.js and airfoil.js must be loaded first.
 */
import * as THREE from 'three';
import { paintJob, theme, tipColour, draw, FINISHES } from './livery.js?v=20261231a';
import { propBlur } from './propblur.js?v=20261231a';

const WW = window.WW;
export const COL = {
  body: 0xd5d8dc, surf: 0xe6e7e9, dark: 0x2a2e35, tyre: 0x1b1d21,
  mod: 0xff7a3d, base: 0x8fb4d6, np: 0x8fb4d6, cg: 0xf2f0ea,
};
export const D2R = Math.PI / 180;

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
  return half.slice(1).reverse().map(([e, l]) => [-e, l]).concat(half).map(([e, l]) => Object.assign(at(e), { loop: l, e }));
}

/**
 * Lofted lifting surface through stations; vertical=true builds a fin. A station may bring its own outline (st.loop) and its
 * share of the span (st.e), which places the paint: the picture holds the upper side above and the lower side below.
 */
function liftingSurface(loop, stations, vertical, colors) {
  const P = loop.length, R = P + 1, pos = [], col = [], uv = [], idx = [];      // the first point of an outline comes twice, so that the paint ends at the trailing edge
  stations.forEach((st, i) => {
    const c = st.chord, th = st.twist || 0, zq = st.zLE + 0.25 * c, list = st.loop || loop;
    const ccol = colors ? colors[i] : null;
    for (let j = 0; j < R; j++) {
      const [u, v] = list[j % P], uq = (u - 0.25) * c, vv = v * c;
      if (vertical) pos.push(vv, st.h + st.s, zq + uq);
      else pos.push(st.s, st.h - uq * Math.sin(th) + vv * Math.cos(th), zq + uq * Math.cos(th) + vv * Math.sin(th));
      uv.push(Math.abs(st.e || 0), 0.5 + (j <= P / 2 ? 0.5 : -0.5) * u);
      if (ccol) col.push(ccol.r, ccol.g, ccol.b);
    }
  });
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < P; j++) {
      const a = i * R + j, b = a + 1, c = a + R, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  // end caps
  [0, stations.length - 1].forEach((i) => {
    let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < P; j++) { cx += pos[3 * (i * R + j)]; cy += pos[3 * (i * R + j) + 1]; cz += pos[3 * (i * R + j) + 2]; }
    const ci = pos.length / 3;
    pos.push(cx / P, cy / P, cz / P); uv.push(Math.abs(stations[i].e || 0), 0.5);
    if (colors) { const cc = colors[i]; col.push(cc.r, cc.g, cc.b); }
    for (let j = 0; j < P; j++) idx.push(ci, i * R + j, i * R + j + 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Shape of the fuselage and places of the parts: the same for the picture, for the structure and for the flight model. */
export const layout = window.WWFuselage.layout;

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

/** Skin of the fuselage from z0 to z1, joined at the belly, with the places of its points in the picture of the paint. */
function hullPatch(shape, z0, z1, nz, na) {
  const g = surfacePatch(shape, z0, z1, -Math.PI / 2, 1.5 * Math.PI, 0, nz, na), P = g.attributes.position.array, uv = [], n = na + 1, half = na / 2;
  for (let i = 0; i <= nz; i++) {
    const way = [0], o = 3 * i * n; for (let j = 1; j <= half; j++) { const k = o + 3 * j; way.push(way[j - 1] + Math.hypot(P[k] - P[k - 3], P[k + 1] - P[k - 2])); }      // way round the skin from the belly to the crown
    for (let j = 0; j < n; j++) uv.push(shape.share(P[o + 2]), way[half - Math.abs(j - half)] / way[half]);
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g;
}

/** The nose up to the windscreen, all a pilot sees of the fuselage. */
export const cowling = (Lo) => hullPatch(Lo.shape, Lo.shape.spinL, Lo.shape.at(1.4), 30, 64);

const fuselageGeom = (shape) => hullPatch(shape, shape.spinL, shape.L, 110, 64);

/**
 * Fairing between wing and body, both sides in one skin: from the side of the body in a round corner on to the wing. In front of
 * a high wing and behind it the fairing runs down into the roof; at a low wing it fades out. rise: tangent of the dihedral.
 */
function wingRoot(Lo, rise) {
  const S = Lo.shape, W = Lo.root, sw = S.sw, c = W.TE - W.LE, M = 14, pos = [], uv = [], idx = [], ease = (t) => t * t * (3 - 2 * t);
  let z0 = W.LE + 0.02 * c, z1 = Math.min(W.TE, S.L - 0.05); if (W.high) { z0 = Math.max(z0, S.at(2.05)); while (z1 > z0 + 0.3 && S.topZ(z1) < W.skin(z1) - 0.3 * sw) z1 -= 0.02; } else z0 = Math.max(z0, S.spinL + 0.05);
  const glass = S.at(2.02), gap = (z) => Math.max(0, W.skin(z) - S.topZ(z)), fore = W.high ? Math.max(0.03, Math.min(0.5, 0.12 + 2 * gap(z0), z0 - glass)) : 0, aft = Math.min(W.high ? 0.25 + 4 * gap(z1) : 0.2 * c, S.L - 0.03 - z1), zs = []; for (let i = 0; i <= 8; i++) if (fore) zs.push(z0 - fore * (1 - i / 8)); for (let i = fore ? 1 : 0; i <= 30; i++) zs.push(z0 + (z1 - z0) * i / 30); for (let i = 1; i <= 10; i++) zs.push(z1 + aft * i / 10);
  zs.forEach((z) => {
    // out: 0 along the wing, 1 where the fairing has gone over into the skin of the body; full: its width, small at both ends of the wing
    const out = ease(z < z0 ? (z0 - z) / fore : z > z1 ? (z - z1) / aft : 0), zw = Math.max(z0, Math.min(z1, z)), round = (d) => Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, d)) ** 2)), full = round((zw - z0) / (0.3 * c)) * (0.45 + 0.55 * round((z1 - zw) / (0.3 * c)));
    const y = W.skin(zw) + Math.min(0.012, 0.3 * W.thick(zw)) * (W.high ? 1 : -1), tp = S.topZ(z), bt = S.botZ(z), h = tp - bt, r = 0.13 * sw * full + 0.004, H = (W.high ? 0.055 : 0.09) * sw * full + 0.004;      // its edge lies just inside the wing
    const a = S.angle(z, W.high ? Math.min(y - H, tp - 0.13 * h) : Math.max(y + H, bt + 0.06 * h)), P = S.point(z, a, -0.004), xo = P[0] + r, yo = y + xo * rise, from = W.high ? Math.PI / 2 : S.angle(z, Math.max(y - 0.03, bt + 0.01 * h)), half = [[0, y], [xo, yo]];      // the edge comes twice, so that the light breaks there
    for (let k = 0; k <= M; k++) { const t = k / M; half.push([(1 - t) ** 2 * xo + (2 * t * (1 - t) + t * t) * P[0], (1 - t) ** 2 * yo + 2 * t * (1 - t) * (y + P[0] * rise) + t * t * P[1]]); }
    if (out) half.forEach((p, k) => { if (!k && !W.high) { p[1] += out * (Math.max(y, bt + 0.05 * h) - y); return; } const q = S.point(z, from + (a - from) * Math.max(1, k - 1) / (M + 1), -0.012); p[0] += out * (q[0] - p[0]); p[1] += out * (q[1] - p[1]); });
    const v0 = 0.5 + a / Math.PI, v1 = W.high ? 1 : 0.1; [...half].reverse().map(([x, v], i) => [-x, v, i / M]).concat(half.slice(1).map(([x, v], i) => [x, v, 1 - i / M])).forEach(([x, v, k]) => { pos.push(x, v, z); uv.push(S.share(z), v0 + (v1 - v0) * Math.min(1, k) * 0.35); });
  });
  const n = 2 * M + 5; for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < n - 1; j++) { const p = i * n + j, q = p + n; idx.push(p, p + 1, q, p + 1, q + 1, q); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); g.userData.aft = z1 + aft; return g;
}

let wrap = null;
/** The pictures of a paint job for an aircraft of this size. They are kept until another paint or a clearly different size is asked for. */
function pictures(job, size, quick) {
  const step = (v) => Math.exp(Math.round(Math.log(v) / 0.05) * 0.05), dims = Object.entries(size).map(([k, [w, h]]) => [k, step(w), step(h)]), fine = quick ? 0.5 : window.matchMedia('(pointer: coarse)').matches ? 1 : 2, key = JSON.stringify([job.theme, job.colors, job.tip, dims, fine]);
  if (wrap && wrap.key === key) return wrap.maps;
  if (wrap) Object.values(wrap.maps).forEach((t) => t.dispose());
  const maps = {}, low = Math.min(1, fine);
  for (const [part, w, h] of dims) {
    const body = part === 'body', c = document.createElement('canvas'); c.width = (part === 'body' || part === 'wing' ? 2048 : 512) * fine; c.height = part === 'body' || part === 'wing' ? 1024 * low : 512 * low;
    const g = c.getContext('2d'), sx = c.width / w, sy = (body ? 1 : 0.5) * c.height / h;
    if (body) { g.scale(sx, sy); draw(g, job, part, w, h); } else for (const side of [-1, 1]) { g.setTransform(sx, 0, 0, side * sy, 0, c.height / 2); draw(g, job, part === 'wing' && side > 0 ? 'under' : part, w, h); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; maps[part] = t;
  }
  wrap = { key, maps }; return maps;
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

/**
 * a: the design inputs. res.model: geom (cr, ct: wing chords), wb.to.x (centre of gravity) and, to colour the lift, llt and stall.
 * opts: paint (a paint job, see livery.js), quick (coarse pictures, while a colour is being chosen), liftMode ('off' shows the paint), halves (the wing in two groups, one a
 * side, that can bend and break off).
 */
export function buildAircraft(a, res, opts) {
  const grp = new THREE.Group();
  const geom = res.model.geom, Lo = layout(a, geom, res.model.wb.to.x), S = Lo.shape, sz = S.sz, sw = S.sw;
  const dihedral = (a.dihedralDeg != null ? a.dihedralDeg : (a.wingMount === 'low' ? 5 : 1.7)) * D2R;
  const std = (color, rough, metal, extra) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: metal, side: THREE.DoubleSide }, extra || {}));
  const job = paintJob(opts.paint), [, rough, metal] = FINISHES[job.finish], plain = theme(job).metalSpinner, b2 = a.span / 2, meanC = geom.cr * (1 + a.taper) / 2;
  const maps = pictures(job, { body: [S.L, 2.4 * sw], wing: [b2, meanC], tail: [a.hSpan / 2, 0.8 * Lo.crh], fin: [a.vHeight, 0.78 * Lo.cv] }, opts.quick);
  const paint = (extra) => { const m = std(0xffffff, rough, metal, extra); m.userData.paint = true; return m; }, bodyMat = paint({ map: maps.body, shadowSide: THREE.BackSide }), skinMat = paint({ map: maps.wing }), tailMat = paint({ map: maps.tail }), finMat = paint({ map: maps.fin });
  const baseMat = paint({ color: job.colors[0] }), tipMat = paint({ color: tipColour(job) });
  const liftMat = std(0xffffff, 0.5, 0.05, { vertexColors: true });
  const glassMat = std(0x22374a, 0.12, 0.55, { polygonOffset: true, polygonOffsetFactor: -2 });
  const darkMat = std(COL.dark, 0.55, 0.35);
  const tyreMat = std(COL.tyre, 0.9, 0.0);
  const add = (m) => { m.castShadow = true; grp.add(m); return m; };

  // fuselage skin
  const zone = { hull: [add(new THREE.Mesh(fuselageGeom(S), bodyMat)), add(new THREE.Mesh(wingRoot(Lo, Math.tan(dihedral)), bodyMat))] }, since = (n) => grp.children.slice(n); let mark = grp.children.length;      // parts by place, for the test lab

  zone.hull[1].castShadow = false;      // lies in the skin of wing and body

  // glazing: windscreen, door and rear-side windows, rear (omni-vision) window
  const Z = S.at, off = 0.006;
  const G = (z0, z1, a0, a1, mat = glassMat) => add(new THREE.Mesh(surfacePatch(S, Z(z0), Z(z1), a0, a1, off), mat));
  if (a.wingMount !== 'low') {
    G(1.40, 2.02, 0.62, Math.PI - 0.62);
    [1, -1].forEach((sd) => {
      const v = (q) => (typeof q === 'function' ? q : () => q);
      const side = (lo, hi) => (sd > 0 ? [lo, hi] : [(f) => Math.PI - v(hi)(f), (f) => Math.PI - v(lo)(f)]);
      // a long cabin gets more windows, not longer ones
      const row = (b0, b1, lo, hi) => { const z0 = Z(b0), z1 = Z(b1), n = Math.max(1, Math.round((z1 - z0) / (0.95 * Math.max(0.8, sz)))), w = (z1 - z0 + 0.08 * sz) / n; for (let k = 0; k < n; k++) { const f0 = k * w / (z1 - z0), f1 = Math.min(1, f0 + (w - 0.08 * sz) / (z1 - z0)), of = (q) => (f) => v(q)(f0 + (f1 - f0) * f); add(new THREE.Mesh(surfacePatch(S, z0 + f0 * (z1 - z0), z0 + f1 * (z1 - z0), ...side(of(lo), of(hi)), off), glassMat)); } };
      row(2.10, 2.92, 0.16, (f) => 0.95 - 0.25 * Math.pow(1 - f, 3));
      row(3.00, 3.70, (f) => 0.16 + 0.22 * f, 0.92);
    });
    const zr = Math.max(Z(3.86), zone.hull[1].geometry.userData.aft - 0.02); if (Z(4.42) - zr > 0.12) add(new THREE.Mesh(surfacePatch(S, zr, Z(4.42), 0.45, Math.PI - 0.45, off), glassMat));       // starts behind the wing root
  } else {
    // low-wing cabin: one long canopy band
    G(1.40, 3.60, 0.30, Math.PI - 0.30);
  }
  zone.trim = since(mark); mark = grp.children.length;
  // spinner and propeller
  const prop = new THREE.Group();
  const prof = [];
  for (let i = 0; i <= 16; i++) { const f = i / 16; prof.push(new THREE.Vector2(S.spinR * Math.sqrt(Math.max(0, 1 - Math.pow(1 - f, 2))) + 1e-4, f * S.spinL)); }
  const spinner = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), plain ? std(0xd9dadc, 0.25, 0.6) : tipMat);
  spinner.geometry.rotateX(Math.PI / 2);
  spinner.castShadow = true; prop.add(spinner);
  const bladeMat = std(0x3a3f46, 0.45, 0.3);
  const bladeTipMat = std(0xe9c46a, 0.5, 0.1);
  [0, Math.PI].forEach((ang) => {
    const hub = new THREE.Group();
    const bl = new THREE.Mesh(bladeGeom(S.spinR * 0.6, a.propDiam / 2, 0.17, 0.03), bladeMat);
    bl.rotation.x = 0.45; // pitch: chord plane turned toward the disc
    const tip = new THREE.Mesh(bladeGeom(a.propDiam / 2 - 0.08, a.propDiam / 2, 0.1, 0.034), bladeTipMat);
    tip.rotation.x = 0.45;
    hub.add(bl, tip); hub.rotation.z = ang; hub.position.z = S.spinL * 0.75;
    bl.castShadow = true; prop.add(hub);
  });
  const disc = propBlur(a.propDiam / 2); disc.position.z = S.spinL * 0.75; prop.add(disc); let creep = 0;
  /** Turns the propeller by d rad. seen: 0 while the eye still sees each blade, 1 when only the blur is left. */
  prop.userData.spin = (d, seen) => { prop.rotation.z += d; creep -= Math.sign(d) * Math.min(0.045, Math.abs(d)); disc.rotation.z = creep - prop.rotation.z; disc.visible = seen > 0; disc.material.opacity = seen; prop.children[1].visible = prop.children[2].visible = seen < 0.7; };
  grp.add(prop);
  // cowl air intakes either side of the spinner
  [1, -1].forEach((sd) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), std(0x15181c, 0.8, 0));
    m.scale.set(0.1 * sw, 0.07 * sw, 0.03); m.position.set(sd * 0.21 * sw, 0.02 * sw, Z(0.40)); grp.add(m);
  });

  zone.nose = since(mark);
  // wing (its section, linear taper and washout from the inputs) with optional lift colouring
  const NS = 48, wingStations = [], colors = [];
  const llt = res.model.llt;
  const lift = opts.liftMode !== 'off';
  const alpha = !lift ? 0 : opts.liftMode === 'alpha' ? opts.liftAlpha : opts.liftMode === 'stall' ? res.model.stall.alpha : llt.alphaForCL(res.cruise.CL);
  const chordAt = (eta) => geom.cr * (1 - (1 - a.taper) * eta);
  const station = (s) => {
    const eta = Math.abs(2 * s / a.span), c = chordAt(eta);
    return { s, chord: c, zLE: a.xWing - 0.25 * geom.cr, h: Lo.wingY + Math.abs(s) * Math.tan(dihedral), twist: (a.incidenceDeg + a.washoutDeg * eta) * D2R, eta };
  };
  const size = WW.surfacesOf(a), wLoop = wingLoop(a, 40), wCut = cutAt(wLoop, 1 - size.ailChord), tone = (e) => (lift ? ramp(llt.sectionCl(alpha, Math.min(Math.abs(e), 0.98)) / a.clmax) : null);
  const wingAt = (e) => { const st = station(e * b2); st.zLE = a.xWing - 0.25 * st.chord; return st; };     // straight quarter-chord line
  const wingLoft = cutLoft(wingAt, wLoop, wCut, size.ailIn, size.ailOut, [12, 9, 3]);
  wingLoft.forEach((st) => { wingStations.push(st); colors.push(tone(st.eta)); });
  const skinOf = (from, to) => add(new THREE.Mesh(liftingSurface(wLoop, wingStations.slice(from, to), false, lift && colors.slice(from, to)), lift ? liftMat : skinMat));
  const mid = (wingStations.length - 1) / 2, wingParts = opts.halves ? [skinOf(0, mid + 1), skinOf(mid)] : [skinOf(0)];
  const wings = opts.halves ? { '-1': [wingParts[0]], 1: [wingParts[1]] } : null;             // the parts of each half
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
   * port on the fin) is positive.
   */
  const movers = {};
  const mover = (name, at, e0, e1, cut, o) => {
    const list = []; for (let k = 0; k <= 8; k++) { const e = e0 + (e1 - e0) * k / 8; list.push(Object.assign(at(e), { e })); }
    const end = list[8];
    const g = liftingSurface(cut.flap, list, o.vertical, o.colors && list.map((st) => tone(st.e)));
    const hinge = (st) => { const c = st.chord, uq = (cut.xh - 0.25) * c, vv = cut.mid * c, th = st.twist || 0, zq = st.zLE + 0.25 * c; return o.vertical ? new THREE.Vector3(vv, st.h + st.s, zq + uq) : new THREE.Vector3(st.s, st.h - uq * Math.sin(th) + vv * Math.cos(th), zq + uq * Math.cos(th) + vv * Math.sin(th)); };
    const p = hinge(list[0]), axis = hinge(end).sub(p).normalize(); g.translate(-p.x, -p.y, -p.z);
    const m = add(new THREE.Mesh(g, (o.colors ? liftMat : o.skin).clone())); m.position.copy(p); m.userData.turn = (d) => m.quaternion.setFromAxisAngle(axis, o.vertical ? -d : d); movers[name] = m; return m;
  };
  const gap = 0.012 / b2, sRoot = S.hwZ(a.xWing) * 0.92;
  wingParts.push(mover('ailL', wingAt, -size.ailOut + gap, -size.ailIn - gap, wCut, lift ? { colors: true } : { skin: skinMat }), mover('ailR', wingAt, size.ailIn + gap, size.ailOut - gap, wCut, lift ? { colors: true } : { skin: skinMat }));
  if (wings) { wings[-1].push(movers.ailL); wings[1].push(movers.ailR); }
  [1, -1].forEach((sd) => {
    const segs = []; for (let k = 0; k <= 12; k++) segs.push(onWing(sd * (sRoot + (size.ailIn * b2 - sRoot) * k / 12), 0.74));
    const l1 = new THREE.Line(new THREE.BufferGeometry().setFromPoints(segs), hingeMat); grp.add(l1); wingParts.push(l1); if (wings) wings[sd].push(l1);
  });

  mark = grp.children.length;
  // tailplane (symmetric section, rounded-off tips); the elevator ends where the rounding starts
  const tLoop = nacaLoop('00' + String(Math.round(a.hTc * 100)).padStart(2, '0'), 20), tCut = cutAt(tLoop, 1 - size.elevChord), hst = [];
  const tailAt = (e) => {
    const eta = Math.abs(e), c = Lo.crh * (1 - 0.35 * eta) * (eta > 0.85 ? Math.sqrt(Math.max(0.15, 1 - Math.pow((eta - 0.85) / 0.15, 2))) : 1);
    return { s: e * a.hSpan / 2, chord: c, zLE: Lo.zTail - 0.25 * Lo.crh + 0.3 * Lo.crh * eta * 0.5, h: Lo.tailY, twist: 0 };
  };
  for (let k = -8; k <= 8; k++) hst.push(tailAt(k / 8));
  const tailLoft = cutLoft(tailAt, tLoop, tCut, 0, 0.85, [0, 6, 6]);
  add(new THREE.Mesh(liftingSurface(tLoop, tailLoft), tailMat));
  mover('elevL', tailAt, -0.845, -0.02, tCut, { skin: tailMat }); mover('elevR', tailAt, 0.02, 0.845, tCut, { skin: tailMat });

  // fin (swept leading edge) with dorsal fillet
  const vLoop = nacaLoop('00' + String(Math.round(a.vTc * 100)).padStart(2, '0'), 20), vCut = cutAt(vLoop, 1 - size.rudChord), vst = [], sweep = Math.tan(35 * D2R);
  const finAt = (e) => ({ s: e * a.vHeight, chord: Lo.cv * (1 - 0.45 * e), zLE: Lo.finTE - Lo.cv + e * a.vHeight * sweep, h: Lo.finBase });
  // the back of the body falls away under the fin: fin and rudder go down into it, so that no gap stays open
  const deep = -Math.max(0, Lo.finBase - S.topZ(Math.min(Lo.finTE, 0.99 * S.L)) + 0.02) / a.vHeight; vst.push(Object.assign(finAt(deep), { e: 0 }));
  for (let k = 0; k <= 10; k++) vst.push(Object.assign(finAt(k / 10), { e: k / 10 }));
  add(new THREE.Mesh(liftingSurface(vCut.box, vst, true), finMat));
  mover('rud', finAt, deep, 1, vCut, { vertical: true, skin: finMat });
  const finLE = Lo.finTE - Lo.cv, zD = finLE - 1.3 * sz;
  const dorsal = new THREE.Shape();
  dorsal.moveTo(zD, S.topZ(zD) - 0.03);
  dorsal.quadraticCurveTo(finLE - 0.1, S.topZ(finLE) + 0.02, finLE + 0.25 * sweep, Lo.finBase + 0.25);
  dorsal.lineTo(finLE + 0.4, Lo.finBase - 0.02);
  dorsal.lineTo(zD, S.topZ(zD) - 0.03);
  const dg = new THREE.ExtrudeGeometry(dorsal, { depth: 0.05, bevelEnabled: false });
  dg.translate(0, 0, -0.025); dg.rotateY(-Math.PI / 2);
  { const p = dg.attributes.position, uv = dg.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, S.share(p.getZ(i)), 0.995); }      // painted like the crown of the fuselage below it
  add(new THREE.Mesh(dg, bodyMat));
  zone.tail = since(mark); mark = grp.children.length;
  // landing gear: spring-steel mains and a nose oleo with its fork
  const legs = [], fixed = a.gearDA > 0.02;                       // nose, left, right
  {
    const gy = Lo.groundY, rM = 0.25 * sw, rN = 0.21 * sw, wide = (r) => 0.34 * r;      // 8.00-6 and 6.00-6 tyres at the size of the four-seat trainer; wide: half their width
    const alloy = std(0xc9ccd0, 0.35, 0.6);
    const wheel = (x, z, r) => {
      // a tyre with round shoulders and a groove on either side of the tread, and a bright rim that shows where the tyre ends
      const w = wide(r), half = [[0.52, 0.62], [0.6, 0.9], [0.74, 1], [0.88, 0.94], [0.96, 0.74], [0.985, 0.5], [0.965, 0.44], [0.99, 0.38], [1, 0.2], [1, 0]], ring = half.concat(half.slice(0, -1).reverse().map(([q, y]) => [q, -y]));
      const t = new THREE.Mesh(new THREE.LatheGeometry(ring.map(([q, y]) => new THREE.Vector2(q * r, y * w)), 36), tyreMat), rim = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.5], [0.2, 0.62], [0.24, 0.42], [0.44, 0.36], [0.54, 0.7], [0.54, -0.7], [0.44, -0.36], [0.24, -0.42], [0.2, -0.62], [0, -0.5]].map(([q, y]) => new THREE.Vector2(q * r, y * w)), 28), alloy);
      legs.push([]); for (const o of [t, rim]) { o.rotation.z = Math.PI / 2; o.position.set(x, gy + r, z); legs[legs.length - 1].push(add(o)); }
    };
    const leg = (m) => legs[legs.length - 1].push(add(m)), zn = Lo.wheels.nose, zm = Lo.wheels.main, half = Lo.wheels.track;
    wheel(0, zn, rN);
    leg(rod([0, S.botZ(zn) + 0.03, zn + 0.08], [0, gy + rN * 2.12, zn + 0.01], 0.038, darkMat));
    { const w = wide(rN) + 0.02; leg(rod([-w, gy + rN * 2.12, zn], [w, gy + rN * 2.12, zn], 0.028, darkMat)); for (const k of [-w, w]) leg(rod([k, gy + rN * 2.12, zn], [k, gy + rN, zn], 0.022, darkMat)); }      // the fork
    [-1, 1].forEach((sd) => {
      wheel(sd * half, zm, rM);
      const top = S.point(zm - 0.05, -58 * D2R, -0.03);
      leg(rod([sd * top[0], top[1], top[2]], [sd * (half - wide(rM) * 0.6), gy + rM * 1.05, zm], 0.05, darkMat, 0.35));
    });
  }
  zone.gear = since(mark);
  // aerofoil-section wing struts
  if (a.struts && a.wingMount !== 'low') {
    const zs = a.xWing + 0.12;
    const foot = S.point(zs, -38 * D2R, -0.02);       // in the skin, at the fitting of the structure
    [-1, 1].forEach((sd) => { const st = add(rod([sd * foot[0], foot[1], foot[2]],
      [sd * 0.47 * a.span / 2, Lo.wingY + 0.47 * a.span / 2 * Math.tan(dihedral) - 0.01, a.xWing], 0.065, baseMat, 0.35)); wingParts.push(st); if (wings) wings[sd].push(st); });
  }
  grp.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  /*
   * Points on the skin for the test lab: s metres along the span (or up the fin), u along the chord, side 1 = upper
   * (starboard on the fin), off metres clear of the surface.
   */
  const symmetric = (tc) => (u) => 5 * tc * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
  const lower = (u) => (foil ? window.WWAirfoil.surface(foil.k, u, -1) : upper(u) - 2 * symmetric(af.t)(u));
  const between = (list, s) => { let i = 0; while (i < list.length - 2 && s > list[i + 1].s) i++; const p = list[i], q = list[i + 1], f = Math.max(0, Math.min(1, (s - p.s) / (q.s - p.s))), m = (k) => p[k] + f * (q[k] - p[k]); return { chord: m('chord'), zLE: m('zLE'), h: m('h') }; };
  const L0 = S.L, skin = {
    wing(s, u, side, off) { const st = station(s), c = st.chord, th = st.twist, uq = (u - 0.25) * c, vv = (side > 0 ? upper(u) : lower(u)) * c + side * off; return new THREE.Vector3(s, st.h - uq * Math.sin(th) + vv * Math.cos(th), a.xWing + uq * Math.cos(th) + vv * Math.sin(th)); },
    /** Point of the plane that cuts the wing at s: u along the chord, v above the chord line, both in chords. */
    plane(s, u, v) { const st = station(s), c = st.chord, th = st.twist, uq = (u - 0.25) * c, vv = v * c; return new THREE.Vector3(s, st.h - uq * Math.sin(th) + vv * Math.cos(th), a.xWing + uq * Math.cos(th) + vv * Math.sin(th)); },
    /** Fuselage: t from the tip of the nose (0) to the tail (1), angle a round it (pi / 2 on top). */
    hull(t, a, off) { return new THREE.Vector3(...S.point(t * L0, a, off)); },
    tail(s, u, side, off) { const st = between(hst, s); return new THREE.Vector3(s, st.h + side * (symmetric(a.hTc)(u) * st.chord + off), st.zLE + u * st.chord); },
    fin(s, u, side, off) { const st = between(vst, s); return new THREE.Vector3(side * (symmetric(a.vTc)(u) * st.chord + off), Lo.finBase + s, st.zLE + u * st.chord); },
  };
  return { grp, Lo, prop, wingParts, root: zone.hull[1], wings, legs, fixed, zone, skin, movers, size, paint: job };
}

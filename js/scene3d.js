/*
 * Wingwright 3D view: procedural aircraft built from the current inputs.
 * Axes: x = spanwise (starboard +), y = up, z = aft distance from the nose (m).
 */
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';

const WW = window.WW;
const COL = {
  body: 0xd5d8dc, surf: 0xe6e7e9, dark: 0x2a2e35, tyre: 0x1b1d21,
  mod: 0xf2a93b, base: 0x5fb3b3, np: 0x5fb3b3, cg: 0xf2f0ea,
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

/** Lofted lifting surface through stations; vertical=true builds a fin. */
function liftingSurface(loop, stations, vertical, colors) {
  const P = loop.length, pos = [], col = [], idx = [];
  stations.forEach((st, i) => {
    const c = st.chord, th = st.twist || 0, zq = st.zLE + 0.25 * c;
    const ccol = colors ? colors[i] : null;
    loop.forEach(([u, v]) => {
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

function fuselageShape(L, W, H) {
  const hw = (t) => {
    if (t < 0.15) return W / 2 * (0.3 + 0.7 * Math.sqrt(Math.max(0, 1 - Math.pow(1 - t / 0.15, 2))));
    if (t < 0.45) return W / 2;
    return W / 2 * Math.max(0.06, 1 - 0.88 * Math.pow((t - 0.45) / 0.55, 1.1));
  };
  const hh = (t) => {
    if (t < 0.15) return H / 2 * (0.3 + 0.7 * Math.sqrt(Math.max(0, 1 - Math.pow(1 - t / 0.15, 2))));
    if (t < 0.45) return H / 2;
    return H / 2 * Math.max(0.08, 1 - 0.82 * Math.pow((t - 0.45) / 0.55, 1.0));
  };
  const yc = (t) => (t < 0.45 ? 0 : H / 2 * 0.62 * (t - 0.45) / 0.55);
  return { hw, hh, yc, top: (t) => yc(t) + hh(t), bottom: (t) => yc(t) - hh(t) };
}

function fuselageGeom(L, shape) {
  const NZ = 64, NT = 36, ex = 2 / 2.6, pos = [], idx = [];
  for (let i = 0; i <= NZ; i++) {
    const t = i / NZ, z = t * L, w = shape.hw(t), h = shape.hh(t), c = shape.yc(t);
    for (let j = 0; j < NT; j++) {
      const a = j / NT * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      pos.push(w * Math.sign(ca) * Math.pow(Math.abs(ca), ex), c + h * Math.sign(sa) * Math.pow(Math.abs(sa), ex), z);
    }
  }
  for (let i = 0; i < NZ; i++) for (let j = 0; j < NT; j++) {
    const a = i * NT + j, b = i * NT + (j + 1) % NT, c = (i + 1) * NT + j, d = (i + 1) * NT + (j + 1) % NT;
    idx.push(a, b, c, b, d, c);
  }
  // caps
  [[0, 0], [NZ, L]].forEach(([i, z]) => {
    const ci = pos.length / 3;
    pos.push(0, shape.yc(i / NZ), z);
    for (let j = 0; j < NT; j++) idx.push(ci, i * NT + j, i * NT + (j + 1) % NT);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function rod(p1, p2, r, mat) {
  const a = new THREE.Vector3(...p1), b = new THREE.Vector3(...p2);
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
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
  const H = a.fusWidth * 1.25, shape = fuselageShape(a.fusLength, a.fusWidth, H);
  const tW = Math.min(0.98, a.xWing / a.fusLength);
  const wingY = a.wingMount === 'low' ? shape.bottom(tW) + 0.12 : shape.top(tW) - 0.03;
  const zTail = a.xWing + a.hArm;
  const tT = Math.min(0.97, zTail / a.fusLength);
  const tailY = shape.yc(tT) + 0.02;
  const crh = 2 * a.hArea / (a.hSpan * 1.6);
  const cv = 2 * a.vArea / (a.vHeight * 1.55);
  const finTE = Math.max(a.fusLength * 0.995, zTail + 0.75 * crh);
  return { H, shape, wingY, zTail, tailY, crh, cv, finTE, finBase: shape.top(Math.min(0.97, (finTE - cv) / a.fusLength)) - 0.03,
    groundY: shape.bottom(0.4) - 0.85, geom };
}

function buildAircraft(a, res, opts) {
  const grp = new THREE.Group();
  const geom = res.model.geom, Lo = layout(a, geom);
  const bodyMat = new THREE.MeshStandardMaterial({ color: COL.body, roughness: 0.5, metalness: 0.15, side: THREE.DoubleSide });
  const surfMat = new THREE.MeshStandardMaterial({ color: COL.surf, roughness: 0.45, metalness: 0.1, side: THREE.DoubleSide });
  const liftMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide });
  const darkMat = new THREE.MeshStandardMaterial({ color: COL.dark, roughness: 0.6, metalness: 0.3 });

  // fuselage
  const fus = new THREE.Mesh(fuselageGeom(a.fusLength, Lo.shape), bodyMat);
  fus.castShadow = true; grp.add(fus);
  // canopy band (darker glazing strip on the cabin)
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
    new THREE.MeshStandardMaterial({ color: 0x1d2a36, roughness: 0.15, metalness: 0.6, side: THREE.DoubleSide }));
  const tc0 = Math.max(0.17, (a.xWing - 0.9 * geom.cr) / a.fusLength), tc1 = Math.min(0.5, (a.xWing + 0.6 * geom.cr) / a.fusLength);
  glass.scale.set(a.fusWidth / 2 * 1.01, (tc1 - tc0) * a.fusLength, Lo.H / 2 * 1.01);
  glass.rotation.x = Math.PI / 2;
  glass.position.set(0, 0.12 * Lo.H, (tc0 + tc1) / 2 * a.fusLength);
  grp.add(glass);

  // wing with optional lift colouring
  const NS = 48, wingStations = [], colors = [];
  const llt = res.model.llt;
  const alpha = opts.liftMode === 'stall' ? res.model.stall.alpha : llt.alphaForCL(res.cruise.CL);
  for (let k = 0; k <= NS; k++) {
    const s = -a.span / 2 + a.span * k / NS, eta = Math.abs(2 * s / a.span);
    wingStations.push({
      s, chord: geom.cr * (1 - (1 - a.taper) * eta), zLE: a.xWing - 0.25 * geom.cr * (1 - (1 - a.taper) * eta),
      h: Lo.wingY + Math.abs(s) * Math.tan((a.wingMount === 'low' ? 5 : 1.7) * D2R),
      twist: (a.incidenceDeg + a.washoutDeg * eta) * D2R,
    });
    colors.push(ramp(llt.sectionCl(alpha, Math.min(eta, 0.98)) / a.clmax));
  }
  const lift = opts.liftMode !== 'off';
  const wing = new THREE.Mesh(liftingSurface(nacaLoop(a.naca, 36), wingStations, false, lift ? colors : null), lift ? liftMat : surfMat);
  wing.castShadow = true; grp.add(wing);

  // tailplane (symmetric section)
  const tcode = '00' + String(Math.round(a.hTc * 100)).padStart(2, '0');
  const hst = [];
  for (let k = 0; k <= 12; k++) {
    const s = -a.hSpan / 2 + a.hSpan * k / 12, eta = Math.abs(2 * s / a.hSpan), c = Lo.crh * (1 - 0.4 * eta);
    hst.push({ s, chord: c, zLE: Lo.zTail - 0.25 * c, h: Lo.tailY, twist: 0 });
  }
  const tail = new THREE.Mesh(liftingSurface(nacaLoop(tcode, 20), hst, false), surfMat);
  tail.castShadow = true; grp.add(tail);

  // fin
  const vcode = '00' + String(Math.round(a.vTc * 100)).padStart(2, '0');
  const vst = [], sweep = Math.tan(35 * D2R);
  for (let k = 0; k <= 8; k++) {
    const s = a.vHeight * k / 8, c = Lo.cv * (1 - 0.45 * k / 8);
    vst.push({ s, chord: c, zLE: Lo.finTE - Lo.cv + s * sweep, h: Lo.finBase });
  }
  const fin = new THREE.Mesh(liftingSurface(nacaLoop(vcode, 20), vst, true), surfMat);
  fin.castShadow = true; grp.add(fin);

  // propeller
  const prop = new THREE.Group();
  const spin = new THREE.Mesh(new THREE.ConeGeometry(a.fusWidth * 0.16, 0.38, 24), darkMat);
  spin.rotation.x = -Math.PI / 2; spin.position.z = -0.12; prop.add(spin);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.4, metalness: 0.4 });
  [0, Math.PI].forEach((ang) => {
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.11, a.propDiam / 2, 0.025), bladeMat);
    bl.geometry.translate(0, a.propDiam / 4, 0);
    bl.rotation.z = ang; bl.rotation.y = 0.35;
    prop.add(bl);
  });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(a.propDiam / 2, 48),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false }));
  prop.add(disc);
  prop.position.set(0, 0, -0.08);
  grp.add(prop);

  // landing gear (fixed gear only)
  if (a.gearDA > 0.02) {
    const gy = Lo.groundY, r = 0.2, legMat = darkMat;
    const wheel = (x, z) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.14, 20), new THREE.MeshStandardMaterial({ color: COL.tyre, roughness: 0.9 }));
      w.rotation.z = Math.PI / 2; w.position.set(x, gy + r, z); w.castShadow = true; return w;
    };
    const zm = a.xCg + 0.45, track = Math.max(1.1, a.fusWidth * 1.15);
    [-1, 1].forEach((sd) => {
      grp.add(wheel(sd * track, zm));
      grp.add(rod([sd * a.fusWidth * 0.35, Lo.shape.bottom(zm / a.fusLength) + 0.05, zm - 0.15], [sd * track, gy + r, zm], 0.035, legMat));
    });
    const zn = 0.12 * a.fusLength;
    grp.add(wheel(0, zn));
    grp.add(rod([0, Lo.shape.bottom(0.12) + 0.05, zn], [0, gy + r, zn], 0.04, legMat));
  }
  // wing struts
  if (a.struts && a.wingMount !== 'low') {
    [-1, 1].forEach((sd) => grp.add(rod([sd * a.fusWidth * 0.45, Lo.shape.bottom(a.xWing / a.fusLength) + 0.15, a.xWing + 0.1],
      [sd * 0.55 * a.span / 2, Lo.wingY + 0.03, a.xWing], 0.03, darkMat)));
  }
  grp.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  return { grp, Lo, prop };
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
  line(plan, true); line(side, true);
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

  let craft = null, ghost = null, markers = null, current = null;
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
    dispose(craft && craft.grp); dispose(ghost); dispose(markers);
    craft = buildAircraft(a, res, opts);
    scene.add(craft.grp);
    const gy = craft.Lo.groundY;
    ground.position.y = gy; grid.position.y = gy + 0.002;
    ghost = buildGhost(b, rb); ghost.visible = opts.ghost; scene.add(ghost);

    markers = new THREE.Group();
    const cgY = craft.Lo.shape.yc(Math.min(0.9, a.xCg / a.fusLength));
    const cg = checkerSphere(0.13); cg.position.set(0, cgY, a.xCg); markers.add(cg);
    const np = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.26, 20), new THREE.MeshBasicMaterial({ color: COL.np, depthTest: false }));
    np.rotation.x = Math.PI; np.position.set(0, cgY + 0.05, res.model.stab.xNp); np.renderOrder = 10; markers.add(np);
    const dropMat = new THREE.LineDashedMaterial({ color: 0x9aa3ad, dashSize: 0.08, gapSize: 0.06, depthTest: false, transparent: true, opacity: 0.8 });
    [a.xCg, res.model.stab.xNp].forEach((z) => {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, cgY, z), new THREE.Vector3(0, gy, z)]), dropMat);
      l.computeLineDistances(); l.renderOrder = 9; markers.add(l);
    });
    markers.visible = opts.markers;
    scene.add(markers);

    label('cg', 'tag-cg').pos.set(0, gy, a.xCg);
    label('cg', 'tag-cg').el.textContent = `CG ${a.xCg.toFixed(2)} m`;
    label('np', 'tag-np').pos.set(0, gy, res.model.stab.xNp);
    label('np', 'tag-np').el.textContent = `NP ${res.model.stab.xNp.toFixed(2)} m`;
    label('span', 'tag-dim').pos.set(a.span / 2, craft.Lo.wingY + 0.25, a.xWing);
    label('span', 'tag-dim').el.textContent = `b ${a.span.toFixed(2)} m`;

    const key = presetKey;
    if (!fitted || key !== lastKey) { fit(); fitted = true; lastKey = key; }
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
    if (k === 'markers' && markers) { markers.visible = v; ['cg', 'np'].forEach((n) => labels[n] && (labels[n].el.style.display = v ? '' : 'none')); }
    if (k === 'liftMode' && current) update(current.a, current.res, current.b, current.rb, lastKey);
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // shift the picture right so the aircraft sits clear of the HUD cards on wide screens
    const shift = w > 860 ? Math.min(120, w * 0.09) : 0;
    if (shift) camera.setViewOffset(w, h, -shift, 0, w, h); else camera.clearViewOffset();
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
    controls.update();
    if (craft && !reduce) craft.prop.rotation.z += 0.35;
    renderer.render(scene, camera);
    const w = container.clientWidth, h = container.clientHeight;
    for (const k in labels) {
      const L = labels[k];
      v.copy(L.pos).project(camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      L.el.style.visibility = vis ? 'visible' : 'hidden';
      L.el.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v.y) / 2 * h).toFixed(1)}px)`;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  return { update, setView, setOption, renderer };
}

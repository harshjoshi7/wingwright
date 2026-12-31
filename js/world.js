/*
 * The places around the aircraft: the hangar where it is built, and the airfields and skies where it is tried.
 * Everything is drawn in code, in metres. Scene axes: x starboard, y up, z aft (the aircraft faces -z).
 * Scenery is illustration; runway length, distance boards and the 50 ft trees are to scale.
 */
import * as THREE from 'three';

const TREE = 15.24;   // m, the 50 ft take-off obstacle

function rand(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
function canvasTexture(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8; return t;
}
const mat = (color, rough = 0.85, metal = 0, extra) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: metal }, extra));
const box = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; };

// ------------------------------------------------------------------ hangar
const HW = 18, Z0 = -13, Z1 = 19, EAVE = 5.2, RISE = 5.6;   // half width, door line, back wall, wall height, roof rise
const roofY = (x) => EAVE + RISE * Math.sqrt(Math.max(0, 1 - (x / HW) ** 2));

function buildHangar() {
  const g = new THREE.Group(), R = rand(7), L = Z1 - Z0;
  const floorTex = canvasTexture(1024, 1024, (c, w, h) => {
    c.fillStyle = '#8b8c84'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = 105 + R() * 70 | 0; c.fillStyle = `rgba(${v},${v},${v - 8},.16)`; c.fillRect(R() * w, R() * h, 1 + R() * 3, 1 + R() * 3); }
    for (let i = 0; i < 26; i++) { const x = R() * w, y = R() * h, r = 14 + R() * 70, q = c.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(66,62,54,${0.06 + R() * 0.13})`); q.addColorStop(1, 'rgba(66,62,54,0)'); c.fillStyle = q; c.fillRect(x - r, y - r, 2 * r, 2 * r); }
    c.strokeStyle = 'rgba(70,70,64,.5)'; c.lineWidth = 2;
    for (let k = 0; k <= 4; k++) { c.beginPath(); c.moveTo(k * w / 4, 0); c.lineTo(k * w / 4, h); c.moveTo(0, k * h / 4); c.lineTo(w, k * h / 4); c.stroke(); }
  }, 2, 2);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * HW, L), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.34, metalness: 0.02 }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = (Z0 + Z1) / 2; floor.receiveShadow = true; g.add(floor);
  // painted parking lines
  const paint = mat(0xe8e6d8, 0.7), line = (w, d, x, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), paint); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.006, z); m.receiveShadow = true; g.add(m); };
  line(0.14, 15, 0, -5.5); [-1, 1].forEach((s) => { line(0.12, L - 3, s * (HW - 2.2), 3); }); line(2 * HW - 4.4, 0.12, 0, 13.2);

  const sheet = (a, b) => canvasTexture(64, 64, (c) => { for (let x = 0; x < 64; x++) { const q = 0.5 + 0.5 * Math.cos(x / 64 * 2 * Math.PI); c.fillStyle = `rgb(${a.map((v, i) => v + (b[i] - v) * q | 0)})`; c.fillRect(x, 0, 1, 64); } });
  const white = [148, 153, 142], white2 = [186, 190, 178], grn = [84, 96, 40], grn2 = [112, 124, 56];
  const wallPair = (len, place) => {
    [[white, white2, EAVE - 1.7, 1.7 + (EAVE - 1.7) / 2], [grn, grn2, 1.7, 0.85]].forEach(([a, b, h, y]) => {
      const t = sheet(a, b); t.repeat.set(len / 0.34, 1);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.75, metalness: 0.1, side: THREE.DoubleSide })); m.receiveShadow = true; place(m, y); g.add(m);
    });
  };
  [-1, 1].forEach((s) => wallPair(L, (m, y) => { m.position.set(s * HW, y, (Z0 + Z1) / 2); m.rotation.y = -s * Math.PI / 2; }));
  wallPair(2 * HW, (m, y) => { m.position.set(0, y, Z1); m.rotation.y = Math.PI; });

  // barrel roof, its gable and the light above it
  const N = 40, pos = [], uv = [], idx = [], gab = [];
  for (let i = 0; i <= N; i++) { const a = Math.PI * i / N, x = -HW * Math.cos(a), y = EAVE + RISE * Math.sin(a); pos.push(x, y, Z0, x, y, Z1); uv.push(0, i / N, L / 0.34, i / N); if (i < N) { const k = 2 * i; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); rg.setIndex(idx); rg.computeVertexNormals();
  const roof = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ map: sheet([112, 118, 108], [146, 151, 140]), roughness: 0.8, side: THREE.DoubleSide })); g.add(roof);
  const gs = new THREE.Shape(); gs.moveTo(-HW, EAVE); for (let i = 1; i <= N; i++) { const a = Math.PI * i / N; gs.lineTo(-HW * Math.cos(a), EAVE + RISE * Math.sin(a)); }
  const gable = new THREE.Mesh(new THREE.ShapeGeometry(gs), mat(0xa9ada0, 0.85, 0, { side: THREE.DoubleSide })); gable.position.z = Z1; g.add(gable);
  // trusses
  const steel = mat(0x59645a, 0.55, 0.35);
  for (let k = 0; k <= 4; k++) {
    const z = Z0 + 0.4 + k * (L - 0.8) / 4, pts = [], low = [];
    for (let i = 0; i <= 24; i++) { const x = -HW + 2 * HW * i / 24; pts.push(new THREE.Vector3(x * 0.995, roofY(x) - 0.12, z)); low.push(new THREE.Vector3(x * 0.96, EAVE - 0.35 + (roofY(x) - EAVE) * 0.82, z)); }
    [pts, low].forEach((p) => g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), 48, 0.075, 6), steel)));
    const web = []; for (let i = 1; i < 24; i++) web.push(pts[i], low[i], low[i], pts[Math.min(24, i + 1)]);
    const inst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 5), steel, web.length / 2), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
    for (let i = 0; i < web.length; i += 2) { d.subVectors(web[i + 1], web[i]); const l = d.length(); q.setFromUnitVectors(up, d.normalize()); M.compose(web[i].clone().add(web[i + 1]).multiplyScalar(0.5), q, new THREE.Vector3(1, l, 1)); inst.setMatrixAt(i / 2, M); }
    g.add(inst);
    [-1, 1].forEach((s) => g.add(box(0.26, EAVE, 0.3, steel, s * (HW - 0.14), EAVE / 2, z)));
  }
  // windows in the back wall and roof lights: bright panes behind glazing bars
  const pane = new THREE.MeshBasicMaterial({ color: 0xf3f8f6, toneMapped: false }), bar = mat(0x46513f, 0.6);
  const win = (w, h, x, y, nx, ny) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), pane); p.position.set(x, y, Z1 - 0.03); p.rotation.y = Math.PI; g.add(p);
    for (let i = 0; i <= nx; i++) g.add(box(0.07, h + 0.07, 0.07, bar, x - w / 2 + w * i / nx, y, Z1 - 0.06));
    for (let i = 0; i <= ny; i++) g.add(box(w + 0.07, 0.07, 0.07, bar, x, y - h / 2 + h * i / ny, Z1 - 0.06));
  };
  win(8.4, 2.5, 0, 7.9, 8, 3); [-1, 1].forEach((s) => win(5.2, 1.5, s * 8.6, 6.4, 5, 2));
  [-0.5, 0.5].forEach((f) => { const x = f * HW * 1.1, a = Math.atan2(RISE * x / HW, HW * Math.sqrt(1 - (x / HW) ** 2)); for (let k = 0; k < 4; k++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 4.6), pane); p.rotation.set(Math.PI / 2, 0, 0); const h = new THREE.Group(); h.add(p); h.rotation.z = -a; h.position.set(x, roofY(x) - 0.06, Z0 + 4 + k * 8); g.add(h); } });
  // workshop: benches, cabinets, drums, a wing panel on trestles and spare propellers
  const wood = mat(0xb08a5a, 0.7), red = mat(0xb5321f, 0.45, 0.2), drum = mat(0x3f5a7a, 0.5, 0.3), alu = mat(0xc9cdca, 0.32, 0.75);
  const bench = (x, z, w, ry) => { const b = new THREE.Group(); b.add(box(w, 0.09, 0.9, wood, 0, 0.92, 0)); [-1, 1].forEach((s) => [-1, 1].forEach((t) => b.add(box(0.09, 0.9, 0.09, steel, s * (w / 2 - 0.12), 0.45, t * 0.36)))); b.add(box(w - 0.3, 0.05, 0.7, wood, 0, 0.3, 0)); for (let i = 0; i < 6; i++) b.add(box(0.12 + R() * 0.4, 0.08 + R() * 0.25, 0.15 + R() * 0.2, [red, alu, drum, steel][i % 4], (R() - 0.5) * (w - 0.6), 1.05, (R() - 0.5) * 0.4)); b.position.set(x, 0, z); b.rotation.y = ry; g.add(b); };
  bench(-8.5, Z1 - 1.1, 5, 0); bench(8.8, Z1 - 1.1, 5, 0); bench(HW - 1.2, 9.5, 4, Math.PI / 2);
  const cab = (x, z, ry) => { const c = new THREE.Group(); c.add(box(1.1, 1.35, 0.55, red, 0, 0.78, 0)); for (let i = 0; i < 6; i++) c.add(box(1.0, 0.03, 0.02, alu, 0, 0.32 + i * 0.19, -0.29)); c.position.set(x, 0, z); c.rotation.y = ry; g.add(c); };
  cab(-13.2, Z1 - 1.0, 0); cab(13.4, Z1 - 1.0, 0); cab(HW - 0.9, 4.6, Math.PI / 2); cab(-HW + 0.9, 13.2, -Math.PI / 2);
  [[-15.6, 16.6], [-14.8, 17.2], [-15.9, 15.6], [15.9, 13.6]].forEach(([x, z], i) => { const d = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.88, 24), i % 2 ? drum : mat(0x9aa548, 0.55, 0.2)); d.position.set(x, 0.44, z); d.castShadow = true; g.add(d); });
  // bare wing on trestles: ribs and spars, the thing a wingwright makes
  const wing = new THREE.Group();
  const rib = new THREE.Shape(); for (let i = 0; i <= 24; i++) { const u = i / 24, t = 5 * 0.12 * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4) * 1.5; rib[i ? 'lineTo' : 'moveTo'](u * 1.5, t * 1.25); } for (let i = 24; i >= 0; i--) { const u = i / 24, t = 5 * 0.12 * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4) * 1.5; rib.lineTo(u * 1.5, -t * 0.8); }
  [0.28, 0.62, 0.98].forEach((x, i) => { const h = new THREE.Path(); h.absellipse(x, 0.012, 0.1 - i * 0.02, 0.055 - i * 0.012, 0, 6.3); rib.holes.push(h); });
  const ribG = new THREE.ExtrudeGeometry(rib, { depth: 0.025, bevelEnabled: false }), primer = mat(0xb6bd4c, 0.55, 0.15);
  const ribs = new THREE.InstancedMesh(ribG, primer, 13), Mx = new THREE.Matrix4(); for (let i = 0; i < 13; i++) { Mx.makeTranslation(0, 0, i * 0.42); ribs.setMatrixAt(i, Mx); } ribs.castShadow = true; wing.add(ribs);
  [0.42, 1.12].forEach((x) => wing.add(box(0.04, 0.13, 5.1, primer, x, 0.01, 2.53)));
  [0.7, 4.3].forEach((z) => { [-0.1, 1.5].forEach((x) => wing.add(box(0.07, 1.0, 0.07, wood, x, -0.6, z))); wing.add(box(1.8, 0.07, 0.09, wood, 0.7, -0.12, z)); });
  wing.position.set(-15.9, 1.1, 4.2); g.add(wing);
  // ladder
  const lad = new THREE.Group(); [-0.25, 0.25].forEach((x) => lad.add(box(0.05, 3.4, 0.07, alu, x, 1.7, 0))); for (let i = 1; i < 11; i++) lad.add(box(0.5, 0.04, 0.05, alu, 0, i * 0.31, 0)); lad.rotation.x = 0.2; lad.position.set(11.6, 0, Z1 - 0.9); g.add(lad);
  // apron outside the open door
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(70, 46), mat(0xb4b4a8, 0.9)); apron.rotation.x = -Math.PI / 2; apron.position.set(0, -0.05, Z0 - 23); g.add(apron);
  const land = ground(LOOK.farm, 11); land.position.y = -0.3; g.add(land, hills(LOOK.farm, 'farm', 5));
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(1600, 20), mat(0x8b8e8a, 0.95)); strip.rotation.x = -Math.PI / 2; strip.position.set(0, -0.12, Z0 - 120); g.add(strip);
  const wood2 = []; for (let i = 0; i < 260; i++) wood2.push([(R() - 0.5) * 1500, Z0 - 190 - R() * 420, 8 + R() * 9, 0.8 + R() * 0.4]); g.add(trees(LOOK.farm, wood2));
  // sliding doors pushed open, and the beam they hang from
  const front = new THREE.Group(); g.add(front); g.userData.front = front;   // hidden while the camera stands outside the door
  front.add(box(2 * HW, 0.5, 0.4, steel, 0, EAVE + 0.1, Z0)); [-1, 1].forEach((s) => { for (let i = 0; i < 2; i++) front.add(box(3.6, EAVE - 0.1, 0.08, mat(0x5e6f3a, 0.6, 0.2), s * (HW - 2 - i * 0.5), EAVE / 2 - 0.05, Z0 - 0.3 - i * 0.16)); });
  const dg = new THREE.Mesh(new THREE.ShapeGeometry(gs), mat(0x8d9286, 0.85, 0, { side: THREE.DoubleSide })); dg.position.z = Z0; front.add(dg);
  return g;
}

// --------------------------------------------------------------- open air
const LOOK = {
  country: { top: 0x2f78bd, low: 0xc6dcea, land: 0x7f9a4a, hill: 0x6f8c5c, sun: 0xfff1d6, fog: [3200, 15500] },   // farmland seen from high up
  farm: { top: 0x3f86c6, low: 0xd8e9ee, land: 0x7f9a4a, land2: 0xa7b364, strip: 0x93b05a, hill: 0x6d8b5a, tree: 0x3f5e34, sun: 0xfff1d6, paved: false },
  river: { top: 0x5c93bd, low: 0xe3e9e2, land: 0x6f8f5e, land2: 0x8da577, strip: 0xb9b3a3, hill: 0x5e7a6b, tree: 0x2f4d3c, sun: 0xfff4e2, paved: false },
  alps: { top: 0x2f6db3, low: 0xcfe3f0, land: 0xe9eff3, land2: 0xd5e0e8, strip: 0x5b6066, hill: 0xf4f8fb, tree: 0x34523f, sun: 0xfffaf0, paved: true },
  ocean: { top: 0x4b8fc4, low: 0xdce8ea, land: 0x23607f, land2: 0x2f7391, strip: 0x23607f, hill: 0x23607f, tree: 0x23607f, sun: 0xffedd2, paved: false },
};

function dome(look) {
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new THREE.Color(look.top) }, low: { value: new THREE.Color(look.low) } },
    vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 top, low; varying vec3 v; void main(){ float h = smoothstep(-.04, .62, normalize(v).y); gl_FragColor = vec4(mix(low, top, h), 1.); #include <colorspace_fragment>\n }'.replace('#include', '\n#include') });
  const o = new THREE.Mesh(new THREE.SphereGeometry(6000, 32, 16), m); o.renderOrder = -1; return o;   // first, so that land farther away than the dome still covers it
}
function ground(look, seed) {
  const R = rand(seed), t = canvasTexture(512, 512, (c, w, h) => {
    const a = new THREE.Color(look.land), b = new THREE.Color(look.land2), k = new THREE.Color();
    c.fillStyle = '#' + a.getHexString(); c.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) { const x = R() * w, y = R() * h, r = 12 + R() * 60; k.copy(a).lerp(b, R()); for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { const q = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r); q.addColorStop(0, '#' + k.getHexString() + '66'); q.addColorStop(1, '#' + k.getHexString() + '00'); c.fillStyle = q; c.fillRect(x + dx - r, y + dy - r, 2 * r, 2 * r); } }
    for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(${R() < 0.5 ? '20,30,10' : '255,255,230'},.07)`; c.fillRect(R() * w, R() * h, 2, 2); }
  }, 140, 140);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(11000, 11000, 44, 44), new THREE.MeshStandardMaterial({ map: t, roughness: 1 })); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; return m;
}
function hills(look, kind, seed) {
  const R = rand(seed), g = new THREE.Group(), snow = kind === 'alps';
  for (let ring = 0; ring < 2; ring++) {
    const N = 220, r0 = 2300 + ring * 1300, H = (snow ? 900 : 190) * (1 + ring * 0.7), pos = [], idx = [], col = [], ph = [R() * 9, R() * 9, R() * 9, R() * 9];
    const cBase = new THREE.Color(snow ? 0x6f8494 : look.hill), cTop = new THREE.Color(look.hill), haze = new THREE.Color(look.low), k = new THREE.Color();
    for (let i = 0; i <= N; i++) {
      const a = i / N * 2 * Math.PI, saw = (x) => Math.abs(((x / Math.PI) % 2 + 2) % 2 - 1);
      const n = snow ? 0.45 * saw(a * 5 + ph[0]) + 0.3 * saw(a * 13 + ph[1]) + 0.16 * saw(a * 29 + ph[2]) + 0.09 * saw(a * 61 + ph[3]) : 0.5 + 0.25 * Math.sin(a * 5 + ph[0]) + 0.17 * Math.sin(a * 11 + ph[1]) + 0.08 * Math.sin(a * 27 + ph[2]);
      for (let j = 0; j < 8; j++) { const f = j / 7, mid = snow ? 4 * f * (1 - f) : 0, r = r0 + f * (snow ? 900 : 420) + mid * 130 * (saw(a * 23 + j * 1.7) - 0.5); pos.push(r * Math.cos(a), -4 + H * (n * Math.pow(f, 1.15) + mid * 0.16 * (saw(a * 31 + j * 2.3) - 0.5)), r * Math.sin(a)); k.copy(cBase).lerp(cTop, snow ? THREE.MathUtils.clamp((f * n - 0.12) * 3.4 + (saw(a * 47 + j) - 0.5) * 0.7, 0, 1) : f).lerp(haze, 0.08 + ring * 0.22); col.push(k.r, k.g, k.b); }
      if (i < N) for (let j = 0; j < 7; j++) { const q = i * 8 + j; idx.push(q, q + 8, q + 1, q + 1, q + 8, q + 9); }
    }
    let bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); bg.setIndex(idx); if (snow) bg = bg.toNonIndexed(); bg.computeVertexNormals();
    g.add(new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, flatShading: snow })));
  }
  return g;
}
function trees(look, list) {
  const g = new THREE.Group(), n = list.length, c = new THREE.Color(look.tree), k = new THREE.Color(), M = new THREE.Matrix4(), q = new THREE.Quaternion();
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.05, 0.3, 6), mat(0x5a4632), n);
  const parts = [[0.21, 0.42, 0.36], [0.165, 0.38, 0.58], [0.11, 0.34, 0.83]].map(([r, h, y]) => { const ge = new THREE.ConeGeometry(r, h, 9); ge.translate(0, y, 0); return new THREE.InstancedMesh(ge, mat(0xffffff, 1), n); });
  list.forEach(([x, z, h, s], i) => { M.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i), new THREE.Vector3(h * s, h, h * s)); parts.forEach((p) => { p.setMatrixAt(i, M); k.copy(c).multiplyScalar(0.8 + ((i * 37) % 10) / 22); p.setColorAt(i, k); }); M.compose(new THREE.Vector3(x, h * 0.1, z), q, new THREE.Vector3(h, h, h)); trunk.setMatrixAt(i, M); });
  [trunk, ...parts].forEach((p) => { p.castShadow = true; p.receiveShadow = true; p.frustumCulled = false; g.add(p); }); return g;
}
function textSprite(text, bg, fg, w = 4.4) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, 256, 128); x.fillStyle = fg; x.font = '700 84px Saira, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 128, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide })); return m;
}

/** An airfield with a strip of the given length that starts at z = 0 and runs towards -z, with 50 ft trees at its end. */
function buildField(kind, strip) {
  const look = LOOK[kind], g = new THREE.Group(), R = rand(strip * 7 + 3), W = kind === 'alps' ? 20 : 18;
  const land = ground(look, 11); land.position.y = -0.12; g.add(land, hills(look, kind, 5 + strip % 7));   // the strip lies a little proud of the land
  const tex = canvasTexture(256, 1024, (c, w, h) => {
    c.fillStyle = '#' + new THREE.Color(look.strip).getHexString(); c.fillRect(0, 0, w, h);
    if (kind === 'farm') for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? 'rgba(255,255,220,.10)' : 'rgba(30,50,10,.10)'; c.fillRect(0, i * 64, w, 64); }
    for (let i = 0; i < 14000; i++) { c.fillStyle = R() < 0.5 ? 'rgba(0,0,0,.09)' : 'rgba(255,255,255,.09)'; const s = kind === 'river' ? 1 + R() * 3 : 1.4; c.fillRect(R() * w, R() * h, s, s); }
  }, 1, Math.max(1, Math.round(strip / 110)));
  const s = new THREE.Mesh(new THREE.PlaneGeometry(W, strip + 14), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 })); s.rotation.x = -Math.PI / 2; s.position.set(0, 0.0, -strip / 2 + 7); s.receiveShadow = true; g.add(s);
  const white = mat(0xf4f4ec, 0.8);
  if (look.paved) for (let z = 30; z < strip - 20; z += 40) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 18), white); l.rotation.x = -Math.PI / 2; l.position.set(0, 0.05, -z); g.add(l); }
  else for (let z = 0; z <= strip; z += 25) [-1, 1].forEach((sd) => { const m = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.5, 8), white); m.position.set(sd * W / 2, 0.25, -z); g.add(m); });
  for (let z = 100; z < strip; z += 100) [-1, 1].forEach((sd) => { const b = textSprite(String(z), '#1c2417', '#f3f4ea', 3.6); b.position.set(sd * (W / 2 + 3.4), 1.7, -z); g.add(b); g.add(box(0.1, 1, 0.1, white, sd * (W / 2 + 3.4), 0.4, -z - 0.05)); });
  const list = [];
  if (kind !== 'river' || true) for (let i = 0; i < 46; i++) list.push([-46 + i * 2.05 + R(), -strip - 3 - R() * 9, TREE * (i % 3 === 1 ? 1 : 0.86 + R() * 0.13), 0.8 + R() * 0.35]);
  for (let i = 0; i < 430; i++) { const sd = R() < 0.5 ? -1 : 1, z = 160 - R() * (strip + 900); list.push([sd * (46 + R() * R() * 520), z, 7 + R() * 9, 0.8 + R() * 0.4]); }
  if (kind === 'river') { const w = new THREE.Mesh(new THREE.PlaneGeometry(46, 6000), new THREE.MeshStandardMaterial({ color: 0x3d7f93, roughness: 0.12, metalness: 0.1 })); w.rotation.x = -Math.PI / 2; w.position.set(38, -0.04, 0); g.add(w); for (let i = list.length - 1; i >= 46; i--) if (list[i][0] > 8 && list[i][0] < 66) list[i][0] += 60; }
  if (kind === 'farm') { const b = new THREE.Group(), red = mat(0xa33a28, 0.8), rf = mat(0x565b57, 0.7); b.add(box(11, 5, 16, red, 0, 2.5, 0)); const sh = new THREE.Shape(); sh.moveTo(-6, 0); sh.lineTo(0, 4.2); sh.lineTo(6, 0); const r = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 17, bevelEnabled: false }), rf); r.position.set(0, 5, -8.5); r.castShadow = true; b.add(r); b.add(box(4, 3.6, 0.1, mat(0xe9e4d4), 0, 1.8, 8.05)); b.position.set(-36, 0, -70); b.rotation.y = 0.5; g.add(b); }
  g.add(trees(look, list));
  // the line the aircraft has to clear
  const gate = new THREE.Mesh(new THREE.PlaneGeometry(60, 0.22), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide })); gate.position.set(0, TREE, -strip); g.add(gate); g.userData.gate = gate;
  return g;
}

/** A fair-weather cloud: billows from noise in five sizes, thin at the rim, white where the sun falls and grey below. */
function cumulus(seed) {
  const R = rand(seed), G = 64, grid = Float32Array.from({ length: G * G }, R), S = 200;
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), at = (p, q) => grid[(p & 63) + (q & 63) * G]; return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; };
  const billow = (x, y) => { let v = 0, k = 0.5, f = 1; for (let o = 0; o < 5; o++) { v += k * noise(x * f + 9 * o, y * f + 5 * o); k *= 0.5; f *= 2.1; } return v / 0.97; };
  const lobes = Array.from({ length: 6 }, (_, i) => [0.24 + 0.52 * i / 5 + 0.05 * (R() - 0.5), 0.56 - 0.16 * R(), 0.13 + 0.09 * R()]);      // heaps side by side on one flat base
  return canvasTexture(S, S, (c) => {
    const im = c.createImageData(S, S), d = im.data, body = (x, y) => Math.max(...lobes.map(([a, b, r]) => 1 - Math.hypot((x - a) / r, (y - b) / (y > b ? r * 0.8 : r * 1.25)) * 0.62)) + 1.05 * (billow(x * 7 + seed, y * 7) - 0.5);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = i / S, y = j / S, q = body(x, y), k = 4 * (j * S + i), rim = Math.min(1, 9 * Math.min(x, 1 - x, y, 1 - y)); if (q <= 0.28) { d[k] = d[k + 1] = d[k + 2] = 255; continue; }
      const thick = Math.min(1, (q - 0.28) / 0.5), lit = Math.max(0, Math.min(1, 0.62 + 1.5 * (q - body(x - 0.02, y - 0.03)) * -1 + 0.55 * (0.58 - y))), w = 196 + 59 * lit;
      d[k] = w; d[k + 1] = Math.min(255, w + 3); d[k + 2] = Math.min(255, w + 9); d[k + 3] = 255 * rim * thick * thick * (3 - 2 * thick);
    }
    c.putImageData(im, 0, 0);
  });
}
/** Farmland from above, one square of TILE metres that repeats: fields between hedges, woods, lanes and farms. */
const TILE = 2400, WIDE = 36000;
function farmland() {
  const R = rand(97), S = 2048, px = S / TILE, n = 2 * Math.PI / S, pick = (a) => a[Math.floor(R() * a.length)];
  const warp = (x, y) => [x + 26 * Math.sin(2 * n * y + 1) + 12 * Math.sin(5 * n * y + x * n), y + 24 * Math.sin(2 * n * x + 2) + 13 * Math.sin(4 * n * x + 3 * n * y)];   // no straight grid
  const CROP = ['#7d9549', '#879f50', '#6f8b45', '#768f4b', '#94a65b', '#8b9c55', '#a9ad68', '#bcae6e', '#c2b277', '#998a63', '#62803f', '#6a8a48'], cells = [];
  (function split(a, b, c, d, deep) {
    const w = c - a, h = d - b; if (deep > 1 && w * h < (0.7 + 2.2 * R()) * 40000 * px * px) { cells.push({ a, b, c, d, wood: R() < 0.11, crop: pick(CROP), along: w > h }); return; }
    const k = 0.36 + 0.28 * R(); if (w * (0.8 + 0.4 * R()) > h) { split(a, b, a + w * k, d, deep + 1); split(a + w * k, b, c, d, deep + 1); } else { split(a, b, c, b + h * k, deep + 1); split(a, b + h * k, c, d, deep + 1); }
  })(0, 0, S, S, 0);
  return canvasTexture(S, S, (c) => {
    const near = (x, y, r, f) => { for (const i of [-S, 0, S]) for (const j of [-S, 0, S]) if (x + i > -r && x + i < S + r && y + j > -r && y + j < S + r) f(x + i, y + j); };   // whatever crosses an edge comes in again on the other side
    const side = (p, q) => Array.from({ length: 9 }, (_, i) => warp(p[0] + (q[0] - p[0]) * i / 8, p[1] + (q[1] - p[1]) * i / 8));
    const edge = (o) => [...side([o.a, o.b], [o.c, o.b]), ...side([o.c, o.b], [o.c, o.d]), ...side([o.c, o.d], [o.a, o.d]), ...side([o.a, o.d], [o.a, o.b])];
    const path = (pts, i, j) => { c.beginPath(); pts.forEach(([x, y], k) => (k ? c.lineTo(x + i, y + j) : c.moveTo(x + i, y + j))); };
    const tree = (x, y, r) => near(x, y, 12, (X, Y) => { c.fillStyle = 'rgba(28,38,20,.42)'; c.beginPath(); c.arc(X + r * 0.8, Y - r * 0.7, r, 0, 7); c.fill(); c.fillStyle = pick(['#4b6536', '#54703b', '#435b31', '#5b7540']); c.beginPath(); c.arc(X, Y, r, 0, 7); c.fill(); c.fillStyle = 'rgba(190,205,130,.2)'; c.beginPath(); c.arc(X - r * 0.3, Y + r * 0.3, r * 0.5, 0, 7); c.fill(); });
    for (const o of cells) {
      const pts = edge(o), mx = (o.a + o.c) / 2, my = (o.b + o.d) / 2, big = Math.max(o.c - o.a, o.d - o.b), marks = [...Array(7)].map(() => [o.a + R() * (o.c - o.a), o.b + R() * (o.d - o.b), big * (0.15 + 0.3 * R()), R() < 0.5 ? '40,55,20' : '235,230,170']);
      near(mx, my, big, (X, Y) => {
        const i = X - mx, j = Y - my; c.save(); path(pts, i, j); c.closePath(); c.clip(); c.fillStyle = o.wood ? '#42592f' : o.crop; c.fillRect(o.a + i - 60, o.b + j - 60, o.c - o.a + 120, o.d - o.b + 120);
        if (!o.wood) {
          marks.forEach(([x, y, r, k]) => { const q = c.createRadialGradient(x + i, y + j, 0, x + i, y + j, r); q.addColorStop(0, `rgba(${k},.13)`); q.addColorStop(1, `rgba(${k},0)`); c.fillStyle = q; c.fillRect(x + i - r, y + j - r, 2 * r, 2 * r); });
          c.lineWidth = 1.2; c.strokeStyle = 'rgba(50,55,25,.16)'; for (let k = 7; k < (o.along ? o.d - o.b : o.c - o.a) + 40; k += 11) { path(o.along ? side([o.a - 30, o.b + k - 20], [o.c + 30, o.b + k - 20]) : side([o.a + k - 20, o.b - 30], [o.a + k - 20, o.d + 30]), i, j); c.stroke(); }
        }
        c.restore(); path(pts, i, j); c.closePath(); c.lineWidth = 2.6; c.strokeStyle = 'rgba(66,86,44,.85)'; c.stroke();
      });
    }
    // two lanes that run right across, farms beside them, then the trees on top
    const lane = [[0, 0, S, 0], [0, 0, 0, S]]; lane.forEach(([a, b, x, y]) => { const pts = Array.from({ length: 65 }, (_, i) => warp(a + x * i / 64, b + y * i / 64)); for (const i of [-S, 0, S]) for (const j of [-S, 0, S]) { path(pts, i, j); c.lineWidth = 5; c.strokeStyle = '#bdb69f'; c.stroke(); c.lineWidth = 1; c.strokeStyle = 'rgba(90,100,60,.5)'; c.stroke(); } });
    for (let k = 0; k < 9; k++) { const across = k % 2, t = R() * S, [x, y] = across ? warp(26, t) : warp(t, 26), n = 3 + Math.floor(R() * 4); for (let i = 0; i < n; i++) { const u = x + (R() - 0.3) * 60, v = y + (R() - 0.3) * 60, w = 9 + R() * 10, h = 7 + R() * 5, turn = pick([0, 1.57]) + 0.2, roof = pick(['#a4614a', '#96584a', '#8d8f8c', '#b4b2aa']); near(u, v, 20, (X, Y) => { c.save(); c.translate(X + 3, Y - 3); c.rotate(turn); c.fillStyle = 'rgba(28,34,20,.45)'; c.fillRect(-w / 2, -h / 2, w, h); c.restore(); c.save(); c.translate(X, Y); c.rotate(turn); c.fillStyle = roof; c.fillRect(-w / 2, -h / 2, w, h); c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(-w / 2, 0, w, h / 2); c.restore(); }); } for (let i = 0; i < 9; i++) tree(x + (R() - 0.5) * 90, y + (R() - 0.5) * 90, 3 + R() * 2.5); }
    for (const o of cells) {
      if (o.wood) for (let y = o.b; y < o.d; y += 6.5) for (let x = o.a; x < o.c; x += 6.5) { const [X, Y] = warp(x + R() * 5, y + R() * 5); tree(X, Y, 3.4 + R() * 2); }
      else if (R() < 0.75) { const pts = edge(o).slice(0, R() < 0.5 ? 18 : 9); for (let i = 1; i < pts.length; i++) for (let k = 0; k < 5; k++) if (R() < 0.42) { const f = (k + R()) / 5; tree(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f, 2 + R() * 2.2); } }
    }
  }, WIDE / TILE, WIDE / TILE);
}

const HIGH = 900, CLOUD = 0.9;   // m above the land in level flight; how thick the clouds are
/** High air: land or sea far below and clouds that drift past. */
function buildSky(kind) {
  const look = LOOK[kind], g = new THREE.Group(), R = rand(31), below = new THREE.Group();
  const far = kind === 'country', gr = far ? new THREE.Mesh(new THREE.PlaneGeometry(WIDE, WIDE), new THREE.MeshStandardMaterial({ map: farmland(), roughness: 1 })) : ground(look, 11); if (far) gr.rotation.x = -Math.PI / 2;
  if (kind === 'ocean') { gr.material.roughness = 0.35; gr.material.map.repeat.set(60, 60); } below.add(gr); if (kind !== 'ocean') { const h = hills(look, kind, 9); if (far) h.scale.set(3.6, 2, 3.6); below.add(h); } g.add(below);
  const puffs = [3, 17, 40].map(cumulus);
  const clouds = []; for (let i = 0; i < 46; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffs[i % 3], transparent: true, opacity: CLOUD, depthWrite: false, toneMapped: false, fog: false })); const w = 90 + R() * 220; s.scale.set(w, w * 0.55, 1); s.position.set((R() - 0.5) * 1500, -40 - R() * 130, -1500 + R() * 1900); g.add(s); clouds.push(s); }
  g.userData = { below, clouds, tex: gr.material.map };
  return g;
}

export function createWorld(view) {
  const { scene, renderer, sun } = view;
  const base = { env: scene.environment, bg: scene.background, fog: scene.fog, exp: renderer.toneMappingExposure, sun: sun.intensity, sunPos: sun.position.clone(), sunCol: sun.color.clone() };
  const lights = scene.children.filter((o) => o.isLight && o !== sun), li = lights.map((l) => l.intensity);
  const cache = {}; let now = null, sky = null, env = {};
  const pmrem = new THREE.PMREMGenerator(renderer);
  function reflections(kind) {   // soft reflections of the place itself: bright panels in the hangar, sky outside
    if (env[kind]) return env[kind];
    const s = new THREE.Scene();
    if (kind === 'hangar') { s.background = new THREE.Color(0x5d6258); const p = (w, h, x, y, z, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); }; p(30, 9, 0, 5, -14, 3.2); p(5, 22, -8, 9, 0, 3.6); p(5, 22, 8, 9, 0, 3.6); p(12, 3, 0, 8, 16, 2.2); const f = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: 0x77796f })); f.rotation.x = -Math.PI / 2; f.position.y = -3; s.add(f); }
    else { const d = dome(LOOK[kind]); d.scale.setScalar(0.01); s.add(d); const f = new THREE.Mesh(new THREE.CircleGeometry(60, 24), new THREE.MeshBasicMaterial({ color: LOOK[kind].land })); f.rotation.x = -Math.PI / 2; f.position.y = -4; s.add(f); }
    env[kind] = pmrem.fromScene(s, 0.03, 0.1, 100).texture; return env[kind];
  }
  function clear() { if (now) scene.remove(now); if (sky) scene.remove(sky); now = sky = null; }
  function place(kind, group, floorY) {
    clear(); now = group; now.position.y = floorY; scene.add(now); scene.environment = reflections(kind === 'hangar' ? 'hangar' : kind);
    lights.forEach((l) => { l.intensity = kind === 'hangar' ? 0.25 : l.isDirectionalLight ? 0 : 0.5; });   // outside only the sun shines: a second lamp left a white patch on the wing
    if (kind === 'hangar') { sky = dome(LOOK.farm); scene.add(sky); scene.background = null; scene.fog = new THREE.Fog(LOOK.farm.low, 500, 5200); scene.environmentIntensity = 0.62; sun.intensity = 3.1; sun.color.set(0xfff4df); sun.position.set(-7, 15, -11); renderer.toneMappingExposure = 1.0; }
    else { const k = LOOK[kind]; sky = dome(k); scene.add(sky); scene.background = new THREE.Color(k.low); scene.fog = new THREE.Fog(k.low, ...(k.fog || (kind === 'alps' ? [1800, 9500] : [700, 5200]))); scene.environmentIntensity = 0.7; sun.intensity = 3; sun.color.set(k.sun); renderer.toneMappingExposure = 0.95; }
    sun.target.position.set(0, 0, 3);
  }
  return {
    TREE,
    /** How far the land has slid past, in repeats of its picture. */
    get at() { return now && now.userData.tex ? now.userData.tex.offset.clone() : null; },
    /** Is a camera at x, y, z in the hangar, clear of walls, roof and floor? With door it may also stand outside, looking in. */
    inside: (x, y, z, floor, door) => Math.abs(x) <= HW - 1 && z <= Z1 - 1.5 && z >= (door ? -30 : Z0 + 0.8) && y - floor >= 0.35 && y - floor <= roofY(x) - 0.9,
    hangar(floorY) { cache.hangar = cache.hangar || buildHangar(); place('hangar', cache.hangar, floorY); },
    field(kind, strip, floorY) { const id = kind + strip; cache[id] = cache[id] || buildField(kind, strip); place(kind, cache[id], floorY); return now; },
    sky(kind) { const id = 'sky' + kind; cache[id] = cache[id] || buildSky(kind); place(kind, cache[id], 0); now.userData.clouds.forEach((c) => { c.material.opacity = CLOUD; }); return now; },
    /** The high air over farmland flows by dx, dz metres past an aircraft that stays where it is. Clouds keep below it and fade where they leave and enter, and close to the camera. */
    flow(dx, dz) {
      const u = now.userData, eye = view.camera.position, wrap = (v, R) => v - 2 * R * Math.round(v / (2 * R)), T = TILE; u.below.position.y = -HIGH; u.tex.offset.x = (u.tex.offset.x - dx / T) % 1; u.tex.offset.y = (u.tex.offset.y + dz / T) % 1;
      u.clouds.forEach((c) => { const p = c.position; p.set(wrap(p.x + dx, 750), Math.min(p.y, -25 - 0.28 * c.scale.x), wrap(p.z + dz, 950)); c.material.opacity = CLOUD * (1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(p.x) / 750, Math.abs(p.z) / 950), 0.75, 1)) * THREE.MathUtils.smoothstep(p.distanceTo(eye), 0.7 * c.scale.x, 1.9 * c.scale.x); });
    },
    /** Keep the sun's shadow and the sky centred on a moving aircraft. */
    follow(p) { if (now === cache.hangar) now.userData.front.visible = view.camera.position.z > Z0 + 0.5; const o = now === cache.hangar ? new THREE.Vector3(-7, 15, -14) : new THREE.Vector3(-14, 17, 6); sun.target.position.copy(p); sun.position.copy(p).add(o); if (sky) sky.position.set(p.x, 0, p.z); },
    /** Lights down in the hangar so that the smoke shows. */
    dim(on) { if (now !== cache.hangar) return; scene.environmentIntensity = on ? 0.2 : 0.62; sun.intensity = on ? 0.5 : 3.1; lights.forEach((l) => { l.intensity = on ? 0.12 : 0.25; }); },
    /** Time of day for long flights: 0 = noon, 1 = night. */
    night(f) { if (!sky) return; const k = LOOK.ocean, u = sky.material.uniforms; u.top.value.set(k.top).lerp(new THREE.Color(0x0c1a33), f); u.low.value.set(k.low).lerp(new THREE.Color(f < 0.99 ? 0xd98f5e : 0x24364f), Math.min(1, f * 1.2)).lerp(new THREE.Color(0x24364f), Math.max(0, f * 1.6 - 0.6)); scene.fog.color.copy(u.low.value); sun.intensity = 3 * (1 - 0.8 * f); scene.environmentIntensity = 0.7 * (1 - 0.7 * f); now.userData.clouds.forEach((c) => { c.material.color.setScalar(1 - 0.72 * f); }); },
    /** Back to the engineering bench: everything as it was. */
    bench() { clear(); scene.environment = base.env; scene.background = base.bg; scene.fog = base.fog; scene.environmentIntensity = 1; renderer.toneMappingExposure = base.exp; sun.intensity = base.sun; sun.position.copy(base.sunPos); sun.color.copy(base.sunCol); sun.target.position.set(0, 0, 0); lights.forEach((l, i) => { l.intensity = li[i]; }); },
  };
}

// What a crash looks like. A violent one breaks the aircraft into nose, middle, tail and wings, which tumble, dig in and
// slide to a stop (how they move: debris.js), with torn-off scraps, marks in the ground, fire and smoke, or spray over
// water. After a gentle one the aircraft slides on its belly, or comes down on water in one piece (hydro.js).
import * as THREE from "three";
import { AIRFRAME_POINTS, dcm, eulerFromQuat } from "./physics.js";
import { curvatureDrop } from "./geo.js";
import { Part, Scraps, Slide, thrown, together, rnd } from "./debris.js";
import { Ditching } from "./hydro.js";
import { Foam, Spray } from "./foam.js";
import { pointsOn, boxesOf, around as whole } from "./solid.js";

const PUFFS = 700, SCRAPS = 170, TRACK = 900, LOGS = 160;

/** Billows for the smoke: noise in five sizes in one small picture that repeats without a seam, evened out to 0..1. */
function billows() {
  const S = 128, v = new Float32Array(S * S), d = new Uint8Array(S * S);
  for (let n = 4, k = 1; n <= 64; n *= 2, k *= 0.55) {
    const g = Float32Array.from({ length: n * n }, Math.random), at = (i, j) => g[(i % n) + (j % n) * n];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x * n / S, w = y * n / S, i = Math.floor(u), j = Math.floor(w), a = (u - i) ** 2 * (3 - 2 * (u - i)), b = (w - j) ** 2 * (3 - 2 * (w - j)); v[x + y * S] += k * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b); }
  }
  const lo = v.reduce((a, b) => Math.min(a, b)), hi = v.reduce((a, b) => Math.max(a, b)); v.forEach((x, i) => { d[i] = 255 * (x - lo) / (hi - lo); });
  const t = new THREE.DataTexture(d, S, S, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

/** Fire, smoke, dust and spray: one cloud of soft points. Fire adds light, the rest covers what is behind it. */
class Puffs {
  constructor(scene) {
    const g = this.geo = new THREE.BufferGeometry(); this.list = []; this.at = 0;
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3)); g.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(PUFFS * 4), 4)); g.setAttribute("look", new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 1 }, uDay: { value: 1 }, uBillow: { value: billows() } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 tint; attribute vec3 look; uniform float uScale; varying vec4 vT; varying vec2 vL;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() { vec4 mvPosition = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mvPosition; gl_PointSize = min(900., look.x * uScale / max(1., -mvPosition.z)); vT = tint; vL = look.yz;
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `uniform float uDay; uniform sampler2D uBillow; varying vec4 vT; varying vec2 vL;
        #include <common>
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          vec2 p = gl_PointCoord * 2. - 1.; float r = length(p), u = vL.x * 6.283, c = texture2D(uBillow, mat2(cos(u), sin(u), -sin(u), cos(u)) * p * .4 + vL.x * vec2(7.1, 3.7)).r; if (r > 1.) discard;
          float a = smoothstep(0., .8, (1. - r) * (.05 + 2.7 * c) - .1) * vT.a;      // ragged, and gone before the edge of the point
          vec3 col = vL.y > .5 ? vT.rgb : vT.rgb * uDay * (.45 + 1.1 * c - .25 * p.y);
          gl_FragColor = vec4(col * a, vL.y > .5 ? a * .25 : a);
        }`,
    });
    this.mesh = new THREE.Points(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.visible = false; scene.add(this.mesh);
  }
  add(p) { if (this.list.length < PUFFS) this.list.push(p); else { this.list[this.at] = p; this.at = (this.at + 1) % PUFFS; } }
  clear() { this.list = []; this.mesh.visible = false; }
  update(dt, wind, camera, height, day) {
    const L = this.list = this.list.filter(p => (p.age += dt) < p.life); this.mesh.visible = L.length > 0; if (!L.length) return;
    for (const p of L) {
      const drag = Math.exp(-dt * p.drag); p.v[0] = wind[0] + (p.v[0] - wind[0]) * drag; p.v[2] = wind[2] + (p.v[2] - wind[2]) * drag; p.v[1] = p.rise + (p.v[1] - p.rise) * drag - p.fall * dt;
      for (let i = 0; i < 3; i++) p.x[i] += p.v[i] * dt; if (p.x[1] < p.floor) { p.x[1] = p.floor; p.v[1] = Math.abs(p.v[1]) * 0.2; }
    }
    const e = camera.position, far = p => (p.x[0] - e.x) ** 2 + (p.x[1] - e.y) ** 2 + (p.x[2] - e.z) ** 2; L.forEach(p => { p.d = far(p); }); const S = [...L].sort((a, b) => b.d - a.d), { position, tint, look } = this.geo.attributes;
    S.forEach((p, i) => { const f = p.age / p.life, a = p.alpha * Math.min(1, f * 12) * (1 - f) ** 1.3; position.setXYZ(i, ...p.x); tint.setXYZW(i, p.rgb[0] * (p.fire ? 1 - f * 0.3 : 1), p.rgb[1] * (p.fire ? 1 - f * 0.75 : 1), p.rgb[2] * (p.fire ? 1 - f : 1), a); look.setXYZ(i, p.size + (p.grow - p.size) * Math.sqrt(f), p.seed, p.fire ? 1 : 0); });
    position.needsUpdate = tint.needsUpdate = look.needsUpdate = true; this.geo.setDrawRange(0, S.length); this.mat.uniforms.uScale.value = height / (2 * Math.tan(camera.fov * Math.PI / 360)); this.mat.uniforms.uDay.value = day;
  }
}

/** Torn-off metal: one shape, drawn many times. */
class Metal {
  constructor(scene) {
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, -0.5, 0.1, 0.12, -0.42, 0.06, 0.1, 0.5, -0.42, 0, 0.34, 0.5, -0.02, -0.2, 0.44, 0.05, 0.46], 3)); g.setIndex([0, 2, 1, 0, 3, 2, 1, 5, 4, 1, 2, 5]);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, flatShading: true, roughness: 0.55, metalness: 0.35 }), SCRAPS); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.visible = false; scene.add(this.mesh); this.scraps = new Scraps(); this.live = false;
  }
  clear() { this.scraps.clear(); this.mesh.count = 0; this.mesh.visible = false; this.live = false; }
  throw(...a) {
    this.scraps.throw(...a); const c = new THREE.Color(), L = this.scraps.list; L.length = Math.min(L.length, SCRAPS);
    L.forEach((p, i) => { const t = p.tone; this.mesh.setColorAt(i, t < 0.45 ? c.setRGB(0.05, 0.05, 0.05) : t < 0.8 ? c.setRGB(0.42, 0.43, 0.44) : c.setRGB(0.75, 0.76, 0.76)); }); this.mesh.count = L.length; this.mesh.visible = L.length > 0; this.live = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt, field) {
    if (!this.live) return; this.scraps.update(dt, field); const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), x = new THREE.Vector3(), s = new THREE.Vector3();
    this.scraps.list.forEach((p, i) => this.mesh.setMatrixAt(i, m.compose(x.set(...p.x), q.setFromEuler(e.set(...p.turn)), s.set(p.size, p.size, p.size * p.slim * 1.6)))); this.mesh.instanceMatrix.needsUpdate = true; this.live = this.scraps.list.some(p => !p.still);
  }
}

/** Trees that were knocked over: they fall away from what struck them. */
class Logs {
  constructor(scene) {
    const g = new THREE.BufferGeometry(), P = [], C = [], ring = (y0, r0, y1, r1, n, rgb) => { for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832, k = i % 2 ? 0.75 : 1.1, c = (y, r, t) => { P.push(Math.cos(t) * r, y, Math.sin(t) * r); C.push(...rgb.map(v => v * k)); }; c(y0, r0, a); c(y1, r1, a); c(y0, r0, b); c(y0, r0, b); c(y1, r1, a); c(y1, r1, b); } };
    ring(0, 0.017, 0.9, 0.006, 6, [0.24, 0.16, 0.1]); [[0.2, 0.15, 0.42, 0.05], [0.36, 0.13, 0.58, 0.045], [0.52, 0.11, 0.74, 0.035], [0.68, 0.08, 0.88, 0.025], [0.83, 0.05, 1, 0.004]].forEach(([a, r, b, s], i) => ring(a, r, b, s, 9, [0.075 + 0.01 * i, 0.13 + 0.012 * i, 0.04]));
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals(); this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1 }), LOGS); this.mesh.frustumCulled = false; scene.add(this.mesh); this.clear();
  }
  clear() { this.list = []; this.mesh.count = 0; this.mesh.visible = false; }
  add(x, y, z, h, way) { if (this.list.length < LOGS) this.list.push({ x, y, z, h, way: way + rnd(-0.5, 0.5), a: rnd(0.35, 0.6), w: rnd(0.5, 1.2), end: rnd(1.46, 1.54), turn: rnd(0, 6) }); this.mesh.count = this.list.length; this.mesh.visible = true; }
  update(dt) {
    if (!this.list.some(l => l.a < l.end) && this.done === this.list.length) return; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), r = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3(), x = new THREE.Vector3(), s = new THREE.Vector3();
    this.list.forEach((l, i) => { if (l.a < l.end) { l.w += 1.5 * 9.81 / l.h * Math.sin(l.a) * dt; l.a = Math.min(l.end, l.a + l.w * dt); } q.setFromAxisAngle(axis.set(Math.sin(l.way), 0, -Math.cos(l.way)), l.a).multiply(r.setFromAxisAngle(up, l.turn)); this.mesh.setMatrixAt(i, m.compose(x.set(l.x, l.y + 0.3, l.z), q, s.set(l.h, l.h, l.h))); }); this.mesh.instanceMatrix.needsUpdate = true; this.done = this.list.length;
  }
}

/** Scraped ground, 8 m of it, that repeats along the way: ragged at the sides, with streaks and clods. */
function scraped() {
  const W = 64, H = 256, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"), im = g.createImageData(W, H), wave = (y, k) => Math.sin(2 * Math.PI * y / H * k + k * 1.7) / 3, streak = Array.from({ length: W }, () => 0.55 + 0.45 * Math.random());
  for (let y = 0; y < H; y++) { const l = 0.16 + 0.05 * (wave(y, 3) + wave(y, 7) + wave(y, 16)), r = 0.84 + 0.05 * (wave(y, 4) + wave(y, 9) + wave(y, 19)); for (let x = 0; x < W; x++) { const u = (x + 0.5) / W, e = Math.min(u - l, r - u) * 9 + 0.7 * (Math.random() - 0.5), k = 4 * (y * W + x); im.data[k] = im.data[k + 1] = im.data[k + 2] = 150 + 105 * Math.random(); im.data[k + 3] = 255 * Math.max(0, Math.min(1, e)) * streak[x] * (0.8 + 0.2 * Math.random()); } }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

/** What the wreck leaves on the ground: a burnt patch where it struck, furrows where the parts slid, and their shadows. */
class Marks {
  constructor(scene, floor) {
    this.scene = scene; this.floor = floor; const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), spot = (x, y, r, a) => { const f = g.createRadialGradient(x, y, 0, x, y, r); f.addColorStop(0, `rgba(255,255,255,${a})`); f.addColorStop(0.5, `rgba(255,255,255,${a * 0.6})`); f.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = f; g.fillRect(0, 0, 128, 128); };
    spot(64, 64, 60, 0.85); this.soft = new THREE.CanvasTexture(c.cloneNode()); this.soft.image.getContext("2d").drawImage(c, 0, 0); for (let i = 0; i < 46; i++) { const a = i * 2.399, r = 8 + 40 * ((i * 0.618) % 1); spot(64 + r * Math.cos(a), 64 + r * Math.sin(a), 6 + 12 * ((i * 0.37) % 1), 0.4); } this.burnt = new THREE.CanvasTexture(c);
    this.shade = new THREE.MeshBasicMaterial({ map: this.soft, color: 0, transparent: true, opacity: 0.55, depthWrite: false }); this.square = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const geo = this.geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRACK * 18), 3)); geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(TRACK * 24), 4)); geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(TRACK * 12), 2));
    this.track = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: scraped(), vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide })); this.track.frustumCulled = false; this.track.renderOrder = 10; scene.add(this.track); this.clear();
  }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); this.track.visible = false; if (this.patch) { this.scene.remove(this.patch); this.patch.geometry.dispose(); this.patch.material.dispose(); this.patch = null; } }
  /** A burnt patch, longer along the way the aircraft came. It follows the ground. */
  burn(at, vel, r, light) {
    const V = Math.hypot(vel.x, vel.z), g = new THREE.PlaneGeometry(2, 2, 14, 14).rotateX(-Math.PI / 2), p = g.attributes.position, d = V > 1 ? [vel.x / V, vel.z / V] : [1, 0], far = r * Math.min(2.2, 1 + V / 120);
    for (let i = 0; i < p.count; i++) { const a = p.getX(i) * far + far * 0.35, b = p.getZ(i) * r, x = at.x + d[0] * a - d[1] * b, z = at.z + d[1] * a + d[0] * b; p.setXYZ(i, x, this.floor(x, z) + 0.13, z); }
    this.patch = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.burnt, color: light ? 0x2c241a : 0x0b0a09, transparent: true, opacity: light ? 0.75 : 0.9, depthWrite: false, side: THREE.DoubleSide })); this.patch.frustumCulled = false; this.patch.renderOrder = 10; this.scene.add(this.patch);
  }
  /** The next piece of a furrow, from the last point of this part to where it is now. */
  furrow(p, x, z, wide, hard, day) {
    const l = p.last; if (!l) { p.last = { x, z, a: 0 }; return; } const s = Math.hypot(x - l.x, z - l.z); if (s < 1.4) return; if (s > 12 || this.n >= TRACK) { p.last = { x, z, a: 0 }; return; }
    const nx = -(z - l.z) / s * wide, nz = (x - l.x) / s * wide, a = 0.9 * Math.min(1, p.part.speed / 14), { position: P, color: C, uv: U } = this.geo.attributes, v0 = l.v ?? 0, v1 = v0 + s / 8, k = this.n++ * 6, rgb = (hard ? [0.05, 0.05, 0.05] : [0.17, 0.12, 0.075]).map(v => v * day);
    const old = l.edge ?? [[l.x + nx, l.z + nz], [l.x - nx, l.z - nz]], now = [[x + nx, z + nz], [x - nx, z - nz]]; [[old[0], l.a, 0, v0], [old[1], l.a, 1, v0], [now[0], a, 0, v1], [old[1], l.a, 1, v0], [now[1], a, 1, v1], [now[0], a, 0, v1]].forEach(([q, o, u, v], i) => { U.setXY(k + i, u, v); P.setXYZ(k + i, q[0], this.floor(q[0], q[1]) + 0.12, q[1]); C.setXYZW(k + i, ...rgb, o); });
    p.last = { x, z, a, v: v1, edge: now }; P.needsUpdate = C.needsUpdate = U.needsUpdate = true; this.geo.setDrawRange(0, this.n * 6); this.track.visible = true;
  }
}

const DRY = [0.42, 0.37, 0.3], TOLD = 0.35;
/** The copy of a material for a torn piece: through the cut one looks at primed metal, not into a black hole. */
function open(from, m) {
  const one = from.side === THREE.FrontSide; m.customProgramCacheKey = () => `${from.customProgramCacheKey()}|cut${+one}`;
  m.onBeforeCompile = function (sh, r) { from.onBeforeCompile.call(this, sh, r); if (one) sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(0.17, 0.18, 0.11);"); };
}

export class Wreck {
  /** ground(N, E) -> drawn height. */
  constructor(scene, ground) {
    this.scene = scene; this.ground = ground; const floor = (x, z) => ground(-z, x); this.puffs = new Puffs(scene); this.metal = new Metal(scene); this.logs = new Logs(scene); this.marks = new Marks(scene, floor); this.foam = new Foam(scene); this.drops = new Spray(scene);
    this.pieces = []; this.shed = []; this.on = false; this.slide = null; this.fires = []; this.t = this.knock = 0; this.field = { ground: floor };
  }
  clear() { this.hull = null; this.next = []; for (const p of this.pieces) this.drop(p); this.pieces = []; this.puffs.clear(); this.metal.clear(); this.logs.clear(); this.marks.clear(); this.foam.clear(); this.drops.clear(); this.on = false; this.slide = null; this.fires = []; this.t = this.knock = 0; }
  /** Everything, with the wings that broke off in flight. */
  reset() { this.clear(); for (const p of this.shed) this.drop(p); this.shed = []; }
  drop(p) { this.scene.remove(p.mesh); if (p.dark) this.scene.remove(p.dark); p.mats?.forEach(m => m.dispose()); }
  floor(p) { return this.ground(-p.z, p.x); }

  /** What stands around a part: looked up again when it has moved on. O: obstacles.js. */
  around(O, water, wind, wave = null) {
    const seen = { x: 1e9, z: 0, list: [], built: [] }, look = p => { if (O && Math.hypot(p[0] - seen.x, p[2] - seen.z) > 10) { seen.x = p[0]; seen.z = p[2]; seen.list = O.within(-p[2], p[0], 26); seen.built = seen.list.filter(o => !o.tree); } }, find = p => { look(p); return O ? O.hit(-p[2], p[0], p[1] + curvatureDrop(-p[2], p[0]), seen.list) : null; };
    const pool = { N: 1e9, E: 0, is: false }, wet = (N, E) => { if (Math.abs(N - pool.N) + Math.abs(E - pool.E) > 1.5) { pool.N = N; pool.E = E; pool.is = !!water?.(N, E); } return pool.is; };      // asking the map is slow: once for each 1.5 m
    return { ground: this.field.ground, wind, wet, wave: wave && ((x, z) => wave(-z, x)), water: (x, z) => wet(-z, x), top: (p, corner) => { if (!corner) look(p); if (!seen.built.length) return null; const h = O.roof(-p[2], p[0], seen.built); return h === null ? null : h - curvatureDrop(-p[2], p[0]); }, wood: p => !!find(p)?.tree, near: (p, r) => { find(p); return seen.list.filter(o => o.tree && Math.hypot(o.E - p[0], o.N + p[2]) < r && p[1] + curvatureDrop(o.N, o.E) < o.base + o.wall); } };
  }
  /** Trees in the way of a heavy, fast part are knocked over, and each one takes some of its speed. */
  through(p) {
    const m = p.part, V = m.speed; if (!this.fell || V < 9) return; const r = Math.min(m.half[0], m.half[1]) + 0.6, way = Math.atan2(m.v[2], m.v[0]);
    for (const o of p.field.near(m.x, r)) { if (0.5 * m.load * V * V < 25000 * (o.wall / 15) ** 2 || o.wall < 3) continue; this.logs.add(o.E, o.base - curvatureDrop(o.N, o.E), -o.N, o.wall, way); this.fell(o); m.brake(0.1 * Math.min(2.6, Math.max(0.6, 200 / m.load))); this.knock = Math.max(this.knock, 0.5); }
  }
  /**
   * A wing that came off in flight. mesh: the outer part, already where the aircraft wears it; plane: the aircraft; of(x, y): whether
   * a point of the aircraft belongs to the part; worn: the same part on the aircraft, where it is one of its own; v: its speed; up, out: how it leaves, in the aircraft's axes; load: kg for each m².
   */
  lose(mesh, plane, { side, up, v, load, of, worn = null, skip = null }, about) {
    plane.updateMatrixWorld(true); mesh.updateMatrixWorld(true); const back = plane.matrixWorld.clone().invert(), q = plane.quaternion, own = []; let P = drawn(mesh, back, 0.12);
    for (let i = 0; i < P.length; i += 3) if (of(P[i], P[i + 1])) own.push(P[i], P[i + 1], P[i + 2]); P = own; if (!P.length) return;
    const boxes = boxesOf(P, 6), box = whole(boxes), hold = new THREE.Group(); hold.position.set(...box.c).applyQuaternion(q).add(plane.position); hold.quaternion.copy(q); this.scene.add(hold); hold.updateMatrixWorld(true); hold.attach(mesh);
    // it folds about the break: the tip goes the way of the load, so its middle leaves with half the speed of the tip
    const turn = 3.2 * up, w = new THREE.Vector3(-side * turn, 0, rnd(-0.4, 0.4)).applyQuaternion(q), go = new THREE.Vector3(0, side * 2.5, -turn * box.h[1]).applyQuaternion(q);
    this.shed.push({ mesh: hold, part: new Part({ half: box.h, x: hold.position.toArray(), q: q.toArray(), v: v.map((k, i) => k + go.getComponent(i)), w: w.toArray(), load, boxes: boxes.map(b => ({ c: b.c.map((k, i) => k - box.c[i]), h: b.h })) }), field: this.around(about.obstacles, about.water, about.wind, about.wave) });
    // the aircraft it has left is as solid as the part
    // (it is measured in the next pictures, one step in each, so that the flight does not stutter)
    this.hull = null; let rest;
    this.next = [
      () => { plane.updateMatrixWorld(true); const mine = drawn(plane, plane.matrixWorld.clone().invert(), 0.2, [skip, worn]); rest = []; for (let i = 0; i < mine.length; i += 3) if (worn || !of(mine[i], mine[i + 1])) rest.push(mine[i], mine[i + 1], mine[i + 2]); },
      () => { this.hull = { fixed: true, x: plane.position.toArray(), q: plane.quaternion.toArray(), v, w: [0, 0, 0], boxes: boxesOf(rest, 16) }; this.was = [...this.hull.x]; },
    ];
  }

  /**
   * plane: the drawn aircraft. x: its state. how: what flight.js reports. lost: the wing that is gone already. skip: what must
   * not appear in the pieces. obstacles, water, wave, runway: what is around. load: mass for each m² of wing. craft: what it is, for hydro.js.
   */
  start(plane, x, how, { lost = 0, skip = null, obstacles = null, water = null, runway = null, fell = null, wind = [0, 0, 0], wave = null, fuel = true, load = 100, craft = {} } = {}) {
    this.clear(); this.on = true; this.craft = craft; this.kind = how.kind; this.runway = runway; this.fell = fell; const vel = new THREE.Vector3(how.v[1], -how.v[2], -how.v[0]);
    if (!how.violent) { this.belly = { part: null }; this.slide = this.belly.part = how.kind === "water" ? new Ditching({ x, ...craft }) : new Slide({ v: how.v, up: -how.v[2], e: eulerFromQuat(x), load }); const mine = this.around(obstacles, water, wind); this.way = { wave, wind: [-wind[2], wind[0], 0], ground: (N, E) => this.ground(N, E) + curvatureDrop(N, E), water: mine.wet, runway, hit: (N, E, h) => { const p = [E, h - curvatureDrop(N, E), -N];      // its state counts heights without the curve of the earth
      return mine.wood(p) ? "tree" : (mine.top(p) ?? -1e9) > p[1] ? "building" : null; } }; return; }
    const [nose, tail, left] = AIRFRAME_POINTS, half = Math.abs(left[1]), r = Math.max(0.8, 0.13 * half), x1 = 0.42 * nose[0], x2 = 0.45 * tail[0], sink = how.kind === "water", fast = how.V > 85, mid = (r + half) / 2;
    // each piece: the box of the aircraft it keeps, [x from, to, y from, to], the side it is on, and how heavy it is for its size
    const cut = [[x1, 99, -r, r, 0, 1.4], [x2, x1, -r, r, 0, 1.1], [-99, x2, -99, 99, 0, 0.45], ...[1, -1].flatMap(s => (fast ? [[r, mid], [mid, 99]] : [[r, 99]]).map(([a, b]) => [x2, 99, ...(s > 0 ? [a, b] : [-b, -a]), s, 0.25]))];
    plane.updateMatrixWorld(true); const boxes = measure(plane, skip, cut), q = plane.quaternion, n = this.upright(plane.position), V = vel.toArray(), w = Math.min(7, 1 + how.V * 0.05);
    cut.forEach(([xa, xb, ya, yb, side, heavy], i) => {
      const { box, solid } = boxes[i]; if (side && side === lost || !solid.length) return;
      const own = [[1, 0, 0, -xa], [-1, 0, 0, xb], [0, 1, 0, -ya], [0, -1, 0, yb]], planes = own.map(() => new THREE.Plane()), copies = new Map(), mesh = new THREE.Group(), body = new THREE.Group(), centre = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).multiplyScalar(0.46);
      for (const c of plane.children) if (c !== skip) body.add(c.clone());
      body.traverse(o => {
        if (!o.material) return; if (o.material.transparent && o.material.opacity < 0.6 && !o.material.map) { o.visible = false; return; }
        if (!copies.has(o.material)) { const m = o.material.clone(); open(o.material, m); m.clippingPlanes = planes; m.clipIntersection = false; m.side = THREE.DoubleSide; if (!sink && m.color) m.color.multiplyScalar(side ? 0.85 : 0.66); copies.set(o.material, m); }      // four planes for each piece, so that all of them share one program
        o.material = copies.get(o.material); o.castShadow = false;
      });
      body.position.copy(centre).negate(); mesh.add(body); this.scene.add(mesh); const at = centre.clone().applyQuaternion(q).add(plane.position), out = centre.clone().applyQuaternion(q).normalize();
      const part = new Part({ half: size.toArray(), x: at.toArray(), q: q.toArray(), v: thrown(V, n, sink ? "ground" : how.kind, out.toArray(), !!side), w: [rnd(-w, w), rnd(-w, w) * 0.6, rnd(-w, w)], load: heavy * load, floats: heavy < 0.5, boxes: solid.map(b => ({ c: b.c.map((k, j) => k - centre.getComponent(j)), h: b.h })) }), field = this.around(obstacles, water, wind, wave);
      if (how.kind === "building" && how.V > 1) for (let k = 0; k < 24; k++) { const top = field.top(part.x); if (top === null || part.x[1] > top - 1.5) break; for (const j of [0, 2]) part.x[j] -= V[j] / how.V; }      // back out of the wall it struck
      const dark = new THREE.Mesh(this.marks.square, this.marks.shade); dark.renderOrder = 11; dark.matrixAutoUpdate = false; this.scene.add(dark); this.pieces.push({ mesh, own, planes, mats: [...copies.values()], part, field, side, dark });
    });
    this.pieces.forEach(p => this.put(p)); const at = plane.position, floor = this.floor(at), burst = Math.min(1, how.V / 60), size = Math.max(0.7, half / 6), high = how.kind === "ground" ? n : [0, 1, 0]; this.field = { ...this.around(obstacles, water, wind) };
    if (sink) for (let i = 0; i < 26; i++) { const a = rnd(0, 6.283), d = Math.sqrt(Math.random()) * 4 * size, go = rnd(1, 7) * burst; this.foam.add(at.x + Math.cos(a) * d, floor, at.z + Math.sin(a) * d, rnd(1.2, 3) * size, { grow: rnd(1, 2.4), life: rnd(14, 34), alpha: rnd(0.5, 1), v: [Math.cos(a) * go + vel.x * 0.15, Math.sin(a) * go + vel.z * 0.15] }); }
    this.metal.throw(Math.round((sink ? 18 : 40) + 110 * Math.min(1, how.V / 200)), at.toArray(), V, high, how.kind === "water" ? "ground" : how.kind);
    if (sink) { this.spray(at, floor, 90, burst * Math.min(2, size)); return; }
    if (at.y - floor < 6 * size) this.marks.burn(at, vel, Math.min(26, 5 * size * (0.6 + how.V / 110)), !fuel);
    this.fires = fuel ? this.pieces.filter(p => !p.side).slice(0, 2).map(p => ({ p, left: 14, rate: 0 })) : [];
    for (let i = 0; i < 70 * (0.4 + 0.6 * burst); i++) { const a = rnd(0, 6.283), s = rnd(2, 16) * (0.5 + burst); if (fuel) this.puffs.add({ x: [at.x, at.y, at.z], v: [Math.cos(a) * s + vel.x * 0.25, rnd(2, 14), Math.sin(a) * s + vel.z * 0.25], age: -rnd(0, 0.25), life: rnd(0.7, 2), size: 2, grow: rnd(6, 13) * Math.min(2, size), drag: 1.6, rise: 3, fall: 0, floor, alpha: 0.9, rgb: [1, rnd(0.5, 0.75), 0.22], fire: true, seed: Math.random() }); }
    for (let i = 0; i < 60; i++) this.smoke(at, floor, vel, how.kind === "ground" || !fuel ? DRY : [0.16, 0.15, 0.15], rnd(5, 12));
  }
  /** The ground's upright at p, east, up and south. */
  upright(p) { const g = this.field.ground, a = (g(p.x + 6, p.z) - g(p.x - 6, p.z)) / 12, b = (g(p.x, p.z + 6) - g(p.x, p.z - 6)) / 12, l = Math.hypot(a, 1, b); return [-a / l, 1 / l, -b / l]; }
  smoke(at, floor, vel, rgb, life, k = 1) { const a = rnd(0, 6.283), s = rnd(1, 9) * k; this.puffs.add({ x: [at.x + rnd(-2, 2) * k, at.y, at.z + rnd(-2, 2) * k], v: [Math.cos(a) * s + vel.x * 0.2, rnd(1, 9) * k, Math.sin(a) * s + vel.z * 0.2], age: 0, life, size: 3 * k, grow: rnd(9, 20) * k, drag: 1.1, rise: rnd(1.5, 4) * k, fall: 0, floor, alpha: 0.55, rgb, fire: false, seed: Math.random() }); }
  /** Water thrown up where something falls in: n sheets, k: how hard. */
  spray(at, floor, n, k) {
    for (let i = 0; i < 3 * n; i++) { const a = rnd(0, 6.283), o = Math.random(), s = (1.5 + 11 * o) * k; this.drops.add([at.x + Math.cos(a) * rnd(0, 2.5), floor + 0.2, at.z + Math.sin(a) * rnd(0, 2.5)], [Math.cos(a) * s, rnd(4, 21) * k * (1.15 - 0.6 * o), Math.sin(a) * s], rnd(0.35, 0.9) * (0.5 + 0.6 * k), rnd(1, 2.2) + k, floor, rnd(0.5, 0.95)); }
    for (let i = 0; i < n / 7; i++) { const a = rnd(0, 6.283), s = rnd(1, 6) * k; this.puffs.add({ x: [at.x + rnd(-2, 2), floor + 1, at.z + rnd(-2, 2)], v: [Math.cos(a) * s, rnd(2, 9) * k, Math.sin(a) * s], age: 0, life: rnd(1.6, 3), size: 3, grow: rnd(7, 13) * k, drag: 1.2, rise: 0, fall: 1.5, floor, alpha: 0.22, rgb: [0.93, 0.96, 0.98], fire: false, seed: Math.random() }); }      // fine mist
  }

  /** The drawing follows the part. */
  put(p) {
    p.mesh.position.set(...p.part.x); p.mesh.quaternion.set(...p.part.q); if (!p.planes) return; const body = p.mesh.children[0]; p.mesh.updateMatrixWorld(true); p.planes.forEach((c, i) => c.set(new THREE.Vector3(...p.own[i].slice(0, 3)), p.own[i][3]).applyMatrix4(body.matrixWorld));
    // its shadow, as large as the part seen from above, along the slope below it
    const m = p.mesh.position, h = this.floor(m), up = Math.max(0, m.y - h), [a, b, c] = p.part.half, e = p.mesh.matrixWorld.elements, X = new THREE.Vector3(e[0], 0, e[2]).multiplyScalar(a), Y = new THREE.Vector3(e[4], 0, e[6]).multiplyScalar(b), Z = new THREE.Vector3(e[8], 0, e[10]).multiplyScalar(c), long = [X, Y, Z].sort((i, j) => j.length() - i.length()), u = long[0].length() > 0.05 ? long[0].clone().normalize() : new THREE.Vector3(1, 0, 0), side = new THREE.Vector3(-u.z, 0, u.x);
    const L = [X, Y, Z].reduce((s, v) => s + Math.abs(v.dot(u)), 0) * 1.25 + 0.2, W = [X, Y, Z].reduce((s, v) => s + Math.abs(v.dot(side)), 0) * 1.25 + 0.2, n = new THREE.Vector3(...this.upright(m)), tilt = v => v.addScaledVector(new THREE.Vector3(0, 1, 0), -(v.x * n.x + v.z * n.z) / n.y); p.dark.visible = up < 25 && !p.field.water?.(m.x, m.z); const f = 1 - Math.min(0.9, up / 25);
    p.dark.matrix.makeBasis(tilt(u.multiplyScalar(L * f)), n, tilt(side.multiplyScalar(W * f))).setPosition(m.x, h + 0.14, m.z); p.dark.matrixWorldNeedsUpdate = true;
  }
  /** Moves the parts by dt. They push each other away, and a lost wing also strikes the aircraft it came from. */
  tumble(dt, plane) {
    const all = [...this.shed, ...this.pieces].filter(p => p.part), h = this.hull; if (!all.some(p => !p.part.still)) return;
    if (!h || !plane || this.on) { together(all, dt); if (plane && !this.on) this.next?.shift()?.(); return; }
    const from = this.was, to = plane.position.toArray(); h.q = plane.quaternion.toArray(); h.v = to.map((k, i) => (k - from[i]) / Math.max(dt, 1e-3)); together(all, dt, [h], f => { h.x = from.map((k, i) => k + (to[i] - k) * f); }); h.x = to; this.was = to;
  }
  /** Moves everything by dt. x: the aircraft's state, moved along while it slides. Returns a violent hit during the slide, or null. knock: how loud the last blows were, 0 to 1. */
  update(dt, x, wind, camera, height, day, plane = null) {
    const live = this.pieces.filter(p => !p.part.still); this.tumble(dt, plane);
    this.knock = 0; for (const p of this.shed) if (!p.part.still) { this.knock = Math.max(this.knock, Math.min(0.5, p.part.hard / 40)); this.put(p); }
    if (!this.on) return null; this.t += dt; let again = null;
    if (this.slide && !this.slide.still) again = this.sliding(dt, x);
    for (const p of this.pieces) {
      const m = p.part; if (m.still && !live.includes(p)) continue; this.through(p); this.put(p); const at = p.mesh.position, h = this.floor(at), V = m.speed, wet = p.field.water?.(at.x, at.z), low = at.y - h < Math.max(...m.half) + 1; this.knock = Math.max(this.knock, Math.min(1, m.hard / 30));
      if (wet) { if (m.hard > 9 && low && !p.splash) { p.splash = true; this.spray(at, h, 24, Math.min(1.3, m.hard / 40)); } if (low && V > 1.5 && Math.random() < dt * Math.min(7, V)) this.foam.add(at.x, h, at.z, rnd(0.5, 1) * Math.min(2.5, m.half[0]), { life: rnd(8, 18), grow: 1.6, v: [m.v[0] * 0.2, m.v[2] * 0.2] }); continue; }
      if (m.hard > 5 && low) for (let i = 0; i < Math.min(7, m.hard / 4); i++) this.smoke(at, h, { x: m.v[0], z: m.v[2] }, DRY, rnd(1.5, 4), 0.8);
      if (m.touch && V > 2) { const hard = !!this.runway?.(-at.z, at.x); this.marks.furrow(p, at.x, at.z, Math.min(1.6, 0.35 * Math.min(m.half[0], m.half[1]) + 0.2), hard, 0.35 + 0.65 * day); if (V > 5 && Math.random() < dt * Math.min(26, V)) this.smoke(at, h, { x: m.v[0], z: m.v[2] }, hard ? [0.5, 0.5, 0.5] : DRY, rnd(1.2, 3.2), 0.6); } else p.last = null;
    }
    this.metal.update(dt, this.field); this.logs.update(dt); this.foam.update(dt); this.drops.update(dt, wind, camera);
    for (const f of this.fires) {
      if ((f.left -= dt) < -60) continue; const m = f.p.mesh.position, fl = m.y - 0.5, burning = f.left > 0; f.rate += dt * (burning ? 16 : 4);
      while (f.rate > 1) { f.rate--; if (burning && Math.random() < 0.6) this.puffs.add({ x: [m.x + rnd(-1.4, 1.4), m.y - 0.3, m.z + rnd(-1.4, 1.4)], v: [rnd(-1, 1), rnd(2, 5), rnd(-1, 1)], age: 0, life: rnd(0.5, 1.1), size: 2.4, grow: 1, drag: 1, rise: 5, fall: 0, floor: fl, alpha: 0.85, rgb: [1, rnd(0.5, 0.7), 0.2], fire: true, seed: Math.random() });
        else this.puffs.add({ x: [m.x, m.y + 1.5, m.z], v: [rnd(-1, 1), rnd(3, 6), rnd(-1, 1)], age: 0, life: rnd(7, 13), size: 2.5, grow: rnd(12, 22), drag: 0.6, rise: burning ? 4 : 2, fall: 0, floor: fl, alpha: burning ? 0.6 : 0.3, rgb: burning ? [0.12, 0.12, 0.12] : [0.4, 0.4, 0.4], fire: false, seed: Math.random() }); }
    }
    this.puffs.update(dt, wind, camera, height, day); if (this.knock < TOLD) this.knock = 0; return again;
  }
  /** In one piece, on its belly or afloat, until it stops or meets something. */
  sliding(dt, x) {
    if (this.slide instanceof Ditching) return this.afloat(dt, x);
    const s = this.slide, was = s.afloat, again = s.move(dt, x, this.way), V = s.speed, at = { x: x[1], y: -x[2] - 0.6 - curvatureDrop(x[0], x[1]), z: -x[0] }, h = this.floor(at);
    if (s.afloat && !was) {      // from the shore into the water: from here on it swims
      const C = dcm(x), v = [...s.v, 0], y = [...x]; for (let i = 0; i < 3; i++) { y[3 + i] = C[3 * i] * v[0] + C[3 * i + 1] * v[1] + C[3 * i + 2] * v[2]; y[6 + i] = 0; }
      this.slide = this.belly.part = new Ditching({ x: y, ...this.craft, wheels: false }); return null;
    }
    if (!s.afloat && s.touch && V > 4) {
      const hard = !!this.runway?.(x[0], x[1]), way = { x: s.v[1], z: -s.v[0] }; if (Math.random() < dt * (hard ? 9 : 16)) this.smoke(at, h, way, hard ? [0.55, 0.55, 0.55] : [0.45, 0.4, 0.33], rnd(1.2, 2.8), hard ? 0.4 : 0.6);
      if (hard && V > 9) for (let n = 0; n < 3; n++) if (Math.random() < dt * 40) this.puffs.add({ x: [at.x + rnd(-1, 1), h + 0.1, at.z + rnd(-1, 1)], v: [way.x * 0.7 + rnd(-3, 3), rnd(0.5, 4), way.z * 0.7 + rnd(-3, 3)], age: 0, life: rnd(0.25, 0.7), size: 0.3, grow: 0.12, drag: 0.8, rise: 0, fall: 9, floor: h, alpha: 1, rgb: [1, 0.75, 0.35], fire: true, seed: Math.random() });      // sparks on the concrete
      this.marks.furrow(this.belly, at.x, at.z, 0.45, hard, 1);
    }
    return again;
  }
  /** In one piece on the water: the forces are in hydro.js, here is the white water that goes with them. */
  afloat(dt, x) {
    const s = this.slide, again = s.move(dt, x, this.way), [vN, vE, vD] = s.v, V = Math.hypot(vN, vE), C = dcm(x), north = -vN, top = this.floor({ x: x[1], z: -x[0] }), dir = V > 0.5 ? [vE / V, north / V] : [1, 0];
    for (const p of s.parts) {      // every part that cuts the surface throws water, the more the faster
      const k = p.k, was = p.was ?? 0; p.was = k; if (!(k > 0.02 && k < 0.98)) continue; const X = x[1] + C[1] * p.r[0] + C[4] * p.r[1] + C[7] * p.r[2], Z = -(x[0] + C[0] * p.r[0] + C[3] * p.r[1] + C[6] * p.r[2]), fall = Math.max(0, vD), wide = p.hull ? p.R : 0.4 * p.c, hit = was < 0.02 ? Math.min(6, (V + 3 * fall) / 6) : 0;
      const n = 5 * hit + dt * Math.max(0, V - 2) * (p.hull ? 6 : 3) * Math.min(1, 3 * k) * (1 + 0.7 * Math.min(5, s.load)); for (let i = Math.floor(n + Math.random()); i > 0; i--) {
        const side = Math.random() < 0.5 ? -1 : 1, out = rnd(0.12, 0.38) * V + rnd(0, 1.5) + fall, ahead = rnd(0.15, 0.6) * V, size = Math.min(2, wide); this.drops.add([X - dir[1] * side * wide * rnd(0.6, 1.1) + rnd(-0.5, 0.5), top + 0.1, Z + dir[0] * side * wide * rnd(0.6, 1.1) + rnd(-0.5, 0.5)], [dir[0] * ahead - dir[1] * side * out, rnd(0.08, 0.3) * V + rnd(0.5, 1.5) + 0.8 * fall, dir[1] * ahead + dir[0] * side * out], rnd(0.22, 0.5) * size, rnd(0.6, 1.3) + 0.012 * V, top, rnd(0.5, 0.95));
      }
      if (Math.random() < dt * (V > 1.2 ? Math.min(3, 0.4 + V * 0.2) : 0.03) * (p.hull ? 1 : 0.5) + 0.2 * hit) this.foam.add(X + rnd(-1, 1) * wide, top, Z + rnd(-1, 1) * wide, rnd(0.7, 1.3) * Math.max(0.5, wide), { life: rnd(8, 20), grow: rnd(0.8, 2), alpha: Math.min(0.95, 0.35 + V / 25), v: [dir[0] * V * 0.12, dir[1] * V * 0.12] });
    }
    // the white trail: churned water from the whole width of the hull, one patch after the other along the way
    const wet = s.parts.filter(p => p.hull && p.k > 0.02), R = Math.max(...s.parts.map(p => p.hull ? p.R : 0)), back = wet.reduce((a, p) => !a || p.r[0] < a.r[0] ? p : a, null), step = 0.55 * R; if (back && V > 2) for (this.trail = Math.min(12, (this.trail ?? 0) + V * dt / step); this.trail > 1; this.trail--) {
      const q = back.r, off = rnd(-2, 2) * R, on = this.trail * step; this.foam.add(x[1] + C[1] * q[0] + C[7] * q[2] - dir[0] * on - dir[1] * off, top, -(x[0] + C[0] * q[0] + C[6] * q[2]) - dir[1] * on + dir[0] * off, rnd(0.9, 1.6) * R, { life: rnd(14, 34), grow: rnd(0.6, 1.5), alpha: Math.min(1, 0.4 + V / 25), v: [dir[0] * V * 0.05, dir[1] * V * 0.05] });
    }
    return again;
  }
  /** Where the camera looks: the middle of the fuselage pieces, or the aircraft. */
  focus(plane) { const b = this.pieces[1] ?? this.pieces[0]; return b ? b.mesh.position : plane.position; }
  /** The wheels are gone: it lies on its belly. */
  get folded() { return !!this.slide && !this.slide.legs?.length; }
  /** Nothing moves any more. */
  get rest() { return this.slide ? this.slide.still || !!this.slide.settled : this.pieces.every(p => p.part.still); }
}
/** Points on everything solid that is drawn in o, brought into other axes by the matrix `back`. */
function drawn(o, back, step, skip = []) {
  const list = [], m = new THREE.Matrix4(), look = c => { if (skip.includes(c) || !c.visible) return; const g = c.isMesh && !c.userData.blur && c.geometry?.attributes.position, w = [c.material].flat()[0]; if (g && !(w?.transparent && w.opacity < 0.6 && !w.map)) list.push({ position: g, index: c.geometry.index, m: m.multiplyMatrices(back, c.matrixWorld).elements.slice() }); c.children.forEach(look); };
  look(o); return pointsOn(list, step);
}
/** An aircraft as boxes, for Flight.boxes(): its body, and one outer wing that stands for both. skip: what must not count (cabin, wheels, propeller); half: half the span, tail: x of its end. */
export function solidOf(plane, skip, half, tail) {
  plane.updateMatrixWorld(true); const P = drawn(plane, plane.matrixWorld.clone().invert(), 0.2, skip), body = [], wing = []; for (let i = 0; i < P.length; i += 3) { const y = Math.abs(P[i + 1]); if (y > 0.4 * half && P[i] > 0.5 * tail) wing.push(P[i], y, P[i + 2]); else body.push(P[i], P[i + 1], P[i + 2]); }
  const list = (points, most) => boxesOf(points, most).map(b => [...b.c, ...b.h]); return { body: list(body, 18), wing: list(wing, 8) };
}
/** How large each piece of the aircraft is: the box around what is drawn in it, in the aircraft's own axes, and the smaller boxes that others strike. */
function measure(plane, skip, cut) {
  const P = drawn(plane, plane.matrixWorld.clone().invert(), 0.2, [skip]), own = cut.map(() => []); for (let i = 0; i < P.length; i += 3) { const k = cut.findIndex(([a, b, c, d]) => P[i] >= a && P[i] < b && P[i + 1] >= c && P[i + 1] < d); if (k >= 0) own[k].push(P[i], P[i + 1], P[i + 2]); }
  return own.map(list => { const solid = boxesOf(list, 6), box = new THREE.Box3(); if (solid.length) { const w = whole(solid), v = new THREE.Vector3(...w.c), h = new THREE.Vector3(...w.h); box.set(v.clone().sub(h), v.add(h)); } return { box, solid }; });
}

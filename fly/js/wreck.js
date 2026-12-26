// What a crash looks like. A violent one breaks the aircraft into nose, middle, tail and wings, which tumble, bounce
// and slide to a stop, with fire and smoke, or spray over water. After a gentle one the aircraft slides on its belly.
import * as THREE from "three";
import { AIRFRAME_POINTS, GEAR, dcm, eulerFromQuat, quatFromEuler } from "./physics.js";

const G = 9.81, PUFFS = 700, rnd = (a, b) => a + Math.random() * (b - a);

/** Fire, smoke, dust and spray: one cloud of soft points. Fire adds light, the rest covers what is behind it. */
class Puffs {
  constructor(scene) {
    const g = this.geo = new THREE.BufferGeometry(); this.list = []; this.at = 0;
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3)); g.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(PUFFS * 4), 4)); g.setAttribute("look", new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 1 }, uDay: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 tint; attribute vec3 look; uniform float uScale; varying vec4 vT; varying vec2 vL;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() { vec4 mvPosition = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mvPosition; gl_PointSize = min(900., look.x * uScale / max(1., -mvPosition.z)); vT = tint; vL = look.yz;
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `uniform float uDay; varying vec4 vT; varying vec2 vL;
        #include <common>
        #include <logdepthbuf_pars_fragment>
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
        void main() {
          #include <logdepthbuf_fragment>
          vec2 p = gl_PointCoord * 2. - 1.; float r = length(p); if (r > 1.) discard;
          vec2 q = p * 2.2 + vL.x * 37.; float c = n(q) * .6 + n(q * 2.3) * .4, a = (1. - smoothstep(.15, 1., r + (c - .5) * .9)) * vT.a;
          vec3 col = vL.y > .5 ? vT.rgb : vT.rgb * uDay * (.72 + .5 * c - .25 * p.y);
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

export class Wreck {
  /** ground(N, E) -> drawn height. solid(point), given at the start of each crash, is the top of the building there, or null. */
  constructor(scene, ground) { this.scene = scene; this.ground = ground; this.puffs = new Puffs(scene); this.pieces = []; this.on = false; this.slide = null; }
  clear() { for (const p of this.pieces) { this.scene.remove(p.mesh); p.mats.forEach(m => m.dispose()); } this.pieces = []; this.puffs.clear(); this.on = false; this.slide = null; this.fires = []; this.t = 0; }

  /** plane: the drawn aircraft. x: its state. how: what flight.js reports. skip: what must not appear in the pieces. */
  start(plane, x, how, { lost = 0, skip = null, solid = null, inWay = null, fuel = true } = {}) {
    this.clear(); this.on = true; this.solid = solid; this.inWay = inWay; this.kind = how.kind; const vel = new THREE.Vector3(how.v[1], -how.v[2], -how.v[0]);
    if (!how.violent && how.kind !== "water") { this.slide = { v: [how.v[0], how.v[1]], yaw: rnd(-0.25, 0.25), e: eulerFromQuat(x) }; return; }
    const [nose, tail, left] = AIRFRAME_POINTS, half = Math.abs(left[1]), r = Math.max(0.8, 0.13 * half), x1 = 0.42 * nose[0], x2 = 0.45 * tail[0], sink = how.kind === "water";
    // each piece: the box of the aircraft it keeps, [x from, to, y from, to], and its middle
    const cut = [[x1, 99, -r, r, (x1 + nose[0]) / 2, 0], [x2, x1, -r, r, (x1 + x2) / 2, 0], [-99, x2, -99, 99, (x2 + tail[0]) / 2, 0], [x2, 99, r, 99, left[0], (r + half) / 2, 1], [x2, 99, -99, -r, left[0], -(r + half) / 2, -1]];
    const q = plane.quaternion, away = how.kind === "building" ? 0.22 : how.kind === "tree" ? 0.55 : 0.6;
    plane.updateMatrixWorld(true);
    for (const [xa, xb, ya, yb, mx, my, side] of cut) {
      if (side && side === lost) continue;
      const own = [[1, 0, 0, -xa], [-1, 0, 0, xb], [0, 1, 0, -ya], [0, -1, 0, yb]].filter(p => Math.abs(p[3]) < 90), planes = own.map(() => new THREE.Plane()), copies = new Map(), mesh = new THREE.Group(), body = new THREE.Group(), mid = new THREE.Vector3(mx, my, side ? left[2] * 0.5 : 0);
      for (const c of plane.children) if (c !== skip) body.add(c.clone());
      body.traverse(o => { if (!o.material) return; if (o.material.transparent && o.material.opacity < 0.6 && !o.material.map) { o.visible = false; return; } if (!copies.has(o.material)) { const m = o.material.clone(); m.clippingPlanes = planes; m.clipIntersection = false; m.side = THREE.DoubleSide; if (!sink && m.color) m.color.multiplyScalar(0.55); copies.set(o.material, m); } o.material = copies.get(o.material); o.castShadow = false; });
      body.position.copy(mid).negate(); mesh.add(body); mesh.quaternion.copy(q); mesh.position.copy(mid).applyQuaternion(q).add(plane.position); this.scene.add(mesh);
      const out = new THREE.Vector3(mx, my, 0).applyQuaternion(q).normalize(), v = vel.clone().multiplyScalar((side ? 1.35 : 1) * away * rnd(0.8, 1.15)); if (how.kind === "building" && !side) v.multiplyScalar(-0.3);
      v.y = Math.abs(vel.y) * 0.25 + rnd(1.5, 6); v.addScaledVector(out, rnd(1, 5)); const w = Math.min(7, 1 + how.V * 0.08);
      this.pieces.push({ mesh, own, planes, mats: [...copies.values()], v, w: new THREE.Vector3(rnd(-w, w), rnd(-w, w) * 0.6, rnd(-w, w)), low: side ? 0.35 : 0.55 * r + 0.25, still: false, side });
    }
    const at = plane.position, floor = this.floor(at), burst = Math.min(1, how.V / 60);
    if (sink) { this.spray(at, floor, 90, burst); return; }
    this.fires = fuel ? this.pieces.filter(p => !p.side).slice(0, 2).map(p => ({ p, left: 14, rate: 0 })) : [];
    for (let i = 0; i < 70 * (0.4 + 0.6 * burst); i++) { const a = rnd(0, 6.283), s = rnd(2, 16) * (0.5 + burst); if (fuel) this.puffs.add({ x: [at.x, at.y, at.z], v: [Math.cos(a) * s + vel.x * 0.25, rnd(2, 14), Math.sin(a) * s + vel.z * 0.25], age: -rnd(0, 0.25), life: rnd(0.7, 2), size: 2, grow: rnd(6, 13), drag: 1.6, rise: 3, fall: 0, floor, alpha: 0.9, rgb: [1, rnd(0.5, 0.75), 0.22], fire: true, seed: Math.random() }); }
    for (let i = 0; i < 60; i++) this.smoke(at, floor, vel, how.kind === "ground" || !fuel ? [0.42, 0.37, 0.3] : [0.16, 0.15, 0.15], rnd(5, 12));
  }
  floor(p) { return this.ground(-p.z, p.x); }
  smoke(at, floor, vel, rgb, life) { const a = rnd(0, 6.283), s = rnd(1, 9); this.puffs.add({ x: [at.x + rnd(-2, 2), at.y, at.z + rnd(-2, 2)], v: [Math.cos(a) * s + vel.x * 0.2, rnd(1, 9), Math.sin(a) * s + vel.z * 0.2], age: 0, life, size: 3, grow: rnd(9, 20), drag: 1.1, rise: rnd(1.5, 4), fall: 0, floor, alpha: 0.55, rgb, fire: false, seed: Math.random() }); }
  spray(at, floor, n, k) { for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), s = rnd(2, 13) * k; this.puffs.add({ x: [at.x + rnd(-3, 3), floor + 0.3, at.z + rnd(-3, 3)], v: [Math.cos(a) * s, rnd(5, 24) * k, Math.sin(a) * s], age: 0, life: rnd(1.4, 3.4), size: 1.2, grow: rnd(4, 9), drag: 0.5, rise: 0, fall: 8, floor, alpha: 0.75, rgb: [0.93, 0.96, 0.98], fire: false, seed: Math.random() }); } }

  /** Moves everything by dt. x: the aircraft's state, moved along while it slides. Returns a violent hit during the slide, or null. */
  update(dt, x, wind, camera, height, day) {
    if (!this.on) return null; this.t += dt; let again = null;
    if (this.slide) again = this.sliding(dt, x);
    for (const p of this.pieces) {
      const m = p.mesh.position, h = this.floor(m) + p.low;
      if (!p.still) {
        p.v.y -= G * dt; const was = m.clone(); m.addScaledVector(p.v, dt);
        const top = this.solid ? this.solid(m) : null;
        if (top !== null && was.y > top - 1.5) { m.y = Math.max(m.y, top + p.low); if (p.v.y < 0) p.v.y *= -0.25; p.v.x *= Math.exp(-dt * 2); p.v.z *= Math.exp(-dt * 2); p.w.multiplyScalar(Math.exp(-dt * 4)); if (Math.abs(p.v.y) < 0.6 && Math.hypot(p.v.x, p.v.z) < 0.5) p.still = true; }      // on a roof
        else if (top !== null) { m.x = was.x; m.z = was.z; p.v.x *= -0.3; p.v.z *= -0.3; }                          // against a wall
        if (m.y < h) {
          if (this.kind === "water") { m.y = Math.max(m.y, h - p.low - 2.5); p.v.x *= Math.exp(-dt * 3); p.v.z *= Math.exp(-dt * 3); p.v.y = Math.max(p.v.y * Math.exp(-dt * 12), -0.15); p.w.multiplyScalar(Math.exp(-dt * 2)); }
          else { m.y = h; if (p.v.y < -4) { p.w.multiplyScalar(0.55); this.smoke(m, h - p.low, p.v, [0.4, 0.35, 0.28], rnd(1.5, 4)); } p.v.y = p.v.y < -1.5 ? -0.28 * p.v.y : 0; const s = Math.hypot(p.v.x, p.v.z), k = Math.max(0, s - 7 * dt) / Math.max(s, 1e-6); p.v.x *= k; p.v.z *= k; p.w.multiplyScalar(Math.exp(-dt * 3.5)); if (s < 0.3 && p.w.length() < 0.25) p.still = true; }
        }
        const w = p.w.length(); if (w > 1e-3) p.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(p.w.clone().multiplyScalar(1 / w), w * dt));
      }
      const body = p.mesh.children[0]; p.mesh.updateMatrixWorld(true); p.planes.forEach((c, i) => c.set(new THREE.Vector3(...p.own[i].slice(0, 3)), p.own[i][3]).applyMatrix4(body.matrixWorld));
    }
    for (const f of this.fires) {
      if ((f.left -= dt) < -60) continue; const m = f.p.mesh.position, fl = m.y - 0.5, burning = f.left > 0; f.rate += dt * (burning ? 16 : 4);
      while (f.rate > 1) { f.rate--; if (burning && Math.random() < 0.6) this.puffs.add({ x: [m.x + rnd(-1.4, 1.4), m.y - 0.3, m.z + rnd(-1.4, 1.4)], v: [rnd(-1, 1), rnd(2, 5), rnd(-1, 1)], age: 0, life: rnd(0.5, 1.1), size: 2.4, grow: 1, drag: 1, rise: 5, fall: 0, floor: fl, alpha: 0.85, rgb: [1, rnd(0.5, 0.7), 0.2], fire: true, seed: Math.random() });
        else this.puffs.add({ x: [m.x, m.y + 1.5, m.z], v: [rnd(-1, 1), rnd(3, 6), rnd(-1, 1)], age: 0, life: rnd(7, 13), size: 2.5, grow: rnd(12, 22), drag: 0.6, rise: burning ? 4 : 2, fall: 0, floor: fl, alpha: burning ? 0.6 : 0.3, rgb: burning ? [0.12, 0.12, 0.12] : [0.4, 0.4, 0.4], fire: false, seed: Math.random() }); }
    }
    this.puffs.update(dt, wind, camera, height, day); return again;
  }
  /** On its belly, slowed by friction, until it stops or meets something. */
  sliding(dt, x) {
    const s = this.slide, V = Math.hypot(...s.v), k = Math.max(0, V - 0.45 * G * dt) / Math.max(V, 1e-6); s.v = s.v.map(v => v * k); x[0] += s.v[0] * dt; x[1] += s.v[1] * dt;
    const f = Math.exp(-dt * 2.2), upside = Math.abs(s.e[0]) > 1.6; s.e[0] = upside ? Math.PI * Math.sign(s.e[0]) + (s.e[0] - Math.PI * Math.sign(s.e[0])) * f : s.e[0] * f; s.e[1] *= f; s.e[2] += s.yaw * dt * Math.min(1, V / 15); x.splice(9, 4, ...quatFromEuler(...s.e)); x.fill(0, 3, 9);
    const C = dcm(x), low = [...AIRFRAME_POINTS, [GEAR.points[1].r[0], 0, GEAR.points[1].r[2] * 0.45]].reduce((m, r) => Math.max(m, C[2] * r[0] + C[5] * r[1] + C[8] * r[2]), -99), rest = -(this.ground(x[0], x[1]) + low); x[2] = Math.min(rest, x[2] + Math.min(rest - x[2], 5 * dt) * (x[2] < rest ? 1 : 0)); if (x[2] > rest) x[2] = rest;
    if (V > 4 && Math.random() < dt * 40) this.smoke({ x: x[1], y: -x[2] - 0.6, z: -x[0] }, -rest - 1.5, { x: s.v[1], z: -s.v[0] }, [0.45, 0.4, 0.33], rnd(1.5, 4));
    if (V < 12 || !this.solid) return null; const q = { x: x[1] + 4 * s.v[1] / V, y: -x[2] + 1, z: -x[0] - 4 * s.v[0] / V }; this.solid(q); const kind = this.inWay(q);       // solid() also looks up what stands here
    return kind ? { kind, v: [...s.v, 0], V, violent: true } : null;
  }
  /** Where the camera looks: the middle of the fuselage pieces, or the aircraft. */
  focus(plane) { const b = this.pieces[1]; return b ? b.mesh.position : plane.position; }
}

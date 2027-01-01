// White water: patches of foam that lie on the surface where something ploughed through it or fell in. They spread, tear open and fade.
import * as THREE from "three";
import { AIR } from "./sky.js";

const MOST = 640;
/** Bubbles and torn holes, in one small picture. */
function bubbles() {
  const S = 128, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"), r = (a, b) => a + Math.random() * (b - a);
  const q = [0, 1, 2].map(() => r(0, 6.283)), edge = a => 0.62 + 0.17 * Math.sin(2 * a + q[0]) + 0.13 * Math.sin(3 * a + q[1]) + 0.08 * Math.sin(5 * a + q[2]);      // no round patches
  for (let i = 0; i < 520; i++) { const a = r(0, 6.283), d = Math.sqrt(Math.random()) * 58 * edge(a), s = r(1, 7) * (1 - d / 90); g.fillStyle = `rgba(255,255,255,${r(0.08, 0.34)})`; g.beginPath(); g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, s, 0, 6.283); g.fill(); }
  g.globalCompositeOperation = "destination-out"; for (let i = 0; i < 150; i++) { const a = r(0, 6.283), d = Math.sqrt(Math.random()) * 60; g.fillStyle = `rgba(0,0,0,${r(0.2, 0.7)})`; g.beginPath(); g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r(1, 5), 0, 6.283); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}

export class Foam {
  constructor(scene) {
    const g = this.geo = new THREE.BufferGeometry(), uv = new Float32Array(MOST * 8), idx = []; for (let i = 0; i < MOST; i++) { uv.set([0, 0, 1, 0, 1, 1, 0, 1], 8 * i); const k = 4 * i; idx.push(k, k + 2, k + 1, k, k + 3, k + 2); }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MOST * 12), 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(MOST * 16), 4)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g); this.ready = false; this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.visible = false; this.scene = scene; this.list = []; this.at = 0;
  }
  clear() { this.list = []; this.mesh.visible = false; }
  /** x, z: where; y: height of the water there; size: half its width at first [m]; grow: how much wider it gets in all; life [s]. */
  add(x, y, z, size, { grow = 2, life = 14, alpha = 0.8, v = [0, 0] } = {}) {
    if (!this.ready) { this.ready = true; this.mesh.material = new THREE.MeshBasicMaterial({ map: bubbles(), vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }); this.scene.add(this.mesh); }
    const p = { x, y, z, size, grow, life, alpha, v, age: 0, turn: Math.random() * 6.283 }; if (this.list.length < MOST) this.list.push(p); else { this.list[this.at] = p; this.at = (this.at + 1) % MOST; }
  }
  update(dt) {
    const L = this.list = this.list.filter(p => (p.age += dt) < p.life); this.mesh.visible = L.length > 0; if (!L.length) return; const { position: P, color: C } = this.geo.attributes, t = AIR.uTint.value, d = 0.9 * (0.1 + 0.9 * AIR.uDay.value);
    L.forEach((p, i) => {
      const f = p.age / p.life, s = p.size * (1 + p.grow * Math.sqrt(f)), a = p.alpha * Math.min(1, p.age * 5) * (1 - f) ** 1.6, c = Math.cos(p.turn) * s, e = Math.sin(p.turn) * s, k = Math.exp(-dt * 0.8); p.v = p.v.map(v => v * k); p.x += p.v[0] * dt; p.z += p.v[1] * dt;
      [[-c + e, -e - c], [c + e, e - c], [c - e, e + c], [-c - e, -e + c]].forEach(([x, z], j) => { P.setXYZ(4 * i + j, p.x + x, p.y + 0.1, p.z + z); C.setXYZW(4 * i + j, t.r * d, t.g * d, t.b * d, a); });
    });
    P.needsUpdate = C.needsUpdate = true; this.geo.setDrawRange(0, 6 * L.length);
  }
}

const DROPS = 1100;
/** A torn sheet of droplets: dense and fine in the middle, single drops around it. */
function droplets() {
  const S = 128, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"), r = (a, b) => a + Math.random() * (b - a), n = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  for (let i = 0; i < 26; i++) { const x = 64 + n() * 30, y = 64 + n() * 30, s = r(6, 17), f = g.createRadialGradient(x, y, 0, x, y, s); f.addColorStop(0, "rgba(255,255,255,.17)"); f.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = f; g.fillRect(0, 0, S, S); }
  for (let i = 0; i < 900; i++) { const x = 64 + n() * 60, y = 64 + n() * 60; if (Math.hypot(x - 64, y - 64) > 61) continue; g.fillStyle = `rgba(255,255,255,${r(0.15, 0.9)})`; g.beginPath(); g.arc(x, y, Math.random() < 0.06 ? r(1, 1.9) : r(0.3, 0.9), 0, 6.283); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return t;
}

/** Thrown water: small sheets of droplets that fly on a curve, stretched the way they move, and fall back as foam. */
export class Spray {
  constructor(scene) {
    const g = this.geo = new THREE.BufferGeometry(), uv = new Float32Array(DROPS * 8), idx = []; for (let i = 0; i < DROPS; i++) { uv.set([0, 0, 1, 0, 1, 1, 0, 1], 8 * i); const k = 4 * i; idx.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(DROPS * 12), 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(DROPS * 16), 4)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g); this.mesh.frustumCulled = false; this.mesh.renderOrder = 21; this.mesh.visible = false; this.scene = scene; this.ready = false; this.list = []; this.at = 0;
  }
  clear() { this.list = []; this.mesh.visible = false; }
  /** x: where, v: how fast [m/s], size: half its width at first [m], floor: height of the water. */
  add(x, v, size, life, floor, alpha = 0.7) {
    if (!this.ready) { this.ready = true; this.mesh.material = new THREE.MeshBasicMaterial({ map: droplets(), vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }); this.scene.add(this.mesh); }
    const p = { x, v, size, life, floor, alpha, age: 0, turn: Math.random() < 0.5 ? -1 : 1 }; if (this.list.length < DROPS) this.list.push(p); else { this.list[this.at] = p; this.at = (this.at + 1) % DROPS; }
  }
  update(dt, wind, camera) {
    const L = this.list = this.list.filter(p => (p.age += dt) < p.life && p.x[1] > p.floor - p.size); this.mesh.visible = L.length > 0; if (!L.length) return; const { position: P, color: C } = this.geo.attributes, t = AIR.uTint.value, d = 0.92 * (0.1 + 0.9 * AIR.uDay.value), e = camera.position, k = Math.exp(-dt * 0.55);
    L.forEach((p, i) => {
      const { x, v } = p; v[1] -= 9.81 * dt; for (let j = 0; j < 3; j++) { const w = j === 1 ? 0 : wind[j]; v[j] = w + (v[j] - w) * k; x[j] += v[j] * dt; }
      // along the way it flies, and across it as the camera sees it
      const V = Math.hypot(...v) || 1, f = p.age / p.life, s = p.size * (1 + 2.6 * Math.sqrt(f)), l = s * (1 + Math.min(1.6, V * 0.07)), a = v.map(c => c / V * l), o = [x[0] - e.x, x[1] - e.y, x[2] - e.z], b = [o[1] * a[2] - o[2] * a[1], o[2] * a[0] - o[0] * a[2], o[0] * a[1] - o[1] * a[0]], B = Math.hypot(...b) || 1; for (let j = 0; j < 3; j++) b[j] *= s * p.turn / B;
      const q = p.alpha * Math.min(1, p.age * 14) * (1 - f) ** 1.2; [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([m, n], j) => { P.setXYZ(4 * i + j, x[0] + m * a[0] + n * b[0], x[1] + m * a[1] + n * b[1], x[2] + m * a[2] + n * b[2]); C.setXYZW(4 * i + j, t.r * d, t.g * d, t.b * d, q); });
    });
    P.needsUpdate = C.needsUpdate = true; this.geo.setDrawRange(0, 6 * L.length);
  }
}

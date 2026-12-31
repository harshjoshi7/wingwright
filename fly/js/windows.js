// What the pilot sees through the windows. The cabin and the nose are laid once, as seen from the pilot's eye, on a coarse
// picture of the directions ahead; after that a look at one cell tells whether a point of the view is glass or cabin.
// The flag over the runway (map.js) uses it, so that it never lies on the panel or on a window post.
import * as THREE from "three";

const CELL = 0.012, U = 2.4, V0 = -1.6, V1 = 1.6, NW = Math.round(2 * U / CELL), NH = Math.round((V1 - V0) / CELL), NEAR = 0.04;      // tangents of the angles from straight ahead

export class Windows {
  /** plane: the aircraft; ready(): whether its cabin has loaded; skip: parts that turn too fast to hide anything. */
  constructor(plane, ready, skip = []) { Object.assign(this, { plane, ready, skip: new Set(skip), on: false, mask: null, todo: null, eye: new THREE.Vector3(...(plane.userData.parts.eye || [1, -0.33, -0.82])) }); this.v = new THREE.Vector3(); this.q = new THREE.Quaternion(); }
  /** Once per picture. inside: the pilot's view is on. The work is spread over some pictures. */
  update(inside, seconds = 0) {
    this.on = inside; if (!inside || this.mask || !this.ready()) return;
    if (!this.todo) { this.grid = new Uint8Array(NW * NH); this.todo = []; const walk = o => { if (!o.visible || this.skip.has(o) || o.userData.r?.t === "spin") return; const m = [o.material].flat()[0]; if (o.isMesh && !(m.transparent && !m.userData.solid)) this.todo.push(o); o.children.forEach(walk); }; walk(this.plane); this.plane.updateMatrixWorld(); this.inv = this.plane.matrixWorld.clone().invert(); this.rel = this.todo.map(o => this.inv.clone().multiply(o.matrixWorld)); }
    const t = performance.now(), most = Math.max(3, seconds * 150); while (performance.now() - t < most) { if (!this.now) { if (!this.todo.length) { this.mask = this.grid; return; } this.now = this.lay(this.todo.pop(), this.rel.pop()); } if (this.now.next().done) this.now = null; }
  }
  *lay(o, m) {
    const p = o.geometry.attributes.position, idx = o.geometry.index, n = p.count, P = new Float32Array(3 * n), v = this.v, e = this.eye; if (!n) return;
    for (let i = 0; i < n; i++) { if (i % 3000 === 2999) yield; v.fromBufferAttribute(p, i).applyMatrix4(m); P[3 * i] = v.y - e.y; P[3 * i + 1] = e.z - v.z; P[3 * i + 2] = v.x - e.x; }      // right, up, ahead
    const N = idx ? idx.count : n; for (let i = 0; i + 2 < N; i += 3) { if (i % 3000 === 2997) yield;
      const t = [0, 1, 2].map(k => { const a = 3 * (idx ? idx.getX(i + k) : i + k); return [P[a], P[a + 1], P[a + 2]]; }); if (t.every(a => a[2] < NEAR)) continue;
      const cut = []; for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; if (a[2] >= NEAR) cut.push(a); if (a[2] >= NEAR !== b[2] >= NEAR) { const f = (NEAR - a[2]) / (b[2] - a[2]); cut.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, NEAR]); } }
      const s = cut.map(a => [(a[0] / a[2] + U) / CELL, (a[1] / a[2] - V0) / CELL]); for (let k = 1; k + 1 < s.length; k++) this.fill(s[0], s[k], s[k + 1]);
    }
  }
  fill(a, b, c) {
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(NW - 1, Math.floor(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(NH - 1, Math.floor(Math.max(a[1], b[1], c[1]))); if (x0 > x1 || y0 > y1) return;
    const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), g = this.grid; if (x1 - x0 < 2 && y1 - y0 < 2) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * NW + x] = 1; return; }
    if (Math.abs(d) < 3 * Math.max(x1 - x0, y1 - y0)) for (const [p, q] of [[a, b], [b, c], [c, a]]) {      // a sliver, such as a thin frame: along its edges, because it may pass between the middles of the cells
      const n = Math.min(4000, Math.ceil(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])))); for (let i = 0; i <= n; i++) { const x = Math.floor(p[0] + (q[0] - p[0]) * i / n), y = Math.floor(p[1] + (q[1] - p[1]) * i / n); if (x >= 0 && y >= 0 && x < NW && y < NH) g[y * NW + x] = 1; }
    }
    if (Math.abs(d) < 1e-9) return;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5 - a[0], py = y + 0.5 - a[1], u = (px * (c[1] - a[1]) - py * (c[0] - a[0])) / d, w = ((b[0] - a[0]) * py - (b[1] - a[1]) * px) / d; if (u >= -0.02 && w >= -0.02 && u + w <= 1.02) g[y * NW + x] = 1; }
  }
  /** Is there glass at a point of the view? x, y: -1 to 1 as in the camera. */
  clear(x, y, camera) {
    if (!this.on) return true; if (!this.mask) return false; const v = this.v.set(x, y, 0.5).unproject(camera).sub(camera.position).applyQuaternion(this.q.copy(this.plane.quaternion).invert());
    if (v.x <= 0.01) return true; const i = Math.floor((v.y / v.x + U) / CELL), j = Math.floor((-v.z / v.x - V0) / CELL); return i < 0 || j < 0 || i >= NW || j >= NH || !this.mask[j * NW + i];
  }
}

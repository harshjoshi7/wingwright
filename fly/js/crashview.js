// The camera after a crash: it circles the wreck and always looks across at it, never down on a map. When a house or
// a hill stands in the way it moves around or comes closer; trees in the way fade (scenery.js). Dragging turns it, the wheel moves it nearer or away.
import * as THREE from "three";

const UPS = [0.32, 0.5, 0.7, 0.92], SIDES = [0, 0.45, -0.45, 0.9, -0.9, 1.5, -1.5, 2.2, -2.2, 3.1], NEAR = [1, 0.6], clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (dt, k) => 1 - Math.exp(-dt * k);

export class CrashView {
  /** floor(x, z): height of the ground. within(x, z, r): what stands there. inside(x, y, z, list): the point is in one of these. */
  constructor(floor, within, inside) { this.floor = floor; this.within = within; this.inside = inside; this.on = false; }
  start(camera, at) {
    const o = camera.position.clone().sub(at); this.on = true; this.at = at.clone(); this.off = o.lengthSq() > 1 ? o : new THREE.Vector3(1, 0.4, 1); this.a = this.want = Math.atan2(this.off.z, this.off.x); this.up = this.wantUp = UPS[0]; this.near = this.wantNear = 1; this.zoomed = 1; this.own = false; this.todo = null; this.wait = 0; this.best = null;
  }
  stop() { this.on = false; }
  /** By hand, in pixels: the wreck follows the mouse. From then on the camera stays where it is put. */
  turn(dx, dy) { if (!this.on) return; if (!this.own) { this.own = true; this.want = this.a; this.wantUp = this.up; } this.want += dx * 0.005; this.wantUp = clamp(this.wantUp + dy * 0.005, 0.03, 1.4); }
  zoom(f) { if (this.on) this.zoomed = clamp(this.zoomed * f, 0.3, 5); }

  point(a, up, r) { return [this.at.x + Math.cos(a) * Math.cos(up) * r, this.at.y + 1 + Math.sin(up) * r, this.at.z + Math.sin(a) * Math.cos(up) * r]; }
  /** How much of the way from the wreck to the camera is free, 0 to 1; -1 when the camera itself would be inside something. */
  open(a, up, r) {
    const [x, y, z] = this.point(a, up, r); if (y < this.floor(x, z) + 1.2) return -1; for (const [i, j, k] of [[0, 0, 0], [3, 0, 0], [-3, 0, 0], [0, 0, 3], [0, 0, -3], [0, -2.5, 0]]) if (this.inside(x + i, y + j, z + k, this.list)) return -1;
    for (let f = 0.12; f < 1; f += 0.055) { const [p, q, s] = this.point(a, up, r * f); if (q < this.floor(p, s) || this.inside(p, q, s, this.list)) return f; } return 1;
  }
  /** Looks for a better place, a few at a time. */
  search(dt, back) {
    if ((this.wait -= dt) > 0) return;
    if (!this.todo) { this.list = this.within(this.at.x, this.at.z, back + 8); this.best = null; this.todo = UPS.flatMap(up => SIDES.flatMap(s => NEAR.map(n => [this.want + s, up, n, Math.abs(s) * 0.45 + (up - UPS[0]) * 1.3 + (1 - n) * 0.9 - (s === 0 && up === this.wantUp && n === this.wantNear ? 0.4 : 0)]))).sort((a, b) => a[3] - b[3]); }
    for (let i = 0; i < 5 && this.todo.length; i++) { const [a, up, n, cost] = this.todo.shift(), f = this.open(a, up, back * n), sum = cost + (f < 1 ? 4 + 4 * (1 - f) : 0); if (!this.best || sum < this.best[3]) this.best = [a, up, n, sum]; if (f === 1) this.todo.length = 0; }
    if (this.todo.length) return; [this.want, this.wantUp, this.wantNear] = this.best; this.todo = null; this.wait = 0.4;
  }
  /** at: the wreck. back: how far away the camera stands [m]. rest: nothing moves any more. */
  update(dt, camera, at, back, rest = false) {
    this.at.lerp(at, ease(dt, 9)); if (this.at.distanceTo(at) > back) this.at.copy(at); if (!this.own) { this.search(dt, back); if (rest) this.want += dt * 0.05; }
    const k = ease(dt, this.own ? 14 : 2.2), r = back * this.zoomed; this.a += (this.want - this.a) * k; this.up += (this.wantUp - this.up) * k; this.near += ((this.own ? this.near : this.wantNear) - this.near) * k;
    const [x, y, z] = this.point(this.a, this.up, r * this.near), to = new THREE.Vector3(x, y, z).sub(this.at); this.off.lerp(to, ease(dt, this.own ? 14 : 2.6)); if (this.off.length() < 0.45 * r) this.off.setLength(0.45 * r);
    camera.position.copy(this.at).add(this.off); camera.position.y = Math.max(camera.position.y, this.floor(camera.position.x, camera.position.z) + 1.3); camera.lookAt(this.at.x, this.at.y + 1, this.at.z);
  }
}

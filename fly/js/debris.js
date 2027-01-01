// How the parts of a broken aircraft move: each one is a box that flies with air drag, tumbles, strikes the ground with
// its corners, digs in and slides until it lies still. No three.js here: the headless tests use the same file.
// Axes as in the drawing: x east, y up, z south. Every part moves on its own, so its mass cancels out and only the
// mass for each square metre it shows to the air (load) counts.
//
// The distances are matched to the mean skid lengths of real crashes in DOE-STD-3014, table B-18: 60 ft for light
// aircraft, 246 to 447 ft for fighters, 1,440 ft for airliners.
import { AIRFRAME_POINTS, TOUCH, dcm, quatFromEuler } from "./physics.js";
import { meet, near } from "./solid.js";

const G = 9.81, STEP = 1 / 240, LOOK = 1 / 60, MU = 0.65, FLAT = [0, 1, 0], CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map(o => [o & 1 ? 1 : -1, o & 2 ? 1 : -1, o & 4 ? 1 : -1]);
export const rnd = (a, b) => a + Math.random() * (b - a);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** v turned by the quaternion q = [x, y, z, w]; back = -1 turns it the other way. */
export const turned = (q, v, back = 1) => { const u = [q[0] * back, q[1] * back, q[2] * back], t = cross(u, v).map(k => 2 * k), c = cross(u, t); return [0, 1, 2].map(i => v[i] + q[3] * t[i] + c[i]); };

/** Whether a weight above the origin stands on these feet [x, y, z]: no gap of half a turn or more between them, seen from above. */
export function carried(feet) {
  if (feet.length < 2) return false; const a = feet.map(f => Math.atan2(f[2], f[0])).sort((p, q) => p - q);
  return a.every((k, i) => (i + 1 < a.length ? a[i + 1] : a[0] + 2 * Math.PI) - k < Math.PI + 0.05);
}

/** Level ground at height y, or a slope: height at the middle, and its rise to the east and to the south. */
const sheet = (ground, x, z) => { const h = ground(x, z), a = (ground(x + 1.5, z) - ground(x - 1.5, z)) / 3, b = (ground(x, z + 1.5) - ground(x, z - 1.5)) / 3, l = Math.hypot(a, 1, b); return { x, z, h, a, b, n: [-a / l, 1 / l, -b / l] }; };

export class Part {
  /** half: half its length, width and height [m]; x, v: middle and speed; q: attitude; w: turning [rad/s]; load [kg/m²]; boxes: what other parts strike, see solid.js; least: smallest half size. */
  constructor({ half, x, q = [0, 0, 0, 1], v, w = [0, 0, 0], load = 100, floats = false, boxes = null, least = 0.12 }) {
    Object.assign(this, { half: half.map(h => Math.max(least, h)), boxes, leans: false, x: [...x], q: [...q], v: [...v], w: [...w], load, floats, still: false, touch: false, hard: 0, age: 0, calm: 0, feet: [] });
    const [a, b, c] = this.half.map(h => h * h); this.I = [(b + c) / 3, (a + c) / 3, (a + b) / 3];
    const [p, r] = [...this.half].sort((i, j) => j - i); this.m = 4 * p * r * load;
  }
  get speed() { return Math.hypot(...this.v); }
  /** w after an impulse P (per kg) at r. */
  spin(r, P, s = 1) { const t = turned(this.q, cross(r, P), -1), d = turned(this.q, t.map((k, i) => k / this.I[i])); for (let i = 0; i < 3; i++) this.w[i] += d[i] * s; }
  /** What one unit of impulse along d at r does to the speed there. */
  give(r, d) { const t = turned(this.q, cross(r, d), -1); return 1 + t[0] * t[0] / this.I[0] + t[1] * t[1] / this.I[1] + t[2] * t[2] / this.I[2]; }

  /**
   * field: ground(x, z) is the height there; wind; top(p): height of the roof above or below p, or null where no building stands;
   * wood(p): inside a tree; water(x, z).
   * hard: the hardest blow of this call [m/s]; touch: on the ground.
   */
  update(dt, field) { this.hard = 0; for (let t = dt; t > 1e-6 && !this.still; t -= LOOK) this.look(Math.min(t, LOOK), field); }
  look(dt, field) {
    const was = [...this.x]; this.age += dt; this.touch = false; const s = sheet(field.ground, this.x[0], this.x[2]);
    const wet = field.water?.(this.x[0], this.x[2]) && this.x[1] < s.h + 1.5, roof = field.top?.(this.x) ?? null, on = roof !== null && this.x[1] > roof - 1.5;
    // each corner may stand on a roof: so a part lies on a house, or tips over the edge and falls
    const roofs = !field.top || wet ? null : CORNERS.map(c => { const r = turned(this.q, c.map((k, i) => k * this.half[i])), t = field.top([this.x[0] + r[0], 0, this.x[2] + r[2]], true) ?? null; return t !== null && (on || this.x[1] > t) ? t : null; });
    if (field.wood?.(this.x)) { const k = Math.exp(-dt * (0.4 + this.speed / 14)); this.v = this.v.map(v => v * k); this.w = this.w.map(v => v * Math.exp(-dt * 2)); }      // crowns and trunks give way over some 14 m
    const n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n; for (let i = 0; i < n; i++) wet ? this.sink(h, s.h + (this.floats && field.wave?.(this.x[0], this.x[2]) || 0)) : this.step(h, s, field.wind, roofs, on, on ? roof : null);
    if (roof === null) {      // into a wall: it stops there and drops
      const at = field.top?.(this.x) ?? null; if (at !== null && this.x[1] < at - 0.3) { const V = Math.hypot(this.v[0], this.v[2]); this.hard = Math.max(this.hard, V); this.x[0] = was[0]; this.x[2] = was[2]; this.v[0] *= -0.12; this.v[2] *= -0.12; this.w = this.w.map(v => v * 0.6); }
    }
    const lazy = 1 + Math.max(0, this.age - 8) * 0.2; this.calm = (this.touch || this.leans || wet && (this.floats || this.x[1] < s.h - 2.4)) && this.speed < (wet && field.wave && this.age < 60 ? 0 : 0.35 * lazy) && Math.hypot(...this.w) < 0.5 * lazy ? this.calm + dt : 0; if (!this.calm) this.feet.length = 0;
    // tipping over the edge of a roof starts slowly: a part whose middle hangs in the air lies still only when its corners carry it
    if (this.calm > 0.3) { if (wet || on || this.x[1] - s.h < Math.hypot(...this.half) + 1 || carried(this.feet)) this.still = true; else { this.calm = 0; this.feet.length = 0; } }
    this.leans = false;
  }
  step(h, s, wind = [0, 0, 0], roofs = null, on = false, under = null) {
    const { x, v, w } = this; v[1] -= G * h;
    const air = [0, 1, 2].map(i => v[i] - (wind[i] || 0)), k = 1 / (1 + 0.6125 * Math.hypot(...air) / this.load * h); for (let i = 0; i < 3; i++) v[i] = (wind[i] || 0) + air[i] * k;
    const W = Math.hypot(...w), hold = Math.exp(-h * 0.35) * (W > 12 ? 12 / W : 1); for (let i = 0; i < 3; i++) { w[i] *= hold; x[i] += v[i] * h; }
    this.roll(h); const q = this.q;
    // the corners below the ground push back
    const low = []; let deep = 0, high = 0;
    for (let o = 0; o < 8; o++) {
      const r = turned(q, CORNERS[o].map((k, i) => k * this.half[i])), t = roofs?.[o] ?? null, up = t === null ? 0 : t - x[1] - r[1]; if (up > 0 && (on || up < 1.2)) { low.push([r, FLAT]); high = Math.max(high, Math.min(up, 0.3)); continue; }
      const d = (s.h + s.a * (x[0] + r[0] - s.x) + s.b * (x[2] + r[2] - s.z) - x[1] - r[1]) * s.n[1]; if (d > 0) { low.push([r, s.n]); deep = Math.max(deep, d); }
    }
    if (under !== null) {      // the ridge of a roof meets the underside between the corners
      const y = CORNERS[0].map((_, i) => Math.abs(turned(q, CORNERS[0].map((_, j) => i === j ? 1 : 0))[1])), t = Math.min(...this.half.map((k, i) => k / Math.max(1e-6, y[i]))), up = under - x[1] + t; if (up > 0) { low.push([[0, -t, 0], FLAT]); high = Math.max(high, Math.min(up, 0.3)); }
    }
    if (!low.length) return; this.touch = true; if (this.speed < 1) for (const [r] of low) { if (this.feet.length > 40) this.feet.shift(); this.feet.push(r); }
    const mu = MU * (1 + Math.max(0, this.age - 8) / 6);      // whatever still slides after some seconds has dug itself in
    for (let turn = 0; turn < 3; turn++) for (const [r, n] of low) {
      const u = cross(w, r), g = [v[0] + u[0], v[1] + u[1], v[2] + u[2]], into = dot(g, n); if (into >= 0) continue;
      if (into < -1) this.hard = Math.max(this.hard, -into); const back = into < -1.5 ? 0.3 / (1 - into / 8) : 0, N = -(1 + back) * into / this.give(r, n) / (turn ? 1 : Math.sqrt(low.length));
      const t = g.map((k, i) => k - into * n[i]), T = Math.hypot(...t), P = n.map(k => k * N); if (T > 1e-4) { const d = t.map(k => -k / T), F = Math.min(mu * N, T / this.give(r, d)); for (let i = 0; i < 3; i++) P[i] += d[i] * F; }
      for (let i = 0; i < 3; i++) v[i] += P[i]; this.spin(r, P);
    }
    const V = this.speed, dig = 1 / (1 + V * h / Math.max(5, 0.25 * this.load)); for (let i = 0; i < 3; i++) { v[i] *= dig; w[i] *= Math.exp(-h * 1.2); x[i] += (s.n[i] * Math.max(0, deep - 0.02) + FLAT[i] * Math.max(0, high - 0.02)) * 0.25; }      // ploughing: the faster, the more earth it moves
  }
  /** The attitude after h seconds of turning. */
  roll(h) { const q = this.q, [a, b, c] = this.w.map(o => o * h / 2), [i, j, l, m] = q; q[0] += a * m + b * l - c * j; q[1] += b * m + c * i - a * l; q[2] += c * m + a * j - b * i; q[3] -= a * i + b * j + c * l; const Q = Math.hypot(...q); for (let o = 0; o < 4; o++) q[o] /= Q; }
  /** Something gave way: a part of the speed is lost. */
  brake(share) { const k = 1 - share; for (let i = 0; i < 3; i++) { this.v[i] *= k; this.w[i] *= k; } }
  /** In water: braked hard, then it goes down slowly. */
  sink(h, level) {
    const { x, v, w } = this, V = this.speed, k = 1 / (1 + (V / 9 + 1.2) * h); if (this.age < 0.5 || V > 8) this.hard = Math.max(this.hard, V); for (let i = 0; i < 3; i++) { v[i] *= k; w[i] *= Math.exp(-h * 1.5); }
    if (this.floats) {      // a wing holds air: it comes back up and lies flat on the water
      v[1] += ((level + 0.12 - x[1]) * 5 - v[1] * 2.4) * h; const thin = this.half.indexOf(Math.min(...this.half)), n = turned(this.q, [0, 1, 2].map(i => i === thin ? 1 : 0)), t = cross(n, [0, Math.sign(n[1]) || 1, 0]); for (let i = 0; i < 3; i++) { x[i] += v[i] * h; w[i] += t[i] * 3 * h; } this.roll(h); return;
    }
    v[1] -= 0.7 * h; for (let i = 0; i < 3; i++) x[i] += v[i] * h; this.roll(h); if (x[1] < level - 2.5) { x[1] = level - 2.5; v[0] = v[1] = v[2] = 0; w.fill(0); }
  }
}

/**
 * Moves parts that cannot pass through each other. list: [{ part, field }]; walls: solid bodies that are not moved here, such as the
 * aircraft that has lost a wing; slide(f): called with the share of dt that has passed, to bring them along.
 */
export function together(list, dt, walls = [], slide = null) {
  const solid = list.filter(p => p.part.boxes), hard = new Map(), tight = solid.some((p, i) => solid.some((q, j) => j > i && !(p.part.still && q.part.still) && near(p.part, q.part, 1)) || !p.part.still && walls.some(w => near(p.part, w, 3)));
  const n = tight ? Math.max(1, Math.ceil(dt * 120)) : 1; for (let k = 0; k < n; k++) {
    for (const p of list) { p.part.update(dt / n, p.field); hard.set(p, Math.max(hard.get(p) || 0, p.part.hard)); } if (!tight) break; slide?.((k + 1) / n);
    solid.forEach((p, i) => { for (let j = i + 1; j < solid.length; j++) { const q = solid[j]; if (p.part.still && q.part.still) continue; const h = meet(p.part, q.part); if (h) for (const o of [p, q]) hard.set(o, Math.max(hard.get(o), h)); } if (!p.part.still) for (const w of walls) { const h = meet(p.part, w); if (h) hard.set(p, Math.max(hard.get(p), h)); } });
  }
  // after a fast meeting they are moved apart until none reaches into another, or the picture would show it
  if (tight && solid.some(p => !p.part.still && hard.get(p) > 5)) for (let k = 0, more = true; k < 8 && more; k++) { more = false; solid.forEach((p, i) => { for (let j = i + 1; j < solid.length; j++) if (!(p.part.still && solid[j].part.still) && meet(p.part, solid[j].part)) more = true; }); }
  for (const p of list) p.part.hard = hard.get(p);
}

/**
 * How fast each part leaves the place of the crash. vel: speed of the aircraft; n: the ground's upright; kind: what it hit;
 * out: where the part sits, seen from the middle; wing: an outer part. The speed into the ground is gone, and friction takes
 * its share of the rest: a steep dive ends where it hits, a flat one runs on.
 */
export function thrown(vel, n, kind, out, wing = false) {
  const V = Math.hypot(...vel), away = out.map(k => k * rnd(0.015, 0.05) * V), up = (a, b) => n.map(k => k * rnd(a, b));
  if (kind === "building") { const k = wing ? rnd(0.04, 0.22) : rnd(-0.07, 0.04), u = up(0.5, 3.5); return [0, 1, 2].map(i => vel[i] * k * (i === 1 ? 0.3 : 1) + away[i] * 0.7 + u[i]); }
  if (kind === "tree") { const k = rnd(0.6, 0.88), u = up(0, 2); return [0, 1, 2].map(i => vel[i] * k + away[i] + u[i]); }
  const into = Math.max(0, -dot(vel, n)), flat = vel.map((k, i) => k + into * n[i]), F = Math.hypot(...flat), left = F > 0.1 ? Math.max(0, F - 0.8 * into) / F * rnd(0.72, 0.95) : 0, u = up(1 + 0.04 * into, 2.5 + 0.16 * into);
  return [0, 1, 2].map(i => flat[i] * left + away[i] + u[i]);
}

/** Small torn-off pieces: light, so the air stops them soon. Points only; the drawing turns them. */
export class Scraps {
  constructor() { this.list = []; }
  clear() { this.list = []; }
  throw(n, at, vel, up, kind) {
    const V = Math.hypot(...vel);
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 6.283), s = rnd(1, 5 + V * 0.13), v = thrown(vel, up, kind, [Math.cos(a), 0, Math.sin(a)], true), k = rnd(0.15, 1);
      this.list.push({ x: at.map(c => c + rnd(-1.5, 1.5)), v: [v[0] * k + Math.cos(a) * s, Math.abs(v[1]) * k + rnd(1, 4 + V * 0.07), v[2] * k + Math.sin(a) * s], load: rnd(4, 22), size: rnd(0.12, 0.6) * (Math.random() < 0.15 ? 2 : 1), slim: rnd(0.25, 1), turn: [rnd(0, 6), rnd(0, 6), rnd(0, 6)], w: [rnd(-14, 14), rnd(-14, 14), rnd(-14, 14)], tone: Math.random(), still: false });
    }
  }
  update(dt, field) {
    for (const p of this.list) {
      if (p.still) continue; const k = 1 / (1 + 0.6125 * Math.hypot(...p.v) / p.load * dt); p.v[1] -= G * dt; for (let i = 0; i < 3; i++) { p.v[i] *= k; p.x[i] += p.v[i] * dt; p.turn[i] += p.w[i] * dt; }
      const top = field.top?.(p.x) ?? null, g = top !== null && p.x[1] > top - 2 ? top : field.ground(p.x[0], p.x[2]); if (p.x[1] > g + 0.04) continue;
      p.x[1] = g + 0.04; if (field.water?.(p.x[0], p.x[2])) { p.still = true; p.turn[0] = p.turn[2] = 0; if (p.tone < 0.4) p.x[1] = g - 9; continue; }      // the light ones float
      p.v[0] *= 0.45; p.v[2] *= 0.45; p.v[1] = Math.abs(p.v[1]) * 0.25; p.w = p.w.map(v => v * 0.5); if (Math.hypot(...p.v) < 0.8) { p.still = true; p.turn[0] = p.turn[2] = 0; }
    }
  }
}

/**
 * A crash the aircraft survives in one piece: it slides on its belly, or floats after coming down gently on water.
 * v: speed [north, east]; up: climb [m/s]; e: attitude (roll, pitch, heading); load: mass for each square metre of wing.
 */
export class Slide {
  constructor({ v, up = 0, e, load = 100 }) { Object.assign(this, { v: [...v], up, e: [...e], load, yaw: rnd(-0.25, 0.25), age: 0, afloat: 0, touch: true, still: false }); }
  get speed() { return Math.hypot(...this.v); }
  /**
   * Moves the state x of the simulator. ground(N, E): height; water(N, E); runway(N, E); hit(N, E, height): what stands there, or null.
   * Returns a violent hit on the way, as flight.js reports it, or null.
   */
  move(dt, x, f) {
    const s = this, V = s.speed, d = V > 0.05 ? s.v.map(k => k / V) : [0, 0]; s.age += dt;
    const N = x[0], E = x[1], here = f.ground(N, E), gN = (f.ground(N + 3, E) - f.ground(N - 3, E)) / 6, gE = (f.ground(N, E + 3) - f.ground(N, E - 3)) / 6, grade = gN * d[0] + gE * d[1], wet = !!f.water?.(N, E);
    // it settles along the slope, on its belly or on its back
    const [cy, sy] = [Math.cos(s.e[2]), Math.sin(s.e[2])], over = Math.abs(s.e[0]) > 1.6 ? Math.PI * Math.sign(s.e[0]) : 0, k = Math.exp(-dt * 2.2);
    const roll = over + (wet ? 0 : -Math.atan(gE * cy - gN * sy) * (over ? -1 : 1)), pitch = wet ? -0.02 * Math.min(6, s.afloat * 0.3) : Math.atan(gN * cy + gE * sy); s.e[0] = roll + (s.e[0] - roll) * k; s.e[1] = pitch + (s.e[1] - pitch) * k; s.e[2] += s.yaw * dt * Math.min(1, V / 15);
    x.splice(9, 4, ...quatFromEuler(...s.e)); x.fill(0, 3, 9);
    const C = dcm(x), low = Math.max(...[...AIRFRAME_POINTS, ...TOUCH.belly].map(r => C[2] * r[0] + C[5] * r[1] + C[8] * r[2]));
    let z = -x[2]; if (wet) s.afloat += dt; else s.afloat = 0;
    const rest = wet ? here + 0.55 * low - Math.min(2.6 + low, Math.max(0, s.afloat - 6) * 0.05) : here + low, climb = wet ? 0 : V * grade; s.up -= G * dt; z += s.up * dt; s.touch = z < rest + 0.12;
    if (z <= rest) { const into = climb - s.up; if (s.age > 0.3 && V > 12 && into > 7) return { kind: "ground", v: [...s.v, -s.up], V, violent: true }; z += Math.min(rest - z, Math.max(5 * dt, (rest - z) * 0.2)); s.up = Math.max(s.up, climb); }
    x[2] = -z;
    // friction, earth pushed aside (not on a runway), air, and the slope
    const drag = !s.touch ? 0 : wet ? V * (V / 14 + 0.35) : (0.42 * G + (f.runway?.(N, E) ? 0 : V * V / (3 * s.load))) * (1 + Math.max(0, s.age - 12) / 8), a = drag + 0.07 * V * V / s.load + (s.touch && !wet ? G * grade : 0), left = Math.max(0, V - a * dt);
    s.v = d.map(k => k * left); x[0] += s.v[0] * dt; x[1] += s.v[1] * dt; s.still = left < 0.05 && s.touch && (!wet || s.afloat > 70); if (left < 3 || !f.hit) return null;
    for (const r of [AIRFRAME_POINTS[0], ...AIRFRAME_POINTS.slice(2, 4).flatMap(p => (this.along ??= Array.from({ length: Math.ceil(Math.abs(p[1]) / 1.4) }, (_, i) => (i + 1) * 1.4 / Math.abs(p[1])).filter(q => q < 0.85)).map(q => p.map(k => k * q)))]) {      // the nose and points along each wing, closer than a parked car is wide
      const kind = f.hit(x[0] + C[0] * r[0] + C[3] * r[1] + C[6] * r[2], x[1] + C[1] * r[0] + C[4] * r[1] + C[7] * r[2], Math.max(z - C[2] * r[0] - C[5] * r[1] - C[8] * r[2], here + 1)); if (!kind) continue;
      if (V > 12) return { kind, v: [...s.v, 0], V, violent: true }; s.v = [0, 0]; return null;
    }
    return null;
  }
}

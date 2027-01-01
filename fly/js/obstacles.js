// Everything on the ground that an aircraft can fly into: buildings with their roofs, trees, parked cars and aircraft.
// Positions are those of the drawn scenery (scenery.js), so what you see is what you hit. No three.js here: the
// headless flight tests use the same file.
const UP = [0, 0, 1], SHOVED = 22 /* m/s: no faster does a car leave (assumed: the aircraft breaks up first) */, CELL = 64, key = (i, j) => (i + 32768) * 65536 + j + 32768, sq = v => v * v;
/** Shape of a small building: [walls, roof rise] for its depth, height and type (scenery.js draws the same). A house wall to wall with its neighbours (pitched = 2) has its eaves level with their roofs. */
export const roof = (d, h, pitched) => { const row = pitched > 1, rise = pitched ? Math.min(d * 0.42, 5) * (row ? 0.7 : 1) : 0; return [row ? h : h - rise * 0.6, rise]; };

/** How high a building is over a point [north, east]; 0 beside it. */
function tall(o, N, E) {
  if (o.pts) { let inside = false; for (let i = 0, j = o.pts.length - 1; i < o.pts.length; j = i++) { const [xi, yi] = o.pts[i], [xj, yj] = o.pts[j]; if (yi > N !== yj > N && E < (xj - xi) * (N - yi) / (yj - yi) + xi) inside = !inside; } return inside ? o.wall : 0; }
  const dE = E - o.E, dN = N - o.N, z = Math.abs(o.s * dE - o.c * dN); return Math.abs(o.c * dE + o.s * dN) < o.a && z < o.b ? o.wall + o.rise * (1 - z / o.b) : 0;
}

/** Whether two boxes share any space. Each has its middle p, three axes of length 1 (u) and half its size along each (h). Two boxes are apart when they are along one of 15 directions. */
export function meet(A, B) {
  const d = [B.p[0] - A.p[0], B.p[1] - A.p[1], B.p[2] - A.p[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], R = A.u.map(a => B.u.map(b => dot(a, b))), a = A.u.map(u => dot(d, u));
  for (let i = 0; i < 3; i++) if (Math.abs(a[i]) > A.h[i] + B.h[0] * Math.abs(R[i][0]) + B.h[1] * Math.abs(R[i][1]) + B.h[2] * Math.abs(R[i][2])) return false;
  for (let j = 0; j < 3; j++) if (Math.abs(dot(d, B.u[j])) > B.h[j] + A.h[0] * Math.abs(R[0][j]) + A.h[1] * Math.abs(R[1][j]) + A.h[2] * Math.abs(R[2][j])) return false;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const k = (i + 1) % 3, l = (i + 2) % 3, m = (j + 1) % 3, n = (j + 2) % 3;
    if (Math.abs(a[l] * R[k][j] - a[k] * R[l][j]) > A.h[k] * Math.abs(R[l][j]) + A.h[l] * Math.abs(R[k][j]) + B.h[m] * Math.abs(R[i][n]) + B.h[n] * Math.abs(R[i][m]) + 1e-9) return false;
  }
  return true;
}

export class Obstacles {
  /** ground(N, E): height of the terrain [m]. trees(i, j): the trees of a 256 m square, 9 numbers each (scenery.js), or null. */
  constructor(ground, trees = null) { this.ground = ground; this.trees = trees; this.items = []; this.grid = new Map(); this.near = []; this.at = null; this.lots = null; this.moved = new Set(); this.rolling = new Set(); }

  add(o, r) {
    const k = o.n = this.items.push(o) - 1;
    for (let i = Math.floor((o.E - r) / CELL); i <= Math.floor((o.E + r) / CELL); i++) for (let j = Math.floor((o.N - r) / CELL); j <= Math.floor((o.N + r) / CELL); j++) { const c = key(i, j), l = this.grid.get(c); if (l) l.push(k); else this.grid.set(c, [k]); }
  }
  /** A box w along its own axis (turned from east towards north) and d across; the ridge of a pitched roof runs along w. */
  box(E, N, w, d, turn, wall, rise = 0, what = "building", low = -8) { this.add({ E, N, c: Math.cos(turn), s: Math.sin(turn), a: w / 2, b: d / 2, wall, rise, low, what }, Math.hypot(w, d) / 2); }
  /** pts: [east, north] corners. */
  outline(pts, h) { const E = pts.reduce((s, p) => s + p[0], 0) / pts.length, N = pts.reduce((s, p) => s + p[1], 0) / pts.length; this.add({ E, N, pts, wall: h, rise: 0, low: -8, what: "building" }, Math.max(...pts.map(p => Math.hypot(p[0] - E, p[1] - N)))); }
  /** Something parked, nose towards -z of the drawn model. boxes: [across, along, width, length, from, up to] of each part. */
  stand(E, N, turn, { what, boxes }, k = 1) { const c = Math.cos(turn), s = Math.sin(turn); for (const [x, z, w, d, lo, hi] of boxes) this.box(E + k * (c * x - s * z), N - k * (s * x + c * z), k * w, k * d, -turn, k * hi, 0, what, k * lo - 0.5 * !lo); }

  /** A parked vehicle (an entry of readParked) is pushed by something of mass m [kg] moving at v [north, east, m/s] that struck it at [north, east]. roll() then moves it, stay() puts everything back. */
  shove(car, m, v, at) {
    const M = KINDS[car.kind].mass; if (!M) return; const V = Math.hypot(...v), k = V && Math.min(SHOVED / V, 0.75 * m / (m + M)); if (k * V < 0.4) return;
    car.v = [(car.v?.[0] ?? 0) + k * v[0], (car.v?.[1] ?? 0) + k * v[1]]; const a = at[0] - car.N, b = at[1] - car.E; car.spin = Math.max(-2.6, Math.min(2.6, (car.spin ?? 0) + 0.55 * k * (a * v[1] - b * v[0]) / KINDS[car.kind].boxes[0][3])); if (!this.moved.has(car)) { this.moved.add(car); car.home = [car.E, car.N, car.turn]; } this.rolling.add(car);
  }
  /** Moves the vehicles that were pushed: tyres scrape sideways, walls stop them, and one that runs into another pushes it on. Returns those that have moved. */
  roll(dt) {
    const out = [...this.rolling]; for (const c of out) {
      const V = Math.hypot(...c.v), k = Math.max(0, 1 - 6.4 * dt / Math.max(V, 1e-6)), E = c.E, N = c.N, turn = c.turn; c.v = c.v.map(q => q * k); c.spin *= k; this.place(c, E + c.v[1] * dt, N + c.v[0] * dt, turn + c.spin * dt); if (V * k < 0.05) { this.rolling.delete(c); continue; }
      const b = c.solid[0], up = b.base ??= this.ground(c.N, c.E), me = { p: [b.N, b.E, up + b.wall / 2], u: [[b.s, b.c, 0], [-b.c, b.s, 0], UP], h: [b.a, b.b, b.wall / 2 - 0.05] }, r = Math.hypot(...me.h), near = this.within(c.N, c.E, r + 8).filter(o => o.car !== c && !c.past?.has(o.car ?? o)), o = this.strike(me, r, near) ?? this.hit(c.N, c.E, up + 0.8, near); if (!o) continue;
      // parked close together they may touch before anything moves: what it cannot leave behind is forgotten
      this.place(c, E, N, turn); if (this.strike({ ...me, p: [b.N, b.E, up + b.wall / 2], u: [[b.s, b.c, 0], [-b.c, b.s, 0], UP] }, r, [o])) { (c.past ??= new Set()).add(o.car ?? o); continue; }
      if (o.car && KINDS[o.car.kind].mass) { const m = KINDS[c.kind].mass; this.shove(o.car, m, c.v, [(c.N + o.car.N) / 2, (c.E + o.car.E) / 2]); const q = 0.25 + 0.5 * m / (m + KINDS[o.car.kind].mass); c.v = c.v.map(v => v * q); } else c.v = [0, 0]; c.spin *= 0.4;
    }
    return out;
  }
  place(c, E, N, turn) {
    this.lots.move(c, E, N); Object.assign(c, { E, N, turn }); const C = Math.cos(turn), S = Math.sin(turn), K = KINDS[c.kind].boxes;
    c.solid.forEach((o, i) => { const [x, z] = K[i], k = c.size, was = key(Math.floor(o.E / CELL), Math.floor(o.N / CELL)); o.E = E + k * (C * x - S * z); o.N = N - k * (S * x + C * z); o.c = C; o.s = -S; delete o.base; const i1 = Math.floor(o.E / CELL), j1 = Math.floor(o.N / CELL); if (key(i1, j1) !== was) { const q = key(i1, j1), l = this.grid.get(q); if (!l) this.grid.set(q, [o.n]); else if (!l.includes(o.n)) l.push(o.n); } });
  }
  /** Puts the vehicles that were pushed back where they were parked, and returns them. */
  stay() { const out = [...this.moved]; this.moved.clear(); for (const c of out) { this.place(c, ...c.home); c.v = c.home = c.past = undefined; c.spin = 0; } this.rolling.clear(); return out; }

  /** What lies within reach of a point, kept until the aircraft has moved on. within() only looks it up. */
  around(N, E, R) {
    if (this.at && Math.hypot(N - this.at[0], E - this.at[1]) < 12) return this.near;
    this.at = [N, E]; const out = this.within(N, E, R + 14); this.top = out.reduce((m, o) => Math.max(m, o.base + o.wall + o.rise), -1e9); return this.near = out;
  }
  within(N, E, r) {
    this.lots?.open(N, E, r + 8); const seen = new Set(), out = [];
    for (let i = Math.floor((E - r) / CELL); i <= Math.floor((E + r) / CELL); i++) for (let j = Math.floor((N - r) / CELL); j <= Math.floor((N + r) / CELL); j++) for (const k of this.grid.get(key(i, j)) || []) {
      if (seen.has(k)) continue; seen.add(k); const o = this.items[k]; o.base ??= this.ground(o.N, o.E); out.push(o);
    }
    if (this.trees) for (let i = Math.floor((E - r) / 256); i <= Math.floor((E + r) / 256); i++) for (let j = Math.floor((N - r) / 256); j <= Math.floor((N + r) / 256); j++) {
      const t = this.trees(i, j) || [];
      for (let k = 0; k < t.length; k += 9) { const tE = t[k], tN = -t[k + 2]; if (sq(tE - E) + sq(tN - N) < r * r) out.push({ E: tE, N: tN, base: this.ground(tN, tE), wall: t[k + 3], rise: 0, cone: t[k + 8] === 0, tree: true, what: "tree", from: t, k }); }
    }
    return out;
  }
  /** The obstacle a point [north, east, height] is inside of, or null. Without a list from within(), call around() first. */
  hit(N, E, h, list = this.near) {
    for (const o of list) {
      const up = h - o.base; if (up > o.wall + o.rise || up < (o.low ?? -1)) continue; const dE = E - o.E, dN = N - o.N;
      if (o.tree) { const f = up / o.wall, r = o.wall * (o.cone ? 0.22 * (1 - f) : f < 0.2 ? 0.05 : 0.27 * Math.sqrt(Math.max(0, 1 - sq((f - 0.55) / 0.45)))); if (dE * dE + dN * dN < r * r) return o; continue; }     // the trunk and the denser part of the crown
      const t = tall(o, N, E); if (t > 0 && up < t) return o;
    }
    return null;
  }
  /** The first thing of the list with straight walls that a box reaches into, up to its eaves, or null. box: see meet(), in metres north, east and up; r: no corner is farther from its middle. */
  strike(box, r, list = this.near) {
    for (const o of list) {
      if (!o.a) continue; const top = o.base + o.wall, foot = o.base + o.low, far = r + (o.r ??= Math.hypot(o.a, o.b)); if (box.p[2] - r > top || box.p[2] + r < foot || sq(box.p[0] - o.N) + sq(box.p[1] - o.E) > far * far) continue;
      if (meet(box, { p: [o.N, o.E, (top + foot) / 2], u: [[o.s, o.c, 0], [-o.c, o.s, 0], UP], h: [o.a, o.b, (top - foot) / 2] })) return o;
    }
    return null;
  }
  /** Height of the roof above a point [north, east], however high one is, or null where no building stands. */
  roof(N, E, list) { let top = null; for (const o of list) { if (o.tree) continue; const t = tall(o, N, E); if (t > 0) top = Math.max(top ?? -1e9, o.base + t); } return top; }
}

/** Reads scenery/<airport>/buildings.bin (unzipped) into obstacles. most: how many small buildings are drawn, corners: how many corners of true outlines. look: share of pitched roofs. */
export function readBuildings(obstacles, buffer, most, pitched, corners = Infinity) {
  const [boxes, polys] = new Int32Array(buffer, 0, 3), v = new Int16Array(buffer, 12);
  for (let i = 0; i < Math.min(boxes, most); i++) { const b = small(v, 7 * i, pitched); obstacles.box(b.E, b.N, b.w, b.d, b.turn, ...roof(b.d, b.h, b.pitched)); }
  for (let o = 7 * boxes, end = o + polys, left = corners; o < end && left > 0;) { const n = v[o], h = v[o + 1] / 10, pts = []; o += 3; left -= n; for (let k = 0; k < n; k++, o += 2) pts.push([v[o] / 2, v[o + 1] / 2]); obstacles.outline(pts, h); }
}
/** What can be parked, in the order of parked.bin: the name of its shape in scenery/ground.bin, what the pilot is told, its solid parts [m], and for vehicles the mass [kg] (typical values). */
export const KINDS = [["hatch", "parked car", [[0, 0, 1.7, 4.1, 0, 1.4]]], ["saloon", "parked car", [[0, 0, 1.8, 4.7, 0, 1.35]]], ["suv", "parked car", [[0, 0, 1.85, 4.6, 0, 1.6]]], ["van", "parked van", [[0, 0, 2, 5.4, 0, 2.3]]], ["pickup", "parked pickup", [[0, 0, 1.95, 5.7, 0, 1.3], [0, -0.4, 1.7, 1.9, 0, 1.8]]], ["lorry", "parked lorry", [[0, 0, 2.45, 8.2, 0, 3.4]]], ["bus", "parked bus", [[0, 0, 2.5, 11.9, 0, 3.1]]],
  ["highwing", "parked aircraft", [[0, 0.5, 1.1, 7, 0, 2.1], [0, 0.1, 10.8, 1.4, 1.95, 2.35], [0, 3.9, 3.3, 1, 1.2, 2.6]]], ["lowwing", "parked aircraft", [[0, 0.5, 1.15, 7, 0, 1.9], [0, 0.1, 10, 1.3, 0.6, 1.15], [0, 3.8, 3.8, 0.9, 1.1, 2.3]]], ["bizjet", "parked jet", [[0, 0, 1.9, 14, 0, 2.6], [0, 1.6, 14, 2.6, 0.8, 1.5], [0, 6.2, 5, 2, 2.4, 4.6]]], ["helicopter", "parked helicopter", [[0, -0.5, 1.7, 5, 0, 2.9], [0, 4.5, 0.6, 4.5, 1.4, 2.8]]],
  ["airliner", "parked airliner", [[0, 0, 4, 38, 0, 5.7], [0, 0.5, 34, 9, 2, 4.6], [0, 16, 0.6, 6.5, 4, 11.6]]], ["widebody", "parked airliner", [[0, 0, 6.6, 64, 0, 9.8], [0, 0.9, 58, 15, 3.5, 8], [0, 27.5, 1, 11, 7, 20]]]].map(([name, what, boxes], i) => ({ name, what, boxes, mass: [1100, 1450, 1800, 2100, 2200, 9000, 12000][i] }));
const LOT = 128, SPAN = 160, VEHICLES = 7;      // squares of parked vehicles [m], how many of them side by side, and how many of the KINDS are vehicles
/**
 * What is parked, from scenery/<airport>/parked.bin (unzipped), five numbers for each: east and north in steps of 0.3 m, turn in 1e-4 rad, kind + 16 x (size in percent),
 * colour as five, six and five bits of red, green and blue. A city has tens of thousands of cars, so they become objects only square by square, as somebody comes near; the few aircraft (planes) at once.
 */
export class Lots {
  constructor(obstacles, v) {
    this.v = v; const n = this.size = Math.floor(v.length / 5), at = new Uint32Array(n), first = this.first = new Uint32Array(SPAN * SPAN + 1); this.obstacles = obstacles; this.kinds = new Array(KINDS.length).fill(0); this.planes = []; this.seen = new Map();
    for (let i = 0; i < n; i++) { const kind = v[5 * i + 3] & 15; this.kinds[kind]++; if (kind >= VEHICLES) { at[i] = SPAN * SPAN; const o = this.read(i); this.planes.push(o); this.solid(o); } else { at[i] = this.key(v[5 * i] * 0.3, v[5 * i + 1] * 0.3); first[at[i] + 1]++; } }
    for (let k = 0; k < SPAN * SPAN; k++) first[k + 1] += first[k]; const next = first.slice(); this.order = new Uint32Array(first[SPAN * SPAN]); for (let i = 0; i < n; i++) if (at[i] < SPAN * SPAN) this.order[next[at[i]]++] = i;
  }
  key(E, N) { return (Math.floor(E / LOT) + SPAN / 2) * SPAN + Math.floor(N / LOT) + SPAN / 2; }
  read(i) { const v = this.v, k = 5 * i, c = v[k + 4] & 65535; return { E: v[k] * 0.3, N: v[k + 1] * 0.3, turn: v[k + 2] / 1e4, kind: v[k + 3] & 15, size: (v[k + 3] >> 4) / 100, r: (c >> 11) / 31, g: (c >> 5 & 63) / 63, b: (c & 31) / 31 }; }
  /** The vehicles of one square. */
  lot(k) { let l = this.seen.get(k); if (!l) { l = []; for (let q = this.first[k] ?? 0, end = this.first[k + 1] ?? 0; q < end; q++) l.push(this.read(this.order[q])); this.seen.set(k, l); } return l; }
  /** The vehicles of all squares within r of a point. */
  *around(N, E, r) { const a = v => Math.max(0, Math.min(SPAN - 1, Math.floor(v / LOT) + SPAN / 2)); for (let i = a(E - r); i <= a(E + r); i++) for (let j = a(N - r); j <= a(N + r); j++) yield this.lot(i * SPAN + j); }
  /** Something parked becomes an obstacle. */
  solid(o) { const O = this.obstacles, n = O.items.length; O.stand(o.E, o.N, o.turn, KINDS[o.kind], o.size); o.solid = O.items.slice(n); for (const b of o.solid) b.car = o; }
  open(N, E, r) { for (const l of this.around(N, E, r)) if (!l.open) { l.open = true; for (const o of l) if (!o.solid) this.solid(o); } }
  /** A vehicle was pushed out of its square. */
  move(o, E, N) { const a = this.key(o.E, o.N), b = this.key(E, N); if (a === b) return; const l = this.lot(a); l.splice(l.indexOf(o), 1); this.lot(b).push(o); }
}
/** Reads parked.bin into obstacles: all of one number come together, each as the difference to the one before, low bytes, then high bytes (pack() of tools/find_parked.py). */
export function readParked(obstacles, buffer) {
  const b = new Uint8Array(buffer), n = Math.floor(b.length / 10), v = new Int16Array(5 * n); for (let k = 0; k < 5; k++) for (let i = 0, sum = 0, at = 2 * k * n; i < n; i++) v[5 * i + k] = sum += b[at + i] | b[at + n + i] << 8;
  return obstacles.lots = new Lots(obstacles, v);
}
export const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
/** One small building of the file, or one wing of it: a wing (4 added to its kind) follows its main part and has the same height, colours and sort of roof; 8 added: wall to wall with a neighbour. The ridge runs along the longer side. */
export function small(v, o, pitched) {
  let m = o; while (v[m + 6] & 4) m -= 7;
  const E = v[o] / 2, N = v[o + 1] / 2, mE = v[m] / 2, mN = v[m + 1] / 2, kind = v[m + 6] & 3; let w = v[o + 2] / 10, d = v[o + 3] / 10, turn = v[o + 4] / 1e4;
  if (d > w) { [w, d] = [d, w]; turn += Math.PI / 2; }
  return { E, N, mE, mN, w, d, turn, h: v[o + 5] / 10, kind, pitched: kind === 0 && Math.min(v[m + 2], v[m + 3]) < 160 && Math.max(v[m + 2], v[m + 3]) < 450 && d < 16 && hash(mN, mE) < pitched ? (v[m + 6] & 8 ? 2 : 1) : 0 };
}

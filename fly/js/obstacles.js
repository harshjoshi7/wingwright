// Everything on the ground that an aircraft can fly into: buildings with their roofs, trees and parked airliners.
// Positions are those of the drawn scenery (scenery.js), so what you see is what you hit. No three.js here: the
// headless flight tests use the same file.
const CELL = 64, key = (i, j) => (i + 32768) * 65536 + j + 32768, sq = v => v * v;
/** Shape of a small building: [walls, roof rise] for its depth, height and type (scenery.js draws the same). A house wall to wall with its neighbours (pitched = 2) has its eaves level with their roofs. */
export const roof = (d, h, pitched) => { const row = pitched > 1, rise = pitched ? Math.min(d * 0.42, 5) * (row ? 0.7 : 1) : 0; return [row ? h : h - rise * 0.6, rise]; };

/** How high a building is over a point [north, east]; 0 beside it. */
function tall(o, N, E) {
  if (o.pts) { let inside = false; for (let i = 0, j = o.pts.length - 1; i < o.pts.length; j = i++) { const [xi, yi] = o.pts[i], [xj, yj] = o.pts[j]; if (yi > N !== yj > N && E < (xj - xi) * (N - yi) / (yj - yi) + xi) inside = !inside; } return inside ? o.wall : 0; }
  const dE = E - o.E, dN = N - o.N, z = Math.abs(o.s * dE - o.c * dN); return Math.abs(o.c * dE + o.s * dN) < o.a && z < o.b ? o.wall + o.rise * (1 - z / o.b) : 0;
}

export class Obstacles {
  /** ground(N, E): height of the terrain [m]. trees(i, j): the trees of a 256 m square, 9 numbers each (scenery.js), or null. */
  constructor(ground, trees = null) { this.ground = ground; this.trees = trees; this.items = []; this.grid = new Map(); this.near = []; this.at = null; }

  add(o, r) {
    const k = this.items.push(o) - 1;
    for (let i = Math.floor((o.E - r) / CELL); i <= Math.floor((o.E + r) / CELL); i++) for (let j = Math.floor((o.N - r) / CELL); j <= Math.floor((o.N + r) / CELL); j++) { const c = key(i, j), l = this.grid.get(c); if (l) l.push(k); else this.grid.set(c, [k]); }
  }
  /** A box w along its own axis (turned from east towards north) and d across; the ridge of a pitched roof runs along w. */
  box(E, N, w, d, turn, wall, rise = 0, what = "building", low = -8) { this.add({ E, N, c: Math.cos(turn), s: Math.sin(turn), a: w / 2, b: d / 2, wall, rise, low, what }, Math.hypot(w, d) / 2); }
  /** pts: [east, north] corners. */
  outline(pts, h) { const E = pts.reduce((s, p) => s + p[0], 0) / pts.length, N = pts.reduce((s, p) => s + p[1], 0) / pts.length; this.add({ E, N, pts, wall: h, rise: 0, low: -8, what: "building" }, Math.max(...pts.map(p => Math.hypot(p[0] - E, p[1] - N)))); }
  airliner(E, N, turn) {                                           // nose towards -z of the drawn model: fuselage, wing, fin
    const c = Math.cos(turn), s = Math.sin(turn), put = (x, z, w, d, lo, hi) => this.box(E + c * x - s * z, N - s * x - c * z, w, d, -turn, hi, 0, "parked airliner", lo);
    put(0, 0, 4, 38, 0, 5.7); put(0, 0.5, 34, 9, 2, 4.6); put(0, 16, 0.6, 6.5, 4, 11.6);
  }

  /** What lies within reach of a point, kept until the aircraft has moved on. within() only looks it up. */
  around(N, E, R) {
    if (this.at && Math.hypot(N - this.at[0], E - this.at[1]) < 12) return this.near;
    this.at = [N, E]; const out = this.within(N, E, R + 14); this.top = out.reduce((m, o) => Math.max(m, o.base + o.wall + o.rise), -1e9); return this.near = out;
  }
  within(N, E, r) {
    const seen = new Set(), out = [];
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
  /** Height of the roof above a point [north, east], however high one is, or null where no building stands. */
  roof(N, E, list) { let top = null; for (const o of list) { if (o.tree) continue; const t = tall(o, N, E); if (t > 0) top = Math.max(top ?? -1e9, o.base + t); } return top; }
}

/** Reads scenery/<airport>/buildings.bin (unzipped) into obstacles. most: how many small buildings are drawn, corners: how many corners of true outlines. look: share of pitched roofs. */
export function readBuildings(obstacles, buffer, most, pitched, corners = Infinity) {
  const [boxes, polys, stands] = new Int32Array(buffer, 0, 3), v = new Int16Array(buffer, 12);
  for (let i = 0; i < Math.min(boxes, most); i++) { const b = small(v, 7 * i, pitched); obstacles.box(b.E, b.N, b.w, b.d, b.turn, ...roof(b.d, b.h, b.pitched)); }
  for (let o = 7 * boxes, end = o + polys, left = corners; o < end && left > 0;) { const n = v[o], h = v[o + 1] / 10, pts = []; o += 3; left -= n; for (let k = 0; k < n; k++, o += 2) pts.push([v[o] / 2, v[o + 1] / 2]); obstacles.outline(pts, h); }
  for (let i = 0, o = 7 * boxes + polys; i < stands; i++, o += 3) obstacles.airliner(v[o] / 2, v[o + 1] / 2, v[o + 2] / 1e4);
}
export const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
/** One small building of the file, or one wing of it: a wing (4 added to its kind) follows its main part and has the same height, colours and sort of roof; 8 added: wall to wall with a neighbour. The ridge runs along the longer side. */
export function small(v, o, pitched) {
  let m = o; while (v[m + 6] & 4) m -= 7;
  const E = v[o] / 2, N = v[o + 1] / 2, mE = v[m] / 2, mN = v[m + 1] / 2, kind = v[m + 6] & 3; let w = v[o + 2] / 10, d = v[o + 3] / 10, turn = v[o + 4] / 1e4;
  if (d > w) { [w, d] = [d, w]; turn += Math.PI / 2; }
  return { E, N, mE, mN, w, d, turn, h: v[o + 5] / 10, kind, pitched: kind === 0 && Math.min(v[m + 2], v[m + 3]) < 160 && Math.max(v[m + 2], v[m + 3]) < 450 && d < 16 && hash(mN, mE) < pitched ? (v[m + 6] & 8 ? 2 : 1) : 0 };
}

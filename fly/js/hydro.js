// An aircraft that comes down on water in one piece. It is cut into slices of the fuselage, strips of the wing, the tail and the
// wheels, and each one gets its own forces: the weight of the water it displaces, the pressure on a bottom that runs over
// water (planing), drag, and the air as long as it is fast. What follows is not written down anywhere: it skims, digs in, turns over on
// its wheels, or comes to rest, floats and fills up until it sinks. No three.js: the headless tests use the same file.
//
// Compared with NACA Report 1347 (Fisher and Hoffman 1958, ditching tests with models, values for full size): large
// aircraft run 450 to 700 ft at about 1 g on average and 2 to 3 g at most; fighters stop within 100 to 200 ft at 7 to 10 g at most,
// often nose down; with the wheels fixed below, a transport dived and turned over within 150 to 200 ft.
import { AC, AIRFRAME_POINTS, GEAR, TOUCH, dcm, eulerFromQuat } from "./physics.js";

const RHO = 1000, AIR = 1.225, G = 9.80665, STEP = 1 / 480;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// Assumed: how long the parts take to fill once they are under water [s]. Doors, vents and the firewall of a light aircraft leak within minutes; an
// airliner keeps its cabin tight for long, but its tail is torn open (as on the Hudson in 2009); a fighter swallows water through its intake.
const FILLS = { prop: [70, 190], warbird: [45, 130], turboprop: [150, 300], jet: [30, 60], glider: [120, 400], airliner: [900, 1500] };
export const HOLDS = 16;      // g: more than that, averaged over 0.05 s, breaks the aircraft up (assumed; cabins are built for 9 g ahead)

export class Ditching {
  /**
   * x: the state at the first touch (simulator's order); wheels: they are down; geom: of the design, or null; kind: of aircraft;
   * from: [a flood time factor, for tests].
   */
  constructor({ x, wheels = true, geom = null, kind = "prop" }) {
    this.s = [...x]; this.e = eulerFromQuat(x); this.age = this.afloat = 0; this.touch = true; this.still = this.settled = this.sunk = false; this.most = 0; this.load = 0; this.run = 0; this.calm = 0; this.hold = null; this.from = [x[0], x[1]];
    const [nose, tail, left, , fin] = AIRFRAME_POINTS, w = geom?.w ?? 1.15, L = nose[0] - tail[0], ac = AC, heavy = ac.m > 2e4, [body, wing] = FILLS[heavy ? "airliner" : kind] ?? FILLS.prop, list = this.parts = [];
    // underside of the fuselage, from the measured outline
    const keel = TOUCH.belly.filter(p => Math.abs(p[1]) < 0.55 * w && p[2] > fin[2] + 0.5).map(p => [p[0], p[2]]).sort((a, b) => a[0] - b[0]), low = x => { let a = keel[0], b = keel.at(-1); if (!a) return 0.5 * w; for (const k of keel) { if (k[0] <= x) a = k; if (k[0] >= x) { b = k; break; } } return b[0] - a[0] > 1e-6 ? a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1) : Math.max(a[1], b[1]); };
    const n = 12; for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, xs = nose[0] - t * L, full = t < 0.2 ? 0.55 + 2.25 * t : t < 0.5 ? 1 : 1 - 1.5 * (t - 0.5), R = 0.54 * w * Math.max(0.25, full), dx = L / n;
      const open = kind === "glider" || heavy ? body * (heavy && t > 0.72 ? 0.25 : 1) : t < 0.17 ? 3 : body;      // an engine bay is open below
      list.push({ r: [xs, 0, low(xs) - R], R, hull: true, A: 1.7 * R * dx, V: Math.PI * R * R * dx * 0.92, skin: 5 * R * dx, bow: i === 0 ? Math.PI * R * R * (kind === "glider" || heavy ? 0.12 : 0.5) : 0, fill: 0, tau: open });
    }
    const half = Math.abs(left[1]), taper = geom?.taper ?? 0.7, root = 2 * ac.S / (2 * half * (1 + taper)), zw = geom?.zWing ?? 0.35, xw = geom?.xWing ?? 0; this.lift = [];
    for (const side of [-1, 1]) for (let i = 0; i < 5; i++) {
      const t = (i + 0.5) / 5, c = root * (1 - (1 - taper) * t), dy = half / 5, p = { r: [xw + (left[0] - xw) * t, side * half * t, zw + (left[2] - zw) * t], c, t: 0.13 * c, dy, A: c * dy, V: 0.085 * c * c * dy, n: 2, fill: 0, tau: wing, wing: true }; list.push(p); this.lift.push(p);
    }
    const xt = geom?.xTail ?? -4.2, zt = tail[2], ht = geom ? geom.hArea / geom.hSpan : 1, hs = geom?.hSpan ?? 4; this.tail = [-1, 1].map(s => { const p = { r: [xt, s * hs / 4, zt], c: ht, t: 0.1 * ht, dy: hs / 2, A: ht * hs / 2, V: 0.06 * ht * ht * hs / 2, n: 2, fill: 0, tau: wing }; list.push(p); return p; });
    const fh = Math.max(0.5, zt - fin[2]), fa = geom?.vArea ?? 1.2; this.fin = { r: [xt, 0, zt - fh / 2], c: fa / fh, t: 0.1 * fa / fh, dy: fh, A: fa, V: 0.05 * fa * fa / fh, n: 1, fill: 0, tau: wing }; list.push(this.fin);
    this.legs = wheels ? GEAR.points.map(g => ({ r: g.r, A: 0.1 * (ac.m / 1000) ** (2 / 3) })) : [];
    // engines under the wing scoop water
    const pods = TOUCH.belly.filter(p => p[1] > 0.55 * w && p[1] < 0.6 * half && p[2] > zw + 0.1 * w && p[2] > low(p[0]) - 0.1 * w); this.pods = heavy && pods.length ? [-1, 1].map(s => { const k = pods.length, r = 0.5 * Math.max(0.3, Math.max(...pods.map(p => p[2])) - zw) * 0.9; return { r: [Math.max(...pods.map(p => p[0])), s * pods.reduce((t, p) => t + p[1], 0) / k, Math.max(...pods.map(p => p[2])) - r], R: r, A: Math.PI * r * r * 0.5 }; }) : [];
    // in the air it goes on as it came: about its own weight of lift, and a tail that held it in balance
    const V2 = Math.max(60, x[3] ** 2 + x[5] ** 2), a = Math.atan2(x[5], Math.max(1, x[3])); this.a0 = a; this.CL = Math.min(ac.m * G / (0.5 * AIR * V2 * ac.S), (ac.CLmax ?? 1.5) + (ac.flaps?.dCL ?? 0.3)); this.CLm = this.CL + 0.25; this.tail0 = null;
  }
  get speed() { return Math.hypot(this.s[3], this.s[4], this.s[5]); }
  /** Velocity [north, east, down]. */
  get v() { const C = dcm(this.s), s = this.s; return [0, 1, 2].map(i => C[i] * s[3] + C[3 + i] * s[4] + C[6 + i] * s[5]); }
  /** Upside down. */
  get over() { return dcm(this.s)[8] < 0; }

  /** Forces and moments in body axes. f: what is around, see move(). */
  forces(C, f, level, h) {
    const s = this.s, om = [s[6], s[7], s[8]], F = [0, 0, 0], M = [0, 0, 0], up = [-C[2], -C[5], -C[8]], m = AC.m; let wetted = 0;      // up: seen from the aircraft
    const add = (r, q) => { const k = cross(r, q); for (let i = 0; i < 3; i++) { F[i] += q[i]; M[i] += k[i]; } }, at = r => { const o = cross(om, r); return [s[3] + o[0], s[4] + o[1], s[5] + o[2]]; };
    const place = r => [s[0] + C[0] * r[0] + C[3] * r[1] + C[6] * r[2], s[1] + C[1] * r[0] + C[4] * r[1] + C[7] * r[2], -(s[2] + C[2] * r[0] + C[5] * r[1] + C[8] * r[2])];
    // no part may be stopped by more than its share of the aircraft within one step
    const soft = (q, v) => { const V = Math.hypot(...v), Q = Math.hypot(...q); return V > 1e-3 ? 1 / (1 + Q / V * h * 3 / m) : 1; };
    for (const p of this.parts) {
      const [N, E, H] = place(p.r), reach = p.hull ? p.R : 0.5 * (Math.abs(up[p.n]) * p.t + Math.abs(up[0]) * p.c + Math.abs(up[3 - p.n]) * p.dy) + 0.02, top = f.wet ? level(N, E) : f.bed(N, E), k = clamp(0.5 + (top - H) / (2 * reach), 0, 1); p.k = k; if (k <= 0) continue;
      const down = reach * (1 - k), r = p.r.map((c, i) => c - up[i] * down), v = at(r); wetted += p.hull ? k : 0;
      if (!f.wet) {      // run ashore: it lies on the ground
        const vz = -(up[0] * v[0] + up[1] * v[1] + up[2] * v[2]), P = Math.max(0, m * G * (2 * k + 0.6 * vz)) / 3, V = Math.max(0.3, Math.hypot(...v)), q = v.map((c, i) => up[i] * P - c / V * 0.6 * P), b = soft(q, v); add(r, q.map(c => c * b)); continue;
      }
      // weight of the water it pushes aside, less what has run in
      const lift = RHO * G * p.V * Math.max(0, k - p.fill); add(r, up.map(c => c * lift)); const V = Math.hypot(...v); if (V < 1e-3) continue; let q; const wave = 0.6 * RHO * p.A * Math.sqrt(G * reach) * Math.min(k, 1.2 - k) * 2;      // wave: what it loses to the waves it makes, near the surface
      
      if (p.hull) {
        const side = [0, v[1], v[2]], S = Math.hypot(v[1], v[2]), press = -(up[1] * v[1] + up[2] * v[2]), u = Math.abs(v[0]), K = 0.5 * RHO * p.A * k;      // press: how fast the bottom goes down into the water
        q = [-0.5 * RHO * v[0] * u * (0.008 * p.skin * Math.sqrt(k) + p.bow * k), 0, 0]; for (const i of [1, 2]) q[i] -= (K * 0.9 * S + wave) * side[i]; if (press > 0) for (const i of [1, 2]) q[i] += K * 1.1 * u * press * up[i];
        const b = soft(q, v); add(r, q.map(c => c * b));
      } else {      // a plate: nearly all of it across
        const w = v[p.n], u = Math.hypot(v[0], v[3 - p.n]), K = 0.5 * RHO * p.A * k; q = v.map(c => -K * 0.03 * V * c); q[p.n] -= K * w * (1.2 * Math.abs(w) + 1.1 * u) + wave * w; const most = 9 * m * G * p.A / AC.S; q[p.n] = clamp(q[p.n], -most, most); const b = soft(q, v); add(r, q.map(c => c * b));
      }
    }
    for (const g of this.legs) { const [N, E, H] = place(g.r), k = f.wet ? clamp((level(N, E) - H) / 0.35, 0, 1) : 0; if (!k) continue; const v = at(g.r), V = Math.hypot(...v), q = v.map(c => -0.5 * RHO * 1.0 * g.A * k * V * c), b = soft(q, v); add(g.r, q.map(c => c * b)); }
    for (const g of this.pods) { const [N, E, H] = place(g.r), k = f.wet ? clamp(0.5 + (level(N, E) - H) / (2 * g.R), 0, 1) : 0; if (!k) continue; const r = [g.r[0], g.r[1], g.r[2] + g.R * (1 - k)], v = at(r), V = Math.hypot(...v), q = v.map(c => -0.5 * RHO * g.A * k * V * c), b = soft(q, v); add(r, q.map(c => c * b)); }
    // the air
    const W = f.wind, wb = [0, 1, 2].map(i => C[3 * i] * W[0] + C[3 * i + 1] * W[1] + C[3 * i + 2] * W[2]), air = r => at(r).map((c, i) => c - wb[i]), wing = (p, CL, K) => { const v = air(p.r), V = Math.hypot(v[0], v[2]), q = 0.5 * AIR * V * p.A * (1 - p.k); return [q * (CL * v[2] - (0.04 + K * CL * CL) * v[0]), 0, q * (-CL * v[0] - (0.04 + K * CL * CL) * v[2])]; };
    for (const p of this.lift) { const v = air(p.r), a = Math.atan2(v[2], v[0]), d = a - this.a0, fly = Math.abs(a) < 0.45, CL = fly ? clamp(this.CL + (AC.CLa ?? 4.5) * d, -1, this.CLm) : 1.1 * Math.sin(2 * a); add(p.r, fly ? wing(p, CL, AC.K ?? 0.05) : [0, 0, -0.5 * AIR * 1.3 * p.A * (1 - p.k) * v[2] * Math.hypot(...v)]); }
    this.tail0 ??= 0; for (const p of this.tail) { const v = air(p.r), q = 0.5 * AIR * p.A * (1 - p.k) * Math.hypot(...v); add(p.r, [0, 0, -q * (3.4 * (v[2] - Math.abs(v[0]) * this.a0))]); }
    { const p = this.fin, v = air(p.r), q = 0.5 * AIR * p.A * (1 - p.k) * Math.hypot(...v); add(p.r, [0, -q * 2.5 * v[1], 0]); }
    this.wetted = wetted / 12; return { F, M };
  }
  /**
   * Moves it by dt and writes place and attitude into x. f: ground(N, E): height of the calm water or the ground; water(N, E); wave(N, E): the waves
   * above it; wind: [north, east, down]. Returns a violent end, as flight.js reports it, or null.
   */
  move(dt, x, f) {
    const s = this.s, ac = AC, n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n, calm = this.water = f.ground(s[0], s[1]), wet = !f.water || !!f.water(s[0], s[1]), level = (N, E) => calm + (f.wave?.(N, E) ?? 0), around = { wet, bed: f.ground, wind: f.wind ?? [0, 0, 0] }; let hit = null;
    for (let i = 0; i < n && !hit; i++) {
      const C = dcm(s), { F, M } = this.forces(C, around, level, h), om = [s[6], s[7], s[8]], g = Math.hypot(...F) / (ac.m * G), ov = cross(om, [s[3], s[4], s[5]]);
      this.load += (g - this.load) * Math.min(1, h / 0.05); this.most = Math.max(this.most, this.load); if (this.load > HOLDS) hit = { kind: "water", v: this.v, V: this.speed, violent: true };
      const I = [ac.Ix, ac.Iy, ac.Iz].map(k => k * 1.25), gy = cross(om, om.map((w, k) => w * I[k]));      // some water turns with it
      for (let k = 0; k < 3; k++) { s[3 + k] += h * (F[k] / ac.m + C[3 * k + 2] * G - ov[k]); s[6 + k] = clamp(s[6 + k] + h * (M[k] - gy[k]) / I[k], -6, 6); }
      const slow = Math.exp(-h * 1.1 * this.wetted); for (let k = 6; k < 9; k++) s[k] *= slow;
      const V = this.v; for (let k = 0; k < 3; k++) s[k] += V[k] * h; this.run += Math.hypot(V[0], V[1]) * h;
      const [p, q, r] = [s[6], s[7], s[8]], [a, b, c, d] = s.slice(9), o = h / 2; s[9] += o * (-p * b - q * c - r * d); s[10] += o * (p * a + r * c - q * d); s[11] += o * (q * a - r * b + p * d); s[12] += o * (r * a + q * b - p * c); const l = Math.hypot(s[9], s[10], s[11], s[12]); for (let k = 9; k < 13; k++) s[k] /= l;
    }
    this.age += dt; this.touch = this.wetted > 0.02; if (this.touch && wet) this.afloat += dt;
    for (const p of this.parts) if (p.k > 0.03) p.fill = Math.min(1, p.fill + dt / p.tau * Math.min(1, 0.35 + p.k) * (p.k > p.fill ? 1 : 0.1));
    const V = this.speed; this.calm = V < 0.8 && Math.abs(this.s[6]) + Math.abs(this.s[7]) < 0.35 ? this.calm + dt : 0; if (V < 2 && this.stopped === undefined) this.stopped = { run: Math.hypot(s[0] - this.from[0], s[1] - this.from[1]), t: this.age, most: this.most }; if (this.calm > 1.5) this.settled = true;
    const top = -s[2] - calm; const full = this.parts.reduce((t, p) => t + p.V * p.fill, 0) / this.parts.reduce((t, p) => t + p.V, 0);      // a plunge is not the end: with air inside it comes up again
    if (wet && full > 0.3 && V < 6 && this.v[2] > 0 && top < -(Math.max(3, 0.5 * Math.abs(AIRFRAME_POINTS[0][0] - AIRFRAME_POINTS[1][0]) + 1.5))) { this.sunk = this.still = this.settled = true; } if (!wet && this.calm > 3) this.still = true;
    x[0] = s[0]; x[1] = s[1]; x[2] = s[2]; x.fill(0, 3, 9); for (let k = 9; k < 13; k++) x[k] = s[k]; this.e = eulerFromQuat(s); return hit;
  }
}

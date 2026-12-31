// What makes the parts of a broken aircraft solid: each one is a handful of boxes fitted to what is drawn, and boxes push each
// other away instead of passing through. The simulator (wreck.js) and the test lab in the hangar (js/lab-wing.js) share it.
// No three.js here: the headless tests use the same file. A body has x (middle), q (attitude, [x, y, z, w]), v, w, m (mass) and
// boxes [{ c, h }] in its own axes; `fixed` ones push but are not pushed.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const turn = (q, v) => { const u = cross(q, v), t = [2 * u[0], 2 * u[1], 2 * u[2]], c = cross(q, t); return [v[0] + q[3] * t[0] + c[0], v[1] + q[3] * t[1] + c[1], v[2] + q[3] * t[2] + c[2]]; };

/**
 * Points all over the drawn triangles, at most `step` apart. list: [{ position, index, m }], m: the 16 numbers of a matrix (columns
 * first) that brings the points into the axes wanted.
 */
export function pointsOn(list, step = 0.25) {
  const out = [];
  for (const { position: P, index: I, m } of list) {
    const V = new Float64Array(3 * P.count); for (let i = 0, k = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); for (let d = 0; d < 3; d++) out.push(V[k++] = m[d] * x + m[4 + d] * y + m[8 + d] * z + m[12 + d]); }
    for (let i = 0, n = I ? I.count : P.count; i + 2 < n; i += 3) {      // the corners are in; large triangles need points between them
      const T = [0, 1, 2].map(k => 3 * (I ? I.getX(i + k) : i + k)), L = [0, 1, 2].map(k => { const p = T[k], q = T[(k + 1) % 3]; return Math.hypot(V[p] - V[q], V[p + 1] - V[q + 1], V[p + 2] - V[q + 2]); }), k0 = L[0] < L[1] ? (L[0] < L[2] ? 0 : 2) : L[1] < L[2] ? 1 : 2, far = Math.max(...L); if (far <= step) continue;
      // a and b: the short side, c: the corner across; a sliver needs points along it only
      const a = T[k0], b = T[(k0 + 1) % 3], c = T[(k0 + 2) % 3], N = Math.min(60, Math.ceil(far / step)), M = L[k0] <= step ? 0 : Math.min(60, Math.ceil(L[k0] / step));
      for (let j = 0; j < N; j++) for (let k = 0; k <= M; k++) { const v = j / N, u = M ? (1 - v) * k / M : 0, w = 1 - u - v; for (let d = 0; d < 3; d++) out.push(V[a + d] * w + V[b + d] * u + V[c + d] * v); }
    }
  }
  return out;
}

const PAD = 0.1, room = b => (b[3] - b[0] + PAD) * (b[4] - b[1] + PAD) * (b[5] - b[2] + PAD);
/** At most `most` boxes that hold all points [x, y, z, x, ...]: the one with the most empty room is cut in two until nothing is gained. */
export function boxesOf(points, most = 6) {
  const N = points.length / 3; if (!N) return [];
  const round = ids => { let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9; for (const i of ids) { const x = points[3 * i], y = points[3 * i + 1], z = points[3 * i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; } return [x0, y0, z0, x1, y1, z1]; };
  const K = 16, best = p => {      // where a cut saves the most room: 15 places along each axis
    const { ids, b } = p; p.gain = 0;
    for (let d = 0; d < 3; d++) {
      const lo = b[d], w = (b[d + 3] - lo) / K; if (w < 0.03) continue;
      const bin = new Float64Array(6 * K).fill(1e9); for (const i of ids) { const o = 6 * Math.min(K - 1, Math.floor((points[3 * i + d] - lo) / w)); for (let e = 0; e < 3; e++) { const v = points[3 * i + e]; if (v < bin[o + e]) bin[o + e] = v; if (-v < bin[o + e + 3]) bin[o + e + 3] = -v; } }
      const grow = order => { const a = [1e9, 1e9, 1e9, 1e9, 1e9, 1e9]; return order.map(i => { for (let e = 0; e < 6; e++) a[e] = Math.min(a[e], bin[6 * i + e]); return room([a[0], a[1], a[2], -a[3], -a[4], -a[5]]); }); }, order = [...Array(K).keys()], up = grow(order), down = grow([...order].reverse()).reverse();
      for (let i = 1; i < K; i++) { const g = room(b) - up[i - 1] - down[i]; if (g > p.gain) { p.gain = g; p.cut = [d, lo, w, i]; } }
    }
    return p;
  };
  const every = Array.from({ length: N }, (_, i) => i), list = [best({ ids: every, b: round(every) })], all = room(list[0].b);
  while (list.length < most) {
    let k = 0; list.forEach((p, i) => { if (p.gain > list[k].gain) k = i; }); const p = list[k]; if (p.gain < 0.004 * all) break; const [d, lo, w, n] = p.cut, one = [], two = [];
    for (const i of p.ids) (Math.min(15, Math.floor((points[3 * i + d] - lo) / w)) < n ? one : two).push(i); list.splice(k, 1, best({ ids: one, b: round(one) }), best({ ids: two, b: round(two) }));
  }
  return list.map(({ b }) => ({ c: [0, 1, 2].map(d => (b[d] + b[d + 3]) / 2), h: [0, 1, 2].map(d => Math.max(0.015, (b[d + 3] - b[d]) / 2)) }));
}

/** The box round all boxes of a body: { c, h }. */
export function around(boxes) { const lo = [0, 1, 2].map(d => Math.min(...boxes.map(b => b.c[d] - b.h[d]))), hi = [0, 1, 2].map(d => Math.max(...boxes.map(b => b.c[d] + b.h[d]))); return { c: lo.map((v, d) => (v + hi[d]) / 2), h: lo.map((v, d) => (hi[d] - v) / 2) }; }

/** Boxes of a body where it is now: middle, half sizes, the three axes and the radius of the ball round it. */
export function placed(o) {
  const A = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(e => turn(o.q, e));
  return o.boxes.map(({ c, h }) => ({ c: [0, 1, 2].map(i => o.x[i] + A[0][i] * c[0] + A[1][i] * c[1] + A[2][i] * c[2]), h, A, r: Math.hypot(...h) }));
}
const reach = o => (o.reach ??= Math.max(...o.boxes.map(b => Math.hypot(...b.c) + Math.hypot(...b.h))));
/** Whether two bodies may touch within the next moment. */
export const near = (a, b, more = 0) => Math.hypot(a.x[0] - b.x[0], a.x[1] - b.x[1], a.x[2] - b.x[2]) < reach(a) + reach(b) + more;

const corners = b => [0, 1, 2, 3, 4, 5, 6, 7].map(o => [0, 1, 2].map(i => b.c[i] + (o & 1 ? 1 : -1) * b.h[0] * b.A[0][i] + (o & 2 ? 1 : -1) * b.h[1] * b.A[1][i] + (o & 4 ? 1 : -1) * b.h[2] * b.A[2][i]));
const inside = (p, b, more) => { const d = [p[0] - b.c[0], p[1] - b.c[1], p[2] - b.c[2]]; return b.A.every((e, k) => Math.abs(dot(d, e)) <= b.h[k] + more); };
/** How two placed boxes overlap: { n: the shortest way out for a, d: how far, at: where they touch }, or null. */
export function overlap(a, b) {
  const D = [a.c[0] - b.c[0], a.c[1] - b.c[1], a.c[2] - b.c[2]]; if (Math.hypot(...D) > a.r + b.r) return null; let d = 1e9, n = null;
  const test = (e, bias) => { const s = dot(D, e), g = a.h[0] * Math.abs(dot(a.A[0], e)) + a.h[1] * Math.abs(dot(a.A[1], e)) + a.h[2] * Math.abs(dot(a.A[2], e)) + b.h[0] * Math.abs(dot(b.A[0], e)) + b.h[1] * Math.abs(dot(b.A[1], e)) + b.h[2] * Math.abs(dot(b.A[2], e)) - Math.abs(s); if (g <= 0) return false; if (g + bias < d) { d = g; n = s < 0 ? e.map(k => -k) : e; } return true; };
  for (const e of [...a.A, ...b.A]) if (!test(e, 0)) return null;
  for (const e of a.A) for (const f of b.A) { const c = cross(e, f), l = Math.hypot(...c); if (l > 0.05 && !test(c.map(k => k / l), 0.004)) return null; }
  let at = corners(a).filter(p => inside(p, b, 0.005)).concat(corners(b).filter(p => inside(p, a, 0.005)));
  if (!at.length) {      // edge against edge: half way between the points that reach farthest
    const far = (o, s) => [0, 1, 2].map(i => o.c[i] + s * o.A.reduce((t, e, k) => { const q = dot(e, n); return t + (Math.abs(q) < 0.02 ? 0 : Math.sign(q)) * o.h[k] * e[i]; }, 0)), p = far(a, -1), q = far(b, 1); at = [p.map((v, i) => (v + q[i]) / 2)];
  }
  return { n, d, at };
}

const RUB = 0.35;
/**
 * Two bodies that touch: they bounce a little, rub, and are moved apart. A body that lies still counts as fixed until it is struck
 * hard. Returns how hard they met [m/s], 0 where they do not touch.
 */
export function meet(a, b) {
  if (!near(a, b)) return 0; const A = placed(a), B = placed(b), all = []; for (const p of A) for (const q of B) { const o = overlap(p, q); if (o) all.push(o); } if (!all.length) return 0;
  const held = o => o.fixed || o.still, speed = (o, r) => { const u = o.w ? cross(o.w, r) : [0, 0, 0]; return [0, 1, 2].map(i => (o.v?.[i] ?? 0) + u[i]); }, arm = (o, p) => [p[0] - o.x[0], p[1] - o.x[1], p[2] - o.x[2]]; let hard = 0;
  for (const { n, at } of all) for (const p of at) { const u = speed(a, arm(a, p)), w = speed(b, arm(b, p)); hard = Math.max(hard, -(dot(u, n) - dot(w, n))); }
  if (hard > 1.2) for (const o of [a, b]) if (o.still) { o.still = false; o.calm = 0; }
  const ma = held(a) ? 0 : 1 / a.m, mb = held(b) ? 0 : 1 / b.m; if (!ma && !mb) return 0; const push = (o, k, r, P) => { if (!k) return; const J = P.map(v => v * k); for (let i = 0; i < 3; i++) o.v[i] += J[i]; o.spin(r, J); };
  for (let round = 0; round < 4; round++) for (const { n, at } of all) for (const p of at) {
    const ra = arm(a, p), rb = arm(b, p), u = speed(a, ra), w = speed(b, rb), g = u.map((v, i) => v - w[i]), into = dot(g, n); if (into >= 0) continue;
    const give = d => (ma ? ma * a.give(ra, d) : 0) + (mb ? mb * b.give(rb, d) : 0), N = -(1 + (into < -1 && !round ? 0.15 : 0)) * into / give(n), t = g.map((v, i) => v - into * n[i]), T = Math.hypot(...t), P = n.map(v => v * N);
    if (T > 1e-4) { const d = t.map(v => -v / T), F = Math.min(RUB * N, T / give(d)); for (let i = 0; i < 3; i++) P[i] += d[i] * F; }
    push(a, ma, ra, P); push(b, mb, rb, P.map(v => -v));
  }
  // apart again: the deepest first, what is left of the others after that
  const moved = [0, 0, 0]; for (const { n, d } of all.sort((p, q) => q.d - p.d)) { const left = d - 0.002 - dot(moved, n); if (left > 0) for (let i = 0; i < 3; i++) moved[i] += n[i] * left * 0.6; }
  for (let i = 0; i < 3; i++) { a.x[i] += moved[i] * ma / (ma + mb); b.x[i] -= moved[i] * mb / (ma + mb); }
  a.leans = b.leans = true; return Math.max(hard, 0.01);
}

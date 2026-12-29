/*
 * Paint for a design: themes drawn as flat pictures that craft3d.js wraps round the fuselage, wing, tailplane and fin. The
 * hangar and the simulator both use this file, so a paint job looks the same in both.
 *
 * A paint job is { theme, colors: ['#rrggbb', ...], tip: '#rrggbb' or null, finish }. colors[0] is the base coat and
 * colors[1] the colour that covers most of the fuselage besides it. Wing tips, tail tips and spinner take colors[1]
 * unless `tip` says otherwise.
 *
 * The pictures are drawn in metres. Fuselage: x aft from the nose, y round the skin from the crown (0) to the belly (h), the same
 * on both sides; the windows lie between 0.17 h and 0.42 h. Wing, tailplane and fin: x from the root to the tip, y aft from
 * the leading edge, the same above and below unless a theme asks for `under`.
 */
const hex = (v) => '#' + v.map((c) => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, '0')).join('');
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const mix = (a, b, t) => { const p = rgb(a), q = rgb(b); return hex(p.map((v, i) => v + (q[i] - v) * t)); };
const TAU = 2 * Math.PI;
/** The same row of numbers from 0 to 1 every time. */
const dice = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// ------------------------------------------------------------------ brushes
const box = (g, c, x0, y0, x1, y1) => { g.fillStyle = c; g.fillRect(x0, y0, x1 - x0, y1 - y0); };
function shape(g, c, pts) { g.fillStyle = c; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); }
/** A smooth closed outline through the points. */
function blob(g, c, pts) {
  const n = pts.length, at = (i) => pts[(i + n) % n]; g.fillStyle = c; g.beginPath(); g.moveTo(...pts[0]);
  for (let i = 0; i < n; i++) { const [a, b, d, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; g.bezierCurveTo(b[0] + (d[0] - a[0]) / 6, b[1] + (d[1] - a[1]) / 6, d[0] - (e[0] - b[0]) / 6, d[1] - (e[1] - b[1]) / 6, ...d); }
  g.fill();
}
/** A band along a line y(x) from x0 to x1; its half width may change along the way. */
function band(g, c, x0, x1, y, half) {
  const up = [], down = []; for (let i = 0; i <= 80; i++) { const x = x0 + (x1 - x0) * i / 80, r = typeof half === 'function' ? half(x) : half; up.push([x, y(x) - r]); down.push([x, y(x) + r]); }
  shape(g, c, up.concat(down.reverse()));
}
const ease = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

/**
 * Hot-rod flames: one outline of tongues that lick aft, with round gaps between them.
 * tongues: [across, length, bend] of each tip, gaps: [across, depth, radius] before, between and after them.
 * neck: how much a gap narrows behind its round front. The outline is made with x aft and y across; swap = true turns that round for the wing.
 */
function flames(g, fill, tongues, gaps, { swap, neck = 0.3 }) {
  const p = new Path2D(), f = (s, a) => (swap ? [a, s] : [s, a]), curve = (...q) => p.bezierCurveTo(...f(q[0], q[1]), ...f(q[2], q[3]), ...f(q[4], q[5]));
  p.moveTo(...f(-1, gaps[0][0])); p.lineTo(...f(gaps[0][1], gaps[0][0]));
  tongues.forEach(([a, len, bend], i) => {
    const [a0, d0, r0] = gaps[i], [a1, d1, r1] = gaps[i + 1], w = a1 - a0, R0 = len - d0 - 3.4 * r0, R1 = len - d1 - 3.4 * r1;
    curve(d0, a0 + 0.55 * r0, d0 + 0.45 * r0, a0 + r0, d0 + r0, a0 + r0);
    curve(d0 + 1.9 * r0, a0 + r0, d0 + 2.3 * r0, a0 + neck * r0, d0 + 3.4 * r0, a0 + neck * r0);
    curve(d0 + 3.4 * r0 + 0.42 * R0, a0 + neck * r0, len - 0.42 * R0, a - bend - 0.1 * w, len, a);
    curve(len - 0.42 * R1, a - bend + 0.16 * w, d1 + 3.4 * r1 + 0.42 * R1, a1 - neck * r1, d1 + 3.4 * r1, a1 - neck * r1);
    curve(d1 + 2.3 * r1, a1 - neck * r1, d1 + 1.9 * r1, a1 - r1, d1 + r1, a1 - r1);
    curve(d1 + 0.45 * r1, a1 - r1, d1, a1 - 0.55 * r1, d1, a1);
  });
  p.lineTo(...f(-1, gaps[gaps.length - 1][0])); p.closePath(); g.fillStyle = fill; g.fill(p);
}
/** The flames of one part, twice: a large one in the main colour, on it a smaller one that glows towards the front. */
function fire(g, [, main, second, third], tongues, gaps, { deep, swap }) {
  const heat = swap ? g.createLinearGradient(0, 0, 0, deep) : g.createLinearGradient(0, 0, deep, 0); heat.addColorStop(0, third); heat.addColorStop(0.12, third); heat.addColorStop(0.42, second); heat.addColorStop(0.85, main);
  flames(g, main, tongues, gaps, { swap });
  flames(g, heat, tongues.map(([a, l, b]) => [a, 0.72 * l, 0.75 * b]), gaps.map(([a, d, r]) => [a, 0.5 * d, 1.4 * r]), { swap, neck: 0.85 });
}
/** Flames all along a leading edge. */
function edgeFire(g, c, w, h, n, seed) {
  const r = dice(seed), step = w / n, gaps = [], tongues = [];
  for (let i = 0; i <= n; i++) gaps.push([i * step, h * (0.09 + 0.08 * r()), 0.17 * step]);
  for (let i = 0; i < n; i++) tongues.push([(i + 0.62) * step, h * (i % 2 ? 0.62 + 0.1 * r() : 0.88 + 0.08 * r()), 0.3 * step]);
  fire(g, c, tongues, gaps, { deep: 0.62 * h, swap: true });
}
function chequers(g, c, x0, x1, y0, y1, size) {
  const nx = Math.max(1, Math.round((x1 - x0) / size)), ny = Math.max(1, Math.round((y1 - y0) / size)), dx = (x1 - x0) / nx, dy = (y1 - y0) / ny;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if ((i + j) % 2) box(g, c, x0 + i * dx, y0 + j * dy, x0 + (i + 1) * dx, y0 + (j + 1) * dy);
}
/** Patches of camouflage with soft bends but hard edges. */
function patches(g, c, w, h, n, size, seed) {
  const r = dice(seed); for (let k = 0; k < n; k++) {
    const x = w * (k + r()) / n, y = h * r(), pts = [], m = 9, turn = r() * TAU; for (let i = 0; i < m; i++) { const q = size * (0.65 + 0.5 * r()), a = turn + TAU * i / m; pts.push([x + 1.5 * q * Math.cos(a), y + 0.75 * q * Math.sin(a)]); } blob(g, c, pts);
  }
}
/** Pointed stripes from one edge towards the middle, for the tiger. */
function claws(g, c, w, y0, y1, n, seed) {
  const r = dice(seed), H = y1 - y0; for (let i = 0; i < n; i++) {
    const x = w * (i + 0.2 + 0.6 * r()) / n, t = w / n * (0.22 + 0.16 * r()), e = y0 + H * (0.62 + 0.38 * r()), lean = w / n * (0.5 + 0.5 * r());
    g.fillStyle = c; g.beginPath(); g.moveTo(x - t, y0); g.bezierCurveTo(x - 0.5 * t, y0 + 0.4 * H, x + 0.1 * lean, y0 + 0.5 * H, x + lean, e); g.bezierCurveTo(x + 0.4 * lean + t, y0 + 0.5 * H, x + t, y0 + 0.35 * H, x + t, y0); g.closePath(); g.fill();
  }
}
function facets(g, colors, w, h, size, seed) {
  const r = dice(seed), nx = Math.max(2, Math.round(w / size)), ny = Math.max(1, Math.round(h / size)), at = [];
  for (let j = 0; j <= ny; j++) { at.push([]); for (let i = 0; i <= nx; i++) at[j].push([(i + (i % nx ? 0.7 * (r() - 0.5) : 0)) * w / nx, (j + (j % ny ? 0.7 * (r() - 0.5) : 0)) * h / ny]); }
  let last = -1; const next = () => { let k; do k = Math.floor(r() * colors.length); while (k === last); last = k; return colors[k]; };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const [a, b, c, d] = [at[j][i], at[j][i + 1], at[j + 1][i + 1], at[j + 1][i]]; const halves = r() < 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]; halves.forEach((t) => { const c1 = next(); shape(g, c1, t); g.strokeStyle = c1; g.lineWidth = 0.006; g.stroke(); }); }
}
/** Rays from a point, every second one painted. */
function rays(g, c, x, y, from, to, n, far) { for (let i = 0; i < n; i++) { const a = from + (to - from) * (i + 0.25) / n, b = from + (to - from) * (i + 0.75) / n; shape(g, c, [[x, y], [x + far * Math.cos(a), y + far * Math.sin(a)], [x + far * Math.cos(b), y + far * Math.sin(b)]]); } }

// ------------------------------------------------------------------- themes
/**
 * colours: what the visitor can change, in the order of `colors`. sets: ready colours, the first is the usual one.
 * body, wing, tail and fin draw on the base coat; tail and fin fall back on the wing. The tips come on top of them.
 */
export const THEMES = [
  {
    id: 'classic', name: 'Classic line', colours: ['Base coat', 'Main colour', 'Second colour'], metalSpinner: true,
    sets: [['Signal orange', '#f4f4f2', '#ff7a3d', '#2b3440'], ['Primer green', '#f4f4f2', '#a8b43c', '#33431f'], ['Barn red', '#f4f4f2', '#c3301f', '#4a1a14'], ['Lake blue', '#f4f4f2', '#2f7fb8', '#173a5a'], ['Yellow and black', '#f4f4f2', '#f0be1d', '#22221f']],
    body(g, w, h, [, a, b]) { box(g, a, 0.06 * w, 0.5 * h, 0.96 * w, 0.565 * h); box(g, b, 0.06 * w, 0.578 * h, 0.96 * w, 0.615 * h); },
    wing() {},
  },
  {
    id: 'flames', name: 'Hot rod flames', colours: ['Base coat', 'Flame edge', 'Flame middle', 'Flame heart'],
    sets: [['Black', '#17181b', '#d81f14', '#ff7a12', '#ffd21f'], ['White', '#f3f3ef', '#d81f14', '#ff7a12', '#ffd21f'], ['Racing blue', '#123f94', '#e0231a', '#ff8412', '#ffdc2e'], ['Ghost blue', '#0e1526', '#1c5fe0', '#29a9f2', '#d9f6ff'], ['Green fire', '#15181a', '#159447', '#74cf2c', '#eef56a']],
    body(g, w, h, c) {
      fire(g, c, [[0.1, 0.44, 0.05], [0.4, 0.5, 0.08], [0.56, 0.9, 0.09], [0.76, 0.62, 0.1], [0.93, 0.78, 0.05]].map(([a, l, b]) => [a * h, l * w, b * h]),
        [[0, 0.16], [0.2, 0.12], [0.455, 0.19], [0.655, 0.25], [0.84, 0.17], [1, 0.22]].map(([a, d], i) => [a * h, d * w, (i % 5 ? 0.042 : 0.03) * h]), { deep: 0.48 * w });
    },
    wing(g, w, h, c) { edgeFire(g, c, w, h, Math.max(4, Math.round(w / 0.78)), 77); },
    fin(g, w, h, c) { edgeFire(g, c, w, h, 3, 41); },
  },
  {
    id: 'stripes', name: 'Twin stripes', colours: ['Base coat', 'Stripes', 'Pinstripe'],
    sets: [['Blue and white', '#1b4f9c', '#f4f4f0', '#c9d6ea'], ['White and blue', '#f4f4f0', '#1d55ab', '#16294a'], ['Red and white', '#b81d1d', '#f6f3ea', '#f0c9bd'], ['Sky and orange', '#8cc4de', '#f0682a', '#1d3c56'], ['Graphite and lime', '#3a3f45', '#b9dc3a', '#e9f3c4']],
    body(g, w, h, [, a, b]) { box(g, a, 0, 0.03 * h, w, 0.13 * h); box(g, b, 0, 0.142 * h, w, 0.15 * h); box(g, a, 0, 0.6 * h, w, 0.72 * h); box(g, b, 0, 0.735 * h, w, 0.745 * h); },
    wing(g, w, h, [, a, b]) { const x = 0.5 * w, t = 0.17; box(g, a, x - 1.35 * t, -h, x - 0.2 * t, 2 * h); box(g, a, x + 0.2 * t, -h, x + 1.35 * t, 2 * h); box(g, b, x - 1.62 * t, -h, x - 1.5 * t, 2 * h); box(g, b, x + 1.5 * t, -h, x + 1.62 * t, 2 * h); },
    tail() {}, fin() {},
  },
  {
    id: 'retro', name: 'Retro bands', colours: ['Base coat', 'Wide band', 'Middle band', 'Thin band'],
    sets: [['Seventies brown', '#f3ead6', '#a63d1c', '#e58a1f', '#f2c14b'], ['Beach', '#f5f1e4', '#0f7f86', '#f28a53', '#f6cf6d'], ['Berry', '#f4eee8', '#7d1e4f', '#d8506a', '#f3a27f'], ['Forest', '#f1efe0', '#285b3a', '#7da13c', '#d9bf4a'], ['Night', '#1c2436', '#e4572e', '#f2a541', '#f4e3b2']],
    body(g, w, h, [, a, b, c]) {
      const up = (k) => (x) => h * (k - (k - 0.02) * 1.15 * ease((x / w - 0.5) / 0.46)), wide = (q) => (x) => h * q * (0.55 + 0.45 * ease(x / w / 0.3)) * (1 + 0.9 * ease((x / w - 0.55) / 0.4));
      band(g, a, 0, w, up(0.73), wide(0.062)); band(g, b, 0, w, up(0.61), wide(0.038)); band(g, c, 0, w, up(0.527), wide(0.022));
    },
    wing(g, w, h, [, a, b, c]) { const s = (k, t, q) => shape(g, q, [[k * w, 0], [(k + t) * w, 0], [(k + t - 0.1) * w, h], [(k - 0.1) * w, h]]); s(0.5, 0.045, c); s(0.565, 0.07, b); s(0.655, 0.11, a); },
    tail() {},
    fin(g, w, h, [, a, b, c]) { const s = (k, t, q) => box(g, q, k * w, -h, (k + t) * w, 2 * h); s(0.02, 0.24, a); s(0.31, 0.15, b); s(0.51, 0.09, c); },
  },
  {
    id: 'sunburst', name: 'Sunburst', colours: ['Base coat', 'Rays', 'Trim line'],
    sets: [['Blue and gold', '#f6f3ea', '#1a53a6', '#f0b51e'], ['Burgundy', '#efe3c8', '#7c1d2c', '#1d2a44'], ['Yellow and black', '#f5c518', '#1d1d1b', '#fbf3d0'], ['Purple', '#f3eef2', '#5b2a86', '#e8873a'], ['Teal', '#f2f4ec', '#0b7a75', '#d9622b']],
    body(g, w, h, [, a, b]) {
      shape(g, a, [[0, 0.44 * h], [0.17 * w, 0.44 * h], [w, 0.12 * h], [w, 0.34 * h], [0.17 * w, 0.55 * h], [w, 0.5 * h], [w, 0.68 * h], [0.17 * w, 0.64 * h], [w, 0.82 * h], [w, h], [0, h]]);
      band(g, b, 0, 0.17 * w, () => 0.425 * h, 0.012 * h); shape(g, b, [[0.17 * w, 0.413 * h], [w, 0.085 * h], [w, 0.108 * h], [0.17 * w, 0.437 * h]]);
    },
    wing(g, w, h, [, a]) { rays(g, a, -0.06 * w, 1.15 * h, -0.5 * Math.PI, 0, 8, 1.6 * w); },
    fin(g, w, h, [, a]) { rays(g, a, -0.3 * w, h, -0.62 * Math.PI, 0.12 * Math.PI, 8, 3 * w); },
  },
  {
    id: 'bolt', name: 'Lightning', colours: ['Base coat', 'Bolt', 'Outline'],
    sets: [['Navy and yellow', '#16264a', '#ffc91f', '#f6f4e8'], ['White and red', '#f4f4f0', '#d3261c', '#1c2230'], ['Silver and blue', '#b9c0c6', '#1557c0', '#f6f8fa'], ['Black and cyan', '#15171c', '#20c4e8', '#e9fbff'], ['Red and gold', '#a5161a', '#f6b81a', '#fff3cf']],
    body(g, w, h, [, a, b]) {
      const z = (o) => [[0, 0.47 - o], [0.33, 0.5 - o], [0.3 - 0.4 * o, 0.62 - o], [0.62, 0.5 - o], [0.585 - 0.4 * o, 0.6 - o], [1.02, 0.44 - o], [1.02, 0.5 + o], [0.5 - 0.5 * o, 0.79 + o], [0.535 - 0.6 * o, 0.65 + o], [0.21 - 0.5 * o, 0.83 + o], [0.24 - 0.6 * o, 0.71 + o], [0, 0.76 + o]].map(([x, y]) => [x * w, y * h]);
      shape(g, b, z(0.022)); shape(g, a, z(0));
    },
    wing(g, w, h, [, a, b]) {
      const z = (o) => [[0, 0.2 - o], [0.42, 0.34 - o], [0.38 - 0.2 * o, 0.52 - o], [0.9, 0.3 - o], [0.9, 0.36 + o], [0.31 - 0.3 * o, 0.8 + o], [0.35 - 0.4 * o, 0.6 + o], [0, 0.66 + o]].map(([x, y]) => [x * w, y * h]);
      shape(g, b, z(0.035)); shape(g, a, z(0));
    },
    tail() {},
    fin(g, w, h, [, a, b]) { const z = (o) => [[-0.1, 0.35 - o], [0.42 + 0.3 * o, 0.3 - o], [0.38 + 0.3 * o, 0.48 - o], [0.9, 0.45 - o], [0.9, 0.5 + o], [0.24, 0.85 + o], [0.28, 0.63 + o], [-0.1, 0.78 + o]].map(([x, y]) => [x * w, y * h]); shape(g, b, z(0.03)); shape(g, a, z(0)); },
  },
  {
    id: 'ribbon', name: 'Ribbon', colours: ['Base coat', 'Wide ribbon', 'Second ribbon', 'Thin ribbon'],
    sets: [['Airline blue', '#f5f6f6', '#123f8c', '#2f9bd8', '#f2a51f'], ['Sunset', '#fbf6ee', '#d23a4b', '#f58a3c', '#6b2c6f'], ['Emerald', '#f4f6f2', '#0c6b4f', '#3fb28a', '#e0b23a'], ['Midnight', '#141c33', '#2e6be0', '#7ad0f2', '#f4f4f0'], ['Coral', '#f7f3ef', '#e4604e', '#143b52', '#8ec7c4']],
    body(g, w, h, [, a, b, c]) {
      const y = (k, s) => (x) => { const t = x / w; return h * (k + 0.07 * Math.sin(5.2 * t + s) - 0.72 * ease((t - 0.52) / 0.5) * (k - 0.02)); }, r = (q) => (x) => h * q * (0.25 + 1.25 * ease(x / w / 0.75));
      band(g, a, 0, w, y(0.8, 0.2), r(0.125)); band(g, b, 0, w, y(0.62, 0.55), r(0.042)); band(g, c, 0, w, y(0.535, 0.75), r(0.014));
    },
    wing(g, w, h, [, a, b, c]) {
      const s = (k, q, t) => { g.fillStyle = q; g.beginPath(); g.moveTo(k * w, 0); g.bezierCurveTo((k + 0.1) * w, 0.35 * h, (k - 0.16) * w, 0.6 * h, (k - 0.06) * w, h); g.lineTo((k - 0.06 + t) * w, h); g.bezierCurveTo((k - 0.16 + t) * w, 0.6 * h, (k + 0.1 + t) * w, 0.35 * h, (k + t) * w, 0); g.fill(); };
      s(0.5, c, 0.018); s(0.55, b, 0.06); s(0.645, a, 0.13);
    },
    tail() {},
    fin(g, w, h, [z, a, b, c]) { const s = (q, k) => { g.fillStyle = q; g.beginPath(); g.moveTo(-0.1 * w, -0.2 * h); g.lineTo(k * w, -0.2 * h); g.bezierCurveTo((k - 0.12) * w, 0.35 * h, (k + 0.14) * w, 0.6 * h, (k + 0.02) * w, 1.1 * h); g.lineTo(-0.1 * w, 1.1 * h); g.fill(); }; s(c, 0.62); s(z, 0.575); s(b, 0.55); s(a, 0.4); },
  },
  {
    id: 'chequer', name: 'Chequers', colours: ['Base coat', 'Main colour', 'Chequers'],
    sets: [['Yellow and black', '#f7f5ee', '#f2b90f', '#1c1c1a'], ['Red and white', '#c5211c', '#f7f4ec', '#1c1c1a'], ['Blue', '#f4f5f4', '#1a56a8', '#12284a'], ['Orange', '#2b2e33', '#f26b1d', '#f5f2ea'], ['Green', '#f4f4ea', '#1e7a3f', '#123a20']],
    body(g, w, h, [, a, b]) { box(g, a, 0, 0, 0.165 * w, h); chequers(g, b, 0.07 * w, 0.165 * w, 0, h, h / 12); box(g, a, 0.165 * w, 0.55 * h, w, 0.76 * h); box(g, b, 0.165 * w, 0.78 * h, w, 0.8 * h); },
    wing(g, w, h, [, a, b]) { box(g, a, 0.56 * w, 0, w, h); chequers(g, b, 0.58 * w, 0.835 * w, 0, h, h / 6); },
    tail() {},
    fin(g, w, h, [, a, b]) { box(g, a, 0, 0, w, h); chequers(g, b, 0, 0.76 * w, 0, h, h / 6); },
  },
  {
    id: 'shark', name: 'Shark mouth', colours: ['Top coat', 'Mouth', 'Lips and eye'],
    sets: [['Desert', '#8d7a55', '#c4251b', '#17181a'], ['Olive', '#5a6140', '#c4251b', '#17181a'], ['Sea grey', '#6f7f8c', '#d02a20', '#141a22'], ['Deep blue', '#1f3d66', '#e23b2c', '#0c1424'], ['Bubble gum', '#e58bb0', '#8a1846', '#3a1024']],
    body(g, w, h, [c, a, b]) {
      const pale = mix(c, '#f2f2ea', 0.68), pts = [[0, 0.94 * h]]; for (let i = 0; i <= 30; i++) { const t = i / 30; pts.push([t * w, h * (0.72 - 0.05 * Math.sin(7 * t) - 0.12 * ease((t - 0.6) / 0.4))]); } shape(g, pale, pts.concat([[w, h], [0, h]]));
      // mouth: the corner lies under the windscreen, the jaws meet below the spinner
      const x1 = 0.215 * w, top = (t) => h * (0.6 - 0.09 * t * t), low = (t) => h * (0.95 - 0.42 * t ** 2.2), jaw = (o) => { g.beginPath(); g.moveTo(-0.02 * w, top(0) - o * h); g.bezierCurveTo(0.09 * w, h * (0.62 - o), 0.15 * w, h * (0.55 - o), x1 + 0.35 * o * h, h * (0.5 - 0.6 * o)); g.bezierCurveTo(0.2 * w + o * h, h * (0.68 + o), 0.12 * w, h * (0.93 + o), -0.02 * w, h * (0.95 + o)); g.closePath(); };
      g.fillStyle = b; jaw(0.022); g.fill(); g.save(); g.fillStyle = a; jaw(0); g.fill(); g.clip();
      const edge = (t, up) => { const q = (p0, p1, p2, p3) => (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3; return up ? [q(-0.02, 0.09, 0.15, 0.215) * w, q(0.6, 0.62, 0.55, 0.5) * h] : [q(-0.02, 0.12, 0.2, 0.215) * w, q(0.95, 0.93, 0.68, 0.5) * h]; };
      for (const up of [true, false]) for (let i = 0; i < 9; i++) { const p = edge(0.16 + 0.8 * i / 9, up), q = edge(0.16 + 0.8 * (i + 0.94) / 9, up), l = h * 0.105 * (1 - 0.062 * i), m = [(p[0] + q[0]) / 2 + 0.012 * w, (p[1] + q[1]) / 2 + (up ? l : -l)]; g.fillStyle = '#f7f5ee'; g.beginPath(); g.moveTo(...p); g.quadraticCurveTo((p[0] + m[0]) / 2 - 0.004 * w, (p[1] + m[1]) / 2, ...m); g.quadraticCurveTo((q[0] + m[0]) / 2 + 0.006 * w, (q[1] + m[1]) / 2, ...q); const o = up ? -0.06 * h : 0.06 * h; g.lineTo(q[0], q[1] + o); g.lineTo(p[0], p[1] + o); g.fill(); }
      g.restore();
      // eye
      const ex = 0.118 * w, ey = 0.36 * h, eye = (s) => { g.beginPath(); g.moveTo(ex - 0.034 * w * s, ey + 0.045 * h * s); g.quadraticCurveTo(ex - 0.012 * w * s, ey - 0.075 * h * s, ex + 0.038 * w * s, ey - 0.05 * h * s); g.quadraticCurveTo(ex + 0.024 * w * s, ey + 0.075 * h * s, ex - 0.034 * w * s, ey + 0.045 * h * s); g.fill(); };
      g.fillStyle = b; eye(1.25); g.fillStyle = '#f7f5ee'; eye(1); g.fillStyle = b; g.beginPath(); g.ellipse(ex + 0.004 * w, ey - 0.002 * h, 0.011 * w, 0.034 * h, 0, 0, TAU); g.fill();
    },
    wing() {}, under(g, w, h, [c]) { box(g, mix(c, '#f2f2ea', 0.68), 0, 0, w, h); },
  },
  {
    id: 'camo', name: 'Camouflage', colours: ['Base coat', 'Large patches', 'Small patches'],
    sets: [['Woodland', '#71774c', '#4a3b27', '#29331f'], ['Desert', '#c9b184', '#9b6f42', '#6e5a3a'], ['Arctic', '#eef0ee', '#a9b4bc', '#5f6d78'], ['Ocean', '#7fa3b5', '#27506e', '#142e44'], ['Sunset', '#f0a45c', '#b8386b', '#4c2467']],
    body(g, w, h, [, a, b]) { patches(g, a, w, h, 17, 0.36, 11); patches(g, b, w, h, 12, 0.22, 523); },
    wing(g, w, h, [, a, b]) { patches(g, a, w, h, Math.round(2.2 * w), 0.4, 29); patches(g, b, w, h, Math.round(1.6 * w), 0.25, 311); },
  },
  {
    id: 'splinter', name: 'Splinter', colours: ['Base coat', 'Main facets', 'Dark facets', 'Bright facets'],
    sets: [['Ice', '#dfe5ea', '#5f7f9b', '#26394c', '#a9c0d2'], ['Ember', '#3a2326', '#c8371f', '#1f1517', '#f08a2c'], ['Neon', '#1c1e2b', '#6b3df0', '#101119', '#18d3b0'], ['Moss', '#aeb78c', '#5d7440', '#2c3a22', '#d8d9ad'], ['Rose', '#f2dfe0', '#c84a72', '#4b2140', '#f0a3a8']],
    body(g, w, h, [c, a, b, d]) { facets(g, [c, a, a, a, b, d], w, h, 0.62, 7); },
    wing(g, w, h, [c, a, b, d]) { facets(g, [c, a, a, a, b, d], w, h, 0.62, 19); },
  },
  {
    id: 'tiger', name: 'Tiger', colours: ['Base coat', 'Stripes'],
    sets: [['Tiger', '#f08a1c', '#17140f'], ['White tiger', '#f2f1ec', '#22262b'], ['Gold', '#f2c21a', '#3a2208'], ['Jungle', '#7fae3a', '#14301a'], ['Midnight', '#1b2a55', '#e8edf5']],
    body(g, w, h, [, a]) { claws(g, a, w, -0.02 * h, 0.56 * h, 17, 5); claws(g, a, 1.02 * w, 1.02 * h, 0.52 * h, 16, 91); },
    wing(g, w, h, [, a]) { const n = Math.round(w / 0.4); claws(g, a, w, -0.02 * h, 0.55 * h, n, 13); claws(g, a, w, 1.02 * h, 0.5 * h, n, 47); },
  },
  {
    id: 'fade', name: 'Colour fade', colours: ['Nose', 'Tail', 'Between'],
    sets: [['Sunset', '#ffc23c', '#7a1f5c', '#ee5a3a'], ['Lagoon', '#e8f7ee', '#0b4a8a', '#27b3b5'], ['Lava', '#241a1c', '#e8341c', '#8c1c16'], ['Candy', '#ffd3df', '#5a35c8', '#ef5da8'], ['Aurora', '#0f1e3d', '#1fcf8b', '#1b7f9c']],
    body(g, w, h, c) { const q = g.createLinearGradient(0.06 * w, 0, 0.9 * w, 0.25 * h); q.addColorStop(0, c[0]); q.addColorStop(0.36, c[2]); q.addColorStop(0.66, c[1]); g.fillStyle = q; g.fillRect(0, 0, w, h); },
    wing(g, w, h, c) { const q = g.createLinearGradient(0.05 * w, 0, 0.95 * w, 0); q.addColorStop(0, c[0]); q.addColorStop(0.5, c[2]); q.addColorStop(0.95, c[1]); g.fillStyle = q; g.fillRect(0, 0, w, h); },
    fin(g, w, h, c) { box(g, c[1], 0, 0, w, h); }, plainTips: true,
  },
];
export const FINISHES = { gloss: ['Gloss', 0.34, 0.05], satin: ['Matt', 0.8, 0], metal: ['Metallic', 0.3, 0.55] };

const HEX = /^#[0-9a-f]{6}$/i, themeOf = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
/** A usable paint job from whatever was stored: nothing, the number of one of the first five paints, their two colours, or a whole job. */
export function paintJob(p) {
  if (Array.isArray(p)) p = { theme: 'classic', colors: ['#f4f4f2', ...p] };
  else if (!p || typeof p !== 'object') p = { theme: 'classic', colors: (THEMES[0].sets[+p || 0] || THEMES[0].sets[0]).slice(1) };
  const t = themeOf(p.theme), first = t.sets[0].slice(1), own = t.id === p.theme && Array.isArray(p.colors) ? p.colors : [];
  return { theme: t.id, colors: first.map((c, i) => (HEX.test(own[i]) ? own[i].toLowerCase() : c)), tip: HEX.test(p.tip) ? p.tip.toLowerCase() : null, finish: Object.hasOwn(FINISHES, p.finish) ? p.finish : 'gloss' };
}
export const theme = (job) => themeOf(job.theme);
export const tipColour = (job) => job.tip || job.colors[1];

const LINE = { wing: [0.855, 0.87], tail: [0.79, 0.82], fin: [0.8, 0.83] };
/** Draws one part (body, wing, under, tail or fin) of w x h metres into a canvas context that is scaled to metres. */
export function draw(g, job, part, w, h) {
  const t = themeOf(job.theme), c = job.colors, kind = part === 'under' ? 'wing' : part;
  g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip(); box(g, c[0], 0, 0, w, h);
  (part === 'body' ? t.body : part === 'fin' ? t.fin || t.wing : part === 'tail' ? t.tail || t.wing : part === 'under' ? t.under || t.wing : t.wing).call(t, g, w, h, c);
  if (kind !== 'body') { const [a, b] = LINE[kind]; if (!t.plainTips || job.tip) box(g, c[2] && c[2] !== tipColour(job) ? c[2] : c[0], a * w, 0, b * w, h); if (!t.plainTips || job.tip) box(g, tipColour(job), b * w, 0, w, h); }
  g.restore();
}

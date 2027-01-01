// Fetches aerial photos away from the picture, so that flying stays smooth while they arrive. Asked for a square of the map
// it answers with one picture of it, put together from the four sharper squares inside it if `fine` is set.
const get = async url => { const r = await fetch(url); return r.ok ? createImageBitmap(await r.blob()) : null; };
// The year is printed into basemap.at's photos of levels 17 and 18, every 320 pixels: [left, top, width, height] of each. It is covered with the ground just above and below it.
const YEAR = { 17: [242, 87, 29, 15], 18: [177, 23, 29, 15] }, PERIOD = 320;
function cover(p, W, H, [left, top, w, h], X, Y) {                // X, Y: where the picture begins on the map, in pixels of its level
  const first = (a, o) => a - ((o % PERIOD) + PERIOD) % PERIOD;
  for (let y0 = first(top, Y); y0 < H; y0 += PERIOD) for (let x0 = first(left, X); x0 < W; x0 += PERIOD) {
    const x1 = Math.max(0, x0), x2 = Math.min(W, x0 + w), up = y0 - h >= 0, down = y0 + 2 * h <= H; if (!up && !down) continue;
    for (let j = Math.max(0, -y0); j < h && y0 + j < H; j++) {
      const f = up && down ? (j + .5) / h : up ? 0 : 1, a = (y0 - 1 - j) * W, b = (y0 + 2 * h - 1 - j) * W, c = (y0 + j) * W;             // mirrored at the upper and lower edge, one fading into the other
      for (let x = x1; x < x2; x++) for (let k = 0; k < 3; k++) p[4 * (c + x) + k] = (f < 1 ? (1 - f) * p[4 * (a + x) + k] : 0) + (f > 0 ? f * p[4 * (b + x) + k] : 0);
    }
  }
}
// Every source has its own colours, mostly paler than the simulator's own picture of the land. look brings them together, with numbers from comparing both over 1600 km2 around each airport:
// curve: [power, factor] of the brightness, red and blue: [factor, shift in dark places, cast that grey things have in the photo] of green minus red and green minus blue.
const curves = new Map(), curve = ([power, factor]) => { const k = power + "/" + factor; if (!curves.has(k)) curves.set(k, Float32Array.from({ length: 766 }, (_, i) => 255 * factor * (i / 765) ** power)); return curves.get(k); };
function match(p, look) {
  const Y = curve(look.curve), [r1, r0, r2 = 0] = look.red, [b1, b0, b2 = 0] = look.blue;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], g = p[i + 1], b = p[i + 2], sum = r + g + b, shift = 1 - sum / 765, red = r1 * (g - r - r2) + r0 * shift, blue = b1 * (g - b - b2) + b0 * shift, G = Y[sum] + (red + blue) / 3;
    p[i] = G - red; p[i + 1] = G; p[i + 2] = G - blue;            // the array itself keeps them between 0 and 255
  }
}
// Where a car or an aircraft stands in the scene, the one in the photo and its shadow give way to the ground around them. Places are parts of the whole map (0 to 1). There are
// tens of thousands of cars, so they are sorted once into the squares of level 16, and their outlines are made when a photo needs them.
let standing = null, carsFrom = 17; const LEVEL = 2 ** 16, place = (x, y) => Math.floor(x) * LEVEL + Math.floor(y);
function sort({ v, boxes, shade, lat, lon, R }) {
  const n = Math.floor(v.length / 5), D = Math.PI / 180, at = new Map(), planes = [], U = new Float64Array(n), V = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const la = lat + v[5 * i + 1] * .3 / R / D, lo = lon + v[5 * i] * .3 / (R * Math.cos(la * D)) / D; U[i] = (lo + 180) / 360; V[i] = (1 - Math.log(Math.tan(Math.PI / 4 + la * D / 2)) / Math.PI) / 2;
    if ((v[5 * i + 3] & 15) > 6) planes.push(i); else { const k = place(U[i] * LEVEL, V[i] * LEVEL), l = at.get(k); if (l) l.push(i); else at.set(k, [i]); }
  }
  return { v, boxes, shade, lat, U, V, at, planes, R };
}
/** [middle, reach, aircraft or not, width of the rim, its corners and those of its shadow in turn]. */
function outline(S, i) {
  const q = S.v, k = 5 * i, turn = q[k + 2] / 1e4, kind = q[k + 3] & 15, size = (q[k + 3] >> 4) / 100, c = Math.cos(turn), s = Math.sin(turn), air = kind > 6, [sE, sN] = S.shade, la = S.lat + q[k + 1] * .3 / S.R * 180 / Math.PI, m = 1 / (2 * Math.PI * S.R * Math.cos(la * Math.PI / 180)); let r = 0;
  const shapes = S.boxes[kind].flatMap(([x, z, w, l, low, top]) => [low, (low + top) / 2, top, 0].slice(0, low ? 3 : 4).map(h => [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a1, b1]) => { const a = (x + a1 * w / 2) * size, b = (z + b1 * l / 2) * size, E = c * a - s * b + sE * h * size, N = -(s * a + c * b) + sN * h * size; r = Math.max(r, Math.hypot(E, N) + 2); return [E * m, -N * m]; })));
  return [S.U[i], S.V[i], r * m, air, (air ? 1.1 : .55) * m, shapes];
}
function clear(p, W, H, z, x, y) {
  if (!standing || z < 15) return; const n = 2 ** z, list = [...standing.planes], f = LEVEL / n, e = .03;      // e: what reaches in from the next square, at most 18 m
  if (z >= carsFrom) for (let i = Math.floor(x * f - e); i <= Math.floor((x + 1) * f + e - 1e-9); i++) for (let j = Math.floor(y * f - e); j <= Math.floor((y + 1) * f + e - 1e-9); j++) list.push(...standing.at.get(i * LEVEL + j) ?? []);
  const here = list.map(i => outline(standing, i)).filter(([u, v, r]) => u + r > x / n && u - r < (x + 1) / n && v + r > y / n && v - r < (y + 1) / n); if (!here.length) return;
  const g = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true }); g.lineJoin = "round"; g.fillStyle = g.strokeStyle = "#000";
  for (const [u, v, , , rim, shapes] of here) { g.lineWidth = Math.max(1, 2 * rim * n * W); for (const q of shapes) { g.beginPath(); for (let i = 0; i < q.length; i += 2) g.lineTo(((u + q[i]) * n - x) * W, ((v + q[i + 1]) * n - y) * H); g.closePath(); g.fill(); g.stroke(); } }
  const m = g.getImageData(0, 0, W, H).data, sum = new Float32Array(4 * W * H), hit = i => m[4 * i + 3] > 40;
  const sweep = (from, step, count) => { let last = -1, far = 0; for (let k = 0, i = from; k < count; k++, i += step) { if (!hit(i)) { last = i; far = 0; continue; } if (last < 0) continue; const w = 1 / ++far ** 2, a = 4 * i, b = 4 * last; sum[a] += w * p[b]; sum[a + 1] += w * p[b + 1]; sum[a + 2] += w * p[b + 2]; sum[a + 3] += w; } };      // from all four sides, the nearest counts most
  for (let j = 0; j < H; j++) { sweep(j * W, 1, W); sweep(j * W + W - 1, -1, W); } for (let i = 0; i < W; i++) { sweep(i, W, H); sweep((H - 1) * W + i, -W, H); }
  for (let i = 0; i < W * H; i++) { const w = sum[4 * i + 3]; if (w > 0) for (let k = 0; k < 3; k++) p[4 * i + k] = sum[4 * i + k] / w; }
}
onmessage = async ({ data: { id, things, from, url, z, x, y, fine, look, gap } }) => {
  if (things) { standing = sort(things); carsFrom = from; return; }
  const box = (Z, X, Y) => { const s = 40075016.6856 / 2 ** Z, o = s * 2 ** (Z - 1); return [X * s - o, o - (Y + 1) * s, (X + 1) * s - o, o - Y * s].join(","); };                // the same square in metres of the web map
  const at = (Z, X, Y) => url.replace("{z}", Z).replace("{x}", X).replace("{y}", Y).replace("{box}", () => box(Z, X, Y)); let list = [];
  try {
    if (fine) list = await Promise.all([0, 1, 2, 3].map(i => get(at(z + 1, 2 * x + (i & 1), 2 * y + (i >> 1))).catch(() => null)));
    const four = fine && list.every(Boolean); if (!four) { list.forEach(b => b?.close()); list = [await get(at(z, x, y))]; }
    if (!list[0]) return postMessage({ id });
    const n = list[0].width, c = new OffscreenCanvas(four ? 2 * n : n, four ? 2 * n : n), g = c.getContext("2d", { willReadFrequently: !!look });
    list.forEach((b, i) => { g.drawImage(b, (i & 1) * n, (i >> 1) * n); b.close(); });
    if (gap) {                                                       // plain concrete is painted over the stands, with an edge that fades over a few metres
      const k = 2 ** z, W = c.width, m = k * W / 40075016.6856 * gap.scale; g.fillStyle = g.strokeStyle = `rgb(${gap.tone})`; g.lineJoin = "round";
      for (const a of gap.areas) { const way = new Path2D(); for (const [u, v] of a) way.lineTo((u * k - x) * W, (v * k - y) * W); way.closePath(); g.globalAlpha = 1; g.fill(way); g.globalAlpha = .3; for (const w of [1.5, 3, 4.5, 6]) { g.lineWidth = w * m; g.stroke(way); } } g.globalAlpha = 1;
    }
    if (look) {
      const d = g.getImageData(0, 0, c.width, c.height), p = d.data, k = four ? 1 : 0, [er, eg, eb] = look.empty; let none = 0;
      for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - er) < 3 && Math.abs(p[i + 1] - eg) < 3 && Math.abs(p[i + 2] - eb) < 3) { p[i + 3] = 0; none++; }                // beyond the border there is one plain colour: that part is left to the simulator's own picture
      if (none > p.length / 4 * 0.97) return postMessage({ id, empty: true }); if (none < p.length / 4 * 0.01) for (let i = 3; i < p.length; i += 4) p[i] = 255;
      if (look.year && YEAR[z + k]) cover(p, c.width, c.height, YEAR[z + k], (x << k) * n, (y << k) * n);
      clear(p, c.width, c.height, z, x, y); match(p, look); g.putImageData(d, 0, 0);
    }
    const picture = c.transferToImageBitmap(); postMessage({ id, picture }, [picture]);
  } catch { postMessage({ id }); }
};

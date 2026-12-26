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
// These photos are paler than the simulator's own picture of the valley. Darker and with more colour they match it: the numbers come from comparing both over 1600 km2 around Innsbruck.
const DARKER = Float32Array.from({ length: 766 }, (_, i) => 255 * (i / 765) ** 1.36);
function match(p) {
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], g = p[i + 1], b = p[i + 2], sum = r + g + b, y = DARKER[sum], shift = 1 - sum / 765, red = 1.8 * (g - r) + 4 * shift, blue = 1.4 * (g - b) + 15 * shift, G = y + (red + blue) / 3;
    p[i] = G - red; p[i + 1] = G; p[i + 2] = G - blue;            // the array itself keeps them between 0 and 255
  }
}
onmessage = async ({ data: { id, url, z, x, y, fine, basemap } }) => {
  const at = (Z, X, Y) => url.replace("{z}", Z).replace("{x}", X).replace("{y}", Y); let list = [];
  try {
    if (fine) list = await Promise.all([0, 1, 2, 3].map(i => get(at(z + 1, 2 * x + (i & 1), 2 * y + (i >> 1))).catch(() => null)));
    const four = fine && list.every(Boolean); if (!four) { list.forEach(b => b?.close()); list = [await get(at(z, x, y))]; }
    if (!list[0]) return postMessage({ id });
    const n = list[0].width, c = new OffscreenCanvas(four ? 2 * n : n, four ? 2 * n : n), g = c.getContext("2d", { willReadFrequently: !!basemap });
    list.forEach((b, i) => { g.drawImage(b, (i & 1) * n, (i >> 1) * n); b.close(); });
    if (basemap) {
      const d = g.getImageData(0, 0, c.width, c.height), p = d.data, k = four ? 1 : 0; let white = 0;
      for (let i = 0; i < p.length; i += 4) if (p[i] > 252 && p[i + 1] > 252 && p[i + 2] > 252) { p[i + 3] = 0; white++; }                // beyond the border they are plain white: that part is left to the simulator's own picture
      if (white > p.length / 4 * 0.97) return postMessage({ id }); if (white < p.length / 4 * 0.01) for (let i = 3; i < p.length; i += 4) p[i] = 255;
      if (YEAR[z + k]) cover(p, c.width, c.height, YEAR[z + k], (x << k) * n, (y << k) * n);
      match(p); g.putImageData(d, 0, 0);
    }
    const picture = c.transferToImageBitmap(); postMessage({ id, picture }, [picture]);
  } catch { postMessage({ id }); }
};

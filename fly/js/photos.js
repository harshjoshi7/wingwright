// Fetches aerial photos away from the picture, so that flying stays smooth while they arrive. Asked for a square of the map
// it answers with one picture of it, put together from the four sharper squares inside it if `fine` is set.
const get = async url => { const r = await fetch(url); return r.ok ? createImageBitmap(await r.blob()) : null; };
onmessage = async ({ data: { id, url, z, x, y, fine, edge } }) => {
  const at = (Z, X, Y) => url.replace("{z}", Z).replace("{x}", X).replace("{y}", Y); let list = [];
  try {
    if (fine) list = await Promise.all([0, 1, 2, 3].map(i => get(at(z + 1, 2 * x + (i & 1), 2 * y + (i >> 1))).catch(() => null)));
    const four = fine && list.every(Boolean); if (!four) { list.forEach(b => b?.close()); list = [await get(at(z, x, y))]; }
    if (!list[0]) return postMessage({ id });
    const n = list[0].width, c = new OffscreenCanvas(four ? 2 * n : n, four ? 2 * n : n), g = c.getContext("2d", { willReadFrequently: !!edge });
    list.forEach((b, i) => { g.drawImage(b, (i & 1) * n, (i >> 1) * n); b.close(); });
    if (edge) {                                                   // beyond the border these photos are plain white: leave that part to the simulator's own picture
      const d = g.getImageData(0, 0, c.width, c.height), p = d.data; let white = 0;
      for (let i = 0; i < p.length; i += 4) if (p[i] > 252 && p[i + 1] > 252 && p[i + 2] > 252) { p[i + 3] = 0; white++; }
      if (white > p.length / 4 * 0.97) return postMessage({ id }); if (white > p.length / 4 * 0.01) g.putImageData(d, 0, 0);
    }
    const picture = c.transferToImageBitmap(); postMessage({ id, picture }, [picture]);
  } catch { postMessage({ id }); }
};

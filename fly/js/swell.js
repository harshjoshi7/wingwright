// The waves, without three.js: water.js draws them, hydro.js lets an aircraft float on them, and the headless tests use the same file.
const N = 24, G = 9.81;      // waves per set
export const WAVES = N, BIG = 211, SMALL = 17;      // width of the two tiles that the waves fit into [m]

/** Mean square slope of the sea at a wind U [m/s] (Cox and Munk 1954, clean surface). */
export const roughness = U => 0.003 + 0.00512 * U;
/** How fast the phase of a wave runs [rad/s], for x and z waves across a tile [m]: deep water, w² = g k. */
export const pace = (x, z, tile) => Math.sqrt(G * 2 * Math.PI * Math.hypot(x, z) / tile);
/** The waves of one set: [x and z waves across the tile, slope amplitude]. Together they have the mean square slope `mss`. */
export function waveSet(tile, shortest, longest, toward, mss, seed) {
  let s = seed; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, out = [];
  for (let i = 0; i < N; i++) {
    const length = shortest * (longest / shortest) ** ((i + rnd()) / N), off = (rnd() + rnd() + rnd() - 1.5) * 1.5, a = toward + off, n = tile / length;
    let x = Math.round(n * Math.cos(a)), z = Math.round(n * Math.sin(a)); if (!x && !z) x = 1;
    out.push([x, z, Math.max(0.15, Math.cos(off))]);
  }
  const k = Math.sqrt(mss / out.reduce((t, w) => t + w[2] ** 2 / 2, 0)); for (const w of out) w[2] *= k; return out;
}

export class Swell {
  constructor() { this.list = []; this.phase = new Float64Array(2 * N); this.speed = new Float64Array(2 * N); this.key = ""; }
  /** wind: [north, east] velocity of the air [m/s]; fetch: longest wave the wind can raise there [m]. True when the waves are new ones. */
  settle(wind, fetch) {
    const key = `${fetch} ${wind[0].toFixed(1)} ${wind[1].toFixed(1)}`; if (key === this.key) return false; this.key = key;
    const U = this.U = Math.min(16, Math.hypot(wind[0], wind[1])), toward = this.toward = U > 0.2 ? Math.atan2(-wind[0], wind[1]) : 0.6, mss = roughness(Math.max(1.2, U)), long = Math.min(fetch, Math.max(5, 0.55 * U * U + 6));
    const big = 0.26 * Math.min(1, long / 12), small = 0.36; this.share = [mss * big, mss * small, mss * (1 - big - small)];      // mean square slope of the long waves, the short ones, and the ripples that are not drawn one by one
    this.list = [...waveSet(BIG, 4, long, toward, mss * big, 4711), ...waveSet(SMALL, 0.45, 4, toward, mss * small, 1234)]; this.list.forEach((w, i) => { this.speed[i] = pace(w[0], w[1], i < N ? BIG : SMALL); });
    this.long = this.list.slice(0, N).map((w, i) => { const k = 2 * Math.PI / BIG; return { i, x: w[0] * k, z: w[1] * k, a: w[2] / (k * Math.hypot(w[0], w[1])) }; }).sort((a, b) => b.a - a.a).slice(0, 8);      // those that lift an aircraft
    return true;
  }
  run(dt) { for (let i = 0; i < 2 * N; i++) this.phase[i] = (this.phase[i] + this.speed[i] * dt) % (2 * Math.PI); }
  /** Height of the long waves at a place, over the calm surface [m]. */
  height(north, east) { let h = 0; for (const w of this.long ?? []) h += w.a * Math.sin(east * w.x - north * w.z - this.phase[w.i]); return h; }
}

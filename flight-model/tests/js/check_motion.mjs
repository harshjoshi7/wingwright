// Is the motion on the screen even? Pictures at several screen rates, and late ones: node tests/js/check_motion.mjs
import { Between, Follower } from "../../../fly/js/motion.js";
let bad = 0; const ok = (c, n, d) => { if (!c) bad++; console.log(`${c ? "PASS" : "FAIL"}  ${n} (${d})`); };
const DT = 1 / 240, V = 50, state = t => [V * t, 0, -900, V, 0, 0, 0, 0, 0, Math.cos(t / 2), 0, 0, Math.sin(t / 2)];
function fly(gaps, smooth) {                                   // where the aircraft and the camera behind it are in each picture
  const b = new Between(), f = new Follower(5), cam = { x: -16, y: 0, z: 0 }, out = []; let t = 0, x = state(0), acc = 0, lag = -16;
  for (const dt of gaps) {
    acc += dt; while (acc >= DT) { const was = x; t += DT; x = state(t); b.step(was, x); acc -= DT; }
    const N = (smooth ? b.at(x, acc / DT) : x)[0];
    if (smooth) { f.update(cam, { x: N - 16, y: 0, z: 0 }, dt); f.keep(cam); lag = cam.x; } else lag += (N - 16 - lag) * (1 - Math.exp(-dt * 5));
    out.push([N, N - lag, dt]);
  }
  return out.slice(300);
}
const uneven = r => { const v = r.slice(1).map((p, i) => (p[0] - r[i][0]) / p[2]); return 100 * Math.max(...v.map(u => Math.abs(u / V - 1))); };
const jump = r => 100 * Math.max(...r.slice(1).map((p, i) => Math.abs(p[1] - r[i][1])));
for (const [name, gaps] of [["60 a second", Array(900).fill(1 / 60)], ["144 a second", Array(900).fill(1 / 144)], ["165 a second", Array(900).fill(1 / 165)], ["60 a second, every fifth late", Array.from({ length: 900 }, (_, i) => (i % 5 ? 1 : 2) / 60)]]) {
  const old = fly(gaps, false), now = fly(gaps, true);
  ok(uneven(now) < 0.1, `${name}: the ground passes evenly`, `${uneven(now).toFixed(2)} % off, before ${uneven(old).toFixed(0)} %`);
  ok(jump(now) < 0.5, `${name}: the aircraft stands still in front of the camera`, `jumps ${jump(now).toFixed(2)} cm, before ${jump(old).toFixed(0)} cm`);
}
{ const b = new Between(), a = state(0), c = a.slice(); for (let i = 9; i < 13; i++) c[i] = -c[i]; b.step(a, c); const m = b.at(c, 0.5); ok(Math.hypot(...m.slice(9, 13)) > 0.99, "an attitude with the other sign is no turn", "length of the mixed attitude " + Math.hypot(...m.slice(9, 13)).toFixed(2)); const fresh = state(9); ok(b.at(fresh, 0.5) === fresh, "a new start is shown at once", "no mix with the old place"); }
process.exit(bad ? 1 : 0);

// Puts every aircraft down on water, gently and badly, with and without wheels, on calm water and on waves, and compares what happens with
// NACA Report 1347 (Fisher and Hoffman 1958, ditching tests with models, values for full size) and with the airliner that came down on the
// Hudson in 2009. Usage: node tests/js/check_ditching.mjs [aircraft ...]
import { aloft, ready, D2R } from "./pilot.mjs";
import { Ditching } from "../../../fly/js/hydro.js";
import { Swell, roughness, pace } from "../../../fly/js/swell.js";
import { TOUCH, GEAR, dcm, quatFromEuler } from "../../../fly/js/physics.js";

let failed = 0, passed = 0; const check = (name, ok, got) => { if (ok) passed++; else { failed++; console.log(`FAIL ${name}: ${typeof got === "string" ? got : JSON.stringify(got)}`); } };
const only = process.argv.slice(2), craft = ["navion", ...ready].filter(n => !only.length || only.includes(n)), HEAVY = ["a320"], FIGHTER = ["spitfire", "p51d", "f16", "c101"];

/** One ditching: k times the stall speed, nose up by pitch and wing down by bank [deg], sinking [m/s], into a headwind [m/s]. */
function ditch(n, { wheels = false, pitch = 9, sink = 1.5, bank = 0, k = 1.1, wind = 0, seconds = 45, shore = null } = {}) {
  const { f } = aloft(n, 300, 1.3, {}), V = k * f.vStall(1), th = pitch * D2R, al = th + sink / (V - wind), U = V - wind, x = [0, 0, 0, U * Math.cos(al), 0, U * Math.sin(al), 0, 0, 0, ...quatFromEuler(bank * D2R, th, 0)];
  const C = dcm(x), points = [...TOUCH.belly, ...(wheels ? GEAR.points.map(g => g.r) : [])]; x[2] = -Math.max(...points.map(r => C[2] * r[0] + C[5] * r[1] + C[8] * r[2])) - 0.05;
  const d = new Ditching({ x, wheels, geom: f.design?.geom ?? null, kind: f.design?.kind }), w = new Swell(); w.settle([-wind, 0], 60); let hit = null, t = 0, high = 0, slowing = 0, odd = false, back = 0;
  const sea = { ground: N => shore && N > shore ? (N - shore) * 0.08 : 0, water: N => !(shore && N > shore), wave: (N, E) => wind ? w.height(N, E) : 0, wind: [-wind, 0, 0] };
  for (; t < seconds && !d.still && !hit; t += 1 / 60) { w.run(1 / 60); hit = d.move(1 / 60, x, sea); high = Math.max(high, -x[2]); if (d.speed > 0.5 * V) slowing = t; if (!x.every(Number.isFinite)) { odd = true; break; } if (d.v[0] < -4) back++; }
  return { V, d, x, t, hit, high, odd, back, mean: 0.5 * V / Math.max(0.05, slowing) / 9.81, length: f.design?.geom?.L ?? 8.3, size: d.stopped?.run, most: d.most, over: d.over };
}
const short = r => ({ run: r.size?.toFixed(0), g: r.most.toFixed(1), high: r.high.toFixed(1), over: r.over, hit: !!r.hit, at: r.x.slice(0, 3).map(v => +v.toFixed(1)) });

for (const n of craft) {
  const heavy = HEAVY.includes(n), fighter = FIGHTER.includes(n), good = ditch(n);
  check(`${n}: a good ditching, wheels up, leaves it in one piece`, !good.hit && !good.odd, short(good)); check(`${n}: it stops`, good.size > 1.2 * good.length && good.size < (heavy ? 420 : 130), short(good));
  check(`${n}: with no more than ${fighter ? 13 : heavy ? 4 : 7} g`, good.most > 1 && good.most < (fighter ? 13 : heavy ? 4 : 7), short(good)); if (!fighter) check(`${n}: and it stays upright`, !good.over, short(good));
  check(`${n}: never thrown back or high up`, !good.back && good.high < 0.35 * good.length + 3, short(good));
  const legs = ditch(n, { wheels: true }); check(`${n}: wheels below dig in and stop it sooner`, !legs.hit && legs.size < (fighter ? 1.05 : 0.62) * good.size && legs.most > good.most * 0.8, [short(legs), short(good)]);
  for (const o of [{ pitch: -3, sink: 3, k: 1.3 }, { bank: 12 }, { wind: 8 }, { wind: 14, wheels: true }, { pitch: 14, sink: 4 }, { pitch: 2, sink: 4.5, k: 1.5, wheels: true }]) { const r = ditch(n, { ...o, seconds: 20 }); check(`${n} ${JSON.stringify(o)}: it breaks up or lies still, nothing in between`, !r.odd && (r.hit ? r.hit.violent && r.hit.V > 5 : (r.d.speed < 4 || r.d.sunk)) && r.high < 0.6 * r.length + 4, short(r)); }
  // floats first, then sinks
  const afloat = ditch(n, { seconds: 15 }); if (n !== "f16") check(`${n}: still afloat after 15 s`, !afloat.d.sunk && afloat.x[2] < 0.3 * afloat.length, short(afloat)); const end = ditch(n, { seconds: heavy ? 1600 : 600 }); check(`${n}: it sinks in the end`, end.d.sunk, end.t); check(`${n}: after a plausible time`, heavy ? end.t > 600 : end.t > 12 && end.t < 480, end.t);
}
if (!only.length) {
  // the Hudson, 15 January 2009: 125 kt, 13 ft/s down, nose up: one piece, afloat long enough for everybody to get out
  const r = ditch("a320", { pitch: 9.5, sink: 4, k: 1.1, seconds: 120 }); check("an airliner as on the Hudson stays in one piece and afloat", !r.hit && !r.over && -r.x[2] > -1, short(r));
  // NACA 1347: large aircraft ran 450 to 700 ft; with fixed wheels a transport turned over within 150 to 200 ft
  check("a large aircraft slows down at about 1 g on average", r.mean > 0.4 && r.mean < 2, r.mean); const t = ditch("dhc6", { wheels: true, seconds: 2.5 }); check("a transport with fixed wheels goes over its nose", t.over || Math.abs(t.d.e[1]) > 50 * D2R, short(t)); const l = ditch("dr400", { wheels: true }); check("a low-wing aircraft with fixed wheels ends upside down", l.over, short(l));
  // run ashore
  const s = ditch("c172p", { shore: 12, seconds: 60 }); check("on the beach it lies on the ground", !s.odd && -s.x[2] < 4 && -s.x[2] > -1.5, short(s));
  // the same whatever the screen rate
  const at = hz => { const { f } = aloft("dr400", 300, 1.3, {}), x = [0, 0, -1, 29, 0, 4, 0, 0, 0, ...quatFromEuler(0, 0.14, 0)], d = new Ditching({ x, wheels: false, geom: f.design.geom, kind: "prop" }); for (let t = 0; t < 8; t += 1 / hz) d.move(1 / hz, x, { ground: () => 0 }); return x[0]; }; check("the same at 30 and at 144 pictures a second", Math.abs(at(30) - at(144)) < 0.12 * at(144), [at(30), at(144)]);
  // the waves
  check("waves of 40 m run at 7.9 m/s", Math.abs(pace(1, 0, 40) / (2 * Math.PI / 40) - 7.9) < 0.05, pace(1, 0, 40)); const w = new Swell(); w.settle([-7, 0], 60); const sum = w.list.reduce((a, v) => a + v[2] ** 2 / 2, 0); check("their steepness follows Cox and Munk", Math.abs(sum + w.share[2] - roughness(7)) < 1e-6, sum); let top = 0; for (let i = 0; i < 3000; i++) { w.run(0.05); top = Math.max(top, Math.abs(w.height(0, 0))); } check("and they are as high as a fresh sea", top > 0.1 && top < 1.5, top);
}
console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);

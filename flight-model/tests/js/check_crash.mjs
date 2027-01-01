// Flies into the things that stand around the airports: every kind of obstacle must stop the aircraft, and only when
// it is really in the way. Uses the simulator's own files. Usage: node tests/js/check_crash.mjs
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Obstacles, readBuildings, readParked, Lots, KINDS } from "../../../fly/js/obstacles.js";
import { AIRPORTS } from "../../../fly/js/airports.js";
import { READY } from "../../../fly/js/design.js";
import { quatFromEuler } from "../../../fly/js/physics.js";
import { Part, Slide, Scraps, thrown, turned, carried } from "../../../fly/js/debris.js";
import { aloft } from "./pilot.mjs";

let failed = 0, passed = 0; const check = (name, ok, got) => { if (ok) passed++; else { failed++; console.log(`FAIL ${name}: ${got}`); } };
const GROUND = 100, strip = { hA: GROUND, core: () => null, local: () => ({ s: 1e5, c: 1e5 }), aimPoint: () => ({ h: GROUND, N: 0, E: 0, s: 0 }), L: 1 };
const load = icao => { const b = gunzipSync(readFileSync(new URL(`../../../fly/scenery/${icao}/buildings.bin`, import.meta.url))), O = new Obstacles(() => GROUND); readBuildings(O, b.buffer.slice(b.byteOffset, b.byteOffset + b.length), 34000, 0.8); return O; };

/** Level flight along course from a start point; reports the crash. */
function fly(obstacles, N, E, h, course, seconds = 6, roll = 0) {
  const { f, inp } = aloft("trainer4", 300, 1.5, {}); let why = null; f.on.crash = (w, how) => { why = { w, how }; };
  Object.assign(f, { strip, terrain: () => GROUND, obstacles, apOn: false }); obstacles.at = null;
  f.x[0] = N; f.x[1] = E; f.x[2] = -(GROUND + h); f.x.splice(3, 10, 60, 0, 0, 0, 0, 0, ...quatFromEuler(roll, 0, course)); f.lastAgl = h;
  for (let k = 0; k < seconds * 240 && !f.crashed; k++) f.step(inp); return { ...why, broken: f.broken, x: f.x, t: f.t };
}
const at = (o, d, course) => [o.N - d * Math.cos(course), o.E - d * Math.sin(course)];

// 60 buildings at each of three airports, from the west and from the south
for (const icao of ["LOWI", "LXGB", "EGLC"]) {
  const O = load(icao), all = O.items.filter(o => o.what === "building" && o.wall > 9), step = Math.floor(all.length / 60);
  check(`${icao} has buildings`, all.length > 1000, all.length);
  for (let i = 0; i < 60; i++) { const o = all[i * step], course = i % 2 * Math.PI / 2, r = fly(O, ...at(o, 120, course), 0.6 * o.wall, course); check(`${icao} building ${i * step}`, r.w && /building|wing/.test(r.w), r.w); check(`${icao} building ${i * step}: in time`, r.t < 3.5, r.t); }
  const high = all.reduce((m, o) => Math.max(m, o.wall + o.rise), 0); check(`${icao}: clear above the roofs`, !fly(O, 0, 0, high + 60, 0, 3).w, "hit something");
}
// shapes, one at a time
const one = put => { const O = new Obstacles(() => GROUND); put(O); return O; };
const tower = one(O => O.box(0, 0, 20, 20, 0.4, 60));
check("into a tower", /building/.test(fly(tower, -100, 0, 30, 0).w), "flew through"); check("over a tower", !fly(tower, -100, 0, 75, 0, 3).w, "hit it"); check("past a tower", !fly(tower, -100, 30, 30, 0, 3).w, "hit it");
const clip = fly(tower, -100, -14.5, 30, 0, 1.75); check("a wing tip tears that wing off", clip.broken?.side === 1 && clip.broken.struck === "building", JSON.stringify(clip.broken));
const other = fly(tower, -100, 14.5, 30, 0, 1.75); check("and the other one on the other side", other.broken?.side === -1, JSON.stringify(other.broken));
const yard = one(O => O.outline([[-40, -40], [40, -40], [40, 40], [-40, 40], [-40, 30], [30, 30], [30, -30], [-40, -30]], 30));      // open to the west
check("into the open side of a yard, then the far wall", (r => /building/.test(r.w) && r.x[1] > 15)(fly(yard, 0, -100, 15, Math.PI / 2)), "stopped outside or flew through");
const jet = one(O => O.stand(0, 0, 0, KINDS.find(k => k.name === "airliner"))); check("into a parked airliner", /airliner/.test(fly(jet, -100, 0, 3.5, 0).w), "flew through"); check("over its wing", !fly(jet, 0, -80, 14, Math.PI / 2, 2.4).w, "hit it");
// parked cars and aircraft of every airport: enough of them, of known kinds and sizes, all off the runway
for (const [icao, least] of [["LOWI", 3000], ["KSFO", 5000], ["LXGB", 3000], ["NZQN", 1], ["EGLC", 1]]) {
  const b = gunzipSync(readFileSync(new URL(`../../../fly/scenery/${icao}/parked.bin`, import.meta.url))), O = new Obstacles(() => GROUND), lots = readParked(O, b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), list = Array.from({ length: lots.size }, (_, i) => lots.read(i)), A = AIRPORTS.find(a => a.icao === icao), p = A.le, q = A.he;
  check(`${icao} has parked vehicles or aircraft`, list.length >= least, list.length); check(`${icao}: known kinds and sizes`, list.every(o => KINDS[o.kind] && o.size > .6 && o.size < 2), "something else");
  const [n, e] = [(q.lat - p.lat), (q.lon - p.lon) * Math.cos(p.lat * Math.PI / 180)], l = Math.hypot(n, e), on = list.filter(o => Math.abs(o.N * n + o.E * e) / l < A.length_ft * .1524 && Math.abs(o.E * n - o.N * e) / l < A.width_ft * .1524 + 5); check(`${icao}: each square gives its own vehicles`, [...lots.around(0, 0, 9900)].flat().length + lots.planes.length === list.length, [...lots.around(0, 0, 9900)].flat().length); check(`${icao}: the runway is free`, !on.length, `${on.length} on it`);
}
// a parked car is as solid as it looks: every aircraft hits it with its nose, its wheels and its wings, and only what reaches down to it
const kind = name => KINDS.find(k => k.name === name), park = (...cars) => { const O = new Obstacles(() => GROUND); O.lots = new Lots(O, new Int16Array(cars.flatMap(([N, E, turn, k, size = 1]) => [E / 0.3, N / 0.3, turn * 1e4, KINDS.indexOf(kind(k)) + 16 * size * 100, 0]))); return O; };
/** Straight and level past things at speed V [m/s], with the lowest point of the wheels at this height; side: how far right of the line the aircraft is. */
function pass(name, obstacles, clear, side, { V = 50, course = 0, gearUp = false, roll = 0, from = 45 } = {}) {
  const { f } = aloft(name, 300, 1.5, {}); let why = null; f.on.crash = w => { why = w; }; Object.assign(f, { strip, terrain: () => GROUND, obstacles, gearUp }); const low = gearUp ? Math.max(...f.touch.belly.map(p => p[2])) : Math.max(...f.solid.filter(b => b.wheel).map(b => b.c[2] + b.h[2])), c = Math.cos(course), s = Math.sin(course);
  f.x.splice(3, 10, V, 0, 0, 0, 0, 0, ...quatFromEuler(roll, 0, course)); f.x[2] = -(GROUND + low + clear); f.lastAgl = clear;
  for (let d = -from; d < from && !why && !f.broken; d += V / 240) { f.x[0] = d * c - side * s; f.x[1] = d * s + side * c; f.checkObstacles(); } return { why, broken: f.broken, struck: f.struck, f };
}
for (const name of ["navion", ...Object.keys(READY)]) {
  const g = pass(name, park([900, 0, 0, "hatch"]), 1, 0).f, wheel = g.solid.filter(b => b.wheel)[1].c[1], wings = g.solid.filter(b => b.wing === 1), under = Math.max(...wings.map(b => b.c[2] + b.h[2])), low = Math.max(...g.solid.filter(b => b.wheel).map(b => b.c[2] + b.h[2])), gap = low - under, half = Math.max(...wings.map(b => b.c[1] + b.h[1]));
  for (const turn of [0, 0.6, Math.PI / 2]) {
    const car = () => park([0, 0, turn, "hatch"]);
    for (const side of [wheel, -wheel]) check(`${name}: a wheel hits a car at ${turn} rad`, /parked car/.test(pass(name, car(), 0.3, side).why), "flew through");
    check(`${name}: belly into a car at ${turn} rad, gear up`, g.fixedGear || /parked car/.test(pass(name, car(), 0.3, 0, { gearUp: true }).why), "flew through");
    check(`${name}: 20 cm above a car at ${turn} rad`, !pass(name, car(), 1.62, 0).why, "hit it"); check(`${name}: a car beyond the wing tip at ${turn} rad`, (r => !r.why && !r.broken)(pass(name, car(), 0.1, half + 2.6)), "hit it");
  }
  for (const k of ["van", "lorry", "bus"]) check(`${name}: into a ${k}`, pass(name, park([0, 0, 1, k]), 0.1, 0).struck, "flew through");
  for (const side of [Math.max(0.75 * half, 0.4 * half + 1.4), 0.95 * half]) check(`${name}: an outer wing hits a lorry ${side.toFixed(1)} m out`, (r => gap > 3.2 ? true : r.broken?.struck === "parked lorry")(pass(name, park([0, 0, 0, "lorry"]), -Math.max(0, gap - 2.6), side)), "flew through");
}
check("fast, and low over a car park: no way through", [...Array(40).keys()].every(i => pass("f16", park(...[...Array(12).keys()].map(k => [0, k * 2.6 - 15, 0, "saloon"])), 0.4, i * 0.1 - 2, { V: 250 }).why), "flew through");
// and it is pushed away, runs into the next one and stops; afterwards it stands where it was
{
  const O = park([0, 0, 0.3, "hatch"], [9, 0.5, 0, "saloon"], [60, 60, 0, "suv"]), _ = O.within(0, 0, 200), [a, b, c] = [[0, 0], [9, 0.5], [60, 60]].map(([N, E]) => O.hit(N, E, GROUND + 0.5, O.within(N, E, 9)).car), was = JSON.stringify(O.items.map(o => [o.E, o.N, o.c, o.s])); O.shove(a, 1200, [50, 0], [-1.5, 0.4]); let t = 0, most = 0; while (O.rolling.size && t < 20) { O.roll(1 / 60); t += 1 / 60; most = Math.max(most, Math.hypot(a.N, a.E)); }
  check("a struck car slides and stops", most > 3 && most < 40 && t < 8, `${most.toFixed(1)} m, ${t.toFixed(1)} s`); check("and turns", Math.abs(a.turn - 0.3) > 0.05, a.turn); check("it pushes the next one", b.N > 9.5, b.N); check("they do not end up in each other", !O.strike({ p: [a.solid[0].N, a.solid[0].E, GROUND + 0.7], u: [[a.solid[0].s, a.solid[0].c, 0], [-a.solid[0].c, a.solid[0].s, 0], [0, 0, 1]], h: [a.solid[0].a - 0.05, a.solid[0].b - 0.05, 0.6] }, 3, b.solid), "overlap"); check("others stay", c.N === 60 && !c.home, c.N);
  check("the moved car is solid where it now stands", O.hit(b.N, b.E, GROUND + 0.5, O.within(b.N, b.E, 5))?.car === b, "nothing there"); O.stay(); check("all stand as before", JSON.stringify(O.items.map(o => [o.E, o.N, o.c, o.s])) === was, "moved"); check("an airliner is not pushed", (Q => (Q.shove(Q.lots.planes[0], 1200, [50, 0], [0, 0]), !Q.rolling.size))(park([0, 0, 0, "airliner"])), "moved");
}
for (const [kind, name] of [[0, "conifer"], [1, "broadleaf tree"]]) {
  const wood = new Obstacles(() => GROUND, (i, j) => i === 0 && j === 0 ? [100, GROUND, -100, 20, 1, 0, 0, 0, kind] : []);
  check(`into a ${name}`, /tree/.test(fly(wood, 0, 100, 9, 0).w), "flew through"); check(`over a ${name}`, !fly(wood, 0, 100, 26, 0, 2.4).w, "hit it"); check(`beside a ${name}`, !fly(wood, 0, 115, 9, 0, 2.4).w, "hit it");
}
// how it ends
const over = fly(one(() => {}), 0, 0, 12, 0, 6, 2.9); check("upside down into the ground breaks it up", over.how?.kind === "ground" && over.how.violent, JSON.stringify(over.how));
const crash = fly(tower, -100, 0, 30, 0); check("a building breaks the aircraft up", crash.how.violent && crash.how.V > 40, JSON.stringify(crash.how));
// what flies apart: every part comes to rest, after a distance as in real crashes (DOE-STD-3014, table B-18: light aircraft
// skid 60 ft on average, fighters 246 to 447 ft, airliners 1,440 ft), and never leaves the ground or sinks into it
const field = g => ({ ground: g, wind: [6, 0, 0] }), GROUNDS = { flat: () => 0, hilly: (x, z) => 3 * Math.sin(x / 40) + 2 * Math.sin(z / 27) + 0.3 * Math.sin(x / 5), "20° downhill": x => -0.36 * x, "20° uphill": x => 0.36 * x, "a bank": x => x > 40 ? -6 : 0 };
const CRAFT = [["light aircraft", 68, 8, 11, 55], ["fighter", 430, 15, 9.5, 85], ["airliner", 600, 37, 34, 80]];
/** One part, thrown from a crash at V [m/s] and so many degrees down: [distance, seconds, lowest and highest point of its middle over the ground]. */
function part(half, load, V, dive, ground, wing) {
  const a = dive * Math.PI / 180, vel = [V * Math.cos(a), -V * Math.sin(a), 0], s = (ground(1.5, 0) - ground(-1.5, 0)) / 3, l = Math.hypot(s, 1), p = new Part({ half, load, x: [0, ground(0, 0) + half[2] + 0.4, 0], v: thrown(vel, [-s / l, 1 / l, 0], "ground", [0, 0, wing], !!wing), w: [3, 1, -4] });
  let t = 0, low = 9; for (; !p.still && t < 90; t += 1 / 60) { p.update(1 / 60, field(ground)); low = Math.min(low, p.x[1] - ground(p.x[0], p.x[2])); } return [Math.hypot(p.x[0], p.x[2]), t, low, p.x[1] - ground(p.x[0], p.x[2])];
}
for (const [name, ws, L, b, slow] of CRAFT) {
  const parts = [[1.4, 0, [0.13 * L, 0.08 * L, 0.08 * L]], [1.1, 0, [0.2 * L, 0.08 * L, 0.09 * L]], [0.45, 0, [0.15 * L, 0.17 * b, 0.1 * L]], [0.25, 1, [0.1 * L, 0.2 * b, 0.15]]], run = (V, dive, g) => parts.map(([k, wing, half]) => part(half, k * ws, V, dive, g, wing));
  for (const [at, g] of Object.entries(GROUNDS)) for (const [V, dive] of [[slow, 8], [150, 10], [300, 4], [300, 50]]) {
    const r = Array.from({ length: 4 }, () => run(V, dive, g)).flat(), far = Math.max(...r.map(q => q[0])), long = Math.max(...r.map(q => q[1])), size = Math.max(0.36 * L, 0.4 * b);
    check(`${name} at ${V} m/s, ${dive}° down, ${at}: at rest within 45 s`, long < 45, long); check(`${name} at ${V} m/s, ${dive}° down, ${at}: no farther than ${at === "20° downhill" ? 2600 : 1700} m`, far < (at === "20° downhill" ? 2600 : 1700), far);
    check(`${name} at ${V} m/s, ${dive}° down, ${at}: stays above the ground and ends on it`, r.every(q => q[2] > -0.4 && q[3] < size + 1), JSON.stringify(r.find(q => !(q[2] > -0.4 && q[3] < size + 1))));
  }
  const mean = (V, dive) => { const r = Array.from({ length: 12 }, () => run(V, dive, GROUNDS.flat)[1][0]); return r.reduce((a, q) => a + q, 0) / r.length; }, d = mean(slow, 8), [lo, hi] = { "light aircraft": [12, 80], fighter: [60, 260], airliner: [90, 440] }[name];
  check(`${name}: the fuselage of a crash at ${slow} m/s skids as far as in real ones`, d > lo && d < hi, d); check(`${name}: a steep dive ends where it hits`, mean(slow, 65) < 0.4 * d + 5, mean(slow, 65));
}
{ const wall = p => p[0] > 60 && p[0] < 80 ? 12 : null, p = new Part({ half: [2, 1, 1], load: 300, x: [0, 4, 0], v: [120, 0, 0] }); for (let t = 0; t < 30 && !p.still; t += 1 / 60) p.update(1 / 60, { ground: () => 0, top: wall }); check("a wall stops a part", p.still && p.x[0] < 61 && p.x[0] > 20, p.x[0]); }
{ const O = new Obstacles((N, E) => 0.5 * E); O.box(40, 0, 10, 10, 0, 8, 3); O.outline([[60, -5], [70, -5], [70, 5], [60, 5]], 12); const list = O.within(0, 40, 60);
  check("lower than a house uphill, but beside it, is no hit", O.hit(0, 30, 16, list) === null && O.hit(0, 57, 29, list) === null, "hit"); check("inside the houses is a hit", O.hit(0, 41, 22, list) && O.hit(0, 65, 40, list), "no hit"); check("above the roofs is none", !O.hit(0, 40, 32, list) && !O.hit(0, 65, 45, list), "hit"); check("the roofs are where they are drawn", Math.abs(O.roof(0, 40, list) - 31) < 1e-6 && Math.abs(O.roof(3, 65, list) - 44.5) < 1e-6 && O.roof(0, 50, list) === null, [O.roof(0, 40, list), O.roof(3, 65, list)]); }
// houses: parts that fly against the wall, onto the roof or over its edge lie still soon, on the roof or on the ground
{ const O = new Obstacles((N, E) => 0.2 * E); O.box(0, 0, 24, 11, 0.4, 7, 3); O.outline([[30, -20], [60, -20], [60, 10], [45, 10], [45, 0], [30, 0]], 14); const list = O.within(0, 20, 90), f = { ground: x => 0.2 * x, wind: [5, 0, 3], top: p => O.roof(-p[2], p[0], list) }, r = (a, b) => a + Math.random() * (b - a); let long = 0, bad = null, sunk = null;
  // corners on a roof on both sides carry a part over the notch between them
  const bridge = p => carried([0, 1, 2, 3, 4, 5, 6, 7].map(o => turned(p.q, p.half.map((k, i) => (o >> i & 1 ? 1 : -1) * k))).filter(c => { const t = f.top([p.x[0] + c[0], 0, p.x[2] + c[2]]); return t !== null && Math.abs(p.x[1] + c[1] - t) < 0.3; }));
  for (let i = 0; i < 500; i++) { const L = r(0.5, 7), half = [L, r(0.4, 5), r(0.15, 2)], q = [r(-1, 1), r(-1, 1), r(-1, 1), r(-1, 1)], l = Math.hypot(...q), p = new Part({ half, load: r(15, 700), x: [r(-15, 65), r(16, 40), r(-15, 25)], q: q.map(k => k / l), v: [r(-60, 60), r(-30, 5), r(-60, 60)], w: [r(-5, 5), r(-5, 5), r(-5, 5)] }); let t = 0; for (; t < 60 && !p.still; t += 1 / 60) p.update(1 / 60, f);
    const top = f.top(p.x), on = top !== null && p.x[1] > top - 0.5 ? top : null, over = p.x[1] - (on ?? f.ground(p.x[0])); if (t > long) long = t; if (!p.still || over < -0.6 || over > Math.hypot(...half) + 1 && !bridge(p)) bad ??= { t, half, x: p.x, top, over }; if (top !== null && p.x[1] > top - 1.5 && p.x[1] < top + 0.05) sunk ??= { half, x: p.x, top }; }
  check("parts at houses lie still within 45 s", long < 45, long); check("they lie on the ground or on a roof, not in the air", !bad, JSON.stringify(bad)); check("no ridge of a roof comes through them", !sunk, JSON.stringify(sunk)); check("a weight stands on three feet around it, not on two beside it", carried([[1, 0, 1], [-1, 0, 1], [0, 0, -1]]) && !carried([[1, 0, 1], [1, 0, -1]]), "feet"); let up = 0; for (let i = 0; i < 20; i++) { const p = new Part({ half: [2, 1, 0.8], load: 90, x: [51 + r(-2, 2), f.top([51, 0, 10]) + 3, 10 + r(-2, 2)], v: [r(-2, 2), -2, r(-2, 2)], w: [r(-1, 1), 0, r(-1, 1)] }); for (let t = 0; t < 30 && !p.still; t += 1 / 60) p.update(1 / 60, f); const h = p.x[1] - f.top(p.x); up += p.still && h > 0.4 && h < 2.4; } check("parts that drop onto a flat roof stay on it", up === 20, up); }
{ const w = new Part({ half: [2, 4, 0.2], load: 60, x: [0, 5, 0], v: [50, -5, 0], floats: true }), e = new Part({ half: [2, 1, 1], load: 600, x: [0, 5, 0], v: [50, -5, 0] }), sea = { ground: () => 0, water: () => true }; for (let t = 0; t < 40; t += 1 / 60) { w.update(1 / 60, sea); e.update(1 / 60, sea); } check("on water a wing floats and the engine sinks", w.x[1] > -0.5 && e.x[1] < -2 && w.still && e.still && w.x[0] < 60, [w.x, e.x]); }
{ const s = new Scraps(); s.throw(150, [0, 5, 0], [250, -20, 0], [0, 1, 0], "ground"); let t = 0; for (; t < 60 && s.list.some(p => !p.still); t += 1 / 60) s.update(1 / 60, { ground: () => 0 }); check("the small pieces fall soon", t < 25 && s.list.every(p => Math.hypot(p.x[0], p.x[2]) < 400), [t, Math.max(...s.list.map(p => p.x[0]))]); }
/** In one piece on its belly: metres, seconds, and the violent hit, if there is one. */
function belly(V, load, f, seconds = 90) { const x = [0, 0, -(f.ground(0, 0) + 1), V, 0, 0, 0, 0, 0, 1, 0, 0, 0], s = new Slide({ v: [V, 0], up: -2, e: [0, 0.05, 0], load }); let t = 0, hit = null; for (; t < seconds && !s.still && !hit; t += 1 / 60) hit = s.move(1 / 60, x, f); return { d: Math.hypot(x[0], x[1]), t, hit, h: -x[2] - f.ground(x[0], x[1]) }; }
for (const [V, load] of [[25, 68], [60, 200], [75, 600]]) { const r = belly(V, load, { ground: () => 0, runway: () => true }); check(`a belly landing at ${V} m/s stops on the runway`, !r.hit && r.d > 40 && r.d < 900 && r.t < 40 && Math.abs(r.h) < 2.5, JSON.stringify(r)); }
check("sliding into a steep bank breaks it up", belly(50, 200, { ground: n => n > 100 ? Math.min(30, (n - 100) * 0.8) : 0, runway: () => true }).hit?.violent, "it climbed the bank"); check("over the edge of a hill it falls", (r => r.hit?.violent || r.h < 3)(belly(50, 200, { ground: n => n > 100 ? -40 : 0, runway: () => true })), "it hangs in the air");
check("it slides into a house", belly(50, 200, { ground: () => 0, hit: n => n > 90 ? "building" : null }).hit?.kind === "building", "it slid through"); { const r = belly(28, 68, { ground: () => 0, water: () => true }, 100); check("on water it stops soon, floats and sinks later", r.d < 90 && r.h < -1, JSON.stringify(r)); }
// a dash along the ground is no belly landing
{ const dash = V => { const { f, inp } = aloft("trainer4", 300, 1.5, {}); let how = null; f.on.crash = (w, h) => { how = h; }; Object.assign(f, { strip, terrain: () => GROUND, obstacles: null, apOn: false, gearUp: true }); f.x.splice(0, 13, 0, 0, -(GROUND + 0.9), V, 0, 0, 0, 0, 0, ...quatFromEuler(0, -1.5 / V, 0)); f.lastAgl = 0.9; for (let k = 0; k < 480 && !f.crashed; k++) f.step(inp); return how; }; const a = dash(24), b2 = dash(80); check("slow and level on the belly: it stays in one piece", a && !a.violent, JSON.stringify(a)); check("fast and level on the belly: it breaks up", b2?.violent, JSON.stringify(b2)); }
console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);

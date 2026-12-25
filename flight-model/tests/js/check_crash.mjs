// Flies into the things that stand around the airports: every kind of obstacle must stop the aircraft, and only when
// it is really in the way. Uses the simulator's own files. Usage: node tests/js/check_crash.mjs
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Obstacles, readBuildings } from "../../../fly/js/obstacles.js";
import { quatFromEuler } from "../../../fly/js/physics.js";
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
const jet = one(O => O.airliner(0, 0, 0)); check("into a parked airliner", /airliner/.test(fly(jet, -100, 0, 3.5, 0).w), "flew through"); check("over its wing", !fly(jet, 0, -80, 14, Math.PI / 2, 2.4).w, "hit it");
for (const [kind, name] of [[0, "conifer"], [1, "broadleaf tree"]]) {
  const wood = new Obstacles(() => GROUND, (i, j) => i === 0 && j === 0 ? [100, GROUND, -100, 20, 1, 0, 0, 0, kind] : []);
  check(`into a ${name}`, /tree/.test(fly(wood, 0, 100, 9, 0).w), "flew through"); check(`over a ${name}`, !fly(wood, 0, 100, 26, 0, 2.4).w, "hit it"); check(`beside a ${name}`, !fly(wood, 0, 115, 9, 0, 2.4).w, "hit it");
}
// how it ends
const over = fly(one(() => {}), 0, 0, 12, 0, 6, 2.9); check("upside down into the ground breaks it up", over.how?.kind === "ground" && over.how.violent, JSON.stringify(over.how));
const crash = fly(tower, -100, 0, 30, 0); check("a building breaks the aircraft up", crash.how.violent && crash.how.V > 40, JSON.stringify(crash.how));
console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);

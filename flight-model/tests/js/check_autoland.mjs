// "Let it land itself": the autopilot comes on at the start of the approach in every weather, however slowly the aircraft
// moves over the ground, and where the simulator offers the automatic landing it ends on the runway.
//   node tests/js/check_autoland.mjs [aircraft ...]     (default: all with an engine; exit code 1 on failure)
import { setup, fly, designs, ready, AIRPORTS, KT } from "./pilot.mjs";
import { tas } from "../../../fly/js/flight.js";
import { systems } from "../../../fly/js/systems.js";
import { AC } from "../../../fly/js/physics.js";

const SKY = { "calm": [0, 0, 0], "light breeze": [6, 1 / 3, 10], "crosswind": [12, 1 / 3, 70], "bumpy": [14, 2 / 3, 30], "rough": [22, 1, 40] };      // the simulator's five skies: kt, turbulence, from
const names = process.argv.length > 2 ? process.argv.slice(2) : ["navion", ...ready].filter(n => designs[n]?.kind !== "glider");
let fails = 0; const say = (ok, what, detail = "") => { fails += !ok; console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`); };

const start = (name, airport, [kt, turb, from], seed = 1) => { const s = setup(name, { airport, wind: { kt, turb, from, seed } }); s.f.startOnApproach(s.inp); return s; };
for (const name of names) {
  const starts = AIRPORTS.flatMap((_, i) => Object.values(SKY).map(w => start(name, i, w).f)), off = starts.filter(f => !(f.airborneFor > 1)).length;
  say(!off, `${name}: in the air at the start of all ${starts.length} approaches`, off ? `${off} are not` : "");
  const bars = Object.entries(SKY).map(([k, w]) => [k, start(name, 1, w).f.autolandBar()]);
  say(bars.every(([k, b]) => (k === "rough" ? b === "turbulence" : b === null)), `${name}: offered at San Francisco in all but rough air`, bars.filter(b => b[1]).map(b => b.join(": ")).join(", "));
  let i = 0, n = 0, down = 0; const notes = [];
  for (const [sky, w] of Object.entries(SKY).slice(1, 4)) for (const seed of [1, 2]) {
    const at = [1, 0, 3, 2, 4][i++ % 5], s = start(name, at, w, seed), f = s.f; if (f.autolandBar()) continue;
    const aim = f.strip.aimPoint(0), m = f.measured(), V = f.approachSpeed(); n++;
    f.ap.engage(m, f.c.de, s.inp.throttle); f.apOn = f.fdOn = true;
    f.ap.setApr(m, { N: aim.N, E: aim.E, h: aim.h, course: f.course() }, tas(V, m.h)); f.ap.V_ias = V;
    fly(s, 900, () => [], () => f.autolandDone); const ok = !f.crashed && f.autolandDone && f.autolandResult.onRunway; down += ok;
    if (!ok) notes.push(`${sky} at ${AIRPORTS[at].icao}: ${s.events.filter(e => e[0] === "crash").map(e => e[1]).join() || (f.autolandDone ? "stopped off the runway" : "not down after 15 minutes")}`);
  }
  say(down >= n - 1 && n >= 3, `${name}: lands itself from light breeze to bumpy`, `${down} of ${n}${notes.length ? `. ${notes.join("; ")}` : ""}`);
}
// where it is not offered
const bar = (name, airport, w) => start(name, airport, w).f.autolandBar();
say(bar("cub", 1, [20, 1 / 3, 0]) === "wind" && bar("a320", 1, [20, 1 / 3, 0]) === null, "20 kt on the nose: too much for the Cub, not for the airliner");
say(bar("c172p", 1, [16, 1 / 3, 90]) === "crosswind", "16 kt from the side is too much for the Cessna", `limits ${setup("c172p").f.autolandWind().map(v => (v / KT).toFixed(0)).join(" and ")} kt`);
say(bar("f16", 4, [0, 0, 0]) === "runway" && bar("a320", 4, [0, 0, 0]) === "runway" && bar("dhc6", 4, [0, 0, 0]) === null, "London City is too short for the fighter and the airliner, not for the Twin Otter");
// with the advanced systems on: ice and wet runways
const iced = (name, airport, on) => { const s = start(name, airport, SKY["light breeze"]), sys = s.f.systems = systems(s.f.design, AC.m); Object.assign(sys, { enabled: true, wet: 0.8, winter: true }, on); return s; };
say(iced("c172p", 0, {}).f.autolandBar() === "ice" && iced("a320", 1, {}).f.autolandBar() === "ice" && iced("c172p", 0, { heat: true, electric: true }).f.autolandBar() === "ice", "not offered in icing without anti-ice, or without the power for it");
say(iced("a320", 2, { winter: false }).f.autolandBar() === "wet" && iced("a320", 1, { winter: false }).f.autolandBar() === null, "the airliner in rain: not at Gibraltar, but at San Francisco");
for (const [name, at] of [["c172p", 0], ["cub", 2], ["dr400", 4], ["a320", 1], ["f16", 1]]) {
  const s = iced(name, at, { heat: true }), f = s.f, aim = f.strip.aimPoint(0), m = f.measured(), V = f.approachSpeed(), free = !f.autolandBar();
  f.ap.engage(m, f.c.de, s.inp.throttle); f.apOn = f.fdOn = true; f.ap.setApr(m, { N: aim.N, E: aim.E, h: aim.h, course: f.course() }, tas(V, m.h)); f.ap.V_ias = V;
  fly(s, 900, () => [], () => f.autolandDone); say(free && !f.crashed && f.autolandDone && f.autolandResult.onRunway, `${name}: lands itself on snow at ${AIRPORTS[at].icao} with anti-ice on`);
}
console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);

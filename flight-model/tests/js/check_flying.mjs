// Can a beginner at the keyboard fly it? Take-offs, turns and landings flown by the simulated beginner of pilot.mjs
// through the page's own flight code (fly/js/flight.js), in calm air, wind from every side and turbulence, plus abuse:
// random keys, a dead engine, full keys held down.
//   node tests/js/check_flying.mjs [--seeds N] [--ready] [aircraft ...]     (default: one seed, the Navion and the Wingwright designs;
//   --ready: the aircraft that come with the simulator; exit code 1 on failure)
import { setup, aloft, fly, pilots, designs, ready, DT, AIRPORTS, D2R, KT } from "./pilot.mjs";
import { stallAngle, isa } from "../../../fly/js/physics.js";
import { seededRandom } from "../../../fly/js/aplogic.js";

const args = process.argv.slice(2), at = args.indexOf("--seeds"), seeds = at >= 0 ? +args.splice(at, 2)[1] : 1;
const own = args.includes("--ready") && args.splice(args.indexOf("--ready"), 1);
const names = args.length ? args : own ? ready : ["navion", ...Object.keys(designs).filter(n => !ready.includes(n))];
let pass = 0, fails = 0;
const say = (ok, what, detail = "") => { ok ? pass++ : fails++; console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`); };
const why = s => s.events.filter(e => e[0] === "crash").map(e => e[1]).join();
const LIGHT = [{}, { from: 0, kt: 6, turb: 1 / 3 }, { from: 90, kt: 6, turb: 1 / 3 }, { from: -90, kt: 10, turb: 1 / 3 }, { from: 180, kt: 4, turb: 1 / 3 }];
const ROUGH = [{ from: 90, kt: 14, turb: 2 / 3 }, { from: -60, kt: 14, turb: 2 / 3 }, { from: 20, kt: 20, turb: 2 / 3 }];
const label = w => (w.kt ? `${w.kt} kt from ${w.from}°, ${["still air", "light", "moderate"][Math.ceil(w.turb * 3 - 0.01)]}` : "calm");

for (const name of names) {
  console.log(`\n--- ${name === "navion" ? "Navion" : designs[name].name}`);
  const tally = { off: 0, land: 0, n: 0, wide: 0, sink: 0, notes: [] }, rough = { off: 0, land: 0, n: 0, notes: [] };
  let stalled = -99, bankMax = 0; const glider = designs[name]?.kind === "glider";      // no engine: it starts in the air
  const gentle = Math.min(1, (designs[name]?.predict.vsEAS || 99) / 26);                             // wind for an aircraft that stalls below 50 kt: less in proportion
  for (const [set, T] of [[LIGHT, tally], [ROUGH, rough]]) for (const w0 of set) for (let seed = 1; seed <= (set === ROUGH ? 3 * seeds : seeds); seed++) {
    const airport = seed % 2 ? 0 : 1, w = { ...w0, kt: Math.round((w0.kt || 0) * gentle), turb: (w0.turb || 0) * gentle }, wind = { ...w, seed }; T.n++;
    const a = setup(name, { wind, airport });
    if (glider) { a.f.startReleased(a.inp); fly(a, 2, () => []); } else { a.f.startOnRunway(a.inp); fly(a, 200, pilots.takeoff(a.f), o => o.h > 120); }
    const up = !a.f.crashed && a.o.h > 120 && a.log.wide < a.f.strip.W / 2; T.off += up; T.wide = Math.max(T.wide || 0, a.log.wide);
    if (!up) T.notes.push(`take-off, ${label(w)}: ${why(a) || `${a.log.wide.toFixed(0)} m from the centreline, height ${a.o.h.toFixed(0)} m`}`);
    if (up) { fly(a, 45, pilots.turn(seed % 2 ? 1 : -1, 90), o => Math.abs(o.psi) > 80 && Math.abs(o.phi) < 6); if (T === tally) { bankMax = Math.max(bankMax, a.log.phi); stalled = Math.max(stalled, a.log.alpha - (stallAngle(a.f.flap) ?? 14 * D2R) / D2R); } }
    const b = setup(name, { wind, airport }); b.f.startOnApproach(b.inp); const look = pilots.land(b.f), down = () => b.events.some(e => e[0] === "touchdown");
    fly(b, 700, o => look({ ...o, done: down() }), o => down() && Math.abs(o.vAlong) < 2);
    const t = b.events.filter(e => e[0] === "touchdown").map(e => e[1]), ok = !b.f.crashed && t.length > 0 && t[0].onRunway && b.log.wide < b.f.strip.W / 2; T.land += ok;
    if (t.length) T.sink = Math.max(T.sink || 0, t[0].sink);
    if (!ok) T.notes.push(`landing, ${label(w)}: ${why(b) || (t.length ? `${t[0].along.toFixed(0)} m past the aiming point, ${b.log.wide.toFixed(0)} m from the centreline` : "never touched down")}`);
  }
  say(tally.off === tally.n, "take-off without touching the pedals, light winds", `${tally.off} of ${tally.n}, at most ${tally.wide.toFixed(1)} m from the centreline`);
  say(tally.land === tally.n, "landing, light winds", `${tally.land} of ${tally.n}, hardest ${tally.sink} ft/min`);
  tally.notes.forEach(n => console.log("      " + n));
  say(bankMax < 45 && stalled < 0, "climb and 90° turn stay away from the stall", `bank up to ${bankMax.toFixed(0)}°, ${(-stalled).toFixed(1)}° below the stall angle`);
  say(rough.off >= 0.9 * rough.n && rough.land >= 0.5 * rough.n, `${Math.round(14 * gentle)} to ${Math.round(20 * gentle)} kt with moderate turbulence`, `${rough.off} take-offs and ${rough.land} landings of ${rough.n}`);
  rough.notes.forEach(n => console.log("      " + n));

  // random keys for a minute, high up, in moderate turbulence
  let worst = { a: -99, phi: 0, nz: 0 }, bad = "";
  for (let seed = 1; seed <= 3 * seeds; seed++) {
    const s = aloft(name, 1500, 1.5, { wind: { kt: 10, from: 40, turb: 1 / 3, seed } }), rnd = seededRandom(seed), keys = ["KeyW", "KeyS", "KeyA", "KeyD", "KeyQ", "KeyE", "PageUp", "PageDown"];
    fly(s, 60, () => keys.filter(() => rnd() < 0.3));
    worst.a = Math.max(worst.a, s.log.alpha - (stallAngle(0) ?? 14 * D2R) / D2R); worst.phi = Math.max(worst.phi, s.log.phi); if (s.f.crashed) bad = why(s);
  }
  say(!bad && worst.phi < 60 && worst.a < 1, "random keys for a minute do not upset it", bad || `bank up to ${worst.phi.toFixed(0)}°, ${worst.a < 0 ? `${(-worst.a).toFixed(1)}° below` : `${worst.a.toFixed(1)}° above`} the stall angle`);

  // down key held for 20 s with the engine dead: slow flight at the limit, no stall
  let s = aloft(name, 1500, 1.4, {}); s.inp.throttle = 0; fly(s, 25, () => ["KeyS"]);
  say(!s.f.crashed && s.log.alpha < (stallAngle(0) ?? 14 * D2R) / D2R && s.log.phi < 5, "engine off, down key held for 25 s: sinks, does not stall", `angle of attack up to ${s.log.alpha.toFixed(1)}°`);
  // engine dead, hands off: glides
  s = aloft(name, 1500, 1.5, {}); s.inp.throttle = 0; const h0 = -s.f.x[2]; fly(s, 40, () => []);
  say(!s.f.crashed && s.log.phi < 3, "engine off, hands off: glides wings level", `${((h0 + s.f.x[2]) / 40).toFixed(1)} m/s down`);

  // Direct: the raw aircraft. Half a second on the down key must not stall it, holding it for long must be able to.
  s = aloft(name, 1500, 1.4, { assisted: false }); s.inp.throttle = Math.min(1, s.inp.throttle);
  fly(s, 0.75, o => (o.t < 0.25 ? [["KeyS", 0.5]] : [])); const tap = s.log.alpha; fly(s, 2.5, () => []); const after = s.log.alpha;
  say(Math.max(tap, after) < (stallAngle(0) ?? 16 * D2R) / D2R, "Direct: half a second on the down key does not stall it", `angle of attack up to ${after.toFixed(1)}°, stall at ${name === "navion" ? "none" : (stallAngle(0) / D2R).toFixed(1) + "°"}`);
  if (name !== "navion") { s = aloft(name, 1500, 1.4, { assisted: false }); s.inp.throttle = 0; fly(s, 20, () => ["KeyS"]); say(s.log.alpha > stallAngle(0) / D2R, "Direct: holding it does stall", `angle of attack up to ${s.log.alpha.toFixed(1)}°`); }

  // autoland with landing flaps
  if (glider) continue;
  s = setup(name, { wind: { from: 60, kt: 8, turb: 1 / 3 } }); s.f.startOnApproach(s.inp); const f = s.f, aim = f.strip.aimPoint(0), m = f.measured();
  f.ap.engage(m, f.c.de, s.inp.throttle); f.apOn = f.fdOn = true;
  f.ap.setApr(m, { N: aim.N, E: aim.E, h: aim.h, course: f.course() }, name === "navion" ? 70 * KT : 1.3 * f.vStall() * Math.sqrt(1.225 / isa(aim.h).rho));
  fly(s, 420, () => [], () => f.autolandDone); const td = s.events.find(e => e[0] === "touchdown")?.[1];
  say(!f.crashed && f.autolandDone && f.autolandResult.onRunway, "autoland with landing flaps, 8 kt wind", td ? `${td.sink} ft/min, ${td.along.toFixed(0)} m past the aiming point` : why(s));
}
console.log(`\n${pass} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

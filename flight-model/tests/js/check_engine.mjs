// The end of a landing: once the aircraft has stood for two seconds the parking brake goes on and the engine is shut
// down, the propeller runs out and stops, and opening the throttle starts it again. Also the switch in the air.
//   node tests/js/check_engine.mjs [aircraft ...]      (exit code 1 on failure)
import { setup, aloft, fly, pilots, designs, DT } from "./pilot.mjs";

let pass = 0, fails = 0;
const say = (ok, what, detail = "") => { ok ? pass++ : fails++; console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`); };
const names = process.argv.length > 2 ? process.argv.slice(2) : ["navion", "c172p", "dhc6", "c101", "ask21"];
for (const name of names) {
  const s = setup(name, {}), f = s.f, calls = []; for (const k of ["parked", "engine"]) f.on[k] = v => calls.push(k + (v === undefined ? "" : v ? " on" : " off"));
  const glider = designs[name]?.kind === "glider";
  console.log(`\n--- ${name}`);
  f.startOnApproach(s.inp); const look = pilots.land(f), down = () => s.events.some(e => e[0] === "touchdown");
  fly(s, 700, o => look({ ...o, done: down() }), () => f.park);
  say(f.park && down() && !f.crashed && s.inp.throttle === 0, "lands, stops, parking brake on, throttle closed", s.events.map(e => e[0]).join(", "));
  say(f.turning === 1 && f.running, "the engine still runs at that moment");
  const at = f.x.slice(0, 2), t0 = f.t; let off = null; for (let i = 0; i < 40 / DT && f.turning > 0; i++) { f.step(s.inp); if (off === null && !f.running) off = f.t - t0; } const out = f.t - t0;
  if (glider) { say(f.running && !calls.includes("engine off"), "a glider has no engine to shut down"); continue; }
  say(off > 2.5 && off < 3.5 && f.turning === 0 && out < 20, "shut down, then the propeller or turbine comes to rest", `off after ${off?.toFixed(1)} s, at rest after ${out.toFixed(1)} s`);
  for (let i = 0; i < 20 / DT; i++) f.step(s.inp);
  say(Math.hypot(f.x[0] - at[0], f.x[1] - at[1]) < 0.05 && f.power < 0.01 && f.turning === 0, "it stays off and does not roll away");
  s.inp.throttle = 0.6; s.inp.brake = 0; f.park = false; for (let i = 0; i < 15 / DT; i++) f.step(s.inp);
  say(f.running && f.turning === 1 && f.groundSpeed() > 3, "adding power starts it and the aircraft moves off", `${f.groundSpeed().toFixed(1)} m/s after 15 s`);
  say(calls.join() === "parked,engine off,engine on", "each change is reported once", calls.join());
  const a = aloft(name, 1500, 1.4, {}); a.f.setEngine(false); a.inp.throttle = 1; fly(a, 12, () => []);
  say(!a.f.running && a.f.power < 0.05 && a.f.turning > 0.2, "shut down in the air: no thrust, the wind keeps it turning, the throttle does not start it", `turning at ${a.f.turning.toFixed(2)} of idle`);
}
console.log(`\n${pass} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

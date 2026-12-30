// Nothing of an aircraft sinks into the runway. Every aircraft tries to take off with the stick held back, with little and with full
// power, with the flying help and without, and touches the ground with a wing. Measured are the points on its outside that
// tests/browser/ground.js compares with the drawn aircraft.
//   node tests/js/check_ground.mjs [aircraft ...]
import { setup, aloft, designs, D2R } from "./pilot.mjs";
import { TOUCH, GEAR, dcm, quatFromEuler } from "../../../fly/js/physics.js";

let pass = 0, fails = 0;
const say = (ok, what, detail = "") => { ok ? pass++ : fails++; console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`); };
/** Depth of the lowest outside point under the ground [m]. */
const depth = f => { const C = dcm(f.x), x = f.x; let d = -9; for (const r of [...TOUCH.hard, ...TOUCH.skids.map(k => k.r)]) d = Math.max(d, f.ground(x[0] + C[0] * r[0] + C[3] * r[1] + C[6] * r[2], x[1] + C[1] * r[0] + C[4] * r[1] + C[7] * r[2]) + x[2] + C[2] * r[0] + C[5] * r[1] + C[8] * r[2]); return d; };
const why = s => s.events.filter(e => e[0] === "crash").map(e => e[1]).join();
/** The stick comes back within a second and stays there until 15 m up, or for T seconds. */
function pull(name, power, assisted, T = 60) {
  const s = setup(name, { assisted }), f = s.f; let deep = -9, scrapes = 0, flew = false; f.on.scrape = () => scrapes++; f.startOnRunway(s.inp);
  while (f.t < T && !f.crashed && !flew) { s.inp.throttle = power; s.inp.stick = [0, Math.min(1, f.t)]; f.step(s.inp); deep = Math.max(deep, depth(f)); flew = -f.x[2] - f.strip.hA > 15; }
  return { deep, scrapes, flew, crash: why(s), t: f.t };
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : ["navion", ...Object.keys(designs)];
for (const name of names) {
  const glider = designs[name]?.kind === "glider", label = designs[name]?.name || "Navion"; console.log(`\n--- ${label}`);
  if (!glider) {
    const POWER = [0.2, 0.35, 0.5, 0.7, 1], a = POWER.map(p => pull(name, p, true)), d = POWER.map(p => pull(name, p, false, 40)), cm = l => `${(100 * Math.max(0, ...l.map(r => r.deep))).toFixed(1)} cm`;
    say(a.every(r => !r.crash && r.deep < 0.02), "stick held back from the start, any power: the tail stays out of the runway", `${cm(a)}${a.map(r => r.crash).filter(Boolean).join()}`);
    say(a.every(r => !r.scrapes), "and with the flying help it does not even scrape", a.map(r => r.scrapes).join());
    say(a.at(-1).flew, "with full power it takes off like that", `15 m up after ${a.at(-1).t.toFixed(0)} s`);
    say(d.every(r => r.deep < 0.06), "without the help the tail lies on the runway, not in it", cm(d));
  }
  // sat down on its tail: it holds the aircraft up
  { const s = setup(name, { assisted: false }), f = s.f; f.startOnRunway(s.inp); const up = f.assist.tail + 2 * D2R, w = GEAR.points[1].r, k = TOUCH.skids.map(q => q.r); f.x.splice(9, 4, ...quatFromEuler(0, up, f.course()));
    const C = dcm(f.x); f.x[2] = -(f.strip.threshold(0).h + Math.max(...[w, ...k].map(r => C[2] * r[0] + C[5] * r[1] + C[8] * r[2])) + 0.05); let deep = -9; for (let i = 0; i < 720 && !f.crashed; i++) { f.step(s.inp); deep = Math.max(deep, depth(f)); }
    say(deep < 0.03, "set down on its tail it stands there or tips forward", `${(100 * deep).toFixed(1)} cm`); }
  // one wing low, level with the ground: the flight ends when it touches, not half a metre later
  { const s = aloft(name, 30, 1.3, {}), f = s.f; f.x.splice(9, 4, ...quatFromEuler(32 * D2R, 0, f.course())); f.x[5] = 2; f.setAssisted(false); let deep = -9; f.x[2] = -(f.strip.hA + 0); { const C = dcm(f.x); f.x[2] = -(f.strip.hA + 3 + Math.max(...TOUCH.hard.map(r => C[2] * r[0] + C[5] * r[1] + C[8] * r[2]))); } f.x.fill(0, 6, 9);
    for (let i = 0; i < 2400 && !f.crashed; i++) { f.x.splice(9, 4, ...quatFromEuler(32 * D2R, 0, f.course())); f.x.fill(0, 6, 9); f.step(s.inp); deep = Math.max(deep, depth(f)); }
    say(f.crashed && deep < 0.12, "a wing that touches the ground ends the flight at once", `${(100 * deep).toFixed(1)} cm, ${why(s)}`); }
  // straight into the ground at high speed, or far below it (a mountain that loads late): a crash with a place and a speed, so that the wreck can be drawn
  { const bad = [[-0.05, 250], [-20, 120], [-500, 60], [-3000, 60]].filter(([h, V]) => [-80, -20, 0, 40].some(up => { const s = aloft(name, 30, 1.3, {}), f = s.f; f.x[2] = -(f.strip.hA + h); f.x[3] = V; f.x.splice(9, 4, ...quatFromEuler(0.3, up * D2R, f.course())); for (let i = 0; i < 5 && !f.crashed; i++) f.step(s.inp); return !f.crashed || !f.x.every(Number.isFinite) || /Numerical/.test(why(s)); }));
    say(!bad.length, "deep in the ground it is a crash with finite numbers", bad.join(" | ")); }
}
console.log(`\n${pass} passed, ${fails} failed`); process.exit(fails ? 1 : 0);

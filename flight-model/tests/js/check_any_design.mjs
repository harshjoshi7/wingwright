// Whatever the hangar can build must arrive in the simulator as that aircraft, also a bad one: random designs over the whole
// range of the sliders go through the real handover and are then flown roughly for a while.
//   node flight-model/tests/js/check_any_design.mjs [seconds] [seed]      (default: 45 seconds, seed 1)
// Refused may only be a design that Wingwright itself marks as unable to fly. The flight must stay finite: a badly balanced
// aircraft may tumble and crash, but no number may run away.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { readDesign, setupDesign } from "../../../fly/js/design.js";
import { setup, aloft, fly } from "./pilot.mjs";

const need = createRequire(import.meta.url), js = "../../../js/", W = need(js + "physics.js"), P = need(js + "presets.js"), F = need(js + "flysim.js"), X = need(js + "analysis.js");
const T = +(process.argv[2] ?? 45), seed0 = +(process.argv[3] ?? 1);
let seed = seed0 * 7919 + 13;
const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const sliders = [...readFileSync(new URL(js + "app.js", import.meta.url), "utf8").matchAll(/\{ k: '(\w+)', label: '[^']*', unit: '[^']*', min: (-?[\d.]+), max: (-?[\d.]+)/g)].map(m => [m[1], +m[2], +m[3]]);
const SHAPE = ["span", "area", "taper", "washoutDeg", "incidenceDeg", "fusLength", "fusWidth", "hArea", "hSpan", "hArm", "vArea", "vHeight", "propDiam", "dihedralDeg", "powerSL", "xWing", "gearDA", "cruiseTAS", "altitude"];
const missing = SHAPE.filter(k => !sliders.some(s => s[0] === k));
let pass = 0, fails = 0, refused = 0, level = 0, n = 0;
const say = (ok, name, detail = "") => { ok ? pass++ : fails++; if (!ok || !detail.startsWith("-")) console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`); };
say(!missing.length, "every slider of the shape was found", missing.join(", ") || `${sliders.length} sliders`);

const finite = s => s.f.x.every(Number.isFinite) && Math.hypot(...s.f.x.slice(3, 6)) < 700 && Math.hypot(...s.f.x.slice(10, 13)) < 60;
const t0 = Date.now();
while (Date.now() - t0 < T * 1000) {
  const name = Object.keys(P)[Math.floor(R() * 4) % Object.keys(P).length], ac = { ...P[name] }, reach = R() < 0.5 ? 0.25 : 1;       // half of them near a real aircraft
  for (const [k, lo, hi] of sliders) if (SHAPE.includes(k) && R() < 0.6) ac[k] = Math.max(lo, Math.min(hi, ac[k] + (R() - 0.5) * reach * (hi - lo)));
  if (R() < 0.4) { ac.wingMount = ac.wingMount === "low" ? "high" : "low"; ac.struts = ac.wingMount === "high" && R() < 0.6; }
  n++;
  const what = `design ${n} (${name}, span ${ac.span.toFixed(1)} m, wing ${ac.area.toFixed(1)} m², ${ac.wingMount} wing)`;
  let r, d, s;
  try { r = W.analyse(ac); } catch (e) { say(false, what, `analysis: ${e.message}`); continue; }
  if (!r.dyn) { level++; continue; }                         // cannot fly level: the hangar says so and does not hand it over
  try { d = F.record(W, ac, r, { name: "any", analysis: X.forFlight(ac, r) }); d = readDesign(new URL(F.link(d), "http://x/").hash); setupDesign(structuredClone(d)); }
  catch (e) { refused++; say(r.warnings.some(w => w.level === "bad"), what, `- refused: ${e.message}`); continue; }
  // from the runway with full throttle and the stick back, then high up with every control pushed to its stop in turn
  let ok = true;
  s = setup(d); fly(s, 25, o => ["PageUp", ...(o.V > 0.9 * o.vs ? ["KeyS"] : [])], () => !(ok = ok && finite(s)));
  s = aloft(d, 1500, 1.4, { assisted: false }); fly(s, 20, o => [["KeyS", "KeyW", "KeyA", "KeyD", "KeyQ", "KeyE"][Math.floor(o.t / 2) % 6]], () => !(ok = ok && finite(s)));
  say(ok, what, ok ? "- flown" : `runs away: ${s.f.x.map(v => v.toPrecision(3)).join(" ")}`);
}
say(refused <= 0.1 * n, "at most one design in ten is refused", `${n} designs, ${refused} refused, ${level} cannot fly level`);
console.log(`\n${pass} passed, ${fails} failed.`);
process.exit(fails ? 1 : 0);

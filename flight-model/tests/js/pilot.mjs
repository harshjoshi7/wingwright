// A simulated beginner at the keyboard, for the headless flight tests: looks four times a second, reacts a quarter of
// a second late, and holds keys down, taps them or lets go. It uses the page's own key handling (fly/js/controls.js).
import { readFileSync } from "node:fs";
globalThis.addEventListener ??= () => {};
const { PilotInput } = await import("../../../fly/js/controls.js");
const { Flight, DT } = await import("../../../fly/js/flight.js");
const { Strip } = await import("../../../fly/js/strip.js");
const { GeoFrame } = await import("../../../fly/js/geo.js");
const { AIRPORTS } = await import("../../../fly/js/airports.js");
const { setupDesign, READY } = await import("../../../fly/js/design.js");
const { WindField } = await import("../../../fly/js/turbulence.js");
export { DT, AIRPORTS };
export const D2R = Math.PI / 180, KT = 0.514444;
export const designs = JSON.parse(readFileSync(new URL("./designs.json", import.meta.url), "utf8"));
export const ready = Object.keys(READY);
for (const n of ready) designs[n] = JSON.parse(readFileSync(new URL(`../../../fly/${READY[n]}`, import.meta.url), "utf8"));
const wrap = a => a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
const RATE = 1 / 60;                                        // screen refresh

/** A flight at an airport with level ground around the runway. wind: { from (deg, relative to the runway), kt, turb 0..1, seed }. */
export function setup(name, { airport = 0, end = 0, wind = {}, assisted = true } = {}) {
  const out = { events: [] }, on = Object.fromEntries(["crash", "touchdown", "stopped", "tailwind"].map(k => [k, v => out.events.push([k, v])]));
  const f = new Flight(name === "navion" ? null : setupDesign(structuredClone(designs[name] ?? name)), on), ap = AIRPORTS[airport];
  const strip = f.strip = new Strip(ap, new GeoFrame((ap.le.lat + ap.he.lat) / 2, (ap.le.lon + ap.he.lon) / 2));
  f.end = end; f.terrain = (N, E) => strip.elev(strip.local(N, E).s); f.setAssisted(assisted);
  const { from = 0, kt = 0, turb = 0, seed = 1 } = wind, dir = f.course() + from * D2R;
  f.wf = new WindField({ W20: [-kt * KT * Math.cos(dir), -kt * KT * Math.sin(dir), 0], turbW20: turb * 45 * KT, seed });
  out.f = f; out.inp = new PilotInput({ addEventListener() {} }); out.inp.lever = f.design?.lever ?? 1;
  return out;
}

/** At height h above the runway, trimmed level at k times the stall speed. */
export function aloft(name, h, k, opt) {
  const s = setup(name, opt), f = s.f; f.startOnApproach(s.inp);
  f.flap = f.flapLever = 0;
  const H = f.strip.hA + h, V = k * f.vStall(0) * Math.sqrt(1.225 / isa(H).rho), t = trimLevel(V, H, f.course());
  f.x = t.x.slice(); f.x[0] = f.strip.A.N; f.x[1] = f.strip.A.E; f.x[2] = -H; f.restart(s.inp); s.inp.trim = f.deRest = t.de; s.thrust = t.thrust; return s;
}

/** Fly for up to T seconds. look(o) runs four times a second and returns the keys to press, each held until the next look or
 *  tapped for a given time ([key, seconds]); stop(o) ends the flight. */
export function fly(s, T, look, stop = () => false) {
  const { f, inp } = s, delay = [], log = s.log = s.log || { phi: 0, beta: 0, alpha: 0, nz: 0, vmin: 1e9, wide: 0 };
  let next = 0, t0 = f.t, held = [], since = 0;
  for (let n = 0; f.t - t0 < T && !f.crashed; n++) {
    const m = f.measured(), o = s.o = { t: f.t - t0, m, V: m.V, vs: f.vStall() * Math.sqrt(1.225 / rho(f)), h: m.h - f.strip.hA, phi: m.phi / D2R, theta: m.theta / D2R, phi1: (m.phi + 0.45 * m.p) / D2R, th1: (m.theta + 0.45 * m.q) / D2R,   // what they are, and where they are heading
      psi: wrap(m.psi - f.course()) / D2R, air: f.airborneFor > 0.4, ...place(f, m) };
    if (stop(o)) break;
    if (o.t >= next) { next += 0.25; delay.push(look(o)); if (delay.length > 1) { held = delay.shift().map(k => (Array.isArray(k) ? k : [k, 9])); since = o.t; } }
    inp.keys = new Set(held.filter(k => o.t - since < k[1]).map(k => k[0]));
    inp.update(RATE, f.reach(), f.assisted);
    for (let i = 0; i < 4; i++) { f.step(inp); if (f.crashed) break; }
    const C = m, w = f.env.wind;
    if (o.air && C) {
      log.phi = Math.max(log.phi, Math.abs(o.phi)); log.vmin = Math.min(log.vmin, m.V / o.vs);
      log.alpha = Math.max(log.alpha, alphaOf(f, w)); log.beta = Math.max(log.beta, Math.abs(betaOf(f, w)));
    } else log.wide = Math.max(log.wide, Math.abs(o.c));
  }
  return s;
}
import { isa, dcm, trimLevel } from "../../../fly/js/physics.js";
const rho = f => isa(-f.x[2]).rho;
function air(f, w) { const C = dcm(f.x), x = f.x; w = w || [0, 0, 0]; return [0, 1, 2].map(i => x[3 + i] - C[3 * i] * w[0] - C[3 * i + 1] * w[1] - C[3 * i + 2] * w[2]); }
const alphaOf = (f, w) => { const a = air(f, w); return Math.atan2(a[2], a[0]) / D2R; }, betaOf = (f, w) => { const a = air(f, w); return Math.asin(a[1] / Math.hypot(...a)) / D2R; };
function place(f, m) {
  const l = f.strip.local(m.N, m.E), aim = f.strip.aimPoint(f.end), dir = f.end === 0 ? 1 : -1;
  const crs = f.course(), vAlong = m.vN * Math.cos(crs) + m.vE * Math.sin(crs), vAcross = -m.vN * Math.sin(crs) + m.vE * Math.cos(crs);
  return { c: l.c * dir, togo: (aim.s - l.s) * dir, hw: m.hw, vAlong, vAcross, on: f.onRunway(l) };
}

// ---- what the beginner does
const tap = (err, rate) => Math.min(0.25, Math.max(0.05, Math.abs(err) / rate));      // a longer press for a larger error
const bank = (o, want, band = 4) => (Math.abs(o.phi1 - want) < band ? [] : [[o.phi1 < want ? "KeyD" : "KeyA", tap(o.phi1 - want, 40)]]);
const nose = (o, want, band = 1.2) => (Math.abs(o.th1 - want) < band ? [] : [[o.th1 < want ? "KeyS" : "KeyW", tap(o.th1 - want, 12)]]);
const pedal = (o, on) => { const e = o.psi + 0.8 * o.c; return !on || Math.abs(e) < 2 ? [] : [[e > 0 ? "KeyQ" : "KeyE", tap(e, 20)]]; };
export const pilots = {
  /** Full throttle, pull at the speed the page names, keep the climb angle with taps. Pedals only when told. */
  takeoff: (f, { pedals = false } = {}) => o => {
    const vr = (f.design ? f.design.vRotate : 55 * KT) * Math.sqrt(1.225 / rho(f)), slow = o.air && o.V < 1.2 * o.vs;
    return ["PageUp", ...(o.air ? bank(o, 0) : pedal(o, pedals)), ...(o.V > vr ? nose(o, slow ? 5 : 8, 2) : [])];
  },
  /** A turn to the right (1) or left (-1) at 25 degrees of bank, then level again. */
  turn: (dir, by) => o => [...bank(o, dir * o.psi > by - 12 ? 0 : 25 * dir, 5), ...nose(o, 4, 2)],
  /** Final approach by the runway lights and the airspeed dial, then a flare with the throttle closed. */
  land: (f, { pedals = false } = {}) => o => {
    if (o.done && !o.air) return ["PageDown", ...(o.vAlong < (f.design?.jet ? 90 : 25) ? ["KeyB"] : []), ...pedal(o, pedals)];
    const vapp = 1.3 * o.vs, dh = o.h - Math.max(0, o.togo) * Math.tan(3 * D2R); if (f.design?.kind === "glider") f.airbrakeOut = dh > -8 && (dh > 4 || o.V > 1.15 * vapp || o.hw < 8); const sink = -o.m.hdot, path = -Math.atan2(sink, o.vAlong) / D2R;
    // sideways: head for the centreline, more gently close to the runway
    const across = Math.atan2(o.vAcross, Math.max(o.vAlong, 5)) / D2R, want = Math.max(-15, Math.min(15, -90 * o.c / Math.max(o.togo + 300, 500)));
    const roll = o.hw > 5 ? bank(o, Math.max(-15, Math.min(15, 2.5 * (want - across))), 3) : bank(o, 0, 6);
    if (o.hw < 1 + 1.8 * sink) return ["PageDown", ...roll, ...(sink > 0.8 && o.V > 1.02 * o.vs ? [["KeyS", tap(2 * (sink - 0.6), 12)]] : sink < -0.2 ? [["KeyW", 0.08]] : [])];
    const aim = Math.max(-6, Math.min(-0.5, -3 - 0.12 * dh)), power = o.V < vapp ? [["PageUp", tap(vapp - o.V, 10)]] : o.V > 1.06 * vapp ? [["PageDown", tap(o.V - 1.06 * vapp, 10)]] : [];
    return [...roll, ...nose(o, o.theta + 0.7 * (aim - path), 0.8), ...power];
  },
};

// One flight, without a screen: the state, the wind, the pilot's control law or the autopilot, the wheels, and the
// rules for a crash, a touchdown and the end of an autoland. The page (main.js) draws it; the headless flight
// tests (flight-model/tests/js/check_flying.mjs) fly the same code.
import { AC, GEAR, AIRFRAME_POINTS, TOUCH, TO_FLAP, maxLift, setAircraft, rk4Wind, aero, gearForces, thrust, isa, dcm, quatFromEuler, trimLevel } from "./physics.js";
import { OUTSIDE } from "./touch.js";
import { Autopilot, measure } from "./autopilot.js";
import { AUTOLAND_STOP, stopTimer, reversedFlowTimer, REVERSED_FLOW } from "./aplogic.js";
import { WindField } from "./turbulence.js";
import { resetSystems, tickSystems, wakeAt, trafficAt, gripOn, iceAhead } from "./systems.js";
import { Assist, keyReach } from "./assist.js";

export const DT = 1 / 240;
const D2R = Math.PI / 180, KT = 0.514444;
/** Equivalent to true airspeed at height h. */
export const tas = (eas, h) => eas * Math.sqrt(1.225 / isa(h).rho);

const TD_WINDOW = 0.25, FLAP_RATE = 0.2;      // s; share of full flap travel per second
// what hit the ground first, in the order of physics.AIRFRAME_POINTS
const STRUCK = ["The nose struck the ground", "The tail struck the ground", "The left wing struck the ground", "The right wing struck the ground", "The aircraft turned over"];
// The engine, by kind of aircraft: seconds from idle to a standstill once it is shut down, and from there back to idle.
// Assumed, from what one sees on an apron: a piston engine stops within a few seconds, a turbine runs out for longer.
const RUN_OUT = { turboprop: [9, 5], jet: [14, 7] }, PISTON = [2.6, 1.3], CUT_AFTER = 3;      // CUT_AFTER: s from the parking brake to the shut-down
const TAIL_BLOW = 3;          // m/s: a tail that comes down faster than this breaks off (assumed, a little less than the wheels take); slower, it scrapes along
/** Flap lever positions: up, take-off, landing. */
export const FLAPS = [0, TO_FLAP, 1];

export class Flight {
  /** design: setupDesign() result or null for the Navion. on: { crash, touchdown, stopped, parked, engine, tailwind, broken, scrape } callbacks. */
  constructor(design = null, on = {}) {
    this.design = design; this.on = on; setAircraft(design);
    this.assisted = true; this.assist = new Assist();
    this.strip = null; this.terrain = null; this.end = 0;      // runway in use; terrain(N, E) -> height or null
    this.wf = new WindField(); this.env = { ground: (N, E) => this.ground(N, E), wind: null, gearUp: false, groundEffect: true };
    this.contacts = []; this.apOn = false; this.fdOn = false; this.flap = this.flapLever = 0; this.newAutopilot();
    this.hull = this.skin(); this.solid = this.boxes(); this.size = Math.max(...this.hull.map(p => Math.hypot(p[0], p[1], p[2]))); this.obstacles = null; this.water = null;    // the page sets both with the airport
    // nose-up angle on the main wheels at which the tail touches the ground; 0.07 m: how far the struts give under the weight
    const w = GEAR.points[1].r; this.rest = this.assist.rest = design?.rest || 0;       // how far the nose points up when it stands on a tail wheel
    const tip = AIRFRAME_POINTS[3]; this.assist.lean = Math.min(7 * D2R, 0.45 * Math.atan2(w[2] - tip[2], tip[1]));    // bank into the wind at touchdown: a long, low wing allows less
    this.assist.tail = Math.min(...TOUCH.skids.map(({ r: p }) => Math.atan((w[2] - 0.07 - p[2]) / (w[0] - p[0]))), this.rest || 9);
  }
  /** Points on the outside of the aircraft, at most 1.5 m apart: [x, y, z, side of the outer wing or 0]. */
  skin() {
    const [nose, tail, left, , fin] = AIRFRAME_POINTS, out = [], line = (a, b, f) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 1.5); for (let i = 0; i <= n; i++) out.push([0, 1, 2].map(k => a[k] + (b[k] - a[k]) * i / n).concat(f)); };
    line(nose, tail, 0); line(tail, fin, 0); const half = Math.abs(left[1]), at = y => [left[0], y, left[2] * Math.abs(y) / half];
    for (const s of [-1, 1]) { line(at(0), at(s * 0.35 * half), 0); line(at(s * 0.4 * half), at(s * half), s); } return out;
  }
  /**
   * The aircraft as solid boxes: wheels and their legs, fuselage, engines under the wing, tail and wings, measured from what is drawn (touch.js; the page measures an own design itself, solidOf() of wreck.js), or else worked out. skin() has
   * only lines of points, and a parked car fits between two of them. Each: middle [x, y, z], half its size, side of the outer wing or 0, whether it is a wheel.
   */
  boxes(known = (this.design ? this.design.outside : OUTSIDE.navion).solid) {
    const [nose, tail, left, , fin] = AIRFRAME_POINTS, g = this.design?.geom, w = g?.w ?? 1.15, L = nose[0] - tail[0], half = Math.abs(left[1]), out = [], put = (c, h, wing = 0, wheel = false) => out.push({ c, h, wing, wheel, r: Math.hypot(...h) });
    const keel = TOUCH.belly.filter(p => Math.abs(p[1]) < 0.55 * w && p[2] > fin[2] + 0.5).map(p => [p[0], p[2]]).sort((a, b) => a[0] - b[0]);
    const low = x => { let a = keel[0], b = keel.at(-1); if (!a) return 0.5 * w; for (const k of keel) { if (k[0] <= x) a = k; if (k[0] >= x) { b = k; break; } } return b[0] - a[0] > 1e-6 ? a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0]))) : Math.max(a[1], b[1]); };
    const zw = g?.zWing ?? 0.35, xw = g?.xWing ?? 0, taper = g?.taper ?? 0.7, root = AC.S / (half * (1 + taper)), tyre = 0.2 * (AC.m / 1250) ** (1 / 3);
    for (const { r } of GEAR.points) { const up = Math.min(r[2] - 2 * tyre, Math.abs(r[1]) > 0.6 * w ? Math.max(zw, left[2]) : low(r[0]) - 0.1); put([r[0], r[1], (r[2] + up) / 2], [tyre, 0.5 * tyre, (r[2] - up) / 2], 0, true); }
    if (known) { for (const b of known.body) put(b.slice(0, 3), b.slice(3)); for (const [x, y, z, ...h] of known.wing) for (const s of [1, -1]) put([x, s * y, z], h, s); return out; }
    for (let i = 0; i < 8; i++) { const t = (i + 0.5) / 8, x = nose[0] - t * L, R = 0.5 * w * Math.max(0.25, t < 0.2 ? 0.55 + 2.25 * t : t < 0.5 ? 1 : 1 - 1.5 * (t - 0.5)); put([x, 0, low(x) - R], [L / 16, 0.85 * R, 0.95 * R]); }
    const pods = AC.m > 2e4 ? TOUCH.belly.filter(p => p[1] > 0.55 * w && p[1] < 0.6 * half && p[2] > zw + 0.1 * w && p[2] > low(p[0]) - 0.1 * w) : [];
    if (pods.length) { const x = pods.map(p => p[0]), z = Math.max(...pods.map(p => p[2])), y = pods.reduce((s, p) => s + p[1], 0) / pods.length, R = 0.45 * Math.max(0.3, z - zw), a = Math.max(...x), b = Math.min(Math.min(...x), a - 2 * R); for (const s of [-1, 1]) put([(a + b) / 2, s * y, z - R], [(a - b) / 2, 0.85 * R, R]); }
    const xt = g?.xTail ?? -4.2, c = g ? g.hArea / g.hSpan : 1, hs = g?.hSpan ?? 4, zt = g?.zTail ?? tail[2], up = Math.max(0.5, tail[2] - fin[2]); put([xt, 0, zt], [0.5 * c, 0.5 * hs, 0.06 * c]); put([xt, 0, tail[2] - up / 2], [0.35 * (g?.vArea ?? 1.2) / up, 0.04 * w, up / 2]);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const t = (i + 0.5) / 6, k = root * (1 - (1 - taper) * t); put([xw + (left[0] - xw) * t, s * half * t, zw + (left[2] - zw) * t], [0.48 * k, half / 12, 0.055 * k + Math.abs(left[2] - zw) / 12], t > 0.4 ? s : 0); }
    return out;
  }
  /** What touches the ground besides the wheels (physics.js). */
  get touch() { return TOUCH; }
  newAutopilot() { const d = this.design; this.ap = d ? new Autopilot(d.gains, d.lim) : new Autopilot(); }

  // ---- ground. known: null where the terrain has not loaded. The wheels then find no ground (-1e4 m);
  // displays use the runway elevation instead.
  known(N, E) { return this.strip?.core(N, E) ?? (this.terrain ? this.terrain(N, E) : null); }
  ground(N, E) { return this.known(N, E) ?? -1e4; }
  shown(N, E) { return this.known(N, E) ?? this.strip.hA; }
  /** Height of the wheels above the ground at height h, as a pilot reads it: nothing while the aircraft stands. */
  clearance(h) { const [x, , z] = GEAR.points[1].r; return Math.max(0, -this.x[2] - h - (z * Math.cos(this.rest) - x * Math.sin(this.rest))); }

  // ---- starts
  course() { return this.strip.hdg + (this.end === 0 ? 0 : Math.PI); }
  /** Elevator that suits a take-off, trim units [rad]. */
  trimTakeoff(h) { const d = this.design; return d ? trimLevel(tas(1.2 * d.predict.vsEAS, h), h).de : -2 * D2R; }
  startOnRunway(inp) {
    const th = this.strip.threshold(this.end), [x, , z] = GEAR.points[1].r, up = this.rest;
    this.x = [th.N, th.E, -(th.h + z * Math.cos(up) - x * Math.sin(up) - 0.07), 0, 0, 0, 0, 0, 0, ...quatFromEuler(0, up, th.hdg)];
    inp.throttle = 0; inp.trim = this.trimTakeoff(th.h); this.flapLever = this.design?.takeoffFlap || 0; this.flap = FLAPS[this.flapLever];
    this.restart(inp, true);
  }
  /** 3 nautical miles out on a 3 degree glide path, flaps down, trimmed for level flight in the wind there. */
  startOnApproach(inp, shortFinal = false) {
    // Start clean. Ice or a payload from the previous leg must not set the new approach speed.
    this.env.systems = null;
    const aim = this.strip.aimPoint(this.end), hdg = this.course(), d = 5556, h = aim.h + d * Math.tan(3 * D2R) + 2;
    this.flapLever = AC.flaps ? 2 : 0; this.flap = FLAPS[this.flapLever];
    const V = this.design ? tas(1.365 * this.vStall(), h) : 75 * KT, w = this.wf.mean(h - aim.h);
    // For the timed single-engine lesson, put the runway within gliding
    // reach when power goes away. Keep the original three-mile trim speed.
    const distance = shortFinal ? V * 18 : d;
    const height = shortFinal ? aim.h + distance * Math.tan(3 * D2R) + 2 : h;
    this.startLevel(inp, aim.N - distance * Math.cos(hdg), aim.E - distance * Math.sin(hdg), height, V, shortFinal ? this.wf.mean(height - aim.h) : w);
  }
  /** Speed on the dial for the autopilot's approach [m/s]: 1.3 times the stall speed, and up to 15 kt more where the wind and
      its gusts would take more than a third of that margin, as pilots add it by hand. */
  approachSpeed() {
    const vs = this.vStall(), gust = Math.hypot(this.wf.W20[0], this.wf.W20[1]) / 3 + 0.4 * this.wf.turbW20;
    return (this.design ? 1.3 * vs : 70 * KT) + Math.max(0, Math.min(15 * KT, gust - 0.1 * vs));
  }
  /** The most wind the autopilot lands in, from what it managed in simulated landings of every aircraft: [any direction, from
      the side] at 20 ft [m/s], in up to moderate turbulence. A light, slow aircraft takes less. */
  autolandWind() { const vs = this.vStall(1); return [Math.min(25 * KT, 0.5 * vs), Math.min(12 * KT, 0.35 * vs)]; }
  /** What keeps the autopilot from landing here in this weather: "ice", "runway", "wet" (too short only because of the rain),
      "turbulence", "wind", "crosswind" or null. */
  autolandBar() {
    const aim = this.strip.aimPoint(this.end), V = tas(this.design ? 1.3 * this.vStall(1) : 70 * KT, aim.h);
    const sys = this.systems?.enabled ? this.systems : null; if (sys && iceAhead(sys)) return "ice";
    const float = (this.end === 0 ? aim.s : this.strip.L - aim.s) + 4.8 * V, brake = V * V / (this.design?.jet ? 6.2 : 3.4);       // to the aiming point, float, braking
    if (float + brake > this.strip.L) return "runway";
    if (sys && float + brake / (0.44 + 0.56 * gripOn(sys)) > this.strip.L) return "wet";       // drag and rolling resistance do 44 % of the work, the brakes the rest
    const [n, e] = this.wf.W20, hdg = this.course(), [all, side] = this.autolandWind(), over = (v, most) => v > most + 0.25;
    return this.wf.turbW20 > 31 * KT ? "turbulence" : over(Math.hypot(n, e), all) ? "wind" : over(Math.abs(e * Math.cos(hdg) - n * Math.sin(hdg)), side) ? "crosswind" : null;
  }
  /** Over the airport at the height and speed the design is made for, trimmed; false when it cannot hold that speed there. */
  startAtCruise(inp) {
    const c = this.design.cruise, h = Math.max(c.h, this.strip.hA + 300), th = this.strip.threshold(this.end); this.flapLever = this.flap = 0;
    this.startLevel(inp, th.N, th.E, h, c.V, this.wf.mean(h - this.strip.hA)); return inp.throttle < 1;
  }
  /** Where a glider starts: 600 m above the runway, just let go by the aircraft that towed it up. */
  startReleased(inp) {
    const c = this.design.cruise, h = this.strip.hA + 600, th = this.strip.threshold(this.end); this.flapLever = this.flap = 0;
    this.startLevel(inp, th.N, th.E, h, tas(c.V * Math.sqrt(isa(c.h).rho / 1.225), h), this.wf.mean(600));
  }
  /** Trimmed level flight along the runway course at true airspeed V in the wind w: the nose points into the wind by the drift angle. */
  startLevel(inp, N, E, h, V, w) {
    const hdg = this.course(), drift = Math.asin(Math.max(-0.5, Math.min(0.5, (w[0] * Math.sin(hdg) - w[1] * Math.cos(hdg)) / V)));
    const tr = trimLevel(V, h, hdg + drift, this.flap);
    this.x = tr.x.slice(); this.x[0] = N; this.x[1] = E; this.x[2] = -h;
    const C = dcm(this.x);
    for (let i = 0; i < 3; i++) this.x[3 + i] += C[3 * i] * w[0] + C[3 * i + 1] * w[1] + C[3 * i + 2] * w[2];
    const most = thrust(1, V, isa(h).rho), lack = Math.max(0, tr.thrust - most); inp.trim = tr.de; inp.throttle = most > 0 ? Math.min(1, tr.thrust / most) : 0;
    if (lack) this.x.splice(9, 4, ...quatFromEuler(0, tr.alpha - lack / AC.W, hdg + drift));             // too little thrust, or a glider: along the glide path
    this.restart(inp);
  }
  /** High up in level flight, fast enough that a full pull reaches the load the wing breaks at. */
  startWingTest(inp) {
    const w = this.design.strength, h = this.strip.hA + 1800, hdg = this.course(), th = this.strip.threshold(this.end);
    this.flapLever = this.flap = 0;
    const V = tas(Math.min(0.95 * w.vd, w.vf ? 0.9 * w.vf : 999, this.vStall(0) * Math.sqrt(1.25 * w.breaks[0])), h), tr = trimLevel(V, h, hdg);
    this.x = tr.x.slice(); this.x[0] = th.N; this.x[1] = th.E; this.x[2] = -h;
    const most = thrust(1, V, isa(h).rho); inp.trim = tr.de; inp.throttle = most > tr.thrust ? tr.thrust / most : 1;             // faster than it flies level: full power
    this.restart(inp);
  }
  /** standing: on its wheels. Otherwise it starts in flight, however slowly a slow aircraft moves over the ground in a headwind. */
  restart(inp, standing = false) {
    inp.stick = [0, 0]; inp.pedal = 0;
    this.gust0(); this.lastAgl = NaN; this.assist.reset(); this.deRest = inp.trim;
    this.newAutopilot(); this.apOn = this.fdOn = false;
    if (this.systems) resetSystems(this.systems);
    this.env.systems = null;
    this.scraping = 0; this.t = 0; this.crashed = false; this.gearUp = false; this.td = null; this.contacts = [];
    this.airborneFor = standing ? 0 : 10;
    this.running = true; this.turning = 1; this.landed = false; this.standing = 0;                      // engine on, at its idle speed; no landing yet
    this.stopFor = 0; this.autolandDone = false; this.autolandResult = null; this.reversedFor = 0; this.reversedFlow = false;
    this.park = false; this.env.anchors = null; this.env.wind = null;
    this.env.lost = 0; this.broken = null; this.load = 1; this.loadMax = 1; this.loadMin = 1; this.shake = 0; this.bend = [1, 0];
    this.power = inp.throttle; this.airbrake = 0; this.airbrakeOut = false;
    this.c = { de: inp.trim, da: 0, dr: 0, brake: 0, thrust: 0 };
  }
  gust0() { if (this.wf.dry) this.wf.dry.started = false; }

  /** Stall speed at 1 g with the flaps where they are, equivalent airspeed [m/s]. */
  vStall(f = this.flap) { const s = this.env.systems; return Math.sqrt(2 * AC.W * (s?.massRatio ?? 1) / (1.225 * AC.S * maxLift(f) * (1 - .25 * (s?.ice || 0)))); }
  /** Next flap setting down (1) or up (-1). Returns the new lever position, or null when the aircraft has no flaps. */
  moveFlaps(d) { if (!AC.flaps) return null; this.flapLever = Math.max(0, Math.min(2, this.flapLever + d)); return this.flapLever; }

  // ---- the air
  airspeed() {
    const C = dcm(this.x), w = this.env.wind || [0, 0, 0], x = this.x;
    return Math.hypot(x[3] - C[0] * w[0] - C[1] * w[1] - C[2] * w[2], x[4] - C[3] * w[0] - C[4] * w[1] - C[5] * w[2], x[5] - C[6] * w[0] - C[7] * w[1] - C[8] * w[2]);
  }
  groundSpeed() { const m = this.measured(); return Math.hypot(m.vN, m.vE); }
  measured() { return measure(this.x, this.env.wind, this.apGround(), this.design ? this.design.mainGear : undefined); }
  // height reference for the flare: the runway surface over the strip, else the aiming point or the terrain
  apGround() { const [N, E] = this.x, core = this.strip.core(N, E); return core !== null ? core : this.ap.rwy ? this.ap.rwy.h : this.shown(N, E); }
  /** How far a held key moves stick and pedals: all the way with the assisted law, less at speed in Direct. */
  reach() { if (this.assisted) return [1, 1, 1]; const V = this.airspeed(); return keyReach(0.5 * isa(-this.x[2]).rho * V * V); }
  setAssisted(on) { this.assisted = on; this.assist.reset(); }

  // ---- one step of 1/240 s. inp: { stick, pedal, throttle, trim, brake }; an engaged autopilot moves the throttle in it.
  step(inp) {
    const x = this.x, env = this.env, agl = -x[2] - this.shown(x[0], x[1]);
    // The gust filter needs a steady airspeed. Standing still, the airspeed is the gusts themselves, and feeding
    // that back made them grow until the aircraft was thrown off the runway, so 15 m/s (below any flying speed) is the least used.
    // It also carries its state from one height to the next. After a jump in height (terrain just loaded) that state
    // no longer fits and gives huge gusts, so the filter starts again. restart() does the same.
    if (Math.abs(agl - this.lastAgl) > 5) this.gust0();
    this.lastAgl = agl;
    const sys = env.systems = this.systems?.enabled ? this.systems : null;
    if (sys) {
      tickSystems(this, sys, DT, agl, -x[2] - this.strip.hA);
      sys.wake = sys.traffic ? wakeAt(x, trafficAt(this.strip,this.t)) : 0;
    }
    const ws = this.wf.sample(x, dcm(x), DT, Math.max(15, this.airspeed()), agl);
    env.wind = ws.W; env.gearUp = this.gearUp;
    const lever = sys?.hydraulic ? this.flap : FLAPS[this.flapLever]; this.flap += Math.max(-FLAP_RATE * DT, Math.min(FLAP_RATE * DT, lever - this.flap));
    // ground effect on the induced drag (McCormick), with the wing at its height above the ground
    const g = 16 * Math.max(0.3, agl + (this.design ? -this.design.geom.zWing : 0)) / AC.b; env.induced = g * g / (1 + g * g);
    const V = this.airspeed(), m = this.measured(), wheels = this.contacts.map(k => k.name);
    let u = null, brake = inp.brake;
    if (this.apOn || this.fdOn) {
      if (this.ap.V_ias) this.ap.V_sel = tas(this.ap.V_ias, m.h);      // the selected speed is the one on the dial
      const cmd = this.ap.update(m, DT, wheels.some(n => n !== "nose"));
      const own = this.rest && this.ap.lat === "ROLLOUT";               // on a tail wheel the steering help takes over after touchdown
      if (this.apOn) { if (!own) u = { de: cmd.de, da: cmd.da, dr: cmd.dr }; brake = Math.max(brake, this.design?.jet ? Math.min(1, 3 * cmd.brake) : cmd.brake); if (cmd.brake > 0 && this.design?.jet) this.airbrakeOut = true; if (this.ap.thr !== "MAN") inp.throttle = cmd.throttle; }
    }
    if (this.rest) {                         // main wheels ahead of the centre of gravity: brake no harder than half of what would put it on its nose
      const [bx, , bz] = GEAR.points[1].r, s = Math.sin(m.theta), k = Math.cos(m.theta); brake = Math.min(brake, Math.max(0, 0.5 * (bx * k + bz * s) / (bz * k - bx * s) - GEAR.mu_roll) / GEAR.mu_brake);
    }
    // a jet engine takes seconds to follow the lever, longest from idle
    this.turnEngine(inp); const lag = this.design?.spool, asked = this.running && this.turning >= 1 ? inp.throttle : 0; this.power = lag ? this.power + (asked - this.power) * DT / (lag * (1 - 0.7 * this.power)) : asked;
    this.airbrake += Math.max(-DT / 1.5, Math.min(DT / 1.5, (this.airbrakeOut ? 1 : 0) - this.airbrake));
    const T = thrust(this.power, V, isa(-x[2]).rho) * (sys?.motor === 2 ? 0 : sys?.motor ? 1 - 1 / sys.engines : 1);
    if (u) this.assist.reset();
    else if (!this.assisted && !this.apOn) u = this.assist.direct(inp, V);
    else {
      u = this.assist.update({ x, env, m, inp, flap: this.flap, thrust: T, dt: DT, wheels, brake, wheelTurn: this.rest ? this.wheelTurn : 0, track: this.track(), deRest: this.deRest,
        Fmain: this.contacts.reduce((s, k) => s + (k.name === "nose" ? 0 : k.Fn), 0) });
      inp.trim += (u.de - inp.trim) * Math.min(1, DT / 2);                 // the trim follows, so switching to Direct does not jump
    }
    if (sys?.hydraulic) {
      u = { ...u, da: u.da * .55, de: u.de * .70, dr: u.dr * .62 };
      brake *= .42;
    }
    const c = this.c = { ...u, brake: this.park ? 1 : brake, park: this.park, thrust: T, flap: this.flap, airbrake: this.airbrake };
    this.on.sample?.(c);
    this.x = rk4Wind(x, c, env, DT, ws.W, ws.rate);
    this.t += DT;
    if (!this.x.every(Number.isFinite)) return this.crash("Numerical failure");
    if (this.design?.strength) this.checkWing(c, this.design.strength);
    this.checkGround(c); if (!this.crashed && this.obstacles) this.checkObstacles();
    this.moveAnchors();
    if (!this.crashed) { this.checkStop(); this.checkParked(inp); this.checkTailwind(); }
  }
  // ---- the engine: running or shut down, and how fast it still turns (1: idle speed or more, 0: the propeller stands still)
  /** The switch. In the air a stopped propeller goes on turning in the wind, and the aircraft glides. */
  setEngine(on) { if (on && this.systems?.enabled && this.systems.engines && (!this.systems.fuel || this.systems.motor === 2)) return; if (this.running === on) return; this.running = on; this.standing = 0; this.on.engine?.(on); }
  turnEngine(inp) {
    if (!this.running && inp.throttle > 0.02 && this.contacts.length) this.setEngine(true);        // on the ground, opening the throttle starts it
    const [out, up] = RUN_OUT[this.design?.kind] || PISTON, wind = this.running ? 1 : Math.max(0, Math.min(0.9, (this.airspeed() - 20) / 30));
    this.turning += Math.max(-DT / out, Math.min(DT / up, wind - this.turning));
  }
  // A landing ends when the aircraft has stood on all wheels for two seconds: throttle closed, parking brake on. Three
  // seconds later the engine is shut down, as a pilot does it with the mixture or the fuel lever. Autoland parks by itself (checkStop).
  checkParked(inp) {
    if (!this.landed || !this.running) return;
    if (this.park) { if ((this.standing += DT) > CUT_AFTER) { this.landed = false; if (this.design?.kind !== "glider") this.setEngine(false); } return; }
    if (this.apOn) return;
    this.standing = stopTimer(this.standing, { wheels: this.contacts.map(k => k.name), groundSpeed: this.groundSpeed(), dt: DT });
    if (this.standing >= AUTOLAND_STOP.HOLD) { this.standing = 0; this.park = true; inp.throttle = 0; this.on.parked?.(); }
  }
  // The wing of a Wingwright design is as strong as its structural analysis says: it breaks at that load, and above its
  // flutter speed the vibration tears it off within about two seconds. Bending follows the load like a damped spring
  // at the wing's lowest natural frequency (for display only).
  checkWing(c, w) {
    const a = aero(this.x, c, 0, this.env).diag, eas = a.V * Math.sqrt(a.rho / 1.225);
    this.load = this.env.lost ? 0 : a.qbar * AC.S * a.CL / AC.W;
    const [n, v] = this.bend, om = 2 * Math.PI * Math.min(w.hz, 12), dv = v + DT * (om * om * (this.load - n) - 0.16 * om * v); this.bend = [n + DT * dv, dv];
    if (this.env.lost) return;
    if (!this.contacts.length) { this.loadMax = Math.max(this.loadMax, this.load); this.loadMin = Math.min(this.loadMin, this.load); }
    this.shake = w.vf && eas > w.vf ? Math.min(1, Math.max(this.shake, 0.02) * Math.exp(DT * 2)) : Math.max(0, this.shake - DT);
    const up = this.load > w.breaks[0], down = this.load < w.breaks[1];
    if (!up && !down && this.shake < 1) return;
    this.loseWing(this.x[6] >= 0 ? 1 : -1, { flutter: this.shake >= 1, eas, what: up || down ? w.where[up ? 0 : 1] : "" });
  }
  loseWing(side, how) { this.env.lost = side; this.broken = { side, load: this.load, ...how }; this.apOn = this.fdOn = this.ap.on = false; this.on.broken?.(this.broken); }
  // Buildings, trees, parked cars and aircraft. An outer wing that hits one is torn off; anything closer to the fuselage ends the flight.
  checkObstacles() {
    if (this.lastAgl > 260) return; const x = this.x, near = this.obstacles.around(x[0], x[1], this.size); if (!near.length || -x[2] - this.size > this.obstacles.top) return;
    const C = dcm(x), at = ([a, b, c]) => [x[0] + C[0] * a + C[3] * b + C[6] * c, x[1] + C[1] * a + C[4] * b + C[7] * c, -x[2] - C[2] * a - C[5] * b - C[8] * c];
    const struck = (o, wing, where) => { this.struck = { o, at: where, wing }; if (wing && !this.env.lost && !this.contacts.length) this.loseWing(wing, { struck: o.what, flutter: false, eas: this.airspeed(), what: "" }); else this.crash(`You flew into a ${o.what}`, o.tree ? "tree" : "building"); };
    const u = [[C[0], C[1], -C[2]], [C[3], C[4], -C[5]], [C[6], C[7], -C[8]]];
    for (const { c, h, r, wing, wheel } of this.solid) { if (wing && this.env.lost === wing || wheel && this.gearUp) continue; const o = this.obstacles.strike({ p: at(c), u, h }, r); if (o) return struck(o, wing, at(c)); }
    for (const p of this.hull) { if (p[3] && this.env.lost === p[3]) continue; const o = this.obstacles.hit(...at(p)); if (o) return struck(o, p[3], at(p)); }      // trees, roofs and buildings with many corners
  }
  // the runway below, if any: course flown and distance right of the centreline
  track() {
    const l = this.strip.local(this.x[0], this.x[1]), dir = this.end === 0 ? 1 : -1;
    return l.s > -300 && l.s < this.strip.L + 300 && Math.abs(l.c) < this.strip.W ? { course: this.course(), c: l.c * dir } : null;
  }

  // Parking brake: anchors follow the braked wheels while they slide (or before first contact) and stay
  // put once the wheel is held. Set when autoland stops the aircraft; released by advancing the throttle.
  moveAnchors() {
    const env = this.env;
    if (!this.park) { env.anchors = null; return; }
    env.anchors = env.anchors || {};
    for (const k of this.contacts) if (k.name !== "nose" && (!env.anchors[k.name] || k.slip)) env.anchors[k.name] = [k.N, k.E];
    for (const n of Object.keys(env.anchors)) if (!this.contacts.some(k => k.name === n)) delete env.anchors[n];
  }
  // Tailwind on the ground: air from behind is outside the aerodynamic model (see aplogic.js).
  // Reported once per flight; while it lasts, autoland cannot (and does not) report a stop.
  checkTailwind() {
    const C = dcm(this.x), w = this.env.wind, uAir = this.x[3] - (C[0] * w[0] + C[1] * w[1] + C[2] * w[2]);
    this.reversedFor = reversedFlowTimer(this.reversedFor, { wheels: this.contacts.map(k => k.name), uAir, airspeed: this.airspeed(), dt: DT });
    if (this.reversedFor >= REVERSED_FLOW.HOLD && !this.reversedFlow) { this.reversedFlow = true; this.on.tailwind?.(); }
  }
  // Autoland completion (rule in aplogic.js: three wheels down and ground speed below 0.3 m/s for 2 s).
  checkStop() {
    if (!this.apOn || this.ap.lat !== "ROLLOUT" || this.autolandDone) { this.stopFor = 0; return; }
    this.stopFor = stopTimer(this.stopFor, { wheels: this.contacts.map(k => k.name), groundSpeed: this.groundSpeed(), dt: DT });
    if (this.stopFor < AUTOLAND_STOP.HOLD) return;
    const l = this.strip.local(this.x[0], this.x[1]);
    this.autolandDone = true; this.autolandResult = { t: this.t, onRunway: this.onRunway(l), s: l.s, c: l.c };
    this.apOn = this.fdOn = this.ap.on = false; this.park = true;                // hold the aircraft where it stopped
    this.on.stopped?.(this.autolandResult);
  }
  onRunway(l = this.strip.local(this.x[0], this.x[1])) { return l.s > 0 && l.s < this.strip.L && Math.abs(l.c) < this.strip.W / 2; }

  // Evaluated every fixed DT = 1/240 s physics step, so crash detection and touchdown grading do
  // not depend on the display refresh rate. The touchdown sink rate is the peak downward speed of
  // the wheel(s) that touched first, over the first 0.25 s of contact after more than 3 s airborne
  // (a nose wheel slamming down afterwards still counts for the crash limit, not for the grade).
  checkGround(c) {
    const C = dcm(this.x), x = this.x;
    const down = r => C[2] * r[0] + C[5] * r[1] + C[8] * r[2], N = r => x[0] + C[0] * r[0] + C[3] * r[1] + C[6] * r[2], E = r => x[1] + C[1] * r[0] + C[4] * r[1] + C[7] * r[2];
    const below = r => -(x[2] + down(r)) < this.ground(N(r), E(r)) - 0.02, end = (r, why) => this.water?.(N(r), E(r)) ? this.crash("You came down on water", "water") : this.crash(why);
    const hit = (this.gearUp ? TOUCH.belly : TOUCH.hard).find(below); if (hit) return end(hit, this.gearUp && !hit[3] ? "Belly landing: gear was up" : STRUCK[hit[3]]);
    const push = gearForces(x, c, this.env); this.skids = push.skids; const blow = push.skids.find(k => k.vUp < -TAIL_BLOW); if (blow) return this.crash(`${STRUCK[1]} at ${Math.round(-blow.vUp * 196.85)} ft/min`);
    // told once for each time the tail comes down, not for every little hop
    if (push.skids.length) { if (!this.scraping) this.on.scrape?.(); this.scraping = 3; } else this.scraping = Math.max(0, this.scraping - DT);
    const g = this.contacts = push.contacts; this.wheelTurn = push.M[2];
    if (g.length) {
      if (this.water?.(g[0].N, g[0].E)) return this.crash("You came down on water", "water");
      const vUp = Math.min(...g.map(k => k.vUp));
      if (vUp < -9) return this.crash(`You flew into the ground at ${Math.round(Math.hypot(...x.slice(3, 6)) / KT)} kt`); if (vUp < -3.6) return this.crash(`Hard landing: ${Math.round(-vUp * 196.85)} ft/min at touchdown (gear limit ~700)`);
      if (this.airborneFor > 3 && !this.td) this.td = { peak: 0, t: 0, wheels: g.map(k => k.name) };
      if (this.td) {
        for (const k of g) if (this.td.wheels.includes(k.name)) this.td.peak = Math.max(this.td.peak, -k.vUp);
        this.td.t += DT;
        if (this.td.t >= TD_WINDOW) this.touchdown();
      }
      this.airborneFor = 0;
    } else {
      if (this.td) this.touchdown();                             // bounced before the window closed
      this.airborneFor += DT;
    }
  }
  touchdown() {
    const aim = this.strip.aimPoint(this.end), l = this.strip.local(this.x[0], this.x[1]), dir = this.end === 0 ? 1 : -1;
    const t = { sink: Math.round(this.td.peak * 196.85), along: (l.s - aim.s) * dir, cross: l.c * dir, onRunway: this.onRunway(l) };
    this.td = null; this.landed = true; this.on.touchdown?.(t);
  }
  /** kind: what was hit. violent: the aircraft breaks up; otherwise it slides to a stop. */
  crash(why, kind = "ground") {
    this.crashed = true; if (this.apOn) { this.apOn = false; this.ap.on = false; }
    const C = dcm(this.x), v = [0, 1, 2].map(i => C[i] * this.x[3] + C[3 + i] * this.x[4] + C[6 + i] * this.x[5]), V = Math.hypot(...v);
    const [n, e] = this.x, h = (a, b) => this.known(n + a, e + b) ?? 0, into = v[2] + (v[0] * (h(8, 0) - h(-8, 0)) + v[1] * (h(0, 8) - h(0, -8))) / 16;      // speed into the ground, on a slope too
    const calm = (kind === "water" || !this.onRunway() ? 1.6 : 2) * this.vStall(1);      // a belly landing holds together, a dash along the ground does not
    this.on.crash?.(why, { kind, v, V, violent: V > 12 && (kind === "building" || kind === "tree" || into > (kind === "water" ? 5 : 7) || C[8] < 0.7 || V > calm) });
  }
}

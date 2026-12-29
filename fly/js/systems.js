// Optional game model. All rates and failure magnitudes are scenario assumptions.
// Kept outside the reference model so the original performance tests stay reproducible.
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const KT = 1852 / 3600;
export function systems(design, mass) {
  const glider = design?.kind === "glider", engines = glider ? 0 : design?.engines || 1;
  const capacity = glider ? 0 : mass * (design?.jet ? .145 : .083);
  return { enabled: false, engines, capacity, initial: 1, fuel: capacity, flow: 0, burn: 0,
    mass, massRatio: 1, cg: 0, ice: 0, winter: false, heat: false, wet: 0, grip: 1, side: 1,
    motor: 0, hydraulic: false, electric: false, gear: false, payload: 0, wake: 0, traffic: false,
    timed: 0, endurance: design?.jet ? 2.25 : 3.55 };
}

export function resetSystems(s) {
  Object.assign(s, { fuel: s.capacity * s.initial, flow: 0, burn: 0, ice: 0, wake: 0,
    motor: 0, hydraulic: false, electric: false, gear: false, timed: 0, payload: 0, heat: false,
    grip: 1, side: 1, massRatio: 1, cg: 0 });
}

// Share of the dry tyre grip left on a wet or snowy runway, for braking.
export const gripOn = s => 1 - .72 * s.wet * (s.winter ? 1 : .52);
// More ice than this and the autopilot hands over: the speed it holds was chosen for a clean wing.
export const ICE_LIMIT = .35;
const antiIce = s => s.heat && !s.electric;
export const iceAhead = s => !antiIce(s) && (s.ice > ICE_LIMIT / 2 || s.winter && s.wet > 0);

// Shared by the sky and the aircraft. The layer follows runway elevation,
// while the 20 m ground-clearance limit follows the terrain under the plane.
export function precipitationAt(strength, layerHeight) {
  const t = clamp((layerHeight - 1250) / 700, 0, 1);
  return strength * (1 - t*t*(3 - 2*t));
}

export function tickSystems(f, s, dt, height, layerHeight = height) {
  const dry = !s.enabled;
  if (dry) return;
  const powered = s.engines && s.motor !== 2 && f.running && s.fuel > 0;
  const available = s.motor ? 1 - 1/Math.max(1,s.engines) : 1;
  s.flow = powered ? s.capacity / s.endurance * (.12 + .88 * f.power) * available : 0;
  const used = Math.min(s.fuel, s.flow * dt / 3600);
  s.burn += used; s.fuel -= used;
  if (s.engines && (s.motor === 2 || !s.fuel)) { f.setEngine(false); s.flow = 0; }
  if (s.electric) { f.apOn = false; f.fdOn = false; f.ap.on = false; }
  // Reference mass includes full tanks. Positive CG is aft, expressed in chords.
  s.massRatio = 1 + (s.fuel - s.capacity + s.payload) / s.mass;
  s.cg = ((s.capacity - s.fuel) * .16 + .31 * s.payload) / (s.massRatio * s.mass);
  const localWet = s.winter && height > 20 ? precipitationAt(s.wet, layerHeight) : 0;
  s.ice = clamp(s.ice + dt * (antiIce(s) ? -.032 : localWet > 0 ? .009 * localWet : -.0017), 0, 1);
  const film = s.wet * (s.winter ? 1 : .52);
  s.grip = gripOn(s);
  s.side = 1 - film * .59;
  if (s.timed > 0) {
    s.timed = Math.max(0,s.timed - dt);
    if (s.timed === 0 && s.engines) s.motor = s.engines > 1 ? -1 : 2;
  }
}

// One local demonstrator flies a level racetrack. His trailing wake is strongest
// just below his path. World positions and dimensions are in metres.
export function trafficAt(strip, t) {
  const angle = t * .032, s = strip.L*.52 + 2180*Math.sin(angle), c = 1090*Math.cos(angle);
  const p = strip.point(s,c);
  return { ...p, h: strip.hA + 1020, angle, hdg: strip.hdg + Math.atan2(-1090*Math.sin(angle),2180*Math.cos(angle)) };
}
export function wakeAt(x, lead) {
  const n = x[0]-lead.N, e = x[1]-lead.E, a = lead.hdg;
  const along = -n*Math.cos(a)-e*Math.sin(a), cross = e*Math.cos(a)-n*Math.sin(a);
  if (along < 0 || along > 1100 || Math.abs(cross)>70) return 0;
  const up = -x[2] - lead.h + along*.045;
  return Math.exp(-((cross/29)**2) - (up/24)**2 - along/670) * Math.sin(cross*.094 + .27);
}

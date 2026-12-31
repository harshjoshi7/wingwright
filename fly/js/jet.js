// The CASA C-101EB as the simulator draws it: the aircraft and cockpit models of OpenC101 (AGPL-3.0, see aircraft/c101/).
// Every control in those files has a clip that holds its travel. Nothing plays by itself: the simulator sets the time of each clip.
import * as THREE from "three";
import { finishCabin } from "./finish.js";
import { load, shell, glow, clamp, to, wrap } from "./modelkit.js";

const DIR = "aircraft/c101/", D2R = Math.PI / 180, KT = 0.514444;
const NOSE = 6.45, CG_UP = -0.15, CUT = 1.35;      // m, in the model's axes: nose tip ahead of its origin, height of the centre of gravity, where a wing breaks

/** All clips of a file held still; returns the function that moves one of them to a time. */
function clips(file) {
  const mixer = new THREE.AnimationMixer(file.scene), act = {};
  for (const c of file.animations) { const a = act[c.name] = mixer.clipAction(c); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play(); a.paused = true; }
  return { set: (name, t) => { if (act[name] && Number.isFinite(t)) act[name].time = clamp(t, 0, act[name].getClip().duration); }, show: () => mixer.update(0) };
}

export async function buildJet(s) {
  const file = await load(DIR + "c101.glb"), move = clips(file), at = { gear: 1, flap: 0, brake: 0 }, x = s.geom.xNose - NOSE;
  const { root, cutWing } = shell(file.scene, [x, 0, CG_UP], [CUT, -3], { eye: [x + 3.08, 0, CG_UP - 0.447], tilt: [0.19, 0], tail: 6, back: 21 });
  root.userData.drive = ({ c, dt, gearUp, side }) => {
    at.gear = to(at.gear, gearUp ? 0 : 1, dt / 5); at.flap = c.flap || 0; at.brake = c.airbrake || 0;
    move.set("LandingGear", 3 * at.gear); move.set("Flaps", at.flap < 0.4 ? at.flap / 0.4 : 1 + (at.flap - 0.4) / 0.6 * 2); move.set("SpeedBrake", at.brake); move.set("TailplaneTrim", 2);
    // the simulator counts trailing edge down, roll to port and yaw to port as positive
    move.set("Elevator", 1 - c.de / (s.limits.de * D2R)); move.set("Ailerons", 1 - c.da / (s.limits.da * D2R)); move.set("Rudder", 1 - c.dr / (s.limits.dr * D2R)); move.show();
    cutWing(side);
  };
  return root;
}

/** The front cockpit with its instruments. The model is fetched a few seconds after the start, or at the first look inside. */
export function jetCabin(plane) {
  const group = new THREE.Group(), body = plane.children[0], front = plane.getObjectByName("PanelProxyFront"); body.add(group); let kit = null, asked = false, spool = 0.2;
  const fetchKit = () => {
    if (asked) return; asked = true;
    load(DIR + "cockpit.glb").then(f => { kit = clips(f); f.scene.traverse(o => { if (o.isMesh) { o.frustumCulled = false; glow(o.material); } }); finishCabin(f.scene); group.add(f.scene); }, e => console.warn("cockpit", e));
  };
  setTimeout(fetchKit, 3000);
  return {
    group, get ready() { return !!kit; },
    show(inside) { group.visible = inside; if (front) front.visible = !(inside && kit); },
    update(hud, s) {
      fetchKit();
      if (!kit) return;
      const deg = v => v / D2R, half = (v, m) => (v + m) / (2 * m), p = s.power;
      spool += (p - spool) * 0.2; const now = new Date(), sec = (now.getHours() % 12) * 3600 + now.getMinutes() * 60 + now.getSeconds();
      // share of each dial's range, in the order of the model's own list of inputs
      const dial = {
        BankDeg: half(deg(s.phi), 180), PitchDeg: half(deg(s.theta), 90), Slip: half(clamp(s.slip * 4, -1, 1), 1), IASkt: s.Veas / KT / 500, Mach: s.mach / 1.2, AltitudeFt: s.hMSL / 0.3048 / 50000, VSI: half(clamp(s.vs * 196.85, -6000, 6000), 6000),
        HeadingDeg: wrap(deg(s.psi)) / 360, CourseDeg: wrap(deg(s.course)) / 360, Bearing1: wrap(deg(s.bearing)) / 360, Bearing2: wrap(deg(s.bearing)) / 360, CDI: half(clamp(s.cdi, -1, 1), 1), Glideslope: half(clamp(s.gs, -1, 1), 1),
        FDpitch: s.fd ? half(clamp(deg(s.fd.theta - s.theta) / 10, -1, 1), 1) : 0.5, FDroll: s.fd ? half(clamp(deg(s.fd.phi - s.phi) / 30, -1, 1), 1) : 0.5, AoA: Number.isFinite(s.alpha) ? deg(s.alpha) / 40 : 0, LoadG: (s.nz + 5) / 15,
        N1: (28 + 72 * Math.sqrt(spool)) / 110, N2: (62 + 38 * Math.sqrt(spool)) / 110, ITT: (430 + 380 * spool) / 1000, OilPSI: (38 + 18 * spool) / 100, OilTemp: 0.6, FuelFlow: (230 + 1500 * spool) / 2000, FuelLb: 0.35, HydPSI: 0.67, TimeSec: sec / 43200,
        TrimDeg: 2 / 8.5, Gear: s.gearUp ? 0 : 1, FlapDeg: s.flap < 0.4 ? s.flap / 1.2 : 1 / 3 + (s.flap - 0.4) / 0.9, SpeedBrake: s.airbrake, MasterCaution: s.warning ? 1 : 0, MasterWarning: 0, FireLight: 0, DistanceNM: s.dme / 999,
        HeadingBug: wrap(deg(s.hdgBug ?? s.course)) / 360, BaroHPa: 0.6325, RadioMHz: 0.38, Throttle: s.throttle, StickX: half(s.stick[0], 1), StickY: half(s.stick[1], 1),
      };
      for (const [k, v] of Object.entries(dial)) kit.set(k, clamp(v, 0, 1)); kit.show();
    },
  };
}

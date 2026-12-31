// A design from the hangar, drawn with the hangar's own code (js/craft3d.js one folder up), so that it looks here as it does
// there: same shape, same paint. This file only turns it into the simulator's body axes (x forward, y right, z down, origin
// at the centre of gravity) and says which parts move, bend, break off or hide from the pilot.
import * as THREE from "three";
import { GEAR, LIMITS } from "./physics.js";
import { AIR } from "./sky.js";

const glow = new THREE.Color();

const STAMP = "?v=20261231a";                                  // as in index.html one folder up
const script = name => new Promise((done, fail) => {
  const s = document.createElement("script"); s.src = `../js/${name}.js${STAMP}`; s.async = false; s.onload = done; s.onerror = () => fail(new Error(`js/${name}.js did not load`)); document.head.append(s);
});
const lift = f => f * f * (1.5 - 0.5 * f);                     // how a wing bends: share of the tip's movement at a share f of the span

/** s: what setupDesign() returns. Its shape holds the design inputs by their names in the hangar. */
export async function buildCraft(s) {
  await Promise.all(["physics", "airfoil", "fuselage"].map(script));
  const { buildAircraft, cowling } = await import(`../../js/craft3d.js${STAMP}`);
  const a = s.shape, cr = 2 * a.area / (a.span * (1 + a.taper)), semi = a.span / 2;
  const c = buildAircraft(a, { model: { geom: { cr, ct: cr * a.taper }, wb: { to: { x: a.xCG } } } }, { liftMode: "off", halves: true, paint: a.paint });
  const root = new THREE.Group(), body = c.grp, { Lo, movers } = c, parts = {}; root.add(body);
  body.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)));
  body.position.set(a.xCG, 0, Lo.cgY);
  // several parts in a group with its own origin, without moving them
  const group = (list, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); body.add(g); for (const o of list) { g.add(o); o.position.sub(g.position); } return g; };

  // ------------------------------------------------------------------ wings
  parts.wings = [-1, 1].map(side => {
    const list = c.wings[side], ail = side > 0 ? movers.ailR : movers.ailL, bends = [];
    for (const o of list) {
      const strut = o !== ail && o.isMesh && o !== list[0]; if (strut) { o.updateMatrix(); o.geometry.applyMatrix4(o.matrix); o.position.set(0, 0, 0); o.quaternion.identity(); }
      const p = o.geometry.attributes.position, flat = p.array.slice(), x0 = o.position.x, inner = strut ? Math.min(...flat.filter((_, i) => i % 3 === 0).map(Math.abs)) : 0;
      bends.push({ p, flat, x0, y0: o.position.y, o, up: strut ? x => lift(0.47) * Math.max(0, Math.abs(x) - inner) / (0.47 * semi - inner) : x => lift(Math.min(1, Math.abs(x) / semi)) });
    }
    const g = group(list, side * 0.45 * semi, Lo.wingY, a.xWing), base = new Map(bends.map(b => [b.o, b.o.position.y])); let now = 0;
    return { side, group: g, semi, bend(tip) {
      if (Math.abs(tip - now) < 0.003) return; now = tip;
      for (const { p, flat, x0, o, up } of bends) {
        const at = o === ail ? up(x0) : 0; if (o === ail) o.position.y = base.get(o) + tip * at;
        for (let i = 0; i < flat.length; i += 3) p.array[i + 1] = flat[i + 1] + tip * (up(flat[i] + x0) - at); p.needsUpdate = true;
      }
    } };
  });

  // ------------------------------------------------------------------ propeller, wheels
  const [, , , disc] = c.prop.children; parts.prop = c.prop; parts.disc = disc;
  // each wheel stands on its contact point of the flight model
  const spots = [[0, Lo.wheels.nose], [-Lo.wheels.track, Lo.wheels.main], [Lo.wheels.track, Lo.wheels.main]];
  parts.legs = c.legs.map((list, i) => { const [x, z] = spots[i], g = group(list, x, 0, z), r = s.gear[i].r; g.position.set(r[1], Lo.cgY - r[2] - Lo.groundY, a.xCG - r[0]); g.userData.rest = g.position.y; return g; });
  parts.gear = new THREE.Group(); body.add(parts.gear); parts.legs.forEach(l => parts.gear.add(l));

  root.userData.stop = () => { c.prop.userData.spin(0, 0); };      // the engine stands still at once: a crash
  /** Controls [rad], engine power 0 to 1, wheels on the ground. */
  parts.move = (ctrl, throttle, dt, contacts, gearUp, turning) => {
    movers.elevL.userData.turn(ctrl.de); movers.elevR.userData.turn(ctrl.de);     // positive: trailing edge down
    movers.ailR.userData.turn(ctrl.da); movers.ailL.userData.turn(-ctrl.da);      // positive: right one down
    movers.rud.userData.turn(ctrl.dr);                                            // positive: trailing edge left
    const rpm = 600 * turning + 2100 * throttle; c.prop.userData.spin(-rpm / 60 * 2 * Math.PI * dt, Math.max(0, Math.min(1, (rpm - 150) / 400))); const S = AIR.uSunCol.value, top = Math.max(S.r, S.g, S.b); disc.material.color.setRGB(1, 1, 1); if (top > 0) disc.material.color.lerp(glow.copy(S).multiplyScalar(1 / top), 0.6); disc.material.color.multiplyScalar(0.12 + 0.88 * AIR.uDay.value);
    parts.gear.visible = !gearUp;
    parts.legs.forEach((l, i) => { const k = contacts?.find(q => q.name === s.gear[i].name); l.position.y = l.userData.rest + (k ? Math.min(k.pen, 0.3) : 0); });
    parts.legs[0].rotation.y = ctrl.dr / (LIMITS.dr * Math.PI / 180) * GEAR.steer_max;              // same law as gearForces in physics.js
  };

  // ------------------------------------------------------------------ what the pilot sees and does not see
  const S = Lo.shape, zEye = S.at(2.35);
  parts.hull = [...c.zone.hull, ...c.zone.trim]; parts.canopy = new THREE.Group(); parts.dash = new THREE.Group();
  parts.cowl = new THREE.Mesh(cowling(Lo), c.zone.hull[0].material); parts.cowl.visible = false; body.add(parts.cowl);
  parts.eye = [a.xCG - zEye, -0.22 * a.fusWidth, Lo.cgY - (S.topZ(zEye) - 0.31)]; parts.nose = zEye - S.at(1.4); parts.cabin = [0.22 * a.fusWidth, Math.max(0.48, 0.52 * a.fusWidth)];

  // in the hangar the paint reflects the hall, here the sky; bare metal needs it most
  const paints = new Set(); body.traverse(o => { if (o.material?.isMeshStandardMaterial) paints.add(o.material); });
  parts.reflect = texture => paints.forEach(m => { if (!m.envMap) m.needsUpdate = true; m.envMap = texture; m.envMapIntensity = m.userData.paint && m.metalness < 0.3 ? 0.25 : 0.7; });
  root.userData.parts = parts; return root;
}

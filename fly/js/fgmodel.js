// Ready aircraft drawn from FlightGear models (GPL, each in its own folder under aircraft/), converted by tools/flightgear.py.
// What moves in them (surfaces, wheels, needles, drums) is a node with its rule: which of the simulator's values it follows,
// by which table, about which axis. Everything here is in the model's axes: x aft, y up, z to port, in metres.
import { propBlur, YELLOW } from "../../js/propblur.js?v=20270101c";
import * as THREE from "three";
import { load, shell, glow, clamp, to, wrap } from "./modelkit.js";
import { displays } from "./screens.js";
import { finishCabin } from "./finish.js";
import { OUTSIDE } from "./touch.js";

const D2R = Math.PI / 180, KT = 0.514444;
const table = (t, x) => { let i = 1; const n = t.length; if (x <= t[0][0]) return t[0][1]; while (i < n && x > t[i][0]) i++; if (i === n) return t[n - 1][1]; const [a, b] = t[i - 1], [c, d] = t[i]; return c === a ? d : b + (d - b) * (x - a) / (c - a); };
const drum = (v, s, c) => { let k = 0; if (c > 0) { const r = s - Math.abs(v) % s; if (r < c) k = (c - r) / c * s; } return (v > 0 ? Math.floor(v / s) : Math.ceil(v / s)) * s + k; };

const OPS = {
  lin: (a, e) => a[0] * e.f + e.o, clip: (a, e) => Math.max(e.lo ?? -Infinity, Math.min(e.hi ?? Infinity, a[0])), tab: (a, e) => table(e.tab, a[0]), step: (a, e) => drum(a[0], e.s, e.c),
  sum: a => a.reduce((p, q) => p + q, 0), product: a => a.reduce((p, q) => p * q, 1), difference: a => a.slice(1).reduce((p, q) => p - q, a[0]), dif: a => a.slice(1).reduce((p, q) => p - q, a[0]), div: a => a[1] ? a[0] / a[1] : 0, mod: a => a[1] ? a[0] % a[1] : 0, abs: a => Math.abs(a[0]), min: a => Math.min(...a), max: a => Math.max(...a),
  deg2rad: a => a[0] * D2R, rad2deg: a => a[0] / D2R, sin: a => Math.sin(a[0]), cos: a => Math.cos(a[0]), sqr: a => a[0] * a[0], sqrt: a => Math.sqrt(Math.max(0, a[0])), floor: a => Math.floor(a[0]), atan2: a => Math.atan2(a[0], a[1]),
  ne0: a => a[0] !== 0, not: a => !a[0], and: a => a.every(Boolean), or: a => a.some(Boolean), eq: a => Math.abs(a[0] - a[1]) < 1e-9, ne: a => Math.abs(a[0] - a[1]) >= 1e-9, lt: a => a[0] < a[1], gt: a => a[0] > a[1], le: a => a[0] <= a[1], ge: a => a[0] >= a[1],
};
/** A rule as a function of the simulator's values. */
function rule(e) {
  if (typeof e !== "object") return () => e;
  if (e.v !== undefined) { const { v, f = 1, o = 0 } = e; return s => (s[v] ?? 0) * f + o; }
  const a = e.a.map(rule), op = OPS[e.op]; if (!op) { console.warn("rule", e.op); return () => 0; }
  return s => op(a.map(q => q(s)), e);
}

/** Brings a loaded file to life. set(values, seconds) moves everything; view(inside) shows what belongs to that view. */
export function rig(scene) {
  const moves = [], views = [], mats = new Map(), M = new THREE.Matrix4(), axis = new THREE.Vector3(), c = new THREE.Vector3();
  scene.traverse(o => {
    const r = o.userData.r;
    if (r) {
      if (r.t === "in") { views.push([o, r.g]); return; }
      o.matrixAutoUpdate = false;
      if (r.t === "vis") {
        const q = rule(r.c), hub = o.parent?.userData.r;
        const side = hub?.t === "spin" ? -Math.sign(hub.c[2]) : 0;
        moves.push(s => { o.visible = !!q(side && s.motor === side ? { ...s, n1: 12, n2: 9 } : s); });
      }
      else if (r.t === "rot" || r.t === "spin") {
        const q = rule(r.p), a = new THREE.Vector3(...r.a), p = new THREE.Vector3(...r.c); let turn = 0, last = NaN;
        moves.push((s, dt) => { let d = q(s); if (r.t === "spin") {
          // In these model files positive Z is port. A failed fan windmills.
          if (s.motor && -Math.sign(p.z) === s.motor) d *= .16;
          d = turn = (turn + d * 6 * dt) % 360;
        } if (d === last || !Number.isFinite(d)) return; last = d; M.makeRotationAxis(axis.copy(a), d * D2R); c.copy(p).applyMatrix4(M); o.matrix.copy(M).setPosition(p.x - c.x, p.y - c.y, p.z - c.z); o.matrixWorldNeedsUpdate = true; });
      } else if (r.t === "mov") { const q = rule(r.p), a = r.a; let last = NaN; moves.push(s => { const d = q(s); if (d === last || !Number.isFinite(d)) return; last = d; o.matrix.makeTranslation(a[0] * d, a[1] * d, a[2] * d); o.matrixWorldNeedsUpdate = true; }); }
      else if (r.t === "size") { const q = r.p.map(rule), p = r.c; moves.push(s => { const [x, z, y] = q.map(k => k(s)); o.matrix.makeScale(x, y, z).setPosition(p[0] * (1 - x), p[1] * (1 - y), p[2] * (1 - z)); o.matrixWorldNeedsUpdate = true; }); }
    }
    if (o.isMesh && !mats.has(o.material)) {
      const m = o.material, x = m.userData; mats.set(m, 1);
      if (x.uv && m.map) {
        const t = m.map = m.map.clone(), q = x.uv.map(u => ({ ...u, f: rule(u.p) })); t.needsUpdate = true;
        moves.push(s => { let X = 0, Y = 0; for (const u of q) { const d = u.f(s); if (u.k === "uv") { X += u.a[0] * d; Y += u.a[1] * d; } else { t.center.set(u.a[0], u.a[1]); t.rotation = d * D2R * u.a[2]; } } t.offset.set(X, Y); });
      }
    }
  });
  return { set: (s, dt = 0) => { for (const f of moves) f(s, dt); }, view: inside => { for (const [o, g] of views) o.visible = (g === "in") === inside; }, mats: [...mats.keys()] };
}

/** What the needles and levers follow, from the simulator's own state. now: what drive() keeps up to date for the outside. */
function readings(s, now, look) {
  const d = v => v / D2R, t = new Date(), day = t.getHours() * 3600 + t.getMinutes() * 60 + t.getSeconds(), feet = s.hMSL / 0.3048;
  return {
    ...now, ias: s.Veas / KT, tas: s.V / KT, mach: s.mach, alt: feet, vs: s.vs * 196.85, agl: Number.isFinite(s.agl) ? s.agl / 0.3048 : 5000, g: s.nz, pitch: d(s.theta), roll: d(s.phi), hdg: wrap(d(s.psi)), alpha: Number.isFinite(s.alpha) ? d(s.alpha) : 0,
    turn: clamp(d(s.turnRate || 0) / 3, -2, 2), slip: clamp(-s.slip * 4, -1, 1), course: wrap(d(s.course)), bug: wrap(d(s.hdgBug ?? s.course)), brg: wrap(d(s.bearing - s.psi)), cdi: clamp(s.cdi, -1, 1), gs: clamp(s.gs, -1, 1), dme: s.dme, gspd: s.V / KT,
    throttle: s.throttle, stickX: s.stick[0], stickY: -s.stick[1], pedal: s.pedal || 0, trim: d(s.trim) / 25, brake: s.brake, park: s.park ? 1 : 0, flapLever: s.flap, gearLever: s.gearUp ? 0 : 1,
    mp: 13 + ((look.mp || 29) - 13) * s.power * Math.max(0.35, Math.exp(-feet / (look.mp ? 60000 : 27000))), boost: -6 + 15 * s.power, power: s.power, fma: s.fma, fd: s.fd, apOn: s.fma?.ap, selSpd: s.selSpd, selAlt: s.selAlt, warning: s.warning, vmax: s.speedBugs?.[1]?.[0] ?? Infinity, vstall: s.speedBugs?.[0]?.[0] ?? 0, drift: Number.isFinite(s.beta) ? -d(s.beta) : 0, hour: t.getHours() % 12 + t.getMinutes() / 60, min: t.getMinutes() + t.getSeconds() / 60, sec: t.getSeconds(), daysec: day,
  };
}

// the blades of each model: widest chord over the radius, colour ahead and behind, painted ends
const BLADES = {
  c172p: { front: 0x24262a }, dr400: { front: 0x8d9299 }, dhc6: { wide: 0.18, front: 0x2b2d31 }, cub: { front: 0xb98a5a, back: 0x6a4a2c, bands: [[0.68, 0x2b48a0], [0.84, 0xc01a22]] },
  spitfire: { wide: 0.2, front: 0x202226, bands: YELLOW }, p51d: { wide: 0.2, front: 0x202226, bands: YELLOW },
};
/** A propeller that turns too fast to see (js/propblur.js one folder up), in the colours of the standing one. */
function blur([x, y, z, R, blades], root, id) {
  const m = propBlur(R, { blades, bands: [], ...BLADES[id] }); m.rotation.y = -Math.PI / 2; m.position.set(x, y, z); root.add(m);
  // the blades of the file, which would go on turning as sharp as they stand, and the flat grey disc that some files show instead: away while this one is drawn
  root.updateWorldMatrix(true, true); const mid = m.getWorldPosition(new THREE.Vector3()), box = new THREE.Box3(), size = new THREE.Vector3(), own = [];
  root.traverse(o => { if (o === m || !o.isMesh || o.userData.blur) return; box.setFromObject(o).getSize(size); if (box.distanceToPoint(mid) < 0.3 * R && Math.max(size.y, size.z) > 1.4 * R && size.x < 0.6 * R && Math.max(size.y, size.z) < 2.6 * R) { o.userData.disc = o.material.transparent; own.push(o); } });
  const lay = m.quaternion.clone(), axis = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), fast = blades > 2 ? 1400 : 2000;
  return (rpm, dt, within) => { const seen = Math.max(0, Math.min(1, (rpm - 120) / 160)); for (const o of own) o.visible = !o.userData.disc && seen < 1; const turn = m.userData.run(rpm / 60 * 2 * Math.PI * Math.min(dt, 1 / 40), seen, Math.min(1, rpm / fast), within ? 0.6 : 0.25); m.quaternion.copy(lay).multiply(q.setFromAxisAngle(axis, turn)); };
}

/** Windscreen of a file that has holes there: without it one looks through the empty nose at the country behind. Dark glass, slightly domed so that the sky in it changes from edge to edge, for the look from outside only. list: corners of the openings on one side. */
function panes(list) {
  const at = [], out = [], n = new THREE.Vector3(), e = new THREE.Vector3();
  for (const one of list) for (const side of [1, -1]) {
    const p = one.map(([x, y, z]) => new THREE.Vector3(x, y, side * z)), mid = p.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(p.length); n.set(0, 0, 0);
    p.forEach((v, i) => n.add(e.crossVectors(v, p[(i + 1) % p.length]))); n.normalize(); if (n.dot(e.set(-1, 1, side)) < 0) { n.negate(); p.reverse(); }
    p.forEach((v, i) => { for (const q of [mid, v, p[(i + 1) % p.length]]) { at.push(...q); out.push(...e.copy(q).sub(mid).multiplyScalar(0.45).add(n).normalize()); } });
  }
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(at, 3)).setAttribute("normal", new THREE.Float32BufferAttribute(out, 3));
  const m = new THREE.MeshStandardMaterial({ name: "pane", color: 0x0a0d11, roughness: 0.16 }); m.userData.pane = true; return new THREE.Mesh(g, m);
}

/** The aircraft from outside. look (tools/ready.js): where the centre of gravity, the pilot's eye and the wing break are in the file, propeller speeds. */
export async function buildModel(s) {
  const L = s.look, [cx, cy] = L.cg, dir = `aircraft/${s.model}/`, file = await load(`${dir}${s.model}.glb`), move = rig(file.scene), lim = s.limits, screen = L.panes && panes(L.panes); if (screen) file.scene.add(screen);
  const { root, cutWing } = shell(file.scene, [cx, 0, cy], [L.cut[0], cx - L.cut[1]], { eye: [cx - L.eye[0], -L.eye[2], cy - L.eye[1]], tilt: [-L.eye[3] * D2R, 0], tail: L.cut[1] + 1.5 - cx, back: L.back });
  const now = { gear: 1, n1: 25, rpm: 0, blades: 1 }; let seen = null;
  const tinted = move.mats.filter(m => m.transparent && !m.map && m.opacity < 0.7).map(m => [m, m.opacity]);                     // eyes get used to a tinted canopy, a picture does not
  root.userData.model = { dir, now, look: L, rig: move, inside: v => { if (v !== seen) { seen = v; move.view(v); if (screen) screen.visible = !v; for (const [m, o] of tinted) m.opacity = v ? o * 0.25 : o; } } }; root.userData.model.inside(false); const discs = (L.props || []).map(p => blur(p, root.children[0], s.model));
  const stroke = OUTSIDE[s.model].stroke, GIVE = 0.06;             // the wheels of these files hang free by what the struts give at rest (tools/ready.js): only more than that presses them in
  root.userData.drive = ({ c, dt, gearUp, side, motor = 0, power = 0, turning = 1, contacts = [], alpha = 0 }) => {
    const wheels = contacts.filter(k => k.name !== "nose"); now.gear = to(now.gear, gearUp ? 0 : 1, dt / 6); now.flap = c.flap || 0; now.brk = c.airbrake || 0; now.burn = Math.max(0, (power - 0.61) / 0.39);
    now.ail = -c.da / (lim.da * D2R); now.elev = c.de / (lim.de * D2R); now.rud = -c.dr / (lim.dr * D2R); now.stickX = now.ail; now.stickY = now.elev; now.pedal = now.rud; now.steer = (c.steer || 0) / D2R; now.squat = stroke && wheels.length ? clamp((wheels.reduce((s, k) => s + k.pen, 0) / wheels.length - GIVE) / stroke, 0, 1) : 0; now.alpha = alpha / D2R;
    now.rpm = L.rpm ? L.rpm[0] * turning + (L.rpm[1] - L.rpm[0]) * Math.sqrt(Math.max(0, power)) : 0; now.n1 = 24 * turning + 72 * Math.sqrt(Math.max(0, power)); now.n2 = 60 * turning + 40 * Math.sqrt(Math.max(0, power));
    now.motor = motor;
    move.set(now, dt); cutWing(side);
    discs.forEach((f,i) => f(motor && -Math.sign(L.props[i][2]) === motor ? now.rpm*.32 : now.rpm,dt,root.userData.within));
  };
  root.userData.stop = () => { now.rpm = now.n1 = now.n2 = now.burn = 0; move.set(now, 0); for (const f of discs) f(0, 0); };      // the engines stand still at once: a crash
  root.userData.drive({ c: { de: 0, da: 0, dr: 0 }, dt: 0, side: 0 });
  return root;
}

/** The cabin with its instruments, fetched a few seconds after the start or at the first look inside. Where the windows show it, it is there from outside too. */
export function modelCabin(plane) {
  const group = new THREE.Group(), { dir, now, look, inside } = plane.userData.model; plane.children[0].add(group); let kit = null, glass = null, asked = false, seen = null;
  const fetchKit = () => {
    if (asked) return; asked = true;
    load(dir + "cockpit.glb").then(f => { kit = rig(f.scene); glass = displays(kit.mats, look.eye); kit.mats.forEach(m => { if (!m.userData.screen) glow(m, 0.3); }); seen = null; finishCabin(f.scene); group.add(f.scene); }, e => console.warn("cockpit", e));
  };
  setTimeout(fetchKit, 3000);
  return {
    group, get ready() { return !!kit; },
    show(v) { if (v) fetchKit(); inside(v && !!kit); group.visible = v || !look.closed; if (kit && v !== seen) { seen = v; kit.view(v); } },
    update(hud, s) { fetchKit(); if (!kit) return; const r = readings(s, now, look); kit.set(r, 1 / 30); glass(r); },
  };
}

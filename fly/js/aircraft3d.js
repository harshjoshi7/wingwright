// Low-poly Navion built in body axes (x forward, y right, z down, origin at the CG), so the
// physics attitude matrix can be applied directly. Dimensions approximate the real aircraft:
// span 10.18 m, length 8.4 m, tailplane span 4.0 m.
import { propBlur } from "../../js/propblur.js?v=20261231a";
import { AIR } from "./sky.js";
import * as THREE from "three";
import { GEAR, LIMITS } from "./physics.js";

const PAINT = new THREE.MeshStandardMaterial({ color: 0xeeeae0, metalness: 0.35, roughness: 0.45 });
const TRIM = new THREE.MeshStandardMaterial({ color: 0x1d4f91, metalness: 0.3, roughness: 0.5 });
const RED = new THREE.MeshStandardMaterial({ color: 0xb3261e, metalness: 0.3, roughness: 0.5 });
const DARK = new THREE.MeshStandardMaterial({ color: 0x222428, metalness: 0.4, roughness: 0.6 });
const GLASS = new THREE.MeshStandardMaterial({ color: 0x9fb8c8, metalness: 0.9, roughness: 0.08, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
const TYRE = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });

function airfoilPanel(span, cRoot, cTip, tRoot, tTip, sweepLE = 0, bays = 1) {
  // wing panel along +y from y=0 to y=span; chord along -x from the leading edge at x=0
  const shape = (c, t) => {
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const xc = 1 - Math.cos(Math.PI * i / 16) * 0.5 - 0.5;   // 0..1
      const yt = 5 * t * (0.2969 * Math.sqrt(xc) - 0.126 * xc - 0.3516 * xc ** 2 + 0.2843 * xc ** 3 - 0.1015 * xc ** 4);
      pts.push([xc * c, yt * c]);
    }
    return pts;
  };
  const r = shape(cRoot, tRoot), tp = shape(cTip, tTip), pos = [], idx = [];
  const ring = (pts, y, dx) => {
    const out = [];
    for (const [x, z] of pts) out.push([-x - dx, y, -z]);           // upper surface (z up = -z body)
    for (let i = pts.length - 2; i > 0; i--) out.push([-pts[i][0] - dx, y, pts[i][1]]);
    return out;
  };
  const R = ring(r, 0, 0), T = ring(tp, span, sweepLE), n = R.length;
  for (let k = 0; k <= bays; k++) R.forEach((p, i) => p.forEach((v, c) => pos.push(v + (T[i][c] - v) * k / bays)));
  for (let k = 0; k < bays; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = k * n; idx.push(a + i, a + j, a + n + i, a + j, a + n + j, a + n + i); }   // outward normals
  for (let i = 1; i < n - 1; i++) { idx.push(0, i, i + 1); const a = bays * n; idx.push(a, a + i + 1, a + i); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// The part of the fuselage the pilot sees over the panel: ahead of station x only, shown from inside the cabin.
function cowlOf(prof, x) {
  const k = prof.findIndex(p => p[1] <= x), cut = k < 1 ? prof.slice(0, 2) : prof.slice(0, k), a = prof[Math.max(1, k) - 1], b = prof[Math.max(1, k)], t = (a[1] - x) / (a[1] - b[1]);
  if (k > 0) cut.push([a[0] + (b[0] - a[0]) * t, x]);
  const g = new THREE.LatheGeometry(cut.reverse().map(([r, at]) => new THREE.Vector2(r, at)), 48); g.rotateZ(-Math.PI / 2);
  const m = new THREE.Mesh(g, PAINT); m.scale.set(1, 1, 1.12); m.visible = false; return m;
}

export function buildNavion() {
  const root = new THREE.Group();
  const parts = {};
  // fuselage: lathe about the x axis
  const prof = [[0, 3.75], [0.28, 3.6], [0.48, 3.2], [0.58, 2.4], [0.66, 1.4], [0.68, 0.4], [0.62, -0.8], [0.48, -2.3], [0.3, -3.8], [0.16, -4.75], [0, -4.85]];
  const lathe = new THREE.LatheGeometry(prof.slice().reverse().map(([r, x]) => new THREE.Vector2(r, x)), 28);   // ascending axis -> outward faces
  lathe.rotateZ(-Math.PI / 2);                               // lathe axis y -> x
  const fus = new THREE.Mesh(lathe, PAINT); fus.scale.set(1, 1, 1.12); root.add(fus); parts.hull = [fus]; parts.cowl = cowlOf(prof.map(([r, x]) => [r, x]), 1.6); root.add(parts.cowl);
  // side stripes: a band of the same profile, 12 mm proud of the skin
  const band = prof.filter(([, x]) => x < 3 && x > -4).reverse().map(([r, x]) => new THREE.Vector2(r + 0.012, x));
  for (const a of [0.43, 1.43]) { const g = new THREE.LatheGeometry(band, 8, Math.PI * a, Math.PI * 0.14); g.rotateZ(-Math.PI / 2); const m = new THREE.Mesh(g, TRIM); m.scale.set(1, 1, 1.12); root.add(m); parts.hull.push(m); }
  // canopy: a closed hood over both rows of seats, with its frames and the people inside
  const hood = [[1.62, 0.02, 0.36], [1.5, 0.16, 0.45], [1.2, 0.4, 0.55], [0.85, 0.53, 0.585], [0.4, 0.575, 0.59], [-0.2, 0.55, 0.57], [-0.75, 0.43, 0.5], [-1.2, 0.25, 0.4], [-1.6, 0.02, 0.28]], BASE = -0.52, N = 24;
  const hoop = ([x, h, w], o = 0) => Array.from({ length: N + 1 }, (_, i) => { const a = Math.PI * i / N, c = Math.cos(a); return [x, -(w + o) * Math.sign(c) * Math.abs(c) ** 0.75, BASE - (h + o) * Math.sin(a) ** 0.85]; });
  const fine = []; for (let i = 0; i < hood.length - 1; i++) for (let k = 0; k < 4; k++) fine.push(hood[i].map((v, n) => v + (hood[i + 1][n] - v) * k / 4)); fine.push(hood[hood.length - 1]);
  const cg = new THREE.BufferGeometry(), ci = []; cg.setAttribute("position", new THREE.Float32BufferAttribute(fine.flatMap(q => hoop(q)).flat(), 3));
  for (let i = 0; i < fine.length - 1; i++) for (let k = 0; k < N; k++) { const a = i * (N + 1) + k, b = a + N + 1; ci.push(a, b, a + 1, a + 1, b, b + 1); } cg.setIndex(ci); cg.computeVertexNormals();
  const canopy = new THREE.Group(); root.add(canopy); parts.canopy = canopy; canopy.add(new THREE.Mesh(cg, GLASS));
  const rod = (pts, r) => canopy.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => new THREE.Vector3(...q))), 48, r, 8), PAINT));
  for (const x of [1.02, 0.1, -0.95]) { const k = hood.findIndex(q => q[0] <= x), t = (hood[k - 1][0] - x) / (hood[k - 1][0] - hood[k][0]); rod(hoop(hood[k].map((v, n) => hood[k - 1][n] + (v - hood[k - 1][n]) * t), 0.004), 0.022); }
  rod(hood.map(([x, h]) => [x, 0, BASE - h - 0.004]), 0.016); for (const q of [1, -1]) rod(hood.map(([x, , w]) => [x, q * w, BASE]), 0.024);
  const cloth = new THREE.MeshStandardMaterial({ color: 0x6b3b22, roughness: 0.8 }), skin = new THREE.MeshStandardMaterial({ color: 0xc99a78, roughness: 0.8 }), shirt = new THREE.MeshStandardMaterial({ color: 0x31465e, roughness: 0.9 });
  for (const [x, y] of [[0.32, -0.27], [0.32, 0.27], [-0.62, -0.24], [-0.62, 0.24]]) { const seat = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.5), cloth); seat.position.set(x, y, -0.55); seat.rotation.y = 0.15; canopy.add(seat); }
  for (const y of [-0.27]) { const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 20, 14), skin), body = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.24, 4, 14), shirt); head.position.set(0.52, y, -0.88); body.rotation.x = Math.PI / 2; body.position.set(0.5, y, -0.56); canopy.add(head, body); }
  parts.eye = [0.55, -0.25, -0.93]; parts.cabin = [0.25, 0.6];
  // cowling and spinner
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.45, 20), RED); spinner.rotation.z = -Math.PI / 2; spinner.position.x = 3.95; root.add(spinner);
  const prop = new THREE.Group(); prop.position.x = 3.8;
  for (const s of [1, -1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 1.05), DARK); b.position.z = s * 0.55; b.rotation.y = s * 0.25; prop.add(b); }
  const disc = propBlur(1.1, { tips: false });
  disc.rotation.y = Math.PI / 2; prop.add(disc); root.add(prop);
  parts.prop = prop; parts.disc = disc; root.userData.stop = () => { disc.visible = false; prop.children.forEach(o => { if (o !== disc) o.visible = true; }); };      // the engine stands still at once: a crash
  // wings: low wing, 7.5 deg dihedral, 1.6 deg incidence ignored (body axis = reference axis)
  const dih = 7.5 * Math.PI / 180, semi = 5.09 - 0.6;
  for (const side of [1, -1]) {
    const w = new THREE.Group(); w.position.set(0.85, side * 0.6, 0.38);
    w.rotation.x = -side * dih;
    const panel = new THREE.Mesh(airfoilPanel(semi, 2.05, 1.3, 0.15, 0.12, 0.25), PAINT);
    if (side < 0) panel.scale.y = -1;
    w.add(panel);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 0.14), RED); tip.position.set(-0.75, side * semi, 0); w.add(tip);
    // aileron: outer 45 % of the semi-span, rear 25 % chord, hinged at its leading edge
    const ail = new THREE.Group(); ail.position.set(-1.05, side * semi * 0.78, 0.0);
    const ag = new THREE.Mesh(new THREE.BoxGeometry(0.38, semi * 0.42, 0.05), PAINT); ag.position.x = -0.19; ail.add(ag);
    w.add(ail); parts[side > 0 ? "ailR" : "ailL"] = ail;
    root.add(w);
  }
  // tailplane and elevator
  const ht = new THREE.Group(); ht.position.set(-4.0, 0, -0.05);
  for (const side of [1, -1]) { const p = new THREE.Mesh(airfoilPanel(2.0, 0.85, 0.6, 0.1, 0.1, 0.15), PAINT); if (side < 0) p.scale.y = -1; ht.add(p); }
  const elev = new THREE.Group(); elev.position.set(-0.7, 0, 0);
  const eg = new THREE.Mesh(new THREE.BoxGeometry(0.36, 3.9, 0.04), PAINT); eg.position.x = -0.18; elev.add(eg);
  ht.add(elev); root.add(ht); parts.elev = elev;
  // fin and rudder (fin points up = -z)
  const fin = new THREE.Mesh(airfoilPanel(1.45, 1.25, 0.7, 0.1, 0.1, 0.55), PAINT);
  fin.rotation.x = -Math.PI / 2; fin.position.set(-3.75, 0, -0.35); root.add(fin);
  const rud = new THREE.Group(); rud.position.set(-4.95, 0, -0.35);
  const rg = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 1.5), RED); rg.position.set(-0.21, 0, -0.75); rud.add(rg);
  root.add(rud); parts.rud = rud;
  // landing gear (tricycle); wheel contact points match physics GEAR
  const gear = new THREE.Group();
  const leg = (x, y) => {
    const g = new THREE.Group(); g.position.set(x, y, 0.35);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), DARK); strut.rotation.x = Math.PI / 2; strut.position.z = 0.27; g.add(strut);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.14, 18), TYRE); wheel.position.z = 0.55; g.add(wheel);
    gear.add(g); return g;
  };
  parts.legs = [leg(1.9, 0), leg(-0.35, -1.3), leg(-0.35, 1.3)];
  root.add(gear); parts.gear = gear;
  // instrument panel seen through the canopy from outside; the pilot sees the cabin in cockpit.js
  const dash = new THREE.Group(); root.add(dash); parts.dash = dash;
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x555b64, roughness: 0.8, emissive: 0x24282e });
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.98, 0.42), panelMat); panel.position.set(1.2, 0, -0.54); dash.add(panel);
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
  root.userData.parts = parts;
  return root;
}

// A Wingwright design drawn from its own dimensions (design.js setup). Same axes and moving parts as
// buildNavion; body shape and gear legs are generic, sized to the design's fuselage and wheel positions.
export function buildDesign(s) {
  const root = new THREE.Group(), parts = {}, g = s.geom, rx = g.w / 2, [ailIn, ailOut, ailC, elevC, rudC] = g.surf || [0.54, 0.95, 0.26, 0.4, 0.4];
  const mesh = (geo, mat, parent = root) => { const m = new THREE.Mesh(geo, mat); parent.add(m); return m; };
  const at = f => g.xNose - f * g.L;                                // body x at a fraction of the length
  // fuselage: a high-wing cabin carries the wing on its roof; a low-wing one has a bubble canopy
  const prof = [[0.045, 0.26], [0.06, 0.55], [0.12, 0.8], [0.22, 0.97], [0.33, 1], [0.45, 0.93], [0.6, 0.62], [0.78, 0.4], [0.93, 0.25], [0.995, 0.12], [1, 0]];
  const lathe = new THREE.LatheGeometry([[0.045, 0], ...prof].reverse().map(([f, r]) => new THREE.Vector2(r * rx, at(f))), 28);
  lathe.rotateZ(-Math.PI / 2);
  const fus = mesh(lathe, PAINT); fus.scale.set(1, 1, 1.12); parts.hull = [fus]; parts.cowl = cowlOf([[0.045, 0], ...prof].map(([f, r]) => [r * rx, at(f)]), at(0.3) + 1.0); root.add(parts.cowl);
  const cab = mesh(new THREE.SphereGeometry(1, 28, 14), GLASS);
  cab.scale.set(0.17 * g.L, rx * (g.high ? 0.94 : 0.82), g.high ? 0.62 * g.w : 0.5 * g.w); cab.position.set(at(0.31), 0, (g.high ? -0.26 : -0.38) * g.w); parts.canopy = cab;
  for (const y of [1, -1]) { const st = mesh(new THREE.BoxGeometry(0.24 * g.L, 0.015, 0.09), TRIM); st.position.set(at(0.33), y * rx * 0.985, 0.02); }
  const spin = mesh(new THREE.ConeGeometry(0.26 * rx, 0.05 * g.L, 20), RED); spin.rotation.z = -Math.PI / 2; spin.position.x = at(0.025);
  // propeller
  const prop = new THREE.Group(), R = g.propD / 2; prop.position.x = at(0.04);
  for (const y of [1, -1]) { const b = mesh(new THREE.BoxGeometry(0.04, 0.14, R), DARK, prop); b.position.z = y * R / 2; b.rotation.y = y * 0.25; }
  const disc = propBlur(R, { tips: false }); prop.add(disc);
  disc.rotation.y = Math.PI / 2; root.add(prop); parts.prop = prop; parts.disc = disc; root.userData.stop = () => { disc.visible = false; prop.children.forEach(o => { if (o !== disc) o.visible = true; }); };      // the engine stands still at once: a crash
  // wing: straight quarter-chord line, as in Wingwright
  parts.wings = [];
  const semi = g.b / 2, cr = 2 * g.S / (g.b * (1 + g.taper)), ct = cr * g.taper, dih = g.dihedral * Math.PI / 180, dc = cr - ct;
  // a hinged flap box following the trailing edge between two span fractions; returns the hinge group
  const flap = (parent, side, span, c0, c1, sweepLE, e0, e1, frac, mat, thick) => {
    const em = (e0 + e1) / 2, c = c0 + (c1 - c0) * em, hinge = new THREE.Group(), yaw = new THREE.Group();
    yaw.position.set(-(sweepLE * em + (1 - frac) * c), side * span * em, 0); yaw.rotation.z = side * Math.atan((sweepLE + (1 - frac) * (c1 - c0)) / span);
    const m = mesh(new THREE.BoxGeometry(frac * c, span * (e1 - e0), thick), mat, hinge); m.position.x = -frac * c / 2;
    yaw.add(hinge); parent.add(yaw); return hinge;
  };
  for (const side of [1, -1]) {
    const w = new THREE.Group(); w.position.set(g.xWing + 0.25 * cr, 0, g.zWing); w.rotation.set(-side * dih, g.inc * Math.PI / 180, 0);
    const p = mesh(airfoilPanel(semi, cr, ct, 0.12, 0.12, 0.25 * dc, 8), PAINT, w); if (side < 0) p.scale.y = -1;
    const tip = mesh(new THREE.BoxGeometry(0.75 * ct, 0.05, 0.1 * ct), RED, w); tip.position.set(-0.25 * dc - 0.45 * ct, side * semi, 0);
    parts[side > 0 ? "ailR" : "ailL"] = flap(w, side, semi, cr, ct, 0.25 * dc, ailIn, ailOut, ailC, TRIM, 0.035 * cr);
    root.add(w); parts.wings.push({ side, group: w, semi, panel: p.geometry.attributes.position, flat: p.geometry.attributes.position.array.slice(), ride: [[tip, 1], [parts[side > 0 ? "ailR" : "ailL"].parent, ((ailIn + ailOut) / 2) ** 2]], now: 0 });
    if (g.struts) {
      const a = new THREE.Vector3(g.xWing - 0.1, side * rx * 0.95, 0.4 * g.w), b = new THREE.Vector3(g.xWing, side * 0.47 * semi, g.zWing - 0.47 * semi * Math.tan(dih));
      const st = mesh(new THREE.CylinderGeometry(0.035, 0.035, a.distanceTo(b), 8), PAINT); parts.wings[parts.wings.length - 1].strut = st;
      st.position.copy(a).add(b).multiplyScalar(0.5); st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    }
  }
  // tailplane, elevator, fin and rudder
  const ch = 2 * g.hArea / (g.hSpan * 1.6), ht = new THREE.Group(); ht.position.set(g.xTail + 0.25 * ch, 0, -0.15 * g.w);
  for (const side of [1, -1]) { const p = mesh(airfoilPanel(g.hSpan / 2, ch, 0.6 * ch, 0.09, 0.09, 0.2 * ch), PAINT, ht); if (side < 0) p.scale.y = -1; }
  const elev = new THREE.Group(); elev.position.x = -(1.02 - 1.0 * elevC) * ch;
  mesh(new THREE.BoxGeometry(0.8 * elevC * ch, 0.96 * g.hSpan, 0.035), TRIM, elev).position.x = -0.4 * elevC * ch; ht.add(elev); root.add(ht); parts.elev = elev;
  const cv = 2 * g.vArea / (g.vHeight * 1.55), sweep = 0.5 * g.vHeight, zFin = -0.12 * g.w;
  const fin = mesh(airfoilPanel(g.vHeight, cv, 0.55 * cv, 0.09, 0.09, sweep), PAINT); fin.rotation.x = -Math.PI / 2; fin.position.set(at(0.995) + cv, 0, zFin);
  const rudAxis = new THREE.Group(); rudAxis.position.set(at(0.995) + 0.875 * rudC * cv, 0, zFin); rudAxis.rotation.y = Math.atan((sweep - 0.29 * cv) / g.vHeight);
  const rud = new THREE.Group(); mesh(new THREE.BoxGeometry(0.875 * rudC * cv, 0.035, g.vHeight), RED, rud).position.set(-0.43 * rudC * cv, 0, -g.vHeight / 2); rudAxis.add(rud); root.add(rudAxis); parts.rud = rud;
  // tricycle gear on the physics contact points
  const gear = new THREE.Group(); parts.legs = []; parts.legZ = GEAR.points[0].r[2] - 0.75;
  for (const { r: [x, y, z] } of GEAR.points) {
    const l = new THREE.Group(), rw = 0.2; l.position.set(x, y, parts.legZ);
    mesh(new THREE.CylinderGeometry(rw, rw, 0.13, 18), TYRE, l).position.z = z - parts.legZ - rw;
    const top = new THREE.Vector3(0, -Math.sign(y) * Math.max(0, Math.abs(y) - 0.5 * rx), 0.35 * g.w - parts.legZ), bot = new THREE.Vector3(0, -Math.sign(y) * 0.09, z - parts.legZ - rw);
    const st = mesh(new THREE.CylinderGeometry(0.035, 0.035, top.distanceTo(bot), 8), DARK, l);
    st.position.copy(top).add(bot).multiplyScalar(0.5); st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bot.clone().sub(top).normalize());
    gear.add(l); parts.legs.push(l);
  }
  root.add(gear); parts.gear = gear;
  // glare shield, and where the pilot's eye is
  const glare = mesh(new THREE.BoxGeometry(0.3, 0.8 * g.w, 0.02), new THREE.MeshStandardMaterial({ color: 0x33373d, roughness: 0.9, emissive: 0x101215 }));
  glare.position.set(at(0.17), 0, -0.44 * g.w);
  parts.dash = glare;
  parts.eye = [at(0.3), -0.22 * g.w, -0.8 * g.w]; parts.cabin = [0.22 * g.w, Math.max(0.48, 0.52 * g.w)];
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  root.userData.parts = parts;
  return root;
}

/** Bend the wings of a design so that their tips stand tip metres above the drawn shape; lost = side of a wing that has gone. */
export function bendWings(obj, tip, lost) {
  for (const w of obj.userData.parts.wings || []) {
    w.group.visible = lost !== w.side; if (w.strut) w.strut.visible = w.group.visible;
    if (w.bend) { w.bend(tip); continue; }
    if (Math.abs(tip - w.now) < 0.003) continue;
    w.now = tip; const at = f => -tip * f * f * (1.5 - 0.5 * f), a = w.panel.array;                     // a cantilever's shape; up is -z
    for (let i = 0; i < a.length; i += 3) a[i + 2] = w.flat[i + 2] + at(w.flat[i + 1] / w.semi);
    w.panel.needsUpdate = true; for (const [o, f] of w.ride) o.position.z = at(f);
  }
}

// deflect control surfaces [rad], spin the propeller, compress struts
/** turning: engine speed as a share of idle, 0 with the propeller at rest. */
export function animateNavion(obj, ctrl, throttle, dt, contacts, gearUp, turning = 1) {
  const p = obj.userData.parts;
  if (p.move) return p.move(ctrl, throttle, dt, contacts, gearUp, turning);
  p.elev.rotation.y = ctrl.de;           // positive de = trailing edge down (Nelson)
  p.ailR.rotation.y = ctrl.da;           // positive da = right aileron trailing edge down (Nelson, Clda < 0)
  p.ailL.rotation.y = -ctrl.da;
  p.rud.rotation.z = ctrl.dr;            // positive dr = trailing edge left (Nelson, Cndr < 0)
  const rpm = 600 * turning + 2100 * throttle;
  p.prop.rotation.x += rpm / 60 * 2 * Math.PI * dt;
  const seen = Math.max(0, Math.min(1, (rpm - 150) / 400)); p.disc.material.opacity = seen; p.disc.visible = seen > 0; p.disc.material.color.setScalar(0.12 + 0.88 * AIR.uDay.value);
  p.disc.rotation.set(-p.prop.rotation.x + (p.creep = (p.creep || 0) + Math.min(0.045, rpm * dt)), Math.PI / 2, 0); p.prop.children.forEach((c, i) => { if (i < 2) c.visible = seen < 0.7; });
  p.gear.visible = !gearUp;
  p.legs.forEach((g, i) => {
    const c = contacts && contacts.find(k => k.name === ["nose", "left", "right"][i]);
    g.position.z = (p.legZ ?? 0.35) - (c ? Math.min(c.pen, 0.3) : 0);
  });
  // nose-wheel steering, same law as physics gearForces: positive angle turns the wheel right
  p.legs[0].rotation.z = -ctrl.dr / (LIMITS.dr * Math.PI / 180) * GEAR.steer_max;
}

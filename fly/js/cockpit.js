// The cabin seen from the pilot's seat: the whole panel, both control wheels, sills and window frames.
// Built in camera axes with the pilot's eye at the origin: x right, y up, -z forward (metres).
import * as THREE from "three";

const std = (color, roughness = 0.8, metalness = 0, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.3, ...more })   // the glow stands in for daylight bouncing around the cabin;
const tube = (pts, r, closed = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), closed, "centripetal"), 40, r, 8, closed);
const PX = 2000;                                                    // panel pixels per metre
const DIAL = 0.162, GAP = 0.018, COLS = 3;

function canvasPlane(w, h) {
  const c = document.createElement("canvas"); c.width = Math.round(w * PX); c.height = Math.round(h * PX);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false })); return { c, map, m };
}

// cx: middle of the cabin from the pilot's eye, W: half width of the cabin
export function buildCabin(eye, cx, W) {
  const g = new THREE.Group(), add = (geo, mat, x = 0, y = 0, z = 0, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
  g.position.set(...eye); g.quaternion.setFromRotationMatrix(new THREE.Matrix4().set(0, 0, -1, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 1));
  const frame = std(0xd9d4c6, 0.5, 0.2), dark = std(0x3a3f45, 0.95), leather = std(0x6b3b22, 0.7), metal = std(0xaab0b6, 0.3, 0.85), black = std(0x1b1e22, 0.4), face = std(0x8b979f, 0.7, 0.1);
  const sag = x => 0.11 * (x - cx) ** 2, TOP = -0.17, Z = -0.62;

  // panel with a rounded top edge, and the shield above it
  const s = new THREE.Shape(); s.moveTo(cx - W, -1.05); for (let i = 0; i <= 20; i++) { const x = cx - W + 2 * W * i / 20; s.lineTo(x, TOP - sag(x)); } s.lineTo(cx + W, -1.05); s.closePath();
  add(new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false }), face, 0, 0, Z - 0.02);
  const shield = new THREE.BoxGeometry(2 * W, 0.022, 0.4, 24, 1, 1), p = shield.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - sag(p.getX(i) + cx) - (p.getZ(i) < 0 ? 0.02 : 0)); shield.computeVertexNormals(); add(shield, dark, cx, TOP + 0.012, Z - 0.15);

  // the six dials in front of the pilot
  const w = COLS * (DIAL + GAP), h = 2 * (DIAL + GAP), dials = canvasPlane(w, h); dials.m.position.set(0, TOP - 0.028 - h / 2 - sag(-w / 2), Z + 0.004); g.add(dials.m);
  for (let i = 0; i < 6; i++) add(new THREE.TorusGeometry(DIAL / 2, 0.005, 10, 48), black, (i % COLS - 1) * (DIAL + GAP), dials.m.position.y + (i < COLS ? 0.5 : -0.5) * (DIAL + GAP), Z + 0.004);
  // radios and engine readings in the middle
  const rw = Math.min(0.3, cx + W - w / 2 - 0.06), radio = canvasPlane(rw, 0.36); radio.m.position.set(w / 2 + 0.03 + rw / 2, dials.m.position.y, Z + 0.004); g.add(radio.m);
  // glovebox on the right where there is room
  const gx = w / 2 + 0.06 + rw, gw = cx + W - 0.04 - gx; if (gw > 0.12) { add(new THREE.BoxGeometry(gw, 0.2, 0.012), black, gx + gw / 2, dials.m.position.y - 0.05, Z + 0.004); add(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 16), metal, gx + gw / 2, dials.m.position.y + 0.025, Z + 0.014).rotation.x = Math.PI / 2; }

  // two control wheels; they turn with the ailerons and slide with the elevator
  const wheels = [0, 2 * cx].map(x => {
    const y = new THREE.Group(); y.position.set(x, -0.6, Z + 0.1); g.add(y);
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.4, 14), metal, 0, 0, -0.18, y).rotation.x = Math.PI / 2;
    const r = new THREE.Group(); y.add(r); add(new THREE.BoxGeometry(0.07, 0.055, 0.03), black, 0, 0, 0, r);
    add(tube([[-0.115, 0.085, 0.015], [-0.128, 0.02, 0.012], [-0.09, -0.035, 0.004], [0, -0.012, 0], [0.09, -0.035, 0.004], [0.128, 0.02, 0.012], [0.115, 0.085, 0.015]], 0.012), black, 0, 0, 0, r); return y;
  });
  // throttle quadrant between the seats
  const lever = new THREE.Group(); lever.position.set(cx - 0.02, -0.6, Z + 0.02); g.add(lever);
  add(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 10), metal, 0, 0, 0.05, lever).rotation.x = Math.PI / 2; add(new THREE.SphereGeometry(0.018, 18, 12), black, 0, 0, 0.115, lever);

  // sills, walls, floor and seats
  for (const q of [-1, 1]) {
    add(new THREE.BoxGeometry(0.07, 0.04, 1.75), leather, cx + q * (W + 0.01), -0.245, 0.24); add(new THREE.BoxGeometry(0.02, 0.8, 2.2), dark, cx + q * (W + 0.008), -0.65, 0.02);
    add(new THREE.CapsuleGeometry(0.17, 0.34, 6, 18), leather, cx + q * cx, -0.42, 0.34).scale.z = 0.45; add(new THREE.BoxGeometry(0.42, 0.12, 0.45), leather, cx + q * cx, -0.78, 0.12);
  }
  add(new THREE.BoxGeometry(2 * W, 0.02, 2.2), dark, cx, -1.05, 0.2); add(new THREE.BoxGeometry(2 * W, 0.85, 0.02), dark, cx, -0.65, 1.1);

  // window frames: windscreen base, centre post, front bow and rear bow
  const bow = (z, top) => add(tube(Array.from({ length: 13 }, (_, i) => { const a = Math.PI * i / 12; return [cx - W * Math.cos(a), -0.23 + (top + 0.23) * Math.sin(a) ** 0.8, z]; }), 0.012), frame);
  bow(-0.4, 0.2); bow(0.62, 0.19);
  add(tube(Array.from({ length: 15 }, (_, i) => { const a = Math.PI * i / 14; return [cx - W * Math.cos(a), -0.215 + 0.03 * Math.sin(a), -0.4 - 0.64 * Math.sin(a)]; }), 0.016), frame);
  add(tube([[cx, 0.195, -0.4], [cx, 0.09, -0.75], [cx, -0.17, -1.03]], 0.011), frame); add(tube([[cx, 0.2, -0.4], [cx, 0.215, 0.1], [cx, 0.19, 0.62]], 0.011), frame);

  let last = "";
  return {
    group: g,
    update(hud, state, info) {
      dials.m.visible = radio.m.visible = state.inCabin;            // in a tall window the dials lie over the picture
      const a = dials.c.getContext("2d"); a.setTransform(1, 0, 0, 1, 0, 0); a.clearRect(0, 0, dials.c.width, dials.c.height);
      hud.dialsOn(a, dials.c.width, COLS, DIAL * PX, GAP * PX, state, true); dials.map.needsUpdate = true;
      wheels.forEach(y => { y.children[1].rotation.z = -state.stick[0] * 1.1; y.position.z = Z + 0.1 + 0.05 * state.stick[1]; });
      lever.position.z = Z + 0.02 - 0.07 * state.throttle;
      const key = info.flat().join("|"); if (key === last) return; last = key;
      const c = radio.c, b = c.getContext("2d"), n = info.length, H = c.height / n; b.clearRect(0, 0, c.width, c.height); b.textBaseline = "middle";
      info.forEach(([name, value], i) => { b.fillStyle = "#0b0e11"; b.beginPath(); b.roundRect(3, i * H + 5, c.width - 6, H - 10, 12); b.fill(); b.fillStyle = "#b9c4cd"; b.textAlign = "left"; b.font = `600 ${H * 0.27}px "Hanken Grotesk", sans-serif`; b.fillText(name, 26, (i + 0.5) * H); b.fillStyle = "#ffb648"; b.textAlign = "right"; b.font = `700 ${H * 0.42}px "Hanken Grotesk", sans-serif`; b.fillText(value, c.width - 26, (i + 0.5) * H); });
      radio.map.needsUpdate = true;
    },
  };
}

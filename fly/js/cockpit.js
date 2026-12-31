// The cabin of an aircraft designed in Wingwright, and of the Navion, seen from the pilot's seat: a panel with two large
// displays and three standby dials, a glare shield with the autopilot's windows, and a centre pedestal with throttle,
// propeller, mixture and flap levers and a trim wheel. All of them follow the simulator, and the throttle can be dragged.
// Built in camera axes with the pilot's eye at the origin: x right, y up, -z forward (metres).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GLASS, flightDisplay, engineDisplay } from "./glass.js";

const PI = Math.PI, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), font = (px, w = 600) => `semi-condensed ${w} ${px}px Saira, "Segoe UI", sans-serif`;

// ------------------------------------------------------------------ shapes
/** A box with round edges, the shape of nearly everything in a cabin. n: steps round an edge. */
function soft(w, h, d, r = 0.004, n = 2) {
  const s = n * 2 + 1, g = new THREE.BoxGeometry(1, 1, 1, s, s, s).toNonIndexed(), p = g.attributes.position, m = g.attributes.normal, v = new THREE.Vector3(), q = new THREE.Vector3(), half = 0.5 / s; r = Math.min(r, w / 2, h / 2, d / 2);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); q.set(Math.sign(v.x), Math.sign(v.y), Math.sign(v.z)); const nrm = new THREE.Vector3(v.x - q.x * half, v.y - q.y * half, v.z - q.z * half).normalize();
    p.setXYZ(i, q.x * (w / 2 - r) + nrm.x * r, q.y * (h / 2 - r) + nrm.y * r, q.z * (d / 2 - r) + nrm.z * r); m.setXYZ(i, nrm.x, nrm.y, nrm.z);
  }
  return g;
}
const rod = (r, l, n = 20, r2 = r) => new THREE.CylinderGeometry(r2, r, l, n);                                     // along y
const pipe = (pts, r, n = 40, m = 12) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, "centripetal"), n, r, m, false);
/** A turning knob along z with grooves in its side. */
function knob(r, l, teeth = 18) { const s = new THREE.Shape(), n = teeth * 4; for (let i = 0; i <= n; i++) { const a = 2 * PI * i / n, q = r * (1 - 0.06 * (i % 4 > 1)); i ? s.lineTo(Math.cos(a) * q, Math.sin(a) * q) : s.moveTo(Math.cos(a) * q, Math.sin(a) * q); } return new THREE.ExtrudeGeometry(s, { depth: l, bevelSize: r * 0.12, bevelThickness: r * 0.12, bevelSegments: 2, steps: 1, curveSegments: 4 }); }
/** A sheet through rows of points: at(i / n, j / m) gives [x, y, z]. */
function sheet(at, n, m) {
  const pos = [], idx = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) pos.push(...at(i / n, j / m)); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Grain and stitches are laid on in metres, from the side a face looks to. */
function metres(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) { const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i)); if (x >= y && x >= z) uv.setXY(i, p.getZ(i), p.getY(i)); else if (y >= z) uv.setXY(i, p.getX(i), p.getZ(i)); else uv.setXY(i, p.getX(i), p.getY(i)); }
  return g;
}

// ------------------------------------------------------------------ surfaces
/** Grain as a height picture. kind: what is drawn, size: metres it covers. */
function grain(kind, size) {
  const N = 256, c = document.createElement("canvas"); c.width = c.height = N; const g = c.getContext("2d"); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; g.fillStyle = "#808080"; g.fillRect(0, 0, N, N);
  const round = (x, y, f) => { for (const a of [-N, 0, N]) for (const b of [-N, 0, N]) if (x + a > -20 && x + a < N + 20 && y + b > -20 && y + b < N + 20) f(x + a, y + b); };      // the picture repeats without a seam
  if (kind === "leather") for (let i = 0; i < 1500; i++) { const x = rnd() * N, y = rnd() * N, r = 3 + rnd() * 5; round(x, y, (u, v) => { const q = g.createRadialGradient(u, v, 0, u, v, r); q.addColorStop(0, "#b4b4b466"); q.addColorStop(0.8, "#90909040"); q.addColorStop(1, "#30303055"); g.fillStyle = q; g.beginPath(); g.arc(u, v, r, 0, 7); g.fill(); }); }
  else if (kind === "carpet") for (let i = 0; i < 9000; i++) { const v = 60 + rnd() * 150 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(rnd() * N, rnd() * N, 2, 3); }
  else for (let i = 0; i < 9000; i++) { const v = 100 + rnd() * 60 | 0; g.fillStyle = `rgba(${v},${v},${v},.6)`; g.beginPath(); g.arc(rnd() * N, rnd() * N, 0.8 + rnd() * 1.4, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / size, 1 / size); t.anisotropy = 4; return t;
}
const std = (color, roughness, metalness = 0, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.22, ...more });      // the glow stands in for daylight bouncing around the cabin
function surfaces() {
  const plastic = grain("plastic", 0.09), hide = grain("leather", 0.16), pile = grain("carpet", 0.12);
  return {
    trim: std(0x34383d, 0.82, 0, { bumpMap: plastic, bumpScale: 0.5 }), hood: std(0x1f2226, 0.93, 0, { bumpMap: hide, bumpScale: 0.8 }), liner: std(0xb9b5aa, 0.88, 0, { bumpMap: plastic, bumpScale: 0.3, emissiveIntensity: 0.14 }),
    leather: std(0x7d4c2e, 0.62, 0, { bumpMap: hide, bumpScale: 1.0 }), piping: std(0xd2c5a8, 0.7), carpet: std(0x24272b, 1, 0, { bumpMap: pile, bumpScale: 1.2 }), bezel: std(0x17191c, 0.5), black: std(0x121416, 0.38), rubber: std(0x1a1c1e, 0.75),
    metal: std(0xa9afb4, 0.32, 0.85), dark: std(0x4b5157, 0.4, 0.7), grey: std(0xc3c8cb, 0.45), white: std(0xe9ebe8, 0.45), red: std(0xb3201b, 0.42), blue: std(0x1c4f9c, 0.42), belt: std(0x24303c, 0.85), screw: std(0x7b8288, 0.35, 0.8),
  };
}

/** A part that moves as one piece. What put() lays into it is melted into one mesh per surface at the end. */
class Part {
  constructor(parent, x = 0, y = 0, z = 0) { this.group = new THREE.Group(); this.group.position.set(x, y, z); parent.add(this.group); this.lots = new Map(); }
  put(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z)); metres(g); if (!this.lots.has(mat)) this.lots.set(mat, []); this.lots.get(mat).push(g); return this;
  }
  done() { for (const [mat, list] of this.lots) { const m = new THREE.Mesh(mergeGeometries(list), mat); list.forEach(g => g.dispose()); this.group.add(m); } this.lots.clear(); return this; }
}

/** A flat picture in the cabin. lit: it shines by itself, like a display. */
function picture(parent, w, h, px, py, x, y, z, lit = true, rx = 0) {
  // willReadFrequently: the processor draws it. Drawn by the graphics card, the flight display alone took 50 ms of an Intel chip each time, now 1 to 2 ms of the processor.
  const c = document.createElement("canvas"); c.width = Math.round(px); c.height = Math.round(py); const g = c.getContext("2d", { willReadFrequently: true }), map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const mat = lit ? new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }) : new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.8, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.3 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.x = rx; parent.add(m); return { c, map, m, g };
}

// ------------------------------------------------------------------ the cabin
const TOP = -0.165, Z = -0.66, TILT = 0.1;                         // upper edge of the panel, its distance, and how far it leans back
const PW = 0.33, PH = PW * GLASS[1] / GLASS[0];                      // a display
const SWING = 0.56;                                                  // a lever from the middle to either stop [rad]

/** cx: middle of the cabin from the pilot's eye, W: half width of the cabin; high: a wing on the roof; retract: folding wheels; nose: how far ahead of the eye the drawn nose begins; plate: lines for the data plate */
export function buildCabin(eye, cx, W, { high = false, retract = false, flaps = true, plate = [], nose = 1 } = {}) {
  const root = new THREE.Group(), M = surfaces(); root.position.set(...eye); root.quaternion.setFromRotationMatrix(new THREE.Matrix4().set(0, 0, -1, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 1));
  const sag = x => 0.1 * (x - cx) ** 2, WALL = -Math.max(0.8, Math.min(0.98, nose - 0.025)), L = cx - W, R = cx + W, fix = new Part(root), mid = Math.max(cx, 0.235), size = clamp((cx - 0.14) / 0.105, 0.74, 1), pairs = 2 * cx - 0.135 > mid + 0.1 * size, seats = pairs ? [0, 2 * cx] : [0];

  // ---------------------------------------------------------------- panel, in its own leaning axes: x as outside, v down from the upper edge, w towards the pilot
  const pan = new Part(root, 0, TOP, Z); pan.group.rotation.x = -TILT;
  const DV = -0.076 - PH / 2, mx = Math.max(mid + 0.0575 + 0.022 + PW / 2, Math.min(2 * mid, R - 0.05 - PW / 2)), wide = Math.min(PW, (R - 0.03 - (mid + 0.0795))), second = wide > 0.2, LOW = -0.41;
  const s = new THREE.Shape(); s.moveTo(L, LOW); for (let i = 0; i <= 24; i++) { const x = L + 2 * W * i / 24; s.lineTo(x, -0.02 - sag(x)); } s.lineTo(R, LOW); s.closePath();
  pan.put(new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false }), M.trim, 0, 0, -0.02); pan.put(pipe([[L, LOW, -0.012], [R, LOW, -0.012]], 0.016, 2), M.trim);
  const frame = (x, v, w, h, d = 0.012) => { pan.put(soft(w, h, d, 0.007, 2), M.bezel, x, v, d / 2 - 0.002); };
  const screw = (x, v, w = 0.0015) => pan.put(rod(0.0042, 0.003, 14), M.screw, x, v, w, PI / 2);
  // displays with their keys
  const shows = [[0, PW], ...(second ? [[wide < PW ? mid + 0.0795 + wide / 2 : mx, wide]] : [])].map(([x, w]) => {
    const h = w * PH / PW; frame(x, DV - 0.006, w + 0.034, h + 0.042, 0.018); for (let i = 0; i < 10; i++) pan.put(soft(w / 14, 0.0085, 0.004, 0.0015, 1), M.dark, x + (i - 4.5) * w / 10.4, DV - h / 2 - 0.0145, 0.018);
    for (const q of [-1, 1]) for (const r of [-1, 1]) screw(x + q * (w / 2 + 0.0095), DV - 0.006 + r * (h / 2 + 0.013), 0.017);
    const p = picture(pan.group, w, h, ...GLASS, x, DV, 0.0175); return { ...p, x, w };
  });
  // three standby dials between them
  const DR = 0.036, dials = [0, 1, 2].map(i => { const v = -0.106 - i * 0.081; pan.put(soft(0.087, 0.08, 0.008, 0.012, 2), M.bezel, mid, v, 0.002); pan.put(new THREE.TorusGeometry(DR + 0.0015, 0.0035, 10, 40), M.black, mid, v, 0.0075); for (const q of [-1, 1]) for (const r of [-1, 1]) screw(mid + q * 0.0365, v + r * 0.033, 0.006); const p = picture(pan.group, 2 * DR, 2 * DR, 220, 220, mid, v, 0.0072); return p; });
  // air vents
  const vent = (x, v) => { pan.put(new THREE.TorusGeometry(0.027, 0.005, 10, 36), M.dark, x, v, 0.003); pan.put(new THREE.CircleGeometry(0.026, 32), M.black, x, v, 0.0012); for (let i = -2; i <= 2; i++) pan.put(soft(2 * Math.sqrt(0.0245 ** 2 - (i * 0.009) ** 2), 0.002, 0.007, 0.0008, 1), M.rubber, x, v + i * 0.009, 0.004, 0.5); pan.put(soft(0.006, 0.012, 0.008, 0.002, 1), M.dark, x, v, 0.007); };
  const side = L + (-PW / 2 - 0.017 - L) / 2, sideW = -PW / 2 - 0.017 - L, right = second ? shows[1].x + shows[1].w / 2 + 0.017 : mid + 0.05, farW = R - right, far = right + farW / 2;
  if (sideW > 0.075) vent(side, -0.1 - sag(side)); if (farW > 0.075) vent(far, -0.1 - sag(far));

  // printed on the panel: names, seams, and the shade that lies round everything that stands proud of it
  const labels = picture(pan.group, 2 * W, 0.41, 2 * W * 1700, 0.41 * 1700, cx, LOW / 2, 0.0009, false), K = 1700, lx = x => (x - L) * K, ly = v => -v * K, b = labels.g;
  b.beginPath(); b.moveTo(0, labels.c.height); for (let i = 0; i <= 40; i++) { const x = L + 2 * W * i / 40; b.lineTo(lx(x), ly(-0.021 - sag(x))); } b.lineTo(labels.c.width, labels.c.height); b.clip();
  const shade = (x, v, w, h) => { b.save(); b.shadowColor = "#000000d0"; b.shadowBlur = 26; b.shadowOffsetY = 9; b.fillStyle = "#101214"; b.beginPath(); b.roundRect(lx(x - w / 2), ly(v + h / 2), w * K, h * K, 14); b.fill(); b.restore(); };
  const say = (t, x, v, px = 13, color = "#e8ecee", align = "center") => { b.font = font(px); b.fillStyle = color; b.textAlign = align; b.textBaseline = "middle"; b.fillText(t, lx(x), ly(v)); };
  shows.forEach(q => shade(q.x, DV - 0.006, q.w + 0.034, q.w * PH / PW + 0.042)); dials.forEach((_, i) => shade(mid, -0.106 - i * 0.081, 0.087, 0.08)); { const q = b.createLinearGradient(0, 0, 0, 0.09 * K); q.addColorStop(0, "#000000d0"); q.addColorStop(1, "#00000000"); b.fillStyle = q; b.fillRect(0, 0, labels.c.width, 0.09 * K); }
  // row of switches under the pilot's display, the starter beside it
  const SV = DV - PH / 2 - 0.058, NAMES = ["BATT", "ALT", "PUMP", "BCN", "LAND", "TAXI", "NAV", "STROBE", "PITOT"], step = 0.0315, x0 = 0.004 - (NAMES.length - 1) / 2 * step; shade(0.004, SV, NAMES.length * step + 0.008, 0.036); pan.put(soft(NAMES.length * step + 0.008, 0.036, 0.006, 0.004, 1), M.bezel, 0.004, SV, 0.001);
  const flip = NAMES.map((n, i) => { say(n, x0 + i * step, SV - 0.026, 16); const p = new Part(pan.group, x0 + i * step, SV, 0.004); p.put(soft(0.019, 0.028, 0.01, 0.003, 1), i < 2 ? M.red : M.grey); p.done(); p.group.rotation.x = 0.24; return p.group; });
  const sx = sideW > 0.075 ? side : null, column = sx === null ? null : sx + 0.004; let gearLever = null, gearLights = null, starter = null;
  if (column !== null) {
    const v = -0.2; shade(column, v, 0.052, 0.052); pan.put(soft(0.052, 0.052, 0.008, 0.006, 2), M.bezel, column, v, 0.002); pan.put(rod(0.019, 0.007, 32), M.dark, column, v, 0.008, PI / 2); starter = picture(pan.group, 0.034, 0.034, 128, 128, column, v, 0.0121); say("ENGINE", column, v + 0.034, 17); say("START / STOP", column, v - 0.034, 14);
    const g = -0.315; if (retract) {
      shade(column, g, 0.056, 0.098); pan.put(soft(0.056, 0.098, 0.006, 0.006, 2), M.bezel, column, g, 0.001); pan.put(soft(0.008, 0.06, 0.004, 0.002, 1), M.black, column, g - 0.012, 0.0035); say("GEAR", column, g + 0.058, 17); gearLights = picture(pan.group, 0.046, 0.018, 184, 72, column, g + 0.034, 0.0046);
      gearLever = new Part(pan.group, column, g - 0.012, 0); gearLever.put(rod(0.0035, 0.04, 12), M.metal, 0, 0, 0.02, PI / 2); gearLever.put(rod(0.014, 0.013, 28), M.white, 0, 0, 0.045, 0, 0, PI / 2); gearLever.put(rod(0.0075, 0.0135, 20), M.dark, 0, 0, 0.045, 0, 0, PI / 2); gearLever.done();
    }
  }
  // right of the second display: the aircraft's data plate and a cover
  if (farW > 0.1 && plate.length) {
    const w = Math.min(0.15, farW - 0.03), h = 0.095, v = -0.215; b.fillStyle = "#c9cdca"; b.beginPath(); b.roundRect(lx(far - w / 2), ly(v + h / 2), w * K, h * K, 8); b.fill(); b.strokeStyle = "#3a3f43"; b.lineWidth = 2; b.beginPath(); b.roundRect(lx(far - w / 2) + 6, ly(v + h / 2) + 6, w * K - 12, h * K - 12, 5); b.stroke();
    let px = 21; b.font = font(px, 700); while (px > 10 && b.measureText(plate[0]).width > w * K - 30) b.font = font(--px, 700); b.fillStyle = "#15181a"; b.textAlign = "center"; b.textBaseline = "middle"; b.fillText(plate[0], lx(far), ly(v + h / 2 - 0.0155));
    plate.slice(1, 5).forEach((t, i) => { const y = v + h / 2 - 0.034 - i * 0.0145; b.font = font(17); b.textAlign = "left"; b.fillText(t[0], lx(far - w / 2 + 0.01), ly(y)); b.textAlign = "right"; b.fillText(t[1], lx(far + w / 2 - 0.01), ly(y)); }); for (const q of [-1, 1]) for (const r of [-1, 1]) screw(far + q * (w / 2 - 0.0065), v + r * (h / 2 - 0.0065), 0.002);
  }
  if (second) { const x1 = mid + 0.06, x2 = R - 0.03, w = x2 - x1, v = SV - 0.004; b.strokeStyle = "#00000090"; b.lineWidth = 4; b.beginPath(); b.roundRect(lx(x1), ly(v + 0.03), w * K, 0.06 * K, 12); b.stroke(); b.strokeStyle = "#ffffff16"; b.lineWidth = 2; b.beginPath(); b.roundRect(lx(x1) - 2, ly(v + 0.03) + 3, w * K + 4, 0.06 * K, 12); b.stroke(); pan.put(soft(0.045, 0.012, 0.01, 0.004, 1), M.dark, (x1 + x2) / 2, v + 0.014, 0.004); }

  // ---------------------------------------------------------------- glare shield: a padded lip with the autopilot's windows, and the shelf up to the windscreen
  const lip = [[0.004, -0.058], [0.036, -0.06], [0.05, -0.055], [0.056, -0.045], [0.058, -0.02], [0.054, -0.007], [0.042, 0.001], [0.02, 0.005]], base = x => { const q = clamp((x - cx) / W, -1, 1); return Math.sqrt(1 - q * q); };
  fix.put(sheet((i, j) => { const x = L + 2 * W * i, end = Math.abs(2 * i - 1) ** 12, y = TOP - sag(x) - 0.032 * end, thin = 1 - 0.65 * end, n = lip.length - 1, k = j * (n + 8); if (k <= n) { const a = Math.floor(Math.min(k, n - 1e-6)), f = k - a, p = lip[a], q = lip[a + 1]; return [x, y + (p[1] + (q[1] - p[1]) * f) * thin, Z + p[0] + (q[0] - p[0]) * f]; } const f = (k - n) / 8, z0 = Z + 0.02, z1 = Math.min(z0 - 0.01, -0.4 - 0.64 * base(x)); return [x, y + 0.005 + (-0.212 + 0.03 * base(x) - y - 0.005) * f ** 1.7, z0 + (z1 - z0) * f]; }, 40, 15), M.hood);
  const AW = 0.4, ax = clamp(mid - 0.02, L + AW / 2 + 0.02, R - AW / 2 - 0.02), ay = TOP - 0.032 - sag(ax + 0.12), auto = new Part(root, ax, ay, Z + 0.054); auto.group.rotation.x = -0.12;
  auto.put(soft(AW + 0.016, 0.05, 0.03, 0.006, 2), M.bezel, 0, 0, -0.004); [-0.148, -0.052, 0.044].forEach(x => auto.put(knob(0.0085, 0.014), M.dark, x, -0.003, 0.0105)); const panelAP = picture(auto.group, AW, 0.04, 1600, 160, 0, 0, 0.0114); auto.done();

  // ---------------------------------------------------------------- control wheels: they turn with the ailerons and slide with the elevator
  const YOKE = [-0.515, -0.455], wheels = seats.map(x => {
    pan.put(new THREE.TorusGeometry(0.026, 0.008, 10, 32), M.rubber, x, YOKE[0] - TOP + 0.02, 0.002); const y = new THREE.Group(); y.position.set(x, YOKE[0], YOKE[1]); root.add(y); const c = new Part(y); c.put(rod(0.0165, 0.34, 28), M.metal, 0, 0, -0.18, PI / 2); c.put(rod(0.021, 0.045, 28), M.black, 0, 0, -0.026, PI / 2); c.done();
    const r = new Part(y); for (const q of [-1, 1]) {
      r.put(pipe([[0, -0.012, 0], [q * 0.05, -0.02, 0], [q * 0.098, -0.014, 0.003], [q * 0.124, 0.012, 0.007], [q * 0.13, 0.045, 0.01]], 0.0125, 30, 14), M.black); r.put(pipe([[q * 0.1255, 0.018, 0.0075], [q * 0.131, 0.05, 0.011], [q * 0.127, 0.082, 0.013], [q * 0.117, 0.108, 0.012]], 0.0162, 24, 28), M.leather);
      r.put(new THREE.SphereGeometry(0.0178, 36, 24), M.black, q * 0.117, 0.108, 0.012); r.put(pipe([[q * 0.1255, 0.034, 0.0238], [q * 0.1285, 0.06, 0.0284], [q * 0.122, 0.095, 0.0288]], 0.0011, 16, 6), M.piping);
    }
    r.put(soft(0.108, 0.064, 0.036, 0.016, 3), M.black, 0, -0.012, 0.002); r.put(soft(0.074, 0.03, 0.004, 0.002, 1), M.dark, 0, -0.012, 0.0205); r.put(rod(0.0065, 0.008, 18), M.red, -0.1125, 0.119, 0.0215, 0.9); r.put(soft(0.008, 0.015, 0.006, 0.002, 1), M.grey, 0.1135, 0.114, 0.0255, -0.25);
    const badge = picture(r.group, 0.07, 0.026, 280, 104, 0, -0.012, 0.0228, false); badge.g.font = font(44, 700); badge.g.fillStyle = "#eef1ee"; badge.g.textAlign = "center"; badge.g.textBaseline = "middle"; badge.g.fillText("Wingwright", 140, 54, 262); r.done(); return { y, r: r.group };
  });

  // ---------------------------------------------------------------- centre pedestal
  const ped = new Part(root, mid, 0, 0); ped.group.scale.x = size; const SL = [[-0.645, -0.468], [-0.37, -0.538]], slope = Math.atan2(SL[0][1] - SL[1][1], SL[1][0] - SL[0][0]), topAt = z => SL[0][1] + (SL[1][1] - SL[0][1]) * (z - SL[0][0]) / (SL[1][0] - SL[0][0]);
  const pro = new THREE.Shape(); [[-0.68, -0.463], [-0.645, -0.468], [-0.37, -0.538], [-0.33, -0.573], [-0.315, -0.64], [-0.3, -1.05], [-0.68, -1.05]].forEach(([z, y], i) => (i ? pro.lineTo(-z, y) : pro.moveTo(-z, y))); pro.closePath();
  ped.put(new THREE.ExtrudeGeometry(pro, { depth: 0.19, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3, steps: 1 }), M.trim, -0.095, 0, 0, 0, PI / 2);
  const PL = Math.hypot(SL[1][0] - SL[0][0], SL[1][1] - SL[0][1]) - 0.02, pz = (SL[0][0] + SL[1][0]) / 2, py = topAt(pz); ped.put(soft(0.188, PL + 0.008, 0.006, 0.003, 1), M.bezel, 0, py + 0.009, pz, -PI / 2 + slope);
  const quad = picture(ped.group, 0.182, PL, 0.182 * 3400, PL * 3400, 0, py + 0.0128, pz + 0.001, false, -PI / 2 + slope), q = quad.g, QX = x => (x + 0.091) * 3400, QY = z => (z - SL[0][0] - 0.01) / Math.cos(slope) * 3400;
  q.fillStyle = "#1b1e21"; q.beginPath(); q.roundRect(0, 0, quad.c.width, quad.c.height, 18); q.fill(); q.strokeStyle = "#565e66"; q.lineWidth = 4; q.beginPath(); q.roundRect(9, 9, quad.c.width - 18, quad.c.height - 18, 12); q.stroke();
  // the levers, each on an axle under the plate. at: from 0, towards the pilot, to 1
  const axle = [topAt(-0.505) - 0.09, -0.505], levers = {}, lever = (name, x, build, slot = 0.075) => {
    q.fillStyle = "#050607"; q.beginPath(); q.roundRect(QX(x) - 17, QY(axle[1] - slot), 34, QY(axle[1] + slot) - QY(axle[1] - slot), 17); q.fill(); q.strokeStyle = "#5a636b"; q.lineWidth = 3; q.stroke();
    const p = new Part(ped.group, x, ...axle); build(p); p.done(); levers[name] = p.group; return p;
  };
  const write = (t, x, z, px = 27, color = "#eef2f4", align = "center") => { q.font = font(px, 700); q.fillStyle = color; q.textAlign = align; q.textBaseline = "middle"; q.fillText(t, QX(x), QY(z)); };
  const TX = retract ? -0.026 : -0.018, stem = (p, l, r = 0.0042) => p.put(soft(0.009, l, 0.0055, 0.002, 1), M.metal, 0, l / 2 + 0.02, 0);
  lever("throttle", TX, p => { stem(p, 0.124); p.put(soft(0.046, 0.032, 0.036, 0.0135, 3), M.grey, 0, 0.161, 0); p.put(soft(0.047, 0.006, 0.037, 0.003, 1), M.black, 0, 0.15, 0); p.put(rod(0.006, 0.004, 18), M.red, -0.0235, 0.165, 0, 0, 0, PI / 2); });
  if (retract) lever("prop", 0.0135, p => { stem(p, 0.121); p.put(knob(0.0135, 0.011, 7), M.blue, 0, 0.154, -0.006); });
  lever("mixture", retract ? 0.0435 : 0.0285, p => { stem(p, 0.117); p.put(knob(0.0125, 0.012, 12), M.red, 0, 0.149, -0.006); });
  if (flaps) lever("flap", 0.0745, p => { stem(p, 0.085); p.put(soft(0.02, 0.013, 0.034, 0.005, 2), M.white, 0, 0.112, 0.002, 0.2); }, 0.06);
  const z1 = axle[1] + 0.1;      // the names stand towards the pilot, where no lever covers them
  write("THROTTLE", TX - 0.004, z1, retract ? 21 : 25); for (let i = 0; i <= 10; i++) { const z = axle[1] + 0.066 - 0.132 * i / 10; q.fillStyle = "#cfd6da"; q.fillRect(QX(TX - (i % 5 ? 0.0125 : 0.0165)), QY(z) - 1.5, (i % 5 ? 0.0045 : 0.0085) * 3400, 3); }
  if (retract) { write("PROP", 0.0135, z1, 21); } write("MIX", retract ? 0.0435 : 0.0285, z1, 23); if (flaps) { write("FLAPS", 0.0725, z1, 23); [["UP", -0.05], ["T/O", 0], ["LDG", 0.05]].forEach(([t, z]) => write(t, 0.0575, axle[1] + z, 18, "#eef2f4", "center")); }
  // trim wheel
  q.fillStyle = "#050607"; q.beginPath(); q.roundRect(QX(-0.0815), QY(axle[1] - 0.078), 0.021 * 3400, QY(axle[1] + 0.078) - QY(axle[1] - 0.078), 12); q.fill(); write("TRIM", -0.071, z1, 23);
  const trim = new Part(ped.group, -0.071, topAt(axle[1]) - 0.052, axle[1]); trim.put(rod(0.09, 0.0135, 64), M.black, 0, 0, 0, 0, 0, PI / 2); for (let i = 0; i < 40; i++) { const a = 2 * PI * i / 40; trim.put(soft(0.0142, 0.004, 0.005, 0.0015, 1), i % 10 ? M.rubber : M.white, 0, Math.cos(a) * 0.0895, Math.sin(a) * 0.0895, a); } trim.done();
  // below the slope: parking brake and fuel selector
  ped.put(soft(0.05, 0.013, 0.022, 0.005, 2), M.red, -0.04, -0.625, -0.292); ped.put(rod(0.03, 0.006, 32), M.bezel, 0.035, -0.66, -0.306, PI / 2); ped.put(soft(0.013, 0.05, 0.016, 0.005, 2), M.red, 0.035, -0.66, -0.295, 0, 0, 0.35); ped.done();

  // ---------------------------------------------------------------- floor, pedals, walls, seats
  fix.put(new THREE.BoxGeometry(2 * W + 0.06, 0.02, 2.2), M.carpet, cx, -1.06, 0.05); fix.put(new THREE.BoxGeometry(2 * W + 0.06, 0.8, 0.02), M.trim, cx, -0.68, WALL); fix.put(new THREE.BoxGeometry(2 * W + 0.06, 0.02, Z - WALL), M.trim, cx, TOP + LOW + 0.03, (Z + WALL) / 2);
  const pedals = seats.flatMap(x => [-1, 1].map(k => { const p = new Part(root, x + k * 0.085, -0.85, WALL + 0.12); p.put(soft(0.075, 0.12, 0.012, 0.005, 2), M.dark, 0, 0, 0, -0.5); for (let i = -2; i <= 2; i++) p.put(soft(0.068, 0.006, 0.006, 0.002, 1), M.rubber, 0, i * 0.021 * 0.88 + 0.003, 0.007 - i * 0.0115, -0.5); p.put(rod(0.007, 0.22, 12), M.metal, 0, -0.1, -0.05, -0.3); p.done(); return { p: p.group, k }; }));
  for (const k of [-1, 1]) {
    const w = cx + k * W; fix.put(new THREE.BoxGeometry(0.016, 0.8, 2.2), M.trim, w + k * 0.02, -0.665, 0.04); fix.put(soft(0.075, 0.045, 1.72, 0.018, 3), M.liner, w + k * 0.006, -0.243, 0.24);
    fix.put(soft(0.028, 0.3, 1.02, 0.013, 3), M.leather, w + k * 0.006, -0.45, 0.06); fix.put(soft(0.085, 0.045, 0.42, 0.02, 3), M.leather, w - k * 0.018, -0.485, 0.08); fix.put(soft(0.03, 0.018, 0.095, 0.007, 2), M.metal, w - k * 0.012, -0.36, -0.2); fix.put(soft(0.05, 0.2, 0.6, 0.015, 2), M.trim, w - k * 0.004, -0.82, 0.02); fix.put(pipe([[w - k * 0.009, -0.312, -0.42], [w - k * 0.009, -0.312, 0.54]], 0.0014, 2, 6), M.piping);
  }
  const seat = (x, z) => {
    fix.put(soft(0.4, 0.13, 0.46, 0.055, 4), M.leather, x, -0.79, z - 0.2); for (const k of [-1, 1]) { fix.put(soft(0.085, 0.13, 0.42, 0.04, 3), M.leather, x + k * 0.185, -0.745, z - 0.2); fix.put(soft(0.085, 0.46, 0.13, 0.04, 3), M.leather, x + k * 0.18, -0.42, z + 0.045, 0.16); fix.put(pipe([[x + k * 0.137, -0.66, z + 0.035], [x + k * 0.137, -0.42, z], [x + k * 0.137, -0.2, z + 0.037]], 0.003, 14, 6), M.piping); }
    fix.put(soft(0.36, 0.56, 0.12, 0.05, 4), M.leather, x, -0.42, z + 0.07, 0.16); for (let i = 0; i < 4; i++) fix.put(pipe([[x - 0.13, -0.6 + i * 0.105, z + 0.036 + i * 0.017], [x + 0.13, -0.6 + i * 0.105, z + 0.036 + i * 0.017]], 0.0022, 2, 6), M.hood); fix.put(soft(0.24, 0.15, 0.085, 0.038, 4), M.leather, x, -0.045, z + 0.15, 0.12); for (const k of [-1, 1]) fix.put(rod(0.006, 0.12, 10), M.metal, x + k * 0.06, -0.13, z + 0.14);
    for (const k of [-1, 1]) fix.put(pipe([[x + k * 0.07, -0.13, z + 0.045], [x + k * 0.09, -0.35, z - 0.012], [x + k * 0.1, -0.7, z - 0.06]], 0.006, 16, 6), M.belt); fix.put(soft(0.05, 0.035, 0.02, 0.006, 2), M.metal, x, -0.71, z - 0.13, 0.5); fix.put(soft(0.34, 0.12, 0.36, 0.02, 2), M.trim, x, -0.94, z - 0.18);
  };
  seats.forEach(x => seat(x, 0.24)); fix.put(soft(2 * W - 0.1, 0.16, 0.4, 0.06, 4), M.leather, cx, -0.72, 0.84); fix.put(soft(2 * W - 0.1, 0.5, 0.12, 0.05, 4), M.leather, cx, -0.42, 1.02, 0.12); fix.put(new THREE.BoxGeometry(2 * W + 0.06, 0.85, 0.02), M.trim, cx, -0.65, 1.12);

  // ---------------------------------------------------------------- frames of the windows
  const arc = Array.from({ length: 21 }, (_, i) => { const q = high ? 0.055 : 0, a = q + (PI - 2 * q) * i / 20; return [cx - W * Math.cos(a), -0.214 + 0.03 * Math.sin(a), -0.4 - 0.64 * Math.sin(a)]; }); fix.put(pipe(arc, 0.013, 60, 10), M.rubber);
  if (high) {      // windscreen posts, door posts and a lined roof under the wing
    const roof = (x, z) => { const u = (x - cx) / W; return 0.262 - 0.055 * u * u * u * u - 0.02 * Math.max(0, (-0.1 - z) / 0.2); }, H = W - 0.03;
    for (const k of [-1, 1]) {
      fix.put(pipe([[cx + k * W, -0.23, -0.43], [cx + k * (W - 0.004), -0.05, -0.37], [cx + k * (H - 0.002), 0.13, -0.27], [cx + k * (H - 0.02), 0.205, -0.2]], 0.024, 24, 14), M.liner); fix.put(pipe([[cx + k * W, -0.22, 0.36], [cx + k * W, 0.02, 0.38], [cx + k * H, 0.21, 0.41]], 0.026, 16, 14), M.liner);
      fix.put(pipe([[cx + k * W, -0.22, 1.08], [cx + k * H, 0.21, 1.02]], 0.035, 8, 12), M.liner); fix.put(pipe([[cx + k * (H - 0.012), 0.208, -0.21], [cx + k * H, 0.212, 0.3], [cx + k * H, 0.212, 1.05]], 0.024, 20, 12), M.liner); fix.put(pipe([[cx + k * (H - 0.04), 0.19, -0.02], [cx + k * (H - 0.055), 0.168, 0.04], [cx + k * (H - 0.055), 0.168, 0.12], [cx + k * (H - 0.04), 0.19, 0.18]], 0.008, 16, 10), M.trim);
    }
    fix.put(sheet((i, j) => { const x = cx - H + 2 * H * i, z = -0.23 + 1.32 * j; return [x, roof(x, z), z]; }, 24, 16), M.liner); fix.put(pipe(Array.from({ length: 13 }, (_, i) => { const x = cx - H + 2 * H * i / 12; return [x, roof(x, -0.23) - 0.004, -0.226]; }), 0.02, 40, 12), M.liner);
    fix.put(soft(0.2, 0.022, 0.24, 0.01, 2), M.trim, cx, 0.246, 0.02); for (const k of [-1, 1]) { fix.put(rod(0.018, 0.012, 24), M.metal, cx + k * 0.055, 0.233, -0.03); fix.put(soft(0.24, 0.1, 0.012, 0.006, 2), M.hood, cx + k * (W * 0.52), 0.185, -0.205, 0.95); }
  } else {      // a sliding canopy with its bows
    const bow = (z, top, r) => fix.put(pipe(Array.from({ length: 17 }, (_, i) => { const a = PI * i / 16; return [cx - W * Math.cos(a), -0.23 + (top + 0.23) * Math.sin(a) ** 0.8, z - 0.05 * Math.sin(a)]; }), r, 60, 12), M.liner);
    bow(-0.39, 0.225, 0.017); bow(0.62, 0.215, 0.018); fix.put(pipe([[cx, 0.224, -0.42], [cx, 0.238, 0.1], [cx, 0.214, 0.58]], 0.0125, 30, 10), M.liner); fix.put(soft(0.13, 0.026, 0.045, 0.01, 2), M.trim, cx, 0.205, -0.425); fix.put(soft(0.02, 0.012, 0.07, 0.005, 2), M.metal, cx, 0.186, -0.4);
  }
  fix.done(); pan.done();

  // ---------------------------------------------------------------- what moves and shines
  let last = {}, due = [0, 0, 0], rpm = 0, seen = null; const hand = [0, 0, 0], swing = f => SWING * (1 - 2 * clamp(f, 0, 1)), fresh = (name, value) => { if (last[name] === value) return false; last[name] = value; return true; };
  const round = [(hud, g, s) => hud.speed(g, 100, s), (hud, g, s) => hud.horizon(g, 100, s), (hud, g, s) => hud.altitude(g, 100, s)];
  const windows = s => {
    const g = panelAP.g, m = s.fma?.modes ?? [], cell = (x, name, v) => { g.fillStyle = "#050708"; g.beginPath(); g.roundRect(x, 46, 172, 84, 8); g.fill(); g.font = font(30); g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#e3e8ea"; g.fillText(name, x + 86, 23); g.font = font(70, 700); g.fillStyle = v === null ? "#7a4a1c" : "#ffb347"; g.fillText(v ?? "---", x + 86, 92); };
    const hdg = Number.isFinite(s.hdgBug) ? String(Math.round(s.hdgBug * 180 / PI + 720) % 360).padStart(3, "0") : null, spd = s.selSpd ? String(Math.round(s.selSpd)) : null, alt = s.selAlt ? String(Math.round(s.selAlt)) : null; if (!fresh("auto", [m, spd, hdg, alt, s.fma?.ap, s.fma?.fd].join())) return;
    g.clearRect(0, 0, 1600, 160); cell(10, "SPD", spd); cell(394, "HDG", hdg); cell(778, "ALT", alt);
    const has = (i, t) => String(m[i] ?? "").startsWith(t); [["AP", s.fma?.ap], ["FD", s.fma?.fd], ["SPD", has(0, "SPD")], ["HDG", has(1, "HDG")], ["ALT", has(2, "ALT")], ["APR", has(1, "LOC") || has(2, "G/S")]].forEach(([t, on], i) => {
      const x = 1036 + i % 3 * 188, y = i < 3 ? 8 : 84; g.fillStyle = "#2b3035"; g.beginPath(); g.roundRect(x, y, 176, 68, 9); g.fill(); g.fillStyle = on ? "#52ff8a" : "#0b0d0e"; g.fillRect(x + 16, y + 52, 144, 7); g.font = font(38, 700); g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = on ? "#52ff8a" : "#e3e8ea"; g.fillText(t, x + 88, y + 29);
    }); panelAP.map.needsUpdate = true;
  };
  return {
    group: root, levers, swing,
    /** Where the throttle's handle is, for the pointer (main.js): its middle in the world, and its size. */
    handle(out) { return levers.throttle.localToWorld(out.set(0, 0.161, 0)); },
    /** hud: draws the standby dials; s: the state as the dials get it; more: running, turning, fixed, fuel, low, lights, electric; paint: the moving map; now [ms] */
    update(hud, s, more, paint, now) {
      const soft = 1 - Math.exp(-clamp(now - (seen ?? now - 1000), 0, 1000) / 90); seen = now; [s.stick[0], s.stick[1], s.pedal || 0].forEach((v, i) => { hand[i] += (v - hand[i]) * soft; });      // a key moves the stick at once, but hands take a moment: only what is drawn, not the controls
      wheels.forEach(({ y, r }) => { r.rotation.z = -hand[0] * 1.15; y.position.z = YOKE[1] + 0.045 * hand[1]; }); pedals.forEach(({ p, k }) => { p.position.z = WALL + 0.12 - 0.035 * k * hand[2]; });
      levers.throttle.rotation.x = swing(s.throttle); levers.mixture.rotation.x = swing(more.running ? 0.94 : 0.03); if (levers.prop) levers.prop.rotation.x = swing(0.94); if (levers.flap) levers.flap.rotation.x = -0.42 + 0.84 * s.flap; trim.group.rotation.x = -s.trim * 9;
      if (gearLever) { const want = s.gearUp ? 0.021 : -0.019, y = gearLever.group.position; y.y += clamp(want - (y.y + 0.327), -0.002, 0.002); if (fresh("gear", s.gearUp)) { const g = gearLights.g; g.clearRect(0, 0, 184, 72); for (const i of [0, 1, 2]) { g.fillStyle = s.gearUp ? "#1d2a20" : "#46ff7e"; g.beginPath(); g.arc(32 + i * 60, 36, 19, 0, 7); g.fill(); } gearLights.map.needsUpdate = true; } }
      if (starter && fresh("run", more.running)) { const g = starter.g; g.clearRect(0, 0, 128, 128); g.lineWidth = 7; g.strokeStyle = more.running ? "#46ff7e" : "#ffb347"; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.stroke(); g.lineWidth = 8; g.lineCap = "round"; g.beginPath(); g.arc(64, 66, 22, -1.0, 4.14); g.moveTo(64, 36); g.lineTo(64, 60); g.stroke(); starter.map.needsUpdate = true; }
      if (fresh("flip", `${more.running}${more.lights}${more.electric}`)) flip.forEach((f, i) => { const on = !more.electric && [true, more.running, false, true, more.lights, false, true, true, false][i]; f.rotation.x = on ? -0.24 : 0.24; });
      const dead = !!more.electric; if (fresh("dead", dead)) { shows.forEach(p => { p.g.fillStyle = "#040506"; p.g.fillRect(0, 0, ...GLASS); p.map.needsUpdate = true; }); }
      if (!dead) windows(s); else if (fresh("auto", "dead")) { panelAP.g.clearRect(0, 0, 1600, 160); panelAP.map.needsUpdate = true; }
      rpm = more.running || more.turning > 0.02 ? 600 * more.turning + 2100 * s.power : 0;
      // the displays take turns, so that no picture has to wait for all of them
      const old = [33, 110, 66].map((every, i) => (now - due[i]) / every), i = old.indexOf(Math.max(...old)); if (old[i] < 1) return; due[i] = now;
      if (i === 0 && !dead) { flightDisplay(shows[0].g, s); shows[0].map.needsUpdate = true; }
      if (i === 1 && !dead && shows[1]) { engineDisplay(shows[1].g, s, { ...more, rpm }, paint); shows[1].map.needsUpdate = true; }
      if (i === 2) dials.forEach((p, n) => { const g = p.g; g.setTransform(1.1, 0, 0, 1.1, 110, 110); g.clearRect(-100, -100, 200, 200); g.fillStyle = "#08090b"; g.beginPath(); g.arc(0, 0, 100, 0, 7); g.fill(); g.textAlign = "center"; g.textBaseline = "middle"; g.lineCap = "butt"; g.save(); round[n](hud, g, s); g.restore(); p.map.needsUpdate = true; });
    },
  };
}

// Ready aircraft drawn from FlightGear models (GPL, each in its own folder under aircraft/), converted by tools/flightgear.py.
// What moves in them (surfaces, wheels, needles, drums) is a node with its rule: which of the simulator's values it follows,
// by which table, about which axis. Everything here is in the model's axes: x aft, y up, z to port, in metres.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const D2R = Math.PI / 180, KT = 0.514444;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), to = (v, want, step) => v + clamp(want - v, -step, step), wrap = d => ((d % 360) + 360) % 360;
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
      if (r.t === "vis") { const q = rule(r.c); moves.push(s => { o.visible = !!q(s); }); }
      else if (r.t === "rot" || r.t === "spin") {
        const q = rule(r.p), a = new THREE.Vector3(...r.a), p = new THREE.Vector3(...r.c); let turn = 0, last = NaN;
        moves.push((s, dt) => { let d = q(s); if (r.t === "spin") d = turn = (turn + d * 6 * dt) % 360; if (d === last || !Number.isFinite(d)) return; last = d; M.makeRotationAxis(axis.copy(a), d * D2R); c.copy(p).applyMatrix4(M); o.matrix.copy(M).setPosition(p.x - c.x, p.y - c.y, p.z - c.z); o.matrixWorldNeedsUpdate = true; });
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

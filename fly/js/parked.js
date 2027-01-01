// Cars, vans, lorries, buses and aircraft that stand on the ground. tools/find_parked.py found them in the aerial photos
// (scenery/<airport>/parked.bin); each stands where the photo shows it and has its colour there, so the picture on the ground
// turns into the object as the pilot comes near. The shapes come from tools/models/ground.py (scenery/ground.bin), each with
// three amounts of detail.
import * as THREE from "three";
import { surface, outline } from "./sky.js";
import { shapes, geometry } from "./airport.js";
import { KINDS } from "./obstacles.js";

const VEHICLES = 7, COLOUR = new THREE.Color();                   // the first kinds are vehicles, the others aircraft
// how far each amount of detail is drawn [m]: for vehicles and for aircraft
const NEAR = [55, 130], MIDDLE = [230, 620], FAR = [900, 7000];

// one program for all shapes: building one holds the picture up, so nothing that differs between them (uStep, uReach) may stand in the text
const VERTEX = {
  head: "uniform float uStep, uReach; attribute vec3 place, face; attribute vec4 paint, iPos, iCol; attribute vec2 iLean; attribute float shine; varying vec2 vShine;",
  main: `float c = cos(iPos.w), s = sin(iPos.w), size = abs(iCol.w), away = distance(iPos.xyz, uEye); vec3 p = place * uStep * size;
    if (iCol.w > 0.) p.y *= 1. - smoothstep(uReach * .86, uReach, away);                                          // at the edge of sight a car rises out of its own picture on the ground
    pos = iPos.xyz + vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z); pos.y += dot(iLean, pos.xz - iPos.xz); nor = vec3(c * face.x - s * face.z, face.y, s * face.x + c * face.z);
    vC = mix(iCol.rgb, vec3(1.), paint.a) * paint.rgb * paint.rgb; vShine = vec2(shine, iCol.w > 0. ? 0. : step(.4, fract(iPos.x * .37 + iPos.z * .61)));`,
};
// paint and glass mirror the sky, more so at a flat angle, and throw back the sun; aprons are lit after dark, and some cabins with them
const FRAGMENT = {
  head: "varying vec2 vShine; uniform float uReach;",
  main: `vec3 ray = normalize(vAir); if (dot(ray, n) > 0.) n = normalize(n - ray * dot(ray, n) * 1.02);
    vec3 back = reflect(ray, n); float flat_ = pow(1. - clamp(-dot(ray, n), 0., 1.), 5.), glass = smoothstep(.9, .97, vShine.x), mirror = vShine.x * (.035 + .5 * flat_) + glass * .05;
    vec3 seen = mix(vec3(.055, .057, .055) * uDay, skyCol(normalize(vec3(back.x, max(back.y, .02), back.z))), smoothstep(-.12, .10, back.y)); float sun = pow(max(dot(back, uSun), 0.), mix(60., 700., vShine.x)) * vShine.x * uDay * (1. - .95 * uRain) * smoothstep(.01, .08, uSun.y);
    #ifdef SHADE
      if (sun > .002) sun *= lightAt(cameraPosition + vAir, .1);
    #endif
    glow = seen * mirror + uSunCol * sun * 1.6; float dark = 1. - smoothstep(0., .45, uDay); if (vShine.y > 0. || uReach > 2000.) glow += dark * mix(c0 * vec3(1., .82, .58) * (.10 + .05 * n.y), vec3(1., .74, .42) * .5, glass * vShine.y); else glow += dark * c0 * vec3(.011, .012, .020) * (.65 + .35 * n.y);      // a car park at night is dark, not black
    glow += (c0 + .03 * vShine.x) * streetLight(cameraPosition.xz + vAir.xz, length(vAir)) * (.45 + .9 * max(n.y, 0.));`,
};

// Under a vehicle hardly any light of the sky arrives. This darkens the ground there, which is also where the photo shows the vehicle itself.
const UNDER = {
  head: "attribute vec2 corner; attribute vec4 iPos, iBox; attribute vec2 iLean; varying vec4 vBox; varying float vHere;",
  main: `float c = cos(iPos.w), s = sin(iPos.w); vec2 p = corner * (iBox.xy + .5); vBox = vec4(p, iBox.xy); vHere = 1. - smoothstep(.7, 1., distance(iPos.xyz, uEye) / uSee);
    pos = iPos.xyz + vec3(c * p.x - s * p.y, .035, s * p.x + c * p.y); pos.y += dot(iLean, pos.xz - iPos.xz); nor = vec3(0., 1., 0.); vC = vec3(0.);`,
}, UNDERSIDE = { head: "varying vec4 vBox; varying float vHere;", main: "vec2 q = abs(vBox.xy) - vBox.zw + .35; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .35; cover = vHere * .82 * (1. - smoothstep(-.3, .42, d)); glow = vec3(0.);" };
const HALF = [[.88, 2.0], [.9, 2.3], [.92, 2.25], [.98, 2.65], [.98, 2.8], [1.2, 4.0], [1.25, 5.9]];      // half the width and length of each kind of vehicle [m]

const MOST = 9000;                                                 // of one kind in view at a time; more than the densest car parks need

export class Parked {
  /** lots: readParked() of obstacles.js. put(N, E): height of the drawn ground. add(geo, mat, shape): puts a mesh into the scene. */
  constructor(lots, put, add, reach) { this.lots = lots; this.put = put; this.add = add; this.reach = reach; this.at = null; }
  async load() {
    const S = await shapes("ground.bin"); if (this.gone) return;
    const many = this.lots.kinds; this.limit = [0, 1].map(() => ({ value: 0 })); const room = (g, k, most, size = 4) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(size * most), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; };
    this.kinds = KINDS.map(({ name }, i) => {
      if (!many[i]) return null; const most = Math.min(MOST, many[i]), air = +(i >= VEHICLES);
      const level = ["", "_mid", "_far"].map((end, l) => {
        const g = geometry(S[name + end], new THREE.InstancedBufferGeometry());
        g.instanceCount = 0; const pos = room(g, "iPos", most), col = room(g, "iCol", most), lean = room(g, "iLean", most, 2), uniforms = { uReach: this.limit[air], uStep: { value: S[name + end].step } };
        const mat = surface(VERTEX, FRAGMENT, uniforms), cast = outline(VERTEX); Object.assign(cast.uniforms = { ...cast.uniforms }, uniforms); const mesh = this.add(g, mat, l ? cast : null); if (!l) cast.dispose(); return { g, pos, col, lean, mesh, n: 0 };      // what is close throws the shadow of its middle shape
      });
      // the middle shape also throws the shadow of everything that is close
      const all = new THREE.InstancedBufferGeometry(); for (const k of ["place", "face", "paint", "shine"]) all.setAttribute(k, level[1].g.attributes[k]); all.setIndex(level[1].g.index); const pos = room(all, "iPos", most), col = room(all, "iCol", most), lean = room(all, "iLean", most, 2); all.instanceCount = 0; level[1].mesh.userData.cast.geometry = all;
      return { level, all: { g: all, pos, col, lean, n: 0 } };
    });
    const g = new THREE.InstancedBufferGeometry(), most = Math.min(2 * MOST, Math.max(1, many.slice(0, VEHICLES).reduce((a, b) => a + b))); g.setAttribute("corner", new THREE.Float32BufferAttribute([-1, -1, -1, 1, 1, 1, 1, -1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
    this.see = { value: 0 }; const pos = room(g, "iPos", most), col = room(g, "iBox", most), lean = room(g, "iLean", most, 2), m = surface({ ...UNDER, head: UNDER.head + " uniform float uSee;" }, UNDERSIDE, { uSee: this.see }); m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -2;
    this.under = { g, pos, col, lean, n: 0, mesh: this.add(g, m, null) };
    this.at = null;
  }
  /** Height and slope of the ground it stands on: looked up when the camera first comes near, as there are tens of thousands. */
  settle(o) {
    o.y = this.put(o.N, o.E); const car = o.kind < VEHICLES, d = car ? 2 : 5; o.lean = [(this.put(o.N, o.E + d) - this.put(o.N, o.E - d)) / 2 / d, (this.put(o.N - d, o.E) - this.put(o.N + d, o.E)) / 2 / d]; if (o.c) return;
    COLOUR.setRGB(o.r, o.g, o.b, THREE.SRGBColorSpace); o.c = [COLOUR.r, COLOUR.g, COLOUR.b, car ? o.size : -o.size]; if (car) o.box = [HALF[o.kind][0], HALF[o.kind][1] * o.size, 0, 0];
  }
  /** These stand somewhere else now. */
  moved(list) { for (const o of list) this.settle(o); this.at = null; }
  /** Sorts what the camera sees into its amounts of detail. Returns true when something changed for the shadows, which also come from what stands behind it. */
  update(camera) {
    if (!this.kinds) return false; camera.updateMatrixWorld(); const p = camera.position, e = camera.matrixWorld.elements, m = camera.projectionMatrix.elements, half = Math.atan(Math.hypot((1 + Math.abs(m[8])) / m[0], (1 + Math.abs(m[9])) / m[5]));      // the picture may lie off the middle (setViewOffset)
    const moved = !this.at || Math.hypot(p.x - this.at.x, p.y - this.at.y, p.z - this.at.z) >= 9, [x, y, z] = [-e[8], -e[9], -e[10]], to = this.to; if (!moved && to[0] * x + to[1] * y + to[2] * z > Math.cos(.14) && half < to[3] + .05) return false;
    this.to = [x, y, z, half]; const edge = half + .25, wide = edge < Math.PI / 2 ? Math.cos(edge) : -2;      // seen: inside a cone a little wider than the picture, so that small turns need no new sorting
    if (moved) this.at = p.clone(); const R = this.reach(), lim = this.limit; lim[0].value = FAR[0] * R; lim[1].value = FAR[1]; this.see.value = MIDDLE[0] * R; this.under.n = 0; for (const k of this.kinds) if (k) { k.all.n = 0; for (const l of k.level) l.n = 0; }
    const enter = (l, o, c) => { if (l.n >= l.pos.count) return; const n = l.n++, q = 4 * n, a = l.pos.array; a[q] = o.E; a[q + 1] = o.y; a[q + 2] = -o.N; a[q + 3] = o.turn; l.col.array.set(c, q); l.lean.array.set(o.lean, 2 * n); };
    const place = o => {
      if (o.y === undefined) this.settle(o); const air = +(o.kind >= VEHICLES), d = Math.hypot(p.x - o.E, p.y - o.y, p.z + o.N) / (air ? Math.max(1, o.size) : 1); if (d > lim[air].value) return; const k = this.kinds[o.kind], m = d < NEAR[air] * R ? 0 : d < MIDDLE[air] * R ? 1 : 2;
      const a = o.E - p.x, b = o.y - p.y, f = -o.N - p.z, off = air ? 45 : 16; if (a * x + b * y + f * z > wide * Math.hypot(a, b, f) - off) enter(k.level[m], o, o.c); if (m < 2) { enter(k.all, o, o.c); if (!air) enter(this.under, o, o.box); }
    };
    if (p.y - this.put(-p.z, p.x) < lim[0].value) for (const l of this.lots.around(-p.z, p.x, lim[0].value)) for (const o of l) place(o);
    for (const o of this.lots.planes) place(o);
    const send = l => { l.g.instanceCount = l.n; if (l.mesh) l.mesh.visible = l.n > 0; if (l.n) for (const a of [l.pos, l.col, l.lean]) { a.clearUpdateRanges(); a.addUpdateRange(0, a.itemSize * l.n); a.needsUpdate = true; } };
    for (const k of this.kinds) if (k) { k.level.forEach(send); send(k.all); if (k.all.n) k.level[1].mesh.visible = true; } send(this.under);
    this.under.mesh.visible = this.kinds.find(k => k).level[1].mesh.visible = true;                                  // drawn even when empty: then their shaders are built with all others, not when the first car comes near
    return moved;
  }
  dispose() { this.gone = true; this.kinds?.forEach(k => k?.all.g.dispose()); }
}

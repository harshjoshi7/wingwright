// Everything that shines after dark: how a lamp looks from near and far, the lamps of the aircraft, and the street lamps.
// A lamp is two things. Close by it is a fixture with glowing glass, drawn as a solid object by its owner. From further away the
// eye only sees a point with glare around it, and how large the glare is depends on the light that arrives: on the lamp's
// strength, its beam, and the distance. That second part is the class Lamps, one draw call for any number of them.
import * as THREE from "three";
import { AIR, surface } from "./sky.js";
import { curvatureDrop } from "./geo.js";
import { many } from "./airport.js";
import { unzip } from "./terrain.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ points of light
const POINT = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  vertexShader: `attribute vec3 hue; attribute vec4 aim; attribute vec2 power; uniform float uDay, uHaze, uPix, uGlare, uRain; varying vec3 vC; varying vec4 vK;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vec3 w = (modelMatrix * vec4(position, 1.)).xyz, to = cameraPosition - w; float d = max(length(to), .3), lobe = 1.; to /= d;
      // the beam. aim.w: 0 all round; above 0 a beam, the larger the narrower; below 0 the same both ways; above 100 a sector that ends sharply, 200 + cosine of half its width
      float c = dot(to, mat3(modelMatrix) * aim.xyz);
      if (aim.w > 100.) lobe = smoothstep(aim.w - 200.06, aim.w - 199.94, c);
      else if (aim.w > 0.) lobe = (.02 + .98 * pow(max(c, 1e-3), aim.w)) * smoothstep(-.25, .15, c);
      else if (aim.w < 0.) lobe = .2 + .8 * pow(max(abs(c), 1e-3), -aim.w);
      // the light that arrives, and how strong it seems: the eye takes a thousand times the light for about sixteen times the brightness
      float much = power.x * lobe / (d * d) * exp(-d * (uHaze * 1.2 + .0006 * uRain)) * mix(15000., 45., smoothstep(.05, .75, uDay)), seen = pow(max(much, 1e-9), .4);
      float glass = power.y * uPix / d, core = max(glass, .0011 * uPix), glare = uPix * .0021 * seen / (1. + .026 * seen), size = max(core * 1.6, glare);
      gl_PointSize = 2. * size + 2.; vC = hue;
      vK = vec4((size + 1.) / core, min(seen, uGlare > 1. ? 5. : 1.4) * min(1., seen * 1.6), smoothstep(1., 2.5, glare / core) * min(1., seen * .5), size + 1.);
      w += to * min(min(.04 * d + .05, d * .5), 12.);                       // in front of what it is fixed to, or the ground would cut the glare in half
      gl_Position = seen < .05 ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(w, 1.);
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `varying vec3 vC; varying vec4 vK;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec2 q = gl_PointCoord * 2. - 1.; float r = length(q); if (r > 1.) discard;
      float c = r * vK.x, core = exp(-c * 2.3), veil = 1. / (1. + c * c * .55), rim = (1. - r) * (1. - r);
      vec3 white = mix(vC, vec3(1.), .55);                                          // the brightest spot of a coloured lamp looks almost white
      gl_FragColor = vec4(white * core * vK.y + vC * veil * vK.z * .55, 1.);
      #include <colorspace_fragment>
      gl_FragColor.rgb *= rim;                                                      // after the conversion: in the dark the eye finds the faintest edge
    }` };
let material = null;
const points = () => material ??= new THREE.ShaderMaterial({ uniforms: AIR, ...POINT });

/** Lamps as points with glare. add(place, colour, candela, { aim, lobe, glass }) returns its number. */
export class Lamps {
  constructor() { this.rows = []; this.mesh = new THREE.Points(new THREE.BufferGeometry(), points()); this.mesh.frustumCulled = false; this.mesh.renderOrder = 12; this.mesh.visible = false; }
  /** aim: where the beam points, lobe: its width as in the shader above, glass: radius of the glass [m]. */
  add(p, colour, candela, { aim = [0, 1, 0], lobe = 0, glass = 0.05 } = {}) { const c = new THREE.Color(colour); this.rows.push([p[0], p[1], p[2], c.r, c.g, c.b, ...aim, lobe, candela, glass]); return this.rows.length - 1; }
  /** Hands the list to the graphics card. Later changes go through place(), light() and sent(). */
  build() {
    const g = this.mesh.geometry, col = (a, b) => new THREE.BufferAttribute(new Float32Array(this.rows.flatMap(r => r.slice(a, b))), b - a);
    for (const [k, a, b] of [["position", 0, 3], ["hue", 3, 6], ["aim", 6, 10], ["power", 10, 12]]) g.setAttribute(k, col(a, b)); this.mesh.visible = this.rows.length > 0; return this;
  }
  place(i, v) { this.mesh.geometry.attributes.position.setXYZ(i, v.x, v.y, v.z); }
  aim(i, v) { const a = this.mesh.geometry.attributes.aim; a.setXYZ(i, v.x, v.y, v.z); }
  hue(i, r, g, b) { this.mesh.geometry.attributes.hue.setXYZ(i, r, g, b); }
  power(i, candela) { this.mesh.geometry.attributes.power.setX(i, candela); }
  sent(...names) { for (const n of names) this.mesh.geometry.attributes[n].needsUpdate = true; }
  dispose() { this.mesh.geometry.dispose(); }
}

// ------------------------------------------------------------------ fixtures
/** Puts simple solids together: each with its colour; shine: how much of it is glowing glass, 0 to 1. Corners as airport.js wants them. */
export class Solid {
  constructor() { this.place = []; this.face = []; this.paint = []; this.shine = []; }
  add(g, colour, { at = [0, 0, 0], turn = [0, 0, 0], shine = 0 } = {}) {
    g = g.index ? g.toNonIndexed() : g; g.applyMatrix4(new THREE.Matrix4().compose(V(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), V(1, 1, 1)));
    const p = g.attributes.position.array, n = g.attributes.normal.array; for (let i = 0; i < p.length; i += 3) { this.place.push(p[i], p[i + 1], p[i + 2]); this.face.push(n[i], n[i + 1], n[i + 2]); this.paint.push(...colour.map(Math.sqrt), 1); this.shine.push(shine); }
    g.dispose(); return this;
  }
  rod(r0, r1, y0, y1, colour, more = {}) { const [x = 0, y = 0, z = 0] = more.at ?? []; return this.add(new THREE.CylinderGeometry(r1, r0, y1 - y0, more.n ?? 8), colour, { ...more, at: [x, y + (y0 + y1) / 2, z] }); }
  /** Many of them. places: [x, y, z, turn] each; colours: that of the glass, [r, g, b] each; more: uniforms for the vertex code. */
  crowd(places, colours, tall = "") {
    const g = new THREE.InstancedBufferGeometry(), f = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n), n = places.length / 4;
    g.setAttribute("place", f(this.place, 3)); g.setAttribute("position", g.attributes.place); g.setAttribute("face", f(this.face, 3)); g.setAttribute("paint", f(this.paint, 4)); g.setAttribute("shine", f(this.shine, 1));
    g.setAttribute("iPos", new THREE.InstancedBufferAttribute(new Float32Array(places), 4)); g.setAttribute("iCol", new THREE.InstancedBufferAttribute(new Float32Array(colours), 3)); g.instanceCount = n;
    const m = new THREE.Mesh(g, glassy(tall)); m.frustumCulled = false; return m;
  }
}
const GLASS = "glow = vGlass * vShine * mix(1., .55, uDay) * mix(.9, 3.2, smoothstep(.35, .95, abs(dot(n, normalize(vAir))))) * (uGlare > 1. ? 1. : .5); glow += vGlass * vShine * .05;";
/** A material for fixtures whose glass glows in the colour iCol, brightest where one looks straight into it. */
function glassy(tall = "") {
  const shape = many(1), v = { head: "attribute float shine; varying float vShine; varying vec3 vGlass;" + shape.head, main: `vShine = shine; vGlass = iCol; ${shape.main.replace("vec3 p = place", `vec3 at = place; ${tall} vec3 p = at`)} vC = paint.rgb * paint.rgb;` };
  return surface(v, { head: "varying float vShine; varying vec3 vGlass; uniform float uGlare;", main: GLASS });
}
/** The same for a shape of airport.bin. test: which of its corners are glass, in the vertex code. */
export function lantern(geo, step, places, colours, test) {
  const n = places.length / 4; geo.setAttribute("iPos", new THREE.InstancedBufferAttribute(new Float32Array(places), 4)); const c = new THREE.InstancedBufferAttribute(new Float32Array(colours), 3); geo.setAttribute("iCol", c); geo.instanceCount = n;
  const shape = many(step), m = new THREE.Mesh(geo, surface({ head: "varying float vShine; varying vec3 vGlass;" + shape.head, main: `${shape.main} vC = paint.rgb * paint.rgb; vShine = ${test} ? 1. : 0.; vGlass = iCol;` }, { head: "varying float vShine; varying vec3 vGlass; uniform float uGlare;", main: GLASS }));
  m.frustumCulled = false; return m;
}
const STEEL = [0.34, 0.35, 0.36], YELLOW = [0.62, 0.36, 0.02], LENS = [0.5, 0.52, 0.52];
/** A lamp let into the pavement: a flat steel ring with a shallow dome; the light leaves through a slot to the north (turn 0). */
export const inset = () => new Solid().rod(0.155, 0.13, -0.02, 0.018, STEEL, { n: 20 }).rod(0.1, 0.07, 0.018, 0.034, [0.2, 0.2, 0.21], { n: 16 }).add(new THREE.SphereGeometry(0.028, 10, 6), LENS, { at: [-0.032, 0.026, -0.078], shine: 1 }).add(new THREE.SphereGeometry(0.028, 10, 6), LENS, { at: [0.032, 0.026, -0.078], shine: 1 });
/** A lamp of the approach lights on its pole, aimed north (turn 0) and 6 degrees up. The pole is long enough for uneven ground. */
export const approach = () => new Solid().rod(0.03, 0.03, -3.5, -0.12, YELLOW).add(new THREE.BoxGeometry(0.05, 0.14, 0.05), YELLOW, { at: [0, -0.1, 0] }).add(new THREE.CylinderGeometry(0.1, 0.055, 0.17, 16), YELLOW, { turn: [-Math.PI / 2 + 0.1, 0, 0] }).add(new THREE.CircleGeometry(0.088, 16), LENS, { at: [0, 0.009, -0.0865], turn: [0.1, Math.PI, 0], shine: 1 });

// ------------------------------------------------------------------ the aircraft's own lamps
// Who carries what. Warplanes of the 1940s and the Cub have position lights only; gliders too. land: share of the half span where the
// landing light sits in the leading edge. tip, tail, beacon: where the 3D model already has the glass [m, body axes, right side];
// measured on the models. There only the light is added, everywhere else the whole fixture.
const FIT = {
  c172p: { tip: [0.19, 5.645, -0.84], tail: [-5.725, 0, -1.592], beacon: [-5.131, 0, -1.63] }, dr400: { tip: [0.042, 4.355, -0.055] }, dhc6: { tip: [0.122, 9.775, -1.204], beacon: [-8.625, 0, -3.67], size: 1.25 },
  a320: { tail: [-21.325, 0, -1.701], land: 0.17, size: 1.7 }, f16: { beacon: [-5.598, 0, -3.22], land: 0 }, c101: { tip: [-0.322, 5.285, 0.002], tail: [-6.16, 0, -2.444], beacon: [-5.795, 0, -2.63], land: 0 },
  spitfire: { tip: [0.2, 5.48, -0.027], tail: [-6.498, 0, -1.129], strobe: false, beacon: false, land: 0 }, p51d: { tip: [-0.213, 5.655, -0.06], tail: [-6.722, 0, -0.45], strobe: false, beacon: false, land: 0.5 },
  cub: { strobe: false, beacon: false, land: 0 }, ask21: { strobe: false, beacon: false, land: 0 },
};
const RED = [1, 0.03, 0.015], GREEN = [0.02, 1, 0.22], WHITE = [1, 0.93, 0.82], FLASH = [0.86, 0.93, 1];

/** Several plain shapes as one, so that the graphics card is asked once. */
const one = parts => { const p = parts.flatMap(g => [...g.toNonIndexed().attributes.position.array]), g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); return g; };

export class AircraftLamps {
  /** plane: the drawn aircraft; id: of a ready one, or null; glider. */
  constructor(scene, plane, id, glider) {
    this.plane = plane; this.fit = { strobe: !glider, beacon: !glider, land: glider ? 0 : 0.5, size: 1, ...FIT[id] }; this.group = new THREE.Group(); scene.add(this.group); this.group.visible = false; this.list = []; this.lamps = new Lamps(); scene.add(this.lamps.mesh); this.v = V(0, 0, 0); this.q = new THREE.Quaternion();
  }
  /** Finds the places on the finished aircraft. Every lamp keeps to the nearest corner of the skin, so it follows a bending wing or a moving rudder. */
  find() {
    const { plane } = this, skins = [], m = new THREE.Matrix4(); plane.updateMatrixWorld(true); const back = plane.matrixWorld.clone().invert(), v = V(0, 0, 0), lo = V(1e9, 1e9, 1e9), hi = V(-1e9, -1e9, -1e9);
    plane.traverseVisible(o => {
      const g = o.isMesh && !o.userData.blur && !o.material.transparent && o.geometry, a = g && g.attributes.position; if (!a) return; m.multiplyMatrices(back, o.matrixWorld); const p = new Float32Array(3 * a.count);
      for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(m); p[3 * i] = v.x; p[3 * i + 1] = v.y; p[3 * i + 2] = v.z; lo.min(v); hi.max(v); } skins.push({ o, a, p, index: g.index });
    });
    // where the skin crosses the plane `axis` = at: f gets every crossing point and the mesh it is on
    const cut = (axis, at, f) => { for (const s of skins) { const n = s.index ? s.index.count : s.a.count, { p } = s; for (let t = 0; t < n; t += 3) for (let e = 0; e < 3; e++) { const i = 3 * (s.index ? s.index.getX(t + e) : t + e), j = 3 * (s.index ? s.index.getX(t + (e + 1) % 3) : t + (e + 1) % 3), a = p[i + axis] - at, b = p[j + axis] - at; if (a * b >= 0) continue; const k = a / (a - b); f([0, 1, 2].map(x => p[i + x] + k * (p[j + x] - p[i + x])), s); } } };
    const most = (axis, at, value) => { let top = -1e9; const all = []; cut(axis, at, q => { const e = value(q); all.push([e, q]); top = Math.max(top, e); }); const best = all.filter(r => r[0] > top - 0.006).map(r => r[1]); return best.length ? [0, 1, 2].map(k => (Math.min(...best.map(q => q[k])) + Math.max(...best.map(q => q[k]))) / 2) : null; };      // the middle where several are as far out, as on a flat end
    const fix = at => { let d = 1e9, best = null; for (const s of skins) for (let i = 0; i < s.a.count; i++) { const e = (s.p[3 * i] - at[0]) ** 2 + (s.p[3 * i + 1] - at[1]) ** 2 + (s.p[3 * i + 2] - at[2]) ** 2; if (e < d) { d = e; best = [s, i]; } } const [s, i] = best, off = V(...at).sub(v.fromArray(s.p, 3 * i)); return { o: s.o, a: s.a, i, off }; };
    const k = this.fit.size;
    for (const side of [-1, 1]) {
      const end = side < 0 ? -lo.y : hi.y; let front = -1e9, rear = 1e9; cut(1, side * (end - 0.07 * k), q => { front = Math.max(front, q[0]); rear = Math.min(rear, q[0]); });
      const at = front > -1e9 && most(0, front - 0.3 * Math.min(front - rear, 1.2), q => side * q[1]); const own = this.fit.tip && [this.fit.tip[0], side * this.fit.tip[1], this.fit.tip[2]]; if (own) this.put("tip", own, side, fix(own), true); if (at && (!own || this.fit.strobe)) this.put(own ? "strobe" : "tip", at, side, fix(at));
      const l = this.fit.land && most(1, side * this.fit.land * end, q => q[0]); if (l) this.put("land", l, side, fix(l));
    }
    let tail = this.fit.tail, end = -1e9; if (!tail) for (const s of skins) for (let i = 0; i < s.a.count; i++) { const e = -s.p[3 * i] - 0.2 * Math.abs(s.p[3 * i + 1]); if (e > end) { end = e; tail = [...s.p.subarray(3 * i, 3 * i + 3)]; } } this.put("tail", tail, 0, fix(tail), !!this.fit.tail);
    if (Array.isArray(this.fit.beacon)) this.put("beacon", this.fit.beacon, 0, fix(this.fit.beacon), true); else if (this.fit.beacon) { let top = 1e9, at = null; for (const s of skins) for (let i = 0; i < s.a.count; i++) if (s.p[3 * i] < lo.x + 0.3 * (hi.x - lo.x) && s.p[3 * i + 2] < top) { top = s.p[3 * i + 2]; at = [...s.p.subarray(3 * i, 3 * i + 3)]; } if (at) { const ridge = most(0, at[0] - 0.12 * k, q => -q[2]); this.put("beacon", ridge && ridge[2] - top < 0.1 ? ridge : at, 0, fix(at)); } }
    this.lamps.build(); this.ready = true;
  }
  /** bare: the model has the housing and the glass. */
  put(kind, at, side, hold, bare = false) {
    const k = this.fit.size * (bare ? 0.62 : 1), g = new THREE.Group(), on = { kind, side, hold, g, k, glass: [], no: {} }; this.group.add(g); this.list.push(on);
    const shell = new THREE.MeshStandardMaterial({ color: 0x8f9499, roughness: 0.35, metalness: 0.7 }), glass = (hue, geo, more = {}) => { const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(...hue).multiplyScalar(0.5), roughness: 0.08, metalness: 0, transparent: true, opacity: 0.62, emissive: new THREE.Color(...hue), emissiveIntensity: 0, depthWrite: false }), o = new THREE.Mesh(geo, m); o.renderOrder = 11; g.add(o); on.glass.push(m); return Object.assign(o, more); };
    const led = (hue, geo) => { const m = new THREE.MeshBasicMaterial({ toneMapped: false }), o = new THREE.Mesh(geo, m); m.userData.hue = hue.map(x => 0.35 + 0.65 * x); g.add(o); (on.led ??= []).push(m); return o; }, solid = geo => { const o = new THREE.Mesh(geo, shell); if (!bare) g.add(o); return o; };
    const drop = (x, y, z) => { const s = new THREE.SphereGeometry(1, 20, 12); s.scale(x * k, y * k, z * k); return s; }, lamp = (hue, cd, more) => this.lamps.add([0, 0, 0], new THREE.Color(...hue), cd, more), body = { glass: 0.018 * k };
    if (kind === "tip") {                                          // a teardrop on the wing tip: coloured glass in front, clear glass for the flash behind it
      const hue = side < 0 ? RED : GREEN; solid(drop(0.115, 0.022, 0.024)).position.x = -0.02 * k; glass(hue, drop(0.062, 0.036, 0.024)).position.set(0.035 * k, side * 0.012 * k, 0); const e = led(hue, new THREE.BoxGeometry(0.05 * k, 0.012 * k, 0.014 * k)); e.position.set(0.035 * k, side * 0.02 * k, 0);
      on.no.nav = lamp(hue, 60, { ...body, lobe: 200 + Math.cos(56 * Math.PI / 180) });
      if (this.fit.strobe && !bare) { glass([0.9, 0.95, 1], drop(0.045, 0.032, 0.022)).position.set(-0.06 * k, side * 0.012 * k, 0); on.no.flash = lamp(FLASH, 1, { ...body, glass: 0.03 * k }); const f = led(FLASH, new THREE.BoxGeometry(0.04 * k, 0.01 * k, 0.01 * k)); f.position.set(-0.06 * k, side * 0.02 * k, 0); f.material.userData.flash = true; }
    } else if (kind === "strobe") {
      solid(drop(0.085, 0.02, 0.022)).position.x = -0.015 * k; glass([0.9, 0.95, 1], drop(0.055, 0.034, 0.024)).position.y = side * 0.012 * k; on.no.flash = lamp(FLASH, 1, { glass: 0.03 * k }); const f = led(FLASH, new THREE.BoxGeometry(0.05 * k, 0.01 * k, 0.01 * k)); f.position.y = side * 0.02 * k; f.material.userData.flash = true; on.glass[0].userData.flash = true;
    } else if (kind === "tail") {
      solid(new THREE.CylinderGeometry(0.024 * k, 0.03 * k, 0.03 * k, 16).rotateZ(Math.PI / 2)); glass(WHITE, drop(0.03, 0.024, 0.024)).position.x = -0.018 * k; led(WHITE, drop(0.01, 0.01, 0.01)).position.x = -0.022 * k; on.no.nav = lamp(WHITE, 45, { ...body, lobe: 200 + Math.cos(70 * Math.PI / 180) });
    } else if (kind === "beacon") {
      solid(new THREE.CylinderGeometry(0.045 * k, 0.05 * k, 0.03 * k, 18).rotateX(Math.PI / 2)).position.z = -0.005 * k; glass(RED, drop(0.04, 0.04, 0.062)).position.z = -0.03 * k; led(RED, new THREE.CylinderGeometry(0.012 * k, 0.012 * k, 0.05 * k, 8).rotateX(Math.PI / 2)).position.z = -0.04 * k; on.no.beacon = lamp(RED, 1, { ...body, glass: 0.03 * k });
    } else {                                                       // landing light: lenses behind a clear cover in the leading edge
      solid(new THREE.CylinderGeometry(0.066 * k, 0.05 * k, 0.05 * k, 20).rotateZ(-Math.PI / 2)).position.x = -0.012 * k; led(WHITE, one([[0, 0], [0.034, 0], [-0.034, 0], [0.017, 0.029], [-0.017, 0.029], [0.017, -0.029], [-0.017, -0.029]].map(([y, z]) => new THREE.CircleGeometry(0.0135 * k, 12).rotateY(Math.PI / 2).translate(0.0145 * k, y * k, z * k))));
      glass([0.9, 0.95, 1], new THREE.SphereGeometry(0.064 * k, 20, 8, 0, 2 * Math.PI, 0, Math.PI / 2).rotateZ(-Math.PI / 2).scale(0.5, 1, 1)).position.x = 0.012 * k; on.no.land = lamp(WHITE, 1, { lobe: 24, glass: 0.055 * k });
    }
  }
  /** on: there is power; lost: side of a wing that broke off; beam: 0 to 1, the landing light; t: time [s]. */
  update(on, lost, inside, beam, t) {
    const { plane, lamps, v, q } = this, P = AIR.uLampP.value, C = AIR.uLampC.value, show = plane.visible; if (!this.ready && show) this.find(); this.group.visible = lamps.mesh.visible = show; AIR.uLampOn.value = 0; if (!show) return;
    const w = t % 1.2, flash = on && (w < 0.05 || (w > 0.15 && w < 0.2)) ? 1 : 0, b = (t + 0.55) % 1.1, beat = on ? Math.exp(-(((b - 0.12) / 0.07) ** 2)) : 0, dark = 1 - Math.min(1, AIR.uDay.value / 0.5), bodyQ = plane.quaternion; C.forEach(c => c.setRGB(0, 0, 0));
    for (const l of this.list) {
      const gone = l.side && l.side === lost || inside && !l.side; l.g.visible = !gone; const { o, a, i, off } = l.hold; o.updateWorldMatrix(true, false); l.g.quaternion.copy(bodyQ); v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); l.g.position.copy(v).add(q_(off, bodyQ)); const hot = AIR.uGlare.value > 1 ? 4 : 1, live = on && !gone ? 1 : 0;
      const at = (n, out) => { v.set(...out).multiplyScalar(l.k).applyQuaternion(bodyQ).add(l.g.position); lamps.place(n, v); return v; }, set = (n, cd, dir) => { lamps.power(n, cd); if (dir) lamps.aim(n, v.set(...dir).applyQuaternion(bodyQ)); };
      const level = l.kind === "tip" || l.kind === "tail" ? live : l.kind === "beacon" ? live * beat : live * beam, slot = l.side && l.kind !== "land" ? (l.side < 0 ? 0 : 1) : l.kind === "tail" ? 2 : 3;
      l.glass.forEach((m, k) => { m.emissiveIntensity = (k || m.userData.flash ? flash * live : level) * (l.kind === "land" ? 0.25 : 0.85); }); l.led?.forEach(m => { const e = m.userData.flash ? flash * live : level, h = m.userData.hue; m.color.setRGB(...h.map(x => x * (0.1 + e * hot))); });
      if (l.kind === "tip") { const red = l.side < 0, s = l.side, c = C[slot]; P[slot].copy(at(l.no.nav, [0.04, s * 0.035, 0])); set(l.no.nav, 60 * live, [0.574, s * 0.819, 0]); c.setRGB(...(red ? RED : GREEN)).multiplyScalar(0.16 * live * dark); }
      else if (l.kind === "tail") { P[slot].copy(at(l.no.nav, [-0.045, 0, 0])); set(l.no.nav, 45 * live, [-1, 0, 0]); C[slot].setRGB(...WHITE).multiplyScalar(0.12 * live * dark); }
      else if (l.kind === "beacon") { P[slot].copy(at(l.no.beacon, [0, 0, -0.07])); set(l.no.beacon, 260 * beat * live); C[slot].setRGB(...RED).multiplyScalar(1.1 * beat * live * dark); }
      else if (l.kind === "land") { at(l.no.land, [0.04, 0, 0]); set(l.no.land, 26000 * beam * live, [0.998, 0, 0.06]); }
    }
    for (const l of this.list) if (l.no.flash !== undefined) {
      const live = on && l.side !== lost ? flash : 0, e = live * dark, c = C[l.side < 0 ? 0 : 1]; lamps.place(l.no.flash, v.set(l.kind === "tip" ? -0.06 : 0, l.side * 0.035, 0).multiplyScalar(l.k).applyQuaternion(bodyQ).add(l.g.position)); lamps.power(l.no.flash, 900 * live); c.r += 1.9 * e; c.g += 2.1 * e; c.b += 2.3 * e;
    }
    AIR.uLampOn.value = on && dark > 0 ? 1 : 0; AIR.uLampAt.value.copy(plane.position); lamps.sent("position", "aim", "power");
  }
}
const _q = V(0, 0, 0), q_ = (off, q) => _q.copy(off).applyQuaternion(q);

// ------------------------------------------------------------------ street lamps
// Real streets (tools/build_streets.py). Three things are made of one list: points with glare as far as one can see, posts with a
// glowing head close by, and a map of the light on the ground, which the ground and the house walls read. The map has two parts side by side:
// left the whole area, right the surroundings of the camera, sharp enough for single pools of light.
const SODIUM = [1, 0.56, 0.22], LED = [1, 0.83, 0.62], COOL = [0.84, 0.92, 1];
const WIDE = 20480, CLOSE = 1300, HIGH = [6.2, 9, 17];
const SPLAT = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
  vertexShader: "attribute vec3 hue; attribute vec2 shape; uniform vec4 uView; varying vec3 vC; void main() { vec2 p = (position.xz - uView.xy) / uView.z; gl_Position = vec4(p, 0., 1.); float r = shape.x / uView.z * uView.w, s = max(r, 1.5); gl_PointSize = 2. * s; vC = hue * shape.y * (r * r) / (s * s); }",
  fragmentShader: "varying vec3 vC; void main() { float r = length(gl_PointCoord * 2. - 1.); if (r > 1.) discard; float k = 1. - r * r; gl_FragColor = vec4(vC * k * k / (1. + 2.5 * r * r), 1.); }" };
const post = () => new Solid().rod(0.1, 0.05, -1.2, 1, [0.2, 0.21, 0.21]).rod(0.13, 0.12, -0.3, 0.14, [0.2, 0.21, 0.21]).add(new THREE.BoxGeometry(0.06, 0.06, 1.35), [0.2, 0.21, 0.21], { at: [0, 2, -0.62] }).add(new THREE.BoxGeometry(0.28, 0.09, 0.62), [0.24, 0.25, 0.26], { at: [0, 2.02, -1.45] }).add(new THREE.PlaneGeometry(0.22, 0.52).rotateX(Math.PI / 2), LENS, { at: [0, 1.97, -1.45], shine: 1 });

export class Streets {
  constructor(scene, land, small) { this.scene = scene; this.land = land; this.small = small; this.extra = []; this.size = small ? 1024 : 2048; AIR.uStreetAt.value.set(0, 0, CLOSE, 0); }
  /** town: picture of the built-up area, { width, data } with the town in its third channel. stands: [x, y, z, turn] of parked airliners, which get floodlights. */
  async load(town, stands = []) {
    const b = await files.get(`${this.land.dir}streets.bin`).then(unzip), n = new Uint32Array(b, 0, 1)[0], E = new Int16Array(b, 4, n), N = new Int16Array(b, 4 + 2 * n, n), turn = new Uint8Array(b, 4 + 4 * n, n), kind = new Uint8Array(b, 4 + 5 * n, n), L = [];
    for (let i = 0; i < n; i++) { const h = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1; L.push([E[i] / 2, N[i] / 2, turn[i] / 128 * Math.PI, kind[i], kind[i] ? (h < 0.75 ? LED : SODIUM) : h < 0.55 ? SODIUM : LED]); }
    for (let i = 0; i < stands.length; i += 4) { const t = stands[i + 3], c = Math.cos(t), s = Math.sin(t); for (const x of [-24, 24]) L.push([stands[i] + c * x + s * 30, -(stands[i + 2] + s * x - c * 30), 0, 2, COOL]); }
    // beyond the streets of the file: a few lamps wherever the map shows a town
    const w = town.width, px = 2 * WIDE / w, edge = (i, j) => town.data[4 * (j * w + i) + 2] > 110 && Math.max(Math.abs((i + 0.5) * px - WIDE), Math.abs(WIDE - (j + 0.5) * px)) > 15000; let many = 0; for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) if (edge(i, j)) many++; const share = Math.min(0.3, 9000 / Math.max(1, many)); for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) if (edge(i, j)) { const e = (i + 0.5) * px - WIDE, o = WIDE - (j + 0.5) * px, h = Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1; if (h < share) L.push([e + 60 * (h / share - 0.5), o + 90 * (h / share * 7 % 1 - 0.5), 0, 0, h < share * 0.5 ? SODIUM : LED]); }
    const m = L.length, pos = new Float32Array(3 * m), hue = new Float32Array(3 * m), aim = new Float32Array(4 * m), power = new Float32Array(2 * m), shape = new Float32Array(2 * m);
    for (let i = 0; i < m; i++) {
      if (i % 2500 === 2499) { await new Promise(ok => setTimeout(ok, 0)); } if (this.gone) return;              // in small steps, or the picture would stand still
      const [e, o, t, k, c] = L[i], reach = k < 2 ? 1.45 : 0, x = e + Math.sin(t) * reach, z = -(o + Math.cos(t) * reach); L[i].y = this.land.raw(o, e) - curvatureDrop(o, e);
      pos.set([x, L[i].y + HIGH[k] - 0.1, z], 3 * i); hue.set(c, 3 * i); aim.set([0, -1, 0, 0], 4 * i); power.set([[130, 260, 1100][k], [0.13, 0.16, 0.3][k]], 2 * i); shape.set([[17, 24, 62][k], [0.34, 0.42, 0.5][k]], 2 * i);
    }
    this.list = L; const g = this.geo = new THREE.BufferGeometry(); for (const [name, a, k] of [["position", pos, 3], ["hue", hue, 3], ["aim", aim, 4], ["power", power, 2]]) g.setAttribute(name, new THREE.BufferAttribute(a, k)); this.mesh = new THREE.Points(g, points()); this.mesh.frustumCulled = false; this.mesh.renderOrder = 12; this.mesh.visible = false; this.scene.add(this.mesh);
    const s = this.spots = new THREE.BufferGeometry(); s.setAttribute("position", g.attributes.position); s.setAttribute("hue", g.attributes.hue); s.setAttribute("shape", new THREE.BufferAttribute(shape, 2));
    this.cells = new Map(); L.forEach((l, i) => { const k = `${Math.floor(l[0] / 200)} ${Math.floor(l[1] / 200)}`; (this.cells.get(k) ?? this.cells.set(k, []).get(k)).push(i); });
    const MOST = this.small ? 220 : 600; this.posts = post().crowd(new Float32Array(4 * MOST), new Float32Array(3 * MOST), "float kind = floor(iPos.w / 62.831853), high = kind < .5 ? 6.2 : kind < 1.5 ? 9. : 17.; if (at.y > .5) at.y = at.y < 1.5 ? high : at.y - 2. + high;"); this.most = MOST; this.posts.visible = false; this.scene.add(this.posts); this.loaded = true;
  }
  /** Draws the map of the light where it is out of date, and puts the posts around the camera. Twice a second is enough. */
  update(renderer, camera) {
    if (!this.loaded) return; const dark = AIR.uDay.value < 0.7, x = camera.position.x, z = camera.position.z; this.mesh.visible = dark;
    if (!this.at || Math.hypot(x - this.at[0], z - this.at[1]) > 60) { this.at = [x, z]; this.around(x, z); }
    if (!dark) return; const S = this.size, half = S / 2, U = AIR.uStreetAt.value; if (!this.map) {
      this.map = new THREE.WebGLRenderTarget(S + half, S, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); this.ink = new THREE.ShaderMaterial({ uniforms: { uView: { value: new THREE.Vector4() } }, ...SPLAT }); this.stage = new THREE.Scene(); const p = new THREE.Points(this.spots, this.ink); p.frustumCulled = false; this.stage.add(p); this.eye = new THREE.Camera(); this.fresh = true;
    }
    const far = Math.hypot(x - U.x, z - U.y) > CLOSE * 0.25; if (!this.fresh && !far) return;
    const R = renderer, t = this.map, clear = R.autoClear, colour = R.getClearColor(new THREE.Color()), alpha = R.getClearAlpha(); R.setClearColor(0, 1); R.autoClear = false; const view = this.ink.uniforms.uView.value;
    const part = (vx, size, cx, cz, h) => { t.viewport.set(vx, 0, size, size); t.scissor.set(vx, 0, size, size); t.scissorTest = true; view.set(cx, cz, h, size / 2); R.setRenderTarget(t); R.clear(); R.render(this.stage, this.eye); };
    if (this.fresh) { t.viewport.set(0, 0, S + half, S); t.scissorTest = false; R.setRenderTarget(t); R.clear(); part(0, S, 0, 0, WIDE); } part(S, half, x, z, CLOSE); R.setRenderTarget(null); R.autoClear = clear; R.setClearColor(colour, alpha);
    AIR.uStreet.value = t.texture; U.set(x, z, CLOSE, WIDE); this.fresh = false;
  }
  around(x, z) {
    const near = [], R = this.small ? 350 : 620, a = Math.floor(x / 200), b = Math.floor(-z / 200), k = Math.ceil(R / 200); for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) for (const n of this.cells.get(`${a + i} ${b + j}`) ?? []) { const l = this.list[n], d = Math.hypot(l[0] - x, -l[1] - z); if (d < R) near.push([d, l]); }
    near.sort((p, q) => p[0] - q[0]); near.length = Math.min(near.length, this.most); const g = this.posts.geometry, P = g.attributes.iPos, C = g.attributes.iCol; near.forEach(([, l], i) => { P.setXYZW(i, l[0], l.y, -l[1], l[2] + 10 * l[3] * 2 * Math.PI); C.setXYZ(i, ...l[4]); }); P.needsUpdate = C.needsUpdate = true; g.instanceCount = near.length; this.posts.visible = near.length > 0;
  }
  dispose() { this.gone = true; if (this.mesh) { this.scene.remove(this.mesh, this.posts); this.geo.dispose(); this.spots.dispose(); this.posts.geometry.dispose(); this.posts.material.dispose(); } this.map?.dispose(); this.ink?.dispose(); if (AIR.uStreet.value === this.map?.texture) { AIR.uStreet.value = null; AIR.uStreetAt.value.w = 0; } }
}

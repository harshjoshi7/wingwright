// The runway in 3D: surface with markings, edge and approach lights, PAPI. Its geometry is in strip.js.
import * as THREE from "three";
import { curvatureDrop } from "./geo.js";
import { Strip } from "./strip.js";
import { AIR, surface } from "./sky.js";
import { shapes, geometry } from "./airport.js";
import { Lamps, lantern, inset, approach } from "./lights.js";

// Markings after ICAO Annex 14 (simplified), drawn in metres by the shader so that they stay sharp up close:
// s from the landing threshold in the landing direction, c to the right of the centreline.
const PAINT = `
uniform vec4 uSize; uniform sampler2D uIds, uDetail, uPaving, uMirror; uniform highp mat4 uMirrorM; uniform float uMirrorK; varying vec2 vQ;
uniform float uPavingReady;
float bar(float v, float a, float b) { float w = fwidth(v) * .7 + 1e-4; return smoothstep(a - w, a + w, v) * (1. - smoothstep(b - w, b + w, v)); }
// a bar from 0 to b, again every T. Not bar(mod(..)): there the jump of mod() would lie on the edge itself and leave it ragged.
float every(float v, float T, float b) { float w = fwidth(v) * .7 + 1e-4; return 1. - smoothstep(b * .5 - w, b * .5 + w, abs(mod(v - b * .5 + T * .5, T) - T * .5)); }
float bars(float s, float a, float from, float n) { return bar(s, from, from + 22.5) * every(a - 9., 3.3, 1.8) * step(8.8, a) * step(a, 7.6 + 3.3 * n); }
float ending(float s, float c, float disp, float id) {
  float a = abs(c), half_ = floor((uSize.y * .5 - 1.) / 3.6), p = bar(s, 6., 36.) * every(a - 1.8, 3.6, 1.8) * step(1.7, a) * step(a, 1.8 + 3.6 * half_);
  p = max(p, bar(s, 300., 345.) * bar(a, 9., uSize.y > 40. ? 16. : 13.));
  p = max(p, max(bars(s, a, 150., 3.), bars(s, a, 450., 2.))); if (uSize.x > 2300.) p = max(p, max(bars(s, a, 600., 2.), bars(s, a, 750., 1.)));
  vec2 t = vec2((c + 8.) / 16., (s - 44.) / 32.); if (t.x > 0. && t.x < 1. && t.y > 0. && t.y < 1.) p = max(p, texture2D(uIds, vec2((t.x + id) * .5, t.y)).r);
  if (disp > 1. && s < 0.) { p = max(p, bar(s, -1.8, -.2)); float k = mod(-s, 50.), h = k - 12.; p = max(p, step(s, -14.) * max(bar(k, 18., 42.) * bar(a, -1., .5), step(0., h) * step(h, 7.) * bar(a - h * .55, -.9, .1))); }
  return p;
}`;

export class Runway extends Strip {
  // ------------------------------------------------------------------ 3D objects
  build(scene, land) {
    this.group = new THREE.Group(); scene.add(this.group);
    // a strip of quads following the runway slope, 0.08 m above the terrain
    const segs = 40, pos = [], q = [], idx = [];
    for (let k = 0; k <= segs; k++) {
      const s = -10 + (this.L + 20) * k / segs;
      for (const side of [-1, 1]) { const p = this.point(s, side * this.W / 2); pos.push(p.E, this.elev(s) + 0.08 - curvatureDrop(p.N, p.E), -p.N); q.push(s, side * this.W / 2); }
      if (k < segs) { const a = 2 * k; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }   // upward-facing
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("q", new THREE.Float32BufferAttribute(q, 2)); g.setIndex(idx);
    AIR.uRun.value.set(this.A.E, -this.A.N, this.ux.E, -this.ux.N); AIR.uRunSize.value.set(this.L, this.W, this.dispA, this.dispB);
    this.ids = idTexture(this.ap.le.id, this.ap.he.id);
    const mat = surface({ head: "attribute vec2 q; varying vec2 vQ;", main: "pos = position; nor = vec3(0., 1., 0.); vC = vec3(1.); vQ = q;" }, { head: PAINT, main: `
      float s = vQ.x, c = vQ.y, a = abs(c), L = uSize.x, W = uSize.y, sA = s - uSize.z, sB = L - uSize.w - s;
      float wear = texture2D(uNoise, vQ / vec2(210., 38.)).r, fine = texture2D(uNoise, vQ / vec2(7., 7.)).b, blot = texture2D(uNoise, vQ / vec2(60., 9.)).g;
      vec3 road = vec3(.105, .107, .112) * (.72 + .45 * wear + .26 * (fine - .5) + .18 * (blot - .5));
      road *= 1. - .18 * every(c + 3.75, 7.5, .12) - .14 * every(s, 60., .15);                                        // paving joints
      float rub = 0.; for (int k = 0; k < 2; k++) { float d = k == 0 ? sA : sB; rub = max(rub, smoothstep(130., 330., d) * (1. - smoothstep(430., 900., d))); }
      float side = (a - 3.2) / 2.6; rub *= exp(-side * side) * (.55 + .7 * blot); road = mix(road, vec3(.022), clamp(rub, 0., .8));                   // tyre rubber
      // Procedural asphalt map. The layers follow runway coordinates in metres.
      // Use two scales and different orientations to break up repeat patterns.
      float grain = 0., erosion = 0., pockets = 0.;
      if (uPavingReady > .5) {
        float fade = 1. - smoothstep(50., 470., length(vAir));
        vec3 micro = texture2D(uPaving, vQ / 7.7).rgb;
        vec3 sheet = texture2D(uPaving, vec2(s + c * .14, c - s * .14) / vec2(31., 22.)).rgb;
        float grit = clamp((micro.r - .51) * 1.75 + (sheet.r - .51) * .95, -.53, .52);
        road *= 1. + grit * fade;
        pockets = fade * (.65 * sheet.b + .35 * micro.b - .5);
        erosion = fade * smoothstep(.5, .93, .58 * micro.g + .42 * sheet.g + .16 * (1. - micro.r));
        // Rubber deposits build in strips at the two main wheel paths.
        float track = exp(-pow(abs(a - 3.35) / 1.35, 2.));
        float streak = texture2D(uPaving, vec2(s / 98., c / 2.4)).g;
        road *= 1. - track * rub * (.13 + .55 * streak);
        grain = grit * fade;
      } else {
        #ifdef DETAIL
          grain = (texture2D(uDetail, vQ / 2.6).b - .5) * 1.1 * (1. - smoothstep(10., 80., length(vAir))) + (texture2D(uDetail, vQ.yx / 19.).b - .5) * .7 * (1. - smoothstep(60., 300., length(vAir))); road *= 1. + grain;
        #endif
      }
      float p = max(ending(sA, c, uSize.z, 0.), ending(sB, -c, uSize.w, 1.));
      p = max(p, bar(a, W * .5 - 1.4, W * .5 - .5) * step(0., s) * step(s, L));
      p = max(p, every(sA - 84., 50., 30.) * bar(a, -1., .45) * step(84., sA) * step(84., sB));
      n = vec3(0., 1., 0.); c0 = mix(road, vec3(.74, .74, .71) * (.82 + .2 * wear) * (1. + .35 * grain), p * (.9 - .5 * rub - .1 * smoothstep(.55, .9, fine)) * (1. - .52 * erosion));
      if (uWet > .001) {
        // Thin films collect unevenly between seams. Sky light grows at a
        // grazing angle, while rubber and paint interrupt the reflections.
        vec3 eye = normalize(vAir);
        float film = smoothstep(.43,.64, .60 * wear + .34 * blot + .06 * fine + .065 * uWet + .49 * pockets);
        float wet = uWet * (.45 + .55 * film) * (1. - .5 * p);
        float grazing = pow(1. - clamp(-eye.y, .0, 1.), 3.2);
        vec3 reflected = reflect(eye, normalize(vec3(.048 * (fine - .5) + .021 * pockets, 1., .025 * (blot - .5) - .017 * pockets)));
        c0 *= 1. - .68 * wet;
        vec3 above = skyCol(reflected) * (.02 + .86 * grazing);
        if (uMirrorK > 0.) {
          // The aircraft in the water: sharp in the puddles, drawn out towards the eye where the asphalt is only damp.
          vec4 m = uMirrorM * vec4(cameraPosition + vAir, 1.), seen = vec4(0.); vec2 at = m.xy / m.w + vec2(.016 * (fine - .5) + .01 * pockets, 0.);
          float draw = mix(.022, .003, film), sum = 0.;
          for (float i = -3.; i < 4.; i++) { float k = exp(-i * i * .22); seen += texture2D(uMirror, at + vec2(0., (i + (fine - .5) * 1.2) * draw)) * k; sum += k; }
          seen *= uMirrorK / sum; above = above * (1. - .9 * seen.a) + seen.rgb * (.08 + 1.05 * grazing);
        }
        glow += above * wet;
        float edge = W * .5 - a;
        // Stretch each lamp's reflection towards the observer. At grazing
        // angles broken patches of water carry the light further.
        float sideLight = exp(-edge * .54);
        float direction = sign(dFdy(s));
        float streak = mod(-direction * s + 2. + 3. * (fine - .5) + blot, 60.);
        float shine = sideLight * exp(-streak * .11) * smoothstep(0., 5., streak);
        glow += vec3(1., .81, .53) * shine * wet * (1. - .81 * uDay) * 1.7;
      }` }, { uSize: { value: new THREE.Vector4(this.L, this.W, this.dispA, this.dispB) }, uIds: { value: this.ids } });
    const m = new THREE.Mesh(g, mat); m.renderOrder = 10; m.frustumCulled = false; this.group.add(m);
    // lights: edge (white), threshold (green), runway end (red), PAPI on the left of each aim point, approach. Each has a fixture close
    // by and a point with glare from afar (lights.js). dir: the way the beam goes, 1 along the runway from A to B, -1 back.
    const L = this.lamps = new Lamps(), along = (dir, up = 0) => [this.ux.E * dir * Math.cos(up), Math.sin(up), -this.ux.N * dir * Math.cos(up)], turn = dir => this.hdg + (dir > 0 ? 0 : Math.PI), spot = (s, c, up) => { const p = this.point(s, c); return [p.E, this.elev(s) + up - curvatureDrop(p.N, p.E), -p.N]; };
    const white = 0xffe9c4, green = [0.03, 1, 0.3], red = [1, 0.03, 0.015], stands = [], rings = [], tints = [];
    for (let s = 0; s <= this.L; s += 60) for (const c of [-1, 1]) { const at = c * (this.W / 2 + 1.5); stands.push(...spot(s, at, 0), 0); L.add(spot(s, at, 0.45), white, 260, { aim: along(1, 0.05), lobe: -2, glass: 0.055 }); }
    const row = (s, dir, hue) => { for (let k = -Math.floor(this.W / 6); k <= this.W / 6; k++) { rings.push(...spot(s, 3 * k, 0.08), turn(dir)); tints.push(...hue); L.add(spot(s, 3 * k, 0.115), new THREE.Color(...hue), 420, { aim: along(dir, 0.06), lobe: 3, glass: 0.03 }); } };
    row(this.dispA - 2, -1, green); row(this.L - this.dispB + 2, 1, green); row(-3, 1, red); row(this.L + 3, -1, red);
    const boxes = []; this.papi = [0, 1].map(end => {
      // four units left of the runway as seen by the landing pilot, 9 m apart; setting angles 3.5, 3.17, 2.83, 2.5 deg
      // from the runway edge outwards (ICAO Annex 14, Vol. I, 5.3.5). Three lenses each.
      const aim = this.aimPoint(end), dir = end ? 1 : -1; return { aim, units: [0, 1, 2, 3].map(i => {
        const c = dir * (this.W / 2 + 15 + 9 * i); boxes.push(...spot(aim.s, c, 0), turn(dir)); return { i: [-0.38, 0, 0.38].map(x => L.add(spot(aim.s + 0.66 * dir, c + x, 0.53), 0xffffff, 9000, { aim: along(dir, 0.05), lobe: 12, glass: 0.11 })), angle: [3.5, 3.17, 2.83, 2.5][i] };
      }) };
    });
    shapes().then(S => {
      if (this.gone) return; const bulb = new THREE.Color(white).toArray(), put = (s, p, c, test) => lantern(geometry(s, new THREE.InstancedBufferGeometry()), s.step, p, c, test), bare = n => Array(3 * n).fill(1);
      this.boxes = put(S.papi, boxes, bare(8), `paint.b > paint.r + .03 && p.z < -.5`); this.fixtures = [put(S.lamp, stands, stands.filter((_, i) => i % 4 === 0).flatMap(() => bulb), `p.y > .378`), this.boxes, inset().crowd(rings, tints)]; this.group.add(...this.fixtures); this.shown = null;
    }).catch(e => console.warn("runway lamps", e));
    this.group.add(L.build().mesh); land?.heights.catch(() => {}).then(() => {         // approach lights stand on the ground, so they wait for it; without heights they stay out
      if (land.disposed || this.gone || !land.hMid || this.ap.icao === "LXGB") return; const poles = [];
      for (const end of [0, 1]) for (let k = 1; k <= 14; k++) for (const c of k === 10 ? [-13, -10, -7, -4, -1.5, 0, 1.5, 4, 7, 10, 13] : [-1.5, 0, 1.5]) { const at = end ? this.L - this.dispB + 30 * k : this.dispA - 30 * k, p = this.point(at, c), s = this.local(p.N, p.E).s, dir = end ? 1 : -1; if (s < -4 || s > this.L + 4) { const y = Math.max(land.raw(p.N, p.E) + 1.2, this.elev(s)) - curvatureDrop(p.N, p.E); poles.push(p.E, y, -p.N, turn(dir)); L.add([p.E + 0.1 * dir * this.ux.E, y, -p.N - 0.1 * dir * this.ux.N], white, 3600, { aim: along(dir, 0.1), lobe: 14, glass: 0.085 }); } }
      if (!poles.length) return; const m = approach().crowd(poles, poles.filter((_, i) => i % 4 === 0).flatMap(() => new THREE.Color(white).toArray())); this.group.add(m); this.poles = m; L.build(); this.shown = null;
    });
  }
  // PAPI colours for an aircraft at (N, E, h): each unit is white if the eye is above its angle
  updatePapi(N, E, h) {
    let now = ""; const low = h - this.elev(0) < 150; for (const p of this.papi) { const ang = Math.atan2(h - p.aim.h, Math.hypot(N - p.aim.N, E - p.aim.E)) * 180 / Math.PI; for (const u of p.units) now += ang > u.angle ? 1 : 0; }
    for (const m of [...(this.fixtures ?? []), this.poles]) if (m) m.visible = low; if (now === this.shown) return; this.shown = now;
    this.papi.flatMap(p => p.units).forEach((u, k) => { const c = now[k] === "1" ? [1, 0.95, 0.86] : [1, 0.022, 0.01]; for (const i of u.i) this.lamps.hue(i, ...c); this.boxes?.geometry.attributes.iCol.setXYZ(k, ...c); }); this.lamps.sent("hue"); if (this.boxes) this.boxes.geometry.attributes.iCol.needsUpdate = true;
  }
  dispose(scene) { this.gone = true; scene.remove(this.group); this.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); this.ids.dispose(); }
}

// runway numbers, 9 m high, with the letter in front of them; left half: le end, right half: he end
function idTexture(le, he) {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 1024; const g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, 1024, 1024); g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
  [le, he].forEach((id, k) => {                                 // the canvas covers 16 m across and 32 m along
    const put = (t, along) => { g.save(); g.translate(256 + 512 * k, 1024 - along * 32); const w = g.measureText(t).width; g.scale(t.length * 3.6 * 32 / w, 1.36); g.fillText(t, 0, 0); g.restore(); };
    g.font = "bold 290px Arial, Helvetica, sans-serif"; const letter = id.replace(/\d/g, ""); if (letter) put(letter, 8.5); put(id.replace(/\D/g, ""), letter ? 23 : 8.5);
  });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 16; return t;
}

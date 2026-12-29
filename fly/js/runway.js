// The runway in 3D: surface with markings, edge and approach lights, PAPI. Its geometry is in strip.js.
import * as THREE from "three";
import { curvatureDrop } from "./geo.js";
import { Strip } from "./strip.js";
import { AIR, surface } from "./sky.js";
import { shapes, crowd } from "./airport.js";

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
    // lights: edge (white), threshold (green), runway end (red), PAPI on the left of each aim point; one draw call
    this.lamps = []; const lamp = (p, h, colour, size) => { this.lamps.push([p.E, h - curvatureDrop(p.N, p.E), -p.N, ...new THREE.Color(colour), size]); return this.lamps.length - 1; };
    const at = (s, c, colour, size = 1) => lamp(this.point(s, c), this.elev(s) + 0.5, colour, size), white = 0xfff2d6, green = 0x35ff6a, red = 0xff3b30;
    for (let s = 0; s <= this.L; s += 60) for (const c of [-1, 1]) at(s, c * (this.W / 2 + 1.5), white);
    for (let c = -this.W / 2; c <= this.W / 2; c += 3) { at(this.dispA - 2, c, green); at(this.L - this.dispB + 2, c, green); at(-3, c, red); at(this.L + 3, c, red); }
    this.papi = [0, 1].map(end => {
      // four units left of the runway as seen by the landing pilot, 9 m apart; setting angles 3.5, 3.17, 2.83, 2.5 deg
      // from the runway edge outwards (ICAO Annex 14, Vol. I, 5.3.5)
      const aim = this.aimPoint(end); return { aim, units: [0, 1, 2, 3].map(i => ({ i: at(aim.s, (end ? 1 : -1) * (this.W / 2 + 15 + 9 * i), 0xffffff, 2.4), angle: [3.5, 3.17, 2.83, 2.5][i] })) };
    });
    // what the lamps sit in; only worth drawing from close by
    const stands = [], boxes = []; for (let q = 0; q <= this.L; q += 60) for (const c of [-1, 1]) { const p = this.point(q, c * (this.W / 2 + 1.5)); stands.push(p.E, this.elev(q) - curvatureDrop(p.N, p.E), -p.N, 0); }
    for (const [end, u] of this.papi.entries()) for (const i of [0, 1, 2, 3]) { const p = this.point(u.aim.s, (end ? 1 : -1) * (this.W / 2 + 15 + 9 * i)); boxes.push(p.E, this.elev(u.aim.s) - curvatureDrop(p.N, p.E), -p.N, this.hdg + (end ? 0 : Math.PI)); }
    shapes().then(S => { if (this.gone) return; this.fixtures = [crowd(S.lamp, stands), crowd(S.papi, boxes)].map(({ geo, mat, cast }) => { cast.dispose(); const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; this.group.add(m); return m; }); }).catch(e => console.warn("runway lamps", e));
    this.lampMat = new THREE.ShaderMaterial({ uniforms: { ...AIR, uH: { value: 800 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: `attribute vec4 lamp; uniform float uDay, uH, uGlare; varying vec3 vC; varying float vA, vG;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; float px = lamp.w * mix(uGlare > 1. ? 1.5 : 2.6, .7, uDay) * uH / max(1., -mv.z); gl_PointSize = clamp(px, mix(2.6, 1.6, uDay) * lamp.w, uH * .06); vC = lamp.rgb; vG = (uGlare - 1.) * smoothstep(.15, 1.6, px); vA = mix(1., .5, uDay) * clamp(px * .9, .1, 1.);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `varying vec3 vC; varying float vA, vG;
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          float r = length(gl_PointCoord - .5) * 2., k = 1. - smoothstep(0., 1., r); gl_FragColor = vec4(mix(vC, vec3(1.), pow(k, 4.) * .7) * (k * k + pow(k, 6.)), vA);
          #include <colorspace_fragment>
          gl_FragColor.rgb *= 1. + vG * k * k * k * k;
        }` });
    this.light(); land?.heights.catch(() => {}).then(() => {         // approach lights stand on the ground, so they wait for it; without heights they stay out
      if (land.disposed || !land.hMid || this.ap.icao === "LXGB") return;
      for (const end of [0, 1]) for (let k = 1; k <= 14; k++) for (const c of k === 10 ? [-13, -10, -7, -4, -1.5, 0, 1.5, 4, 7, 10, 13] : [-1.5, 0, 1.5]) { const p = this.point(end ? this.L - this.dispB + 30 * k : this.dispA - 30 * k, c), s = this.local(p.N, p.E).s; if (s < -4 || s > this.L + 4) lamp(p, Math.max(land.raw(p.N, p.E) + 1.2, this.elev(s)), white, 1.3); }
      this.light();
    });
  }
  light() {
    const g = this.lampGeo ??= new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(this.lamps.flatMap(l => l.slice(0, 3)), 3)); g.setAttribute("lamp", new THREE.Float32BufferAttribute(this.lamps.flatMap(l => l.slice(3)), 4));
    if (!this.points) { this.points = new THREE.Points(g, this.lampMat); this.points.frustumCulled = false; this.points.renderOrder = 12; this.group.add(this.points); }
  }
  // PAPI colours for an aircraft at (N, E, h): each unit is white if the eye is above its angle
  updatePapi(N, E, h, pixels) {
    const a = this.lampGeo.attributes.lamp; this.lampMat.uniforms.uH.value = pixels;
    for (const p of this.papi) { const ang = Math.atan2(h - p.aim.h, Math.hypot(N - p.aim.N, E - p.aim.E)) * 180 / Math.PI; for (const u of p.units) { if (ang > u.angle) a.setXYZ(u.i, 1, 1, 1); else a.setXYZ(u.i, 1, 0.022, 0.01); } }
    a.needsUpdate = true; const low = h - this.elev(0) < 150; this.fixtures?.forEach(m => { m.visible = low; });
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

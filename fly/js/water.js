// The sea, lakes and rivers. 48 waves, each running at the speed that physics gives its length (deep water: w² = g k), are added
// up on the graphics card into one small picture of slopes that fits together at its edges. Their steepness follows the wind, after
// Cox and Munk (1954): mean square slope = 0.003 + 0.00512 U. Waves too small to be seen from where the pilot is do not
// vanish, they make the surface rougher: that widens the path of the sun and darkens the water near the horizon, as it does at
// sea (Bruneton, Neyret and Holzschuch, 2010). Mountains around the water are mirrored by following the ray over their heights.
import * as THREE from "three";

import { Swell, WAVES as N, BIG, SMALL } from "./swell.js";

const SIZE = 256, RANGE = [0.45, 0.9];      // pixels; steepest slope each set of waves can hold
// colour: what comes back out of deep water there; fetch: longest wave the wind can raise [m]
const PLACES = {
  LXGB: { colour: [0.006, 0.034, 0.058], fetch: 60 }, KSFO: { colour: [0.022, 0.048, 0.046], fetch: 22 }, NZQN: { colour: [0.005, 0.036, 0.05], fetch: 20 },
  LOWI: { colour: [0.045, 0.072, 0.064], fetch: 5 }, EGLC: { colour: [0.036, 0.04, 0.027], fetch: 6 },
};

export const SEA = { uWaves: { value: null }, uSeaVar: { value: new THREE.Vector3() }, uSeaCol: { value: new THREE.Color() }, uSeaWind: { value: new THREE.Vector4(1, 0, 0, 0) }, uCrests: { value: 0 }, uPeaks: { value: new THREE.Vector2(0, 0) } };

export class Waves {
  constructor(renderer) {
    this.renderer = renderer; this.swell = new Swell();
    const half = !!(renderer.extensions.get("EXT_color_buffer_float") || renderer.extensions.get("EXT_color_buffer_half_float"));
    this.rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 });
    this.list = Array.from({ length: 2 * N }, () => new THREE.Vector4()); SEA.uWaves.value = this.rt.texture;
    const m = new THREE.ShaderMaterial({ uniforms: { uW: { value: this.list } }, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: "varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }",
      fragmentShader: `varying vec2 vUv; uniform vec4 uW[${2 * N}]; void main() { vec2 a = vec2(0.), b = vec2(0.), at = vUv * 6.28318531;
        for (int i = 0; i < ${N}; i++) { vec4 w = uW[i], s = uW[i + ${N}]; a += normalize(w.xy) * w.z * cos(dot(at, w.xy) - w.w); b += normalize(s.xy) * s.z * cos(dot(at, s.xy) - s.w); }
        gl_FragColor = vec4(a / ${2 * RANGE[0]}, b / ${2 * RANGE[1]}) + .5; }` });
    this.sheet = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), m); this.sheet.frustumCulled = false; this.eye = new THREE.Camera();
  }
  /** wind: [north, east] velocity of the air [m/s]; place: the airport's code. */
  update(dt, wind, place) {
    const { colour, fetch } = PLACES[place] ?? PLACES.LXGB, w = this.swell;
    if (w.settle(wind, fetch)) {
      SEA.uSeaVar.value.set(...w.share); w.list.forEach((v, i) => this.list[i].set(v[0], v[1], v[2], 0));
      SEA.uSeaWind.value.set(Math.cos(w.toward), Math.sin(w.toward), 0, 0); SEA.uCrests.value = Math.min(0.05, 3.84e-6 * w.U ** 3.41) * Math.min(1, fetch / 20);      // whitecaps: Monahan and O'Muircheartaigh (1980)
    }
    SEA.uSeaCol.value.setRGB(...colour); const g = SEA.uSeaWind.value; g.z = (g.z + g.x * 0.5 * w.U * dt) % 23000; g.w = (g.w + g.y * 0.5 * w.U * dt) % 23000;
    w.run(dt); for (let i = 0; i < 2 * N; i++) this.list[i].w = w.phase[i];
    if (dt < 1 / 90 && (this.rest = !this.rest)) return;      // on a fast screen every second picture is enough: nobody sees waves move in 1/144 s
    const R = this.renderer, was = R.getRenderTarget(); R.setRenderTarget(this.rt); R.render(this.sheet, this.eye); R.setRenderTarget(was);
  }
}

// p: place, level: height of the surface [m], px, py: how it changes from pixel to pixel, v: direction of sight, dist: distance, body: colour of the water itself under this light,
// sunny: how much of the sun gets here, deep: 1 far from the shore.
export const WATER_GLSL = `
uniform sampler2D uWaves; uniform vec3 uSeaVar, uSeaCol; uniform vec4 uSeaWind; uniform float uCrests; uniform vec2 uPeaks;
float seaHash(vec3 q) { q = fract(q * vec3(.1031, .103, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.x + q.y) * q.z); }
vec3 waterCol(vec2 p, float level, vec2 px, vec2 py, vec3 v, float dist, vec3 body, float sunny, float deep) {
  float foot = max(length(px), length(py));                                                      // ground under one pixel [m]
  vec2 w = p - uSeaWind.zw; float gust = .65 * textureGrad(uNoise, w / 2300., px / 2300., py / 2300.).r + .35 * textureGrad(uNoise, w.yx / 610., px.yx / 610., py.yx / 610.).g;
  gust = mix(.45, 1.5, smoothstep(.3, .7, gust)) * mix(.6, 1., deep);                                   // patches of wind, and calmer water under the shore
  vec2 s = vec2(0.); float a = 1. - smoothstep(3., 30., foot), b = 1. - smoothstep(.3, 3., foot);
  if (a > 0.) {
    vec2 q = mat2(.8, -.6, .6, .8) * p, qx = mat2(.8, -.6, .6, .8) * px, qy = mat2(.8, -.6, .6, .8) * py;              // each set twice, turned and wider, so that no pattern repeats
    vec2 one = textureGrad(uWaves, p / ${BIG}., px / ${BIG}., py / ${BIG}.).xy - .5, two = textureGrad(uWaves, q / ${BIG * 1.7}, qx / ${BIG * 1.7}, qy / ${BIG * 1.7}).xy - .5;
    s += (one + two * mat2(.8, -.6, .6, .8)) * ${(2 * RANGE[0] * 0.707).toFixed(4)} * a;
    if (b > 0.) {
      one = textureGrad(uWaves, p / ${SMALL}., px / ${SMALL}., py / ${SMALL}.).zw - .5; two = textureGrad(uWaves, q / ${SMALL * 1.7}, qx / ${SMALL * 1.7}, qy / ${SMALL * 1.7}).zw - .5;
      s += (one + two * mat2(.8, -.6, .6, .8)) * ${(2 * RANGE[1] * 0.707).toFixed(4)} * b;
    }
  }
  float rough = sqrt(gust), c0 = 1. - smoothstep(.04, .5, foot);
  if (c0 > 0.) { vec2 q = mat2(.6, .8, -.8, .6) * p; s += ((textureGrad(uWaves, q / 2.9, mat2(.6, .8, -.8, .6) * px / 2.9, mat2(.6, .8, -.8, .6) * py / 2.9).zw - .5) * mat2(.6, .8, -.8, .6)) * ${(2 * RANGE[1] * 0.8).toFixed(4)} * c0; }      // ripples close by
  s *= rough;
  float var = gust * (uSeaVar.z * (1. - .7 * c0) + uSeaVar.x * (1. - a * a) + uSeaVar.y * (1. - b * b)), sig = sqrt(var);        // waves that cannot be seen count as roughness
  vec3 n = normalize(vec3(-s.x, 1., -s.y)); float facing = max(dot(-v, n), .0);
  float f = .02 + .98 * pow(max(1. - facing, 0.), 5. * exp(-2.69 * sig)) / (1. + 22.7 * pow(sig, 1.5));
  vec3 r = reflect(v, n); r.y = abs(r.y) + .55 * sig; r = normalize(r);                                // at a low angle one sees the sides of waves that face the eye: they mirror higher sky
  vec3 sky = skyCol(r);
  #ifdef DETAIL
    if (uPeaks.x > 1. && r.y < .7) {                                                       // along the ray: is there a mountain before the sky?
      float hit = 0., t = 90.; vec2 where = p;
      for (int i = 0; i < 9; i++) { vec2 at = p + r.xz * t; float h = textureLod(uBuilt, at / 40960. + .5, 0.).g * uPeaks.x + uPeaks.y - dot(at, at) / 12742000., y = level + r.y * t, k = smoothstep(-.05 * t, .05 * t, h - y - 8.) * step(max(abs(at.x), abs(at.y)), 20000.); if (k > hit) { hit = k; where = at; } t *= 1.75; }
      if (hit > 0.) { float far = length(where - p); vec3 d = normalize(vec3(r.x, .03, r.z)); sky = mix(sky, mix(skyCol(d), textureLod(uMid, where / 40960. + .5, 4.).rgb * uTint * .85, exp(-far * uHaze)), hit); }
    }
  #endif
  body *= 1. + 1.6 * clamp(dot(s, -uSun.xz), -.3, .5) * uDay;                                                    // light shines through the slopes that face the sun
  vec3 c = mix(body, sky, f);
  // the sun in every small mirror that is tilted the right way, brightest towards the sun and soft at the sides
  vec3 h = normalize(uSun - v); float hy = max(h.y, .05); vec2 z = -h.xz / hy - s; float vv = max(var, .0025);
  float glint = exp(-.5 * dot(z, z) / vv) / (6.2832 * vv) * (.02 + .98 * pow(max(1. - max(dot(h, -v), 0.), 0.), 5.)) / (4. * hy * hy * hy * hy * max(-v.y, .1 + sig * .5));
  float few = 1. - smoothstep(.25, 3., foot); if (glint > .002 && few > 0.) {                                   // close by a pixel holds only a few mirrors: single sparks that come and go, not a white sheet
    float size = sqrt(length(px) * length(py)) * 1.5, L = log2(max(size, .004)), e = exp2(floor(L)), k = fract(L); vec3 one = vec3(mod(floor(p / e), 512.), 0.), two = vec3(mod(floor(p / e * .5), 512.), 7.);
    float h1 = seaHash(one), h2 = seaHash(two), t1 = .5 + .5 * sin(uTime * (3. + 5. * h1) + 40. * h1), t2 = .5 + .5 * sin(uTime * (3. + 5. * h2) + 40. * h2);
    float spark = mix(h1 * h1 * h1 * t1, h2 * h2 * h2 * t2, k) * 8.; glint *= mix(1., spark, few);
  }
  float shine = min(.36 * log(1. + 7. * glint), 2.4); c += uSunCol * shine * mix(1.15, .8, smoothstep(0., .25, -uSun.y + .25)) * uDay * sunny * smoothstep(-.01, .06, uSun.y);
  if (uCrests > 0.) {                                                                      // whitecaps: on the steepest waves near by, as a mean from afar
    float break_ = smoothstep(.02, .3, uCrests * gust * 9. - .28 + length(s) * .9) * smoothstep(.5, .72, textureGrad(uNoise, w / 47., px / 47., py / 47.).b);
    c = mix(c, vec3(.78, .83, .86) * uTint * (.35 + .65 * sunny), mix(uCrests * gust, break_ * .8, a * b) * deep);
  }
  return c;
}`;

// Sky, light and air. One colour function (skyCol, GLSL) paints the sky dome and also tints everything far away, so
// distant ground fades into exactly the sky behind it. Colours are keyed to the height of the sun; the sun's
// position follows from date, latitude and local solar time.
import * as THREE from "three";
import { precipitationAt } from "./systems.js";

const D2R = Math.PI / 180;

// Solar elevation/azimuth (approximate: Cooper declination, local solar time, accuracy ~1 deg)
export function sunPosition(latDeg, dayOfYear, solarHour) {
  const dec = 23.44 * D2R * Math.sin(2 * Math.PI * (284 + dayOfYear) / 365);
  const H = (solarHour - 12) * 15 * D2R, lat = latDeg * D2R;
  const sinEl = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
  const el = Math.asin(sinEl);
  const az = Math.atan2(-Math.sin(H) * Math.cos(dec), Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(H));
  return { el, az: (az + 2 * Math.PI) % (2 * Math.PI) };      // az clockwise from north
}

// sun elevation [deg], zenith, horizon, glow around the sun, sunlight, light on the ground (tint), day 0..1
const LIGHT = [
  [-12, "#040814", "#0d1628", "#000000", "#8fa6d8", "#2a3350", 0],
  [-5, "#101d3d", "#4b4560", "#5a2f2a", "#8fa6d8", "#363d57", 0.06],
  [0, "#2f4f8a", "#d9a184", "#ff7a30", "#ff8a4a", "#a28078", 0.45],
  [6, "#3569ae", "#e3cdb6", "#ffae62", "#ffc68c", "#e8cdb2", 0.85],
  [15, "#2f6cbb", "#d3dfe8", "#ffe9c8", "#fff0dc", "#fbf2e6", 1],
  [30, "#2b68b8", "#c9dcec", "#fff4e0", "#fffaf0", "#ffffff", 1],
  [90, "#2763b4", "#c6daea", "#fffaf0", "#ffffff", "#ffffff", 1],
].map(r => [r[0], ...r.slice(1, 6).map(c => new THREE.Color(c)), r[6]]);

const MOON = new THREE.Color("#8a9cc6"), MOONLIGHT = new THREE.Vector3(-0.45, 0.75, 0.48).normalize();

// tileable noise: r = soft clouds, g = a second pattern, b = fine grain; shared by sky, water and ground
let _noise = null;
export function noiseTexture() {
  if (_noise) return _noise;
  const n = 256, d = new Uint8Array(4 * n * n); let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const layer = (first, octaves) => {
    const out = new Float32Array(n * n); let amp = 1;
    for (let o = 0, cells = first; o < octaves; o++, cells *= 2, amp *= 0.55) {
      const g = Float32Array.from({ length: cells * cells }, rnd), k = cells / n;
      for (let y = 0; y < n; y++) {
        const fy = y * k, j = Math.floor(fy), b = fy - j, v = b * b * (3 - 2 * b), j1 = (j + 1) % cells;
        for (let x = 0; x < n; x++) {
          const fx = x * k, i = Math.floor(fx), a = fx - i, u = a * a * (3 - 2 * a), i1 = (i + 1) % cells;
          out[y * n + x] += amp * ((g[j * cells + i] * (1 - u) + g[j * cells + i1] * u) * (1 - v) + (g[j1 * cells + i] * (1 - u) + g[j1 * cells + i1] * u) * v);
        }
      }
    }
    let lo = Infinity, hi = -Infinity; for (const v of out) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return out.map(v => (v - lo) / (hi - lo) * 255);
  };
  const a = layer(4, 6), b = layer(8, 5), c = layer(64, 3);
  for (let i = 0; i < n * n; i++) { d[4 * i] = a[i]; d[4 * i + 1] = b[i]; d[4 * i + 2] = c[i]; d[4 * i + 3] = 255; }
  _noise = new THREE.DataTexture(d, n, n); _noise.wrapS = _noise.wrapT = THREE.RepeatWrapping; _noise.magFilter = THREE.LinearFilter;
  _noise.minFilter = THREE.LinearMipmapLinearFilter; _noise.generateMipmaps = true; _noise.anisotropy = 4; _noise.needsUpdate = true;
  return _noise;
}

// Shared by every shader that shows distance. HAZE: optical depth per metre at sea level; the air thins with height.
export const AIR = {
  uRain: { value: 0 }, uWet: { value: 0 },
  uCumulus: { value: null }, uCumulusReady: { value: 0 },
  uPaving: { value: null }, uPavingReady: { value: 0 },
  uRelief: { value: null }, uReliefReady: { value: 0 },
  uVolume: { value: 0 }, uWinter: { value: 0 }, uBeam: { value: new THREE.Vector4() }, uBeamK: { value: 0 },
  uGlare: { value: 1 }, uRun: { value: new THREE.Vector4() }, uRunSize: { value: new THREE.Vector4() },                       // how far lamps go beyond white (graphics.js); the runway: corner and direction, length, width, displaced thresholds
  uPix: { value: 800 }, uLampOn: { value: 0 }, uLampAt: { value: new THREE.Vector3() }, uLampP: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) }, uLampC: { value: [0, 1, 2, 3].map(() => new THREE.Color(0, 0, 0)) },      // lights.js: pixels per unit of the view's tangent; the aircraft's own lamps
  uStreet: { value: null }, uStreetAt: { value: new THREE.Vector4() },                                                             // the light of the street lamps on the ground: whole area and close by; where the close part lies, its half width, that of the area (0: none)
  uMirror: { value: null }, uMirrorM: { value: new THREE.Matrix4() }, uMirrorK: { value: 0 },                                  // the aircraft upside down, for a wet runway (mirror.js)
  uCloudMap: { value: null }, uLayer: { value: new THREE.Vector3() },
  uSun: { value: new THREE.Vector3(0, 1, 0) }, uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
  uSunCol: { value: new THREE.Color() }, uTint: { value: new THREE.Color() }, uDay: { value: 1 }, uHaze: { value: 1 / 42000 }, uTime: { value: 0 }, uCirrus: { value: 0.4 }, uNoise: { value: null },
  uEye: { value: new THREE.Vector3() }, uDetail: { value: null }, uShadeK: { value: 0 }, uShadeHalf: { value: new THREE.Vector3(1, 1, 1) },                         // where the pilot looks from, also while the sun looks (shade.js)
  uShade0: { value: null }, uShade1: { value: null }, uShade2: { value: null }, uShadeM0: { value: new THREE.Matrix4() }, uShadeM1: { value: new THREE.Matrix4() }, uShadeM2: { value: new THREE.Matrix4() },
};
// What the shaders are built with, as chosen in graphics.js. SHADE: shadows; DETAIL: close-up patterns on the ground;
// REVERSED: distances are stored from far to near.
export const LOOK = {
  defines: {},
  shade: `
#ifdef SHADE
uniform highp sampler2DShadow uShade0, uShade1, uShade2; uniform highp mat4 uShadeM0, uShadeM1, uShadeM2; uniform vec3 uShadeHalf; uniform float uShadeK;
float sunSees(highp sampler2DShadow map, vec3 q, float off, float r) {
  float z = clamp(q.z - off / 6000., 0., 1.);
  #ifdef REVERSED
    z = 1. - z;
  #endif
  return .25 * (texture(map, vec3(q.xy + vec2(-.4, 1.) * r, z)) + texture(map, vec3(q.xy + vec2(1., .4) * r, z)) + texture(map, vec3(q.xy + vec2(.4, -1.) * r, z)) + texture(map, vec3(q.xy + vec2(-1., -.4) * r, z)));
}
// how much of the sun reaches the point w; off: how much nearer to the sun something must be to count [m]
float lightAt(vec3 w, float off) {
  if (uShadeK <= 0.) return 1.;
  float light = 1.; vec3 a = (uShadeM1 * vec4(w, 1.)).xyz, b = (uShadeM2 * vec4(w, 1.)).xyz, c = (uShadeM0 * vec4(w, 1.)).xyz; float da = 2. * max(abs(a.x - .5), abs(a.y - .5)), db = 2. * max(abs(b.x - .5), abs(b.y - .5));
  if (da < .96) light = sunSees(uShade1, a, off * 4. + .1, .16 / uShadeHalf.y);
  if (da > .84 && db < .99) light = mix(light, mix(sunSees(uShade2, b, off * 12. + 1.5, .7 / uShadeHalf.z), 1., smoothstep(.8, .98, db)), smoothstep(.84, .95, da));
  float below = (c.z - .5) * 6000.;                                                                   // under the aircraft: the shadow gets softer and fades with height
  if (max(abs(c.x - .5), abs(c.y - .5)) < .5 && below < 420.) light = min(light, mix(sunSees(uShade0, c, off, (.02 + .0045 * max(below, 0.)) / uShadeHalf.x), 1., smoothstep(90., 420., below)));
  return mix(1., light, uShadeK);
}
#endif
`,
  /** Builds one material anew with the current choice. False: the choice doesn't concern it. */
  redo(m) { if (!m) return false; if (m.userData.shaded) { for (const k of ["SHADE", "DETAIL", "REVERSED"]) delete m.defines[k]; Object.assign(m.defines, LOOK.defines); } else if (m.defines !== LOOK.defines) return false; m.needsUpdate = true; return true; },
  /** The same for every material below root. */
  renew(root) { root.traverse(o => [o.material].flat().forEach(LOOK.redo)); },
};
// Light that lamps throw on the ground after dark: those of the runway, the aircraft's own, and the street lamps.
export const LAMPS_GLSL = `
uniform vec4 uRun, uRunSize, uBeam, uStreetAt; uniform float uBeamK, uLampOn, uPix; uniform vec3 uLampAt, uLampP[4], uLampC[4]; uniform sampler2D uStreet;
// street lamps at the point p, seen from dist metres away. No derivatives, so it may stand in a branch.
vec3 streetLight(vec2 p, float dist) {
  if (uStreetAt.w < 1. || uDay > .7) return vec3(0.);
  vec2 a = p / uStreetAt.w, b = (p - uStreetAt.xy) / uStreetAt.z; float rim = max(abs(b.x), abs(b.y)), near = 1. - smoothstep(.8, .96, rim), texel = dist / uPix * 1.5; vec3 sum = vec3(0.); ivec2 n = textureSize(uStreet, 0); float one = float(n.y);
  if (near < 1. && max(abs(a.x), abs(a.y)) < .995) sum = textureLod(uStreet, vec2((a.x * .5 + .5) / 1.5, a.y * .5 + .5), log2(max(1., texel * one / (2. * uStreetAt.w)))).rgb * (1. - near);
  if (near > 0.) sum += textureLod(uStreet, vec2((2. + b.x * .5 + .5) / 3., b.y * .25 + .25), log2(max(1., texel * one / (4. * uStreetAt.z)))).rgb * near;
  return sum * (1. - smoothstep(.12, .62, uDay));
}
vec3 lampLight(vec3 w) {
  float dark = 1. - smoothstep(.12, .62, uDay); vec3 sum = vec3(0.);
  if (uBeamK > 0. && dark > 0.) {                                  // two overlapping pools, long and soft, straight ahead
    vec2 d = w.xz - uBeam.xy; float ahead = dot(d, uBeam.zw), off = dot(d, vec2(-uBeam.w, uBeam.z)) / (3.2 + .15 * max(ahead, 0.));
    sum += vec3(1., .93, .8) * uBeamK * dark * 1.7 * smoothstep(1., 26., ahead) * (1. - smoothstep(110., 340., ahead)) / (1. + ahead * ahead / 4200.) * exp(-off * off);
  }
  if (uLampOn > 0. && distance(w, uLampAt) < 70.) for (int i = 0; i < 4; i++) { vec3 to = uLampP[i] - w; float q = dot(to, to); sum += uLampC[i] * (.45 + .55 * max(to.y, 0.) / sqrt(q + .01)) * 1.5 / (1.2 + q); }
  vec2 d = w.xz - uRun.xy; float s = dot(d, uRun.zw), c = dot(d, vec2(-uRun.w, uRun.z)), half_ = uRunSize.y * .5;
  if (dark <= 0. || uRunSize.x < 1. || abs(c) > half_ + 30. || s < -40. || s > uRunSize.x + 40.) return sum;
  float a = s - clamp(floor(s / 60. + .5) * 60., 0., uRunSize.x), k = abs(c) - half_ - 1.5, r = a * a + k * k;                          // edge lamps every 60 m
  sum += vec3(1., .85, .6) * dark * .62 / (1. + r * .16) * (1. - smoothstep(200., 700., r));
  float row = 1. - smoothstep(half_, half_ + 5., abs(c)), one = c - floor(c / 3. + .5) * 3., g1 = s - uRunSize.z + 2., g2 = uRunSize.x - uRunSize.w + 2. - s, r1 = s + 3., r2 = uRunSize.x + 3. - s;
  // lamps in the pavement shine along it, each in its own direction: green towards the approach, red towards the runway
  float side = exp(-one * one * 1.4);
  sum += dark * row * side * (vec3(.08, 1., .3) * .5 * (smoothstep(-.3, .6, -g1) / (1. + g1 * g1 * 1.1) + smoothstep(-.3, .6, -g2) / (1. + g2 * g2 * 1.1)) + vec3(1., .07, .04) * .5 * (smoothstep(-.3, .6, r1) / (1. + r1 * r1 * 1.1) + smoothstep(-.3, .6, r2) / (1. + r2 * r2 * 1.1)));
  return sum;
}`;
// inAir: thin is the mean of exp(-y / 2200) between the camera and the point. Written as the difference of the two
// exponentials over the height difference, it came out negative on an Android phone for everything below the camera, which
// turned black. This form (exp of the middle height times sinh(u) / u as a series) has only positive factors.
export const AIR_GLSL = `
uniform vec3 uSun, uZen, uHor, uGlow, uSunCol, uTint; uniform float uDay, uHaze, uTime, uCirrus, uRain, uWet; uniform sampler2D uNoise;
// Soft sunlight mask for the same moving cloud layer as the visible puffs.
uniform sampler2D uCloudMap;
uniform float uWinter, uVolume;
uniform vec3 uLayer;
float cloudLight(vec3 world) {
  #ifdef DETAIL
    float gap = uLayer.y - world.y;
    vec2 uv = (world.xz - uLayer.xz + uSun.xz * gap / max(.12,uSun.y)) / 80000. + .5;
    float shadow = texture2D(uCloudMap, uv).r * smoothstep(.0,350.,gap);
    return 1. - .39 * shadow * smoothstep(.04,.24,uSun.y) * (1. - .75 * uRain);
  #else
    return 1.;
  #endif
}
vec3 skyCol(vec3 d) {
  float h = max(d.y, 0.), m = max(dot(d, uSun), 0.);
  vec3 away = mix(uHor, uZen, .35 * (1. - uDay * .6)), c = mix(uZen, mix(away, uHor, .55 + .45 * dot(normalize(d.xz + 1e-5), normalize(uSun.xz + 1e-5))), exp(-h * 5.5));
  vec3 clearSky = c + uGlow * (.30 * pow(m, 6.) * exp(-h * 4.) + .22 * pow(m, 60.));
  vec3 stratus = mix(uHor, vec3(.36,.415,.48) * (.017 + .98 * uDay), .36 + .59 * smoothstep(.0,.55,h));
  // A low sun casts an elongated band of aureole light along the horizon.
  float low = 1. - smoothstep(.02,.38,abs(uSun.y));
  float spread = max(dot(normalize(d.xz + 1e-5), normalize(uSun.xz + 1e-5)), 0.);
  clearSky += uGlow * (.16 * low * pow(spread, 10.) * exp(-h * 9.));
  return mix(clearSky, stratus, uRain);
}
// Clip the ray against the cloud slab and the visible surface. Interpolate
// vertical slices of the seamless noise field, integrating front to back.
vec3 cloudBank(vec3 bg, vec3 ray, float farZ) {
  if (uVolume < .5 || uCirrus <= .251 || farZ < .1) return bg;
  vec3 origin = cameraPosition - uLayer;
  float dy = abs(ray.y) < .0001 ? .0001 : ray.y;
  vec2 hit = (vec2(-425.,730.) - origin.y) / dy;
  float a = max(0., min(hit.x,hit.y)), b = min(min(farZ,14500.), max(hit.x,hit.y));
  if (b <= a) return bg;
  float stepZ = (b - a) / 16., trans = 1.;
  vec3 scatter = vec3(0.);
  float forward = pow(max(dot(ray,uSun),0.),6.);
  vec3 light = mix(uHor,vec3(.93,.96,1.),.66) * (.08 + .92*uDay) * (1. - .51*uRain);
  for (int i=0;i<16;i++) {
    float z = a + (float(i) + .5) * stepZ;
    vec3 p = origin + ray * z;
    float y = (p.y+425.)/1155., h = y*2.4;
    vec2 uv = p.xz/30700. + vec2(.071,.083)*floor(h);
    float f = fract(h);
    float noise = mix(textureLod(uNoise,uv,0.).r,textureLod(uNoise,uv+vec2(.071,.083),0.).r,f*f*(3.-2.*f));
    float puff = textureLod(uNoise,p.xz/7200. + p.y*.00012,0.).g;
    float shape = smoothstep(.0,.21,y)*(1.-smoothstep(.48,1.,y));
    float rho = smoothstep(.84-.40*uCirrus,1.-.38*uCirrus,noise*.79+puff*.21)*shape;
    float opacity = 1.-exp(-.005*stepZ*rho*(1.-smoothstep(8200.,14500.,z)));
    vec3 col = light*(.52+.55*y+.27*(1.-rho)) + uSunCol*(.36*forward*uDay*(1.-rho));
    scatter += trans*opacity*col;
    trans *= 1.-opacity;
    if (trans < .02) break;
  }
  return bg*trans + scatter;
}
vec3 inAir(vec3 c, vec3 v) {
  float d = length(v), y0 = max(cameraPosition.y, 0.), y1 = max(y0 + v.y, 0.), u = (y1 - y0) / 4400., q = u * u;
  float thin = exp(-(y0 + y1) / 4400.) * (1. + q / 6. * (1. + q / 20. * (1. + q / 42.)));
  vec3 dir = v / max(d, 1e-3); dir.y = max(dir.y, 0.) + .012;
  vec3 air = mix(c, skyCol(normalize(dir)), clamp(1. - exp(-d * (uHaze * thin + .00037 * uRain * uRain)), 0., 1.));
  return cloudBank(air, v/max(.001,d), d);
}`;
// Give a built-in material this air instead of three.js' own fog (the material keeps fog: false).
export function inAir(mat, patch) {
  mat.fog = false; mat.defines = LOOK.defines;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, AIR); patch?.(sh);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAir;").replace("#include <fog_vertex>", "vAir = mvPosition.xyz * mat3(viewMatrix);");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vAir;\n${AIR_GLSL}${LOOK.shade}`)
      .replace("#include <tonemapping_fragment>", "#include <tonemapping_fragment>\ngl_FragColor.rgb = inAir(gl_FragColor.rgb, vAir);");
  };
  return mat;
}

// A material for things built in shader code: `vertex` sets pos, nor and vC (colour); `fragment` may change the colour c,
// the normal n and the light it gives off (glow). Sunlight, sky light and distance are added here.
const LIGHT_GLSL = `${LAMPS_GLSL} vec3 spot = vec3(0.); vec3 lit(vec3 c, vec3 n) {             // spot: from the painted point to the one that the sun has to reach
  float day = .12 + .88 * uDay, s = max(dot(n, uSun), 0.) * smoothstep(-.02, .1, uSun.y);
  #ifdef SHADE
    if (s > 0.) s *= lightAt(cameraPosition + vAir + spot, .1);
  #endif
  s *= cloudLight(cameraPosition + vAir);
  return c * (mix(mix(uHor, uZen, .3), vec3(dot(uHor, vec3(.33))), .55) * (.5 + .16 * n.y) * day + uSunCol * s * .74 * uDay * (1. - .86 * uRain) + lampLight(cameraPosition + vAir) * max(n.y, .35));
}`;
export const surface = (vertex, fragment, uniforms = {}, more = {}) => new THREE.ShaderMaterial({ defines: LOOK.defines, uniforms: { ...AIR, ...uniforms }, toneMapped: false, ...more,
  vertexShader: `#include <common>
    #include <logdepthbuf_pars_vertex>
    varying vec3 vAir, vN, vC; uniform vec3 uSun, uEye; ${vertex.head}
    void main() { vec3 pos, nor; ${vertex.main}
      vN = nor; vec4 mv = viewMatrix * vec4(pos, 1.); vAir = mv.xyz * mat3(viewMatrix); gl_Position = projectionMatrix * mv;
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `#include <common>
    #include <logdepthbuf_pars_fragment>
    varying vec3 vAir, vN, vC; ${AIR_GLSL} ${LOOK.shade} ${LIGHT_GLSL} ${fragment.head}
    void main() {
      #include <logdepthbuf_fragment>
      vec3 c0 = vC, n = normalize(vN), glow = vec3(0.); float cover = 1.; ${fragment.main}
      gl_FragColor = vec4(inAir(lit(c0, n) + glow, vAir), cover);
      #include <colorspace_fragment>
    }` });

/** The same shape as the sun sees it: only its distance counts. */
export const outline = vertex => new THREE.ShaderMaterial({ uniforms: AIR, side: THREE.DoubleSide, colorWrite: false, vertexShader: `#include <common>
    varying vec3 vC; uniform vec3 uSun, uEye; ${vertex.head}
    void main() { vec3 pos, nor; ${vertex.main} gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.); }`, fragmentShader: "void main() { gl_FragColor = vec4(1.); }" });

const PUFFS = 4000;                                              // at most this many soft quads in all clouds together
export class SkySystem {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer; AIR.uNoise.value = noiseTexture();
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 24), new THREE.ShaderMaterial({ uniforms: AIR, side: THREE.BackSide, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: `varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        #ifdef BEHIND
          gl_Position.z = 0.;                                     // as far away as can be (REVERSED): only the pixels that nothing else covers are painted
        #endif
      }`,
      fragmentShader: `varying vec3 vD; ${AIR_GLSL}
        float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vD), c = skyCol(d); float m = dot(d, uSun);
          if (d.y > .02) {
            vec2 q = d.xz / (d.y + .12); float a = texture2D(uNoise, q * vec2(.05, .17) + uTime * 2e-5).r, b = texture2D(uNoise, q * vec2(.21, .55) + a * .15).g;
            float ci = smoothstep(.95 - .5 * uCirrus, 1.35 - .35 * uCirrus, a + b * .55) * smoothstep(.02, .22, d.y) * .55;
            c = mix(c, mix(uHor, uSunCol, .55) * (.25 + .85 * uDay), ci);
            // A stereographic sky grid keeps the star cores round. Widen small
            // points to a pixel footprint and dim them through haze and twilight.
            if (uDay < .43) {
              float scale = 104. / (1. + d.y);
              vec2 p = d.xz * scale;
              vec3 cell = vec3(floor(p), 1.);
              float brightness = hash(cell);
              float radius = clamp(scale * max(.00074, length(dFdy(d)) * .82), .025, .26);
              if (brightness > .974) {
                vec2 offset = .3 + .4 * vec2(hash(cell + 2.), hash(cell + 3.));
                float r = length(fract(p) - offset) / radius;
                float light = exp(-2. * r * r) * (.07 + .66 * smoothstep(.974, 1., brightness));
                light *= (1. - smoothstep(.02, .43, uDay)) * (1. - ci) * smoothstep(.03, .32, d.y);
                c += vec3(.95, .97, 1.) * light * (1. - uRain);
              }
            }
          }
          if (uRain > .0 && d.y > .0) {
            vec2 uv = d.xz / (d.y + .14) * .13 + uTime * vec2(.0004, -.00019);
            float folds = texture2D(uNoise, uv).r + .36 * texture2D(uNoise, 3.2 * uv).g;
            vec3 grey = mix(vec3(.14,.18,.23), vec3(.51,.58,.66), smoothstep(.16,1.18,folds));
            c = mix(c, grey * (.018 + .94 * uDay), smoothstep(0., .27, d.y) * uRain);
          }
          c += uSunCol * smoothstep(.99997, .999985, m) * 3. * step(-.01, d.y) * (1. - smoothstep(.0,.55,uRain));
          gl_FragColor = vec4(cloudBank(c,d,14500.), 1.);
          #include <colorspace_fragment>
        }` }));
    this.dome.frustumCulled = false; this.dome.renderOrder = -1e6;
    // Painted before everything else, so it has to come before the group of houses and trees as well (scenery.js, renderOrder -1): three.js compares groups first.
    // Outside such a group the sky was painted over the houses and trees on every device without REVERSED, all phones among them: only pale shapes were left.
    const back = new THREE.Group(); back.renderOrder = LOOK.defines.REVERSED ? 0 : -2; back.add(this.dome); scene.add(back);
    this.plain = this.dome.material; if (LOOK.defines.REVERSED) { this.dome.material = this.dome.material.clone(); Object.assign(this.dome.material, { uniforms: AIR, defines: { BEHIND: 1 }, depthTest: true }); this.dome.renderOrder = 1e6; }
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    scene.add(this.sun); scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbcd4ff, 0x6b5a45, 0.9); scene.add(this.hemi);
    this.dir = new THREE.Vector3(); this.terrainTint = AIR.uTint.value;
    this.buildClouds();
    // One reusable coverage map. Rebuild only when the cloud field changes.
    const map = document.createElement("canvas");
    map.width = map.height = 512;
    this.mask = map.getContext("2d");
    const texture = AIR.uCloudMap.value = new THREE.CanvasTexture(map);
    texture.flipY = false;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    const stamp = this.stamp = document.createElement("canvas");
    stamp.width = stamp.height = 32;
    const ctx = stamp.getContext("2d"), soft = ctx.createRadialGradient(16,16,0,16,16,16);
    soft.addColorStop(0, "rgba(255,255,255,.42)");
    soft.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = soft;
    ctx.fillRect(0, 0, 32, 32);
  }
  set(latDeg, dayOfYear, solarHour) {
    const { el, az } = sunPosition(latDeg, dayOfYear, solarHour), deg = el / D2R;
    // three: x = East, y = Up, z = South
    this.dir.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)); AIR.uSun.value.copy(this.dir);
    let i = 0; while (i < LIGHT.length - 2 && deg > LIGHT[i + 1][0]) i++;
    const a = LIGHT[i], b = LIGHT[i + 1], f = THREE.MathUtils.clamp((deg - a[0]) / (b[0] - a[0]), 0, 1), mix = (k, out) => out.copy(a[k]).lerp(b[k], f);
    mix(1, AIR.uZen.value); mix(2, AIR.uHor.value); mix(3, AIR.uGlow.value); mix(4, AIR.uSunCol.value); mix(5, AIR.uTint.value);
    const day = AIR.uDay.value = a[6] + (b[6] - a[6]) * f;
    this.sun.color.copy(AIR.uSunCol.value); this.sun.intensity = 3.4 * day * THREE.MathUtils.clamp((deg + 1) / 6, 0, 1); this.hemi.intensity = 0.8 + 0.4 * day;      // a sun on the horizon lights the ground's haze, no longer the aircraft
    this.hemi.color.copy(AIR.uZen.value).lerp(AIR.uHor.value, 0.15 + 0.45 * day).lerp(MOON, 0.3 * (1 - day));        // at dusk mostly the blue from overhead, at night a little moonlight
    this.renderer.toneMappingExposure = 0.62 + 0.2 * day;
    this.night = 1 - day; this.elevationDeg = deg; this.from = this.dir;
    if (deg < -4) { this.from = MOONLIGHT; this.sun.color.copy(MOON); this.hemi.intensity *= 2.4; this.sun.intensity = 0.9 * THREE.MathUtils.smoothstep(-deg, 4, 9); }      // the aircraft keeps its shape in the dark
    this.clearSun = this.sun.intensity;
    this.clearHemi = this.hemi.intensity;
    this.rainAt(AIR.uWet.value, 0);
    return this;
  }
  // A local rain layer thins out above the cloud base. The runway stays wet
  // when the camera climbs through the layer. Strength is a visual setting.
  rainAt(strength, height) {
    AIR.uWet.value = strength;
    const amount = AIR.uRain.value = precipitationAt(strength, height);
    this.sun.intensity = this.clearSun * (1 - .86 * amount);
    this.hemi.intensity = this.clearHemi * (1 + .12 * amount);
    return amount;
  }
  /** What paint and glass reflect: this sky, with grey-green ground below it. Made anew for each time of day. */
  reflections() {
    this.mirror ??= { scene: new THREE.Scene(), maker: new THREE.PMREMGenerator(this.renderer), ground: new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthTest: false, depthWrite: false, toneMapped: false }) };
    const m = this.mirror; if (!m.scene.children.length) { const low = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 12, 0, 2 * Math.PI, Math.PI / 2, Math.PI / 2), m.ground); low.renderOrder = 1; const dome = this.dome.clone(); dome.material = this.plain; dome.renderOrder = 0; m.scene.add(dome, low); }
    m.ground.color.setRGB(0.2, 0.22, 0.17).multiply(AIR.uTint.value).multiplyScalar(0.1 + 0.9 * AIR.uDay.value);
    const old = m.made; m.made = m.maker.fromScene(m.scene, 0, 0.1, 200); old?.dispose(); return m.made.texture;
  }
  follow(pos) {          // the sunlight comes from the same side wherever the aircraft is
    this.sun.position.copy(pos).addScaledVector(this.from, 100);
    this.sun.target.position.copy(pos);
  }
  // ---------------------------------------------------------------- cumulus: soft quads lit by the sun, drawn back to front
  buildClouds() {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.puffs = new THREE.InstancedBufferAttribute(new Float32Array(4 * PUFFS), 4); this.puffs.setUsage(THREE.DynamicDrawUsage);   // centre, size
    this.looks = new THREE.InstancedBufferAttribute(new Float32Array(4 * PUFFS), 4); this.looks.setUsage(THREE.DynamicDrawUsage);   // picture offset, height in the cloud, spin
    g.setAttribute("puff", this.puffs); g.setAttribute("look", this.looks); g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({ uniforms: AIR, transparent: true, depthWrite: false, toneMapped: false,
      vertexShader: `attribute vec4 puff, look; varying vec2 vQ, vO; varying vec3 vAir, vR, vU; varying float vH, vNear, vS;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vec3 centre = puff.xyz;
          centre.xz = mod(centre.xz + modelMatrix[3].xz + 40000., 80000.) - 40000.;
          // Orient each cloud toward the viewer with its base parallel to
          // the local horizon, even when the cockpit rolls into a turn.
          vec3 eye = cameraPosition - centre;
          if (dot(eye.xz, eye.xz) < .001) eye.x = .04;
          vR = normalize(vec3(eye.z, 0., -eye.x));
          vU = normalize(cross(eye, vR));
          vNear = smoothstep(.35, 1.4, length(eye) / puff.w);
          vQ = position.xy; vO = look.xy; vH = look.z; vS = look.w;
          vAir = (1.58 * vQ.x * vR + 1.32 * vQ.y * vU) * puff.w - eye;
          vec4 mv = vec4(mat3(viewMatrix) * vAir, 1.);
          gl_Position = projectionMatrix * mv;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `uniform sampler2D uCumulus; uniform float uCumulusReady;
        varying vec2 vQ, vO; varying vec3 vAir, vR, vU; varying float vH, vNear, vS; ${AIR_GLSL}
        #include <common>
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          // Four integrated volumes. R is optical opacity, G incident top
          // light and B the difference in lighting from either side. Rotate
          // the lighting response with the sun rather than painting it on.
          if (uCumulusReady > .5) {
            float flip = vS < 3.14159 ? -1. : 1.;
            vec2 q = vQ * vec2(flip, 1.);
            q.y += .075 * sin(vS * 3.) * q.x;
            vec2 cell = step(vec2(.5), vO);
            vec2 uv = .5 * (cell + clamp(q * .5 + .5, .015, .985));
            vec3 density = texture2D(uCumulus, uv).rgb;
            float edge = max(abs(q.x), abs(q.y));
            float opacity = density.r * vNear * (1. - smoothstep(.90, .998, edge));
            if (opacity < .012) discard;
            float top = density.g / max(density.r,.035);
            float side = (2. * density.b - density.r) / max(density.r,.035);
            float sun = clamp(.42 + .57 * top - .42 * flip * side * dot(vR,uSun) +
                              .12 * vQ.y + .17 * (vH - .5), 0., 1.);
            float rim = pow(max(0.,dot(normalize(vAir),uSun)), 10.) * (1. - density.r);
            vec3 shade = mix(uZen,uHor,.61) * (.2 + .34 * uDay);
            vec3 col = mix(shade, uSunCol * (.038 + .98 * uDay), smoothstep(.2,.95,sun));
            col += uGlow * rim * (.09 + .33 * uDay);
            col = mix(col, col * vec3(.42,.49,.57), uRain);
            gl_FragColor = vec4(inAir(col,vAir), opacity * (.91 - .43 * uRain));
          } else {
            float r = length(vQ), n = texture2D(uNoise, vQ * .17 + vO).r, n2 = texture2D(uNoise, vQ * .42 + vO.yx).g, k = n * .75 + n2 * .35;
            float a = smoothstep(.05, .55, (1. - r) + (k - .62) * .95) * vNear; if (a < .01) discard;
            vec3 fwd = normalize(cross(vR, vU)), nrm = normalize(vR * (vQ.x + (n2 - .5) * .9) + vU * (vQ.y + (n - .5) * .9) + fwd * sqrt(max(0., 1.05 - r * r)));
            float lit = .5 + .5 * dot(nrm, uSun), up = clamp(vH + vQ.y * .22, 0., 1.);
            vec3 shade = mix(uZen, uHor, .62) * (.42 + .4 * uDay), c = mix(shade, uSunCol * (.1 + .93 * uDay), smoothstep(.12, .95, lit * .62 + up * .5));
            c += uGlow * pow(max(dot(normalize(vAir), uSun), 0.), 12.) * .35 * (1. - a * .6);
            // Suppress sunlit cotton-white cumulus when seen below a rain deck.
            c = mix(c, c * vec3(.34,.41,.48), uRain);
            gl_FragColor = vec4(inAir(c, vAir), a * (.93 - .78 * uRain));
          }
          #include <colorspace_fragment>
        }` });
    this.clouds = new THREE.Mesh(g, mat); this.clouds.frustumCulled = false; this.clouds.renderOrder = 50; this.scene.add(this.clouds); this.list = []; this.sortAt = new THREE.Vector3(1e9, 0, 0);
  }
  // cumulus field: coverage 0..1, base height [m MSL]
  setClouds(coverage, baseH, seed = 7) {
    let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), out = [];
    const clouds = Math.round(coverage * 330); AIR.uCirrus.value = 0.25 + 0.6 * coverage; AIR.uHaze.value = 1 / (46000 - 18000 * coverage);
    for (let i = 0; i < clouds && out.length < PUFFS - 30; i++) {
      const r = 2600 + 35400 * rnd() ** .85, a = rnd() * 2 * Math.PI, x = r * Math.cos(a), z = r * Math.sin(a), w = (260 + 900 * rnd() ** 2) * (0.75 + 0.5 * coverage), h = w * (0.35 + 0.5 * rnd()), n = 8 + Math.round(w / 90), turn = rnd() * Math.PI;
      for (let k = 0; k < n && out.length < PUFFS; k++) {
        const u = (rnd() + rnd() - 1), v = (rnd() + rnd() - 1) * 0.6, up = rnd() ** 1.4 * (1 - 0.75 * Math.hypot(u, v)), size = w * (0.24 + 0.2 * rnd()) * (1 - 0.35 * up);
        out.push([x + w * (u * Math.cos(turn) - v * Math.sin(turn)), baseH + size * 0.55 + up * h, z + w * (u * Math.sin(turn) + v * Math.cos(turn)), size, rnd(), rnd(), up, rnd() * 6.283]);
      }
    }
    this.list = out; this.sortAt.set(1e9, 0, 0);
    this.mask.fillStyle = "black";
    this.mask.fillRect(0,0,512,512);
    const scale = 512 / 80000;
    for (const [x, ,z, size] of out) {
      const r = scale * size * 1.62;
      this.mask.drawImage(this.stamp, 256 + scale * x - r, 256 + scale * z - r, r * 2, r * 2);
    }
    AIR.uCloudMap.value.needsUpdate = true;
    if (AIR.uLayer.value.y !== baseH + 320) AIR.uLayer.value.set(0, baseH + 320, 0);
    this.relativeEye ??= new THREE.Vector3();
  }
  // each frame: time for water and cirrus; the clouds are sorted again when the camera has moved
  update(dt, camera, wind) {
    AIR.uTime.value += dt;
    AIR.uEye.value.copy(camera.position);
    // Carry the layer east/south in the local scene, independent of camera.
    const layer = AIR.uLayer.value;
    if (wind) {
      layer.x = (layer.x + dt * wind[1] + 120000) % 80000 - 40000;
      layer.z = (layer.z - dt * wind[0] + 120000) % 80000 - 40000;
    }
    this.clouds.position.set(layer.x, 0, layer.z);
    if (!this.list.length) { this.clouds.geometry.instanceCount = 0; return; }
    const p = this.relativeEye.copy(camera.position).sub(this.clouds.position);
    if (p.distanceToSquared(this.sortAt) < 60 * 60) return;
    this.sortAt.copy(p); const L = this.list; for (const c of L) c.d = ((c[0] - p.x + 120000) % 80000 - 40000) ** 2 + (c[1] - p.y) ** 2 + ((c[2] - p.z + 120000) % 80000 - 40000) ** 2;
    L.sort((a, b) => b.d - a.d);
    L.forEach((c, i) => { this.puffs.array.set([c[0], c[1], c[2], c[3]], 4 * i); this.looks.array.set([c[4], c[5], c[6], c[7]], 4 * i); });
    this.puffs.needsUpdate = this.looks.needsUpdate = true; this.clouds.geometry.instanceCount = L.length;
  }
}

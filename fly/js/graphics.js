// How good the picture is, and how it reaches the screen. Four levels, or automatic. The world is drawn into a
// picture of its own, whose sharpness follows what the graphics card can keep up with, up as well as down; then darker
// corners where things meet, and sharpening, are added. Phones go the same way with less memory and their own rule for the
// sharpness (steady), because most of them don't tell how long the graphics chip works.
import * as THREE from "three";
import { LOOK, AIR } from "./sky.js";
import { Shade } from "./shade.js";

// ratio: pixels drawn per point of the screen, from and to; samples: per pixel at edges; shade: pixels across a shadow map; corners: darker where things meet;
// glow: lamps shine beyond white at night and bleed into the picture around them; mirror: sharpness of what a wet runway reflects;
// photoZ, fine, photos: sharpest level of the aerial photos, four at once, how many are kept; detail: grass and soil close up; reach: how far trees are drawn
const LEVELS = {
  low: { ratio: [0.7, 1], glow: false, mirror: 0, samples: 4, shade: 0, corners: 0, photoZ: 17, fine: false, photos: 400, detail: false, aniso: 4, reach: 0.6 },
  medium: { ratio: [0.85, 1.5], glow: true, mirror: 0.35, samples: 4, shade: 1024, corners: 0, photoZ: 18, fine: false, photos: 500, detail: true, aniso: 4, reach: 0.8 },
  high: { ratio: [1, 2], glow: true, mirror: 0.5, samples: 4, shade: 2048, corners: 8, photoZ: 19, fine: true, photos: 260, detail: true, aniso: 8, reach: 1 },
  ultra: { ratio: [1.5, 3], glow: true, mirror: 0.75, samples: 8, shade: 4096, corners: 14, photoZ: 19, fine: true, photos: 420, detail: true, aniso: 16, reach: 1.6 },
};
// What a phone does differently. It has the same houses, shadows and surfaces; the photos kept at a time and the sizes of the pictures respect its memory.
const PHONE = {
  low: { ratio: [0.75, 1.25], photos: 160, reach: 0.5 }, medium: { ratio: [0.85, 1.6], mirror: 0, photoZ: 17, photos: 200, reach: 0.65 },
  high: { ratio: [0.9, 2], mirror: 0.35, corners: 0, photoZ: 18, photos: 110, aniso: 4, reach: 0.85 }, ultra: { ratio: [1.25, 3], mirror: 0.5, samples: 4, shade: 2048, corners: 8, photos: 140, aniso: 8 },
};
export const NAMES = Object.keys(LEVELS);
const ROOM = 9.5, FULL = 11.5;             // work for the graphics card per picture [ms], in the heavier pictures: below ROOM there is some to spare, above FULL some pictures come late at 60 a second, because the browser needs its share for the page

const pass = (fragment, uniforms) => new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: "varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: `varying vec2 vUv; ${fragment}` });

export class Graphics {
  constructor(phone) {
    this.phone = phone; let kept = {}; try { kept = JSON.parse(localStorage.getItem(this.key = phone ? "sixdof-graphics-phone" : "sixdof-graphics")) || {}; } catch { /* starts afresh */ }
    this.lean = phone && navigator.deviceMemory <= 4 || !!kept.lean;          // little memory: smaller ground pictures and fewer photos
    this.auto = !NAMES.includes(kept.pick); this.level = this.auto ? NAMES.includes(kept.level) && kept.level !== "ultra" ? kept.level : this.lean ? "medium" : "high" : kept.pick; const last = kept.level === this.level && kept.ratio > 0 ? kept.ratio : phone ? 1.5 : 1.25;       // it starts as sharp as the last flight ended, not with a struggle
    // Distances stored from far to near need no correction in every pixel, so the card can skip what is hidden. Where that is missing: the way it was.
    let reversed = false; { const g = document.createElement("canvas").getContext("webgl2"); reversed = !!g?.getExtension("EXT_clip_control"); g?.getExtension("WEBGL_lose_context")?.loseContext(); }
    this.renderer = new THREE.WebGLRenderer({ antialias: false, reverseDepthBuffer: reversed, logarithmicDepthBuffer: !reversed, powerPreference: "high-performance" });
    const gl = this.gl = this.renderer.getContext(); this.reversed = reversed; this.extensions(); if (reversed) LOOK.defines.REVERSED = 1;
    this.w = this.h = 1; this.spent = { sum: 0, n: 0, slow: 0, calm: 0, wait: 0, tries: 0, up: false }; this.fps = 0;
    this.quality = { small: phone, lean: this.lean, buildings: 40000, corners: Infinity, trees: phone ? 18000 : 26000 }; this.shade = new Shade(this.renderer); this.set(Math.max(this.low, Math.min(this.top, last)));
    new THREE.TextureLoader().load("scenery/detail.webp", t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; AIR.uDetail.value = t; this.detail = true; this.defines(); });
    this.passes(); this.guard();
  }
  /** What the browser forgets when it takes the graphics chip away for a while, set at the start and again afterwards. */
  extensions() {
    const gl = this.gl, half = !!gl.getExtension("EXT_color_buffer_half_float"), float = !!gl.getExtension("EXT_color_buffer_float") || this.phone && half;
    if (this.reversed) {
      const e = gl.getExtension("EXT_clip_control"); e.clipControlEXT(e.LOWER_LEFT_EXT, e.ZERO_TO_ONE_EXT); const d = this.renderer.state.buffers.depth; d.setClear(0.5); d.setClear(1);      // three.js r170 sets the other range here, and leaves an empty picture as near instead of far
      // It also forgets to turn round the offset that lifts windows and stripes off the skin, and pushed them under it: every design was plain white. The hangar's newer three.js does this itself.
      if (!this.turned) { this.turned = true; const offset = gl.polygonOffset.bind(gl); gl.polygonOffset = (factor, units) => offset(-factor, -units); }
    }
    this.bright = this.corners = float; this.timer = this.phone ? null : gl.getExtension("EXT_disjoint_timer_query_webgl2"); this.asked = []; this.took = []; this.running = null;
  }
  /** Phones take the graphics chip away when another app needs it or the memory runs short. The picture comes back by itself; onlost and onback tell the simulator. */
  guard() {
    const c = this.renderer.domElement; let since = 0; this.lost = false;
    c.addEventListener("webglcontextlost", () => {
      this.lost = true; since = performance.now(); this.asked = []; this.running = null; this.coming = null; this.onlost?.();
      const look = () => { if (!this.lost) return; if (document.hidden) since = performance.now(); else if (performance.now() - since > 5000) return this.onlost?.(true); setTimeout(look, 500); }; setTimeout(look, 500);
    });
    c.addEventListener("webglcontextrestored", () => {
      this.extensions(); this.target?.dispose(); this.target?.depthTexture?.dispose(); this.target = null; this.nook?.dispose(); this.nook = null; this.halo?.forEach(t => t.dispose()); this.halo = null;
      const px = this.L.shade; this.shade.resize(0); this.shade.resize(px); this.lost = false; this.size(true); this.onback?.();
    });
  }
  /** The last flight ended because the phone ran out of memory: from now on with less. */
  spare() { this.lean = this.quality.lean = true; if (this.auto && NAMES.indexOf(this.level) > 1) this.level = "medium"; this.set(Math.min(this.top, this.ratio)); this.keep(); }
  /** The finer surfaces, 2.9 MB. Asked for once the world is on the screen, so that they do not share a slow line with it. */
  extras() {
    const phone = this.phone;
    // Data maps use linear samples. The original materials remain usable
    // until each map finishes loading, or indefinitely if it is missing.
    const load = (file, map, ready, tile, anisotropy = 1) => {
      new THREE.TextureLoader().load("scenery/" + file, t => {
        if (tile) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy; }
        map.value = t; ready.value = 1;
      }, undefined, () => { ready.value = 0; });
    };
    load("ww-cumulus.png", AIR.uCumulus, AIR.uCumulusReady, false);
    load("ww-pavement.png", AIR.uPaving, AIR.uPavingReady, true, phone ? 2 : 8);
    // The relief map is sampled at four scales. Use trilinear filtering here
    // to keep the cost of oblique views bounded across the landscape.
    load("ww-relief.png", AIR.uRelief, AIR.uReliefReady, true);
  }
  /** After dark the picture keeps values above white, so that lamps can glow. By day nothing needs them, and the picture stays small. */
  dark(night) {
    const on = this.bright && !!this.L.glow && night > (this.night ? 0.35 : 0.45); AIR.uGlare.value = on ? 1 + 5 * THREE.MathUtils.smoothstep(night, 0.35, 0.9) : 1;
    if (on === !!this.night) return; this.night = on; this.target?.dispose(); this.target?.depthTexture?.dispose(); this.target = null; this.size();
  }
  get L() { const l = LEVELS[this.level]; if (!this.phone) return l; const p = { ...l, ...PHONE[this.level] }; if (this.lean) p.photos = Math.round(p.photos * 0.6); return p; }
  get top() { const [lo, hi] = this.L.ratio; return Math.max(lo, Math.min(hi, devicePixelRatio * (this.level === "ultra" && !this.phone ? 1.5 : 1))); }
  get low() { return Math.min(this.top, this.L.ratio[0]); }
  /** The graphics card that draws, by its short name, or "" where the browser keeps it to itself. */
  get card() {
    if (this.named !== undefined) return this.named; const e = this.gl.getExtension("WEBGL_debug_renderer_info"), full = e ? String(this.gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : "";
    return this.named = (full.match(/^ANGLE \([^,]*, (.*?)(?: \(0x| Direct3D| OpenGL|,|\)$)/)?.[1] ?? "").replace(/\((R|TM)\)/gi, "").trim();
  }
  /** The person's choice: a level, or null for automatic. */
  choose(level) { this.coming = null; this.auto = !level; if (level) this.level = level; this.spent.tries = 0; this.spent.from = this.spent.cap = null; this.set(this.phone ? Math.min(this.top, 1.6) : this.top); this.keep(); }
  keep() { try { localStorage.setItem(this.key, JSON.stringify({ ...(this.lean && this.phone ? { lean: true } : {}), pick: this.auto ? "auto" : this.level, level: this.level, ratio: +this.ratio.toFixed(2) })); } catch { /* not kept */ } }
  set(ratio = this.top) {
    const { photoZ, fine, photos, aniso, reach } = this.L; Object.assign(this.quality, { photoZ, fine, photos, aniso, reach }); this.shade.resize(this.L.shade); this.ratio = ratio; this.spent.sum = this.spent.n = this.spent.slow = 0; this.took.length = 0;
    this.defines(); this.target?.dispose(); this.target?.depthTexture?.dispose(); this.target = null; this.size(); this.changed?.();
  }
  defines() { if (this.wants(this.L) && this.scene) LOOK.renew(this.scene); }
  /** Notes what the shaders of a level are built with. True: that is something else than before. */
  wants(L) {
    const want = { SHADE: L.shade > 0, DETAIL: L.detail && !!this.detail }; let other = false; for (const [k, on] of Object.entries(want)) if (on !== k in LOOK.defines) { other = true; if (on) LOOK.defines[k] = 1; else delete LOOK.defines[k]; }
    return other;
  }
  /**
   * Another level in the middle of a flight. Its shaders take the graphics driver one to three seconds, and the picture stood still for that long. So
   * they are built beforehand, one after the other, while the flight goes on with the old ones; the level changes once all are there.
   */
  turn(level) { this.coming = { level, list: null, since: performance.now() }; }
  prepare(scene, camera) {
    const c = this.coming, R = this.renderer, old = { ...LOOK.defines }, next = { ...LEVELS[c.level], ...(this.phone ? PHONE[c.level] : {}) }, t0 = performance.now(), known = o => R.properties.get(o).programs;
    const other = this.wants(next), back = () => { for (const k in LOOK.defines) delete LOOK.defines[k]; Object.assign(LOOK.defines, old); };
    if (!c.list) { c.list = []; const met = new Set(); if (other) scene.traverse(o => [o.material].flat().forEach(m => { if (m && !met.has(m) && known(m) && (m.userData.shaded || m.defines === LOOK.defines)) { met.add(m); c.list.push([o, m]); } })); c.had = new Set(R.info.programs); }
    const one = [], target = R.getRenderTarget(), late = performance.now() - c.since > 30000; let fresh = null; R.setRenderTarget(this.target);      // the shaders depend on where the picture goes
    // one at a time, and the next only when the driver has finished: several at once held up the picture for half a second
    const waits = () => { fresh = R.info.programs.filter(p => !c.had.has(p)); return fresh.length > 0; };
    while (!waits() && c.list.length && performance.now() - t0 < 2) {
      const [o, m] = c.list.pop(); if (!known(m)) continue;                // thrown away in the meantime
      const kids = o.children, all = o.material; o.children = one; o.material = m; LOOK.redo(m); R.compile(o, camera, scene); o.children = kids; o.material = all; back(); LOOK.redo(m); this.wants(next);
    }
    back(); R.setRenderTarget(target);
    if (fresh.length && !late) { const p = fresh[0]; if (p.isReady()) { p.getUniforms(); p.getAttributes(); c.had.add(p); } return; }
    if (c.list.length && !late) return;
    this.coming = null; this.level = c.level; this.set(Math.min(this.top, 1.1)); this.keep();
  }
  resize(w, h) { this.w = Math.max(1, w); this.h = Math.max(1, h); this.size(true); }
  /** Pixels from top to bottom of the drawn world. */
  get pixels() { return this.target?.height ?? 1; }
  size(window = false) {
    if (this.lost) return;
    if (window) { const r = Math.min(devicePixelRatio, 2), now = `${r} ${this.w} ${this.h}`; if (now !== this.sized) { this.sized = now; this.renderer.setPixelRatio(r); this.renderer.setSize(this.w, this.h); } }      // only when it really changed: a new size empties the screen, which showed as a flash
    const w = Math.max(1, Math.floor(this.w * this.ratio)), h = Math.max(1, Math.floor(this.h * this.ratio)); if (this.target?.width === w && this.target.height === h) return;
    if (!this.target) {
      const depthTexture = new THREE.DepthTexture(w, h, this.reversed ? THREE.FloatType : THREE.UnsignedIntType), most = this.gl.getParameter(this.gl.MAX_SAMPLES);
      this.target = new THREE.WebGLRenderTarget(w, h, { samples: Math.min(most, this.L.samples), depthTexture, resolveDepthBuffer: this.corners && this.L.corners > 0 });
      // the finished colours of the screen go into it, as if it were the screen itself
      this.target.isXRRenderTarget = true; this.target.texture.colorSpace = THREE.SRGBColorSpace; this.target.texture.internalFormat = this.night ? "RGBA16F" : "RGBA8"; if (this.night) this.target.texture.type = THREE.HalfFloatType;
    } else this.target.setSize(w, h);
    const a = Math.max(1, w >> 1), b = Math.max(1, h >> 1); if (this.corners) (this.nook ??= new THREE.WebGLRenderTarget(a, b, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false })).setSize(a, b);
    if (this.night) for (let i = 0, x = w >> 2, y = h >> 2; i < 5; i++, x >>= 1, y >>= 1) ((this.halo ??= [])[i] ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })).setSize(Math.max(1, x), Math.max(1, y));
    else if (this.halo) { this.halo.forEach(t => t.dispose()); this.halo = null; }
  }
  passes() {
    const near = `uniform sampler2D uDepth; uniform vec2 uK; float away(vec2 uv) { float z = texture2D(uDepth, uv).r; ${this.reversed ? "return uK.x / (z + uK.y);" : "return exp2(z * uK.x) - 1.;"} }`;
    this.uniforms = { uBeads: { value: new THREE.Vector3() }, uPic: { value: null }, uNook: { value: null }, uDepth: { value: null }, uK: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() }, uLens: { value: new THREE.Vector4() }, uMany: { value: 8 }, uOn: { value: 0 }, uSharp: { value: 0.2 }, uFrom: { value: null }, uStep: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uHalo: { value: null }, uHaloK: { value: 0 } };
    // The glow of bright lamps: the picture gets smaller five times and keeps only what is bright, then each size is laid softly
    // over the next larger one. Single bright pixels count less, or the glow of a distant lamp would flicker.
    this.shrink = pass(`uniform sampler2D uFrom; uniform vec2 uStep; uniform float uFirst;
      vec4 bright(vec2 uv) { vec3 c = min(texture2D(uFrom, uv).rgb, vec3(6.)); if (uFirst < .5) return vec4(c, 1.); float m = max(c.r, max(c.g, c.b)); return vec4(c * smoothstep(.62, 1.15, m), 1.) / (1. + m); }
      void main() {
        vec4 s = bright(vUv) * 4.; for (float x = -1.; x < 2.; x += 2.) for (float y = -1.; y < 2.; y += 2.) s += bright(vUv + vec2(x, y) * uStep) + .5 * bright(vUv + vec2(x, y) * uStep * 2.);
        gl_FragColor = vec4(s.rgb / s.a, 1.);
      }`, this.uniforms);
    this.grow = pass(`uniform sampler2D uFrom; uniform vec2 uStep;
      void main() {
        vec3 s = texture2D(uFrom, vUv).rgb * 4.; for (float x = -1.; x < 2.; x += 2.) { s += (texture2D(uFrom, vUv + vec2(x, 0.) * uStep).rgb + texture2D(uFrom, vUv + vec2(0., x) * uStep).rgb) * 2.; for (float y = -1.; y < 2.; y += 2.) s += texture2D(uFrom, vUv + vec2(x, y) * uStep).rgb; }
        gl_FragColor = vec4(s / 16., 1.);
      }`, this.uniforms); Object.assign(this.grow, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    // How much of the open sky the things close by hide from each point, from the distances in the picture. Out: light left, distance.
    this.nooks = pass(`${near} uniform vec2 uPx; uniform vec4 uLens; uniform float uMany;
      vec3 at(vec2 uv) { float d = away(uv); return vec3((uv * 2. - 1. + uLens.zw) / uLens.xy, -1.) * d; }
      void main() {
        vec3 p = at(vUv); float d = -p.z; if (d > 1500.) { gl_FragColor = vec4(1., 1500., 0., 1.); return; }
        vec3 l = p - at(vUv - vec2(uPx.x, 0.)), r = at(vUv + vec2(uPx.x, 0.)) - p, b = p - at(vUv - vec2(0., uPx.y)), t = at(vUv + vec2(0., uPx.y)) - p;
        vec3 n = cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t); n /= max(length(n), 1e-12);
        float R = min(d * .2, .7 + d * .016), px = min(R / d * uLens.y * .5, .12), turn = mod(floor(gl_FragCoord.x), 4.) * 4. + mod(floor(gl_FragCoord.y) * 7., 16.), hid = 0.;
        for (float i = 0.; i < 14.; i++) {
          if (i >= uMany) break; float a = i * 2.39996 + turn * .3927, s = sqrt((i + .5) / uMany) * px; vec3 v = at(vUv + vec2(cos(a) * uPx.x / uPx.y, sin(a)) * s) - p; float q = dot(v, v) / (R * R);
          hid += max(0., dot(v, n) / (length(v) + 1e-4) - .12) * max(0., 1. - q);
        }
        gl_FragColor = vec4(1. - smoothstep(0., 1., hid / uMany * 1.5) * (1. - smoothstep(400., 1500., d)), d, 0., 1.);
      }`, this.uniforms);
    this.last = pass(`${near} uniform sampler2D uPic, uNook, uHalo; uniform vec2 uPx; uniform float uOn, uSharp, uHaloK; uniform vec3 uBeads;
      // One layer on the glass. A bead slowly grows, slips and is swept
      // upwards by airflow. Sample the scene through its rounded edge.
      vec3 windshield(vec3 c) {
        if (uBeads.x <= .01 || away(vUv) < 1.08) return c;
        vec2 grid = vUv * vec2(uPx.y / uPx.x, 1.) * 27.;
        vec2 id = floor(grid);
        vec3 hash = fract(vec3(id.xyx) * vec3(.1031,.103,.0973));
        hash += dot(hash, hash.yzx + 33.33);
        hash = fract((hash.xxy + hash.yzz) * hash.zyx);
        if (hash.z > uBeads.x * .78) return c;
        float life = fract(hash.x * 7. + uBeads.y * (.72 + hash.y * .4));
        vec2 q = fract(grid) - .5 - (hash.xy - .5) * .45;
        q.y -= (life * life - .35) * uBeads.z * .11;
        q.y *= .91 - .19 * abs(uBeads.z);
        float r = length(q) / (.065 + .082 * hash.x);
        float k = (1. - smoothstep(.72,1.,r)) * smoothstep(0.,.18,life) * (1. - smoothstep(.75,1.,life));
        if (k <= .001) return c;
        vec3 refractCol = texture2D(uPic, vUv - q * .175).rgb;
        float shine = smoothstep(.012,.06,q.y - .65 * q.x);
        return mix(c, refractCol * (.83 - .24 * r) + .38 * shine, .82 * k);
      }
      void main() {
        vec3 c = texture2D(uPic, vUv).rgb, a = texture2D(uPic, vUv + vec2(uPx.x, 0.)).rgb, b = texture2D(uPic, vUv - vec2(uPx.x, 0.)).rgb, d = texture2D(uPic, vUv + vec2(0., uPx.y)).rgb, e = texture2D(uPic, vUv - vec2(0., uPx.y)).rgb;
        vec3 lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e))); c = clamp(c + (c * 4. - a - b - d - e) * uSharp * .5, lo, hi);      // sharper, without bright rims
        if (uOn > .5) {
          float z = away(vUv), sum = 0., all = 0.;
          for (int i = 0; i < 4; i++) { vec2 q = texture2D(uNook, vUv + vec2(i < 2 ? -2. : 2., (i & 1) == 0 ? -2. : 2.) * uPx).rg; float w = 1. / (.03 + abs(q.y - min(z, 1500.)) / z); sum += q.x * w; all += w; }
          c *= sum / all;
        }
        c = windshield(c); if (uHaloK > 0.) c = min(c, 1.) + texture2D(uHalo, vUv).rgb * uHaloK;
        gl_FragColor = vec4(c, 1.);
      }`, this.uniforms);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); this.sheet = new THREE.Mesh(g, this.last); this.sheet.frustumCulled = false; this.wall = new THREE.Scene(); this.wall.add(this.sheet); this.eye = new THREE.Camera();
  }
  glass(dt, rain, speed) {
    const b = this.uniforms.uBeads.value;
    const flow = Math.min(1, speed / 55);
    b.set(rain, b.y + dt * (.21 + .47 * flow), flow * 2 - .8);
  }
  render(scene, camera) {
    this.scene = scene; if (this.lost) return; const R = this.renderer; this.clock(true);
    {
      const u = this.uniforms, t = this.target, { near: n, far: f, projectionMatrix: { elements: m } } = camera, nooks = this.corners && this.L.corners > 0;
      // The windshield uses depth to avoid drawing beads on instruments.
      // Low and Medium normally skip that copy when ambient occlusion is off.
      t.resolveDepthBuffer = nooks || u.uBeads.value.x > .01;
      R.setRenderTarget(t); R.render(scene, camera);
      u.uPic.value = t.texture; u.uDepth.value = t.depthTexture; u.uPx.value.set(1 / t.width, 1 / t.height); u.uLens.value.set(m[0], m[5], m[8], m[9]); u.uK.value.set(...(this.reversed ? [n * f / (f - n), n / (f - n)] : [Math.log2(f + 1), 0])); u.uOn.value = nooks ? 1 : 0; u.uMany.value = this.L.corners; u.uSharp.value = 0.2;
      if (nooks) { this.sheet.material = this.nooks; R.setRenderTarget(this.nook); R.render(this.wall, this.eye); u.uNook.value = this.nook.texture; }
      u.uHaloK.value = 0; if (this.night) this.glow(R, u);
      this.sheet.material = this.last; R.setRenderTarget(null); R.render(this.wall, this.eye); u.uNook.value = u.uHalo.value = u.uFrom.value = null;
    }
    this.clock(false); if (this.coming) this.prepare(scene, camera);
  }
  glow(R, u) {
    const h = this.halo, draw = (m, from, to, first) => { u.uFrom.value = from.texture; u.uStep.value.set(1 / from.width, 1 / from.height); u.uFirst.value = first ? 1 : 0; this.sheet.material = m; R.setRenderTarget(to); R.render(this.wall, this.eye); }, clears = R.autoClear;
    h.forEach((t, i) => draw(this.shrink, i ? h[i - 1] : this.target, t, !i)); R.autoClear = false; for (let i = h.length - 1; i > 0; i--) draw(this.grow, h[i], h[i - 1]); R.autoClear = clears;
    u.uHalo.value = h[0].texture; u.uHaloK.value = 0.3;
  }
  /** How long the graphics card works on a picture, where the browser tells. */
  clock(start) {
    const e = this.timer, gl = this.gl; if (!e) return;
    if (start) { this.count = (this.count || 0) + 1; if (this.count % 6 || this.asked.length > 3) return; this.running = gl.createQuery(); gl.beginQuery(e.TIME_ELAPSED_EXT, this.running); return; }
    if (this.running) { gl.endQuery(e.TIME_ELAPSED_EXT); this.asked.push(this.running); this.running = null; }
    while (this.asked.length && gl.getQueryParameter(this.asked[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.asked.shift(), ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; if (!gl.getParameter(e.GPU_DISJOINT_EXT) && ms > 0 && ms < 1000) this.took.push(ms); gl.deleteQuery(q); }
  }
  /** since: time since the last picture [s]; idle: nothing to be learned from it (loading, out of sight). Sharpness first, then the level if that is automatic. */
  tune(since, idle) {
    const s = this.spent; if (idle || since > 1 || this.coming) { s.sum = s.n = 0; this.took.length = 0; s.gaps = []; return; }
    s.sum += since; if (this.phone) (s.gaps ??= []).push(since); if (++s.n < 8 || s.sum < 1.5) return;
    // on a phone the usual gap counts: a few late pictures while the landscape comes in say nothing about the chip
    const usual = this.phone ? s.gaps.sort((a, b) => a - b)[Math.floor(s.gaps.length * 0.7)] : 0; s.gaps = []; const each = usual || s.sum / s.n, now = performance.now(), work = this.took.length > 2 ? this.took.sort((a, b) => a - b)[Math.floor(this.took.length * 0.8)] : null; this.fps = Math.round(1 / each); this.work = work; s.sum = s.n = 0; this.took.length = 0;
    if (this.phone) return this.steady(each, now); const { low, top } = this, slow = each > 1 / 55 && (work === null || work > ROOM * 0.65) || work > FULL && (this.auto || each > 1 / 58);                  // late pictures count even when this page alone would fit: a screen recorder or a second window takes its share too. A slow page with an idle graphics card gains nothing from a blurred picture
    if (slow) {
      s.calm = 0; if (++s.slow < 2 && !(work > FULL * 1.15)) return; s.slow = 0; if (s.up) { s.up = false; s.wait = now + 20000 * 2 ** Math.min(5, ++s.tries); }
      const to = this.ratio * (work ? Math.min(0.92, Math.max(0.7, Math.sqrt(ROOM / work))) : 0.85);
      if (this.ratio > low * 1.02) { this.ratio = Math.max(low, to); this.size(); s.wait = Math.max(s.wait, now + 8000); this.keep(); } else if (this.auto && this.level !== "low") { this.lowered = now; this.turn(NAMES[NAMES.indexOf(this.level) - 1]); } else if (this.quality.reach > 0.3) { this.quality.reach *= 0.7; s.wait = now + 20000 * 2 ** Math.min(5, s.tries++); this.changed?.(); }
      return;
    }
    s.slow = 0; if (now < s.wait) return; const up = Math.min(top, this.ratio * 1.12);
    if (this.ratio < top * 0.98) { if ((work !== null ? work * (up / this.ratio) ** 2 < ROOM : each < 1 / 57) && ++s.calm > (work !== null ? 2 : 4)) { s.calm = 0; s.up = true; this.ratio = up; this.size(); this.keep(); } return; }
    const full = this.L.reach; if (this.quality.reach < full * 0.99) { if ((work !== null ? work < ROOM * 0.8 : each < 1 / 57) && ++s.calm > 4) { s.calm = 0; this.quality.reach = Math.min(full, this.quality.reach / 0.7); this.changed?.(); } return; }     // fast again: trees and houses come back
    s.up = false; if (this.auto && NAMES.indexOf(this.level) < 2 && work !== null && work < 6 && !(now - this.lowered < 120000) && ++s.calm > 5) { s.calm = 0; this.turn(NAMES[NAMES.indexOf(this.level) + 1]); }
  }
  /**
   * The same for phones, which don't tell how long the graphics chip works: only the time between pictures counts. Below 45 a second it draws
   * fewer pixels, then fewer details. If far fewer pixels don't make it faster, something else sets the pace (battery saving holds many phones at 30
   * a second): then the sharp picture comes back and stays. Trees and houses are never taken away.
   */
  steady(each, now) {
    const s = this.spent, { low, top } = this;
    if (s.cap && now > s.cap.until) s.cap = null;
    if (each > (s.cap ? s.cap.each : 1 / 45)) {
      s.calm = 0; if (++s.slow < 2) return; s.slow = 0; if (s.up) { s.up = false; s.wait = now + 20000 * 2 ** Math.min(5, ++s.tries); }
      s.from ??= { each, ratio: this.ratio }; const least = this.ratio <= low * 1.02;
      if (s.from.each * 0.93 < each && (least || this.ratio < s.from.ratio * 0.62) && s.from.ratio > low * 1.3) { s.cap = { each: each * 1.25, until: now + 90000 }; this.ratio = s.from.ratio; s.from = null; this.size(); this.keep(); return; }
      if (!least) { this.ratio = Math.max(low, this.ratio * 0.78); this.size(); s.wait = Math.max(s.wait, now + 8000); this.keep(); }
      else if (this.auto && this.level !== "low") { this.lowered = now; s.from = null; this.turn(NAMES[NAMES.indexOf(this.level) - 1]); }
      return;
    }
    // the last step up cost smoothness: take it back and wait longer before the next try
    if (s.up && each > 1 / 54) { s.up = false; s.calm = 0; s.wait = now + 20000 * 2 ** Math.min(5, ++s.tries); this.ratio = Math.max(low, this.ratio / 1.12); this.size(); this.keep(); return; }
    s.slow = 0; s.from = null; if (s.cap || now < s.wait) return;
    if (each < 1 / 56 && this.ratio < top * 0.98 && ++s.calm > 1) { s.calm = 0; s.up = true; this.ratio = Math.min(top, this.ratio * 1.12); this.size(); this.keep(); } else if (this.ratio >= top * 0.98) s.up = false;
  }
}

// The ground: a quadtree of Web-Mercator tiles refined around the camera, each a 32 x 32 grid with skirts that hide
// cracks between levels. Heights and pictures come with the simulator (scenery/<airport>/, made by
// tools/build_scenery.py). Where the internet allows, sharper satellite photos from Esri are laid over them.
// The flight model takes its heights from the same data (raw), so wheels touch what is drawn.
import * as THREE from "three";
import { tileLat, tileLon, lonToTileX, latToTileY, curvatureDrop } from "./geo.js";
import { AIR, inAir } from "./sky.js";

const SEG = 32, MAX_Z = 17, ROOT_Z = 9, SPLIT = 2.2, BUILD_MS = 7, PHOTOS_AT_ONCE = 8;
export const NEAR = 6144, MID = 20480;
export const FIELD = 2048, FAR = 61440; const N_MID = 1537, N_FAR = 1025;             // as in tools/build_scenery.py
const PHOTO = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

export const unzip = async blob => new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
// one height raster: residuals of a plane predictor, low bytes first, then high bytes
function decode(bytes, at, n, step) {
  const N = n * n, out = new Float32Array(N), v = new Int32Array(N);
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const z = bytes[at + k] | bytes[at + N + k] << 8, d = (z >> 1) ^ -(z & 1);
    v[k] = d + (j ? i ? v[k - 1] + v[k - n] - v[k - n - 1] : v[k - n] : i ? v[k - 1] : 0); out[k] = v[k] * step;
  }
  return out;
}

export const GROUND_GLSL = `
uniform sampler2D uField, uNear, uMid, uFar, uCover, uTown;
vec3 groundPicture(vec2 p) {
  float m = max(abs(p.x), abs(p.y)); vec3 f = texture2D(uField, p / ${2 * FIELD}. + .5).rgb, a = texture2D(uNear, p / ${2 * NEAR}. + .5).rgb, b = texture2D(uMid, p / ${2 * MID}. + .5).rgb, c = texture2D(uFar, p / ${2 * FAR}. + .5).rgb;
  return mix(f, mix(a, mix(b, c, smoothstep(18000., 20400., m)), smoothstep(5400., 6100., m)), smoothstep(1800., 2040., m));
}`;

export class Terrain {
  constructor(scene, frame, heightFilter, icao, small = false) {
    this.scene = scene; this.frame = frame; this.filter = heightFilter; this.small = small; // filter(N, E, h) -> h
    this.group = new THREE.Group(); scene.add(this.group); this.tiles = new Map(); this.frameNo = 0; this.disposed = false;
    this.photos = { on: true, queue: [], active: 0, ok: 0, failed: 0 };
    const grey = new THREE.DataTexture(new Uint8Array([96, 104, 84, 255]), 1, 1); grey.colorSpace = THREE.SRGBColorSpace; grey.needsUpdate = true; const none = new THREE.DataTexture(new Uint8Array(4), 1, 1); none.needsUpdate = true;
    this.uniforms = { uField: { value: grey }, uNear: { value: grey }, uMid: { value: grey }, uFar: { value: grey }, uCover: { value: none }, uTown: { value: none } }; this.blank = [grey, none];
    this.mat = this.material(null); this.stats = { loaded: 0, visible: 0, photos: 0 };
    const cz = ROOT_Z, cx = Math.floor(lonToTileX(frame.lon0, cz)), cy = Math.floor(latToTileY(frame.lat0, cz)); this.roots = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) this.roots.push(this.tile(cz, cx + dx, cy + dy));
    this.dir = `scenery/${icao}/`; this.problem = null; this.painted = this.there = false;     // first pictures in; ground complete enough to show
    // heights: resolved when there is ground to stand on. ready: when the sharp pictures are there too.
    files.airport(this.dir); this.heights = this.shape(); this.ready = Promise.all([this.heights, this.pictures()]).catch(e => { console.warn("scenery", e); this.problem = "It could not be loaded. Check the connection and load the page again"; });
  }
  async shape() { const bytes = new Uint8Array(await unzip(await files.get(`${this.dir}height.bin`))); if (this.disposed) return; this.hMid = decode(bytes, 0, N_MID, 0.25); this.hFar = decode(bytes, 2 * N_MID * N_MID, N_FAR, 1); }
  async pictures() {
    const put = async (k, file, colour) => {
      const blob = await files.get(this.dir + file); if (this.disposed) return; const max = this.small ? 2048 : 4096, opt = { colorSpaceConversion: "none", premultiplyAlpha: "none" };
      let img = await createImageBitmap(blob, opt); if (img.width > max) { const big = img; img = await createImageBitmap(big, { resizeWidth: max, resizeHeight: max, resizeQuality: "high" }); big.close(); }
      if (this.disposed) return img.close();
      const u = this.uniforms[k], old = u.value, sharper = !(img.width < old.image.width); if (!sharper) return img.close();
      const t = new THREE.Texture(img); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; if (colour) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; u.value = t; if (!this.blank.includes(old)) { old.dispose(); old.image.close?.(); }
      await new Promise(r => setTimeout(r, 60));                                     // one big picture to the graphics card at a time
    };
    // a small version of each picture first, so there is a landscape to look at while the sharp ones arrive
    const quick = ["Field", "Near", "Mid"].map(k => put(`u${k}`, `${k.toLowerCase()}-quick.avif`, true).catch(() => {})); Promise.all(quick).then(() => { this.painted = true; });
    await Promise.all([put("uFar", "far.avif", true), put("uCover", "cover.png", false), put("uTown", "trees.png", false), ...quick]);
    for (const k of ["Field", "Near", "Mid"]) await put(`u${k}`, `${k.toLowerCase()}.avif`, true);
    files.forget(this.dir);
  }
  /** Is this point water? Read from the land-cover picture, one pixel at a time. */
  water(N, E) {
    const img = this.uniforms.uCover.value.image, m = Math.max(Math.abs(N), Math.abs(E)), [half, k] = m < NEAR ? [NEAR, 1] : m < MID ? [MID, 2] : [FAR, 0]; if (!(img.width > 1) || m >= FAR) return false;
    const g = this.probe ??= new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true }); g.drawImage(img, Math.floor((E + half) / (2 * half) * img.width), Math.floor((half - N) / (2 * half) * img.height), 1, 1, 0, 0, 1, 1); return g.getImageData(0, 0, 1, 1).data[k] > 127;
  }
  // height of the ground in the data, before a mesh is made of it [m above the sea]
  raw(N, E) {
    const at = (h, half, n) => {
      const x = Math.min(Math.max((E + half) / (2 * half), 0), 1) * (n - 1), y = Math.min(Math.max((half - N) / (2 * half), 0), 1) * (n - 1), i = Math.min(Math.floor(x), n - 2), j = Math.min(Math.floor(y), n - 2), a = x - i, b = y - j, k = j * n + i;
      return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + n] * (1 - a) + h[k + n + 1] * a) * b;
    };
    const w = Math.min(1, Math.max(0, (MID - Math.max(Math.abs(N), Math.abs(E))) / 1500));
    return this.filter(N, E, (w > 0 ? w * at(this.hMid, MID, N_MID) : 0) + (w < 1 ? (1 - w) * at(this.hFar, FAR, N_FAR) : 0));
  }
  material(map) {
    const m = inAir(new THREE.MeshBasicMaterial({ map }), sh => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW, vN;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = position; vN = normal;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vW, vN;${GROUND_GLSL}
        vec2 slope(vec2 p, vec2 dx, vec2 dy) { float a = textureGrad(uNoise, p, dx, dy).g; return vec2(a - textureGrad(uNoise, p + vec2(.006, 0.), dx, dy).g, a - textureGrad(uNoise, p + vec2(0., .006), dx, dy).g); }`)
        .replace("#include <map_fragment>", `
        float dist = length(vAir), far = max(abs(vW.x), abs(vW.z)); vec2 p = vW.xz, px = dFdx(p), py = dFdy(p);          // taken here because they are undefined inside a branch
        #ifdef USE_MAP
          vec3 g = texture2D(map, vMapUv).rgb;
        #else
          vec3 g = groundPicture(p);
        #endif
        float n1 = texture2D(uNoise, p / 11.).b - .5, n2 = texture2D(uNoise, p / 83.).r - .5, n3 = texture2D(uNoise, p.yx / 260.).b - .5;
        g *= 1. + n1 * .5 * (1. - smoothstep(30., 420., dist)) + n2 * .3 * (1. - smoothstep(300., 2600., dist)) + n3 * .55 * (1. - smoothstep(700., 5000., dist));
        vec3 n = normalize(vN); g *= mix(1., clamp((.45 + max(dot(n, uSun), 0.)) / (.45 + max(uSun.y, 0.)), .35, 1.6), .75 * uDay);
        g *= uTint;
        vec3 cov = vec3(texture2D(uCover, p / ${2 * FAR}. + .5).r, texture2D(uCover, p / ${2 * NEAR}. + .5).g, texture2D(uCover, p / ${2 * MID}. + .5).b);
        float wet = mix(cov.g, mix(cov.b, cov.r, step(${MID}., far)), step(${NEAR}., far)); wet = smoothstep(.35, .65, wet);
        if (wet > .01) {
          float calm = smoothstep(100., 4000., dist); vec3 v = vAir / dist;
          vec2 s = slope(p / 61. + uTime * .012, px / 61., py / 61.) + slope(p.yx / 190. - uTime * .006, px.yx / 190., py.yx / 190.) * 1.4 + slope(p / 1700. + uTime * .001, px / 1700., py / 1700.) * .6; vec3 wn = normalize(vec3(s.x, mix(3., 9., calm), s.y));
          vec3 r = reflect(v, wn); r.y = abs(r.y); float f = .03 + .9 * pow(max(1. - max(dot(-v, wn), 0.), 0.), 5.);
          vec3 sea = textureLod(uMid, p / ${2 * MID}. + .5, 4.).rgb * uTint; float open = smoothstep(.9, .99, textureLod(uCover, p / ${2 * MID}. + .5, 4.).b) * step(far, ${MID}.);
          g = mix(g, sea, open * smoothstep(.01, .05, length(g - sea)));                      // no photographed ships and wakes on open water
          vec3 w = mix(g * .82, skyCol(normalize(r)) * mix(.8, 1., calm), f); w += uSunCol * uDay * pow(max(dot(normalize(r), uSun), 0.), mix(420., 60., calm)) * mix(2.2, .35, calm);
          g = mix(g, w, wet);
        }
        if (uDay < .7) {                                                                            // street lamps where the land-cover map shows a town
          float town = texture2D(uTown, p / ${2 * MID}. + .5).b * step(far, ${MID}.) * (1. - wet); vec2 q = p / 42. + (texture2D(uNoise, p / 2600.).rg - .5) * 2., id = floor(q), f = fract(q) - .5; float h = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453), e = fwidth(q.x) + fwidth(q.y);
          float lamp = step(.45, h) * ((1. - smoothstep(.01, .09 + e, length(f))) * 1.5 + .06 * (1. - smoothstep(0., .5, length(f))));
          g += mix(vec3(1., .58, .25), vec3(1., .86, .66), step(.8, h)) * town * mix(lamp, .04, smoothstep(.35, 1.1, e)) * (1. - smoothstep(.1, .7, uDay));
        }
        diffuseColor.rgb = g;`)
        .replace("#include <colorspace_fragment>", `{ vec3 d = vAir / dist; d.y = max(d.y, 0.) + .012; gl_FragColor.rgb = mix(gl_FragColor.rgb, skyCol(normalize(d)), smoothstep(50000., 60500., far)); }
        #include <colorspace_fragment>`);
    });
    m.toneMapped = false; return m;
  }
  tile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (!t) {
      const lat0 = tileLat(y, z), lat1 = tileLat(y + 1, z), lon0 = tileLon(x, z), lon1 = tileLon(x + 1, z);
      const a = this.frame.toLocal(lat0, lon0), b = this.frame.toLocal(lat1, lon1), c = this.frame.toLocal((lat0 + lat1) / 2, (lon0 + lon1) / 2);
      t = { key, z, x, y, mesh: null, photo: null, lastUsed: 0, cN: c.N, cE: c.E, size: Math.max(Math.abs(a.N - b.N), Math.abs(a.E - b.E)), lon0, lon1 };
      this.tiles.set(key, t);
    }
    return t;
  }
  children(t) { return [0, 1, 2, 3].map(i => this.tile(t.z + 1, 2 * t.x + (i & 1), 2 * t.y + (i >> 1))); }
  build(t) {
    const n = SEG + 1, pos = [], uv = [], nor = [], idx = [], k = Math.max(1, Math.ceil(25 / (t.size / SEG))), m = n + 2 * k, H = new Float32Array(m * m), P = new Float32Array(2 * m * m);
    for (let j = 0; j < m; j++) {                                // the grid with a margin of k points, for the slopes at the edges
      const lat = tileLat(t.y + (j - k) / SEG, t.z);
      for (let i = 0; i < m; i++) { const { N, E } = this.frame.toLocal(lat, t.lon0 + (t.lon1 - t.lon0) * (i - k) / SEG), q = j * m + i; H[q] = this.raw(N, E); P[2 * q] = N; P[2 * q + 1] = E; }
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = (j + k) * m + i + k, N = P[2 * q], E = P[2 * q + 1], sE = (H[q + k] - H[q - k]) / (P[2 * (q + k) + 1] - P[2 * (q - k) + 1]), sN = (H[q - k * m] - H[q + k * m]) / (P[2 * (q - k * m)] - P[2 * (q + k * m)]), l = Math.hypot(sE, sN, 1);
      pos.push(E, H[q] - curvatureDrop(N, E), -N); uv.push(i / SEG, 1 - j / SEG); nor.push(-sE / l, 1 / l, sN / l);
    }
    for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d); }
    // skirts: a lowered copy of the boundary ring
    const drop = 5 + t.size * 0.03, ring = [];
    for (let i = 0; i < n; i++) ring.push(i);
    for (let j = 1; j < n; j++) ring.push(j * n + SEG);
    for (let i = SEG - 1; i >= 0; i--) ring.push(SEG * n + i);
    for (let j = SEG - 1; j >= 0; j--) ring.push(j * n);
    const base = pos.length / 3;
    for (const v of ring) { pos.push(pos[3 * v], pos[3 * v + 1] - drop, pos[3 * v + 2]); uv.push(uv[2 * v], uv[2 * v + 1]); nor.push(nor[3 * v], nor[3 * v + 1], nor[3 * v + 2]); }
    for (let k = 0; k < ring.length - 1; k++) { const a = ring[k], b = ring[k + 1], A = base + k, B = A + 1; idx.push(a, b, A, b, B, A); }   // seen from outside the tile
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeBoundingSphere();
    t.mesh = new THREE.Mesh(geo, this.mat); t.mesh.visible = false; t.mesh.renderOrder = -t.z; this.stats.loaded++; this.group.add(t.mesh);
  }
  // ---------------------------------------------------------------- sharper photos over the built-in picture
  photo(t, prio) { t.prio = prio; if (t.photo || !this.photos.on) return; t.photo = "queued"; this.photos.queue.push(t); }
  pump() {
    const P = this.photos; P.queue.sort((a, b) => a.prio - b.prio);
    while (P.on && P.active < PHOTOS_AT_ONCE && P.queue.length) {
      const t = P.queue.shift(); if (t.photo !== "queued") continue;
      if (this.frameNo - t.lastUsed > 20) { t.photo = null; continue; }                       // no longer in view: asked again if it comes back
      P.active++; t.photo = "loading"; const done = tex => {
        P.active--; if (!tex) { t.photo = "none"; if (++P.failed >= 4 && !P.ok) { P.on = false; P.queue = []; } return; }           // no access to the photo service: stay with the built-in pictures
        P.ok++; if (this.disposed || !t.mesh) { tex.dispose(); t.photo = null; return; }
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; t.mesh.material = this.material(tex); t.photo = "shown"; this.stats.photos++;
      };
      (this.loader ??= new THREE.TextureLoader().setCrossOrigin("anonymous")).load(PHOTO(t.z, t.x, t.y), done, undefined, () => done(null));
    }
  }
  // ---------------------------------------------------------------- level of detail
  update(camN, camE, camH) {
    if (!this.hMid) return;
    this.frameNo++; const start = performance.now(), rush = this.fine ? BUILD_MS : 60; let vis = 0; this.fine = false;     // hurry until the ground below is drawn in full detail
    for (const t of this.tiles.values()) if (t.mesh) t.mesh.visible = false;
    const dist = t => Math.hypot(Math.max(Math.abs(camN - t.cN) - t.size / 2, 0), Math.max(Math.abs(camE - t.cE) - t.size / 2, 0), camH);
    const visit = t => {
      t.lastUsed = this.frameNo; const d = dist(t); if (!t.mesh) this.build(t);
      if (t.z < MAX_Z && d < SPLIT * t.size) {
        const kids = this.children(t).sort((a, b) => dist(a) - dist(b)); let all = true;
        for (const k of kids) { k.lastUsed = this.frameNo; if (!k.mesh) { if (performance.now() - start < rush) this.build(k); else all = false; } }
        if (all) return kids.forEach(visit);                                                      // until then the parent covers the area
      }
      t.mesh.visible = true; vis++; if (d <= camH * 1.01 && (t.z === MAX_Z || d >= SPLIT * t.size)) this.fine = true; this.photo(t, d / t.size);
    };
    this.roots.forEach(visit); this.stats.visible = vis; this.pump(); if (this.fine && this.painted) this.there = true;
    if (this.tiles.size > 900) for (const [k, t] of this.tiles) if (this.frameNo - t.lastUsed > 600 && t.z > ROOT_Z) { this.drop(t); this.tiles.delete(k); }
  }
  drop(t) {
    if (!t.mesh) return;
    t.mesh.geometry.dispose(); if (t.mesh.material !== this.mat) { t.mesh.material.map.dispose(); t.mesh.material.dispose(); this.stats.photos--; }
    this.group.remove(t.mesh); t.mesh = t.photo = null; this.stats.loaded--;
  }
  dispose() {
    files.forget(this.dir);
    this.disposed = true; this.photos.on = false;                                    // loads still running see this and stop
    for (const t of this.tiles.values()) this.drop(t);
    this.scene.remove(this.group); this.tiles.clear(); this.mat.dispose(); for (const u of Object.values(this.uniforms)) { u.value.image?.close?.(); u.value.dispose(); }
  }
}

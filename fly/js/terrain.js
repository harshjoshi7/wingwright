// The ground: a quadtree of Web-Mercator tiles refined around the camera, each a 32 x 32 grid with skirts that hide
// cracks between levels. Heights and pictures come with the simulator (scenery/<airport>/, made by
// tools/build_scenery.py). Where the internet allows, sharper aerial photos are laid over them near the camera, and
// scenery/detail.webp (tools/ground_detail.py) adds grass, soil and asphalt close up.
// The flight model takes its heights from the same data (raw), so wheels touch what is drawn.
import * as THREE from "three";
import { tileLat, tileLon, lonToTileX, latToTileY, curvatureDrop } from "./geo.js";
import { AIR, LAMPS_GLSL, LOOK, inAir } from "./sky.js";
import { SEA, WATER_GLSL } from "./water.js";

const FINEST = 17, ROOT_Z = 9, SPLIT = 2.2, BUILD_MS = 2.5, PHOTOS_AT_ONCE = 12, points = z => z <= FINEST ? 32 : 32 >> z - FINEST;      // squares smaller than level 17 need no closer points: the heights hold no more
export const NEAR = 6144, MID = 20480;
export const FIELD = 2048, FAR = 61440; const N_MID = 1537, N_FAR = 1025;             // as in tools/build_scenery.py
// Where the photos come from. from: the first level used, before that the simulator's own picture is as sharp; to: the sharpest level there is; fine: four of the next level may be asked for at once; look: colours and empty places, for photos.js; shade: where the shadow of something 1 m high ends in the photos [m east, north].
const ESRI = { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", from: ROOT_Z, to: 17, credit: "Close-up photos © Esri, Maxar, Earthstar Geographics" };
const PHOTOS = {
  LOWI: { url: "https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg", from: 14, to: 19, fine: true, look: { curve: [1.36, 1], red: [1.8, 4], blue: [1.4, 15], empty: [255, 255, 255], year: true }, shade: [-.27, .75], credit: 'Close-up photos: <a href="https://basemap.at">basemap.at</a>, CC BY 4.0' },
  KSFO: { url: "https://gis.wildlife.ca.gov/images/rest/services/Base_Remote_Sensing/NAIP_2022/ImageServer/exportImage?bbox={box}&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&f=image", from: 14, to: 18, fine: true, look: { curve: [1.7, 1.25], red: [1.8, -12, 7], blue: [1.2, 32, -2], empty: [0, 0, 0] }, shade: [.57, .65], credit: 'Close-up photos: USDA NAIP 2022 from <a href="https://catalog.data.gov/dataset/naip-2022-60cm-california">CDFW</a>, CC BY' },
  LXGB: { url: "https://www.ign.es/wms/pnoa-historico?service=WMS&version=1.1.1&request=GetMap&layers=PNOA2019&styles=&srs=EPSG:3857&bbox={box}&width=256&height=256&format=image/jpeg", from: 14, to: 19, fine: true, look: { curve: [1.1, 1], red: [2.2, 8], blue: [1.3, 28], empty: [255, 255, 255] }, shade: [-.85, -.05], credit: 'Close-up photos: PNOA 2019, <a href="https://www.scne.es">scne.es</a>, CC BY 4.0' },
  // apron: plain concrete of this tone covers the photo on these areas [m east, north], so that no printed aircraft lies beside or under the solid ones
  NZQN: { ...ESRI, apron: { tone: [163, 166, 160], areas: [[[-650, -271], [-628, -271], [-596, -297], [-597, -307], [-630, -299], [-672, -303], [-668, -293]], [[-550, -266], [-523, -271], [-527, -300], [-530, -332], [-562, -330], [-569, -298]], [[-492, -334], [-478, -326], [-458, -332], [-454, -358], [-478, -373], [-488, -370]], [[-485, -534], [-462, -519], [-451, -516], [-432, -523], [-418, -540], [-421, -555], [-450, -555], [-478, -551]], [[-401, -526], [-380, -525], [-363, -537], [-371, -557], [-384, -561], [-399, -557]]] } },
  EGLC: { ...ESRI, apron: { tone: [199, 193, 171], areas: [[[-750, -28], [-742, -24], [-733, -24], [-722, -26], [-715, -30], [-709, -37], [-707, -46], [-712, -58], [-742, -55], [-744, -43]], [[-674, -71], [-640, -72], [-598, -74], [-584, -92], [-586, -101], [-662, -99], [-668, -88]], [[-224, -107], [-196, -108], [-194, -148], [-222, -147]]] } },
};         // the newest year that shows all of the Rock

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
uniform sampler2D uField, uNear, uMid, uFar, uCover, uBuilt;
// Only the pictures that count at this place are read: reading all four everywhere cost more than the rest of a distant hill.
vec3 groundPicture(vec2 p, vec2 dx, vec2 dy) {
  float m = max(abs(p.x), abs(p.y)); vec3 g = vec3(0.);
  if (m > 18000.) g = textureGrad(uFar, p / ${2 * FAR}. + .5, dx / ${2 * FAR}., dy / ${2 * FAR}.).rgb;
  if (m < 20400. && m > 5400.) g = mix(textureGrad(uMid, p / ${2 * MID}. + .5, dx / ${2 * MID}., dy / ${2 * MID}.).rgb, g, smoothstep(18000., 20400., m));
  if (m < 6100. && m > 1800.) g = mix(textureGrad(uNear, p / ${2 * NEAR}. + .5, dx / ${2 * NEAR}., dy / ${2 * NEAR}.).rgb, g, smoothstep(5400., 6100., m));
  if (m < 2040.) g = mix(textureGrad(uField, p / ${2 * FIELD}. + .5, dx / ${2 * FIELD}., dy / ${2 * FIELD}.).rgb, g, smoothstep(1800., 2040., m));
  return g;
}`;

export class Terrain {
  constructor(scene, frame, heightFilter, icao, quality) {
    this.scene = scene; this.frame = frame; this.filter = heightFilter; this.small = quality.small; this.q = quality; this.source = PHOTOS[icao]; // filter(N, E, h) -> h
    this.group = new THREE.Group(); scene.add(this.group); this.tiles = new Map(); this.frameNo = 0; this.disposed = false;
    this.photos = { on: true, queue: [], active: 0, ok: 0, failed: 0, waiting: new Map(), come: [] };
    this.views = {};
    const grey = new THREE.DataTexture(new Uint8Array([96, 104, 84, 255]), 1, 1); grey.colorSpace = THREE.SRGBColorSpace; grey.needsUpdate = true; const none = new THREE.DataTexture(new Uint8Array(4), 1, 1); none.needsUpdate = true;
    this.uniforms = { uField: { value: grey }, uNear: { value: grey }, uMid: { value: grey }, uFar: { value: grey }, uCover: { value: none }, uBuilt: { value: none } }; this.blank = [grey, none]; SEA.uPeaks.value.set(0, 0);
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
      const blob = await files.get(this.dir + file); if (this.disposed) return; const max = !this.small ? 4096 : this.q.lean ? k === "uField" ? 3072 : 2048 : { uField: 4096, uNear: 3072 }[k] ?? 2048, opt = { colorSpaceConversion: "none", premultiplyAlpha: "none" };
      let img = await createImageBitmap(blob, opt); if (img.width > max) { const big = img; img = await createImageBitmap(big, { resizeWidth: max, resizeHeight: max, resizeQuality: "high" }); big.close(); }
      if (this.disposed) return img.close();
      const u = this.uniforms[k], old = u.value, sharper = !(img.width < (old.userData.width ?? old.image.width)); if (!sharper) return img.close();
      const t = new THREE.Texture(img); t.userData.width = img.width; t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = this.q.aniso;
      if (this.small && colour) {                                                    // the graphics chip has its own copy: on a phone the program keeps only a small one, for the map and the colours of the trees
        const view = await createImageBitmap(img, { resizeWidth: Math.min(1024, img.width), resizeHeight: Math.min(1024, img.height), resizeQuality: "medium" }); if (this.disposed) { view.close(); return img.close(); }
        this.views[k]?.close(); this.views[k] = view; t.onUpdate = () => { t.onUpdate = null; img.close(); };
      }
      if (colour) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; u.value = t; if (!this.blank.includes(old)) { old.dispose(); old.image.close?.(); }
      await new Promise(r => setTimeout(r, 60));                                     // one big picture to the graphics card at a time
    };
    // a small version of each picture first, so there is a landscape to look at while the sharp ones arrive
    const quick = ["Field", "Near", "Mid"].map(k => put(`u${k}`, `${k.toLowerCase()}-quick.avif`, true).catch(() => {})); Promise.all(quick).then(() => { this.painted = true; });
    let missing = null; const tried = p => p.catch(e => { missing ??= e; });          // a picture that does not come takes none of the others with it
    await Promise.all([tried(put("uFar", "far.avif", true)), tried(put("uCover", "cover.png", false)), ...quick]);
    for (const k of ["Field", "Near", "Mid"]) await tried(put(`u${k}`, `${k.toLowerCase()}.avif`, true));
    if (missing) throw missing;
    files.forget(this.dir);
  }
  /** A ground picture as the program can read it: uField, uNear, uMid or uFar. */
  look(k) { return this.views[k] ?? this.uniforms[k].value.image; }
  // Rasterise the existing footprints once for this airport. Mip levels
  // give a soft contact shadow and the neighbourhood's building density.
  footprints(items) {
    const size = this.small ? 1024 : 2048, half = size / 2;
    const ctx = new OffscreenCanvas(size, size).getContext("2d");
    ctx.setTransform(half / NEAR, 0, 0, -half / NEAR, half, half);
    ctx.fillStyle = "#fff";
    for (const o of items) {
      if (o.what !== "building" || Math.max(Math.abs(o.E), Math.abs(o.N)) > NEAR + 100) continue;
      ctx.beginPath();
      if (o.pts) {
        for (const [E, N] of o.pts) ctx.lineTo(E, N);
      } else {
        const { E, N, c, s, a, b } = o;
        ctx.moveTo(E + c*a - s*b, N + s*a + c*b);
        ctx.lineTo(E - c*a - s*b, N - s*a + c*b);
        ctx.lineTo(E - c*a + s*b, N - s*a - c*b);
        ctx.lineTo(E + c*a + s*b, N + s*a - c*b);
      }
      ctx.closePath(); ctx.fill();
    }
    const rgba = ctx.getImageData(0, 0, size, size).data;
    // The second channel holds the heights of the whole middle square, for what the water mirrors.
    const mask = new Uint8Array(2 * size * size), h = this.hMid; let low = Infinity, high = -Infinity; for (const v of h) { if (v < low) low = v; if (v > high) high = v; }
    const row = Int32Array.from({ length: size }, (_, i) => Math.round((i + .5) / size * (N_MID - 1))), k = 255 / Math.max(1, high - low);
    for (let j = 0, i = 0; j < size; j++) for (let x = 0, y = row[j] * N_MID; x < size; x++, i++) { mask[2 * i] = rgba[4 * i + 3]; mask[2 * i + 1] = (h[y + row[x]] - low) * k; }
    SEA.uPeaks.value.set(high - low, low);
    const t = new THREE.DataTexture(mask, size, size, THREE.RGFormat);
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true; this.uniforms.uBuilt.value = t;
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
  /** The ground's paint. part: which piece of the photo this square shows, as [size, x, y] (all of it, or a piece of a wider photo until its own arrives). */
  material(map, part = [1, 0, 0]) {
    const m = inAir(new THREE.MeshBasicMaterial({ map }), sh => {
      Object.assign(sh.uniforms, this.uniforms, SEA, { uPart: { value: new THREE.Vector3(...part) } });
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW, vN;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = position; vN = normal;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vW, vN; uniform vec3 uPart; uniform sampler2D uDetail, uRelief; uniform float uReliefReady;${LAMPS_GLSL}${GROUND_GLSL}${WATER_GLSL}`)
        .replace("#include <map_fragment>", `
        float dist = length(vAir), far = max(abs(vW.x), abs(vW.z)); vec2 p = vW.xz, px = dFdx(p), py = dFdy(p);          // taken here because they are undefined inside a branch
        #ifdef USE_MAP
          vec4 photo = texture2D(map, vMapUv * uPart.x + uPart.yz); vec3 g = photo.rgb; if (photo.a < .99) g = mix(groundPicture(p, px, py), g, smoothstep(.9, .99, photo.a));
        #else
          vec3 g = groundPicture(p, px, py);
        #endif
        // how much of this is water; what follows for the land is left out where there is nothing else
        vec3 pick = far < ${NEAR}. ? vec3(0., 1., 0.) : far < ${MID}. ? vec3(0., 0., 1.) : vec3(1., 0., 0.);
        float across = 2. * dot(pick, vec3(${FAR}., ${NEAR}., ${MID}.));
        float wet = smoothstep(.35, .65, dot(textureGrad(uCover, p / across + .5, px / across, py / across).rgb, pick));
        if (dist < 5000. && wet < .99) {
          vec3 n0 = vec3(textureGrad(uNoise, p / 11., px / 11., py / 11.).b, textureGrad(uNoise, p / 83., px / 83., py / 83.).r, textureGrad(uNoise, p.yx / 260., px.yx / 260., py.yx / 260.).b) - .5;
          g *= 1. + n0.x * .5 * (1. - smoothstep(30., 420., dist)) + n0.y * .3 * (1. - smoothstep(300., 2600., dist)) + n0.z * .55 * (1. - smoothstep(700., 5000., dist));
        }
        #ifdef DETAIL
          if (dist < 260. && wet < .99) {                                                                          // the colour of the photo says what grows or lies there
            float hi = max(g.r, max(g.g, g.b)), lo = min(g.r, min(g.g, g.b)), green = smoothstep(.02, .14, (g.g - max(g.r, g.b)) / (hi + .01)), grey = (1. - green) * (1. - smoothstep(.16, .34, (hi - lo) / (hi + .01))); vec3 what = vec3(green, 1. - green - grey, grey);
            vec2 q = vec2(p.x * .8 - p.y * .6, p.x * .6 + p.y * .8), qx = vec2(px.x * .8 - px.y * .6, px.x * .6 + px.y * .8), qy = vec2(py.x * .8 - py.y * .6, py.x * .6 + py.y * .8);
            float near = dot(what, textureGrad(uDetail, p / 3.2, px / 3.2, py / 3.2).rgb) - .5, wide = dot(what, textureGrad(uDetail, q / 17., qx / 17., qy / 17.).rgb) - .5;
            g *= max(.15, 1. + (near * 1.5 * (1. - smoothstep(15., 90., dist)) + wide * .9 * (1. - smoothstep(60., 260., dist))) * dot(what, vec3(1., .9, .55)));
          }
        #endif
        vec3 n = normalize(vN);
        // Narrow bands of rock follow elevation. Layer two rotated scales of
        // tree crowns over green slopes. None of this changes the height grid.
        if (uReliefReady > .5) {
          float green = smoothstep(.018,.21,(g.g - max(g.r,g.b)) / (.013 + g.g));
          float steep = smoothstep(.026,.21,1. - n.y);
          float land = (1. - wet) * (1. - smoothstep(9000., 26000.,dist));
          float cliff = steep * (1. - green * .73);
          float grove = green * (.18 + .82 * max(steep,1. - smoothstep(.048,.145,g.g)));
          float turf = green * (1. - steep) * (1. - smoothstep(100.,1550.,dist));
          vec2 line = p + vW.y * vec2(.37, -.81);
          vec2 turn = mat2(.8, .6, -.6, .8) * p;
          vec3 broad = texture2D(uRelief, line / 1660.).rgb - .5;
          vec3 medium = texture2D(uRelief, turn / 472.).rgb - .5;
          vec3 fine = texture2D(uRelief, p / 113.).rgb - .5;
          float stone = .73 * broad.r + .68 * medium.r + .51 * fine.r;
          float leaf = .32 * broad.g + .86 * medium.g + .50 * fine.g;
          float straw = medium.b * .52 + fine.b * .85;
          #ifdef DETAIL
            straw += (texture2D(uRelief, turn / 14.8).b - .5) * (1. - smoothstep(45.,240.,dist));
          #endif
          // Screen-space gradient of a height field on the sloped terrain.
          // The cross products map it back into the tangent plane in metres.
          float height = (6.2 * stone * cliff + 2.4 * leaf * grove + .155 * straw * turf);
          vec3 a = dFdx(vW), b = dFdy(vW), u = cross(b,n), v = cross(n,a);
          float det = dot(a,u);
          vec3 tilt = sign(det) * (dFdx(height) * u + dFdy(height) * v) / max(abs(det), .0001);
          float amount = land * min(1., .39 / max(length(tilt), .001));
          n = normalize(n - amount * tilt);
          vec3 grass = vec3(.042,.052,.017) * turf + vec3(.008,.009,.006) * grove;
          g = mix(g, (g + grass) * vec3(.96,.81,.78), land * green * .69);
          g = mix(g, g * vec3(.79,.87,.98), land * cliff * .70);
          float contrast = cliff * stone * 1.32 + grove * leaf * 1.45 + turf * straw * .92;
          g *= clamp(1. + land * contrast, .36, 1.66);
        }
        g *= mix(1., clamp((.42 + max(dot(n, uSun), 0.)) / (.42 + max(uSun.y, 0.)), .3, 1.67), .88 * uDay);
        // Skylight in the shade, strongest on the faces turned away from the sun.
        g *= mix(vec3(1.), vec3(.75,.85,1.03), (1. - wet) * uDay * smoothstep(.0,.45,uSun.y - dot(n,uSun)));
        #ifdef DETAIL
          if (far < ${NEAR}. && dist < 5200. && wet < .99) {
            vec2 at = p / ${2 * NEAR}. + .5;
            float town = textureLod(uBuilt, at, 3.).r;
            float edge = textureLod(uBuilt, at, 0.).r;
            float base = textureLod(uBuilt, at, 1.).r;
            float paved = smoothstep(.055,.33,town) * (1. - smoothstep(.015,.048,g.g - g.r));
            float shadow = min(.56, .56 * edge + .51 * base);
            float weight = (1. - wet) * (1. - smoothstep(3000.,5200.,dist)) * (1. - smoothstep(5700.,6144.,far));
            // Do not replace fine aerial imagery where it is available.
            #ifndef USE_MAP
              vec3 paving = vec3(.136,.14,.143) * (.77 + .45*textureGrad(uDetail, p/12.,px/12.,py/12.).b);
              paving *= 1. + .24 * (textureGrad(uNoise,p/110.,px/110.,py/110.).g - .5);
              g = mix(g, paving, weight * paved * .73);
            #endif
            g *= 1. - shadow * weight;
          }
        #endif
        // A passing field of clouds softens the direct light. Rain cools
        // the ground and suppresses the sun glint on open water.
        if (uWinter > .5 && wet < .99) {
          float bank = texture2D(uNoise,p/3200.).r;
          float snow = smoothstep(.19,.69,bank*.72 + (vW.y-uLayer.y+1720.)*.00055 + .26) * smoothstep(.22,.77,n.y);
          g = mix(g, vec3(.72,.81,.89)*(.7+.36*bank), snow*(1.-wet)*.94);
        }
        vec3 g0 = g; g *= uTint * cloudLight(vW) * mix(vec3(1.),vec3(.58,.68,.76),uRain);
        #ifdef SHADE
          if (dist < 2200.) g *= mix(vec3(.32, .37, .49), vec3(1.), mix(1., lightAt(cameraPosition + vAir, 0.), uDay));                    // in the shade the light of the blue sky is left
        #endif
        if (wet > .01) {
          vec2 at = p / ${2 * MID}. + .5; float inside = step(far, ${MID}.), deep = mix(1., smoothstep(.55, 1., textureLod(uCover, at, 3.).b), inside), open = smoothstep(.9, .99, textureLod(uCover, at, 4.).b) * inside;
          vec3 light = uTint * cloudLight(vW) * mix(vec3(1.), vec3(.58, .68, .76), uRain), sea = textureLod(uMid, at, 4.).rgb * light;
          vec3 body = mix(g0 * light, sea, open * smoothstep(.01, .05, length(g0 * light - sea)));                 // no photographed ships and wakes on open water
          body = mix(body * .8, uSeaCol * light, mix(.3, .75, deep)); float sunny = cloudLight(vW) * (1. - .95 * uRain);
          #ifdef SHADE
            if (dist < 2200.) sunny *= lightAt(cameraPosition + vAir, 0.);
          #endif
          g = mix(g, waterCol(p, vW.y, px, py, vAir / dist, dist, body, sunny, deep), wet);
        }
        if (uDay < .7) g += g0 * streetLight(cameraPosition.xz + vAir.xz, dist) * 1.6 * (1. - .7 * wet);                 // street lamps (lights.js)
        if (uDay < .62 && dist < 6000.) g += g0 * lampLight(cameraPosition + vAir);
        diffuseColor.rgb = g;`)
        .replace("#include <colorspace_fragment>", `if (far > 50000.) { vec3 d = vAir / dist; d.y = max(d.y, 0.) + .012; gl_FragColor.rgb = mix(gl_FragColor.rgb, skyCol(normalize(d)), smoothstep(50000., 60500., far)); }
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
    const SEG = points(t.z), n = SEG + 1, pos = [], uv = [], nor = [], idx = [], k = Math.max(1, Math.ceil(25 / (t.size / SEG))), m = n + 2 * k, H = new Float32Array(m * m), P = new Float32Array(2 * m * m);
    for (let j = 0; j < m; j++) {                                // the grid with a margin of k points, for the slopes at the edges
      const lat = tileLat(t.y + (j - k) / SEG, t.z);
      for (let i = 0; i < m; i++) { const { N, E } = this.frame.toLocal(lat, t.lon0 + (t.lon1 - t.lon0) * (i - k) / SEG), q = j * m + i; H[q] = this.raw(N, E); P[2 * q] = N; P[2 * q + 1] = E; }
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = (j + k) * m + i + k, N = P[2 * q], E = P[2 * q + 1], sE = (H[q + k] - H[q - k]) / (P[2 * (q + k) + 1] - P[2 * (q - k) + 1]), sN = (H[q - k * m] - H[q + k * m]) / (P[2 * (q - k * m)] - P[2 * (q + k * m)]), l = Math.hypot(sE, sN, 1);
      pos.push(E, H[q] - curvatureDrop(N, E), -N); uv.push(i / SEG, j / SEG); nor.push(-sE / l, 1 / l, sN / l);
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
    t.mesh = new THREE.Mesh(geo, this.mat); t.mesh.visible = false; t.mesh.renderOrder = -t.z; this.stats.loaded++; this.group.add(t.mesh); this.paintTile(t);
  }
  // ---------------------------------------------------------------- sharper photos over the built-in picture
  /** Shows a square with its own photo, or with its piece of the next wider one, or with the built-in picture. */
  paintTile(t) {
    if (!t.mesh) return; let from = t, part = [1, 0, 0]; while (from && !from.tex && from.z > this.source.from) { part = [part[0] / 2, (part[1] + (from.x & 1)) / 2, (part[2] + (from.y & 1)) / 2]; from = this.tiles.get(`${from.z - 1}/${from.x >> 1}/${from.y >> 1}`); }
    const tex = from?.tex ?? null; if (t.shows === tex) return; if (t.shows) { t.mesh.material.dispose(); this.release(t.shows); }
    t.shows = tex; if (tex) tex.users++; t.mesh.material = tex ? this.material(tex, part) : this.mat;
  }
  get fineOnes() { return !!(this.q.fine && this.source.fine); }
  release(tex) { if (--tex.users <= 0) { tex.dispose(); tex.image.close?.(); } }
  photo(t, prio) { t.prio = prio; if (t.photo || !this.photos.on || t.z < this.source.from || t.z > this.source.to) return; t.photo = "queued"; this.photos.queue.push(t); }
  pump() {
    const P = this.photos; P.queue.sort((a, b) => a.prio - b.prio);
    while (P.on && P.active < (this.small ? 6 : PHOTOS_AT_ONCE) && P.queue.length) {
      const t = P.queue.shift(); if (t.photo !== "queued") continue;
      if (this.frameNo - t.lastSeen > 20) { t.photo = null; continue; }                       // no longer in view: asked again if it comes back
      P.active++; t.photo = "loading"; P.waiting.set(t.key, t); const { url, look, to } = this.source; t.fine = this.fineOnes; this.worker.postMessage({ id: t.key, url, look, z: t.z, x: t.x, y: t.y, fine: t.fine && t.z < to, gap: this.gap ??= this.cover() });
    }
  }
  get worker() {
    return this.hand ??= Object.assign(new Worker(new URL("./photos.js", import.meta.url)), { onmessage: ({ data: { id, picture, empty } }) => {
      const P = this.photos, t = P.waiting.get(id); P.waiting.delete(id); P.active--;
      if (!picture) { if (t) t.photo = "none"; if (!empty && ++P.failed >= 6 && !P.ok) { P.on = false; P.queue = []; } return; }           // no access to the photo service: stay with the built-in pictures
      P.ok++; if (this.disposed || !t?.mesh) { picture.close(); if (t) t.photo = null; return; } P.come.push([t, picture]);
    } });
  }
  /** The covered areas of the photos as parts of the whole map. */
  cover() {
    const { tone, areas } = this.source.apron ?? {}; if (!areas) return null; const map = ([E, N]) => { const { lat, lon } = this.frame.toLatLon(N, E); return [lonToTileX(lon, 0), latToTileY(lat, 0)]; };
    return { tone, areas: areas.map(a => a.map(map)), scale: 1 / Math.cos(this.frame.toLatLon(0, 0).lat * Math.PI / 180) };
  }
  /** Cars and aircraft that now stand in the scene: the photos lose the printed ones. list: readParked() of obstacles.js, boxes(o): [x, z, width, length, bottom, top] in metres. */
  stands(list, boxes) {
    if (!this.source.look || !this.source.shade) return; const [sE, sN] = this.source.shade, map = (N, E) => { const { lat, lon } = this.frame.toLatLon(N, E); return [lonToTileX(lon, 0), latToTileY(lat, 0)]; };
    const things = list.map(o => {
      const c = Math.cos(o.turn), s = Math.sin(o.turn), [u, v] = map(o.N, o.E), m = (map(o.N, o.E + 100)[0] - u) / 100, air = o.kind > 6; let r = 0;
      const shapes = boxes(o).flatMap(([x, z, w, l, low, top]) => [low, (low + top) / 2, top, 0].slice(0, low ? 3 : 4).map(h => [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([i, j]) => { const a = (x + i * w / 2) * o.size, b = (z + j * l / 2) * o.size, E = c * a - s * b + sE * h * o.size, N = -(s * a + c * b) + sN * h * o.size; r = Math.max(r, Math.hypot(E, N) + 2); return [E * m, -N * m]; })));
      return [u, v, r * m, air, (air ? 1.1 : .55) * m, shapes];
    });
    this.worker.postMessage({ things, from: 17 }); for (const t of this.tiles.values()) if (t.z > 14 && t.tex) this.forgetPhoto(t);
  }
  /** Every picture: hands over at most two photos, because each takes the graphics card a moment. */
  deliver() {
    for (let k = 0; k < (this.small ? 1 : 2) && this.photos.come.length; k++) {
      const [t, img] = this.photos.come.shift(); if (!t.mesh) { img.close(); t.photo = null; continue; }
      const tex = new THREE.Texture(img); tex.flipY = false; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.q.aniso; tex.needsUpdate = true; tex.users = 1; if (this.small) tex.onUpdate = () => { tex.onUpdate = null; img.close(); };
      t.tex = tex; t.photo = "shown"; this.stats.photos++; this.repaint(t);
    }
  }
  repaint(t) { this.paintTile(t); if (t.z < FINEST + 2) for (let i = 0; i < 4; i++) { const k = this.tiles.get(`${t.z + 1}/${2 * t.x + (i & 1)}/${2 * t.y + (i >> 1)}`); if (k && !k.tex) this.repaint(k); } }
  forgetPhoto(t) { if (t.photo !== "loading") t.photo = null; if (!t.tex) return; const old = t.tex; t.tex = null; this.stats.photos--; this.repaint(t); this.release(old); }
  /** After another choice of quality: photos of the other sharpness are fetched as the squares come into view. */
  renew() { for (const t of this.tiles.values()) if (t.fine !== undefined && t.fine !== this.fineOnes) this.forgetPhoto(t); this.photos.queue = []; }
  // ---------------------------------------------------------------- level of detail
  update(camN, camE, camH, camera) {
    if (!this.hMid) return; const deepest = Math.min(this.source.to, Math.max(FINEST, this.q.photoZ - (this.fineOnes ? 1 : 0))); if (camera) (this.eye ??= new THREE.Frustum()).setFromProjectionMatrix((this.eyeM ??= new THREE.Matrix4()).multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.frameNo++; const start = performance.now(), rush = this.fine ? BUILD_MS : 60; let vis = 0; this.fine = this.more = false;     // hurry until the ground below is drawn in full detail
    for (const t of this.tiles.values()) if (t.mesh) t.mesh.visible = false;
    const dist = t => Math.hypot(Math.max(Math.abs(camN - t.cN) - t.size / 2, 0), Math.max(Math.abs(camE - t.cE) - t.size / 2, 0), camH);
    const seen = t => dist(t) < t.size * 0.6 || !this.eye || this.eye.intersectsSphere(t.mesh.geometry.boundingSphere);
    const visit = t => {
      t.lastUsed = this.frameNo; const d = dist(t); if (!t.mesh) this.build(t);
      if (t.z < deepest && d < SPLIT * t.size) {
        const kids = this.children(t).sort((a, b) => dist(a) - dist(b)); let all = true;
        for (const k of kids) { k.lastUsed = this.frameNo; if (!k.mesh) { if (performance.now() - start < rush) this.build(k); else { all = false; this.more = true; } } }
        if (all && t.z === 16 && !t.tex && seen(t)) { t.lastSeen = this.frameNo; this.photo(t, -1); }     // one wider photo first: it covers all the squares inside it until theirs arrive
        if (all) return kids.forEach(visit);                                                      // until then the parent covers the area
      }
      t.mesh.visible = true; vis++; if (d <= camH * 1.01 && (t.z >= deepest || d >= SPLIT * t.size)) this.fine = true; if (seen(t)) { t.lastSeen = this.frameNo; this.photo(t, d / t.size - (t.z < 15 ? 2 : 0)); }
    };
    this.roots.forEach(visit); this.stats.visible = vis; this.pump(); if (this.fine && this.painted) this.there = true;
    if (this.tiles.size > 900) for (const [k, t] of this.tiles) if (this.frameNo - t.lastUsed > 600 && t.z > ROOT_Z) { this.drop(t); this.tiles.delete(k); }
    if (this.stats.photos > this.q.photos) [...this.tiles.values()].filter(t => t.tex && t.lastSeen !== this.frameNo && !(t.z === 16 && t.lastUsed === this.frameNo)).sort((a, b) => a.lastSeen - b.lastSeen).slice(0, this.stats.photos - this.q.photos + 20).forEach(t => this.forgetPhoto(t));      // the graphics memory is not endless
  }
  drop(t) {
    if (!t.mesh) return; if (t.tex) { this.release(t.tex); t.tex = null; this.stats.photos--; } if (t.shows) { t.mesh.material.dispose(); this.release(t.shows); t.shows = null; }
    t.mesh.geometry.dispose(); this.group.remove(t.mesh); t.mesh = t.photo = null; this.stats.loaded--;
  }
  dispose() {
    files.forget(this.dir);
    this.disposed = true; this.photos.on = false; this.hand?.terminate(); this.photos.come.forEach(([, img]) => img.close());                                    // loads still running see this and stop
    for (const t of this.tiles.values()) this.drop(t);
    this.scene.remove(this.group); this.tiles.clear(); this.mat.dispose(); for (const u of Object.values(this.uniforms)) { u.value.image?.close?.(); u.value.dispose(); } for (const v of Object.values(this.views)) v.close();
  }
}

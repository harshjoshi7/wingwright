// What stands on the ground: buildings, trees, parked airliners and windsocks. Positions come with the airport
// (scenery/<airport>/, made by tools/build_scenery.py); trees grow where the land-cover map says forest or town.
import * as THREE from "three";
import { surface, outline } from "./sky.js";
import { unzip, NEAR, MID } from "./terrain.js";
import { curvatureDrop } from "./geo.js";
import { Obstacles, readBuildings, small, hash } from "./obstacles.js";

// walls, roofs of houses, share of conifers, share of pitched roofs
const LOOK = {
  LOWI: { walls: ["#e9e3d3", "#f1eee6", "#dccfae", "#cfd3cf", "#e6d3b8"], roofs: ["#6d4a3c", "#7b5140", "#54494a", "#8a5a44"], conifer: 0.75, pitched: 0.9 },
  KSFO: { walls: ["#e4dfd2", "#cfc6b4", "#d9d9d6", "#b9c3c6", "#dcc9b2"], roofs: ["#8d8780", "#a49c90", "#6f6a66", "#b9b3a8"], conifer: 0.35, pitched: 0.7 },
  LXGB: { walls: ["#f1ede2", "#efe3cb", "#e8d3ad", "#f6f3ec", "#e2c9a8"], roofs: ["#a8644a", "#b27454", "#c0b6a6", "#96573f"], conifer: 0.2, pitched: 0.45 },
  NZQN: { walls: ["#d8d6cf", "#b7b4aa", "#8f8c85", "#e6e2d8", "#a79a86"], roofs: ["#4b4e52", "#5b5f63", "#3f4245", "#6a5b50"], conifer: 0.6, pitched: 0.85 },
  EGLC: { walls: ["#9c6f55", "#a67d62", "#b8a48c", "#8a6a58", "#cfc7ba"], roofs: ["#6b4a3e", "#5a4f4c", "#7a5546", "#4d4a4b"], conifer: 0.06, pitched: 0.85 },
};
const BIG = ["#e2e1da", "#c9ccca", "#b9b6ac", "#d8cfbd", "#9aa1a4"], FLAT = ["#a9a8a3", "#8e8f8d", "#bdbcb6", "#77797a"];

const attr = (a, n) => new THREE.InstancedBufferAttribute(a instanceof Float32Array ? a : new Float32Array(a), n);

export class Scenery {
  constructor(scene, land, strip, icao, quality) {
    this.scene = scene; this.land = land; this.strip = strip; this.look = LOOK[icao]; this.q = quality; this.group = new THREE.Group(); scene.add(this.group); this.disposed = false; this.shapes = new Set(); this.stamp = 0; this.cells = new Map(); this.at = null; this.fallen = []; this.cut = false; this.cutAt = 0;
    this.obstacles = new Obstacles((N, E) => land.raw(N, E), (i, j) => this.map && this.seen() ? this.cell(i, j) : null);
    this.socks(); this.ready = land.heights.then(() => land.disposed ? null : this.load()).catch(e => { console.warn("buildings", e); land.problem ??= "The buildings and trees could not be loaded. Load the page again to see them"; });
  }
  async load() {
    const [a, b] = await Promise.all([files.get(`${this.land.dir}buildings.bin`).then(unzip), files.get(`${this.land.dir}trees.png`).then(b => createImageBitmap(b, { colorSpaceConversion: "none", premultiplyAlpha: "none" }))]);
    if (this.disposed) return;
    readBuildings(this.obstacles, a, this.q.buildings, this.look.pitched, this.q.corners); const [boxes, polys, stands] = new Int32Array(a, 0, 3), v = new Int16Array(a, 12); this.buildings(v.subarray(0, 7 * boxes)); this.outlines(v.subarray(7 * boxes, 7 * boxes + polys)); this.airliners(v.subarray(7 * boxes + polys, 7 * boxes + polys + 3 * stands));
    this.land.footprints(this.obstacles.items);
    const c = new OffscreenCanvas(b.width, b.height), g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(b, 0, 0); this.map = g.getImageData(0, 0, b.width, b.height); this.forest();
  }
  put(N, E) { return this.land.raw(N, E) - curvatureDrop(N, E); }
  add(geo, mat, shape = null) {                                                                     // shape: how the sun sees it, for the shadows
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = !!geo.boundingSphere; this.group.add(m); if (shape) { const c = m.userData.cast = new THREE.Mesh(geo, shape); c.frustumCulled = m.frustumCulled; this.shapes.add(shape); } return m;
  }
  // ---------------------------------------------------------------- buildings
  wallMaterial(instanced) {
    const shape = instanced ? {
      head: "attribute float part; attribute vec4 iPos, iDim; attribute vec3 iWall, iRoof; varying vec4 vW; varying vec2 vExtent;",
      main: `float c = cos(iPos.w), s = sin(iPos.w), pitch = fract(iDim.w), row = step(.6, pitch), rise = pitch > .3 ? min(iDim.y * .42, 5.) * (1. - .3 * row) : 0., wall = iDim.z - rise * .6 * (1. - row);
        vec3 q = vec3(position.x * iDim.x, position.y < 0. ? -4. : position.y > 1.5 ? wall + rise : position.y * wall, position.z * iDim.y);
        vec3 m = part > .5 && part < 1.5 ? normalize(vec3(0., iDim.y * .5, normal.z * rise)) : normal;
        pos = iPos.xyz + vec3(c * q.x - s * q.z, q.y, s * q.x + c * q.z); nor = vec3(c * m.x - s * m.z, m.y, s * m.x + c * m.z);
        bool roof = part > .5 && part < 1.5;
        vC = roof ? iRoof : iWall;
        bool side = abs(normal.x) > .5;
        vExtent = roof ? iDim.xy : vec2(side ? iDim.y : iDim.x,wall);
        vec2 coord = roof ? q.xz : vec2((side ? q.z : q.x) + .5*vExtent.x, q.y);
        vW = vec4(coord,roof ? -1. : part > 1.5 ? -2. : floor(iDim.w),fract(iPos.x * .137 + iPos.z * .071));`,
    } : { head: "attribute vec3 col; attribute vec4 wall; attribute vec2 extent; varying vec4 vW; varying vec2 vExtent;", main: "pos = position; nor = normal; vC = col; vW = wall; vExtent = extent;" };
    return [surface(shape, {
      head: `varying vec4 vW;
        varying vec2 vExtent;
        float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float strip(float d, float width, float pixel) {
          return 1. - smoothstep(width - pixel, width + pixel, abs(d));
        }
        float rect(vec2 p, vec2 size, vec2 pixel) {
          vec2 b = 1. - smoothstep(size - pixel, size + pixel, abs(p));
          return b.x * b.y;
        }`,
      main: `
        vec2 uv = vW.xy, dx = max(fwidth(uv), vec2(.001));
        float seed = vW.w, dist = length(vAir);
        float detail = 1. - smoothstep(170., 1200., dist);
        vec3 rough = texture2D(uNoise, uv * .064 + seed).rgb - .5;
        c0 *= .94 + .18 * rough.r + .10 * rough.b;
        if (vW.z > -.5) {
          bool office = vW.z > 2.5, shed = vW.z > 1.5 && !office;
          vec2 unit = office ? vec2(1.95,3.65) : shed ? vec2(5.3,4.35) : vec2(2.85 + .52 * seed,3.05);
          vec2 bays = max(vec2(1.), floor(vExtent / unit + .45));
          vec2 w = uv * bays / max(vec2(.25),vExtent), id = floor(w);
          vec2 f = fract(w) - vec2(.5,.53), px = max(fwidth(w)*.65, vec2(.001));
          float resolved = 1. - smoothstep(.05,.55,max(px.x,px.y));
          float room = h2(id + seed * 97.), floorID = h2(vec2(id.y, seed * 133.));
          float litRoom = smoothstep(.57,.72,room * .81 + .19 * floorID);
          float ground = 1. - smoothstep(.02, .45, uv.y);
          float entry = step(abs(id.x - floor(.38 * bays.x)), .1) * step(abs(id.y), .1) * step(4.,vExtent.x);
          vec2 aperture = office ? vec2(.45,.365) : shed ? vec2(.404,.17) : vec2(.207 + .035*seed,.253);
          if (entry > .5) { aperture = vec2(.285,.40); f.y += .135; }
          float opening = rect(f, aperture, px);
          float pane = rect(f, aperture - vec2(.019,.022), px);
          float cut = step(1.5,vExtent.x) * step(0.,uv.y);
          float glass = mix(aperture.x * aperture.y * 3.75, pane, resolved) * cut;
          float ledge = rect(f + vec2(0.,aperture.y+.034), vec2(aperture.x+.033,.026),px);
          float shade = smoothstep(-.10,.02,f.y - aperture.y + .045);
          float foot = smoothstep(-.14, 2.75, uv.y);
          float eave = smoothstep(.0, .52 + .37 * seed, vExtent.y - uv.y);
          vec3 stucco = c0 * (.54 + .46 * foot) * (.65 + .35 * eave);
          stucco *= 1. - .21 * ground - .12 * strip(abs(f.y+.03)-.5,.033,px.y)*detail;
          if (shed) stucco *= 1. - .22 * strip(fract(uv.x*.9)-.5,.047,dx.x) * detail;
          vec3 frame = mix(vec3(.074,.079,.08),vec3(.63,.61,.54),step(.52,seed));
          c0 = mix(stucco,frame,opening*cut*resolved);
          c0 *= 1. - ledge * .32 * cut * resolved;
          // An upper pane sees sky. The lower pane reflects its street and
          // neighbouring buildings. A few rooms have partially drawn blinds.
          vec3 dir = normalize(vAir), ray = reflect(dir, n);
          float grazing = pow(max(1. - abs(dot(dir,n)),0.),3.);
          float skyline = smoothstep(-.53,.12,ray.y + f.y * .29 + (floorID - .5) * .15);
          vec3 glint = mix(vec3(.034,.044,.053) * uDay, skyCol(ray) * .43, skyline);
          float blind = step(.66,room) * smoothstep(.1,.16,f.y + (room - .82) * 1.77);
          float mullion = strip(f.x, .018, px.x) * (1. - entry) * detail;
          float bar = max(mullion, strip(f.y - .102,.012,px.y) * detail);
          vec3 tint = mix(vec3(.035,.055,.065),vec3(.126,.172,.196),seed);
          vec3 interior = mix(tint * (.43 + room), vec3(.37,.34,.285),blind);
          interior *= (.92 - .44 * shade) * (.56 + .44 * foot);
          interior = mix(interior,frame,bar);
          c0 = mix(c0,interior,glass);
          float window = glass * (1. - .9*bar);
          glow = glint * window * (.46 + .54 * grazing) * (1. - blind * .6);
          float night = 1. - smoothstep(.03,.49,uDay);
          vec3 bulb = mix(vec3(1.,.52,.21),vec3(.71,.86,1.),smoothstep(.71,.92,floorID));
          glow += bulb * night * window * mix(.13,litRoom * (.44 - .30*blind),resolved);
        } else if (vW.z > -1.5) {
          // Roof coordinates run along the local ridge on rectangular houses.
          // The outline mesh carries true horizontal coordinates in metres.
          float roofNoise = .15 * rough.g + .21 * rough.b;
          float slope = 1. - smoothstep(.964,.999,n.y);
          vec2 tile = uv / vec2(.33,.39);
          vec2 joints = abs(fract(tile)-.5);
          float shingle = (strip(joints.y,.069,dx.y*2.6) + .63*strip(joints.x,.063,dx.x*3.)) * detail;
          float seam = strip(fract(uv.x*.66)-.5,.021,dx.x*.66);
          vec2 rim = vExtent * .5 - abs(uv);
          float edge = min(rim.x,rim.y);
          float aa = max(dx.x,dx.y);
          float trim = strip(edge-.14,.13,aa) * detail;
          float ridge = strip(uv.y,.17,dx.y) * slope;
          vec3 tileColor = c0 * (1.02 + roofNoise - .24 * shingle + .22*ridge);
          vec3 membrane = c0 * (.64 + .38*seed + roofNoise - .19*seam*detail);
          membrane *= mix(vec3(.89,.94,1.), vec3(1.12,1.035,.91),seed);
          vec2 bay = uv + vec2(1.2,2.5) * seed;
          vec2 f = mod(bay,vec2(12.,9.)) - vec2(6.,4.5);
          float unit = step(.65,h2(floor(bay / vec2(12.,9.)) + seed)) * detail * smoothstep(.78,2.25,edge);
          unit *= step(.31, seed);
          f *= vec2(.93 + .52 * seed, .86 + .44 * fract(seed*13.));
          float well = rect(f,vec2(1.68,.98),dx);
          float cap = rect(f,vec2(1.51,.83),dx);
          float rimShadow = strip(edge-.39,.18,aa) * detail;
          membrane *= 1. - .38 * unit * rect(f + vec2(.28,.40),vec2(1.82,1.12),dx) - .31*rimShadow;
          membrane = mix(membrane, vec3(.072,.091,.103) + vec3(.26*cap), well * unit);
          membrane *= 1. - .61 * unit * cap * strip(abs(f.x)-.71,.48,dx.x) * strip(f.y,.56,dx.y);
          c0 = mix(membrane, tileColor, slope) * (1. + .32*trim);
          c0 *= 1. - .18*uRain;
          c0 = mix(c0,vec3(.65,.73,.82),uWinter*smoothstep(.12,.30,roofNoise)*.87);
        } else {
          c0 *= .81; // gable end
        }`,
    }), outline(shape)];
  }
  colours() { return Object.fromEntries(Object.entries({ walls: this.look.walls, roofs: this.look.roofs, big: BIG, flat: FLAT }).map(([k, l]) => [k, l.map(c => new THREE.Color(c))])); }
  buildings(v) {
    const n = Math.min(v.length / 7, this.q.buildings), P = new Float32Array(4 * n), D = new Float32Array(4 * n), W = new Float32Array(3 * n), R = new Float32Array(3 * n), pal = this.colours(), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const { E, N, mE, mN, w, d, turn, h, kind, pitched } = small(v, 7 * i, this.look.pitched), r = hash(mE, mN), r2 = hash(mN, mE);
      P.set([E, this.put(N, E), -N, -turn], 4 * i); D.set([w, d, h, kind + [0, 0.5, 0.75][pitched]], 4 * i);
      const house = kind < 2; c.copy((house ? pal.walls : pal.big)[Math.floor(r * 5)]).multiplyScalar(0.88 + 0.2 * r2); W.set([c.r, c.g, c.b], 3 * i);
      c.copy((house && D[4 * i + 3] % 1 ? pal.roofs : pal.flat)[Math.floor(r2 * 4)]).multiplyScalar(0.85 + 0.3 * r); R.set([c.r, c.g, c.b], 3 * i);
    }
    const pos = [], nor = [], part = [], idx = [], face = (vs, nn, p) => { const b = pos.length / 3; vs.forEach(q => { pos.push(...q); nor.push(...nn); part.push(p); }); idx.push(b, b + 1, b + 2); if (vs.length > 3) idx.push(b, b + 2, b + 3); }, a = 0.5;
    face([[-a, -1, a], [a, -1, a], [a, 1, a], [-a, 1, a]], [0, 0, 1], 0); face([[a, -1, -a], [-a, -1, -a], [-a, 1, -a], [a, 1, -a]], [0, 0, -1], 0);
    face([[a, -1, a], [a, -1, -a], [a, 1, -a], [a, 1, a]], [1, 0, 0], 0); face([[-a, -1, -a], [-a, -1, a], [-a, 1, a], [-a, 1, -a]], [-1, 0, 0], 0);
    face([[-a, 1, a], [a, 1, a], [a, 2, 0], [-a, 2, 0]], [0, 0, 1], 1); face([[a, 1, -a], [-a, 1, -a], [-a, 2, 0], [a, 2, 0]], [0, 0, -1], 1);
    face([[a, 1, a], [a, 1, -a], [a, 2, 0]], [1, 0, 0], 2); face([[-a, 1, -a], [-a, 1, a], [-a, 2, 0]], [-1, 0, 0], 2);
    // in squares of 1.5 km, so that those behind the camera are not drawn
    const base = { position: new THREE.Float32BufferAttribute(pos, 3), normal: new THREE.Float32BufferAttribute(nor, 3), part: new THREE.Float32BufferAttribute(part, 1) }, index = new THREE.Uint16BufferAttribute(idx, 1), squares = new Map(), paint = this.wallMaterial(true);
    for (let i = 0; i < n; i++) { const k = `${Math.floor(P[4 * i] / 1500)},${Math.floor(P[4 * i + 2] / 1500)}`; if (!squares.has(k)) squares.set(k, []); squares.get(k).push(i); }
    for (const list of squares.values()) {
      const g = new THREE.InstancedBufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3(); Object.assign(g.attributes, base); g.setIndex(index); g.instanceCount = list.length;
      for (const [k, a, m] of [["iPos", P, 4], ["iDim", D, 4], ["iWall", W, 3], ["iRoof", R, 3]]) { const own = new Float32Array(m * list.length); list.forEach((i, j) => own.set(a.subarray(m * i, m * i + m), m * j)); g.setAttribute(k, attr(own, m)); }
      for (const i of list) { v.fromArray(P, 4 * i); box.expandByPoint(v); v.y += D[4 * i + 2]; box.expandByPoint(v); } g.boundingSphere = box.expandByScalar(60).getBoundingSphere(new THREE.Sphere()); this.add(g, ...paint);
    }
    this.stamp++;
  }
  outlines(v) {                                                                                    // buildings with their true outline, in squares of 1.5 km like the others
    const squares = new Map(), pal = this.colours(), paint = this.wallMaterial(false); paint[0].side = THREE.DoubleSide; let left = this.q.corners ?? Infinity;
    for (let o = 0; o < v.length && left > 0;) {
      const n = v[o], h = v[o + 1] / 10, type = v[o + 2] & 3, row = v[o + 2] & 8, kind = Math.max(1, type), pts = []; o += 3; left -= n; let cN = 0, cE = 0;
      for (let k = 0; k < n; k++, o += 2) { pts.push(new THREE.Vector2(v[o] / 2, v[o + 1] / 2)); cE += v[o] / 2 / n; cN += v[o + 1] / 2 / n; }
      if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();                                        // east, north: counter-clockwise
      const key = `${Math.floor(cE / 1500)},${Math.floor(cN / 1500)}`; let q = squares.get(key); if (!q) squares.set(key, q = { pos: [], nor: [], col: [], wall: [], extent: [], idx: [] }); const { pos, nor, col, wall, extent, idx } = q;
      let reach = Infinity, round = true; for (let k = 0; k < n; k++) { const a = pts[k], b = pts[(k + 1) % n], c = pts[(k + 2) % n]; reach = Math.min(reach, ((b.x - a.x) * (cN - a.y) - (b.y - a.y) * (cE - a.x)) / Math.max(a.distanceTo(b), 0.1)); if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) < -0.3 * b.distanceTo(c)) round = false; }
      const sloped = type < 1 && round && reach > 2 && reach < 9 && hash(cN, cE) < this.look.pitched, rise = sloped ? Math.min(4, reach * 0.55) * (row ? 0.7 : 1) : 0, top = row ? h : h - rise * 0.6, y = this.put(cN, cE), r = hash(cE, cN), c = (kind === 1 ? pal.walls : pal.big)[Math.floor(r * 5)], f = (sloped ? pal.roofs : pal.flat)[Math.floor(hash(cN, r) * 4)];
      for (let k = 0; k < n; k++) {
        const a = pts[k], b = pts[(k + 1) % n], l = a.distanceTo(b), base = pos.length / 3, nx = (b.y - a.y) / l, nN = -(b.x - a.x) / l; if (l < 0.1) continue;
        for (const [p, u, yy] of [[a, 0, -8], [b, l, -8], [b, l, top], [a, 0, top]]) { pos.push(p.x, y + yy, -p.y); nor.push(nx, 0, -nN); col.push(c.r, c.g, c.b); wall.push(u, yy, kind, r); extent.push(l, top); }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      if (rise) {                                                                                 // a roof that slopes up from every wall to a small flat top
        for (let k = 0; k < n; k++) {
          const a = pts[k], b = pts[(k + 1) % n], A = new THREE.Vector3(a.x, y + top, -a.y), B = new THREE.Vector3(b.x, y + top, -b.y), up = p => new THREE.Vector3(cE + (p.x - cE) * 0.3, y + top + rise, -(cN + (p.y - cN) * 0.3)), D = up(a), C = up(b), m = B.clone().sub(A).cross(D.clone().sub(A)).normalize(), base = pos.length / 3; if (!(m.y > 0)) continue;
          for (const p of [A, B, C, D]) { pos.push(p.x, p.y, p.z); nor.push(m.x, m.y, m.z); col.push(f.r, f.g, f.b); wall.push(p.x, p.z, -1, r); extent.push(1e6, 1e6); } idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
      }
      const base = pos.length / 3, in3 = rise ? 0.3 : 1; for (const p of pts) { pos.push(cE + (p.x - cE) * in3, y + top + rise, -(cN + (p.y - cN) * in3)); nor.push(0, 1, 0); col.push(f.r, f.g, f.b); wall.push(p.x, -p.y, -1, r); extent.push(1e6, 1e6); }
      for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) idx.push(...t.map(k => base + k));
    }
    for (const q of squares.values()) { const g = new THREE.BufferGeometry(); for (const [k, a, n] of [["position", q.pos, 3], ["normal", q.nor, 3], ["col", q.col, 3], ["wall", q.wall, 4], ["extent", q.extent, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); g.setIndex(q.idx); g.computeBoundingSphere(); this.add(g, ...paint); }
  }
  // ---------------------------------------------------------------- trees around the camera, grown cell by cell
  forest() {
    const tree = rings => {                                                                         // [radius, height] rings, 6 sides; normals point up and out so the crown reads as one mass
      const pos = [], nor = [], idx = [], S = 5;
      rings.forEach(([r, h, up], j) => { for (let i = 0; i < S; i++) { const t = (i + (j % 2) / 2) / S * 2 * Math.PI, k = 1 + 0.12 * Math.sin(5 * i + 3 * j); pos.push(r * k * Math.cos(t), h, r * k * Math.sin(t)); const l = Math.hypot(1, up); nor.push(Math.cos(t) / l, up / l, Math.sin(t) / l); } });
      for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < S; i++) { const a = j * S + i, b = j * S + (i + 1) % S; idx.push(a, a + S, b, b, a + S, b + S); }
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
    };
    const kinds = [tree([[0.05, 0, 0], [0.3, 0.13, 0.3], [0.17, 0.55, 0.6], [0, 1, 1.5]]), tree([[0.06, 0, 0], [0.4, 0.38, 0.2], [0.38, 0.75, 1], [0, 1, 3]])], cap = this.q.trees;
    this.crowns = kinds.map((g, kind) => {
      const p = attr(new Float32Array(4 * cap), 4), s = attr(new Float32Array(4 * cap), 4); p.setUsage(THREE.DynamicDrawUsage); s.setUsage(THREE.DynamicDrawUsage);
      const card = new THREE.InstancedBufferGeometry(); card.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); card.setIndex([0, 1, 2, 0, 2, 3]);
      for (const x of [g, card]) { x.setAttribute("iPos", p); x.setAttribute("iSee", s); x.instanceCount = 0; }
      const size = "float k = iPos.w * (1. - smoothstep(iSee.x * .82, iSee.x, distance(iPos.xyz, uEye))), t = iPos.w * 91.7;", head = "attribute vec4 iPos; attribute vec4 iSee;";
      // for the sun: a simple crown
      const crown = { head, main: `${size} float c = cos(t), s = sin(t); vec3 q = position * k; pos = iPos.xyz + vec3(c * q.x - s * q.z, q.y - .3, s * q.x + c * q.z); nor = normal; vC = vec3(1.);` };
      // for the eye: a picture of a tree (tools/trees.py) that faces the pilot, mixed from the two that were drawn from about the same height above the horizon
      const m = surface({ head: `${head} varying vec3 vRight, vCell; varying vec4 vAt; varying float vGone; uniform vec4 uClear;`, main: `${size}
          vec2 way = uClear.xz - uEye.xz; float along = dot(iPos.xz - uEye.xz, way) / max(dot(way, way), 1.), part = clamp(along, 0., 1.);                 // after a crash the trees between the camera and the wreck fade
          vGone = uClear.w * (1. - smoothstep(4. + k * .3, 7. + k * .4, distance(iPos.xz, uEye.xz + way * part))) * (1. - smoothstep(.95, 1.05, along)) * smoothstep(-5., -1., iPos.y + k - mix(uEye.y, uClear.y, part));
          vec3 mid = iPos.xyz + vec3(0., k * .5 - .3, 0.), v = normalize(uEye - mid); float l = length(v.xz), high = clamp(asin(clamp(v.y, 0., 1.)) / 1.5708, 0., 1.) * 7., i = min(floor(high), 6.), flip = fract(t * 5.3) < .5 ? -1. : 1.;
          vec3 right = l > .002 ? vec3(v.z, 0., -v.x) / l : vec3(1., 0., 0.); pos = mid + (right * position.x * (.86 + .3 * fract(t * 2.9)) + cross(v, right) * position.y) * k * 1.12;
          nor = v; vC = iSee.yzw * vec3(1.78, 2., 1.62); vRight = right * flip; vCell = vec3(i, ${2 * kind}. + step(.5, fract(t * 3.7)), high - i); vAt = vec4(.5 + position.x * flip * .98, .5 - position.y * .98, k, flip);` },
        { head: "varying vec3 vRight, vCell; varying vec4 vAt; varying float vGone; uniform sampler2D uTree;", main: `
          vec4 a = texture2D(uTree, (vCell.xy + vAt.xy) / vec2(8., 4.)), b = texture2D(uTree, (vCell.xy + vec2(1., 0.) + vAt.xy) / vec2(8., 4.)); a = mix(a, b, vCell.z); float edge = max(fwidth(a.a), .02); if (a.a < .2) discard;
          cover = clamp((a.a - .5) / edge + .5, 0., 1.) * (1. - vGone); if (cover < .02) discard; vec2 f = a.gb * 2. - 1.; vec3 to = n; n = normalize(vRight * f.x + cross(to, vRight * vAt.w) * f.y + to * sqrt(max(0., 1. - dot(f, f)))); // Break up the broad crowns with light-catching clusters of needles.
          float leaf = texture2D(uNoise, vAt.xy * 1.77 + vAt.z * .8).g;
          float top = 1. - smoothstep(.28,.97,vAt.y);
          c0 *= a.r * (.58 + .36 * top + .60 * (leaf - .5)) * vec3(.96,.96,1.05);
          c0 = mix(c0,vec3(.49,.56,.64),uWinter*top*smoothstep(.30,.75,leaf));
          glow += c0 * uDay * .12 * top * pow(max(0., dot(-to, uSun)), 4.);
          spot = (to * .1 + n * .12 + uSun * .12) * vAt.z;` }, { uTree: this.tree ??= { value: null }, uClear: this.view ??= { value: new THREE.Vector4() } });
      m.alphaToCoverage = true; m.side = THREE.DoubleSide; const shape = outline(crown), cast = this.add(card, m).userData.cast = new THREE.Mesh(g, shape); cast.frustumCulled = false; this.shapes.add(shape); return { g, card, p, s, kind };
    });
    new THREE.ImageLoader().load("scenery/trees.webp", img => {                                        // left half: light and direction, right half: what the tree covers
      const w = img.width / 2, h = img.height, g = Object.assign(document.createElement("canvas"), { width: 2 * w, height: h }).getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, 2 * w, h).data, out = new Uint8Array(4 * w * h);
      for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const q = 4 * (y * 2 * w + x); out[o] = d[q]; out[o + 1] = d[q + 1]; out[o + 2] = d[q + 2]; out[o + 3] = d[q + 4 * w]; }
      const t = new THREE.DataTexture(out, w, h); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 1; t.needsUpdate = true; if (this.disposed) return; this.tree.value = t; this.at = null;
    });
  }
  /** The trees take their colour from the ground pictures, which can arrive after the map of the trees. */
  seen() { return !!this.paint || ["uNear", "uMid"].every(k => this.land.uniforms[k].value.image instanceof ImageBitmap); }
  colour(N, E) {                                                                                    // the ground picture at a point, linear light
    if (!this.paint) { this.paint = ["uNear", "uMid"].map(k => { const c = new OffscreenCanvas(1024, 1024), g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(this.land.uniforms[k].value.image, 0, 0, 1024, 1024); return g.getImageData(0, 0, 1024, 1024).data; }); }
    const near = Math.max(Math.abs(N), Math.abs(E)) < NEAR, h = near ? NEAR : MID, o = 4 * (Math.floor((h - N) / (2 * h) * 1024) * 1024 + Math.floor((E + h) / (2 * h) * 1024)), d = this.paint[near ? 0 : 1]; return [0, 1, 2].map(k => (d[o + k] / 255) ** 2.2);
  }
  cell(i, j) {                                                                                      // 256 m squares: [x, y, z, size, seen up to, r, g, b, kind] per tree
    const key = i * 4096 + j, old = this.cells.get(key); if (old) return old;
    const out = [], n = this.map.width, d = this.map.data, STEP = 11, m = Math.round(256 / STEP);
    for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) {
      const id = (i * 4096 + j) * 1024 + a * m + b, r = hash(id % 65536, i), r2 = hash(j + 0.5, id % 65536), E = (i + (a + 0.1 + 0.8 * r) / m) * 256, N = (j + (b + 0.1 + 0.8 * r2) / m) * 256, far = Math.max(Math.abs(E), Math.abs(N)); if (far > 20000) continue;
      const near = far < 6100, half = near ? NEAR : MID, x = Math.floor((E + half) / (2 * half) * n), y = Math.floor((half - N) / (2 * half) * n), kind = d[4 * (y * n + x) + (near ? 0 : 1)], rank = hash(id % 9973, a - b); if (kind < 60) continue;
      const town = kind < 120; if (town && rank > (near ? 0.24 : 0.12)) continue; const s = this.strip.local(N, E); if (Math.abs(s.c) < 110 && s.s > -260 && s.s < this.strip.L + 260) continue;
      const cone = hash(a * 31 + i, b * 17 + j) < this.look.conifer * (town ? 0.35 : 1), size = town ? 5 + 5 * r : cone ? 13 + 12 * r2 : 9 + 8 * r2, c = this.colour(N, E), f = 0.75 + 0.6 * r; out.push(E, this.put(N, E), -N, size, town ? 1500 : rank < 0.45 ? 2300 : 1300, (0.04 + 0.45 * c[0]) * f, (0.06 + 0.5 * c[1]) * f, (0.022 + 0.42 * c[2]) * f, cone ? 0 : 1);
    }
    this.cells.set(key, out); return out;
  }
  update(camera, wind, dt) {
    this.blow(wind, dt); if (!this.crowns || !this.tree.value || !this.seen()) return;
    const p = camera.position, R = 2400 * this.q.reach, i0 = Math.floor(p.x / 256), j0 = Math.floor(-p.z / 256), t0 = performance.now(); if (this.cut && t0 - this.cutAt > 120) { this.cut = false; this.cutAt = t0; this.at = null; }
    if (this.at && this.done && Math.hypot(p.x - this.at.x, p.z - this.at.z) < 90) return;
    if (p.y - this.put(-p.z, p.x) > 2300) { this.crowns.forEach(c => { c.g.instanceCount = c.card.instanceCount = 0; }); this.at = null; return; }
    const k = Math.ceil(R / 256), order = this.ring ??= (() => { const l = []; for (let a = -k; a <= k; a++) for (let b = -k; b <= k; b++) if (Math.hypot(a, b) * 256 < R + 180) l.push([a, b]); return l.sort((x, y) => Math.hypot(...x) - Math.hypot(...y)); })();
    const n = [0, 0], cap = this.q.trees; this.done = true;
    for (const [a, b] of order) {
      const key = (i0 + a) * 4096 + j0 + b; if (!this.cells.has(key) && performance.now() - t0 > 6) { this.done = false; continue; }
      const c = this.cell(i0 + a, j0 + b), d = (Math.hypot(a, b) - 1.5) * 256;
      for (let q = 0; q < c.length; q += 9) { const see = c[q + 4] * this.q.reach; if (see < d) continue; const w = c[q + 8]; if (n[w] >= cap) continue; const t = this.crowns[w], o = n[w]++; t.p.array[4 * o] = c[q]; t.p.array[4 * o + 1] = c[q + 1]; t.p.array[4 * o + 2] = c[q + 2]; t.p.array[4 * o + 3] = c[q + 3]; t.s.array[4 * o] = see; t.s.array[4 * o + 1] = c[q + 5]; t.s.array[4 * o + 2] = c[q + 6]; t.s.array[4 * o + 3] = c[q + 7]; }
    }
    this.crowns.forEach((c, w) => { c.g.instanceCount = c.card.instanceCount = n[w]; c.p.clearUpdateRanges(); c.s.clearUpdateRanges(); c.p.addUpdateRange(0, 4 * n[w]); c.s.addUpdateRange(0, 4 * n[w]); c.p.needsUpdate = c.s.needsUpdate = true; });
    this.at = p.clone(); this.stamp++; if (this.cells.size > 4000) for (const key of [...this.cells.keys()].slice(0, 1500)) this.cells.delete(key);
  }
  // ---------------------------------------------------------------- airliners at the gates
  airliners(v) {
    const n = v.length / 3; if (!n) return; const pos = [], nor = [], idx = [], fin = [];
    const tube = (rings, x = 0, S = 12, f = 0) => { const b = pos.length / 3; for (const [z, r, y] of rings) for (let i = 0; i < S; i++) { const t = i / S * 2 * Math.PI; pos.push(x + r * Math.cos(t), y + r * Math.sin(t), z); nor.push(Math.cos(t), Math.sin(t), 0); fin.push(f); } for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < S; i++) { const a = b + j * S + i, c = b + j * S + (i + 1) % S; idx.push(a, c, a + S, c, c + S, a + S); } };
    const slab = (r, t, thick, f, up) => { const b = pos.length / 3; for (const s of [1, -1]) for (const [q, k] of [[r[0], 1], [r[1], 1], [t[1], 0.4], [t[0], 0.4]]) { pos.push(q[0] + (up ? s * thick * k / 2 : 0), q[1] + (up ? 0 : s * thick * k / 2), q[2]); nor.push(up ? s : 0, up ? 0 : s, 0); fin.push(f); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b + 4, b + 6, b + 5, b + 4, b + 7, b + 6); };
    tube([[-19, 0.1, 3.4], [-18.2, 1, 3.4], [-16.5, 1.75, 3.6], [-14, 1.98, 3.7], [8, 1.98, 3.7], [14, 1.4, 4.2], [19, 0.35, 4.8]]);
    for (const s of [-1, 1]) { slab([[s * 1.5, 2.9, -5], [s * 1.5, 2.9, 2.5]], [[s * 17, 4.3, 4], [s * 17, 4.3, 5.6]], 0.7, 0, false); slab([[s * 0.8, 4.6, 14], [s * 0.8, 4.6, 17.5]], [[s * 6.2, 5.2, 17], [s * 6.2, 5.2, 18.6]], 0.35, 0, false); tube([[-6.4, 0.85, 1.75], [-5.4, 1.05, 1.75], [-3, 0.95, 1.8], [-1.6, 0.5, 1.9]], s * 5.7, 10, 0.5); }
    slab([[0, 5.2, 12.5], [0, 5.2, 18]], [[0, 11.6, 17.4], [0, 11.6, 19.4]], 0.45, 1, true);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("fin", new THREE.Float32BufferAttribute(fin, 1)); g.setIndex(idx);
    const P = [], C = [], c = new THREE.Color(), tails = ["#1f3c78", "#b3242b", "#0f6e6a", "#e0a21b", "#3a3f46", "#5b2d82", "#d5d8da"]; for (let i = 0; i < n; i++) { const E = v[3 * i] / 2, N = v[3 * i + 1] / 2; P.push(E, this.put(N, E), -N, v[3 * i + 2] / 1e4); c.set(tails[Math.floor(hash(E, N) * 7)]); C.push(c.r, c.g, c.b); }
    g.setAttribute("iPos", attr(P, 4)); g.setAttribute("iCol", attr(C, 3)); g.instanceCount = n;
    const shape = { head: "attribute vec4 iPos; attribute vec3 iCol; attribute float fin; varying vec3 vQ;", main: "float c = cos(iPos.w), s = sin(iPos.w); pos = iPos.xyz + vec3(c * position.x - s * position.z, position.y, s * position.x + c * position.z); nor = vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z); vC = fin > .8 ? iCol : fin > .3 ? vec3(.55) : vec3(.86); vQ = vec3(position.z, position.y, fin);" }, m = surface(shape,
      { head: "varying vec3 vQ;", main: "if (vQ.z < .1 && abs(vQ.y - 4.15) < .22 && vQ.x > -15.5 && vQ.x < 12. && abs(n.y) < .6) c0 = mix(c0, vec3(.08, .1, .13), step(.45, fract(vQ.x / .55)));" }); m.side = THREE.DoubleSide; this.add(g, m, outline(shape));
  }
  // ---------------------------------------------------------------- windsocks beside both touchdown zones
  socks() {
    this.sock = [0, 1].map(end => {
      const a = this.strip.aimPoint(end), p = this.strip.point(a.s, (end ? 1 : -1) * (this.strip.W / 2 + 48)), g = new THREE.Group(), pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 8, 8).translate(0, 4, 0), new THREE.MeshLambertMaterial({ color: 0xe8e8e4, fog: false }));
      const cloth = new THREE.Group(); cloth.position.y = 7.8; cloth.rotation.order = "YXZ"; for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.62 - 0.075 * i, 0.62 - 0.075 * (i + 1), 1.05, 12, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 0.52 + 1.05 * i), new THREE.MeshLambertMaterial({ color: i % 2 ? 0xf4f2ec : 0xf0591c, side: THREE.DoubleSide, fog: false })); cloth.add(m); }
      g.add(pole, cloth); g.position.set(p.E, this.strip.elev(a.s) - curvatureDrop(p.N, p.E), -p.N); this.group.add(g); return cloth;
    }); this.t = 0;
  }
  blow(wind, dt) {                                                                                  // `wind`: velocity of the air, north and east [m/s]; a sock stands straight at about 15 kt
    this.t += dt; const v = Math.hypot(wind[0], wind[1]), droop = 1.45 * Math.max(0.04, 1 - v / 7.7), to = Math.atan2(wind[1], -wind[0]);
    this.sock.forEach((c, i) => { c.rotation.set(droop + 0.05 * Math.sin(this.t * 5 + i), to + (0.03 + 0.02 * v / 8) * Math.sin(this.t * 2.3 + 2 * i), 0); });
  }
  /** A tree of obstacles.js is knocked over: a stump stays. stand() puts all of them back. */
  fell(o) { this.fallen.push([o.from, o.k, o.wall]); o.from[o.k + 3] = o.wall = Math.min(1.2, o.wall * 0.1); this.cut = true; }
  stand() { for (const [t, k, h] of this.fallen) t[k + 3] = h; if (this.fallen.length) this.at = null; this.fallen = []; this.cut = false; }
  dispose() { this.disposed = true; this.scene.remove(this.group); this.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); this.shapes.forEach(m => m.dispose()); this.crowns?.forEach(c => c.g.dispose()); this.tree?.value?.dispose(); this.cells.clear(); }
}

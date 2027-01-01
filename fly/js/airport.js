// What stands beside the runway, modelled in Blender by tools/models/airport.py: parked airliners, the commuter of the
// local traffic, runway lamps, PAPI units and windsocks. scenery/airport.bin is a gzip of: length of the list, the list
// { name: [start, corners, indices, metres per step] }, then for each shape its corners (16 bytes each) and its triangles.
import * as THREE from "three";
import { surface, outline } from "./sky.js";
import { unzip } from "./terrain.js";

let kept = null;
/** All shapes as plain data; asked for once. */
export const shapes = () => kept ??= files.get("scenery/airport.bin").then(unzip).then(b => {
  const n = new Uint32Array(b, 0, 1)[0], list = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
  return Object.fromEntries(Object.entries(list).map(([name, [at, corners, count, step]]) => [name, { corners: new Int16Array(b, 4 + n + at, corners * 8), bytes: new Uint8Array(b, 4 + n + at, corners * 16), index: new Uint16Array(b, 4 + n + at + corners * 16, count), step }]));
}).catch(e => { kept = null; throw e; });

/** A shape as geometry of its own, so that each scene can throw its copy away. */
export function geometry(s, into = new THREE.BufferGeometry()) {
  const b = new THREE.InterleavedBuffer(s.corners, 8), small = new THREE.InterleavedBuffer(new Int8Array(s.bytes.buffer, s.bytes.byteOffset, s.bytes.length), 16), paint = new THREE.InterleavedBuffer(s.bytes, 16);
  into.setAttribute("place", new THREE.InterleavedBufferAttribute(b, 3, 0, false)); into.setAttribute("face", new THREE.InterleavedBufferAttribute(small, 3, 8, true)); into.setAttribute("paint", new THREE.InterleavedBufferAttribute(paint, 4, 12, true));
  into.setIndex(new THREE.BufferAttribute(s.index, 1)); return into;
}

/** How one shape is drawn many times. iPos: place and turn about the vertical; iCol: the colour of what the owner paints. */
export const many = step => ({
  head: "attribute vec3 place, face; attribute vec4 paint, iPos; attribute vec3 iCol;",
  main: `float c = cos(iPos.w), s = sin(iPos.w); vec3 p = place * ${step.toFixed(9)}; pos = iPos.xyz + vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
      nor = vec3(c * face.x - s * face.z, face.y, s * face.x + c * face.z); vC = mix(iCol, vec3(1.), paint.a) * paint.rgb * paint.rgb;`,
});
/** places: [x, y, z, turn] for each, colours: [r, g, b] for each. Returns { geo, mat, cast } for the scene and for the shadows. */
export function crowd(s, places, colours = null) {
  const n = places.length / 4, geo = geometry(s, new THREE.InstancedBufferGeometry()), shape = many(s.step);
  geo.setAttribute("iPos", new THREE.InstancedBufferAttribute(new Float32Array(places), 4)); geo.setAttribute("iCol", new THREE.InstancedBufferAttribute(new Float32Array(colours ?? 3 * n), 3)); geo.instanceCount = n;
  if (!colours) return { geo, mat: surface(shape, { head: "", main: "" }), cast: outline(shape) };
  // an aircraft at the gate after dark: the floodlights of the apron, and light behind the windows (the only bluish black)
  const lit = { head: "varying float vPane;" + shape.head, main: shape.main + " vPane = step(.03, paint.b - paint.r) * step(paint.r, .2) * step(.4, fract(iPos.x * .37 + iPos.z * .61));" };
  return { geo, mat: surface(lit, { head: "varying float vPane;", main: "float dark = 1. - smoothstep(0., .45, uDay); glow = dark * mix(c0 * vec3(1., .82, .58) * (.10 + .05 * n.y), vec3(1., .74, .42) * .55, vPane);" }), cast: outline(shape) };
}

/** One object that may move, in the light of the landscape. cloth: how much daylight shines through it. */
export function thing(s, cloth = 0) {
  const shape = { head: "attribute vec3 place, face; attribute vec4 paint;", main: `pos = (modelMatrix * vec4(place * ${s.step.toFixed(9)}, 1.)).xyz; nor = mat3(modelMatrix) * face; vC = paint.rgb * paint.rgb;` };
  const m = new THREE.Mesh(geometry(s), surface(shape, { head: "", main: cloth ? `glow = lit(c0, -n) * ${cloth.toFixed(2)};` : "" })); m.frustumCulled = false; return m;
}

/** For objects that move and are lit by the scene's own lights: ordinary corners and colours, the owner's colour mixed in. */
export function single(s, owner = [1, 1, 1]) {
  const n = s.bytes.length / 16, pos = new Float32Array(3 * n), nor = new Float32Array(3 * n), col = new Float32Array(3 * n), signed = new Int8Array(s.bytes.buffer, s.bytes.byteOffset, s.bytes.length);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const a = s.bytes[16 * i + 15] / 255, c = s.bytes[16 * i + 12 + k] / 255; pos[3 * i + k] = s.corners[8 * i + k] * s.step; nor[3 * i + k] = signed[16 * i + 8 + k] / 127; col[3 * i + k] = c * c * (a + (1 - a) * owner[k]); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(s.index, 1)); return g;
}

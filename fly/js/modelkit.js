// What the drawn aircraft files (jet.js, fgmodel.js) share: fetching a model, putting it into the simulator's axes, and cutting a wing off.
// The files have x aft, y up, z to port; the simulator x forward, y to starboard, z down, from the centre of gravity.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), to = (v, want, step) => v + clamp(want - v, -step, step), wrap = d => ((d % 360) + 360) % 360;
export const load = async path => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await (await files.get(path)).arrayBuffer(), "");

/** Stands in for the daylight that bounces around inside the cabin. */
export function glow(m, much = 0.32) { if (m.emissiveMap || m.userData.lit) return; m.userData.lit = true; m.emissive = m.map ? new THREE.Color(1, 1, 1) : m.color.clone(); m.emissiveMap = m.map; m.emissiveIntensity = much; }

/** The model in body axes. at: its origin seen from the centre of gravity; cut: how far out a wing breaks, and how far aft the cut reaches [m, body axes].
 *  parts.breakOff(side) gives the outer wing that has gone as an object of its own; cutWing(side) is called for every picture. */
export function shell(scene, at, cut, extra) {
  const root = new THREE.Group(), body = new THREE.Group(), mats = new Set(), none = () => new THREE.Object3D();
  body.quaternion.setFromRotationMatrix(new THREE.Matrix4().set(-1, 0, 0, 0, 0, 0, -1, 0, 0, -1, 0, 0, 0, 0, 0, 1)); body.position.set(...at);
  body.add(scene); root.add(body); scene.traverse(o => { if (o.isMesh) { o.castShadow = true; mats.add(o.material); } });
  // two planes, both of which a point must lie behind to vanish: outboard of the break, and ahead of the tailplane
  const two = () => [new THREE.Plane(), new THREE.Plane()], planes = two(), flat = two(); let lost = 0, gone = null;
  const follow = (list, side, keep, m) => { list[0].set(new THREE.Vector3(0, -side, 0), cut[0]); list[1].set(new THREE.Vector3(-1, 0, 0), cut[1]); if (keep) list.forEach(p => p.negate()); list.forEach(p => p.applyMatrix4(m)); };
  root.userData.parts = {
    hull: [], canopy: none(), dash: none(), cowl: none(), disc: { material: {} }, ...extra,
    gone: side => (x, y) => side * y > cut[0] && x > cut[1],      // what breakOff takes along
    breakOff(side) {
      const part = body.clone(), own = two(), copies = new Map();
      part.traverse(o => { if (o.isMesh) { if (!copies.has(o.material)) { const m = o.material.clone(); m.clippingPlanes = own; m.clipIntersection = false; copies.set(o.material, m); } o.material = copies.get(o.material); } });
      const mesh = new THREE.Group(); mesh.add(part); gone = { mesh, own, side }; return mesh;
    },
  };
  const cutWing = side => {
    if (side !== lost) { lost = side; mats.forEach(m => { m.clippingPlanes = lost ? planes : null; m.clipIntersection = true; m.needsUpdate = true; }); }
    if (lost) { root.updateMatrixWorld(); follow(planes, lost, false, root.matrixWorld); }
    if (gone) { gone.mesh.updateMatrixWorld(); follow(flat, gone.side, true, gone.mesh.matrixWorld); gone.own.forEach((p, i) => p.copy(flat[i])); if (!lost) gone = null; }
  };
  return { root, body, cutWing };
}

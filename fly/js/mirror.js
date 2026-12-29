// What a wet runway reflects of the aircraft: the aircraft is drawn once more as seen from below the ground, and the
// runway (runway.js) lays that picture into its puddles. Only near the ground and only in the wet, so a dry day costs nothing.
import * as THREE from "three";
import { AIR } from "./sky.js";

export class Mirror {
  constructor(renderer, sky) {
    this.renderer = renderer; this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.cam = new THREE.PerspectiveCamera(); this.cam.matrixAutoUpdate = false; this.lights = [sky.sun, sky.sun.target, sky.hemi];
    this.flip = new THREE.Matrix4(); this.at = new THREE.Vector3(); this.to = new THREE.Vector3(); this.up = new THREE.Vector3(); this.colour = new THREE.Color();
  }
  /** size: of the picture that is drawn, [w, h] in pixels, or null for none; level: height of the runway under the aircraft; extras: its lamps. */
  update(size, camera, plane, level, extras) {
    const y = camera.position.y - level, near = size && plane.visible && AIR.uWet.value > 0.01 && y > 0.2 && plane.position.y - level < 45 && camera.position.distanceTo(plane.position) < 700;
    AIR.uMirrorK.value = near ? THREE.MathUtils.smoothstep(45 - (plane.position.y - level), 0, 20) : 0; if (!near) return;
    const [w, h] = size; this.rt ??= new THREE.WebGLRenderTarget(w, h, { samples: 4 }); if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    const t = this.rt.texture; if (!this.rt.isXRRenderTarget) { this.rt.isXRRenderTarget = true; t.colorSpace = THREE.SRGBColorSpace; t.internalFormat = "RGBA8"; }      // finished colours, as on the screen (graphics.js)
    const c = this.cam, e = camera.matrixWorld.elements; this.at.copy(camera.position); this.at.y = level - y;
    this.to.set(-e[8], e[9], -e[10]).add(this.at); this.up.set(e[4], -e[5], e[6]);                                  // looks up where the camera looks down
    c.position.copy(this.at); c.up.copy(this.up); c.lookAt(this.to); c.updateMatrix(); c.matrixWorld.copy(c.matrix); c.matrixWorldInverse.copy(c.matrix).invert(); c.near = camera.near; c.far = camera.far; c.projectionMatrix.copy(camera.projectionMatrix); c.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    AIR.uMirrorM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const R = this.renderer, alpha = R.getClearAlpha(); R.getClearColor(this.colour); plane.updateMatrixWorld(); extras.forEach(o => o.updateMatrixWorld()); this.lights.forEach(o => o.updateMatrixWorld());
    const hidden = this.small(plane).filter(o => o.visible); hidden.forEach(o => { o.visible = false; });
    this.scene.children = [...this.lights, plane, ...extras]; R.setClearColor(0, 0); R.setRenderTarget(this.rt); R.render(this.scene, c); R.setRenderTarget(null); hidden.forEach(o => { o.visible = true; }); R.setClearColor(this.colour, alpha); this.scene.children = [];
    AIR.uMirror.value = t;
  }
  /** Parts under 60 cm across: nobody finds them in a puddle, and each one costs time. */
  small(plane) {
    let n = 0; plane.traverse(() => n++); if (this.of === plane && this.n === n) return this.tiny;
    this.of = plane; this.n = n; this.tiny = []; const v = new THREE.Vector3();
    plane.traverse(o => { if (!o.isMesh || o.children.length) return; const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); if (g.boundingSphere && g.boundingSphere.radius * v.setFromMatrixScale(o.matrixWorld).length() / Math.sqrt(3) < 0.3) this.tiny.push(o); });
    return this.tiny;
  }
}

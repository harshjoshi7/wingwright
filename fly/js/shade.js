// Shadows of the aircraft, houses and trees. The sun looks at the scene three times and notes how far it sees: closely at
// the aircraft (every picture), then at the ground around the camera and at a wider piece of it (both only after the camera
// has moved on, because houses and trees stand still). lightAt() in sky.js asks these pictures whether the sun reaches a point.
import * as THREE from "three";
import { AIR, LOOK } from "./sky.js";

const DEEP = 6000;                                                // how far the sun looks along its rays [m]
export class Shade {
  constructor(renderer) {
    this.renderer = renderer; this.size = 0; this.spot = new THREE.Vector3(); this.axis = new THREE.Vector3(); this.strength = 1; this.still = new THREE.Scene(); this.solo = new THREE.Scene(); this.still.matrixWorldAutoUpdate = this.solo.matrixWorldAutoUpdate = false;
    this.solo.overrideMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, fog: false });
    this.maps = [14, 170, 1400].map(half => ({ half, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, DEEP), rt: null, at: new THREE.Vector3(), sun: new THREE.Vector3(), seen: null }));
  }
  /** Pixels across the pictures of the ground; 0 switches the shadows off. */
  resize(size) {
    if (size === this.size) return; this.size = size;
    this.maps.forEach((m, i) => {
      m.rt?.depthTexture.dispose(); m.rt?.dispose(); m.rt = AIR[`uShade${i}`].value = m.seen = null; if (!size) return; const px = i ? size : 1024, t = new THREE.DepthTexture(px, px, THREE.UnsignedIntType);
      t.minFilter = t.magFilter = THREE.LinearFilter; t.compareFunction = LOOK.defines.REVERSED ? THREE.GreaterEqualCompare : THREE.LessEqualCompare; m.rt = new THREE.WebGLRenderTarget(px, px, { depthTexture: t }); this.renderer.initRenderTarget(m.rt); AIR[`uShade${i}`].value = t;
    });
  }
  /** height: of the camera above the ground; things: what stands on the ground, each with its shape for the sun in userData.cast; stamp: changes when these change. */
  update(camera, height, plane, radius, things, stamp) {
    const sun = AIR.uSun.value; AIR.uShadeK.value = this.size ? THREE.MathUtils.smoothstep(sun.y, 0.015, 0.09) * this.strength : 0; if (!AIR.uShadeK.value) return;
    const R = this.renderer; let looked = false; this.maps[0].half = radius; this.maps[1].half = height < 110 ? 170 : height < 350 ? 420 : 900; this.maps[2].half = height < 350 ? 1400 : 2600; AIR.uShadeHalf.value.set(radius, this.maps[1].half, this.maps[2].half);
    this.maps.forEach((m, i) => {
      const at = this.spot.copy(plane.position); if (i) { camera.getWorldDirection(at); at.y = 0; at.normalize().multiplyScalar(m.half * 0.65).add(camera.position); at.y -= height; }      // on the ground, ahead of the camera
      const key = `${stamp} ${m.half}`; if (i && (looked || m.seen === key && m.sun.dot(sun) > 0.999995 && m.at.distanceTo(at) < m.half * 0.22)) return;      // never both big ones for the same picture
      if (i) looked = true; m.at.copy(at); m.sun.copy(sun); m.seen = key; const c = m.cam; c.left = c.bottom = -m.half; c.right = c.top = m.half; c.up.set(0, sun.y > 0.99 ? 0 : 1, sun.y > 0.99 ? 1 : 0);
      c.position.copy(at).addScaledVector(sun, DEEP / 2); c.lookAt(at); c.updateMatrix(); c.updateProjectionMatrix();
      if (i) { const e = c.matrix.elements, px = 2 * m.half / this.size; for (const k of [0, 4]) { const v = this.axis.set(e[k], e[k + 1], e[k + 2]), d = v.dot(c.position); c.position.addScaledVector(v, Math.round(d / px) * px - d); } }      // always the same grid, so that the edges do not crawl when it looks again
       c.updateMatrixWorld();
      AIR[`uShadeM${i}`].value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
      R.setRenderTarget(m.rt); if (i) { this.still.children = things.filter(o => o.visible && o.userData.cast).map(o => o.userData.cast); R.render(this.still, c); } else this.aircraft(plane, c);
    });
    R.setRenderTarget(null);
  }
  aircraft(plane, cam) {                                           // from the cockpit the hull is not drawn, but it still throws its shadow
    const parts = plane.userData.parts, back = []; const show = (o, v) => { if (o.visible !== v) { back.push([o, o.visible]); o.visible = v; } };
    parts.hull.forEach(o => show(o, true)); plane.traverse(o => { if (o.isMesh && (!o.castShadow || [o.material].flat()[0].transparent && [o.material].flat()[0].opacity < 0.7)) show(o, false); });
    plane.updateMatrixWorld(); this.solo.children = [plane]; this.renderer.render(this.solo, cam); this.solo.children = []; back.reverse().forEach(([o, v]) => { o.visible = v; });
  }
}

/** Lets the aircraft's materials, which three.js lights, ask for the shadow as well. */
export function shaded(root) {
  const sunlit = THREE.ShaderChunk.lights_fragment_begin.replace("getDirectionalLightInfo( directionalLight, directLight );", "getDirectionalLightInfo( directionalLight, directLight );\n#ifdef SHADE\ndirectLight.color *= lightAt(vWorld + inverseTransformDirection(nonPerturbedNormal, viewMatrix) * .07, .06);\n#endif");
  root.traverse(o => [o.material].flat().forEach(m => {
    if (!m?.isMeshStandardMaterial || m.userData.shaded) return; m.userData.shaded = true; Object.assign(m.defines ??= {}, LOOK.defines); const before = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.onBeforeCompile = function (sh, r) {
      before.call(this, sh, r); Object.assign(sh.uniforms, AIR);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWorld;").replace("#include <project_vertex>", "#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.)).xyz;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vWorld; uniform vec3 uSun;\n${LOOK.shade}`).replace("#include <lights_fragment_begin>", sunlit);
    };
    m.customProgramCacheKey = () => `${key}|shaded`;
  }));
}

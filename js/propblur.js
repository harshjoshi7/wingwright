/*
 * A turning propeller as a camera sees it. While the shutter is open each blade sweeps a wedge: dense at the root, where the blade is
 * wide for its circle, thin at the tip, soft on both edges, with clear air up to the next one; painted tips draw short arcs. A part of
 * it is spread over the whole circle, which is what the eye adds. The blades keep their twist, so the sun and the sky light them
 * as they light real ones: one side of the circle brightens and stays there while the blades go round. The side the pilot sees is
 * matt black. Lit by the lights of the page: the hangar, the test lab, the bench and the simulator draw every propeller with this file.
 * Axis: z, the front at +z. Each page brings its own three.js under the name 'three'.
 */
import * as THREE from 'three';

const PITCH = 0.24;                                                     // advance in a turn over 2 pi R (0.75 of the diameter): gives the twist
const WIDTH = (s) => (0.62 + 0.38 * Math.min(1, s / 0.45)) * (s > 0.7 ? 1 - 1.5 * (s - 0.7) ** 1.7 : 1);      // blade chord along the radius, 1 at the widest
/** Yellow tips. */
export const YELLOW = [[0.91, 0xf2b21e]];
const HEAD = `
  uniform float uSpace, uArc, uWide, uSpread, uHand, uDense; uniform vec3 uBack, uSky; uniform vec4 uBand[2]; varying vec2 vDisc;
  float pbR, pbBack, pbTip; vec3 pbInk; vec3 pbN;
  float pbWide(float s) { return uWide * (.62 + .38 * min(1., s / .45)) * (1. - 1.5 * pow(max(0., s - .7), 1.7)); }
`;
const COVER = `
  pbR = length(vDisc); if (pbR > 1.) discard;
  {
    vec2 u = vDisc / max(pbR, 1e-4); float t = ${PITCH} / max(pbR, .05), c = inversesqrt(1. + t * t);
    vec3 ax = normalize(normalMatrix * vec3(0., 0., 1.)), v = normalize(vViewPosition); pbN = normalize(normalMatrix * vec3(vec2(-u.y, u.x) * (t * c * uHand), c));
    float d = dot(pbN, v), face = abs(d) / max(abs(dot(ax, v)), .11); pbBack = step(d, 0.); if (d < 0.) pbN = -pbN;
    float wide = pbWide(pbR) / pbR, a = abs(mod(atan(vDisc.y, vDisc.x), uSpace) - .5 * uSpace), low = min(wide, uArc), high = max(wide, uArc);
    float blade = min(1., wide / uArc) * smoothstep(0., 1., clamp((.5 * (wide + uArc) - a) / (low + .3 * uArc), 0., 1.)), mean = wide / uSpace;
    pbTip = smoothstep(uBand[0].w - .006, uBand[0].w + .006, pbR); pbInk = mix(uBand[0].rgb, uBand[1].rgb, smoothstep(uBand[1].w - .006, uBand[1].w + .006, pbR));
    float cover = mix(blade, mean, uSpread) * uDense * (1. + 1.1 * max(pbTip, clamp((3.6 - 6.2832 / uSpace) / 1.6, 0., 1.) * smoothstep(.25, .8, pbR)));     // few blades: a little denser towards the tips than a camera has it, or a thin black blade would be lost in front of a wood
    // half of it on each of the two skins of the disc
    diffuseColor.a *= (1. - pow(1. - min(cover, .93), .5 * face)) * smoothstep(.07, .13, pbR) * (1. - smoothstep(.975, 1., pbR));
    diffuseColor.rgb = mix(mix(diffuseColor.rgb, uBack, pbBack), pbInk, pbTip);
  }
`;

/**
 * R: radius; blades: how many; bands: painted ends from the inside out, [share of R where it starts, colour], at most two; wide: widest chord over R; front, back: colours of the two sides; hand: 1 or -1, the way it turns.
 * Returns the disc; call its userData.run(d, seen, fast, spread) for every picture. d: turn since the last picture [rad], seen: 0 while the blades themselves are
 * shown, 1 when only the blur is left, fast: 0 at idle to 1 at cruise, spread: how much of it lies evenly on the circle.
 */
export function propBlur(R, { blades = 2, bands = YELLOW, wide = 0.15, front = 0x777c83, back = 0x141618, hand = 1 } = {}) {
  const K = 72, rings = [0.06, 0.15, 0.3, 0.5, 0.75, 1], pos = [], at = [], idx = [];
  for (const s of [-1, 1]) for (const r of rings) for (let k = 0; k < K; k++) { const a = 2 * Math.PI * k / K, x = r * Math.cos(a) * 1.002, y = r * Math.sin(a) * 1.002, t = PITCH / r; pos.push(R * x, R * y, s * R * 0.5 * wide * WIDTH(r) * t / Math.hypot(1, t)); at.push(x, y); }
  for (let s = 0; s < 2; s++) for (let q = 0; q < rings.length - 1; q++) for (let k = 0; k < K; k++) { const o = (s * rings.length + q) * K, a = o + k, b = o + (k + 1) % K; idx.push(a, b, a + K, b, b + K, a + K); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('disc', new THREE.Float32BufferAttribute(at, 2)); g.setIndex(idx); g.computeVertexNormals();
  const space = 2 * Math.PI / blades, u = { uSpace: { value: space }, uArc: { value: 0.34 * space }, uWide: { value: wide }, uSpread: { value: 0.25 }, uBand: { value: [0, 1].map((i) => { const [from, ink] = bands[i] || [9, 0], c = new THREE.Color(ink); return new THREE.Vector4(c.r, c.g, c.b, from); }) }, uHand: { value: hand }, uDense: { value: Math.max(1.3, 6 / blades) }, uSky: { value: new THREE.Color(0) }, uBack: { value: new THREE.Color(back) } };
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: front, roughness: 0.42, metalness: 0.15, transparent: true, side: THREE.DoubleSide, depthWrite: false })), mat = m.material;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u); sh.vertexShader = 'attribute vec2 disc; varying vec2 vDisc;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vDisc = disc;');
    sh.fragmentShader = 'uniform mat3 normalMatrix;\n' + HEAD + sh.fragmentShader.replace('#include <map_fragment>', COVER).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = pbN;').replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * uSky;\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'propeller';
  m.renderOrder = 3; m.userData.blur = true; m.visible = false; let turned = 0;
  m.userData.sky = u.uSky.value;                                        // light of the sky, where the page's own lamps leave it out
  m.userData.run = (d, seen, fast = 1, spread = 0.25) => {
    m.visible = seen > 0; mat.opacity = seen; u.uArc.value = space * (0.1 + 0.08 * Math.min(blades, 3) * fast); u.uSpread.value = spread;
    // pictures come too slowly for the true speed: the blades would seem to stand or to run backwards. At most a third of the way to the next one
    turned = (turned + Math.sign(d) * Math.min(Math.abs(d), 0.31 * space)) % (2 * Math.PI); m.rotation.z = turned; return turned;
  };
  return m;
}

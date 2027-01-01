// Optical finish for the live flight models. Positions use the simulator's
// body frame (metres, X forward, Y right, Z down), independent of GLB units.
import * as THREE from "three";
import { AIR } from "./sky.js";
import { NEAR } from "./terrain.js";

export const cabinPower = { value: 1 }, rime = { value: 0 };
const common = {
  wwPanel: cabinPower, wwIce: rime,
  wwAxes: { value: new THREE.Matrix3() }, wwOrigin: { value: new THREE.Vector3() },
  wwInside: { value: 0 }, wwSize: { value: 1 }, wwSeat: { value: new THREE.Vector3() },
  wwSun: AIR.uSun, wwLight: AIR.uSunCol, wwDay: AIR.uDay, wwStorm: AIR.uRain,
  wwAGL: { value: 0 }, wwLand: { value: null }, wwClouds: AIR.uCloudMap, wwLayer: AIR.uLayer,
  wwSky: AIR.uZen, wwHorizon: AIR.uHor, wwNoise: AIR.uNoise,
  uLampOn: AIR.uLampOn, uLampP: AIR.uLampP, uLampC: AIR.uLampC,
};
const discs = [];
export function updateFinish(plane, inside, terrain, height) {
  for (const d of discs) {                                                // half its colour taken out: thin grey metal would turn blue
    const c = d.userData.sky.copy(AIR.uZen.value).add(AIR.uHor.value), grey = .2126 * c.r + .7152 * c.g + .0722 * c.b;
    c.setRGB((c.r + grey) / 2, (c.g + grey) / 2, (c.b + grey) / 2).multiplyScalar(.45 * (.03 + .97 * AIR.uDay.value));
  }
  common.wwLand.value = terrain.uniforms.uNear.value;
  common.wwAGL.value = height;
  common.wwOrigin.value.copy(plane.position);
  plane.updateMatrix();
  common.wwAxes.value.setFromMatrix4(plane.matrix).transpose();
  common.wwInside.value = inside ? 1 : 0;
}

// Opaque livery textures only. Leave spinning propeller discs, tyre rubber,
// seats, animated indicators and transparent decals at their supplied finish.
const skins = {
  c172p: [0,1,2,4,5,11,18,19,20,21], a320: [0,3,4,5,6,7], f16: [2,18,19,20,21],
  p51d: [0,3,5,8,9,10,12], spitfire: [0,1,2,3,4,5,9,10,11,15,17,21,23],
  ask21: [1,2,5], dr400: [0,1,7], dhc6: [0,4,5,6,7,9,11,23,24,25], cub: [0,1,2,3,7,9],
};

const header = `
varying vec3 wwBody;
uniform mat3 wwAxes;
uniform float wwSize, wwInside, wwDay, wwStorm;
uniform vec3 wwSun, wwLight, wwSky, wwHorizon, wwSeat;
uniform sampler2D wwNoise, wwLand, wwClouds;
uniform float wwAGL, wwPanel, wwIce;
uniform vec3 wwOrigin, wwLayer, uLampP[4], uLampC[4];
uniform float uLampOn;
`;
const coating = `
  vec3 wn = inverseTransformDirection(normal, viewMatrix);
  vec3 viewOut = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
  vec3 ray = reflect(-viewOut, wn);
  float grazing = pow(1. - clamp(dot(wn, viewOut), 0., 1.), 4.);
  vec3 upper = mix(wwHorizon, wwSky, smoothstep(.0, .68, ray.y));
  vec3 earth = vec3(.125, .137, .105) * (.017 + wwDay);
  // Approximate the reflected scene with the same moving cloud field and
  // orthoimage already in memory. Keep reflections broad on painted surfaces.
  vec2 groundHit = wwOrigin.xz + ray.xz * max(wwAGL, 1.) / max(-ray.y, .08);
  vec2 uv = groundHit / ${2 * NEAR}. + .5;
  float reach = max(abs(uv.x - .5),abs(uv.y - .5));
  float blur = 1.7 + 6. * roughnessFactor;
  vec3 ground = textureLod(wwLand, uv, blur).rgb * (.022 + .98 * wwDay);
  earth = mix(earth, ground, .82 * (1. - smoothstep(.37,.49,reach)));
  float gap = wwLayer.y - wwOrigin.y;
  vec2 clouds = (wwOrigin.xz - wwLayer.xz + ray.xz * gap / max(.055,ray.y)) / 80000. + .5;
  float cover = textureLod(wwClouds, clouds, 0.).r * smoothstep(0.,240.,gap) * smoothstep(.0,.15,ray.y);
  upper = mix(upper, wwLight * (.021 + wwDay), .78 * cover);
  vec3 sky = mix(earth, upper, smoothstep(-.09, .052, ray.y));
  float sunSpot = max(dot(ray, wwSun), 0.);
  sky = mix(sky, vec3(.27,.31,.36) * (.025 + wwDay), wwStorm * .80);
  float sunUp = smoothstep(.01,.15,wwSun.y) * (1. - wwStorm);
  #ifdef SHADE
    sunUp *= lightAt(vWorld + wn * .06, .045);
  #endif
  #ifdef WW_PANE
    // Glass with a dark flight deck behind it: mostly dark, the sky in it, more of it at a flat angle.
    outgoingLight = mix(outgoingLight, mix(vec3(dot(sky, vec3(.25,.65,.1))), sky, .4), .17 + .6 * grazing) + wwLight * sunUp * (2. * pow(sunSpot, 310.) + .12 * pow(sunSpot, 25.));
  #elif defined(WW_GLASS)
    // Use the existing partially transparent canopy. Visibility through the
    // windscreen takes precedence over the outside specular highlight.
    float exterior = 1. - wwInside;
    vec3 glint = wwLight * sunUp * (3. * pow(sunSpot, 310.) + .25 * pow(sunSpot, 25.));
    outgoingLight = mix(outgoingLight, sky * 1.35 + glint, (.65 + .33 * grazing) * exterior);
    diffuseColor.a = mix(diffuseColor.a, .78, (.18 + .7 * grazing) * exterior);
  #else
    vec3 localN = abs(wwAxes * wn);
    vec3 p = wwBody / wwSize;
    float joint = 0., heads = 0., dim = 0.;
    #ifdef WW_SHEET
      // Flush lap joints cross the span. The narrower rows of fasteners
      // disappear as soon as the eye can no longer resolve the spacing.
      vec2 q = vec2(p.x + .14, abs(p.y) + .035);
      if (localN.z < .54) q.y = p.z + .06;
      vec2 spacing = vec2(.79, 1.14);
      vec2 d = abs(fract(q / spacing + .5) - .5) * spacing;
      vec2 pix = max(fwidth(q), vec2(.0008));
      vec2 cut = 1. - smoothstep(vec2(0.), pix + .0035, d);
      cut *= min(vec2(1.), .007 / pix) * (1. - smoothstep(.038,.125,pix));
      joint = max(cut.x, cut.y);
      vec2 rivets = fract(q.yx / .086) - .5;
      vec2 row = d - .014;
      float rr = sqrt(min(row.x * row.x + .007396 * rivets.x * rivets.x,
                          row.y * row.y + .007396 * rivets.y * rivets.y));
      heads = (1. - smoothstep(.0005, .006, rr)) * (1. - smoothstep(.006, .018, max(pix.x, pix.y)));
      float stress = sin(q.x * 7.9534) * sin(q.y * 5.5116);
      dim = stress * .041;
    #endif
    float grain = texture2D(wwNoise, (p.xy + p.z * vec2(.61,.87)) * .63).g - .5;
    // Rime on forward-facing painted edges follows the simulated ice load.
    if (wwIce > .001) {
      float facingFlow = (wwAxes * wn).x;
      float frost = smoothstep(.62-.5*wwIce,.94, facingFlow+.36*grain);
      outgoingLight = mix(outgoingLight,vec3(.74,.85,.91)*(.07+.95*wwDay)*(.94+.28*grain),frost*wwIce);
    }
    float sheen = clamp((1. - roughnessFactor) * 1.18, .12, .82);
    #ifdef WW_ART
      float fresnel = (.022 + .12 * grazing) * sheen;      // designs from the hangar: the material reflects the sky already, so black stays black
    #else
      float fresnel = (.085 + .68 * grazing) * sheen;
    #endif
    float ao = mix(.73, 1., smoothstep(-.36,.6,wn.y));
    vec3 bounce = (wwSky * .09 + wwHorizon * .095) * (.34 + .66 * wwDay);
    outgoingLight += diffuseColor.rgb * bounce * ao;
    outgoingLight = mix(outgoingLight, sky * vec3(.88,.94,1.), fresnel);
    outgoingLight += wwLight * sunUp * pow(sunSpot, 140.) * sheen * (.39 + .85 * grazing);
    // the aircraft's own lamps on its skin (lights.js)
    if (uLampOn > 0.) for (int i = 0; i < 4; i++) {
      vec3 to = wwAxes * (uLampP[i] - wwOrigin) - wwBody; float q = dot(to, to);
      outgoingLight += (diffuseColor.rgb + .04) * uLampC[i] * (.12 + .88 * max(dot(wwAxes * wn, to) / sqrt(q + 1e-5), 0.)) * .09 / (.02 + q);
    }
    outgoingLight *= clamp(1. + dim + grain * .071 - .60 * joint - .52 * heads, .32, 1.16);
  #endif
`;

const panel = `
  // Directional skylight over the coaming, with a dimmer footwell. At night
  // two broad pools of warm light illuminate the printed legends and controls.
  vec3 delta = wwBody - wwSeat;
  vec3 wn = inverseTransformDirection(normal, viewMatrix);
  vec3 bn = wwAxes * wn;
  vec3 toEye = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
  float facing = clamp(dot(toEye, wn), 0., 1.);
  float rim = pow(1. - facing, 3.);
  float daylight = smoothstep(.025,.76,wwDay);
  float height = 1. - smoothstep(.23, .86, delta.z);
  float light = (.24 + .76 * height) * (.84 - .16 * bn.z);
  vec2 a = (delta.yz - vec2(.0,.31)) * vec2(2.95,4.25);
  vec2 b = (delta.yz - vec2(.44,.34)) * vec2(3.35,4.45);
  float pool = max(exp(-dot(a,a)), exp(-dot(b,b))) * smoothstep(.04,.4,delta.x);
  vec3 warm = vec3(1., .52, .215);
  vec3 cool = mix(vec3(.72,.84,1.), vec3(.90,.96,1.), smoothstep(.18,.8,wwSun.y));
  vec3 albedo = diffuseColor.rgb;
  float ink = smoothstep(.06,.41,max(max(albedo.r,albedo.g),albedo.b));
  vec3 labels = totalEmissiveRadiance * mix(vec3(1.68,1.37,.9), vec3(1.12), daylight);
  outgoingLight -= totalEmissiveRadiance;
  outgoingLight += wwPanel * labels * mix(.105 + 1.03 * ink, 1.04, daylight);
  vec3 fill = cool * (.008 + .125 * sqrt(albedo)) * light * (1. - .35 * wwStorm);
  vec3 flood = warm * (.004 + .013 * pool + .19 * sqrt(albedo) * pool);
  outgoingLight += mix(flood * wwPanel, fill, daylight) * (.60 + .4 * facing);
  outgoingLight += (.035 + .08 * rim) * (1. - roughnessFactor) * mix(warm * (.09 + .56 * pool), cool, daylight);
  #ifdef WW_LENS
    outgoingLight += mix(warm, cool, daylight) * (.024 + .14 * rim) * (.35 + .65 * height);
  #endif
`;

function coat(m, role, sheet = false) {
  if (!m?.isMeshStandardMaterial || m.userData.screen || m.userData.wwFinish) return;
  m.userData.wwFinish = role;
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  if (m.map && !m.map.isCanvasTexture && m.map.anisotropy < 4) {
    m.map.anisotropy = 4; m.map.needsUpdate = true;
  }
  if (role === "paint") m.roughness = THREE.MathUtils.clamp(m.roughness * .59, .27, .54);
  if (role === "glass") m.roughness = .16;
  const cockpit = role === "panel" || role === "lens";
  const art = !!m.userData.paint, mode = (sheet ? "#define WW_SHEET\n" : "") + (art ? "#define WW_ART\n" : "") + (role === "glass" ? "#define WW_GLASS\n" : role === "pane" ? "#define WW_PANE\n" : role === "lens" ? "#define WW_LENS\n" : "");
  m.onBeforeCompile = function(sh, renderer) {
    before.call(this, sh, renderer);
    Object.assign(sh.uniforms, common);
    sh.vertexShader = "uniform mat3 wwAxes; uniform vec3 wwOrigin; varying vec3 wwBody;\n" + sh.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      wwBody = wwAxes * (mat3(modelMatrix) * transformed + (modelMatrix[3].xyz - wwOrigin));`);
    sh.fragmentShader = mode + header + sh.fragmentShader.replace("#include <opaque_fragment>",
      (cockpit ? panel : coating) + "\n#include <opaque_fragment>");
  };
  m.customProgramCacheKey = () => key + "|finish-" + role + (sheet ? "-sheet" : "") + (art ? "-art" : "");
  m.needsUpdate = true;
}

export function finishAircraft(plane, id, span) {
  common.wwSeat.value.set(...plane.userData.parts.eye);
  common.wwSize.value = THREE.MathUtils.clamp(span / 11, .85, 1.65);
  plane.traverse(o => {
    if (o.userData.blur) discs.push(o);
    if (!o.isMesh || o.userData.blur) return;
    for (const m of [o.material].flat()) {
      if (!m?.isMeshStandardMaterial) continue;
      if (m.userData.pane) { coat(m, "pane"); continue; }
      if (m.transparent) {
        if (!m.map && m.opacity > .06 && m.opacity < .71) coat(m, "glass");
        continue;
      }
      const painted = skins[id] ? skins[id].includes(Number(m.name.slice(1)))
        : id === "c101" ? /lacquer|alloy|Vermilion|Aluminium|Amarillo|Titanium/i.test(m.name)
        : m.roughness < .65 && m.color.getHex() !== 0x222428;
      if (painted) coat(m, "paint", !["ask21","dr400","cub","c101"].includes(id));
    }
  });
}

export function finishCabin(group) {
  group.traverse(o => {
    if (o.isMesh) for (const m of [o.material].flat()) coat(m, m.transparent ? "lens" : "panel");
  });
}

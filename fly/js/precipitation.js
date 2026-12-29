// View effects only. Use the wind in NED coordinates and the actual camera
// displacement so a fixed tower and an aircraft see different relative rain.
import * as THREE from "three";
import { AIR } from "./sky.js";

const span = 34, count = 9200;
export class Precipitation {
  constructor(scene) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
    g.setIndex([0,1,2,0,2,3]);
    // Keep this separate from the simulator's turbulence generator.
    let seed = 1337;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    g.setAttribute("drop", new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, random), 4));
    this.flow = new THREE.Vector3();
    this.speed = new THREE.Vector3();
    this.prev = new THREE.Vector3();
    this.travel = new THREE.Vector3();
    this.motion = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uFlow: { value: this.flow }, uSpeed: { value: this.speed }, uRain: AIR.uRain, uDay: AIR.uDay },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 drop;
        uniform vec3 uFlow, uSpeed;
        varying float fade;
        varying vec2 coord;
        void main() {
          vec3 rel = (fract(drop.xyz + uFlow) - .5) * ${span.toFixed(1)};
          vec3 eye = mat3(viewMatrix) * rel;
          vec3 vel = mat3(viewMatrix) * uSpeed;
          float distanceToEye = length(eye);
          fade = smoothstep(1.25, 3., distanceToEye) * (1. - smoothstep(10.,16.9,distanceToEye)) * (.32 + .68 * drop.w);
          // A short exposure produces shorter streaks looking down the flight path.
          vec2 axis = vel.xy - eye.xy * vel.z / min(-.3, eye.z);
          vec2 perp = normalize(vec2(-axis.y,axis.x) + vec2(.0001,0.));
          eye.xy += perp * (.004 + .00076 * distanceToEye) * position.x;
          eye += vel * position.y * (.005 + .005 * drop.w);
          coord = position.xy;
          gl_Position = projectionMatrix * vec4(eye, 1.);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `
        #include <logdepthbuf_pars_fragment>
        varying float fade;
        varying vec2 coord;
        uniform float uDay, uRain;
        void main() {
          #include <logdepthbuf_fragment>
          float a = fade * (1. - abs(coord.x)) * (1. - coord.y * coord.y);
          gl_FragColor = vec4(mix(vec3(.21,.28,.39), vec3(.83,.9,.98), uDay), a * (.23 + .42 * uRain));
          #include <colorspace_fragment>
        }`
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = "Wind-driven rain";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 80;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(dt, camera, wind, quality, reduced) {
    const rain = AIR.uRain.value;
    const here = camera.position;
    const moved = this.travel.subVectors(here, this.prev);
    this.prev.copy(here);
    this.mesh.visible = rain > .01 && !reduced;
    if (!this.mesh.visible) return;
    this.mesh.geometry.instanceCount = Math.ceil((quality.small ? 2700 : quality.detail ? count : 6200) * rain);
    if (dt <= 0) return;
    // Ignore teleports on camera cuts. The particles wrap before reaching the edge.
    if (moved.length() > dt * 410 + 1) moved.set(0, 0, 0);
    this.speed.set(wind[1], -7.8, -wind[0]).addScaledVector(moved, -1 / dt);
    this.flow.addScaledVector(this.speed, dt / span);
    for (const k of ["x","y","z"]) this.flow[k] -= Math.floor(this.flow[k]);
    this.speed.clampLength(0, 125);
  }
}

// Damped pilot head movement under load and as the wheels roll. Never change
// the physical attitude or move the viewpoint out of the seat.
export class Seat {
  reset() { this.sink = this.rate = this.time = 0; }
  constructor() { this.reset(); }
  update(dt, camera, load, rollSpeed, warning, turbulence) {
    const target = THREE.MathUtils.clamp((load - 1) * .022, -.032, .045);
    const omega = 13, decay = Math.exp(-omega * dt);
    const x = this.sink - target, c = this.rate + omega * x;
    this.sink = target + (x + c * dt) * decay;
    this.rate = (this.rate - omega * c * dt) * decay;
    this.time += dt;
    const buzz = Math.min(1, rollSpeed / 28) * .0035 + (warning ? .004 : 0) + turbulence * .0009;
    const jolt = buzz * (.65 * Math.sin(this.time * 53) + .35 * Math.sin(this.time * 79));
    camera.translateY(-this.sink + jolt);
    camera.rotateX(-.09 * this.sink + .32 * jolt);
  }
}

/*
 * Smoke tunnel: streamlines past the wing from its own lifting-line solution.
 * The span loading at the chosen angle of attack gives the strength of a horseshoe vortex for each strip
 * (Kutta-Joukowski: Gamma = V c c_l / 2, trailing vortices straight back); the Biot-Savart law gives the
 * velocity they induce; the smoke follows that velocity. The fuselage and tail do not bend the smoke, and the
 * ragged smoke behind a stalled part of the wing is drawn for illustration, not computed.
 */
import * as THREE from 'three';

const STRIPS = 28, CORE = 0.3;

/** Vortex sheet of a design at angle of attack alpha (rad, root chord line). V = 1. */
export function sheet(ac, res, alpha) {
  const g = res.model.geom, llt = res.model.llt, b2 = ac.span / 2, out = [];
  const chord = (e) => g.cr * (1 - (1 - ac.taper) * e);
  const edge = []; for (let i = 0; i <= STRIPS; i++) edge.push(-b2 * Math.cos(Math.PI * i / STRIPS));
  let prev = 0; const bound = [];
  for (let i = 0; i < STRIPS; i++) {
    const y = (edge[i] + edge[i + 1]) / 2, e = Math.min(0.995, Math.abs(y) / b2);
    const cl = llt.sectionCl(alpha, e), over = cl / ac.clmax, G = 0.5 * chord(e) * Math.min(cl, ac.clmax);
    bound.push({ a: edge[i], b: edge[i + 1], G, over });
    out.push({ y: edge[i], G: G - prev }); prev = G;
  }
  out.push({ y: edge[STRIPS], G: -prev });
  return { trail: out, bound, b2, stalled: (e) => llt.sectionCl(alpha, Math.min(0.995, e)) > ac.clmax, CL: llt.CL(alpha) };
}

/** Induced velocity at (x, h, s): spanwise, height above and distance behind the quarter-chord line. */
export function induced(sh, x, h, s) {
  let u = 0, w = 0, v = 0; const c2 = CORE * CORE, k = 1 / (4 * Math.PI);
  for (const t of sh.trail) {        // semi-infinite trailing vortex from s = 0 to infinity
    const dx = x - t.y, r2 = dx * dx + h * h + c2, q = k * t.G * (1 + s / Math.sqrt(r2 + s * s)) / r2;
    v += q * h; w -= q * dx;         // v spanwise (+x), w up: down between the tips, up outside
  }
  for (const b of sh.bound) {        // bound vortex segment along x
    const r2 = h * h + s * s + c2, da = x - b.a, db = x - b.b;
    const q = k * b.G * (da / Math.sqrt(da * da + r2) - db / Math.sqrt(db * db + r2)) / r2;
    u += q * h; w -= q * s;          // u aft (+z), faster above the wing
  }
  return { u, v, w };
}

export function createSmoke(view) {
  let grp = null; const uni = { t: { value: 0 } };
  const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: uni,
    vertexShader: 'attribute vec3 tint; attribute float along; varying vec3 c; varying float s; void main(){ c = tint; s = along; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform float t; varying vec3 c; varying float s; void main(){ float p = fract(s * .32 - t); float a = .34 + .6 * smoothstep(0., .5, p) * (1. - smoothstep(.72, 1., p)); a *= smoothstep(-6.5, -4.5, s) * (1. - smoothstep(13., 17., s)); gl_FragColor = vec4(c, a);\n#include <colorspace_fragment>\n}' });
  function clear() { if (grp) { view.scene.remove(grp); grp.traverse((o) => o.geometry && o.geometry.dispose()); grp = null; } }
  function draw(ac, res, alpha) {
    clear(); grp = new THREE.Group();
    const sh = sheet(ac, res, alpha), craft = view.craft, cg = view.cg, dih = (ac.dihedralDeg || 0) * Math.PI / 180, inc = alpha - ac.incidenceDeg * Math.PI / 180;
    // quarter-chord line with the fuselage pitched up by inc about the centre of gravity
    const dy = craft.Lo.wingY - cg.y, dz = ac.xWing - cg.z, wy = cg.y + dy * Math.cos(inc) - dz * Math.sin(inc), wz = cg.z + dy * Math.sin(inc) + dz * Math.cos(inc);
    const calm = new THREE.Color(0xffffff), low = new THREE.Color(0xdfeef2), bad = new THREE.Color(0xe2402a), b2 = sh.b2, seeds = [];
    const fr = [0.18, 0.28, 0.38, 0.48, 0.58, 0.68, 0.78, 0.86, 0.93, 0.98, 1.03, 1.1];
    [-1, 1].forEach((sd) => fr.forEach((f) => { seeds.push([sd * f * b2, 0.16, calm]); seeds.push([sd * f * b2, -0.3, low]); }));
    seeds.forEach(([x0, h0, tint], n) => {
      let x = x0, s = -6.5, h = h0; const pts = [], along = [], cols = [], e = Math.abs(x0) / b2, st = e < 1 && sh.stalled(e) && h0 > 0;
      // start the line lower or higher so that it meets the wing at the height asked for
      for (let k = 0; k < 2; k++) { let hh = h, xx = x0; for (let z = -6.5; z < -0.3; z += 0.5) { const q = induced(sh, xx, hh, z); hh += 0.5 * q.w / (1 + q.u); } h += h0 - hh; }
      for (let i = 0; i < 120; i++) {
        const near = Math.abs(s) < 1.6, ds = near ? 0.1 : 0.24, q = induced(sh, x, h, s), xm = x + ds / 2 * q.v / (1 + q.u), hm = h + ds / 2 * q.w / (1 + q.u), m = induced(sh, xm, hm, s + ds / 2);
        x += ds * m.v / (1 + m.u); h += ds * m.w / (1 + m.u); s += ds;
        let jx = 0, jh = 0; if (st && s > 0.1) { const a = Math.min(0.6, (s - 0.1) * 0.22); jx = a * 0.6 * Math.sin(s * 1.9 + n * 1.7); jh = a * (0.7 + 0.5 * Math.sin(s * 1.6 + n * 2.3)); }
        pts.push(new THREE.Vector3(x + jx, wy + Math.abs(x) * Math.tan(dih) + h + jh, wz + s)); along.push(st && s > 0 ? s * 1.9 : s); cols.push(st && s > -0.2 ? bad : tint);
      }
      const seg = pts.length - 1, geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, 0.021, 5), P = geo.attributes.position.count, A = new Float32Array(P), T = new Float32Array(3 * P);
      for (let i = 0; i < P; i++) { const f = Math.floor(i / 6) / seg, u = Math.min(seg, Math.round(f * seg)); A[i] = along[u]; cols[u].toArray(T, 3 * i); }
      geo.setAttribute('along', new THREE.BufferAttribute(A, 1)); geo.setAttribute('tint', new THREE.BufferAttribute(T, 3)); grp.add(new THREE.Mesh(geo, material));
    });
    view.scene.add(grp);
    let n = 0; for (let k = 0; k < 100; k++) if (sh.stalled((k + 0.5) / 100)) n++;
    return { CL: sh.CL, stalled: n / 100, theta: inc };
  }
  return { draw, clear, tick(ms) { uni.t.value = ms * 0.0011 % 1; }, get on() { return !!grp; } };
}

/*
 * A propeller that turns too fast to see. What the eye sees is the space the blades sweep: dark where they are for longest, with a
 * paler glint behind each blade and a ring where the painted tips run. It has the depth of the blades, so it does not vanish from
 * the side. The hangar, the test lab, the bench and the simulator draw every propeller with this file.
 * Axis: z. Each page brings its own three.js under the name 'three'.
 */
import * as THREE from 'three';

const pictures = new Map();
function picture(blades, tips) {
  const key = `${blades}|${tips}`; if (pictures.has(key)) return pictures.get(key);
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), d = g.createImageData(N, N), soft = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N * 2 - 1, v = (j + 0.5) / N * 2 - 1, r = Math.hypot(u, v); if (r >= 1) continue;
    const a = ((Math.atan2(v, u) / (2 * Math.PI) * blades) % 1 + 1) % 1, k = 4 * (j * N + i);      // 0 at a blade, rising the way it has come from
    const smear = Math.exp(-a * 3.4) * soft(0, 0.05, a) + Math.exp(-(1 - a) * 30), glint = Math.exp(-(((a - 0.1) / 0.075) ** 2)) * soft(0.15, 0.4, r) * soft(1, 0.8, r), tip = tips ? soft(0.9, 0.925, r) : 0;
    const dark = [40, 43, 48], pale = [196, 202, 208], ring = [236, 186, 52]; for (let q = 0; q < 3; q++) d.data[k + q] = (dark[q] + (pale[q] - dark[q]) * 0.75 * glint) * (1 - tip) + ring[q] * tip;
    const chord = 0.62 + 0.38 * soft(1, 0.25, r); d.data[k + 3] = 255 * soft(1, 0.965, r) * soft(0.08, 0.16, r) * Math.min(0.9, chord * (0.13 + 0.62 * smear) * (1 - 0.25 * tip));
  }
  g.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; pictures.set(key, t); return t;
}

/** R: radius; blades: how many; tips: painted ones; deep: depth of the blades at the hub [m]. The mesh is seen from both sides. */
export function propBlur(R, { blades = 2, tips = true, deep = 0.12 } = {}) {
  const K = 64, rings = [[0.06, 0.5], [0.3, 0.42], [0.7, 0.24], [1, 0.1]], pos = [], uv = [], idx = [];
  for (const s of [-1, 1]) for (const [r, z] of rings) for (let k = 0; k < K; k++) { const a = 2 * Math.PI * k / K, x = r * Math.cos(a), y = r * Math.sin(a); pos.push(R * x, R * y, s * z * deep); uv.push((x + 1) / 2, (y + 1) / 2); }
  for (let s = 0; s < 2; s++) for (let q = 0; q < rings.length - 1; q++) for (let k = 0; k < K; k++) { const o = (s * rings.length + q) * K, a = o + k, b = o + (k + 1) % K; idx.push(a, b, a + K, b, b + K, a + K); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: picture(blades, tips), transparent: true, side: THREE.DoubleSide, depthWrite: false })); m.renderOrder = 3; m.userData.blur = true; m.visible = false; return m;
}

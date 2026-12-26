/*
 * Contour pictures for the test lab: one colour scale, its key, contour lines on a flat grid and coloured surfaces in 3D.
 * Blue is below the value of the outside air, red above it, light grey in between; each side has its own length.
 * Sizes that start at nothing, such as a stress, use one ramp from pale to dark red instead.
 */
import * as THREE from 'three';

const STOPS = [[13, 67, 119], [47, 127, 192], [143, 191, 228], [228, 230, 222], [240, 164, 143], [216, 73, 46], [140, 28, 14]];
/** Colour for t from -1 (lowest) over 0 (outside air) to 1 (highest). */
export function tone(t) { const s = (Math.max(-1, Math.min(1, t)) + 1) * 3, i = Math.min(5, Math.floor(s)), f = s - i, a = STOPS[i], b = STOPS[i + 1]; return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])]; }

const HEAT = [[246, 242, 214], [240, 207, 106], [229, 138, 52], [195, 58, 31], [109, 15, 10]];
/** Colour for t from 0 (nothing) to 1 (most). */
export function heat(t) { const s = Math.max(0, Math.min(1, t)) * 4, i = Math.min(3, Math.floor(s)), f = s - i, a = HEAT[i], b = HEAT[i + 1]; return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])]; }

/** Scale from nothing to hi with about n steps. pin: { v, text } marks a value on the key. */
export function rise(F, hi, n, pin) { const s = F.step(0, Math.max(hi, 1e-6), n || 12), top = Math.max(1, Math.ceil(hi / s - 1e-6)) * s; return { lo: 0, hi: top, free: 0, step: s, ink: heat, pin: pin && pin.v < top ? pin : { v: -1 }, t: (v) => v / top, band(v) { return this.t((Math.floor(v / s) + 0.5) * s); } }; }

/** Scale for values from lo to hi around the outside air: rounded ends, steps, and t(v) from -1 to 1. The steps count from the outside air, so that they stay few even where lo and hi lie close together far from it. */
export function scaleOf(F, lo, free, hi, n) {
  const s = F.step(Math.min(lo, free), Math.max(hi, free, lo + 1e-6), n || 14), a = Math.min(free - s, Math.floor(lo / s) * s), b = Math.max(free + s, Math.ceil(hi / s) * s);
  return { lo: a, hi: b, free, step: s, t: (v) => (v < free ? (v - free) / (free - a) : (v - free) / (b - free)), band(v) { const w = (Math.floor(v / s) + 0.5) * s; return this.t(w); } };
}

/** The key: a banded bar with values and what the middle means. nf: number format. */
export function key(sc, show, nf) {
  const stops = [], n = Math.round((sc.hi - sc.lo) / sc.step), css = (c) => `rgb(${c.map(Math.round).join(',')})`; for (let i = 0; i < n; i++) { const c = css((sc.ink || tone)(sc.t(sc.lo + (i + 0.5) * sc.step))); stops.push(`${c} ${(100 * i / n).toFixed(2)}% ${(100 * (i + 1) / n).toFixed(2)}%`); }
  const d = sc.step < 0.1 ? 2 : sc.step < 1 ? 1 : 0, at = (v) => 100 * (v - sc.lo) / (sc.hi - sc.lo), from = sc.pin ? sc.pin.v : sc.free, mid = at(from), say = (v, k) => `${nf(v, k)}${show.unit ? ` ${show.unit}` : ''}`, one = (v, x, cls) => `<span class="${cls || ''}" style="left:${x.toFixed(1)}%">${say(v, cls ? d : show.d)}</span>`;
  const room = (v) => Math.max(14, 1.9 * (say(v, d).length + say(from, show.d).length / 2 + 1));   // per cent of the bar that an end value and half the middle one need
  return `<div class="ck-head"><b>${show.name}${show.unit ? `, ${show.unit}` : ''}</b></div><div class="ck-bar" style="background:linear-gradient(90deg,${stops.join(',')})">${mid < 0 ? '' : `<i style="left:${mid.toFixed(1)}%"></i>`}</div><div class="ck-num">${one(sc.lo, 0, 'first')}${mid > room(sc.lo) && mid < 100 - room(sc.hi) ? one(from, mid) : ''}${one(sc.hi, 100, 'last')}</div><div class="ck-num ck-word"><span class="first" style="left:0">${show.low}</span>${mid > 22 && mid < 78 ? `<span style="left:${mid.toFixed(1)}%">${sc.pin ? sc.pin.text : show.mid || 'outside air'}</span>` : ''}<span class="last" style="left:100%">${show.high}</span></div>`;
}

/** Contour lines of a grid (nx by ny values, NaN = nothing there) at every step of the scale: calls line(x1, y1, x2, y2) in grid units. */
export function isolines(v, nx, ny, sc, line) {
  const px = [0, 0, 0, 0], py = [0, 0, 0, 0];
  for (let r = 0; r < ny - 1; r++) for (let c = 0; c < nx - 1; c++) {
    const q = r * nx + c, a = v[q], b = v[q + 1], d = v[q + nx + 1], e = v[q + nx]; if (!(a + b + d + e === a + b + d + e)) continue;
    const lo = Math.min(a, b, d, e), hi = Math.max(a, b, d, e), n0 = Math.ceil(lo / sc.step), n1 = Math.min(n0 + 12, Math.floor(hi / sc.step));
    for (let n = n0; n <= n1; n++) {
      const L = n * sc.step; if (L < sc.lo || L > sc.hi) continue; let k = 0;
      if ((a < L) !== (b < L)) { px[k] = c + (L - a) / (b - a); py[k++] = r; } if ((b < L) !== (d < L)) { px[k] = c + 1; py[k++] = r + (L - b) / (d - b); }
      if ((e < L) !== (d < L)) { px[k] = c + (L - e) / (d - e); py[k++] = r + 1; } if ((a < L) !== (e < L)) { px[k] = c; py[k++] = r + (L - a) / (e - a); }
      if (k >= 2) line(px[0], py[0], px[1], py[1]); if (k === 4) line(px[2], py[2], px[3], py[3]);
    }
  }
}

/** Paints a grid of values into an RGBA image of w by h pixels, banded, smooth between the grid points. */
export function paint(img, v, nx, ny, sc) {
  const { width: w, height: h, data } = img, n = Math.round((sc.hi - sc.lo) / sc.step), lut = new Uint8Array(3 * n); for (let i = 0; i < n; i++) { const c = tone(sc.t(sc.lo + (i + 0.5) * sc.step)); lut.set(c, 3 * i); }
  for (let y = 0, o = 0; y < h; y++) {
    const gy = Math.min(ny - 1.001, y * (ny - 1) / (h - 1)), r = Math.floor(gy), t = gy - r, q = r * nx;
    for (let x = 0; x < w; x++, o += 4) {
      const gx = Math.min(nx - 1.001, x * (nx - 1) / (w - 1)), c = Math.floor(gx), s = gx - c, a = v[q + c], b = v[q + c + 1], d = v[q + nx + c], e = v[q + nx + c + 1]; let z = (1 - t) * ((1 - s) * a + s * b) + t * ((1 - s) * d + s * e);
      if (z !== z) { const p = t < 0.5 ? (s < 0.5 ? a : b) : (s < 0.5 ? d : e); z = p === p ? p : a === a ? a : b === b ? b : d === d ? d : e; if (z !== z) { data[o + 3] = 0; continue; } }
      const i = 3 * Math.max(0, Math.min(n - 1, Math.floor((z - sc.lo) / sc.step))); data[o] = lut[i]; data[o + 1] = lut[i + 1]; data[o + 2] = lut[i + 2]; data[o + 3] = 255;
    }
  }
}

const strip = (f) => { const px = new Uint8Array(4 * 256); for (let i = 0; i < 256; i++) { px.set(f(i / 127.5 - 1), 4 * i); px[4 * i + 3] = 255; } const tex = new THREE.DataTexture(px, 256, 1); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true; return tex; };
/** Value of a corner that shows its own colour (attribute `base`, sRGB from 0 to 1) in place of a contour. */
export const PLAIN = -1e9;
/**
 * Material that colours a mesh by its attribute `val`, in the bands of a scale, with a thin line between them.
 * loose: for a mesh of separate four-cornered panels without normals. There `val` holds the values of all four corners and
 * `spot` the place in the panel (0 to 1 along and across), so that lines run smoothly through it. PLAIN panels keep their colour.
 * glass: for a cut through the air. Where the air is hardly disturbed the sheet lets the aircraft behind it show through.
 */
export function material(sc, loose, glass) {
  const tex = strip(tone), warm = loose ? strip(heat) : null;
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: !!glass, depthWrite: !glass, polygonOffset: true, polygonOffsetFactor: loose ? 1 : -2, polygonOffsetUnits: loose ? 1 : -8, uniforms: { tex: { value: tex }, lo: { value: 0 }, hi: { value: 1 }, free: { value: 0 }, step: { value: 1 }, fade: { value: 1 } },
    vertexShader: loose ? 'attribute vec4 val; attribute vec2 spot; attribute vec3 base; varying vec4 four; varying vec2 s; varying vec3 n, own; void main() { four = val; s = spot; own = base; vec4 p = modelViewMatrix * vec4(position, 1.0); n = p.xyz; gl_Position = projectionMatrix * p; }' : 'attribute float val; varying float v; varying vec3 n; void main() { v = val; n = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tex; uniform float lo, hi, free, step, fade; varying vec3 n; ${loose ? 'varying vec4 four; varying vec2 s; varying vec3 own;' : 'varying float v;'}
      void main() { ${loose ? 'float v = mix(mix(four.x, four.y, s.x), mix(four.w, four.z, s.x), s.y);' : ''} float q = v / step, w = fwidth(q), band = (floor(q) + 0.5) * step; band = mix(band, v, smoothstep(0.35, 0.9, w)); float t = band < free ? (band - free) / (free - lo) : (band - free) / (hi - free);
        vec3 c = texture2D(tex, vec2(clamp(t, -1.0, 1.0) * 0.498 + 0.5, 0.5)).rgb; float f = abs(fract(q - 0.5) - 0.5) / max(w, 1e-5); c *= 1.0 - 0.34 * (1.0 - smoothstep(0.35, 1.15, f)) * (1.0 - smoothstep(0.35, 0.8, w));
        ${loose ? 'c *= 0.86 + 0.14 * abs(normalize(cross(dFdx(n), dFdy(n))).y); if (four.x < -1e8) c = own;' : 'c *= 0.86 + 0.14 * abs(n.y);'} gl_FragColor = vec4(c, ${glass ? 'mix(0.5, 1.0, smoothstep(0.5, 2.0, abs(v - free) / step))' : 'fade'}); }` });
  m.userData.set = (s) => { const u = m.uniforms; u.lo.value = s.lo; u.hi.value = s.hi; u.free.value = s.free; u.step.value = s.step; if (warm) u.tex.value = s.ink === heat ? warm : tex; }; if (sc) m.userData.set(sc); return m;
}

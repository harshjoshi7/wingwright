/*
 * Test lab, station 2: air loads on the whole aircraft. The panel model of lattice.js at any angle, sideslip and aileron,
 * with the drag and stall of the wing section from airfoil.js, drawn on the aircraft in the hangar. The contours show
 * pressure, speed and temperature at the design's cruise height: on wing, tail and fin from the section flow of every
 * strip (field.js), on the fuselage from source panels in the wash of the wing (body.js), and in a sheet of air that can be
 * pulled along the span from tip to tip: around the wing section there, or around the fuselage in the middle.
 */
import * as THREE from 'three';
import * as Ink from './contour.js?v=20261231b';
import { setSlider } from './slider.js?v=20261231b';

const D2R = Math.PI / 180, KT = 0.514444, FT = 0.3048, G0 = 9.80665, NC = 12, H_TOP = 8000;      // NC: colour steps along the chord
const col = (h) => new THREE.Color(h);
// lift pulls up: blue; pressed down: red; no load: light grey (two hues round a neutral middle)
const UP = [col(0xe4e6de), col(0x8fbfe4), col(0x2f7fc0), col(0x0d4377)], DOWN = [col(0xe4e6de), col(0xf0a48f), col(0xd8492e), col(0x8c1c0e)], USED = [col(0xf3eecb), col(0xf0c25a), col(0xe2762c), col(0xb3261a)];
const ramp = (list, t) => { t = Math.max(0, Math.min(1, t)) * (list.length - 1); const i = Math.min(list.length - 2, Math.floor(t)); return list[i].clone().lerp(list[i + 1], t - i); };
const css = (list) => list.map((c) => '#' + c.getHexString()).join(',');
const FULL = 2.4;                 // pressure difference (in dynamic pressures) with the full colour

export function createAir(ctx) {
  const { App, $, nf } = ctx, W = window.WW, AF = window.WWAirfoil, L = window.WWLattice, A = window.WWAnalysis, F = window.WWField, F2 = window.WWFlow2D, B = window.WWBody, frame = ctx.perFrame();
  let net = null, on = false, key = '', lat = null, sec = null, r = null, start = null, grp = null, job = 0, der = null, curve = null, colour = 'field';
  const s = { alpha: 4, beta: 0, da: 0 };
  let what = 'pressure', hold = true, cut = -0.45, shown = true, air = null, cps = null, hull = null, wash = null, scale = null, mat = null, glass = null, slice = null, sheet = null, sources = null, settle = 0, bodyCp = null, sea = null, chord = null;
  const flows = {}, shapes = {}, tip = document.createElement('div'); tip.className = 'tip air-tip'; tip.hidden = true;

  // --------------------------------------------------------------- numbers
  /** Rebuilds the panel model when the design has changed. */
  function model() {
    const ac = App.current, k = JSON.stringify(ac); if (k === key && lat) return; key = k; const res = App.result, at = W.isa(ac.altitude);
    lat = A.lattice(ac, res); sec = L.sections(lat, AF, net, A.sectionOf(ac), ac.cruiseTAS, at.mu / at.rho, { hTc: ac.hTc, vTc: ac.vTc, clmaxFactor: AF.CLMAX_FACTOR, xtr: 0.05 }); start = null; curve = null; der = null; sea = null;
    // sections of wing, tail and fin with their panel flows, and the panels of the fuselage
    const thin = (t) => AF.naca('00' + String(Math.max(4, Math.min(30, Math.round(t * 100)))).padStart(2, '0')), k3 = { wing: A.sectionOf(ac), tail: thin(ac.hTc || 0.09), fin: thin(ac.vTc || 0.09) };
    Object.entries(k3).forEach(([n, w]) => { const id = w.join(); if (shapes[n] && shapes[n].id === id) return; shapes[n] = { id, k: w }; flows[n] = F2.create(AF, w, { n: 32, grid: false }); if (n === 'wing') slice = null; });
    const hk = JSON.stringify([ac.fusLength, ac.fusWidth, window.WWFuselage.fitOf(ac, res.model.geom.cr)]), sk = ctx.view.craft && ctx.view.craft.skin; if (sk && (!hull || hull.key !== hk)) { hull = B.create((i, j) => { const p = sk.hull(Math.min(1, Math.pow(Math.min(i, NI - 1) / (NI - 1), 1.3)), 2 * Math.PI * (j % NJ) / NJ, 0); if (i === NI) { const q = sk.hull(1, 2 * Math.PI * (j % NJ) / NJ + Math.PI, 0); p.add(q).multiplyScalar(0.5); } return [p.z, p.x, p.y]; }, NI, NJ); hull.key = hk; }
    wash = hull ? lat.wash(hull.panels.map((p) => p.c), 0.3 * res.model.geom.mac) : null;
  }
  const NI = 30, NJ = 20;
  /** Level flight at this angle and at the design's height: how fast, and the air there. */
  const levelAir = (CL, h) => { const at = W.isa(h), V = CL > 0.05 ? Math.sqrt(2 * App.result.model.mass * G0 / (at.rho * App.current.area * CL)) : App.current.cruiseTAS; return F.air(W, h, Math.min(V, 0.75 * at.a)); };
  /** Angle of attack at which the wing carries the aircraft at its cruise speed, at height h. */
  function cruiseAngle(h) { const at = W.isa(h), CL = App.result.model.mass * G0 / (0.5 * at.rho * App.current.cruiseTAS ** 2 * App.current.area); let a = s.alpha, v; for (let i = 0; i < 6; i++) { v = solve(a, {}); const d = (CL - v.CL) / 0.09; if (Math.abs(d) < 0.03) break; a += Math.max(-4, Math.min(4, d)); if (a > 16) return null; } return a; }
  const section = (rr, q) => F.skin(AF, net, lat, rr, q, { wing: shapes.wing.k, tail: shapes.tail.k, fin: shapes.fin.k }, flows, { xtrU: 0.05, xtrL: 0.05 });
  /** Pressure coefficient of every fuselage panel in the free stream and the wash of the wing. */
  function overHull(rr) { if (!hull) return null; const v = wash(rr.gamma), a = s.alpha * D2R, b = s.beta * D2R, d = [Math.cos(a) * Math.cos(b), -Math.sin(b), Math.sin(a) * Math.cos(b)]; for (let i = 0; i < v.length; i++) v[i] += d[i % 3]; const f = hull.solve(v); sources = { x: f.sources, d }; return f.speed.map((q) => 1 - q * q); }
  /** Drag area of what the panels leave out (fuselage, gear, struts, leaks), from the bench's build-up. */
  function rest() { return App.result.cruise.parts.filter((x) => !/^(Wing|Horizontal tail|Vertical tail)/.test(x.name)).reduce((t, x) => t + x.DA, 0) / App.current.area; }
  function solve(a, o) { const v = lat.runViscous(Object.assign({ alpha: a * D2R, trim: true }, o), sec, o && o.beta ? null : start); if (!o || !o.beta) start = v; v.CD = v.CDi + v.CDp + rest(); return v; }
  function run(rebuilt) {
    if (!on || !net || !App.result) return; model(); if (hold) { const a = cruiseAngle(App.current.altitude); if (a == null) { hold = false; toggles(); ctx.toast('The wing cannot carry the aircraft at its cruise speed up here.'); } else s.alpha = Math.round(a * 100) / 100; } r = solve(s.alpha, { beta: s.beta * D2R, da: s.da * D2R });
    ctx.view.setFlight({ clean: true, theta: s.alpha * D2R, psi: 0, phi: 0, up: (App.current.wingMount === 'low' ? 0.5 : 0.35) + Math.max(0, Math.sin(s.alpha * D2R)) * App.current.hArm * 0.85 }); air = levelAir(r.CL, App.current.altitude); if (colour === 'field') { cps = section(r, air); bodyCp = overHull(r); }
    draw(); readout(); if (colour === 'field') { compare(); clearTimeout(settle); settle = setTimeout(seaLevel, 120); } else span(); if (!curve) sweep(); else polars();
  }
  /** The same aircraft at sea level: at its cruise speed when that is held, else at the same angle. */
  function seaLevel() {
    if (!on || colour !== 'field' || !r) return; const st = start; let a = s.alpha; if (hold) { a = cruiseAngle(0); if (a == null) return; } const v = solve(a, { beta: s.beta * D2R, da: s.da * D2R }); start = st; const q = levelAir(v.CL, 0); sea = { a, q, low: wingLow(section(v, q)) }; compare();
  }
  const wingLow = (c) => Math.min(...c.strips.filter((q, i) => lat.strips[i].name === 'wing').flatMap((q) => q.up.concat(q.lo).map((p) => p[1])));
  /** Trimmed polar and derivatives, a few points per frame so that the page stays quick. */
  function sweep() {
    cancelAnimationFrame(job); const pts = [], angles = []; for (let a = -3; a <= 22; a += 1.25) angles.push(a); let st = null, i = 0; const mine = lat;
    const step = () => { if (!on || mine !== lat) return; const t = performance.now(); while (i < angles.length && performance.now() - t < 9) { const v = lat.runViscous({ alpha: angles[i] * D2R, trim: true }, sec, st); st = v; pts.push({ a: angles[i], CL: v.CL, CD: v.CDi + v.CDp + rest(), de: v.de / D2R }); i++; }
      if (i < angles.length) { job = requestAnimationFrame(step); return; } der = L.derivatives(lat, L.trim(lat, App.result.cruise.CL)); curve = pts; polars(); numbers(); readout(); };
    job = requestAnimationFrame(step);
  }

  // -------------------------------------------------------------- the picture
  function clear() { if (!grp) return; grp.removeFromParent(); grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== mat && o.material !== glass) o.material.dispose(); }); grp = null; sheet = null; }
  function draw() {
    clear(); tip.hidden = true; const craft = ctx.view.craft; if (!craft) return; grp = new THREE.Group(); if (colour === 'field') { contours(craft); craft.grp.add(grp); return; } const pos = [], cols = [], idx = [], edge = [];
    // pressure difference along the chord of a strip, from its panels
    const load = (st, u) => { const v = st.n * u - 0.5, i = Math.max(0, Math.min(st.n - 2, Math.floor(v))), f = Math.max(-0.3, Math.min(1, v - i)), p = r.dcp[st.first + i], q = r.dcp[st.first + i + 1]; return p + f * (q - p); };
    const names = ['wing', 'tail', 'fin'];
    names.forEach((name) => {
      const strips = lat.strips.filter((q) => q.name === name), i0 = lat.strips.indexOf(strips[0]), n = strips.length, fin = name === 'fin', on3 = craft.skin[name], base = fin ? strips[0].L.z : 0, top = fin ? App.current.vHeight / (strips[n - 1].R.z - base) : 1;
      const at = (e) => (fin ? Math.max(0, ((e.z - base) * top)) : e.y);
      const paint = (j, u) => { if (colour === 'stall') { const c = Math.max(0, Math.min(n - 1, j)), m = sec(i0 + c, r.ae[i0 + c] / D2R), x = (r.ae[i0 + c] / D2R - m.alphaL0) / (m.aStall - m.alphaL0); return name === 'wing' ? ramp(USED, Math.abs(x)) : UP[0]; } const v = j < 0 || j >= n ? 0 : load(strips[j], u); return v; };
      const tone = (v) => (v instanceof THREE.Color ? v : ramp(v >= 0 ? UP : DOWN, Math.sqrt(Math.abs(v) / FULL)));
      [1, -1].forEach((side) => {
        const o = pos.length / 3;
        for (let j = 0; j <= n; j++) for (let c = 0; c <= NC; c++) {
          const u = c / NC, e = j < n ? strips[j].L : strips[n - 1].R, p = on3(at(e), u, side, 0.012); pos.push(p.x, p.y, p.z);
          const a = paint(Math.max(0, j - 1), u), b = paint(Math.min(n - 1, j), u), mix = a instanceof THREE.Color ? a.clone().lerp(b, 0.5) : tone((a + b) / 2); cols.push(mix.r, mix.g, mix.b);
          if (j < n && c < NC) { const q = o + j * (NC + 1) + c; idx.push(q, q + 1, q + NC + 1, q + 1, q + NC + 2, q + NC + 1); }
        }
        if (side > 0) { const seg = (a, b) => edge.push(a.x, a.y, a.z, b.x, b.y, b.z), nc = strips[0].n; for (let j = 0; j <= n; j++) { const e = at(j < n ? strips[j].L : strips[n - 1].R); for (let c = 0; c < NC; c++) seg(on3(e, c / NC, 1, 0.018), on3(e, (c + 1) / NC, 1, 0.018)); } for (let c = 0; c <= nc; c++) for (let j = 0; j < n; j++) seg(on3(at(strips[j].L), c / nc, 1, 0.018), on3(at(strips[j].R), c / nc, 1, 0.018)); }
      });
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); geo.setIndex(idx);
    grp.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false })));
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(edge, 3)); grp.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x1f2a1b, transparent: true, opacity: 0.32 })));
    arrows(craft); wake(craft); craft.grp.add(grp);
  }
  // ------------------------------------------------- contours on the skin and in the cut
  const st0 = {}, value = (cp, slow) => F.SHOW[what].get(F.state(air, cp, slow, st0));
  /** Mesh coloured by the shown quantity. cp and slow are kept for the reading under the pointer. */
  function field(pos, idx, cp, slow, paint) {
    const g = new THREE.BufferGeometry(), v = new Float32Array(cp.length); for (let i = 0; i < v.length; i++) v[i] = value(cp[i], slow ? slow[i] : 1);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('val', new THREE.BufferAttribute(v, 1)); g.setIndex(idx); g.computeVertexNormals(); const m = new THREE.Mesh(g, paint || mat); m.userData = { cp, slow, air: !!paint, cut: !!paint }; if (paint) m.renderOrder = 2; grp.add(m); return m;
  }
  function contours(craft) {
    const S = F.SHOW[what], low = Math.min(-0.4, cps.low), lo = low > -1.5 ? low : -1.5 + 0.35 * (low + 1.5), a = value(lo, 1), b = value(1, 1), free = S.free(air); scale = Ink.scaleOf(F, what === 'speed' || what === 'mach' ? 0 : Math.min(a, b), free, Math.max(a, b), 22);
    mat = mat || Ink.material(); glass = glass || Ink.material(null, false, true); mat.userData.set(scale); glass.userData.set(scale); ctx.key.querySelector('.ck').innerHTML = Ink.key(scale, S, nf);
    ['wing', 'tail', 'fin'].forEach((name) => {
      const strips = lat.strips.filter((q) => q.name === name), i0 = lat.strips.indexOf(strips[0]), n = strips.length, fin = name === 'fin', on3 = craft.skin[name], base = fin ? strips[0].L.z : 0, top = fin ? App.current.vHeight / (strips[n - 1].R.z - base) : 1, M = 26, pos = [], idx = [], cp = [];
      [1, -1].forEach((side) => {
        const o = pos.length / 3; for (let j = 0; j <= n; j++) for (let c = 0; c <= M; c++) {
          const u = (1 - Math.cos(Math.PI * c / M)) / 2, e = j < n ? strips[j].L : strips[n - 1].R, p = on3(fin ? Math.max(0, (e.z - base) * top) : e.y, u, side, 0.012); pos.push(p.x, p.y, p.z); cp.push((cps.at(i0 + Math.max(0, j - 1), u, side) + cps.at(i0 + Math.min(n - 1, j), u, side)) / 2);
          if (j < n && c < M) { const q = o + j * (M + 1) + c; idx.push(q, q + 1, q + M + 1, q + 1, q + M + 2, q + M + 1); }
        }
      });
      field(pos, idx, cp);
    });
    if (bodyCp) {
      const nt = 72, na = 44, pos = [], idx = [], cp = [], at = (i, j) => bodyCp[Math.max(0, Math.min(NI - 2, i)) * NJ + ((j % NJ) + NJ) % NJ];
      for (let i = 0; i <= nt; i++) for (let j = 0; j <= na; j++) {
        const t = Math.pow(i / nt, 1.3), ang = 2 * Math.PI * j / na, p = craft.skin.hull(t, ang, 0.018), x = i / nt * (NI - 1) - 0.5, y = j / na * NJ - 0.5, i1 = Math.floor(x), j1 = Math.floor(y), f = x - i1, g = y - j1; pos.push(p.x, p.y, p.z); cp.push((1 - f) * ((1 - g) * at(i1, j1) + g * at(i1, j1 + 1)) + f * ((1 - g) * at(i1 + 1, j1) + g * at(i1 + 1, j1 + 1)));
        if (i < nt && j < na) { const q = i * (na + 1) + j; idx.push(q, q + 1, q + na + 1, q + 1, q + na + 2, q + na + 1); }
      }
      field(pos, idx, cp);
    }
    plane(craft);
  }
  /** Half the fuselage as a share of the half span: closer in, the sheet cuts the fuselage. */
  const inside = () => App.current.fusWidth / App.current.span + 0.02;
  const where = () => { const m = cut * App.current.span / 2; return Math.abs(m) < 0.05 ? 'the middle' : `${nf(Math.abs(m), 1)} m ${m < 0 ? 'left' : 'right'}`; };
  /** A sheet of air across the span, on a grid that starts at the surface: rim, line of the skin and the point for the handle. */
  function outline(rim, skin, top) {
    const thin = (pts, Kind) => { const l = new Kind(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x1f2a1b })); l.userData.cut = true; grp.add(l); }; thin(rim, THREE.LineLoop); skin.forEach((q) => thin(q, THREE.Line)); sheet = { top };
  }
  function plane(craft) {
    chord = null; if (!shown) return; if (Math.abs(cut) < inside()) { if (hull && sources) around(craft); return; } const y = cut * App.current.span / 2; let i = lat.strips.findIndex((q) => q.name === 'wing' && y >= q.L.y && y < q.R.y); if (i < 0) i = lat.strips.findIndex((q) => q.name === 'wing');
    const j = lat.strips[i].y < y ? i + 1 : i - 1, q = lat.strips[i], q2 = lat.strips[j] && lat.strips[j].name === 'wing' ? j : i, f = q2 === i ? 0 : Math.max(0, Math.min(1, (y - q.y) / (lat.strips[q2].y - q.y))), mix = (v) => v[i] + f * (v[q2] - v[i]), al = mix(r.ae) / D2R, cl = mix(r.cl), c = q.c + f * (lat.strips[q2].c - q.c), k = shapes.wing.k, be = Math.sqrt(1 - air.M * air.M);
    slice = slice || F2.create(AF, k, { n: 42 }); const op = AF.evaluate(net, k, al, Math.max(5e4, air.rho * air.V * c / air.mu), { mach: air.M, bl: true, xtrU: 0.05, xtrL: 0.05 }), sol = slice.solve({ alpha: al, bl: op, cl: cl * be }), sec2 = F.section(AF, k, slice, sol, op, al), out = {}, U = [], V = 24, H = 0.85;
    for (let a = 0; a < 16; a++) U.push(-0.75 * Math.pow(1 - a / 16, 1.7)); for (let a = 0; a <= 40; a++) U.push((1 - Math.cos(Math.PI * a / 40)) / 2); for (let a = 1; a <= 26; a++) U.push(1 + 1.1 * Math.pow(a / 26, 1.5));
    [1, -1].forEach((side) => {
      const pos = [], idx = [], cp = [], slow = []; U.forEach((u, a) => { const y0 = u <= 0 ? 0 : u >= 1 ? sec2.trail(u) : AF.surface(k, u, side); for (let b = 0; b <= V; b++) { const t = Math.pow(b / V, 2.1), v = y0 + (side * H - y0) * t, p = craft.skin.plane(y, u, v); sec2.at(u, v + (u > 0 && u < 1 && b === 0 ? side * 2e-3 : 0), out); pos.push(p.x, p.y, p.z); cp.push(out.in ? sol.cp[0] : out.cp); slow.push(b === 0 && u > 0 && u < 1 ? 0 : out.slow); if (a < U.length - 1 && b < V) { const o = a * (V + 1) + b; idx.push(o, o + 1, o + V + 1, o + 1, o + V + 2, o + V + 1); } } });
      field(pos, idx, cp, slow, glass);
    });
    const rib = AF.coords(k, 40).map((p) => craft.skin.plane(y, p[0], p[1])); outline([[-0.75, -H], [2.1, -H], [2.1, H], [-0.75, H]].map(([u, v]) => craft.skin.plane(y, u, v)), [rib.concat([rib[0]])], craft.skin.plane(y, 0.68, H));
    const N = slice.panels.length, line = (from) => { const l = []; for (let a = 0; a < N / 2; a++) { const m = from > 0 ? N / 2 - 1 - a : N / 2 + a; l.push([100 * slice.panels[m].cx, sol.cp[m]]); } return l; }; chord = { y, al, up: line(1), lo: line(-1) };
  }
  /** Draws only the sheet again: the colours on the skin do not change while it is pulled along. */
  function recut() {
    if (!grp || !ctx.view.craft) return; grp.children.filter((o) => o.userData.cut).forEach((o) => { grp.remove(o); o.geometry.dispose(); if (o.material !== glass) o.material.dispose(); }); sheet = null; tip.hidden = true; plane(ctx.view.craft); readout(); compare();
  }
  /** The same sheet through the fuselage: the oncoming air, the wash of the wing and the sources of the fuselage panels. */
  function around(craft) {
    const y = cut * App.current.span / 2, c = App.result.model.geom.mac, NT = rough ? 36 : 56, NA = rough ? 32 : 48, rings = [];
    for (let i = 0; i <= NT; i++) {   // highest and lowest point of the skin at this distance from the middle, station by station
      const t = Math.pow(i / NT, 1.3), q = []; for (let j = 0; j <= NA; j++) q.push(craft.skin.hull(t, 2 * Math.PI * j / NA, 0.012)); let hi = -1e9, lo = 1e9, mid = 0;
      q.forEach((p, j) => { mid += p.y / q.length; if (!j) return; const o = q[j - 1]; if ((o.x - y) * (p.x - y) > 0 || o.x === p.x) return; const h = o.y + (p.y - o.y) * (y - o.x) / (p.x - o.x); hi = Math.max(hi, h); lo = Math.min(lo, h); });
      rings.push(hi > lo ? { z: q[0].z, hi, lo } : { z: q[0].z, hi: mid, lo: mid, off: true });
    }
    const skinAt = (z, side) => { let i = 1; while (i < NT && rings[i].z < z) i++; const a = rings[i - 1], b = rings[i], f = Math.max(0, Math.min(1, (z - a.z) / (b.z - a.z || 1))), k = side > 0 ? 'hi' : 'lo'; return a[k] + f * (b[k] - a[k]); };
    const zw = App.current.xWing, z0 = Math.min(rings[0].z - 0.45 * c, zw - 1.2 * c), z1 = zw + 2.2 * c, on = rings.filter((q) => q.z > z0 && q.z < z1), top = Math.max(...on.map((q) => q.hi)) + 0.75 * c, low = Math.min(...on.map((q) => q.lo)) - 0.55 * c, NU = rough ? 30 : 46, V = rough ? 8 : 11;
    [1, -1].forEach((side) => {
      const pos = [], idx = [], pts = []; for (let a = 0; a <= NU; a++) { const z = z0 + (z1 - z0) * a / NU, s0 = skinAt(z, side); for (let b = 0; b <= V; b++) { const h = s0 + ((side > 0 ? top : low) - s0) * Math.pow(b / V, 1.6); pos.push(y, h, z); pts.push([z, y, h + (b ? 0 : side * 0.03 * c)]); if (a < NU && b < V) { const o = a * (V + 1) + b; idx.push(o, o + 1, o + V + 1, o + 1, o + V + 2, o + V + 1); } } }
      const w = lat.wash(pts, 0.3 * c)(r.gamma); for (let i = 0; i < w.length; i++) w[i] += sources.d[i % 3]; const v = hull.at(pts, w, sources.x), cp = pts.map((_, i) => Math.max(-1.6, 1 - v[3 * i] ** 2 - v[3 * i + 1] ** 2 - v[3 * i + 2] ** 2)); field(pos, idx, cp, cp.map(() => 1), glass);
    });
    const line = (k) => on.filter((q) => !q.off).map((q) => new THREE.Vector3(y, q[k], q.z)); outline([[z0, low], [z1, low], [z1, top], [z0, top]].map(([z, h]) => new THREE.Vector3(y, h, z)), [line('hi'), line('lo')].filter((q) => q.length > 1), new THREE.Vector3(y, top, zw + 0.43 * c));
  }
  // ------------------------------------------------- pulling the sheet along the span
  const grip = document.createElement('div'); grip.className = 'grip air-grip'; grip.hidden = true; grip.tabIndex = 0; grip.setAttribute('role', 'slider'); grip.setAttribute('aria-label', 'Cut plane along the span'); grip.setAttribute('aria-valuemin', -97); grip.setAttribute('aria-valuemax', 97); grip.innerHTML = '<i></i><span><b></b><button type="button">Hide</button></span>'; const words = grip.querySelector('b'), label = words.parentElement; let laid = '';
  const seat = new THREE.Vector3(), next = new THREE.Vector3(), away = new THREE.Vector3(); let pull = null, rough = false;   // rough: a coarser grid at the fuselage while the sheet is moving
  /** Moves the handle further down the sheet where the card covers the sheet's top. */
  const free = (a) => { const c = ctx.tag.getBoundingClientRect(), o = ctx.view.renderer.domElement.getBoundingClientRect(), x = o.left + a[0], y = o.top + a[1]; if (c.width && x > c.left - 24 && x < c.right + 24 && y > c.top && y < c.bottom + 28) a[1] = c.bottom + 28 - o.top; };
  const onScreen = (p, out) => { const cv = ctx.view.renderer.domElement; out.copy(p); grp.localToWorld(out).project(ctx.view.camera); return [(out.x + 1) / 2 * cv.clientWidth, (1 - out.y) / 2 * cv.clientHeight, out.z]; };
  function place() {
    grip.hidden = !on || !grp || !sheet || colour !== 'field' || document.body.classList.contains('bare'); if (grip.hidden) return; const a = onScreen(sheet.top, seat), b = onScreen(away.copy(sheet.top).setX(sheet.top.x + 0.5), next); if (a[2] > 1) { grip.hidden = true; return; }
    const dx = (b[0] - a[0]) / 0.5, dy = (b[1] - a[1]) / 0.5; grip.ax = [dx, dy]; free(a);
    grip.style.transform = `translate(${a[0].toFixed(1)}px,${a[1].toFixed(1)}px)`; grip.firstChild.style.transform = `rotate(${Math.atan2(dy, dx).toFixed(3)}rad)`;
    const text = Math.abs(cut) < inside() ? 'Air around the fuselage' : `Air around the wing, ${where()}`; if (words.textContent !== text) { words.textContent = text; grip.setAttribute('aria-valuetext', text); grip.setAttribute('aria-valuenow', Math.round(100 * cut)); }
    // the label stays inside the window and keeps clear of the card and the charts; under the colour scale it moves below the handle
    const spot = `${Math.round(a[0])} ${Math.round(a[1])} ${text}`; if (spot === laid) return; laid = spot;
    const o = ctx.view.renderer.domElement.getBoundingClientRect(), [card, key, side] = [ctx.tag, ctx.key, ctx.side].map((el) => el.getBoundingClientRect()), y = a[1] + o.top, w = label.offsetWidth / 2 + 8;
    const near = card.width && y - 80 < card.bottom && y + 80 > card.top, beside = card.right - o.left < 0.6 * o.width, L = near && beside ? card.right - o.left : 0, R = side.width && o.width > 900 ? side.left - o.left : o.width, x = Math.max(L + w, Math.min(R - w, a[0])), hit = key.width && x + w > key.left - o.left && x - w < key.right - o.left && y - 80 < key.bottom && y > key.top;
    label.style.marginLeft = `${(x - a[0]).toFixed(1)}px`; grip.classList.toggle('low', !!hit || (near && !beside));
  }
  ctx.view.onFrame(place);
  function finer() { if (rough) { rough = false; frame(() => { if (on && r && cps) recut(); }); } }
  function moveTo(v, live) { const n = Math.max(-0.97, Math.min(0.97, v)); if (n === cut && shown) return; cut = n; shown = true; rough = !!live; frame(() => { if (on && r && cps) recut(); }); }
  function grab(e) { if (!grip.ax) return; pull = { x: e.clientX, y: e.clientY, cut, ax: grip.ax, id: e.pointerId }; tip.hidden = true; grip.classList.add('on'); document.body.classList.add('pulling'); }
  function drag(e) { if (!pull || pull.id !== e.pointerId) return; const [ax, ay] = pull.ax, q = ax * ax + ay * ay; if (q < 1) return; moveTo(pull.cut + ((e.clientX - pull.x) * ax + (e.clientY - pull.y) * ay) / q / (App.current.span / 2), true); }
  function drop(e) { if (!pull || pull.id !== e.pointerId) return; pull = null; grip.classList.remove('on'); document.body.classList.remove('pulling'); finer(); }
  grip.querySelector('button').addEventListener('click', () => { shown = false; recut(); });
  grip.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; e.preventDefault(); grip.focus({ preventScroll: true }); grip.setPointerCapture(e.pointerId); grab(e); }); grip.addEventListener('pointermove', drag); grip.addEventListener('pointerup', drop); grip.addEventListener('pointercancel', drop);
  grip.addEventListener('keydown', (e) => { const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!k) return; e.preventDefault(); moveTo(cut + k * (grip.ax && grip.ax[0] < 0 ? -1 : 1) * (e.shiftKey ? 0.1 : 0.02)); });
  /** True when the first thing under the pointer is the sheet. */
  function onSheet(e) { if (!on || !grp || !sheet || colour !== 'field') return false; aim(e.clientX, e.clientY); const h = ray.intersectObjects(grp.children.filter((o) => o.isMesh), false)[0]; return !!h && h.object.userData.air; }
  const cvDown = (e) => { if (e.button || !onSheet(e)) return; e.stopImmediatePropagation(); e.preventDefault(); ctx.view.renderer.domElement.setPointerCapture(e.pointerId); grab(e); };
  /** What a probe under the pointer would read. */
  const ray = new THREE.Raycaster(), spot = new THREE.Vector2(), look = ctx.perFrame();
  function aim(x, y) { const b = ctx.view.renderer.domElement.getBoundingClientRect(); spot.set(2 * (x - b.left) / b.width - 1, 1 - 2 * (y - b.top) / b.height); ray.setFromCamera(spot, ctx.view.camera); }
  function probe(e) { if (pull) { drag(e); return; } if (colour !== 'field' || e.buttons || e.pointerType === 'touch') { tip.hidden = true; return; } const x = e.clientX, y = e.clientY; look(() => reading(x, y)); }
  function reading(x, y) {
    tip.hidden = true; const cv = ctx.view.renderer.domElement; cv.style.cursor = ''; if (!on || !grp || pull || colour !== 'field') return; aim(x, y);
    const h = ray.intersectObjects(grp.children.filter((o) => o.isMesh), false)[0]; if (!h) return; if (h.object.userData.air) cv.style.cursor = 'grab'; const g = h.object.geometry.attributes.position, P = (i) => new THREE.Vector3().fromBufferAttribute(g, i), w = THREE.Triangle.getBarycoord(h.object.worldToLocal(h.point.clone()), P(h.face.a), P(h.face.b), P(h.face.c), new THREE.Vector3()); if (!w) return;
    const mix = (v, d) => (v ? w.x * v[h.face.a] + w.y * v[h.face.b] + w.z * v[h.face.c] : d), t = F.state(air, mix(h.object.userData.cp, 0), mix(h.object.userData.slow, 1)), dp = (t.p - air.p) / 100; tip.hidden = false;
    tip.innerHTML = `<p>${h.object.userData.air ? 'In the air' : 'Just off the surface'}</p><ul>${[['Speed', `${nf(t.V / KT)} kt`], ['Pressure', `${nf(t.p / 100, 1)} hPa`], ['Against outside', `${dp < 0 ? '−' : '+'}${nf(Math.abs(dp), 1)} hPa`], ['Temperature', `${nf(t.T - 273.15, 1)} °C`], ['Mach number', nf(t.M, 3)]].map(([l, v]) => `<li><span>${l}</span><b>${v}</b></li>`).join('')}</ul>`;
    const o = $('lab').getBoundingClientRect(); tip.style.left = `${Math.min(o.width - tip.offsetWidth - 8, x - o.left + 18)}px`; tip.style.top = `${Math.max(8, y - o.top - tip.offsetHeight / 2)}px`;
  }
  /** Side panel of the contour view. */
  function compare() {
    const el = $('air-alt'); if (!el || !cps) return; const S = F.SHOW[what], here = { a: s.alpha, q: air, low: wingLow(cps) }, peak = (o) => F.state(o.q, o.low, 1), row = (l, f, d) => `<tr><th>${l}</th><td>${sea ? nf(f(sea), d) : ''}</td><td>${nf(f(here), d)}</td></tr>`;
    el.innerHTML = `<table class="lab-table"><thead><tr><th>Level flight, ${hold ? 'cruise speed' : 'same angle'}</th><td>Sea level</td><td>${nf(air.h / FT)} ft</td></tr></thead><tbody>${row('True airspeed, kt', (o) => o.q.V / KT, 0)}${row('Indicated airspeed, kt', (o) => o.q.V * Math.sqrt(o.q.rho / 1.225) / KT, 0)}${row('Angle of attack, °', (o) => o.a, 1)}${row('Outside pressure, hPa', (o) => o.q.p / 100, 0)}${row('Outside temperature, °C', (o) => o.q.T - 273.15, 1)}${row('Mach number', (o) => o.q.M, 3)}${row('Strongest suction, hPa', (o) => (peak(o).p - o.q.p) / 100, 1)}${row('Fastest air, kt', (o) => peak(o).V / KT, 0)}${row('Coldest air, °C', (o) => peak(o).T - 273.15, 1)}</tbody></table>`;
    const fig = $('air-chord'); if (!fig || !fig.clientWidth) return; fig.closest('figure').hidden = !chord; $('air-chordkey').hidden = !chord; if (!chord) return;
    const press = what === 'pressure', get = (v) => (press ? (air.p - F.state(air, v, 1).p) / 100 : value(v, 1)), up = chord.up.map(([x, v]) => [x, get(v)]), low = chord.lo.map(([x, v]) => [x, get(v)]), all = up.concat(low).map((p) => p[1]).concat(press ? 0 : S.free(air)), a = Math.min(...all), b = Math.max(...all), m = 0.06 * (b - a);
    $('air-chord-h').textContent = `${press ? 'Suction' : S.name} along the chord${press ? ', hPa' : S.unit ? `, ${S.unit}` : ''}, ${where()}`; const span = b - a;
    ctx.plot(fig, { title: $('air-chord-h').textContent, left: 40, x: { min: 0, max: 100, n: 4, d: 0, unit: ' % chord', name: 'At' }, y: { min: a - m, max: b + m, n: 4, d: span < 1 ? 2 : span < 6 ? 1 : 0, f: (v) => `${nf(v, press ? 1 : S.d)} ${S.unit}`, name: S.name }, series: [{ name: 'Upper side', cls: 'new', pts: up }, { name: 'Lower side', cls: 'old', pts: low }], refs: [{ y: press ? 0 : S.free(air), text: '' }] });
  }

  /** Lift per metre of span as arrows, and the elliptic distribution of the same lift. */
  function arrows(craft) {
    const mac = App.result.model.geom.mac, K = 1.05 * App.current.span / 11, pos = [], cols = [], good = col(0xf4f6ea), bad = col(0xff6a45), tail = col(0x9fd0f2);
    const put = (p, h, c, w) => { if (Math.abs(h) < 0.03) return; const d = Math.sign(h), head = Math.min(0.16, Math.abs(h) * 0.5), y1 = p.y + d * 0.03, y2 = p.y + h - d * head, y3 = p.y + h, T = (...q) => q.forEach(([x, y]) => { pos.push(x, y, p.z); cols.push(c.r, c.g, c.b); }); T([p.x - w, y1], [p.x + w, y1], [p.x + w, y2], [p.x - w, y1], [p.x + w, y2], [p.x - w, y2]); T([p.x - 3.4 * w, y2], [p.x + 3.4 * w, y2], [p.x, y3]); };
    const curveAt = [], wing = [], idx = []; lat.strips.forEach((q, i) => { if (q.name === 'wing') idx.push(i); });
    idx.forEach((i) => { const q = lat.strips[i], h = r.cl[i] * q.c / mac * K, p = craft.skin.wing(q.y, 0.25, h >= 0 ? 1 : -1, 0.02); put(p, h, r.stalled[i] ? bad : good, 0.02); wing.push(p); curveAt.push(new THREE.Vector3(q.y, p.y + h, p.z)); });
    lat.strips.forEach((q, i) => { if (q.name !== 'tail') return; const h = r.cl[i] * q.c / mac * K * q.q; put(craft.skin.tail(q.y, 0.25, h >= 0 ? 1 : -1, 0.02), h, tail, 0.017); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); if (pos.length) grp.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false })));
    const tube = (pts, rad, c) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 4, rad, 6), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
    grp.add(tube(curveAt, 0.022, 0xc5cd4d));
    // the same wing lift spread as half an ellipse, the least induced drag for this span
    const b2 = App.current.span / 2; let lift = 0; idx.forEach((i) => { lift += r.cl[i] * lat.strips[i].c / mac * lat.strips[i].w; }); const top = lift / (Math.PI / 2 * b2) * K, dash = [];
    for (let j = 0; j < 44; j += 1) { const y = (t) => -b2 * Math.cos(Math.PI * t / 44), one = (t) => { const x = y(t), p = craft.skin.wing(Math.max(-b2, Math.min(b2, x)), 0.25, 1, 0.02); return new THREE.Vector3(x, p.y + top * Math.sqrt(Math.max(0, 1 - (x / b2) ** 2)), p.z); }; if (j % 2 === 0) dash.push([one(j), one(j + 1.05)]); }
    if (Math.abs(top) > 0.03) dash.forEach((d) => grp.add(tube(d, 0.013, 0x7fc0f2)));
  }
  /** The vortex sheet behind the wing: strongest where the lift drops fastest, at the tips. */
  function wake(craft) {
    const w = lat.strips.map((q, i) => i).filter((i) => lat.strips[i].name === 'wing'), pos = [], cols = []; let peak = 1e-6; const st = []; for (let j = 0; j <= w.length; j++) { const g = Math.abs((j ? r.G[w[j - 1]] : 0) - (j < w.length ? r.G[w[j]] : 0)); st.push(g); peak = Math.max(peak, g); }
    const down = Math.sin(s.alpha * D2R); st.forEach((g, j) => { const q = lat.strips[j < w.length ? w[j] : w[w.length - 1]], y = j < w.length ? q.L.y : q.R.y, p = craft.skin.wing(y, 1, 1, 0), f = Math.min(1, 0.14 + 0.86 * g / peak) * Math.min(1, Math.abs(r.CL) * 1.4); for (let i = 0; i < 10; i++) { const a = i * 1.1, b = a + 1.1, k0 = f * (1 - i / 10), k1 = f * (1 - (i + 1) / 10); pos.push(y, p.y + a * down, p.z + a, y, p.y + b * down, p.z + b); cols.push(k0, k0, k0, k1, k1, k1); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); grp.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
  }

  // -------------------------------------------------------------- read-outs
  function readout() {
    if (!r) return; const ac = App.current, res = App.result, m = res.model.mass, w = lat.strips.map((q, i) => i).filter((i) => lat.strips[i].name === 'wing'), area = (f) => w.reduce((t, i) => t + (f(i) ? lat.strips[i].area : 0), 0) / w.reduce((t, i) => t + lat.strips[i].area, 0), st = area((i) => r.stalled[i]), first = w.filter((i) => r.stalled[i]).map((i) => Math.abs(lat.strips[i].eta)), V = r.CL > 0.05 ? air.V : NaN;
    const e = r.CDi > 1e-5 ? r.CL * r.CL / (Math.PI * ac.span * ac.span / ac.area * r.CDi) : NaN, de = r.de / D2R, far = Math.abs(de) > 28; ctx.tag.classList.toggle('grounded', st > 0.02 || far);
    let turn = ''; if ((s.beta || s.da) && der && Number.isFinite(V) && st < 0.02) { const p = -r.Cl / der.Clp * 2 * V / ac.span / D2R; turn = `${nf(Math.abs(p))}°/s ${p > 0 ? 'right' : 'left'}`; }
    ctx.read.innerHTML = `<h2>${Number.isFinite(V) ? `Level at ${nf(V / KT)} kt` : 'No level flight'}</h2><p class="t-place">${nf(air.h / FT)} ft, ${nf(m)} kg, elevator in balance</p>` +
      (st > 0.02 ? `<p class="t-fault">${nf(100 * st)} % of the wing has stalled, ${Math.max(...first) > 0.75 ? 'out to the ailerons. Roll control suffers.' : 'the inner part first. The ailerons still work.'}</p>` : '') + (far ? '<p class="t-fault">The elevator cannot reach this angle.</p>' : '') +
      `<div class="t-score"><span>Lift / drag</span><strong>${nf(r.CL / r.CD, 1)}</strong></div>` + (hold && !s.beta && !s.da && res.cruise ? `<p class="t-second">The bench gets ${nf(res.cruise.LD, 1)} from handbook formulas</p>` : '') +
      ctx.rows([['Lift coefficient', nf(r.CL, 2)], ['Drag coefficient', nf(r.CD, 4)], ['Drag due to lift', nf(r.CDi, 4)], ['Elevator', `${nf(Math.abs(de), 1)}°`, de > 0.05 ? 'down' : de < -0.05 ? 'up' : ''], ['Span efficiency', nf(e, 2)]].concat(turn ? [['Rolls at', turn]] : s.beta || s.da ? [['Rolling moment', nf(r.Cl, 4)]] : []));
    const set = (id, v, t) => setSlider($(id), v, t);
    const way = (v) => (v > 0 ? ' right' : v < 0 ? ' left' : ''); set('air-a', s.alpha, `${nf(s.alpha, 1)}°`); set('air-b', s.beta, `${nf(Math.abs(s.beta))}°${s.beta ? ' from the' + way(s.beta) : ''}`); set('air-d', s.da, `${nf(Math.abs(s.da))}°${way(s.da)}`); set('air-w', ac.washoutDeg, `${nf(ac.washoutDeg, 1)}°`); set('air-t', ac.taper, nf(ac.taper, 2)); set('air-h', ac.altitude, `${nf(ac.altitude / FT)} ft`); set('air-c', -cut, shown ? where() : 'hidden');
  }
  function span() {
    const el = $('air-span'); if (!el || !el.clientWidth) return; const mac = App.result.model.geom.mac, b2 = App.current.span / 2, pts = [], id = []; let lift = 0;
    lat.strips.forEach((q, i) => { if (q.name !== 'wing') return; const v = r.cl[i] * q.c / mac; pts.push([q.y, v]); lift += v * q.w; }); const top = lift / (Math.PI / 2 * b2); for (let i = 0; i <= 60; i++) { const y = -b2 * Math.cos(Math.PI * i / 60); id.push([y, top * Math.sqrt(Math.max(0, 1 - (y / b2) ** 2))]); }
    const hi = Math.max(1, ...pts.map((p) => p[1]), top), lo = Math.min(0, ...pts.map((p) => p[1]), top); pts.unshift([-b2, 0]); pts.push([b2, 0]);
    ctx.plot(el, { title: 'Lift along the span', x: { min: -b2, max: b2, n: 6, d: 0, f: (v) => nf(v, 1), unit: ' m', name: 'Span' }, y: { min: lo, max: hi * 1.08, n: 3, d: 1, f: (v) => nf(v, 2), name: 'Lift' }, series: [{ name: 'Least drag', cls: 'old', pts: id }, { name: 'This wing', cls: 'new', pts }] });
  }
  function polars() {
    const el = $('air-polar'); if (!el || !el.clientWidth || !curve) return; const m = App.result.model, q = []; for (let i = 0; i <= 40; i++) { const CL = m.CLmaxClean * i / 40; q.push([W.dragCoeff(m, CL, App.result.cruise.cd0), CL]); }
    ctx.plot(el, { title: 'Drag polar of the aircraft', by: 'y', x: { min: 0, max: 0.2, n: 4, d: 2, f: (v) => nf(v, 4), name: 'Drag' }, y: { min: -0.2, max: 1.8, n: 4, d: 1, f: (v) => nf(v, 2), name: 'Lift' }, series: [{ name: 'Handbook estimate', cls: 'old', pts: q }, { name: 'Panel model', cls: 'new', pts: curve.map((p) => [p.CD, p.CL]) }], dots: [{ x: r.CD, y: r.CL, cls: 'new' }] });
  }
  function numbers() {
    const el = $('air-der'); if (!el || !der) return; const o = App.result.dyn && App.result.dyn.der, row = (l, a, b, d) => `<tr><th>${l}</th><td>${nf(a, d)}</td><td>${b == null ? '' : nf(b, d)}</td></tr>`;
    el.innerHTML = `<table class="lab-table"><thead><tr><th>per radian</th><td>Panels</td><td>Handbook</td></tr></thead><tbody>${row('Lift, C<sub>Lα</sub>', der.CLa, o && o.lon.CLa, 2)}${row('Pitch stiffness, C<sub>mα</sub>', der.Cma, o && o.lon.Cma, 2)}${row('Pitch damping, C<sub>mq</sub>', der.Cmq, o && o.lon.Cmq, 1)}${row('Elevator, C<sub>mδe</sub>', der.Cmde, o && o.lon.Cmde, 2)}${row('Dihedral effect, C<sub>lβ</sub>', der.Clb, o && o.lat.Clb, 3)}${row('Weathercock, C<sub>nβ</sub>', der.Cnb, o && o.lat.Cnb, 3)}${row('Roll damping, C<sub>lp</sub>', der.Clp, o && o.lat.Clp, 3)}${row('Yaw damping, C<sub>nr</sub>', der.Cnr, o && o.lat.Cnr, 3)}${row('Aileron, C<sub>lδa</sub>', der.Clda, null, 3)}</tbody></table>`;
  }

  function controls() {
    ctx.key.innerHTML = `<div class="fix" role="group" aria-label="Contours of">${Object.entries(F.SHOW).map(([id, q]) => `<button type="button" data-what="${id}">${q.brief || q.name}</button>`).join('')}</div><div class="ck"></div>`;
    ctx.act.innerHTML = '<button type="button" class="b-run" id="air-stall">Slow down to the stall</button><button type="button" class="b-board b-level" id="air-hold" aria-pressed="false">Angle for cruise speed</button>';
    $('air-stall').addEventListener('click', slow); $('air-hold').addEventListener('click', () => { if (!net) return; cancelAnimationFrame(slowing); hold = !hold; toggles(); run(); });
    ctx.tray.addEventListener('click', press); ctx.key.addEventListener('click', press); $('lab').append(tip, grip); const cv = ctx.view.renderer.domElement; cv.addEventListener('pointerdown', cvDown, true); cv.addEventListener('pointerup', drop); cv.addEventListener('pointercancel', drop); cv.addEventListener('pointermove', probe); cv.addEventListener('pointerleave', probe); panel();
  }
  /** Dials and side panel belong to what is shown. */
  function panel() {
    const field = colour === 'field';
    ctx.tray.innerHTML = `<div class="lab-dials"><ul${field ? '' : ' class="wide"'}>${ctx.dial('air-a', 'Angle of attack', -3, 22, 0.1)}${field ? ctx.dial('air-h', 'Height', 0, H_TOP, 50) + ctx.dial('air-c', 'Cut plane', -0.97, 0.97, 0.01) : ''}${ctx.dial('air-b', 'Sideslip, wind', -15, 15, 1)}${ctx.dial('air-d', 'Aileron, roll', -20, 20, 1)}${field ? '' : ctx.dial('air-w', 'Wing twist at the tip', -6, 2, 0.1) + ctx.dial('air-t', 'Tip chord / root chord', 0.25, 1, 0.01)}</ul>
      <div class="fix" role="group" aria-label="Show"><button type="button" data-air="field">Contours</button><button type="button" data-air="load">Lift</button><button type="button" data-air="stall">Stall</button></div></div>`;
    ctx.side.innerHTML = field ? `<div id="air-alt" class="tight"></div><div class="lab-gap"></div>${ctx.figure('air-chord', '<span id="air-chord-h"></span>', 150)}<div id="air-chordkey">${ctx.legend([['new', 'Upper side'], ['old', 'Lower side']])}</div><p class="lab-note">In level flight at the same angle the pressure differences are the same at every height. The thinner the air, the faster the aircraft has to fly for them. Propeller wash and separation on the fuselage are left out.</p>`
      : `<div class="lab-ramp" id="air-ramp"></div>${ctx.legend([['new', 'This wing'], ['old', 'Ellipse, least drag']])}${ctx.figure('air-span', 'Lift along the span', 150)}${ctx.legend([['new', 'Panel model'], ['old', 'Handbook estimate']])}${ctx.figure('air-polar', 'Lift against drag, whole aircraft', 165)}<details class="lab-more-d"><summary>Stability numbers</summary><div id="air-der"></div></details>`;
    const live = (id, k) => { const i = $(id); if (i) i.addEventListener('input', (e) => { const v = +e.target.value; if (k === 'alpha') { cancelAnimationFrame(slowing); if (hold) { hold = false; toggles(); } } frame(() => { s[k] = v; run(); }); }); }; live('air-a', 'alpha'); live('air-b', 'beta'); live('air-d', 'da');
    [['air-w', 'washoutDeg'], ['air-t', 'taper'], ['air-h', 'altitude']].forEach(([id, k]) => { const i = $(id); if (!i) return; i.addEventListener('input', (e) => { const v = +e.target.value; frame(() => App.set({ [k]: v }, true)); }); i.addEventListener('change', (e) => { frame(null); App.set({ [k]: +e.target.value }, false); }); });
    if (field) $('air-c').addEventListener('input', (e) => { const v = +e.target.value; moveTo(-v, true); }), $('air-c').addEventListener('change', finer);   // the nose points at the visitor: to the right on the dial is to the right on the screen, the left wing
    $('air-b').addEventListener('dblclick', () => { s.beta = 0; run(); }); $('air-d').addEventListener('dblclick', () => { s.da = 0; run(); }); toggles();
  }
  function press(e) {
    const b = e.target.closest('[data-air]'), w = e.target.closest('[data-what]'); if (w) { what = w.dataset.what; toggles(); if (r && cps) { draw(); compare(); } return; } if (!b || b.dataset.air === colour) return;
    show(b.dataset.air); run(); if (colour !== 'field') { polars(); numbers(); }
  }
  /** Changes the picture: 'field' contours, 'load' lift, 'stall' share of the stall angle used. */
  function show(c) { colour = c; tip.hidden = true; panel(); }
  function toggles() {
    document.querySelectorAll('[data-air]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.air === colour)); document.querySelectorAll('[data-what]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.what === what)); ctx.key.hidden = colour !== 'field'; const h = $('air-hold'); if (h) h.setAttribute('aria-pressed', hold); const el = $('air-ramp'); if (!el) return;
    el.innerHTML = colour === 'load' ? `<p>Pressure difference across the surface</p><i style="background:linear-gradient(90deg,${css(DOWN.slice().reverse())},${css(UP.slice(1))})"></i><p><span>pressed down</span><span>none</span><span>pulled up</span></p>` : `<p>Share of the stall angle used by each strip</p><i style="background:linear-gradient(90deg,${css(USED)})"></i><p><span>0 %</span><span>50 %</span><span>stalled</span></p>`;
  }
  let slowing = 0;
  /** Raises the angle until a fifth of the wing has let go. */
  function slow() {
    cancelAnimationFrame(slowing); hold = false; if (colour !== 'stall') { show('stall'); polars(); numbers(); } toggles(); s.alpha = Math.min(s.alpha, 5); s.beta = s.da = 0; let last = performance.now(); if (ctx.calm) s.alpha = 12;
    const step = (t) => { if (!on) return; s.alpha = Math.min(22, s.alpha + Math.min(0.05, (t - last) / 1000) * 3.2); last = t; run(); const w = lat.strips.map((q, i) => i).filter((i) => lat.strips[i].name === 'wing'); if (s.alpha < 22 && w.filter((i) => r.stalled[i]).length / w.length < 0.2) slowing = requestAnimationFrame(step); };
    slowing = requestAnimationFrame(step);
  }
  function camera(cut) { ctx.frame({ from: [-0.58, 0.5, -0.92], door: ctx.door(), pad: colour === 'field' ? 40 : 24 }, cut); }
  return {
    open() {
      on = true; ctx.world.dim(true); ctx.view.setOption('liftMode', 'off'); controls(); camera(false); ctx.read.innerHTML = '<h2>Building the panels</h2>';
      ctx.net().then((n) => { net = n; if (on) setTimeout(() => { if (on) run(); }, 30); }).catch(() => { ctx.read.innerHTML = '<h2>No airfoil data</h2><p class="t-fault">Check the connection, then open this station again.</p>'; });
    },
    close() { on = false; cancelAnimationFrame(slowing); clearTimeout(settle); clear(); tip.remove(); ctx.key.hidden = true; ctx.key.removeEventListener('click', press); const cv = ctx.view.renderer.domElement; cv.removeEventListener('pointerdown', cvDown, true); cv.removeEventListener('pointerup', drop); cv.removeEventListener('pointercancel', drop); cv.removeEventListener('pointermove', probe); cv.removeEventListener('pointerleave', probe); cv.style.cursor = ''; pull = null; document.body.classList.remove('pulling'); grip.remove(); ctx.world.dim(false); ctx.view.setFlight(null); ctx.tray.removeEventListener('click', press); },
    changed() { if (on && net) run(); }, redraw() { if (on && r) { if (colour === 'field') compare(); else { span(); polars(); } } },
    get state() { return { s, r, der, curve, air, cps, bodyCp, sea, chord, scale, hold }; }, set(o) { hold = false; toggles(); Object.assign(s, o); run(); },
  };
}

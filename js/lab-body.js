/*
 * Test lab, station 4: the structure of the fuselage. The beam-and-skin model of fuselage.js in three tests: the pull-up,
 * a hard landing and cabin pressure. Skin, stringers and frames to choose, contours of stress, strain and movement, the
 * loads as arrows, each test up to the break, sizing, and layouts compared by weight.
 */
import * as THREE from 'three';
import * as Ink from './contour.js?v=20270101c';
import { setSlider } from './slider.js?v=20270101c';

const KT = 0.514444, G0 = 9.80665, rgb = (h) => [(h >> 16) / 255, (h >> 8 & 255) / 255, (h & 255) / 255], PALE = rgb(0xdfe2d8), DARK = rgb(0x59664f), METAL = [0.75, 0.77, 0.72], STOUT = rgb(0xd9b44a), SHEET = [0.62, 0.65, 0.58], HOLD = rgb(0x1b211a);
const RAMP = Array.from({ length: 10 }, (_, i) => Ink.heat((i + 0.5) / 10).map((v) => v / 255));
// What the contours can show. sign: pressed and pulled, blue and red. to: from SI to the unit shown.
const SEE = {
  move: { name: 'Total deformation', unit: 'mm', d: 1, to: 1e3 }, stress: { name: 'Equivalent stress', unit: 'MPa', d: 0, to: 1e-6, high: 'von Mises' }, strain: { name: 'Equivalent strain', unit: 'µε', d: 0, to: 1e6, high: 'millionths' }, used: { name: 'Strength used', unit: '%', d: 0, to: 100, high: 'breaks' },
  along: { name: 'Lengthwise stress', unit: 'MPa', d: 0, to: 1e-6, sign: true }, hoop: { name: 'Hoop stress', unit: 'MPa', d: 0, to: 1e-6, sign: true }, shear: { name: 'Shear stress', unit: 'MPa', d: 0, to: 1e-6 }, buckle: { name: 'Skin buckling', unit: '×', d: 1, to: 1, high: 'times the buckling load', most: 4 },
};
const PARTS = [['skin', 'Skin'], ['stringers', 'Stringers'], ['frames', 'Frames'], ['strong', 'Strong frames'], ['plates', 'Bulkheads']], TRY = { str: [8, 14, 20], frames: [9, 11, 14, 18, 24, 32] }, LINES = ['new', 'old', 'third'];
const TESTS = { pull: { tab: 'Pull-up', go: 'Pull until it breaks', busy: 'Pulling' }, drop: { tab: 'Hard landing', go: 'Drop until it breaks', busy: 'Dropping' }, pump: { tab: 'Cabin pressure', go: 'Pump until it bursts', busy: 'Pumping' } };
const LAYOUT = ['bdStr', 'bdFrames', 'bdFrame', 'bdCap', 'bdStrA'];

export function createBody(ctx) {
  const { App, $, nf } = ctx, A = window.WWAnalysis, F = window.WWFuselage, S = window.WWStructure, P = window.WW_PRESETS, D = window.WWField, soon = ctx.perFrame(), small = matchMedia('(max-width: 900px), (max-height: 620px)');
  let on = false, raf = 0, air = null, B = null, geo = null, ends = {}, sol = null, wingAt = null, test = 'pull', what = 'stress', skin = true, whole = false, big = 1, tab = 'layout', x = { pull: 1, drop: null, pump: null };
  let grp = null, mesh = null, ribs = null, bars = null, mat = null, forces = null, shown = null, scale = null, peak = null, tops = {}, broken = null, going = null, sizing = false, study = null, token = 0, clock = 0, home = [];
  const wait = () => new Promise((f) => setTimeout(f, 0)), value = (k) => F.value(App.current, k);

  // --------------------------------------------------------------- numbers
  /** Everything the loads on the body depend on, apart from the body itself. */
  const outside = () => { const c = Object.assign({}, App.current); Object.keys(c).forEach((k) => { if (/^bd/.test(k)) delete c[k]; }); return JSON.stringify(c); };
  /** The air loads follow the weight of the body too, but not while a slider is being dragged: they take longer than a frame. */
  let drag = false;
  function work() {
    const ac = App.current, r = App.result, k = outside(), m = ac.bdMass || 0, moved = !air || air.key !== k; if (moved || (air.mass !== m && !drag)) { air = Object.assign(A.bodyLoads(ac, r), { key: k, mass: m }); if (moved) { wingAt = null; guessWing(); } }
    B = F.ofAircraft(ac, r, Object.assign({ geo }, air)); geo = B.g; ends = {}; F.cases(B).forEach((c) => { ends[c] = F.breaking(B, c); }); tops = {};
    if (x.drop == null) x.drop = F.required(B, 'drop').limit; if (B.press) { if (!x.pump) x.pump = B.press; } else x.pump = null; within(); look();
  }
  /** Load factor at which the wing gives way, for comparison: two quick solutions, after the body is on the screen. */
  function guessWing() { const my = air; setTimeout(() => { if (!on || air !== my) return; const ac = App.current, r = App.result, lat = A.lattice(ac, r), st = A.structure(ac, r), run = (n) => A.loadCase(ac, lat, st, r.vn.va, n, { rigid: true }); let c = run(1.5 * r.vn.nPos); if (Math.abs(c.res.ultimate - 1) > 0.15) c = run(c.n * Math.max(0.3, Math.min(2.5, c.res.ultimate))); if (air === my) { wingAt = c.n * c.res.ultimate; readout(); } }, 120); }
  const none = () => test === 'pump' && !(B && B.press), end = () => ends[test], load = () => (broken ? broken.x : x[test]);
  /** Solves the body at the load on show. */
  const within = () => { if (!none() && ends[test]) x[test] = Math.min(x[test], end().x); };
  function look() { if (none()) { sol = F.solve(B, { P: [], hold: B.hold, arrows: [] }); sol.idle = true; return; } sol = F.run(B, test, Math.max(1e-6, load())); }
  /** Mass that the chosen body brings, against the one the aircraft came with, in the same shape [kg]. */
  function extra(set) { const p = P[App.presetKey], o = {}; F.KEYS.forEach((k) => { o[k] = p[k]; }); const m = (c) => F.ofAircraft(Object.assign({}, App.current, c, { bdMass: 0 }), App.result, air).mass.total; return +(m(set) - m(o)).toFixed(1); }
  const sink = (N) => F.sinkRate(B.gear, N), measure = { pull: (v) => v, drop: (v) => sink(v), pump: (v) => v / 1e3 }, unit = { pull: 'g', drop: 'm/s', pump: 'kPa' }, digits = { pull: 1, drop: 1, pump: 0 };
  const amount = (v, c) => nf(measure[c || test](v), digits[c || test]), named = (v) => `${amount(v)}\u00a0${unit[test]}`;

  // -------------------------------------------------------------- the picture
  function clear() { if (grp) { grp.removeFromParent(); grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== mat) o.material.dispose(); }); grp = null; } }
  function buffer(n) { const g = new THREE.BufferGeometry(), a = (k, w) => g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * w), w)); a('position', 3); a('base', 3); a('val', 4); a('spot', 2); return g; }
  /** Takes the aircraft's own skin and wing away and sets up the body that follows the model. */
  function build() {
    clear(); const craft = ctx.view.craft; if (!craft || !B) return; const g = B.g, N = g.bay.length, NP = g.NP; hide(craft);
    grp = new THREE.Group(); mat = mat || Ink.material(null, true); mesh = new THREE.Mesh(buffer((2 * N + 20) * NP * 6), mat); mesh.frustumCulled = false; const lines = new THREE.BufferGeometry(); lines.setAttribute('position', new THREE.BufferAttribute(new Float32Array((g.frames.length * NP + g.n * N) * 6), 3)); mesh.lines = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x1f2a1b, transparent: true, opacity: 0.3 })); mesh.lines.frustumCulled = false;
    ribs = new THREE.Mesh(buffer(g.frames.length * NP * 12), mat); ribs.frustumCulled = false; bars = new THREE.Mesh(buffer(Math.max(1, g.n * N) * 24), mat); bars.frustumCulled = false; [mesh, ribs, bars].forEach((m) => { m.castShadow = true; }); forces = new THREE.Group(); grp.add(mesh, mesh.lines, ribs, bars, forces); craft.grp.add(grp);
    // nose and tail tip: carried along, not part of the model
    const sh = B.pl.sh, L = sh.L, zs = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n); mesh.ends = [zs(sh.spinL, g.z0, 14), zs(g.z1, L, 4)].map((list) => list.map((z) => ({ z, p: F.around((a) => sh.point(z, a), NP) })));
    home = [...craft.zone.nose, ...craft.zone.tail, ...craft.zone.gear].map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone(), tail: craft.zone.tail.includes(o), gear: craft.zone.gear.includes(o), nose: craft.zone.nose.includes(o) })); craft.zone.trim.forEach((o) => { if (!o.userData.rest) o.userData.rest = o.geometry.attributes.position.array.slice(); });
  }
  function hide(craft) { craft.wingParts.forEach((o) => { o.visible = false; }); craft.zone.hull.forEach((o) => { o.visible = false; }); craft.zone.trim.forEach((o) => { o.visible = skin && o.material.metalness > 0.4; }); }      // of the trim only the glass stays: it says where the windows are
  function restore() { const craft = ctx.view.craft; if (!craft) return; [...craft.wingParts, ...craft.zone.hull, ...craft.zone.trim].forEach((o) => { o.visible = true; }); home.forEach(({ o, p, q }) => { o.position.copy(p); o.quaternion.copy(q); }); craft.zone.trim.forEach((o) => { if (o.userData.rest) { o.geometry.attributes.position.array.set(o.userData.rest); o.geometry.attributes.position.needsUpdate = true; } }); craft.grp.position.y = -ctx.view.cg.y; home = []; }

  /** Quantity k in its own unit: { quad: four a panel, rod: two a stringer bay, ring(i, k): on frame i at share k / NP }. NaN where it means nothing. */
  function field(k, s) {
    const g = B.g, NP = g.NP, N = g.bay.length, to = SEE[k].to, { E, nu } = B.mat, eq = S.equal, f = s.f || (s.f = F.nodal(B, s)), quad = new Float32Array(4 * N * NP), rod = new Float32Array(2 * N * Math.max(1, g.n)).fill(NaN), at = (i, q) => { const o = 3 * (i * NP + q % NP); return to * Math.hypot(s.u[o], s.u[o + 1], s.u[o + 2]); };
    const arc = (r, q) => { const a = q / NP * r.length, i = Math.floor(a), u = a - i; return r[i % r.length] * (1 - u) + r[(i + 1) % r.length] * u; };
    if (k === 'move') { for (let i = 0; i < N; i++) for (let q = 0; q < NP; q++) { const o = 4 * (i * NP + q); quad[o] = at(i, q); quad[o + 1] = at(i + 1, q); quad[o + 2] = at(i + 1, q + 1); quad[o + 3] = at(i, q + 1); } for (let i = 0; i < N; i++) for (let j = 0; j < g.n; j++) { rod[2 * (i * g.n + j)] = at(i, j * g.per); rod[2 * (i * g.n + j) + 1] = at(i + 1, j * g.per); } return { quad, rod, ring: (i, q) => at(g.frames[i].st, q) }; }
    if (k === 'used') { for (let i = 0; i < N * NP; i++) quad.fill(to * s.used[i], 4 * i, 4 * i + 4); for (let i = 0; i < 2 * N * g.n; i++) rod[i] = to * s.str[i]; return { quad, rod, ring: (i) => (s.rings[i] ? to / s.rings[i].k : NaN) }; }
    const of = { stress: (o) => eq.stress(f.sz[o], f.sh[o], f.t[o]), strain: (o) => eq.strain(f.e[o], f.eh[o], f.t[o] * 2 * (1 + nu) / E, nu), along: (o) => f.sz[o], hoop: (o) => f.sh[o], shear: (o) => Math.abs(f.t[o]), buckle: (o) => f.b[o] }[k]; for (let o = 0; o < quad.length; o++) quad[o] = to * of(o);
    const bar = { stress: Math.abs, strain: (v) => Math.abs(v) / E, along: (v) => v }[k]; if (bar) for (let i = 0; i < 2 * N * g.n; i++) rod[i] = to * bar(s.press[i]);
    return { quad, rod, ring: (i, q) => { const r = s.rings[i]; return !r || !r.sg || (k !== 'stress' && k !== 'strain') ? NaN : to * arc(r.sg, q) / (k === 'strain' ? E : 1); } };
  }
  const where = (q) => { const f = q / B.g.NP; return f < 0.125 || f > 0.875 ? 'Upper' : f > 0.375 && f < 0.625 ? 'Lower' : 'Side'; }, frameName = (i) => { const f = B.g.frames[i]; return f.name === 'firewall' ? 'Firewall' : f.name === 'pressure bulkhead' ? 'Pressure bulkhead' : f.solid ? 'Tail bulkhead' : f.name ? `${f.name[0].toUpperCase()}${f.name.slice(1)} frame` : `Frame ${i + 1} of ${B.g.frames.length}`; };
  /** Highest value (signed ones: the largest either way) in the parts on show, or in the whole body: { v, name, z, at }. */
  function highest(v, all) {
    const g = B.g, NP = g.NP, N = g.bay.length; let top = 0, best = { v: 0, name: '', z: 0, at: [0, 0] }; const see = (q, name, st, k, ring) => { if (Math.abs(q) > top) { top = Math.abs(q); best = { v: q, name: name(), z: g.st[st].z, at: [st, k % NP], ring }; } };
    if (all || skin) for (let i = 0; i < N; i++) for (let k = 0; k < NP; k++) for (let c = 0; c < 4; c++) see(v.quad[4 * (i * NP + k) + c], () => `${where(k + 0.5)} skin`, i + (c === 1 || c === 2 ? 1 : 0), k + (c > 1 ? 1 : 0));
    if (all || !skin) { for (let i = 0; i < N; i++) for (let j = 0; j < g.n; j++) for (let e = 0; e < 2; e++) see(v.rod[2 * (i * g.n + j) + e], () => `${where(j * g.per)} stringer`, i + e, j * g.per); g.frames.forEach((f, i) => { for (let k = 0; k < NP; k++) see(v.ring(i, k), () => frameName(i), f.st, k, true); }); }
    return best;
  }
  function scaleFor(v) {
    const Q = SEE[what], { Fy, E } = B.mat, pin = { stress: { v: Fy / 1e6, text: 'yields' }, strain: { v: Fy / E * 1e6, text: 'yields' }, buckle: { v: 1, text: 'wrinkles' } }[what]; if (what === 'used') return Ink.rise(D, 100, 10); let top = Math.abs(highest(v).v);
    if ((whole || going || broken) && end()) { const id = what + skin + test; if (!tops[id]) tops[id] = Math.abs(highest(field(what, end().sol)).v); top = tops[id]; }
    top = Math.min(Math.max(top, 0.5), Q.most || Infinity); return Q.sign ? Ink.scaleOf(D, -top, 0, top, 16) : Ink.rise(D, top, 16, pin);
  }
  function keyed() { const Q = SEE[what]; ctx.key.querySelector('.ck').innerHTML = Ink.key(scale, { name: Q.name, unit: Q.unit, d: scale.step < 1 ? 1 : 0, low: Q.sign ? 'pressed' : '', mid: 'none', high: Q.sign ? 'pulled' : Q.high || '' }, nf); }
  const V = Array.from({ length: 4 }, () => new THREE.Vector3()), cells = [], owner = []; let X = null;
  /** Turn that a break gives one end of the body: { z, y, a, tail } in the picture's axes, the angle a tail-up. */
  function fold() { if (!broken || !broken.fold) return null; const e = Math.max(0, Math.min(1, (broken.t - broken.fold.wait) / 0.5)), s = 1 - (1 - e) ** 2; return Object.assign({}, broken.fold, { a: broken.fold.a * s }); }
  const turned = (f, y, z) => { const c = Math.cos(f.a), s = Math.sin(f.a), dy = y - f.y, dz = z - f.z; return [f.y + dy * c + dz * s, f.z + dz * c - dy * s]; };
  function paint() {
    if (!on || !grp || !sol) return; const g = B.g, NP = g.NP, N = g.bay.length, st = g.st, craft = ctx.view.craft; shown = field(what, sol); peak = sol.idle ? null : highest(shown); scale = scaleFor(shown); mat.userData.set(scale); keyed();
    const own = what === 'used', val = (v) => (own || sol.idle || !(v === v) ? Ink.PLAIN : v), tint = (v) => RAMP[Math.max(0, Math.min(9, Math.floor(v / 10)))], f = fold(), mul = broken ? 1 : big, crush = broken && broken.kind === 'crush' ? Math.min(1, broken.t / 0.45) : 0;
    const burst = broken && broken.kind === 'burst', apart = (k) => { const d = Math.abs(k - broken.k); return Math.min(d, NP - d); }, open = burst ? Math.min(1, broken.t / 0.12) : 0, gone = (i, k) => burst && Math.abs(i - broken.bay) + 0.45 * apart(k) < 2.3, torn = (i, k) => (burst ? open * 0.3 * Math.max(0, 1 - ((i - broken.bay - 0.5) / 4) ** 2 - ((k - broken.k - 0.5 - NP * Math.round((k - broken.k) / NP)) / 5) ** 2) * (0.7 + 0.6 * ((i * 7 + k * 5) % 3) / 2) : 0);
    // where a folding body tears: the bay beside the hinge opens on the pulled side, as far as the ends have turned
    const past = (z) => (f.tail ? z > f.z + 1e-4 : z < f.z - 1e-4), hinge = f ? (f.tail ? st.findIndex((q) => past(q.z)) - 1 : st.findLastIndex((q) => past(q.z))) : -1, gap = (k) => { if (hinge < 0) return 0; const h = Math.abs(st[hinge].p[2 * (k % NP) + 1] - f.y) / f.h; return h < 0.3 ? 0 : Math.abs(f.a) * f.h * (h - 0.3) / 0.7; }, slit = (i, k) => i === hinge && (gap(k) > 0 || gap(k + 1) > 0);
    // places of the model's points
    X = new Float32Array(3 * (N + 1) * NP); const put = (o, a, b, c, z) => { if (f && past(z)) [b, c] = turned(f, b, c); X[o] = a; X[o + 1] = b; X[o + 2] = c; };
    for (let i = 0; i <= N; i++) { const q = st[i], near = crush ? Math.max(0, 1 - Math.abs(q.z - broken.z) / 0.55) ** 2 * crush : 0; for (let k = 0; k < NP; k++) { const o = 3 * (i * NP + k), t = torn(i, k), d = near ? near * broken.shape[2 * k] : t * q.p[2 * k], e = near ? near * broken.shape[2 * k + 1] : t * (q.p[2 * k + 1] - sol.w[i]); put(o, q.p[2 * k] + mul * sol.u[o] + d, q.p[2 * k + 1] + mul * sol.u[o + 1] + e, q.z + mul * sol.u[o + 2], q.z); } }
    
    // skin, nose and tail tip
    const at = mesh.geometry.attributes, pos = at.position.array, cs = at.base.array, vs = at.val.array, sp = at.spot.array; let a = 0; const spot = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]], corner = [0, 1, 2, 0, 2, 3];
    const quad = (Q, c, v) => { for (let m = 0; m < 6; m++) { const o = Q[corner[m]], k = a / 3; pos[a] = o[0]; pos[a + 1] = o[1]; pos[a + 2] = o[2]; cs[a] = c[0]; cs[a + 1] = c[1]; cs[a + 2] = c[2]; if (v) vs.set(v, 4 * k); else vs[4 * k] = Ink.PLAIN; sp[2 * k] = spot[m][0]; sp[2 * k + 1] = spot[m][1]; a += 3; } }, xs = (i, k) => { const o = 3 * (i * NP + k % NP); return [X[o], X[o + 1], X[o + 2]]; }, flat = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const jag = (k) => 0.5 + 0.12 * ((k % NP * 7) % 5 - 2), rip = (i, k, c, v) => { const edge = (n, s) => { const p = xs(i, n), q = xs(i + 1, n), L = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), u = Math.max(0.04, Math.min(0.96, jag(n) + s * gap(n) / 2 / L)); return [p.map((e, d) => e + (q[d] - e) * u), u]; }, mix = (a1, b1, u) => a1 + (b1 - a1) * u, [a0, u0] = edge(k, -1), [a1, u1] = edge(k + 1, -1), [b0, w0] = edge(k, 1), [b1, w1] = edge(k + 1, 1); quad([xs(i, k), a0, a1, xs(i, k + 1)], c, v && [v[0], mix(v[0], v[1], u0), mix(v[3], v[2], u1), v[3]]); quad([b0, xs(i + 1, k), xs(i + 1, k + 1), b1], c, v && [mix(v[0], v[1], w0), v[1], v[2], mix(v[3], v[2], w1)]); };
    for (let i = 0; i < N; i++) for (let k = 0; k < NP; k++) { const o = 4 * (i * NP + k); if (!skin || gone(i, k)) { const c = xs(i, k); quad([c, c, c, c], PALE); } else if (slit(i, k)) rip(i, k, own ? tint(shown.quad[o]) : PALE, own || sol.idle ? null : shown.quad.subarray(o, o + 4)); else quad([xs(i, k), xs(i + 1, k), xs(i + 1, k + 1), xs(i, k + 1)], own ? tint(shown.quad[o]) : PALE, own || sol.idle ? null : shown.quad.subarray(o, o + 4)); }
    mesh.ends.forEach((list, e) => { const i = e ? N : 0, w = mul * sol.w[i], th = mul * sol.slope[i], zc = st[i].z, pt = (q, k) => { let y = q.p[2 * (k % NP) + 1], z = q.z - th * y, b = y + w + th * (q.z - zc); if (f && (f.tail ? e === 1 : e === 0)) [b, z] = turned(f, b, z); return [q.p[2 * (k % NP)], b, z]; }; for (let i2 = 0; i2 < list.length - 1; i2++) for (let k = 0; k < NP; k++) quad([pt(list[i2], k), pt(list[i2 + 1], k), pt(list[i2 + 1], k + 1), pt(list[i2], k + 1)], PALE); });
    // through a hole one looks into a dark cabin, not at the coloured far side
    if ((burst || hinge >= 0) && skin) { const mid = (i) => { let x0 = 0, y0 = 0; for (let k = 0; k < NP; k++) { x0 += X[3 * (i * NP + k)]; y0 += X[3 * (i * NP + k) + 1]; } return [x0 / NP, y0 / NP]; }, inn = (i, k) => { const p = xs(i, k), c = mid(i), t = torn(i, k); return [c[0] + (p[0] - c[0]) * 0.95 / (1 + t), c[1] + (p[1] - c[1]) * 0.95 / (1 + t), p[2]]; }; for (let i = 0; i < N; i++) for (let k = 0; k < NP; k++) if (burst ? Math.cos(2 * Math.PI * (k - broken.k) / NP) < 0.3 : Math.abs(i - hinge) < 2) quad([inn(i, k), inn(i + 1, k), inn(i + 1, k + 1), inn(i, k + 1)], HOLD); }
    mesh.geometry.setDrawRange(0, a / 3); Object.values(at).forEach((q) => { q.needsUpdate = true; });
    // rivet lines along frames and stringers
    const lp = mesh.lines.geometry.attributes.position; let l = 0; const seg = (p, q) => { lp.array.set(p, l); lp.array.set(q, l + 3); l += 6; }; if (skin) { g.frames.forEach((q) => { for (let k = 0; k < NP; k++) seg(xs(q.st, k), xs(q.st, k + 1)); }); for (let j = 0; j < g.n; j++) for (let i = 0; i < N; i++) if (!gone(i, j * g.per) && !slit(i, j * g.per)) seg(xs(i, j * g.per), xs(i + 1, j * g.per)); } mesh.lines.geometry.setDrawRange(0, l / 3); lp.needsUpdate = true;
    if (!skin) inside(xs, tint, val, own, gone, (i, k) => i === hinge && gap(k) > 0); ribs.visible = bars.visible = !skin;
    // what is fixed to the ends moves with them, and the windows with the skin
    const wn = mul * sol.w[0], tn = mul * sol.slope[0], wt = mul * sol.w[N], tt = mul * sol.slope[N], q4 = new THREE.Quaternion(), axis = new THREE.Vector3(1, 0, 0); home.forEach((h) => {
      if (h.gear) return; const e = h.tail ? N : 0, w = h.tail ? wt : wn, th = h.tail ? tt : tn; let y = h.p.y + w + th * (h.p.z - st[e].z), z = h.p.z - th * h.p.y, t = th; if (f && f.tail === h.tail) { [y, z] = turned(f, y, z); t += f.a; }
      // parts drawn in place have their origin at the aircraft's own: turn it about the same point
      h.o.position.set(h.p.x, y, z); if (!h.p.lengthSq()) { let b = w - th * st[e].z, c = 0; if (f && f.tail === h.tail) { const o = turned(f, b, c); b = o[0]; c = o[1]; } h.o.position.set(0, b, c); } h.o.quaternion.copy(q4.setFromAxisAngle(axis, -t)).multiply(h.q); });
    const spin = ctx.view.craft.prop; if (spin) spin.rotation.x = 0; glass(mul, f); arrows(); if (peak) { const o = 3 * (peak.at[0] * NP + peak.at[1]); peak.p = [X[o], X[o + 1], X[o + 2]]; } mark();
  }
  /** Frames with web and flange, solid bulkheads, and stringers as bars. */
  function inside(xs, tint, val, own, gone, slit) {
    const g = B.g, NP = g.NP, N = g.bay.length, at = ribs.geometry.attributes; let a = 0; cells.length = 0; owner.length = 0;
    const tri = (T, c, v, S2) => { for (let m = 0; m < 3; m++) { const k = a / 3; at.position.array.set(T[m], a); at.base.array.set(c, a); if (v) at.val.array.set(v, 4 * k); else at.val.array[4 * k] = Ink.PLAIN; at.spot.array[2 * k] = S2 ? S2[m][0] : 0; at.spot.array[2 * k + 1] = S2 ? S2[m][1] : 0; a += 3; } };
    g.frames.forEach((q, i) => {
      const P0 = Array.from({ length: NP }, (_, k) => xs(q.st, k)), mid = [0, 1, 2].map((d) => P0.reduce((s, p) => s + p[d], 0) / NP), loaded = shown.ring(i, 0) === shown.ring(i, 0) && !sol.idle, plain = q.solid ? SHEET : q.name ? STOUT : METAL, tone = own && loaded ? tint(shown.ring(i, 0)) : plain;
      if (q.solid) { for (let k = 0; k < NP; k++) { tri([P0[k], P0[(k + 1) % NP], mid], plain); cells.push({ i, k }); } return; }
      const h = q.name ? B.strong.h : B.frame.h, half = q.name ? 0.02 : 0.012, inn = P0.map((p) => { const dx = mid[0] - p[0], dy = mid[1] - p[1], L = Math.hypot(dx, dy); return [p[0] + dx / L * Math.min(h, 0.6 * L), p[1] + dy / L * Math.min(h, 0.6 * L), p[2]]; });
      for (let k = 0; k < NP; k++) { if (broken && broken.frame === i && k === broken.snap) continue; const j = (k + 1) % NP, v0 = shown.ring(i, k), v1 = shown.ring(i, k + 1), v = own || !loaded ? null : [val(v0), val(v1), val(v1), val(v0)], z = (p, d) => [p[0], p[1], p[2] + d];
        tri([P0[k], P0[j], inn[j]], tone, v, [[0, 0], [1, 0], [1, 1]]); tri([P0[k], inn[j], inn[k]], tone, v, [[0, 0], [1, 1], [0, 1]]); tri([z(inn[k], -half), z(inn[j], -half), z(inn[j], half)], tone, v, [[0, 0], [1, 0], [1, 1]]); tri([z(inn[k], -half), z(inn[j], half), z(inn[k], half)], tone, v, [[0, 0], [1, 1], [0, 1]]); for (let m = 0; m < 4; m++) cells.push({ i, k }); }
    });
    ribs.geometry.setDrawRange(0, a / 3); Object.values(at).forEach((q) => { q.needsUpdate = true; });
    const bt = bars.geometry.attributes, r = Math.max(0.004, 0.0011 * Math.sqrt(B.s.strA * 1e6)); let b = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < g.n; j++) { const k = j * g.per; if (gone(i, k)) continue; const p = V[0].fromArray(xs(i, k)), q = V[1].fromArray(xs(i + 1, k)), end = slit(i, k) ? q.lerp(p, 0.55) : q, v0 = shown.rod[2 * (i * g.n + j)], v1 = shown.rod[2 * (i * g.n + j) + 1], c = own && !sol.idle ? tint(Math.max(v0, v1)) : DARK; V[2].subVectors(end, p).normalize(); const h = V[3].set(0, 1, 0).cross(V[2]).normalize().multiplyScalar(r).clone(), u = V[2].clone().cross(h).normalize().multiplyScalar(r), cr = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([s, t]) => [h.x * s + u.x * t, h.y * s + u.y * t, h.z * s + u.z * t]);
      for (let m = 0; m < 4; m++) { const d = cr[m], e = cr[(m + 1) % 4], s = m % 2 ? 1 : 0.86; [[p, d, 0], [p, e, 0], [q, e, 1], [p, d, 0], [q, e, 1], [q, d, 1]].forEach(([w, o, t]) => { const n = b / 3; bt.position.array[b] = w.x + o[0]; bt.position.array[b + 1] = w.y + o[1]; bt.position.array[b + 2] = w.z + o[2]; for (let y = 0; y < 3; y++) bt.base.array[b + y] = c[y] * s; bt.val.array[4 * n] = bt.val.array[4 * n + 3] = val(v0); bt.val.array[4 * n + 1] = bt.val.array[4 * n + 2] = val(v1); bt.spot.array[2 * n] = t; b += 3; }); } owner.push(i * g.n + j); }
    bars.geometry.setDrawRange(0, b / 3); Object.values(bt).forEach((q) => { q.needsUpdate = true; });
  }
  /** Moves the windows with the skin under them. */
  function glass(mul, f) {
    const g = B.g, st = g.st, sag = broken && broken.kind === 'crush' && 3 * g.NP; ctx.view.craft.zone.trim.forEach((o) => { o.visible = skin && o.material.metalness > 0.4; if (!o.visible) return; const r = o.userData.rest, p = o.geometry.attributes.position.array; for (let i = 0; i < r.length; i += 3) { let z = r[i + 2], y = r[i + 1], b = 0; if (z > st[0].z) { while (b < st.length - 2 && st[b + 1].z < z) b++; const u = Math.min(1, (z - st[b].z) / (st[b + 1].z - st[b].z)); y += mul * (sol.w[b] * (1 - u) + sol.w[b + 1] * u); } else y += mul * (sol.w[0] + sol.slope[0] * (z - st[0].z)); const near = sag && r[i + 2] > st[0].z; if (f && !near && (f.tail ? z > f.z : z < f.z)) [y, z] = turned(f, y, z); p[i] = r[i]; if (near) { let d = 1e9, n = 0; for (let k = 0; k < g.NP; k++) { const q = (st[b].p[2 * k] - r[i]) ** 2 + (st[b].p[2 * k + 1] - r[i + 1]) ** 2; if (q < d) { d = q; n = k; } } const u = Math.min(1, (z - st[b].z) / (st[b + 1].z - st[b].z)), at = (c, o3) => X[c * sag + 3 * n + o3] - (o3 > 1 ? st[c].z : st[c].p[2 * n + o3]) - (o3 === 1 ? mul * sol.w[c] : 0); z += at(b, 2) * (1 - u) + at(b + 1, 2) * u; p[i] += at(b, 0) * (1 - u) + at(b + 1, 0) * u; y += at(b, 1) * (1 - u) + at(b + 1, 1) * u; } p[i + 1] = y; p[i + 2] = z; } o.geometry.attributes.position.needsUpdate = true; });
  }

  // --------------------------------------------------------------- the loads
  const tags = new Map(), shaft = new THREE.CylinderGeometry(0.022, 0.022, 1, 10).translate(0, 0.5, 0), head = new THREE.ConeGeometry(0.065, 0.16, 14).translate(0, 0.08, 0), up = new THREE.MeshStandardMaterial({ color: 0xb5341f, roughness: 0.6 }), down = new THREE.MeshStandardMaterial({ color: 0x24527a, roughness: 0.6 });
  /** The loads on the body, gathered into a few arrows: [{ name, F, at: [[x, z]], y }]. Air and ground push from below, weight pulls from above. */
  function gathered() {
    if (!sol || !sol.load || !sol.load.P || !sol.load.P.length) return []; const by = {}, pl = B.pl, sh = pl.sh, add = (k, p) => { const q = by[k] || (by[k] = { F: 0, m: 0 }); q.F += p.F; q.m += p.F * p.z; };
    sol.load.P.forEach((p) => add(!p.name ? 'body' : /spar/.test(p.name) ? p.name : p.name === 'Tail load' ? 'Tail' : p.name === 'Wheels' ? 'Wheels' : /Engine|Nose/.test(p.name) ? 'Engine' : p.name === 'Tail' ? 'body' : /gear/.test(p.name) ? 'body' : 'Cabin and people', p)); const out = [], half = App.current.hSpan * 0.32, wheel = 1.27 * sh.sw + 0.2, gy = ctx.view.craft.Lo.groundY;
    const spar = ['Front spar', 'Rear spar'].filter((k) => by[k]), W = spar.reduce((a, k) => a + by[k].F, 0); spar.forEach((k, i) => { const z = by[k].m / by[k].F; out.push({ name: i ? '' : 'Wing', sum: W, F: by[k].F, at: [[0, z]], y: by[k].F > 0 ? sh.topZ(z) + 0.04 : sh.topZ(z) + 0.04, over: true }); });
    if (by.Tail) out.push({ name: 'Tail', sum: by.Tail.F, F: by.Tail.F / 2, at: [[-half, pl.tail], [half, pl.tail]], y: ctx.view.craft.Lo.tailY + 0.06 }); if (test === 'drop') { const N = sol.load.n - B.gear.lift, z = pl.gear; out.push({ name: 'Wheels', sum: N * B.W, F: N * B.W / 2, at: [[-wheel, z], [wheel, z]], y: gy + 0.02 }); }
    ['Engine', 'Cabin and people'].forEach((k) => { if (!by[k]) return; const z = by[k].m / by[k].F; out.push({ name: k, sum: by[k].F, F: by[k].F, at: [[0, z]], y: sh.botZ(z) - 0.03 }); }); return out;
  }
  function arrows() {
    while (forces.children.length) forces.remove(forces.children[0]); const list = broken || sol.idle ? [] : gathered(), top = Math.max(1, ...list.map((q) => Math.abs(q.F))), ref = Math.max(top, end() ? 0 : 1); let seen = new Set();
    const floor = ctx.view.craft.Lo.groundY + 0.05;   // a load that pulls down ends above the floor
    list.forEach((q) => { const L = Math.max(0.12, 0.9 * Math.abs(q.F) / ref), y0 = q.F < 0 ? Math.max(q.y, floor + L) : q.y; q.at.forEach(([ax, z], i) => { const o = new THREE.Group(), m = q.F > 0 ? up : down, s = new THREE.Mesh(shaft, m), h = new THREE.Mesh(head, m); s.scale.y = Math.max(0.02, L - 0.14); h.position.y = s.scale.y; o.add(s, h); const above = q.over && q.F < 0; o.position.set(ax, above ? q.y + L + 0.02 : y0, z); if (q.F < 0) o.rotation.x = Math.PI; forces.add(o); if (i === q.at.length - 1 && q.name && Math.abs(q.sum) > 0.004 * B.W) { seen.add(q.name); let t = tags.get(q.name); if (!t) { t = document.createElement('div'); t.className = 'body-force'; tags.set(q.name, t); $('lab').append(t); } t.innerHTML = `${q.name} <b>${nf(Math.abs(q.sum) / 1e3, 1)} kN</b>`; t.p = [ax, q.F > 0 ? q.y + L + 0.12 : above ? q.y + L + 0.14 : y0 - L - 0.12, z]; } }); });
    tags.forEach((t, k) => { t.hidden = small.matches || !seen.has(k); });
  }

  // ------------------------------------------------ highest value and the reading under the pointer
  const flag = document.createElement('div'), tip = document.createElement('div'); flag.className = 'wing-peak'; tip.className = 'tip air-tip'; flag.hidden = tip.hidden = true;
  const say = (k, v) => `${v < 0 ? '−' : ''}${nf(Math.abs(v), Math.abs(v) < 100 ? SEE[k].d : 0)}\u00a0${SEE[k].unit}`, at3 = new THREE.Vector3(), canvas = () => ctx.view.renderer.domElement;
  /** Keeps the flag on the highest value, and the names on the arrows, while the camera moves. */
  function mark() {
    if (!grp) { flag.hidden = true; return; } const cv = canvas(), w = cv.clientWidth, h = cv.clientHeight, on2 = (p) => { grp.localToWorld(at3.fromArray(p)).project(ctx.view.camera); return at3.z > 1 ? null : [(at3.x + 1) / 2 * w, (1 - at3.y) / 2 * h]; };
    const card = ctx.tag.getBoundingClientRect(), box = cv.getBoundingClientRect(), key = ctx.key.getBoundingClientRect(), tray = ctx.tray.getBoundingClientRect(), note = flag.hidden ? { width: 0 } : flag.firstChild.getBoundingClientRect(), laid = [];
    tags.forEach((t) => {
      if (t.hidden) return; const p = on2(t.p); if (!p) { t.style.opacity = 0; return; } const tw = t.offsetWidth / 2 + 4, X0 = p[0] + box.left; let y = p[1]; laid.forEach((r) => { if (Math.abs(r[0] - p[0]) < r[2] + tw && Math.abs(r[1] - y) < 28) y = r[1] + 28; }); laid.push([p[0], y, tw]);
      const Y0 = y + box.top, under = (r) => r.width > 0 && X0 + tw > r.left && X0 - tw < r.right && Y0 + 14 > r.top && Y0 - 14 < r.bottom; t.style.opacity = [card, key, tray, note].some(under) || X0 < box.left + tw || X0 > box.right - tw ? 0 : 1; t.style.transform = `translate(${p[0].toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    });
    flag.hidden = !on || !!broken || !!going || !peak || !peak.p || Math.abs(peak.v) < 0.05 || !tip.hidden; if (flag.hidden) return; const p = on2(peak.p); if (!p) { flag.hidden = true; return; }
    const text = `Highest ${skin ? 'in the skin' : 'inside'}: ${say(what, peak.v)}`; if (flag.dataset.text !== text + peak.name) { flag.dataset.text = text + peak.name; flag.innerHTML = `<p><b>${text}</b>${peak.name}</p>`; } flag.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px)`; const y = box.top + p[1]; const over = box.left + p[0] + 170 > card.left && box.left + p[0] - 170 < card.right; if (over && box.left + p[0] < card.right && y > card.top && y < card.bottom) { flag.hidden = true; return; } flag.classList.toggle('low', [key, over ? card : { width: 0 }].some((r) => r.width > 0 && y > r.bottom && y - 84 < r.bottom)); if (flag.classList.contains('low') && key.width && y + 84 > key.top && y < key.top) flag.hidden = true; flag.classList.toggle('left', p[0] + flag.firstChild.offsetWidth > w - 12);
  }
  const ray = new THREE.Raycaster(), spot2 = new THREE.Vector2();
  function probe(e) {
    tip.hidden = true; if (!on || !grp || !sol || sol.idle || broken || going || e.buttons || e.touch || e.gone) return; const box = canvas().getBoundingClientRect(); spot2.set(2 * (e.x - box.left) / box.width - 1, 1 - 2 * (e.y - box.top) / box.height); ray.setFromCamera(spot2, ctx.view.camera);
    const parts = skin ? [mesh] : [ribs, bars, mesh], g = B.g, NP = g.NP; parts.forEach((o) => o.geometry.computeBoundingSphere()); const hit = ray.intersectObjects(parts, false)[0]; if (!hit) return;
    const p3 = hit.object.geometry.attributes.position, pt = (i) => new THREE.Vector3().fromBufferAttribute(p3, i), w = THREE.Triangle.getBarycoord(hit.object.worldToLocal(hit.point.clone()), pt(hit.face.a), pt(hit.face.b), pt(hit.face.c), new THREE.Vector3()); if (!w) return; let name, z, read;
    if (hit.object === mesh) { const i = hit.faceIndex >> 1; if (i >= g.bay.length * NP) return; const c = hit.faceIndex % 2 ? [0, 2, 3] : [0, 1, 2], b = Math.floor(i / NP), u = c[1] === 1 ? w.y + w.z : w.y; name = `${where(i % NP + 0.5)} skin`; z = g.st[b].z + u * (g.st[b + 1].z - g.st[b].z); read = (f) => w.x * f.quad[4 * i + c[0]] + w.y * f.quad[4 * i + c[1]] + w.z * f.quad[4 * i + c[2]]; }
    else if (hit.object === ribs) { const c = cells[hit.faceIndex]; if (!c) return; name = frameName(c.i); z = g.frames[c.i].z; read = (f) => f.ring(c.i, c.k + 0.5); }
    else { const i = owner[hit.faceIndex >> 3], b = Math.floor(i / g.n), u = hit.faceIndex % 2 ? w.y + w.z : w.z; if (i == null) return; name = `${where((i % g.n) * g.per)} stringer`; z = g.st[b].z + u * (g.st[b + 1].z - g.st[b].z); read = (f) => f.rod[2 * i] + u * (f.rod[2 * i + 1] - f.rod[2 * i]); }
    const list = Object.keys(SEE).map((k) => [k, read(field(k, sol))]).filter((r) => r[1] === r[1]); tip.hidden = false; tip.innerHTML = `<p>${name}, ${nf(z, 1)} m from the nose</p>${list.length ? `<ul>${list.map(([k, v]) => `<li${k === what ? ' class="now"' : ''}><span>${SEE[k].name}</span><b>${say(k, v)}</b></li>`).join('')}</ul>` : '<p class="do">A solid sheet, not worked out.</p>'}`;
    const o = $('lab').getBoundingClientRect(); tip.style.left = `${Math.min(o.width - tip.offsetWidth - 8, e.x - o.left + 18)}px`; tip.style.top = `${Math.max(8, Math.min(o.height - tip.offsetHeight - 8, e.y - o.top - tip.offsetHeight / 2))}px`;
  }

  // -------------------------------------------------------------- the tests
  function go() {
    if (none()) { edit({ bdPress: 23 }, false); return; } if (going) return; if (broken) { mend(); return; } big = 1; toggles(); if (ctx.calm) { crack(); return; }
    const t = performance.now(), b = measure[test](end().x); if (test === 'drop') { const from = Math.min(1.2, 0.4 * b), list = []; for (let i = 0; i < 4; i++) list.push(from + (b - from) * i / 3); going = { t, list, i: 0, v: from }; } else going = { t, from: Math.min(x[test], 0.3 * end().x) }; readout();
  }
  /** What the break looks like: an end that folds, a frame that gives, or a skin that bursts. */
  function crack() {
    const e = end(), g = B.g, NP = g.NP, at = e.at; x[test] = e.x; sol = F.run(B, test, e.x); broken = { x: e.x, t: ctx.calm ? 1 : 0, t0: performance.now(), kind: 'fold', z: at.z }; going = null; lift(0, 0);
    if (test === 'pump') { let i = 0; while (i < g.bay.length - 1 && g.st[i + 1].z < at.z + 1e-6) i++; let k = Math.floor((at.arc || 0) * NP) % NP; if (g.st[i].p[2 * k] < 0) k = NP - 1 - k; Object.assign(broken, { kind: 'burst', bay: Math.max(2, i), k }); }
    else if (at.frame != null && !/soft/.test(e.what)) { broken.kind = 'crush'; const m = sol.ringMove[at.frame]; let top = 1e-9; for (let k = 0; k < 2 * NP; k++) top = Math.max(top, Math.abs(m[k])); broken.shape = m.map((v) => 0.19 * v / top); broken.frame = at.frame; const ring = field('stress', sol).ring; broken.snap = 0; for (let k = 0; k < NP; k++) if (ring(at.frame, k) > ring(at.frame, broken.snap)) broken.snap = k; }
    if (test !== 'pump') { let i = 0; while (i < g.st.length - 2 && g.st[i + 1].z < at.z - 1e-6) i++; const M = sol.beam.M[2 * i + 1] || sol.beam.M[2 * i], crushed = broken.kind === 'crush', tail = crushed || at.z > B.pl.fs + 0.05, z = Math.max(g.st[1].z, Math.min(g.st[g.st.length - 2].z, at.z)), q = g.st[i], y = M > 0 ? Math.max(...q.p.filter((_, k) => k % 2)) : Math.min(...q.p.filter((_, k) => k % 2)); broken.fold = { z, y, tail, h: Math.max(...q.p.filter((_, k) => k % 2)) - Math.min(...q.p.filter((_, k) => k % 2)), wait: crushed ? 0.3 : 0, a: (M > 0 ? 1 : -1) * (crushed ? 0.13 : tail ? 0.2 : -0.16) }; }
    settle(); paint(); readout();
  }
  /** A body whose gear frame has given way sinks onto its wheels. */
  function settle() { if (test === 'drop' && broken.kind === 'crush') lift(0, 0.16 * Math.min(1, broken.t / 0.45)); }
  function mend() { broken = null; going = null; lift(0, 0); x[test] = test === 'pull' ? 1 : F.required(B, test).limit / (test === 'pump' ? 1.33 : 1); within(); look(); paint(); readout(); }
  /** Height of the aircraft above the floor, and how far the gear has given way. */
  function lift(h, dip) { const c = ctx.view.craft; if (!c) return; c.grp.position.y = -ctx.view.cg.y + h - dip; home.forEach((q) => { if (q.gear) q.o.position.y = q.p.y + dip; }); }
  /** One drop after another, each from higher up, until the body gives way. */
  function dropping(t) {
    const G = going, e = (t - G.t) / 1000, v = G.list[G.i], h = Math.min(1.1, v * v / (2 * G0)), up1 = 0.4, hang = 0.12, fall = 2 * h / Math.max(0.5, v), hit = 0.34, last = G.i === G.list.length - 1; G.v = v;
    if (e < up1) { const s = e / up1; lift(h * s * s * (3 - 2 * s), 0); show(0.02); } else if (e < up1 + hang) lift(h, 0); else if (e < up1 + hang + fall) { const s = (e - up1 - hang) / fall; lift(h * (1 - s * s), 0); }
    else if (e < up1 + hang + fall + hit) { const s = Math.sin(Math.PI * (e - up1 - hang - fall) / hit); lift(0, 0.75 * B.gear.travel * s); if (last && s > 0.95) { crack(); return; } show(s); } else if (last) { crack(); return; } else { lift(0, 0); G.i++; G.t = t; }
    function show(s) { x.drop = Math.max(0.02, s) * F.gearLoad(B.gear, v); look(); paint(); readout(true); }
  }
  async function sizeIt(quiet) {
    if (sizing) { sizing = false; return; } const my = ++token, old = B.mass.total, stop = () => { sizing = false; readout(); }; mend();
    // the body's own weight changes the loads a little: size it again if it no longer holds them
    for (let round = 0; round < 3 && (!round || short()); round++) {
      const it = F.size(App.current, App.result, air); let step; sizing = true; readout();
      for (;;) { const t = performance.now(); do step = it.next(); while (!step.done && performance.now() - t < 25); if (step.done) break; $('body-size').textContent = step.value.best ? `Best so far ${nf(step.value.best.mass)} kg` : 'Trying sizes'; await wait(); if (!on || !sizing || my !== token) { stop(); return; } }
      stop(); if (!step.value) { ctx.toast('No body in the workshop carries these loads. Add frames or stringers, or change the material.'); return; } edit(step.value.set, false, true);
    }
    mend(); const now = B.mass.total; if (quiet !== true) ctx.toast(Math.abs(now - old) < 0.5 ? `These are already the lightest sizes for this layout: ${nf(now)} kg.` : `Lightest sizes for ${value('bdStr')} stringers and ${B.g.frames.length} frames: ${nf(now)} kg (was ${nf(old)} kg).`);
  }
  const studyKey = () => outside() + value('bdMat') + value('bdPress') + value('bdGear');
  /** Weighs the lightest body that carries the loads for a few numbers of stringers, with few and many frames. */
  async function compare() {
    if (study && study.run) { study.run = false; readout(); return; } mend(); const my = study = { key: studyKey(), run: true, list: [], total: TRY.str.length * TRY.frames.length }; if (!$('lab').classList.contains('charts')) $('lab-more').click(); sideHtml(); side(); toggles(); ctx.side.scrollTop = 0; readout();
    const it = F.layouts(App.current, App.result, air, TRY.str, TRY.frames); for (;;) { const t = performance.now(); let q; do { q = it.next(); if (q.done) break; if (q.value) { my.list.push(q.value); if (on && study === my) lay(); } } while (performance.now() - t < 25); if (q.done) break; await wait(); if (!on || study !== my || !my.run) { my.run = false; if (on && study === my) lay(); return; } }
    my.run = false; lay(); readout();
  }
  function lay() {
    const el = $('body-lay'); if (!el || !study) return; const ok = study.list.filter((q) => q.mass), here = { x: B.g.frames.length, y: B.mass.total }, low = ok.length ? Math.min(...ok.map((q) => q.mass)) : here.y, best = ok.find((q) => q.mass === low), lo = Math.floor(Math.min(low, here.y) * 0.95 / 5) * 5, cut = Math.max(1.7 * low, Math.min(here.y, 2 * low)), dots = ok.filter((q) => q.mass <= cut), hi = Math.max(1.1 * low, Math.min(here.y, cut), ...dots.map((q) => q.mass)) * 1.03; el.dots = dots;
    ctx.plot(el, { title: 'Weight of the body against the number of frames, for three numbers of stringers', x: { min: 7, max: 34, n: 6, d: 0, unit: ' frames', name: 'With' }, y: { min: lo, max: hi, n: 4, d: 0, f: (q) => `${nf(q)} kg`, name: 'Weight' }, series: TRY.str.map((n, i) => ({ name: `${n} stringers`, cls: LINES[i], pts: ok.filter((q) => q.str === n).map((q) => [q.frames, q.mass]) })), dots: dots.map((q) => ({ x: q.frames, y: q.mass, cls: LINES[TRY.str.indexOf(q.str)] })).concat({ x: here.x, y: here.y, cls: 'here' }) });
    $('body-lay-t').textContent = study.run ? `Sized ${study.list.length} of ${study.total} bodies.` : best ? `Lightest of these: ${best.str} stringers and ${best.frames} frames, ${nf(low)} kg. Your body, the ring, weighs ${nf(here.y)} kg. Click a point to build that body.` : 'No body in this material carries the loads.';
  }
  function take(e) { const el = $('body-lay'), box = el.getBoundingClientRect(), px = (e.clientX - box.left) * el.viewBox.baseVal.width / box.width, py = (e.clientY - box.top) * el.viewBox.baseVal.height / box.height; let best = null, d = 26; el.querySelectorAll('.dot').forEach((c, i) => { const q = el.dots[i], r = Math.hypot(c.cx.baseVal.value - px, c.cy.baseVal.value - py); if (q && r < d) { d = r; best = q; } }); if (!best) return; edit(best.set, false); if (short()) sizeIt(true); ctx.toast(`Built with ${best.str} stringers and ${best.frames} frames: ${nf(best.mass)} kg.`); }
  /** One change to the body, with the mass it brings. A change of its parts is shown from the inside. */
  function edit(set, live, stay) { broken = null; lift(0, 0); if (!stay && skin && Object.keys(set).some((k) => LAYOUT.includes(k))) { skin = false; if (what === 'buckle') what = 'stress'; toggles(); } drag = !!live; App.set(Object.assign({ bdMass: extra(set) }, set), live); drag = false; }
  const short = () => Object.keys(ends).some((c) => ends[c].x < F.required(B, c).ultimate);
  function tick(t) {
    if (!on) return; raf = requestAnimationFrame(tick); clock = t / 1000; mark();
    if (going && test === 'drop') dropping(t); else if (going) { const e = (t - going.t) / 1000, s = Math.min(1, e / 3.2), top = end().x; x[test] = going.from + (top - going.from) * s * (0.6 + 0.4 * s); if (s >= 1) { crack(); return; } look(); paint(); const near = x[test] / top; if (near > 0.8) { const a = 0.012 * (near - 0.8) * 5; grp.position.set(a * Math.sin(clock * 83) * 0.5, a * Math.sin(clock * 90), 0); } readout(true); }
    else if (broken && broken.t < 1 && !ctx.calm) { broken.t = (t - broken.t0) / 1000; settle(); paint(); }
  }

  // -------------------------------------------------------------- read-outs
  function readout(brief) {
    if (!on || !B || !sol) return; if (grp && !going) grp.position.set(0, 0, 0); const mass = ['Body weighs', nf(B.mass.total), 'kg'], b1 = $('body-go'), b2 = $('body-size'), b3 = $('body-comp');
    b1.textContent = none() ? 'Fit a pressure cabin' : broken ? 'Build it again' : going ? TESTS[test].busy : TESTS[test].go; b1.disabled = !!going; if (!sizing) b2.textContent = 'Size it'; b3.textContent = study && study.run ? 'Stop comparing' : 'Compare layouts';
    if (none()) { ctx.tag.classList.remove('grounded'); ctx.read.innerHTML = `<h2>No pressure cabin</h2><p class="t-second">The air in this cabin is as thin as the air outside, as in most light aircraft. Fit a pressure cabin to see what it asks of the body.</p>${ctx.rows([mass])}`; dials(); peaks(); return; }
    const e = end(), q = F.required(B, test), v = load(), share = Math.min(1, v / e.x), fails = Object.keys(ends).filter((c) => ends[c].x < 0.995 * F.required(B, c).ultimate), weak = fails.includes(test), other = fails.find((c) => c !== test), limit = test === 'pump' ? B.press : q.limit, tall = Math.max(e.x, q.ultimate) * 1.05; ctx.tag.classList.toggle('grounded', !!broken || (weak && !going));
    const spot = `${nf(e.at.z, 1)} m from the nose`, L = sol.load, head = { pull: `Pulling ${named(v)}`, drop: `Landing at ${named(v)}`, pump: `${named(v)} in the cabin` }[test], place = { pull: `${nf(App.result.vn.va / KT)} kt, ${nf(B.W / G0)} kg, ${B.press && L ? `${nf(L.p / 1e3)} kPa inside, ` : ''}${F.MOMENTS[sol.moment] || ''}`, drop: `${nf(B.W / G0)} kg, the wing still lifts two thirds`, pump: test === 'pump' && `Feels like 2,400 m up to a height of ${nf(Math.round(F.heightFor(B.press, 2400) / 100) * 100)} m` }[test];
    ctx.read.innerHTML = `<h2>${broken ? `${test === 'pump' ? 'Burst' : 'Broke'} at ${named(broken.x)}` : head}</h2><p class="t-place">${place}</p>` + (broken ? `<p class="t-fault">First to go: ${e.what}, ${spot}. The rules ask for ${named(q.ultimate)}.</p>` : weak && !going ? `<p class="t-fault">Too weak. It breaks at ${named(e.x)}; the rules ask for ${named(q.ultimate)}.</p>` : other && !going ? `<p class="t-fault">Fine here, but too weak for the test “${TESTS[other].tab}”.</p>` : '') +
      `<div class="t-score"><span>Share of the breaking load</span><strong>${nf(100 * share)}<small> %</small></strong><div class="bar"><i style="width:${Math.min(100, 100 * v / tall)}%"></i>${[[limit, 'Highest load in service'], [q.ultimate, 'Load the rules ask for']].map(([z, t]) => `<b class="tick flat" title="${t}" style="left:${100 * z / tall}%"></b>`).join('')}</div></div>` +
      ctx.rows([['In service', amount(limit), unit[test]], ['Rules ask for', amount(q.ultimate), unit[test]], ['Breaks at', amount(e.x), unit[test]], ...(test === 'pull' ? [['Wing breaks at', wingAt ? nf(wingAt, 1) : '…', 'g']] : []), ['Weakest part', e.what],
        ...(test === 'pull' ? [[L.tail < 0 ? 'Tail pushes down' : 'Tail pushes up', nf(Math.abs(L.tail) / 1e3, 2), 'kN']] : test === 'drop' ? [['Wheels carry', nf(L.n - B.gear.lift, 1), '× weight'], ['Felt in the cabin', nf(L.n, 1), 'g']] : [['Hoop stress, at most', nf(Math.max(...sol.hoop.map((h) => Math.max(...h))) / 1e6), 'MPa']]), ...(test === 'pump' ? [] : [['Tail moves', nf(1e3 * Math.abs(sol.w[sol.w.length - 1]), 1), 'mm']]), mass]);
    if (!going) peaks(); dials(brief);
  }
  function dials(only) {
    const set = (id, v, t, top) => setSlider($(id), v, t, top), i = $('body-x'); if (i) { const e = end(); i.disabled = none(); i.closest('li').querySelector('label').textContent = { pull: 'Load', drop: 'Sink rate', pump: 'Pressure' }[test]; if (e) { const top = +measure[test](e.x).toFixed(2); set('body-x', Math.min(top, measure[test](load())), named(load()), top); } else { i.value = 0; $('body-x-o').textContent = 'none'; } } if (only) return;
    const g = B.g, mm = (k, d) => set(`body-${k}`, value(k), `${nf(value(k), d || 0)} mm`); set('body-bdStr', value('bdStr'), value('bdStr') ? nf(value('bdStr')) : 'none'); const free = Math.max(...g.bay); set('body-bdFrames', g.frames.length, `${g.frames.length}, max. ${nf(100 * free)} cm`); set('body-bdGear', value('bdGear'), `${nf(100 * value('bdGear'))} cm`); set('body-bdPress', value('bdPress'), value('bdPress') ? `${nf(value('bdPress'))} kPa` : 'none');
    mm('bdSkin', 1); mm('bdFrame'); set('body-bdStrA', Math.log(Math.max(10, value('bdStrA'))), value('bdStr') ? `${nf(value('bdStrA'))} mm²` : 'none'); if ($('body-bdStrA')) $('body-bdStrA').disabled = !value('bdStr'); set('body-bdCap', Math.log(value('bdCap')), `${nf(value('bdCap'))} mm² caps`); $('body-mat').value = value('bdMat');
  }
  function peaks() { const el = $('body-peaks'); if (!el) return; $('body-at').textContent = sol.idle ? 'rest' : named(load()); el.querySelectorAll('[data-see]').forEach((b) => { const k = b.dataset.see, t = sol.idle ? { v: 0 } : highest(field(k, sol), true); b.children[1].textContent = say(k, t.v); b.children[2].textContent = t.name && Math.abs(t.v) > 1e-6 ? `${t.name}, ${nf(t.z, 1)} m from the nose` : ''; }); }
  function side() {
    if (!on || !B || !$('body-m')) return; lay(); const z = B.g.st.map((q) => q.z), s = none() ? null : F.run(B, test, F.required(B, test).limit), cls = LINES;
    if (test !== 'pump') { const runs = test === 'pull' ? Object.keys(F.MOMENTS).map((m) => [m, F.run(B, 'pull', F.required(B, 'pull').limit, m)]) : [['', s]], pts = (r) => r.beam.M.reduce((a, M, i) => { a.push([z[(i + 1) >> 1], M / 1e3]); return a; }, [[0.9 * z[0], 0]]), all = runs.flatMap(([, r]) => pts(r).map((p) => p[1])), hi = Math.max(0, ...all), lo = Math.min(0, ...all), pad = 0.08 * (hi - lo);
      ctx.plot($('body-m'), { title: 'Bending moment along the body', x: { min: 0, max: Math.ceil(App.current.fusLength), n: 5, d: 0, unit: ' m from the nose', name: 'At' }, y: { min: lo - pad, max: hi + pad, n: 4, d: 0, f: (q) => `${nf(q, 1)} kNm`, name: 'Moment' }, series: runs.map(([m, r], i) => ({ name: m ? { start: 'Start', hold: 'Held', stop: 'Stop' }[m] : 'Moment', cls: cls[i], pts: pts(r) })), refs: [{ x: B.pl.fs, text: 'wing' }] }); }
    else if (s) { const f = B.g.frames[Math.max(1, B.g.frames.findIndex((q) => q.z > B.pl.fs) - 1)], i = B.g.frames.indexOf(f), n = B.g.NP, h = s.hoop[f.st], pts = Array.from({ length: n / 2 + 1 }, (_, k) => [360 * k / n, h[k] / 1e6]), hi = Math.max(...pts.map((p) => p[1])); ctx.plot($('body-m'), { title: 'Hoop stress round the cabin', x: { min: 0, max: 180, n: 4, d: 0, unit: '° from the crown', name: 'At' }, y: { min: 0, max: hi * 1.15, n: 4, d: 0, f: (q) => `${nf(q)} MPa`, name: 'Stress' }, series: [{ name: `Frame ${i + 1}`, cls: 'new', pts }] }); }
    const p = B.mass.part, top = Math.max(...PARTS.map(([k]) => p[k])); $('body-mass').innerHTML = PARTS.filter(([k]) => p[k] > 0.05).map(([k, l]) => `<li><span>${l}</span><i style="--w:${(100 * p[k] / top).toFixed(1)}%"></i><b>${nf(p[k], p[k] < 9.95 ? 1 : 0)} kg</b></li>`).join(''); $('body-stat').textContent = `Raymer’s statistics give ${nf(F.statistic(App.current, App.result, B))} kg for a fuselage of this size, with its doors and windows.`;
  }
  function sideHtml() {
    const c = { pull: ['Bending moment at the highest load in service', [['new', 'Pull begins'], ['old', 'Held'], ['third', 'Stops']]], drop: ['Bending moment at the sink rate of the rules', []], pump: ['Hoop stress from crown to keel, at 1.33 times the pressure in service', []] }[test];
    ctx.side.innerHTML = `${study ? `${ctx.figure('body-lay', 'Weight of the body in kg by number of frames, each body sized for the same loads', 200)}${ctx.legend(TRY.str.map((n, i) => [LINES[i], `${n} stringers`]))}<p class="lab-note wing-lay-t" id="body-lay-t" role="status"></p>` : ''}<p class="lab-h">Highest in the whole body at <span id="body-at"></span></p><div class="wing-top" id="body-peaks" role="group" aria-label="Highest values, and what the colours show">${Object.entries(SEE).map(([k, q]) => `<button type="button" data-see="${k}"><span>${q.name}</span><b></b><small></small></button>`).join('')}</div><p class="lab-h">Colour scale ends at</p><div class="fix wing-scale" role="group" aria-label="Colour scale ends at"><button type="button" data-bk="0">This load</button><button type="button" data-bk="1">Breaking load</button></div>${test === 'pump' && !B.press ? '<svg id="body-m" hidden></svg>' : ctx.figure('body-m', c[0], 160) + (c[1].length ? ctx.legend(c[1]) : '')}<p class="lab-h">Weight of the body</p><ul class="lab-bars" id="body-mass"></ul><p class="lab-note" id="body-stat"></p><p class="lab-note">Beam theory on the real cross-section, with buckled skin, stringers and frames checked by textbook methods. It does not show the local stress round windows and doors, or where the wing is joined on: the skin is taken as closed there. Fatigue and rudder loads are left out. An estimate for learning, not for building.</p>`;
  }
  function setTest(t) { if (t === test && !broken) return; broken = null; going = null; lift(0, 0); test = t; if (what === 'hoop' && t !== 'pump') what = 'stress'; if (t === 'pump' && B.press && x.pump == null) x.pump = B.press; within(); look(); sideHtml(); toggles(); paint(); readout(); side(); }
  function toggles() { const is = (a, f) => document.querySelectorAll(`[data-${a}]`).forEach((b) => b.setAttribute('aria-pressed', f(b.dataset[a]))); ctx.key.hidden = none(); is('see', (v) => v === what); is('bk', (v) => (v === '1') === whole); is('bt', (v) => v === tab); is('bv', (v) => v === test); is('bs', (v) => (v === '1') === skin); is('bb', (v) => +v === big); }
  function controls() {
    const pages = { layout: () => ctx.dial('body-bdStr', 'Stringers', 0, 32, 2) + ctx.dial('body-bdFrames', 'Frames', 7, 40, 1) + ctx.dial('body-bdGear', 'Gear travel', 0.1, 0.5, 0.01) + ctx.dial('body-bdPress', 'Cabin pressure', 0, 60, 1), sizes: () => ctx.dial('body-bdSkin', 'Skin', 0.5, 3, 0.1) + ctx.dial('body-bdStrA', 'Stringer', Math.log(10), Math.log(200), 0.01) + ctx.dial('body-bdFrame', 'Frame depth', 15, 140, 5) + ctx.dial('body-bdCap', 'Strong frames', Math.log(30), Math.log(2000), 0.01) }, group = (label, key, list) => `<div class="fix" role="group" aria-label="${label}">${list.map(([v, t]) => `<button type="button" data-${key}="${v}">${t}</button>`).join('')}</div>`;
    ctx.tray.innerHTML = `<div class="lab-dials"><ul id="body-dials"></ul></div><div class="lab-dials lab-row"><label class="lab-sel">Material <select id="body-mat">${Object.entries(S.MATERIALS).map(([k, m]) => `<option value="${k}">${m.name}</option>`).join('')}</select></label>${group('Sliders for', 'bt', [['layout', 'Layout'], ['sizes', 'Sizes']])}${group('Test', 'bv', Object.entries(TESTS).map(([k, t]) => [k, t.tab]))}${group('Show', 'bs', [['1', 'Skin'], ['0', 'Inside']])}${group('Deformation', 'bb', [['1', 'True bend'], ['20', '20 times']])}</div>`;
    page = () => { $('body-dials').innerHTML = ctx.dial('body-x', 'Load', 0, 10, 0.01) + pages[tab](); $('body-x').addEventListener('input', (e) => { broken = null; const v = +e.target.value, top = +e.target.max; x[test] = test === 'drop' ? F.gearLoad(B.gear, v) : test === 'pump' ? v * 1e3 : v; soon(() => { if (v >= top - 0.006) { crack(); return; } look(); paint(); readout(); }); }); $('body-dials').querySelectorAll('input:not(#body-x)').forEach((i) => { const k = i.id.slice(5), get = () => (k === 'bdStrA' || k === 'bdCap' ? Math.round(Math.exp(+i.value)) : +i.value); i.addEventListener('input', () => { const v = get(); soon(() => edit({ [k]: v }, true)); }); i.addEventListener('change', () => edit({ [k]: get() }, false)); }); if (B) dials(); }; page();
    ctx.act.innerHTML = '<button type="button" class="b-run" id="body-go">Pull until it breaks</button><button type="button" class="b-board" id="body-size">Size it</button><button type="button" class="b-board b-level" id="body-comp">Compare layouts</button>'; $('body-go').addEventListener('click', go); $('body-size').addEventListener('click', sizeIt); $('body-comp').addEventListener('click', compare); $('body-mat').addEventListener('change', (e) => edit({ bdMat: e.target.value }, false, true)); ctx.tray.addEventListener('click', press); ctx.side.addEventListener('click', pick);
    ctx.key.innerHTML = `<div class="fix see" role="group" aria-label="What the colours show">${Object.entries(SEE).map(([k, q]) => `<button type="button" data-see="${k}">${q.name}</button>`).join('')}</div><div class="ck"></div>`; ctx.key.addEventListener('click', see); $('lab').append(flag, tip); sideHtml();
  }
  function press(e) { const q = (k) => e.target.closest(`[data-${k}]`), t = q('bt'), v = q('bv'), s = q('bs'), b = q('bb'); if (t && t.dataset.bt !== tab) { tab = t.dataset.bt; page(); toggles(); } if (v) setTest(v.dataset.bv); if (s) { skin = s.dataset.bs === '1'; if (!skin && what === 'buckle') what = 'stress'; toggles(); paint(); readout(); } if (b) { big = +b.dataset.bb; toggles(); paint(); } }
  function see(e) { const b = e.target.closest('[data-see]'); if (!b) return; what = b.dataset.see; if (['buckle', 'hoop', 'shear'].includes(what)) skin = true; tip.hidden = true; toggles(); paint(); readout(); }
  function pick(e) { if (e.target.closest('#body-lay')) { take(e); return; } see(e); const k = e.target.closest('[data-bk]'); if (k) { whole = k.dataset.bk === '1'; toggles(); paint(); } }
  const hover = ctx.perFrame(), point = (e) => { const q = { x: e.clientX, y: e.clientY, buttons: e.buttons, touch: e.pointerType === 'touch', gone: e.type === 'pointerleave' }; hover(() => probe(q)); }; let page = () => {};
  function refresh() { work(); build(); toggles(); paint(); readout(); side(); }
  /** After an edit, here or in the hangar. */
  function changed() { if (!on || !App.result) return; if (study && study.key !== studyKey()) { study = null; } broken = null; going = null; const had = !!B.press; home = []; work(); if (had !== !!B.press || !study === !!$('body-lay')) sideHtml(); if (B.press) x.pump = B.press; Object.keys(ends).forEach((c) => { x[c] = Math.min(x[c], ends[c].x); }); look(); build(); toggles(); paint(); readout(); side(); }
  /** Looks at the body from the side and a little from ahead; the tailplane may run out of the picture, the arrow on the wing may not. */
  function camera(cut) { ctx.frame({ from: [0.98, 0.34, -0.62], door: ctx.door(), part: (p) => p.clone().setX(Math.max(-1.3, Math.min(1.3, p.x))), also: B && !small.matches ? [new THREE.Vector3(0, B.pl.sh.topZ(B.pl.fs) + 1.15, B.pl.fs)] : [] }, cut); }
  return {
    open() { on = true; broken = going = null; x = { pull: 1, drop: null, pump: null }; if (study && study.key !== studyKey()) study = null; ctx.world.dim(true); ctx.view.setOption('liftMode', 'off'); B = null; ctx.read.innerHTML = '<h2>Building the body</h2>'; controls(); camera(false); setTimeout(() => { if (on) { refresh(); camera(false); } }, 30); raf = requestAnimationFrame(tick); canvas().addEventListener('pointermove', point); canvas().addEventListener('pointerleave', point); },
    close() { if (study && study.run) study = null; restore(); on = false; token++; sizing = false; going = broken = null; cancelAnimationFrame(raf); canvas().removeEventListener('pointermove', point); canvas().removeEventListener('pointerleave', point); flag.remove(); tip.remove(); tags.forEach((t) => t.remove()); tags.clear(); ctx.key.hidden = true; ctx.key.removeEventListener('click', see); clear(); ctx.world.dim(false); ctx.tray.removeEventListener('click', press); ctx.side.removeEventListener('click', pick); },
    changed() { if (B) changed(); }, redraw() { if (B) side(); }, compare, sizeIt, go, setTest,
    get state() { return { B, sol, ends, test, what, skin, broken, going, study, x, peak, scale, wingAt }; }, set(v) { broken = null; x[test] = v; look(); paint(); readout(); }, see(k) { what = k; toggles(); paint(); readout(); }, inside(v) { skin = !v; toggles(); paint(); readout(); },
  };
}

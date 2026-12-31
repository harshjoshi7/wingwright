/*
 * Test lab, station 3: the structure of the wing. The finite-element model of structure.js under the air loads of
 * lattice.js: how many spars, ribs and stringers and where, contours of stress, strain and deformation at any load
 * factor, the pull to destruction, sizing, layouts compared by weight, vibration and flutter.
 */
import * as THREE from 'three';
import * as Ink from './contour.js?v=20261231b';
import { setSlider } from './slider.js?v=20261231b';
import { Part, together } from '../fly/js/debris.js?v=20261231b';
import { pointsOn, boxesOf, around } from '../fly/js/solid.js?v=20261231b';

const D2R = Math.PI / 180, KT = 0.514444;
const rgb = (h) => [(h >> 16) / 255, (h >> 8 & 255) / 255, (h & 255) / 255], PALE = rgb(0xdfe2d8), DARK = rgb(0x59664f), part = (c) => c.map((v) => v / 255);
const RAMP = Array.from({ length: 10 }, (_, i) => part(Ink.heat((i + 0.5) / 10)));
// What the contours can show. sign: pressed and pulled, blue and red. to: from SI to the unit shown.
const SEE = {
  move: { name: 'Total deformation', unit: 'mm', d: 1, to: 1e3 }, stress: { name: 'Equivalent stress', unit: 'MPa', d: 0, to: 1e-6, high: 'von Mises' }, strain: { name: 'Equivalent strain', unit: 'µε', d: 0, to: 1e6, high: 'millionths' }, used: { name: 'Strength used', unit: '%', d: 0, to: 100, high: 'breaks' },
  along: { name: 'Spanwise stress', unit: 'MPa', d: 0, to: 1e-6, sign: true }, stretch: { name: 'Spanwise strain', unit: 'µε', d: 0, to: 1e6, sign: true }, shear: { name: 'Shear stress', unit: 'MPa', d: 0, to: 1e-6 }, buckle: { name: 'Skin buckling', unit: '×', d: 1, to: 1, high: 'times the buckling load', most: 4 },
};
const METAL = [0.75, 0.77, 0.72];
/** A square from 0 to 1 with an eight-sided hole, as corners of triangles. */
const FLANGE = 0.015, RISE = 0.014;      // half width of a drawn rib flange and its height above the skin line, m
const RING = (() => { const C = [[0, 0], [1, 0], [1, 1], [0, 1]], H = Array.from({ length: 8 }, (_, i) => { const a = (i * 45 - 157.5) * Math.PI / 180; return [0.5 + 0.31 * Math.cos(a), 0.5 + 0.31 * Math.sin(a)]; }); return C.flatMap((c, i) => { const d = C[(i + 1) % 4], p = H[2 * i], q = H[2 * i + 1], r = H[(2 * i + 2) % 8]; return [c, p, q, c, r, q, c, d, r]; }); })();
const PARTS = [['caps', 'Spar caps'], ['webs', 'Spar webs'], ['skin', 'Skin'], ['stringers', 'Stringers'], ['ribs', 'Ribs'], ['strut', 'Strut'], ['secondary', 'Flaps, tips, nose']];
const SET = ['stMat', 'stSkin', 'stWeb', 'stCap', 'stStr', 'stStrA', 'stRib', 'stRibs', 'stSpars', 'stFront', 'stRear', 'stStrut'], LAYOUT = ['stSpars', 'stRibs', 'stStr', 'stFront', 'stRear'], TRY = { spars: [1, 2, 3], ribs: [6, 9, 12, 16, 20, 25, 31] }, LINES = ['new', 'old', 'third'];

export function createWing(ctx) {
  const { App, $, nf } = ctx, A = window.WWAnalysis, S = window.WWStructure, P = window.WW_PRESETS, F = window.WWField, frame = ctx.perFrame();
  let on = false, token = 0, key = '', busy = false, raf = 0, lat = null, st = null, res = null;      // res: { up, down, points, dyn }
  let n = 1, view = 'load', what = 'stress', whole = false, skin = true, big = 1, mode = 0, grp = null, mesh = null, ribs = null, bars = null, mat = null, scale = null, peak = null, tops = {}, broken = null, pulling = null, sizing = false, clock = 0, tab = 'layout', study = null, over = null, held = null;      // study: layouts compared by weight; over, held: the spar under the pointer, and the one being moved
  const wait = () => new Promise((f) => setTimeout(f, 0));

  // --------------------------------------------------------------- numbers
  const designKey = () => { const { foil, ...c } = App.current; return JSON.stringify([c, foil]); };
  /** Solves the wing at a few load factors up to where it breaks, upwards and downwards; the page reads between them. */
  async function analyse(quick) {
    const k = designKey(); if (k === key && res) return; key = k; const my = ++token, ac = Object.assign({}, App.current), r = App.result; busy = true;
    if (!lat || lat.key !== shapeKey()) { lat = A.lattice(ac, r); lat.key = shapeKey(); } st = A.structure(ac, r); build();
    const v = r.vn, point = (c) => ({ n: c.n, u: c.sol.u, quad: c.res.quad.map((x) => 1 / x), rod: c.res.rod.map((x) => 1 / x), strut: c.sol.strut ? strutUse(c) : 0, shape: c.shape, buckled: c.sol.buckled, f: S.nodal(st.M, c.sol), k: 1, pull: c.sol.strut ? c.sol.strut.sigma : 0 });
    const zero = { n: 0, u: new Float64Array(3 * st.M.nodes.length), quad: st.M.quads.map(() => 0), rod: st.M.rods.map(() => 0), strut: 0, shape: st.M.ys.map((y) => ({ y, h: 0, twist: 0 })), f: null, k: 0, pull: 0 }; tops = {};
    // one solution first, so that the wing never leaves the window while the rest is worked out
    { const was = res && res.up;
      const q = Math.max(1, res && res.up ? res.up.n : 1.5 * v.nPos), run = (n) => A.loadCase(ac, lat, st, v.va, n, { rigid: true }); let c = run(q); if (Math.abs(c.res.ultimate - 1) > 0.2) c = run(q * Math.max(0.3, Math.min(2.5, c.res.ultimate)));
      const p = point(c); res = { up: { n: c.n * c.res.ultimate, what: c.res.what, at: c.res.at, bowed: !!(was && was.bowed), bow: NaN }, down: null, points: [scaled(p, -1), zero, p], dyn: null }; if (n > 0.3 && n < 0.8 * p.n) res.points.splice(2, 0, point(run(n))); paint(); readout(); if (quick) { busy = false; return; } await wait(); if (my !== token) return;
    }
    // breaking load each way; where the spars outlast the stringers, also the load at which the first stringer bows
    const search = async (sign, guess, strict) => { const it = A.toBreak(ac, lat, st, v.va, sign, Math.max(1, Math.abs(guess)), strict); for (;;) { const q = it.next(); if (q.done) return q.value; await wait(); if (my !== token) return null; } };
    const limit = async (sign) => {
      const b = await search(sign, sign > 0 ? (res && res.up ? res.up.n : 1.5 * v.nPos) : 1.5 * v.nNeg); if (!b) return null; const c = b.sol, bowed = !!c.sol.bowed, first = bowed ? await search(sign, 0.7 * c.n, true) : b; if (!first) return null;
      return { n: c.n, what: b.what, at: b.at, eta: bowed ? null : c.sol.eta, bowed, bow: first.n, p: point(c) };
    };
    const up = await limit(1); if (!up || my !== token) return; const down = await limit(-1); if (!down || my !== token) return; const pts = [down.p, zero, up.p];
    res = { up, down, points: pts.slice(), dyn: null }; tops = {}; paint(); readout();
    for (const [e, f] of [[up, 0.75], [up, 0.45], [up, 0.2], [down, 0.5]].concat(up.bowed ? [[up, 0.98 * up.bow / up.n]] : [])) { const c = A.loadCase(ac, lat, st, v.va, e.n * f, { eta: f > 0.4 ? e.eta : null }); if (my !== token) return; pts.push(point(c)); res.points = pts.slice().sort((a, b) => a.n - b.n); await wait(); if (my !== token) return; }
    res.dyn = A.dynamics(ac, lat, st, 2 * v.vd); busy = false; paint(); readout(); side();
  }
  const shapeKey = () => { const c = Object.assign({}, App.current); SET.concat('stK').forEach((k) => delete c[k]); return JSON.stringify(c); };
  /** Largest load factors in service, up and down: the pilot's limits and gusts at cruise speed. */
  const service = () => { const q = A.corners(App.result).map((c) => c.n); return { up: Math.max(...q), down: Math.min(...q) }; };
  const scaled = (p, f) => ({ n: p.n * f, u: p.u.map((v) => v * f), quad: p.quad, rod: p.rod, strut: p.strut, shape: p.shape.map((s) => ({ y: s.y, h: s.h * f, twist: s.twist * f })), f: p.f, k: p.k * f, pull: p.pull * f });
  function strutUse(c) { const s = c.sol.strut.sigma, m = st.M.strut.mat, l = st.M.strut.L / st.M.strut.rho, fe = Math.PI ** 2 * m.E / (l * l); return Math.abs(s) / (s > 0 ? 0.85 * m.Fu : Math.min(m.Fy, fe)); }
  /** State at load factor q between the solved ones. */
  function state(q) {
    const p = res.points; let i = 0; while (i < p.length - 2 && q > p[i + 1].n) i++; const a = p[i], b = p[i + 1], f = Math.max(-0.2, Math.min(1.3, (q - a.n) / (b.n - a.n))), mix = (x, y) => x + f * (y - x), g = (p, k, j) => (p.f ? p.f[k][j] * (k === 'b' ? Math.abs(p.k) : p.k) : 0);
    return { f: (k, j) => mix(g(a, k, j), g(b, k, j)), pull: mix(a.pull, b.pull), u: (j) => mix(a.u[j], b.u[j]), quad: (j) => mix(a.quad[j], b.quad[j]), rod: (j) => mix(a.rod[j], b.rod[j]), strut: mix(a.strut, b.strut), tip: mix(a.shape[a.shape.length - 1].h, b.shape[b.shape.length - 1].h), twist: mix(a.shape[a.shape.length - 1].twist, b.shape[b.shape.length - 1].twist) };
  }
  /** Mass of the chosen structure over that of the preset's structure in the same wing. */
  function ratio(set) { const ac = Object.assign({}, App.current, set), p = P[App.presetKey], o = {}; SET.forEach((k) => { o[k] = p[k]; }); const m = (c) => A.structure(c, App.result).mass.total; return +(m(ac) / m(Object.assign({}, ac, o))).toFixed(4); }

  // -------------------------------------------------------------- the picture
  function clear() { if (!grp) return; grp.removeFromParent(); grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== mat) o.material.dispose(); }); grp = null; }
  /** Triangles that follow the model: four corners per panel, both wings, and bars for the caps and stringers. */
  function build() {
    clear(); const craft = ctx.view.craft; if (!craft || !st) return; if (!st.bars) { const by = {}; st.M.rods.forEach((r, i) => { (by[r.bay] || (by[r.bay] = [])).push(i); }); st.bars = st.M.quads.map((q) => (q.kind === 'skin' ? (by[q.bay] || []).filter((i) => st.M.rods[i].n.every((k) => q.n.includes(k))) : [])); } [...craft.wingParts, craft.root].forEach((o) => { o.visible = false; }); const M = st.M; grp = new THREE.Group();
    const q4 = M.quads.length, ends = M.nb, count = 2 * (q4 + ends * (2 + open().length)) * 6 + (M.per - 1) * 6, geo = (k) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(k * 3), 3)); g.setAttribute('base', new THREE.BufferAttribute(new Float32Array(k * 3), 3)); g.setAttribute('val', new THREE.BufferAttribute(new Float32Array(k * 4), 4)); g.setAttribute('spot', new THREE.BufferAttribute(new Float32Array(k * 2), 2)); return g; };
    mat = mat || Ink.material(null, true); mesh = new THREE.Mesh(geo(count), mat); mesh.frustumCulled = false;
    const e = 2 * q4 * 8 * 3; const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(e), 3)); mesh.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x1f2a1b, transparent: true, opacity: 0.26 })); mesh.lines.frustumCulled = false;
    ribs = new THREE.Mesh(geo(2 * M.quads.filter((q) => q.kind === 'rib').length * 48), mat); ribs.frustumCulled = false; const nb = 2 * (M.rods.length + 1) * 24; bars = new THREE.Mesh(geo(nb), mat); bars.frustumCulled = false; [mesh, ribs, bars].forEach((m) => { m.castShadow = true; });      // the wing and its broken part lie on the floor with a shadow
    grp.add(mesh, mesh.lines, ribs, bars); craft.grp.add(grp);
  }
  /** Strips of the section behind a single spar: covered for the air only, not part of the model. */
  const open = () => { const M = st.M, out = []; for (let k = 0; k < M.per - 1; k++) if (k < M.skins[0] || k >= M.skins[1]) out.push(k); return out; };
  /** Strength used by a skin panel or by the bars riveted to it, whichever is worse. */
  const worst = (s, i) => st.bars[i].reduce((m, k) => Math.max(m, s.rod(k)), s.quad(i));
  const capital = (t) => t[0].toUpperCase() + t.slice(1), side1 = (q) => (q.top ? 'Upper' : 'Lower');
  const titled = (q) => (q.kind === 'skin' ? `${side1(q)} skin` : q.kind === 'web' ? capital(`${S.sparName(st.M, q.spar)} web`) : q.kind === 'rib' ? `Rib ${st.M.ribs.indexOf(q.st) + 1} of ${st.M.ribs.length}` : q.kind === 'edge' ? 'False spar for the flaps' : `${side1(q)} ${q.kind === 'cap' ? `${S.sparName(st.M, q.spar)} cap` : q.f < st.M.f[st.M.front] ? 'nose stringer' : 'stringer'}`);
  /** Panels that say something about the wing: not the diaphragms between ribs, nor the ribs where a bolt pushes on a single point. */
  const counts = (q) => q.kind !== 'hold' && !(q.kind === 'rib' && (q.st === 0 || (st.M.strut && q.st === st.M.strut.st)));
  /** Quantity k in state s, in its own unit: { quad: four a panel, rod: two a bar, strut }. NaN where it means nothing. */
  function field(s, k) {
    const M = st.M, { E, nu } = M.mat, to = SEE[k].to, eq = S.equal, quad = new Float32Array(4 * M.quads.length).fill(NaN), rod = new Float32Array(2 * M.rods.length).fill(NaN), Es = M.strut ? M.strut.mat.E : E; let strut = NaN;
    if (k === 'move') { const go = M.nodes.map((_, j) => to * Math.hypot(s.u(3 * j), s.u(3 * j + 1), s.u(3 * j + 2))); M.quads.forEach((q, i) => q.n.forEach((j, c) => { quad[4 * i + c] = go[j]; })); M.rods.forEach((r, i) => r.n.forEach((j, e) => { rod[2 * i + e] = go[j]; })); return { quad, rod, strut: M.strut ? go[M.strut.n] : NaN }; }
    if (k === 'used') { M.quads.forEach((q, i) => { if (q.bay != null) quad.fill(to * (skin ? worst(s, i) : s.quad(i)), 4 * i, 4 * i + 4); }); M.rods.forEach((r, i) => rod.fill(to * s.rod(i), 2 * i, 2 * i + 2)); return { quad, rod, strut: M.strut ? to * s.strut : NaN }; }
    const f = s.f, of = { stress: (o) => eq.stress(f('sx', o), f('sy', o), f('t', o)), strain: (o) => eq.strain(f('ex', o), f('ey', o), f('g', o), nu), along: (o) => f('sx', o), stretch: (o) => f('ex', o), shear: (o) => Math.abs(f('t', o)), buckle: (o) => f('b', o) }[k];
    const bar = { stress: (v) => Math.abs(v), strain: (v, e) => Math.abs(v) / e, along: (v) => v, stretch: (v, e) => v / e }[k];
    M.quads.forEach((q, i) => { if (q.kind === 'skin' || (q.kind === 'web' && k !== 'buckle')) for (let c = 0; c < 4; c++) quad[4 * i + c] = to * of(4 * i + c); else if (q.kind === 'rib' && (k === 'stress' || k === 'strain')) for (let c = 0; c < q.n.length; c++) quad[4 * i + c] = to * f('r', 4 * i + c) / (k === 'strain' ? E : 1); });
    if (bar) for (let i = 0; i < rod.length; i++) rod[i] = to * bar(f('rod', i), E); if (M.strut && bar) strut = to * bar(s.pull, Es); return { quad, rod, strut };
  }
  /** Highest value (signed ones: the largest either way) in the parts on show, or in the whole wing: { v, name, y, node }. */
  function highest(v, all) {
    const M = st.M; let top = 0, at = { v: 0, name: '', y: 0, node: 0 }; const see = (x, name, node) => { if (Math.abs(x) > top) { top = Math.abs(x); at = { v: x, name, y: M.nodes[node][1], node }; } };
    M.quads.forEach((q, i) => { if (counts(q) && (all || (q.kind === 'skin') === skin)) q.n.forEach((j, c) => see(v.quad[4 * i + c], titled(q), j)); }); if (all || !skin) M.rods.forEach((r, i) => r.n.forEach((j, e) => see(v.rod[2 * i + e], titled(r), j))); if (M.strut) see(v.strut, 'Strut', M.strut.n); return at;
  }
  /** Colour scale: for the load on show, or one that reaches to the breaking load and stays put. */
  function scaleFor(v, fixed) {
    const Q = SEE[what], { Fy, E } = st.M.mat, pin = { stress: { v: Fy / 1e6, text: 'yields' }, strain: { v: Fy / E * 1e6, text: 'yields' }, buckle: { v: 1, text: 'wrinkles' } }[what]; if (what === 'used') return Ink.rise(F, 100, 10); let top = Math.abs(highest(v).v);
    if (fixed) { const id = what + skin; if (!tops[id]) tops[id] = Math.max(...[res.up, res.down].filter(Boolean).map((e) => Math.abs(highest(field(state(e.n), what)).v))); top = tops[id]; }
    top = Math.min(Math.max(top, 0.5), Q.most || Infinity); return Q.sign ? Ink.scaleOf(F, -top, 0, top, 16) : Ink.rise(F, top, 16, pin);
  }
  function keyed() { const Q = SEE[what], vib = view === 'vibration'; ctx.key.querySelector('.ck').innerHTML = Ink.key(scale, vib ? { name: 'Movement', unit: '%', d: 0, low: 'one way', mid: 'stays still', high: 'the other way' } : { name: Q.name, unit: Q.unit, d: scale.step < 1 ? 1 : 0, low: Q.sign ? 'pressed' : '', mid: 'none', high: Q.sign ? 'pulled' : Q.high || '' }, nf); }
  const V = Array.from({ length: 4 }, () => new THREE.Vector3()), owner = [], cells = []; let shown = null;      // owner, cells: which bar and which rib panel a triangle belongs to
  function paint() {
    if (!on || !grp || !res || !st) return; const M = st.M, Lo = ctx.view.craft.Lo, z0 = M.g.z(0), vib = view === 'vibration' && res.dyn, s = vib ? null : state(broken ? broken.n : n), md = vib ? res.dyn.modes[mode] : null;
    // vibration: tip movement of 9 % of the half span, slowed down so that it can be seen
    const amp = vib ? 0.09 * M.g.half / Math.max(...md.shape.map((q) => Math.abs(q.h) + Math.abs(q.twist) * 0.4)) * Math.sin(clock * 2 * Math.PI * Math.min(1.4, md.hz / 12)) : 0, mul = vib || broken ? 1 : big;
    if (vib) { let top = 0; for (let i = 2; i < md.u.length; i += 3) if (Math.abs(md.u[i]) > Math.abs(top)) top = md.u[i]; const at = (j) => 100 * md.u[3 * j + 2] / top; shown = { quad: new Float32Array(4 * M.quads.length), rod: new Float32Array(2 * M.rods.length), strut: M.strut ? at(M.strut.n) : NaN }; M.quads.forEach((q, i) => q.n.forEach((j, c) => { shown.quad[4 * i + c] = at(j); })); M.rods.forEach((r, i) => r.n.forEach((j, e) => { shown.rod[2 * i + e] = at(j); })); scale = Ink.scaleOf(F, -100, 0, 100, 16); }
    else { shown = field(s, what); peak = highest(shown); scale = scaleFor(shown, whole || pulling || broken); }
    mat.userData.set(scale); keyed(); const own = !vib && what === 'used', val = (v) => (own || !(v === v) ? Ink.PLAIN : v);
    const U = vib ? (j) => md.u[j] * amp : (j) => s.u(j) * mul, X = new Float32Array(M.nodes.length * 3 * 2), nodes = M.nodes.length;
    for (let i = 0; i < nodes; i++) { const p = M.nodes[i], x = p[1] + U(3 * i + 1), y = p[2] + U(3 * i + 2) - z0 + Lo.wingY, z = p[0] + U(3 * i); X[3 * i] = x; X[3 * i + 1] = y; X[3 * i + 2] = z; const o = 3 * (nodes + i); X[o] = -x; X[o + 1] = y; X[o + 2] = z; }
    if (broken) snap(X, nodes);
    const pos = mesh.geometry.attributes.position.array, cs = mesh.geometry.attributes.base.array, vs = mesh.geometry.attributes.val.array, sp = mesh.geometry.attributes.spot.array, lp = mesh.lines.geometry.attributes.position.array; let a = 0, l = 0;
    // f: the four values of the panel, u and t the corner in it; without f the corner shows its colour c
    const xyz = (x, y, z, c, f, u, t) => { const k = a / 3; if (f) { vs.set(f, 4 * k); sp[2 * k] = u; sp[2 * k + 1] = t; } else vs[4 * k] = Ink.PLAIN; pos[a] = x; pos[a + 1] = y; pos[a + 2] = z; cs[a] = c[0]; cs[a + 1] = c[1]; cs[a + 2] = c[2]; a += 3; }, tri = (i, c, f, u, t) => xyz(X[i], X[i + 1], X[i + 2], c, f, u, t), none = (c) => tri(0, c), seg = (i, j) => { lp[l++] = X[i]; lp[l++] = X[i + 1]; lp[l++] = X[i + 2]; lp[l++] = X[j]; lp[l++] = X[j + 1]; lp[l++] = X[j + 2]; };
    const tint = (v) => RAMP[Math.max(0, Math.min(9, Math.floor(v / 10)))], show = (q) => (q.bay == null ? skin && q.st === M.nb && q.kind === 'rib' : skin || q.kind !== 'skin'), bare = open();
    for (let w = 0; w < 2; w++) {
      const o = w * nodes, cut = broken && w === broken.w ? broken.bay : -1;
      M.quads.forEach((q, i) => {
        const id = q.n.map((k) => 3 * (o + k)), gone = !show(q) || (cut >= 0 && q.bay === cut && broken.t > 0.02); let c;
        c = q.bay == null || !own ? (skin ? PALE : DARK) : tint(shown.quad[4 * i]); const v = shown.quad.subarray(4 * i, 4 * i + 4), f = own || !(v[0] === v[0]) ? null : v; if (f && id.length < 4) v[3] = v[0];
        if (gone) { for (let k = 0; k < 6; k++) none(c); } else { tri(id[0], c, f, 0, 0); tri(id[1], c, f, 1, 0); tri(id[2], c, f, 1, 1); if (id.length > 3) { tri(id[0], c, f, 0, 0); tri(id[2], c, f, 1, 1); tri(id[3], c, f, 0, 1); } else for (let k = 0; k < 3; k++) none(c); }
        const outer = q.kind === 'skin' || (!skin && q.kind === 'web'); if (outer && !(cut >= 0 && q.bay === cut && broken.t > 0.02)) { seg(id[0], id[1]); seg(id[3], id[0]); }
      });
      // skin behind a single spar, flaps and ailerons: carried along, not part of the model
      for (let i = 0; i < M.nb; i++) bare.forEach((k) => { if (cut === i || !skin) { for (let j = 0; j < 6; j++) none(PALE); return; } const [p, q, t, u] = [M.N(i, k), M.N(i + 1, k), M.N(i + 1, k + 1), M.N(i, k + 1)].map((j) => 3 * (o + j)); [p, q, t, p, t, u].forEach((j) => tri(j, PALE)); });
      const size = trail(), back = (st1) => { const t = 3 * (o + M.N(st1, 0)), b = 3 * (o + M.N(st1, M.per - 1)), ft = 3 * (o + M.N(st1, M.U(M.front))), fb = 3 * (o + M.N(st1, M.L(M.front))), mx = (X[t] + X[b]) / 2, my = (X[t + 1] + X[b + 1]) / 2, mz = (X[t + 2] + X[b + 2]) / 2, k = size; return [mx + (mx - (X[ft] + X[fb]) / 2) * k, my + (my - (X[ft + 1] + X[fb + 1]) / 2) * k, mz + (mz - (X[ft + 2] + X[fb + 2]) / 2) * k, t, b]; };
      for (let i = 0; i < M.nb; i++) { const p = back(i), q = back(i + 1); if (cut === i || !skin) { for (let k = 0; k < 12; k++) none(PALE); continue; } tri(p[3], PALE); tri(q[3], PALE); xyz(q[0], q[1], q[2], PALE); tri(p[3], PALE); xyz(q[0], q[1], q[2], PALE); xyz(p[0], p[1], p[2], PALE); tri(p[4], PALE); tri(q[4], PALE); xyz(q[0], q[1], q[2], PALE); tri(p[4], PALE); xyz(q[0], q[1], q[2], PALE); xyz(p[0], p[1], p[2], PALE); }
    }
    for (let k = 0; k < M.per - 1; k++) { const r1 = 3 * k, r2 = 3 * (k + 1), l1 = 3 * (nodes + k), l2 = 3 * (nodes + k + 1); [r1, l1, l2, r1, l2, r2].forEach((i) => tri(i, PALE)); }      // over the cabin
    for (; l < lp.length; l++) lp[l] = -99;
    mesh.geometry.attributes.position.needsUpdate = mesh.geometry.attributes.base.needsUpdate = mesh.geometry.attributes.val.needsUpdate = mesh.geometry.attributes.spot.needsUpdate = mesh.lines.geometry.attributes.position.needsUpdate = true;
    // ribs with a hole between every two stringers, and with flanges, which show from above where the ribs are
    const rp = ribs.geometry.attributes.position.array, rc = ribs.geometry.attributes.base.array, rv = ribs.geometry.attributes.val.array, rs = ribs.geometry.attributes.spot.array; let e = 0; cells.length = 0;
    if (!skin) for (let w = 0; w < 2; w++) M.quads.forEach((q, i) => {
      if (q.kind !== 'rib') return; const p = q.n.map((k) => 3 * (w * nodes + k)), f = own || !(shown.quad[4 * i] === shown.quad[4 * i]) ? null : shown.quad.subarray(4 * i, 4 * i + 4); if (f && p.length < 4) f[3] = f[0];
      const put = (u, t) => { const k = e / 3; for (let d = 0; d < 3; d++) { const a0 = X[p[0] + d], a1 = X[p[1] + d], a2 = X[p[2] + d], a3 = p.length > 3 ? X[p[3] + d] : a0; rp[e + d] = (1 - t) * ((1 - u) * a0 + u * a1) + t * (u * a2 + (1 - u) * a3); rc[e + d] = METAL[d]; } if (f) rv.set(f, 4 * k); else rv[4 * k] = Ink.PLAIN; rs[2 * k] = u; rs[2 * k + 1] = t; e += 3; };
      if (p.length < 4) { put(0, 0); put(1, 0); put(1, 1); cells.push(i); } else RING.forEach(([u, t], j) => { put(u, t); if (j % 3 === 2) cells.push(i); });
      const mid = (j, k) => (X[p[j] + 1] + X[p[k] + 1]) / 2, last = p.length - 1; [[0, 1, 0, 0], [last > 2 ? 3 : 0, 2, 1, last > 2 ? 1 : 0]].forEach(([j, k, t1, t0], side) => {
        const out = (mid(0, 1) > mid(last > 2 ? 3 : 0, 2)) === !side ? RISE : -RISE;
        [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]].forEach(([u, q]) => { const m = u ? p[k] : p[j], v = e / 3; rp[e] = X[m] + q * FLANGE; rp[e + 1] = X[m + 1] + out; rp[e + 2] = X[m + 2]; for (let d = 0; d < 3; d++) rc[e + d] = METAL[d]; if (f) rv.set(f, 4 * v); else rv[4 * v] = Ink.PLAIN; rs[2 * v] = u; rs[2 * v + 1] = u ? t1 : t0; e += 3; }); cells.push(i, i);
      });
    });
    ribs.geometry.setDrawRange(0, e / 3); ['position', 'base', 'val', 'spot'].forEach((k) => { ribs.geometry.attributes[k].needsUpdate = true; });
    // caps, stringers and strut as bars
    const bp = bars.geometry.attributes.position.array, bc = bars.geometry.attributes.base.array, bv = bars.geometry.attributes.val.array, bs = bars.geometry.attributes.spot.array; let b = 0; owner.length = 0;
    const bar = (p, q, r, c, v0, v1) => { V[2].subVectors(q, p).normalize(); V[3].set(0, 1, 0); if (Math.abs(V[2].y) > 0.9) V[3].set(0, 0, 1); const h = V[3].clone().cross(V[2]).normalize().multiplyScalar(r), k = V[2].clone().cross(h).normalize().multiplyScalar(r), cr = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, y]) => [p.x + h.x * x + k.x * y, p.y + h.y * x + k.y * y, p.z + h.z * x + k.z * y, q.x + h.x * x + k.x * y, q.y + h.y * x + k.y * y, q.z + h.z * x + k.z * y]); for (let i = 0; i < 4; i++) { const m = cr[i], o = cr[(i + 1) % 4], f = i % 2 ? 1 : 0.86; [[m, 0], [o, 0], [o, 3], [m, 0], [o, 3], [m, 3]].forEach(([e, at]) => { bp[b] = e[at]; bp[b + 1] = e[at + 1]; bp[b + 2] = e[at + 2]; bc[b] = c[0] * f; bc[b + 1] = c[1] * f; bc[b + 2] = c[2] * f; const n4 = 4 * b / 3; bv[n4] = bv[n4 + 3] = val(v0); bv[n4 + 1] = bv[n4 + 2] = val(v1); bs[2 * b / 3] = at ? 1 : 0; b += 3; }); } };
    const P3 = new THREE.Vector3(), Q3 = new THREE.Vector3(), base = Math.sqrt(Math.max(...M.rods.map((r) => r.A)));
    for (let w = 0; w < 2; w++) { const o = w * nodes, cut = broken && w === broken.w ? broken.bay : -1;
      if (!skin) M.rods.forEach((r, i) => { if (cut === r.bay && broken.t > 0.02) return; const p = 3 * (o + r.n[0]), q = 3 * (o + r.n[1]); bar(P3.set(X[p], X[p + 1], X[p + 2]), Q3.set(X[q], X[q + 1], X[q + 2]), Math.max(0.006, 0.026 * Math.sqrt(r.A) / base), own ? tint(shown.rod[2 * i]) : DARK, shown.rod[2 * i], shown.rod[2 * i + 1]); owner.push(i); });
      if (M.strut) { const p = 3 * (o + M.strut.n), f = M.strut.foot, e = cut >= 0 && broken.rod || [X[p], X[p + 1], X[p + 2]]; bar(P3.set((w ? -1 : 1) * f[1], f[2] - z0 + Lo.wingY, f[0]), Q3.set(...e), 0.032, own ? tint(shown.strut) : PALE, vib || what === 'move' ? 0 : shown.strut, shown.strut); owner.push(-1); } }
    bars.geometry.setDrawRange(0, b / 3); bars.geometry.attributes.position.needsUpdate = bars.geometry.attributes.base.needsUpdate = bars.geometry.attributes.val.needsUpdate = bars.geometry.attributes.spot.needsUpdate = true;
    if (peak && !vib) peak.at = [X[3 * peak.node], X[3 * peak.node + 1], X[3 * peak.node + 2]]; mark();
  }
  // ------------------------------------------------ highest value and the reading under the pointer
  const flag = document.createElement('div'), tip = document.createElement('div'); flag.className = 'wing-peak'; tip.className = 'tip air-tip'; flag.hidden = tip.hidden = true;
  const say = (k, v) => `${v < 0 ? '−' : ''}${nf(Math.abs(v), Math.abs(v) < 100 ? SEE[k].d : 0)}\u00a0${SEE[k].unit}`;
  /** Keeps the flag on the highest value while the camera moves. */
  function mark() {
    flag.hidden = !on || !grp || view !== 'load' || !!broken || !!pulling || !peak || !peak.at || Math.abs(peak.v) < 0.05 || !tip.hidden; if (flag.hidden) return; const cv = canvas(), p = grp.localToWorld(at3.fromArray(peak.at)).project(ctx.view.camera), w = cv.clientWidth, h = cv.clientHeight; if (p.z > 1) { flag.hidden = true; return; }
    const text = `Highest: ${say(what, peak.v)}`; if (flag.dataset.text !== text + peak.name) { flag.dataset.text = text + peak.name; flag.innerHTML = `<p><b>${text}</b>${peak.name}</p>`; } const y = (1 - p.y) / 2 * h; flag.style.transform = `translate(${((p.x + 1) / 2 * w).toFixed(1)}px, ${y.toFixed(1)}px)`; const key = ctx.key.getBoundingClientRect(), top = canvas().getBoundingClientRect().top + y; const card = ctx.tag.getBoundingClientRect(), x = canvas().getBoundingClientRect().left + (p.x + 1) / 2 * w, over = x + 170 > card.left && x < card.right; if (over && top > card.top && top < card.bottom) { flag.hidden = true; return; } flag.classList.toggle('low', [key, over ? card : { width: 0 }].some((r) => r.width > 0 && top > r.bottom && top - 84 < r.bottom)); if (flag.classList.contains('low') && key.width && top + 84 > key.top && top < key.top) flag.hidden = true;      // no room for its words either way
  }
  const at3 = new THREE.Vector3(), ray = new THREE.Raycaster(), spot = new THREE.Vector2();
  function probe(e) {
    tip.hidden = true; if (held) return; aim(null); if (!on || !mesh || !res || view !== 'load' || broken || pulling || e.buttons || e.touch || e.gone) return; const box = canvas().getBoundingClientRect(); spot.set(2 * (e.x - box.left) / box.width - 1, 1 - 2 * (e.y - box.top) / box.height); ray.setFromCamera(spot, ctx.view.camera);
    [mesh, ribs, bars].forEach((o) => o.geometry.computeBoundingSphere()); const M = st.M, hit = ray.intersectObjects([mesh, ribs, bars], false)[0]; if (!hit) return;
    const g = hit.object.geometry.attributes.position, P = (i) => new THREE.Vector3().fromBufferAttribute(g, i), w = THREE.Triangle.getBarycoord(hit.object.worldToLocal(hit.point.clone()), P(hit.face.a), P(hit.face.b), P(hit.face.c), new THREE.Vector3()); if (!w) return; let who, read, spar;
    if (hit.object === ribs) { const i = cells[hit.faceIndex], s2 = hit.object.geometry.attributes.spot.array, at = (k) => w.x * s2[2 * hit.face.a + k] + w.y * s2[2 * hit.face.b + k] + w.z * s2[2 * hit.face.c + k], a = at(0), b = at(1); if (i == null) return; who = { name: titled(M.quads[i]), at: M.ys[M.quads[i].st] }; read = (f) => { const v = (k) => f.quad[4 * i + (k === 3 && M.quads[i].n.length < 4 ? 0 : k)]; return (1 - b) * ((1 - a) * v(0) + a * v(1)) + b * (a * v(2) + (1 - a) * v(3)); }; }
    else if (hit.object === bars) { const i = owner[hit.faceIndex >> 3], up = hit.faceIndex % 2 ? w.y + w.z : w.z; if (i == null) return; who = i < 0 ? { name: 'Strut' } : { name: titled(M.rods[i]), bay: M.rods[i].bay, u: up }; if (i >= 0) spar = M.rods[i].spar; read = (f) => (i < 0 ? f.strut : f.rod[2 * i] + up * (f.rod[2 * i + 1] - f.rod[2 * i])); }
    else { const per = 2 * (M.quads.length + (2 + open().length) * M.nb), i = hit.faceIndex < 2 * per ? hit.faceIndex % per >> 1 : -1, q = M.quads[i], c = hit.faceIndex % 2 ? [0, 2, 3] : [0, 1, 2]; if (!q || q.bay == null) return; spar = q.spar; who = { name: titled(q), bay: q.bay, u: c[1] === 1 ? w.y + w.z : w.y }; read = (f) => w.x * f.quad[4 * i + c[0]] + w.y * f.quad[4 * i + c[1]] + w.z * f.quad[4 * i + c[2]]; }
    const s = state(n), list = ['stress', 'strain', 'along', 'stretch', 'shear', 'move', 'buckle', 'used'].map((k) => [k, read(field(s, k))]).filter((r) => r[1] === r[1]); tip.hidden = false; const out = who.at != null ? who.at : who.bay == null ? null : M.ys[who.bay] + who.u * (M.ys[who.bay + 1] - M.ys[who.bay]);
    if (!skin && (spar === 0 || (spar != null && spar === M.spars.length - 1))) aim({ k: spar === 0 ? 'stFront' : 'stRear', p: hit.point.clone() });
    tip.innerHTML = `<p>${who.name}${out == null ? '' : `, ${nf(out, 1)} m out`}</p>${over ? '<p class="do">Drag to move this spar.</p>' : ''}<ul>${list.map(([k, v]) => `<li${k === what ? ' class="now"' : ''}><span>${SEE[k].name}</span><b>${say(k, v)}</b></li>`).join('')}</ul>`;
    const o = $('lab').getBoundingClientRect(); tip.style.left = `${Math.min(o.width - tip.offsetWidth - 8, e.x - o.left + 18)}px`; tip.style.top = `${Math.max(8, Math.min(o.height - tip.offsetHeight - 8, e.y - o.top - tip.offsetHeight / 2))}px`;
  }
  const aim = (q) => { over = q; if (!held) canvas().style.cursor = q ? 'grab' : ''; };
  /** Place along the chord, in chords, under the pointer, at the height where the spar was taken hold of. */
  function chordAt(e) {
    const box = canvas().getBoundingClientRect(), p = new THREE.Vector3(); spot.set(2 * (e.clientX - box.left) / box.width - 1, 1 - 2 * (e.clientY - box.top) / box.height); ray.setFromCamera(spot, ctx.view.camera);
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -held.p.y), p)) return null; grp.worldToLocal(p); const g = st.M.g, y = Math.max(g.y0, Math.min(g.half, Math.abs(p.x))); return (p.z - g.xq(y)) / g.chord(y) + 0.25;
  }
  const value = (k) => (App.current[k] == null ? S.DEFAULTS[k] : App.current[k]), LIMIT = { stFront: [0.1, 0.45], stRear: [0.5, 0.8] };
  function grab(e) { if (!over || e.button || e.pointerType === 'touch' || view !== 'load' || broken || pulling) return; held = over; const f = chordAt(e); if (f == null) { held = null; return; } held.off = value(held.k) - f; held.now = value(held.k); ctx.view.controls.enabled = false; canvas().setPointerCapture(e.pointerId); canvas().style.cursor = 'grabbing'; tip.hidden = true; }
  function drag(e) { if (!held) return; const f = chordAt(e), [a, b] = LIMIT[held.k]; if (f == null) return; const v = Math.max(a, Math.min(b, Math.round(100 * (f + held.off)) / 100)); if (v === held.now) return; held.now = v; edit({ [held.k]: v }, true); }
  function drop() { if (!held) return; const h = held; held = null; ctx.view.controls.enabled = true; aim(null); edit({ [h.k]: h.now }, false); }
  /** One change to the structure, with the mass it brings. A change of layout is shown from the inside. */
  function edit(set, live) { broken = null; if (skin && Object.keys(set).some((k) => LAYOUT.includes(k))) { skin = false; if (what === 'buckle') what = 'stress'; toggles(); } App.set(Object.assign({ stK: ratio(set) }, set), live); }
  const REST = 6, RATE = 60;      // the fall is worked out once, for so many seconds, in so many pictures a second
  /**
   * How the outer part of the wing falls. X: where the nodes are at the break. The part, the rest of the aircraft and the floor are
   * solid (solid.js), so the part folds up, comes down beside the stub and lies there. A strut that held it swings down about its foot.
   */
  function fall(X, nodes) {
    const M = st.M, craft = ctx.view.craft, w = broken.w, side = w ? -1 : 1, up = Math.sign(broken.n), o = w * nodes, first = (broken.bay + 1) * M.per, V3 = (i) => [X[3 * (o + i)], X[3 * (o + i) + 1], X[3 * (o + i) + 2]], floor = craft.Lo.groundY;
    // the part's own axes: along the span, across, and along the chord, so that its boxes lie close to it
    const mid = (s) => { const p = [0, 0, 0]; for (let k = 0; k < M.per; k++) V3(M.N(s, k)).forEach((v, d) => { p[d] += v / M.per; }); return new THREE.Vector3(...p); }, a = mid(broken.bay + 1), b = mid(M.nb), ex = b.clone().sub(a).normalize().multiplyScalar(side), ey = new THREE.Vector3(0, 0, 1).cross(ex).normalize(), ez = ex.clone().cross(ey), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ex, ey, ez)), back = q.clone().invert();
    const local = (p) => new THREE.Vector3(...p).applyQuaternion(back).toArray(), wing = (from, to) => { const P = []; for (let s = from; s <= to; s++) { const top = [], low = []; for (let k = 0; k < M.per; k++) P.push(V3(M.N(s, k))); [[M.U(M.front), 0, top], [M.L(M.front), M.per - 1, low]].forEach(([f, e, l]) => l.push(V3(M.N(s, f)), V3(M.N(s, e)))); const f = top[0].map((v, d) => (v + low[0][d]) / 2), e = top[1].map((v, d) => (v + low[1][d]) / 2), k = trail(); P.push(e.map((v, d) => v + (v - f[d]) * k)); } return P; };
    // between two stations the skin is straight: points on the way keep the boxes closed
    const filled = (from, to) => { const n = wing(from, from).length, P = wing(from, to), out = []; for (let i = 0; i < P.length; i++) { out.push(P[i]); if (i + n < P.length) for (const f of [0.25, 0.5, 0.75]) out.push(P[i].map((v, d) => v + f * (P[i + n][d] - v))); } return out; };
    const boxes = boxesOf(filled(broken.bay + 1, M.nb).flatMap(local), 6), box = around(boxes), c = new THREE.Vector3(...box.c).applyQuaternion(q), L = box.h[0], g = 9.81;
    const turn = 0.75 * Math.sqrt(g / Math.max(1, L)), part = new Part({ half: box.h, least: 0.02, x: c.toArray(), q: q.toArray(), v: [side * (0.45 + 0.1 * L), up * turn * L + 0.6, 2.1], w: [0, 0, side * up * turn], load: 9, boxes: boxes.map((p) => ({ c: p.c.map((v, d) => v - box.c[d]), h: p.h })) });
    // everything else on the floor of the lab: the aircraft without its wings, and what is left of the wing
    const hidden = new Set([...craft.wingParts, craft.root]), list = []; craft.grp.updateMatrixWorld(true); const inv = craft.grp.matrixWorld.clone().invert(); craft.grp.traverse((m) => { if (!m.isMesh || hidden.has(m) || m.parent === grp || m.userData.blur || !m.visible) return; list.push({ position: m.geometry.attributes.position, index: m.geometry.index, m: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld).elements }); });
    const still = (boxes) => ({ fixed: true, x: [0, 0, 0], q: [0, 0, 0, 1], boxes }), walls = [still(boxesOf(pointsOn(list, 0.15), 28))]; if (broken.bay > 0) walls.push(still(boxesOf(filled(0, broken.bay).flat(), 5)));
    let rod = null; if (M.strut && M.strut.st > broken.bay) { const f = M.strut.foot, A = [side * f[1], f[2] - M.g.z(0) + craft.Lo.wingY, f[0]], B = V3(M.strut.n), l = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), flat = Math.hypot(B[0] - A[0], B[2] - A[2]); rod = { A, l, way: [(B[0] - A[0]) / flat, (B[2] - A[2]) / flat], th: Math.asin((B[1] - A[1]) / l), w: 0, low: -Math.asin(Math.min(1, (A[1] - floor - 0.035) / l)) }; }
    const end = (r) => [r.A[0] + r.l * Math.cos(r.th) * r.way[0], r.A[1] + r.l * Math.sin(r.th), r.A[2] + r.l * Math.cos(r.th) * r.way[1]], wall = rod && { fixed: true, x: rod.A, q: [0, 0, 0, 1], boxes: [{ c: [rod.l * 0.48, 0, 0], h: [rod.l * 0.44, 0.035, 0.035] }] }, pose = () => { const d = end(rod).map((v, i) => (v - rod.A[i]) / rod.l); wall.q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(...d)).toArray(); };
    const list1 = [{ part, field: { ground: () => floor } }], frames = [], T = (n) => { frames[n] = { x: [...part.x], q: [...part.q], rod: rod && end(rod) }; }; T(0);
    for (let n = 1; n <= REST * RATE; n++) {
      if (part.still && (!rod || rod.done)) { frames[n] = frames[n - 1]; continue; }
      if (rod && !rod.done) for (let k = 0; k < 4; k++) { const h = 1 / RATE / 4; rod.w -= 1.5 * g / rod.l * Math.cos(rod.th) * h; rod.th += rod.w * h; if (rod.th < rod.low) { rod.th = rod.low; rod.w *= -0.25; if (Math.abs(rod.w) < 0.15) { rod.w = 0; rod.done = true; } } } if (rod) pose();
      together(list1, 1 / RATE, rod && n > 9 ? [...walls, wall] : walls); T(n);
    }
    broken.path = { frames, c: c.toArray(), q0: back, first, walls, wall, part, floor };
  }
  /** Behind the rear spar the section runs on to the trailing edge: how far, in lengths of the box between the spars. */
  const trail = () => { const M = st.M; return (1 - M.f[M.m - 1]) / (M.f[M.m - 1] - M.f[M.front]) * 0.99; };
  /** Moves the outer part of the wing that has broken off, and its strut, to where they are at this time. */
  function snap(X, nodes) {
    if (!broken.path) fall(X, nodes); const { frames, c, q0, first } = broken.path, s = Math.min(frames.length - 1.001, Math.max(0, broken.t * RATE)), i = Math.floor(s), f = s - i, a = frames[i], b = frames[i + 1], x = a.x.map((v, d) => v + f * (b.x[d] - v)), q = new THREE.Quaternion(...a.q).slerp(new THREE.Quaternion(...b.q), f).multiply(q0), v = new THREE.Vector3(), o = broken.w * nodes;
    for (let k = first; k < nodes; k++) { const j = 3 * (o + k); v.set(X[j] - c[0], X[j + 1] - c[1], X[j + 2] - c[2]).applyQuaternion(q); X[j] = x[0] + v.x; X[j + 1] = x[1] + v.y; X[j + 2] = x[2] + v.z; }
    broken.rod = a.rod && a.rod.map((p, d) => p + f * (b.rod[d] - p));
  }

  // -------------------------------------------------------------- the tests
  function pull() {
    if (!res || pulling || busy && !res.down) return; if (broken) { mend(); return; } if (view !== 'load') setView('load'); big = 1; toggles();
    if (ctx.calm) { n = res.up.n; crack(); return; } pulling = { t: performance.now(), from: Math.min(1, n) }; readout();
  }
  function crack() { const at = res.up.at, M = st.M, y = at && at.y != null ? at.y : M.ys[0]; let bay = 0; while (bay < M.nb - 1 && M.ys[bay + 1] < y) bay++; if (at && at.strut) bay = 0; big = 1; broken = { n: res.up.n, bay: Math.min(bay, M.nb - 2), w: 0, t: ctx.calm ? REST : 0, t0: performance.now() }; pulling = null; paint(); readout(); }
  function mend() { broken = null; n = 1; paint(); readout(); }
  async function sizeIt() {
    if (sizing) { sizing = false; return; } sizing = true; mend(); readout(); let step, best = null, last = null; const it = A.size(Object.assign({}, App.current), App.result, { stringers: true });
    for (;;) { const t = performance.now(); do { step = it.next(); if (step.done) break; last = step.value; } while (performance.now() - t < 25); if (step.done) { best = step.value; break; } $('wing-size').textContent = `Trying ${nf(last.set.stSkin, 1)} mm skin, ${nf(2 * last.mass)} kg`; await wait(); if (!on || !sizing) { sizing = false; readout(); return; } }
    sizing = false; if (!best) { ctx.toast('No structure in the workshop carries this wing. Shorten it, thicken the airfoil or change the material.'); readout(); return; }
    const old = 2 * st.mass.total; App.set(Object.assign({}, best.set, { stK: ratio(best.set) }), false); const now = 2 * A.structure(App.current, App.result).mass.total;
    ctx.toast(Math.abs(now - old) < 0.5 ? `This is already the lightest wing that carries the loads: ${nf(now)} kg.` : `Lightest wing that carries the loads: ${nf(now)} kg (was ${nf(old)} kg).`);
  }
  const studyKey = () => shapeKey() + value('stMat') + value('stFront') + value('stRear') + value('stStr');
  /** Weighs the lightest wing that carries the loads for one, two and three spars with few and many ribs. */
  async function compare() {
    if (study && study.run) { study.run = false; study.stopped = true; readout(); return; } if (view !== 'load') setView('load'); mend(); const my = study = { key: studyKey(), run: true, list: [], total: TRY.spars.length * TRY.ribs.length }; if (!ctx.tag.closest('.lab').classList.contains('charts')) $('lab-more').click(); sideHtml(); side(); toggles(); ctx.side.scrollTop = 0; readout();
    const it = A.layouts(Object.assign({}, App.current), App.result, TRY.spars, TRY.ribs);
    for (;;) { const t = performance.now(); let q; do { q = it.next(); if (q.done) break; if (q.value) { my.list.push(q.value); if (on && study === my) lay(); } } while (performance.now() - t < 25); if (q.done) break; await wait(); if (!on || study !== my || !my.run) return; }
    my.run = false; lay(); readout();
  }
  /** The chart of the study: a line for each number of spars, a point for each wing that was sized, a ring for the wing on show. */
  function lay() {
    const el = $('wing-lay'); if (!el || !study) return; const ok = study.list.filter((q) => q.mass), least = Math.min(...ok.map((q) => 2 * q.mass)), here = { x: st.M.ribs.length, y: 2 * st.mass.total }, best = ok.find((q) => 2 * q.mass === least), low = ok.length ? least : here.y;
    const lo = Math.floor(Math.min(low, here.y) * 0.97 / 5) * 5, cut = Math.max(1.55 * low, Math.min(here.y, 2 * low)), shown = ok.filter((q) => 2 * q.mass <= cut), hi = Math.max(1.1 * low, Math.min(here.y, cut), ...shown.map((q) => 2 * q.mass)) * 1.03; el.dots = shown;
    ctx.plot(el, { title: 'Weight of both wings against the number of ribs, for one, two and three spars', x: { min: 4, max: 33, n: 6, d: 0, unit: ' ribs', name: 'With' }, y: { min: lo, max: hi, n: 4, d: 0, f: (q) => `${nf(q)} kg`, name: 'Weight' }, series: TRY.spars.map((n, i) => ({ name: n === 1 ? '1 spar' : `${n} spars`, cls: LINES[i], pts: ok.filter((q) => q.spars === n).map((q) => [q.ribs, 2 * q.mass]) })), dots: shown.map((q) => ({ x: q.ribs, y: 2 * q.mass, cls: LINES[TRY.spars.indexOf(q.spars)] })).concat({ x: here.x, y: here.y, cls: 'here' }) });
    $('wing-lay-t').textContent = study.run ? `Sized ${study.list.length} of ${study.total} wings.` : best ? `Lightest of these: ${best.spars === 1 ? 'one spar' : `${best.spars} spars`} and ${best.ribs} ribs, ${nf(least)} kg. Your wing, the ring, weighs ${nf(here.y)} kg. Click a point to build that wing.` : 'No wing in this material carries the loads.';
  }
  function take(e) {
    const el = $('wing-lay'), box = el.getBoundingClientRect(), X = (e.clientX - box.left) * el.viewBox.baseVal.width / box.width, Y = (e.clientY - box.top) * el.viewBox.baseVal.height / box.height; let best = null, d = 26;
    el.querySelectorAll('.dot').forEach((c, i) => { const q = el.dots[i], r = Math.hypot(c.cx.baseVal.value - X, c.cy.baseVal.value - Y); if (q && r < d) { d = r; best = q; } }); if (!best) return;
    edit(best.set, false); ctx.toast(`Built with ${best.spars === 1 ? 'one spar' : `${best.spars} spars`} and ${best.ribs} ribs: ${nf(2 * best.mass)} kg for both wings.`);
  }
  function tick(t) {
    if (!on) return; raf = requestAnimationFrame(tick); clock = t / 1000; mark();
    if (pulling && res) { const e = (t - pulling.t) / 1000; n = pulling.from + e * (0.9 + 0.35 * e); if (n >= res.up.n) { n = res.up.n; crack(); } else { const near = n / res.up.n; paint(); if (near > 0.8) shake(near); readout(true); } }
    else if (broken && broken.t < REST && !ctx.calm) { broken.t = (t - broken.t0) / 1000; paint(); }
    else if (view === 'vibration' && res && res.dyn && !ctx.calm) paint();
  }
  /** The last fifth before the break: the wing trembles. */
  function shake(near) { const a = 0.02 * (near - 0.8) * 5; grp.position.set(0, a * Math.sin(clock * 90), a * Math.cos(clock * 77)); if (near >= 1) grp.position.set(0, 0, 0); }

  // -------------------------------------------------------------- read-outs
  function readout(brief) {
    if (!on || !res) return; const r = App.result, v = r.vn, ac = App.current, s = view === 'load' ? state(broken ? broken.n : n) : null, lim = service(), needs = 1.5 * lim.up, down = 1.5 * lim.down, load = broken ? broken.n : n, share = Math.min(1, load < 0 ? load / (res.down ? res.down.n : -res.up.n) : load / res.up.n), weak = res.up.n < needs * 0.98 || (res.down && res.down.n > down * 0.98), slack = res.up.bow < 0.98 * lim.up ? res.up.bow : res.down && res.down.bow > 0.98 * lim.down ? res.down.bow : 0, shakes = !!res.dyn && fl() < 1.2 * v.vd; if (grp && !pulling) grp.position.set(0, 0, 0);
    ctx.tag.classList.toggle('grounded', !!broken || (weak || slack || shakes) && !pulling && view === 'load' || view === 'vibration' && shakes);
    if (view === 'load') {
      const where = res.up.at && res.up.at.y != null ? `${nf(res.up.at.y - 0.45 * ac.fusWidth, 1)} m from the fuselage` : '';
      ctx.read.innerHTML = `<h2>${broken ? `Broke at ${nf(broken.n, 1)} g` : `Pulling ${nf(n, 1)} g`}</h2><p class="t-place">${nf(v.va / KT)} kt, ${nf(ac.mtow)} kg, tanks empty</p>` + (broken ? `<p class="t-fault">First to go: ${res.up.what}, ${where}. The rules ask for ${nf(needs, 1)} g.</p>` : weak && !pulling ? `<p class="t-fault">Too weak. It breaks at ${nf(res.up.n, 1)} and ${res.down ? nf(res.down.n, 1) : '…'}\u00a0g; the rules ask for ${nf(needs, 1)} and ${nf(down, 1)}\u00a0g.</p>` : slack && !pulling ? `<p class="t-fault">Stringers bow at ${nf(slack, 1)} g, in normal service. ${st.M.spars.length > 1 ? 'More ribs, or stouter stringers,' : 'More ribs'} hold them straight.</p>` : shakes && !pulling ? `<p class="t-fault">Flutter starts at ${nf(fl() / KT)} kt, too close to the dive speed of ${nf(v.vd / KT)} kt. A thicker skin or a second spar makes the wing stiffer in twist.</p>` : '') +
        `<div class="t-score"><span>Share of the breaking load</span><strong>${nf(100 * share)}<small> %</small></strong><div class="bar"><i style="width:${Math.min(100, 100 * Math.max(0, broken ? broken.n : n) / Math.max(res.up.n, needs) / 1.05)}%"></i>${[[lim.up, 'Highest load in service'], [needs, 'Load the rules ask for']].map(([q, t]) => `<b class="tick flat" title="${t}" style="left:${100 * q / Math.max(res.up.n, needs) / 1.05}%"></b>`).join('')}</div></div>` +
        ctx.rows([['In service', `${nf(lim.up, 1)}, ${nf(lim.down, 1)}`, 'g'], ['Rules ask for', `${nf(needs, 1)}, ${nf(down, 1)}`, 'g'], ['Breaks at', `${nf(res.up.n, 1)}, ${res.down ? nf(res.down.n, 1) : '…'}`, 'g'], ...(res.up.bowed ? [['Stringers bow at', res.up.bow > 0 ? nf(res.up.bow, 1) : '…', 'g']] : []), ['Weakest part', res.up.what], ['Tip moves', nf(100 * s.tip), 'cm'], ['Both wings weigh', nf(2 * st.mass.total), 'kg']]);
    } else {
      const m = res.dyn && res.dyn.modes[mode], f = fl(); ctx.read.innerHTML = m ? `<h2>${nf(m.hz, 1)} Hz</h2><p class="t-place">${label(mode)}, slowed down to be seen</p>${f < 1.2 * v.vd ? '<p class="t-fault">Flutter is too close to the dive speed. A thicker skin makes the wing stiffer in twist.</p>' : ''}<div class="t-score"><span>${Number.isFinite(f) ? 'Flutter from' : 'No flutter up to'}</span><strong>${nf((Number.isFinite(f) ? f : 2 * v.vd) / KT)}<small> kt</small></strong></div>` + ctx.rows([['Dive speed', nf(v.vd / KT), 'kt'], ['Rules ask for', nf(1.2 * v.vd / KT), 'kt'], ['Both wings weigh', nf(2 * st.mass.total), 'kg']]) : '<h2>Working out the vibration</h2>';
    }
    const b1 = $('wing-pull'), b2 = $('wing-size'); if (b1) { b1.textContent = broken ? 'Build it again' : pulling ? 'Pulling' : 'Pull until it breaks'; b1.disabled = !!pulling; } if (b2 && !sizing) b2.textContent = 'Size it'; if ($('wing-comp')) $('wing-comp').textContent = study && study.run ? 'Stop comparing' : 'Compare layouts';
    if (view === 'load' && !pulling) peaks(); if (brief) { dials(true); return; } dials(false);
  }
  const fl = () => { const d = res && res.dyn; return d ? Math.min(d.vf || Infinity, d.vd || Infinity) : Infinity; };
  function label(i) { const s = res.dyn.modes[i].shape, h = Math.max(...s.map((q) => Math.abs(q.h))), t = Math.max(...s.map((q) => Math.abs(q.twist))) * 0.5 * st.M.g.chord(st.M.g.half); return `${i + 1}. ${t > h ? 'Twisting' : 'Bending'}`; }
  function dials(only) {
    const ac = App.current, set = (id, v, t) => setSlider($(id), v, t); set('wing-n', n, `${nf(n, 1)} g`); if (only) return;
    const get = value, M = st.M, one = M.spars.length === 1, name = (id, t) => { const i = $(id); if (i) i.closest('li').querySelector('label').textContent = t; }; set('wing-stSkin', get('stSkin'), `${nf(get('stSkin'), 1)} mm`); set('wing-stWeb', get('stWeb'), `${nf(get('stWeb'), 1)} mm`); set('wing-stCap', Math.log(get('stCap')), `${nf(get('stCap'))} mm²`); set('wing-stStrA', Math.log(get('stStrA')), `${nf(get('stStrA'))} mm²`); set('wing-stStrut', get('stStrut'), `${nf(get('stStrut'))} mm²`);
    set('wing-stSpars', M.spars.length, `${M.spars.length}`); set('wing-stRibs', M.ribs.length, `${M.ribs.length}, ${nf(100 * (M.g.half - M.g.y0) / (M.ribs.length - 1))} cm apart`); set('wing-stStr', get('stStr'), one ? 'in the nose' : `${nf(get('stStr'))} a skin`); set('wing-stFront', get('stFront'), `${nf(100 * get('stFront'))} % chord`); set('wing-stRear', get('stRear'), `${nf(100 * get('stRear'))} % chord`);
    name('wing-stFront', one ? 'Spar' : 'Front spar'); name('wing-stRear', one ? 'False spar' : 'Rear spar'); if ($('wing-stStr')) $('wing-stStr').disabled = one; $('wing-mat').value = get('stMat');
  }
  /** The highest value of every quantity in the whole wing at the load on show, and where it is. */
  function peaks() {
    const el = $('wing-peaks'); if (!el) return; const s = state(broken ? broken.n : n); $('wing-at').textContent = `${nf(broken ? broken.n : n, 1)} g`;
    el.querySelectorAll('[data-see]').forEach((b) => { const k = b.dataset.see, t = highest(field(s, k), true); b.children[1].textContent = say(k, t.v); b.children[2].textContent = t.name ? `${t.name}, ${nf(t.y, 1)} m out` : ''; });
  }
  /** Flight envelope with the breaking loads, and what the wing is made of; or damping against speed. */
  function side() {
    if (!on || !res || !$('wing-vn')) return; const v = App.result.vn; lay();
    if (view === 'load') {
      const top = Math.max(res.up.n, 1.5 * v.nPos) + 1, low = Math.min(res.down ? res.down.n : 0, 1.5 * v.nNeg) - 0.8, man = v.env.map(([x, y]) => [x / KT, y]), gust = [[0, 1], [v.vc / KT, v.gust.vc.up], [v.vd / KT, v.gust.vd ? v.gust.vd.up : v.gust.vc.up]], gd = [[0, 1], [v.vc / KT, v.gust.vc.down], [v.vd / KT, v.gust.vd ? v.gust.vd.down : v.gust.vc.down]];
      ctx.plot($('wing-vn'), { title: 'Load factor against speed', x: { min: 0, max: Math.ceil(v.vd / KT / 20) * 20 + 10, n: 5, d: 0, unit: ' kt', name: 'Speed' }, y: { min: low, max: top, n: 5, d: 0, f: (q) => `${nf(q, 1)} g`, name: 'Load' }, series: [{ name: 'Gusts', cls: 'third', pts: gust }, { name: 'Gusts', cls: 'third', pts: gd, mute: true }, { name: 'Pilot', cls: 'old', pts: man }], refs: [{ y: res.up.n, text: `breaks at ${nf(res.up.n, 1)} g` }].concat(res.down ? [{ y: res.down.n, text: `breaks at ${nf(res.down.n, 1)} g` }] : []) });
      const p = st.mass.part, max = Math.max(...PARTS.map(([k]) => p[k])); $('wing-mass').innerHTML = PARTS.filter(([k]) => p[k] > 0).map(([k, l]) => `<li><span>${l}</span><i style="--w:${(100 * p[k] / max).toFixed(1)}%"></i><b>${nf(2 * p[k])} kg</b></li>`).join('');
    } else if (res.dyn) {
      const d = res.dyn, f = fl(), cls = ['new', 'old', 'third']; $('wing-modes').innerHTML = d.modes.slice(0, 4).map((m, i) => `<button type="button" data-mode-n="${i}" aria-pressed="${i === mode}">${label(i)}<b>${nf(m.hz, 1)} Hz</b></button>`).join('');
      ctx.plot($('wing-vn'), { title: 'Damping against speed', x: { min: 0, max: Math.ceil(2 * v.vd / KT / 50) * 50, n: 5, d: 0, unit: ' kt', name: 'Speed' }, y: { min: -0.6, max: 0.2, n: 4, d: 1, f: (q) => nf(-q, 2), name: 'Damping' }, series: d.track.slice(0, 3).map((t, i) => ({ name: label(i), cls: cls[i], pts: t.filter((q) => q.V > 0).map((q) => [q.V / KT, q.g]) })), refs: [{ x: v.vd / KT, text: 'dive speed' }].concat(Number.isFinite(f) ? [{ x: f / KT, text: 'flutter' }] : []) });
    }
  }
  function sideHtml() {
    ctx.side.innerHTML = view === 'load' ? `${study ? `${ctx.figure('wing-lay', 'Weight of both wings by number of ribs, each wing sized for the same loads', 200)}${ctx.legend(TRY.spars.map((n, i) => [LINES[i], n === 1 ? '1 spar' : `${n} spars`]))}<p class="lab-note wing-lay-t" id="wing-lay-t" role="status"></p>` : ''}<p class="lab-h">Highest in the whole wing at <span id="wing-at"></span></p><div class="wing-top" id="wing-peaks" role="group" aria-label="Highest values, and what the colours show">${Object.entries(SEE).map(([k, q]) => `<button type="button" data-see="${k}"><span>${q.name}</span><b></b><small></small></button>`).join('')}</div><p class="lab-h">Colour scale ends at</p><div class="fix wing-scale" role="group" aria-label="Colour scale ends at"><button type="button" data-wk="0">This load</button><button type="button" data-wk="1">Breaking load</button></div>${ctx.legend([['old', 'Pilot'], ['third', 'Gusts']])}${ctx.figure('wing-vn', 'Loads in service, and where it breaks', 160)}<p class="lab-h">Weight of both wings</p><ul class="lab-bars" id="wing-mass"></ul><p class="lab-note">Finite elements: sheet for skin, webs and ribs, bars for caps and stringers. The holes in the ribs are only drawn. Above 1 × its buckling load the skin wrinkles and hands load to the stringers, as on the real thing. An estimate for learning, not for building.</p>`
      : `<p class="lab-h">Ways the wing can shake</p><div class="lab-modes" id="wing-modes"></div>${ctx.figure('wing-vn', 'Does the air calm it or feed it?', 200)}<p class="lab-note">Below zero the air damps the shaking. Where a line crosses zero, the air feeds it and the wing shakes itself apart: flutter.</p>`;
  }
  function setView(v) { view = v; broken = null; pulling = null; sideHtml(); toggles(); paint(); readout(); side(); }
  function toggles() { ctx.key.hidden = false; ctx.key.querySelector('.fix').hidden = view !== 'load'; document.querySelectorAll('[data-see]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.see === what)); document.querySelectorAll('[data-wk]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.wk === '1') === whole)); document.querySelectorAll('[data-wt]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.wt === tab)); document.querySelectorAll('[data-wv]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.wv === view)); document.querySelectorAll('[data-ws]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.ws === '1') === skin)); document.querySelectorAll('[data-wb]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.wb === big)); }
  function controls() {
    const ac = App.current, braced = ac.struts && ac.wingMount !== 'low';
    const dials2 = { layout: () => ctx.dial('wing-stSpars', 'Spars', 1, 5, 1) + ctx.dial('wing-stRibs', 'Ribs', 4, 40, 1) + ctx.dial('wing-stStr', 'Stringers', 0, 10, 1) + ctx.dial('wing-stFront', 'Front spar', 0.1, 0.45, 0.01) + ctx.dial('wing-stRear', 'Rear spar', 0.5, 0.8, 0.01), sizes: () => ctx.dial('wing-stSkin', 'Skin', 0.4, 3, 0.1) + ctx.dial('wing-stWeb', 'Spar web', 0.4, 4, 0.1) + ctx.dial('wing-stCap', 'Spar caps', Math.log(30), Math.log(3000), 0.01) + ctx.dial('wing-stStrA', 'Stringers', Math.log(15), Math.log(250), 0.01) + (braced ? ctx.dial('wing-stStrut', 'Strut', 150, 1500, 10) : '') };
    ctx.tray.innerHTML = `<div class="lab-dials"><ul id="wing-dials"></ul></div>
      <div class="lab-dials lab-row"><label class="lab-sel">Material <select id="wing-mat">${Object.entries(S.MATERIALS).map(([k, m]) => `<option value="${k}">${m.name}</option>`).join('')}</select></label>
        <div class="fix" role="group" aria-label="Sliders for"><button type="button" data-wt="layout">Layout</button><button type="button" data-wt="sizes">Sizes</button></div>
        <div class="fix" role="group" aria-label="Test"><button type="button" data-wv="load">Load</button><button type="button" data-wv="vibration">Vibration</button></div>
        <div class="fix" role="group" aria-label="Show"><button type="button" data-ws="1">Skin</button><button type="button" data-ws="0">Inside</button></div>
        <div class="fix" role="group" aria-label="Bending shown"><button type="button" data-wb="1">True bend</button><button type="button" data-wb="4">4 times</button></div></div>`;
    ctx.key.innerHTML = `<div class="fix see" role="group" aria-label="Contours of">${Object.entries(SEE).map(([k, q]) => `<button type="button" data-see="${k}">${q.name}</button>`).join('')}</div><div class="ck"></div>`; ctx.key.addEventListener('click', see); $('lab').append(flag, tip);
    ctx.act.innerHTML = '<button type="button" class="b-run" id="wing-pull">Pull until it breaks</button><button type="button" class="b-board" id="wing-size">Size it</button><button type="button" class="b-board b-level" id="wing-comp">Compare layouts</button>'; sideHtml();
    const live = (id, k, f, d) => { const i = $(id); if (!i) return; const give = (now) => edit({ [k]: +f(+i.value).toFixed(d) }, now); i.addEventListener('input', () => frame(() => give(true))); i.addEventListener('change', () => { frame(null); give(false); }); }, same = (v) => v;
    /** The sliders of one page: how the wing is laid out, or how thick its parts are. The load stands first on both. */
    page = () => {
      $('wing-dials').innerHTML = ctx.dial('wing-n', 'Load', -4, 9, 0.1) + dials2[tab]();
      $('wing-n').addEventListener('input', (e) => { if (broken || view !== 'load') { broken = null; if (view !== 'load') setView('load'); } n = +e.target.value; frame(() => { if (res && n > res.up.n) n = res.up.n; if (res && res.down && n < res.down.n) n = res.down.n; paint(); readout(true); }); });
      live('wing-stSkin', 'stSkin', same, 1); live('wing-stWeb', 'stWeb', same, 1); live('wing-stCap', 'stCap', Math.exp, 0); live('wing-stStrA', 'stStrA', Math.exp, 0); live('wing-stStrut', 'stStrut', same, 0); LAYOUT.forEach((k) => live(`wing-${k}`, k, same, 2)); if (st && res) dials(false);
    }; page();
    $('wing-mat').addEventListener('change', (e) => edit({ stMat: e.target.value }, false));
    $('wing-pull').addEventListener('click', pull); $('wing-size').addEventListener('click', sizeIt); $('wing-comp').addEventListener('click', compare); ctx.tray.addEventListener('click', press); ctx.side.addEventListener('click', pick); toggles();
  }
  function press(e) { const q = (k) => e.target.closest(`[data-${k}]`), v = q('wv'), s = q('ws'), b = q('wb'), t = q('wt'); if (t && t.dataset.wt !== tab) { tab = t.dataset.wt; page(); toggles(); } if (v) setView(v.dataset.wv); if (s) { skin = s.dataset.ws === '1'; if (!skin && what === 'buckle') what = 'stress'; toggles(); paint(); readout(); } if (b) { big = +b.dataset.wb; toggles(); paint(); } }
  /** Another quantity. Skin buckling can only be seen on the skin. */
  function see(e) { const b = e.target.closest('[data-see]'); if (!b) return; what = b.dataset.see; if (what === 'buckle') skin = true; tip.hidden = true; toggles(); paint(); readout(); }
  function pick(e) { if (e.target.closest('#wing-lay')) { take(e); return; } see(e); const k = e.target.closest('[data-wk]'), b = e.target.closest('[data-mode-n]'); if (k) { whole = k.dataset.wk === '1'; toggles(); paint(); } if (!b) return; mode = +b.dataset.modeN; side(); readout(); }
  const canvas = () => ctx.view.renderer.domElement, look = ctx.perFrame(), point = (e) => { const q = { x: e.clientX, y: e.clientY, buttons: e.buttons, touch: e.pointerType === 'touch', gone: e.type === 'pointerleave' }; look(() => probe(q)); };
  let calmDown = 0, page = () => {};
  /** After an edit: a quick answer while the ruler moves, the full one when it rests. */
  function changed() { if (!on || !App.result) return; if (study && study.key !== studyKey()) { study = null; sideHtml(); toggles(); side(); } build(); if (designKey() === key && res) { paint(); readout(); return; } analyse(true); key = ''; clearTimeout(calmDown); calmDown = setTimeout(() => { if (on) analyse(false).then(side); }, 160); }
  /** Looks down on the near wing from tip to root, with the cabin; the far wing may run out of the window, but not under the charts. */
  function camera(cut) { const far = -0.46 * App.current.span, lab = ctx.tag.closest('.lab'); ctx.frame({ from: [0.72, 0.8, -0.86], door: ctx.door(), part: (p) => (p.x < far && !lab.classList.contains('charts') ? p.clone().setX(far) : p) }, cut);
  }
  return {
    open() { on = true; broken = pulling = over = held = null; key = ''; if (study && study.key !== studyKey()) study = null; ctx.world.dim(true); ctx.view.setOption('liftMode', 'off'); controls(); camera(false); ctx.read.innerHTML = '<h2>Building the wing</h2>'; setTimeout(() => { if (on) analyse(false).then(side); }, 30); raf = requestAnimationFrame(tick); canvas().addEventListener('pointermove', point); canvas().addEventListener('pointerleave', point); canvas().addEventListener('pointerdown', grab, true); canvas().addEventListener('pointermove', drag); canvas().addEventListener('pointerup', drop); canvas().addEventListener('pointercancel', drop); },
    close() { drop(); aim(null); if (study && study.run) study = null; on = false; canvas().removeEventListener('pointerdown', grab, true); canvas().removeEventListener('pointermove', drag); canvas().removeEventListener('pointerup', drop); canvas().removeEventListener('pointercancel', drop); canvas().removeEventListener('pointermove', point); canvas().removeEventListener('pointerleave', point); flag.remove(); tip.remove(); ctx.key.hidden = true; ctx.key.removeEventListener('click', see); token++; sizing = false; cancelAnimationFrame(raf); clearTimeout(calmDown); clear(); if (ctx.view.craft) [...ctx.view.craft.wingParts, ctx.view.craft.root].forEach((o) => { o.visible = true; }); ctx.world.dim(false); ctx.tray.removeEventListener('click', press); ctx.side.removeEventListener('click', pick); },
    changed, redraw() { side(); },
    compare, get state() { return { n, res, st, study, skin, broken, busy, view, what, scale, peak }; }, see(k) { what = k; if (k === 'buckle') skin = true; toggles(); paint(); readout(); }, set(q) { n = q; paint(); readout(); }, pull, sizeIt, setView,
  };
}

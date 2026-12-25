/*
 * Test lab, station 3: the structure of the wing. The finite-element model of structure.js under the air loads of
 * lattice.js: stress and bending at any load factor, the pull to destruction, sizing, vibration and flutter.
 */
import * as THREE from 'three';

const D2R = Math.PI / 180, KT = 0.514444;
const col = (h) => new THREE.Color(h), USED = [col(0xf6f2d6), col(0xf0cf6a), col(0xe58a34), col(0xc33a1f), col(0x6d0f0a)];
const ramp = (t) => { t = Math.max(0, Math.min(1, t)) * (USED.length - 1); const i = Math.min(USED.length - 2, Math.floor(t)); return USED[i].clone().lerp(USED[i + 1], t - i); };
const RAMP = Array.from({ length: 101 }, (_, i) => ramp(i / 100)), PALE = col(0xdfe2d8), DARK = col(0x59664f);
const PARTS = [['caps', 'Spar caps'], ['webs', 'Spar webs'], ['skin', 'Skin'], ['stringers', 'Stringers'], ['ribs', 'Ribs'], ['strut', 'Strut'], ['secondary', 'Flaps, tips, nose']];
const SET = ['stMat', 'stSkin', 'stWeb', 'stCap', 'stStr', 'stStrA', 'stRib', 'stStrut'];

export function createWing(ctx) {
  const { App, $, nf } = ctx, A = window.WWAnalysis, S = window.WWStructure, P = window.WW_PRESETS, frame = ctx.perFrame();
  let on = false, token = 0, key = '', busy = false, raf = 0, lat = null, st = null, res = null;      // res: { up, down, points, dyn }
  let n = 1, view = 'load', skin = true, big = 1, mode = 0, grp = null, mesh = null, bars = null, broken = null, pulling = null, sizing = false, clock = 0;
  const wait = () => new Promise((f) => setTimeout(f, 0));

  // --------------------------------------------------------------- numbers
  const designKey = () => { const { foil, ...c } = App.current; return JSON.stringify([c, foil]); };
  /** Solves the wing at a few load factors up to where it breaks, upwards and downwards; the page reads between them. */
  async function analyse(quick) {
    const k = designKey(); if (k === key && res) return; key = k; const my = ++token, ac = Object.assign({}, App.current), r = App.result; busy = true;
    if (!lat || lat.key !== shapeKey()) { lat = A.lattice(ac, r); lat.key = shapeKey(); } st = A.structure(ac, r); build();
    const v = r.vn, point = (c) => ({ n: c.n, u: c.sol.u, quad: c.res.quad.map((x) => 1 / x), rod: c.res.rod.map((x) => 1 / x), strut: c.sol.strut ? strutUse(c) : 0, used: 1 / c.res.ultimate, shape: c.shape, buckled: c.sol.buckled });
    const zero = { n: 0, u: new Float64Array(3 * st.M.nodes.length), quad: st.M.quads.map(() => 0), rod: st.M.rods.map(() => 0), strut: 0, used: 0, shape: st.M.ys.map((y) => ({ y, h: 0, twist: 0 })) };
    if (quick) { const c = A.loadCase(ac, lat, st, v.va, 0.7 * v.nPos, { rigid: true }), p = point(c), g = 1 / c.res.ultimate / (0.7 * v.nPos); res = { up: { n: 1 / g, what: c.res.what, at: c.res.at }, down: null, points: [scaled(p, -1), zero, p], dyn: null }; busy = false; paint(); readout(); return; }
    const limit = async (sign) => { let q = sign * Math.max(1, Math.abs(res && res.up && sign > 0 ? res.up.n : 1.5 * (sign > 0 ? v.nPos : v.nNeg))), c = null, eta = null; const near = []; for (let i = 0; i < 6; i++) { c = A.loadCase(ac, lat, st, v.va, q, { eta }); eta = c.sol.eta; near.push(point(c)); if (Math.abs(c.res.ultimate - 1) < 0.01) break; q *= Math.max(0.3, Math.min(3, c.res.ultimate)); await wait(); if (my !== token) return null; } return { n: c.n, what: c.res.what, at: c.res.at, eta, p: point(c) }; };
    const up = await limit(1); if (!up || my !== token) return; const down = await limit(-1); if (!down || my !== token) return; const pts = [down.p, zero, up.p];
    res = { up, down, points: pts.slice(), dyn: null }; paint(); readout();
    for (const [e, f] of [[up, 0.75], [up, 0.45], [up, 0.2], [down, 0.5]]) { const c = A.loadCase(ac, lat, st, v.va, e.n * f, { eta: f > 0.4 ? e.eta : null }); if (my !== token) return; pts.push(point(c)); res.points = pts.slice().sort((a, b) => a.n - b.n); await wait(); if (my !== token) return; }
    res.dyn = A.dynamics(ac, lat, st, 2 * v.vd); busy = false; paint(); readout(); side();
  }
  const shapeKey = () => { const c = Object.assign({}, App.current); SET.concat('stK').forEach((k) => delete c[k]); return JSON.stringify(c); };
  /** Largest load factors in service, up and down: the pilot's limits and gusts at cruise speed. */
  const service = () => { const q = A.corners(App.result).map((c) => c.n); return { up: Math.max(...q), down: Math.min(...q) }; };
  const scaled = (p, f) => ({ n: p.n * f, u: p.u.map((v) => v * f), quad: p.quad, rod: p.rod, strut: p.strut, used: p.used, shape: p.shape.map((s) => ({ y: s.y, h: s.h * f, twist: s.twist * f })) });
  function strutUse(c) { const s = c.sol.strut.sigma, m = st.M.strut.mat, l = st.M.strut.L / st.M.strut.rho, fe = Math.PI ** 2 * m.E / (l * l); return Math.abs(s) / (s > 0 ? 0.85 * m.Fu : Math.min(m.Fy, fe)); }
  /** State at load factor q between the solved ones. */
  function state(q) {
    const p = res.points; let i = 0; while (i < p.length - 2 && q > p[i + 1].n) i++; const a = p[i], b = p[i + 1], f = Math.max(-0.2, Math.min(1.3, (q - a.n) / (b.n - a.n))), mix = (x, y) => x + f * (y - x);
    return { u: (j) => mix(a.u[j], b.u[j]), quad: (j) => mix(a.quad[j], b.quad[j]), rod: (j) => mix(a.rod[j], b.rod[j]), strut: mix(a.strut, b.strut), used: mix(a.used, b.used), tip: mix(a.shape[a.shape.length - 1].h, b.shape[b.shape.length - 1].h), twist: mix(a.shape[a.shape.length - 1].twist, b.shape[b.shape.length - 1].twist) };
  }
  /** Mass of the chosen structure over that of the preset's structure in the same wing. */
  function ratio(set) { const ac = Object.assign({}, App.current, set), p = P[App.presetKey], o = {}; SET.forEach((k) => { o[k] = p[k]; }); const m = (c) => A.structure(c, App.result).mass.total; return +(m(ac) / m(Object.assign({}, ac, o))).toFixed(4); }

  // -------------------------------------------------------------- the picture
  function clear() { if (!grp) return; grp.removeFromParent(); grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); grp = null; }
  /** Triangles that follow the model: four corners per panel, both wings, and bars for the caps and stringers. */
  function build() {
    clear(); const craft = ctx.view.craft; if (!craft || !st) return; if (!st.bars) { const by = {}; st.M.rods.forEach((r, i) => { (by[r.bay] || (by[r.bay] = [])).push(i); }); st.bars = st.M.quads.map((q) => (q.kind === 'skin' ? (by[q.bay] || []).filter((i) => st.M.rods[i].n.every((k) => q.n.includes(k))) : [])); } craft.wingParts.forEach((o) => { o.visible = false; }); const M = st.M; grp = new THREE.Group();
    const q4 = M.quads.length, ends = M.nb, count = 2 * (q4 + ends * 2) * 6 + (M.per - 1) * 6, geo = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3)); return g; };
    mesh = new THREE.Mesh(geo(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false })); mesh.frustumCulled = false;
    const e = 2 * q4 * 8 * 3; const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(e), 3)); mesh.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x1f2a1b, transparent: true, opacity: 0.42 })); mesh.lines.frustumCulled = false;
    const nb = 2 * (M.rods.length + 1) * 24, bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nb * 3), 3)); bg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nb * 3), 3)); bars = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false })); bars.frustumCulled = false;
    grp.add(mesh, mesh.lines, bars); craft.grp.add(grp);
  }
  /** Strength used by a skin panel or by the bars riveted to it, whichever is worse. */
  const worst = (s, i) => st.bars[i].reduce((m, k) => Math.max(m, s.rod(k)), s.quad(i));
  const V = Array.from({ length: 4 }, () => new THREE.Vector3());
  function paint() {
    if (!on || !grp || !res || !st) return; const M = st.M, Lo = ctx.view.craft.Lo, z0 = M.g.z(0), vib = view === 'vibration' && res.dyn, s = vib ? null : state(broken ? broken.n : n), use = (i) => (skin ? worst(s, i) : s.quad(i)), md = vib ? res.dyn.modes[mode] : null;
    // vibration: tip movement of 9 % of the half span, slowed down so that it can be seen
    const amp = vib ? 0.09 * M.g.half / Math.max(...md.shape.map((q) => Math.abs(q.h) + Math.abs(q.twist) * 0.4)) * Math.sin(clock * 2 * Math.PI * Math.min(1.4, md.hz / 12)) : 0, mul = vib ? 1 : big, peak = vib ? Math.max(...md.shape.map((q) => Math.abs(q.h) + Math.abs(q.twist) * 0.4)) : 1;
    const U = vib ? (j) => md.u[j] * amp : (j) => s.u(j) * mul, X = new Float32Array(M.nodes.length * 3 * 2), nodes = M.nodes.length;
    for (let i = 0; i < nodes; i++) { const p = M.nodes[i], x = p[1] + U(3 * i + 1), y = p[2] + U(3 * i + 2) - z0 + Lo.wingY, z = p[0] + U(3 * i); X[3 * i] = x; X[3 * i + 1] = y; X[3 * i + 2] = z; const o = 3 * (nodes + i); X[o] = -x; X[o + 1] = y; X[o + 2] = z; }
    if (broken) snap(X, nodes);
    const pos = mesh.geometry.attributes.position.array, cs = mesh.geometry.attributes.color.array, lp = mesh.lines.geometry.attributes.position.array; let a = 0, l = 0;
    const tri = (i, c) => { pos[a] = X[i]; pos[a + 1] = X[i + 1]; pos[a + 2] = X[i + 2]; cs[a] = c.r; cs[a + 1] = c.g; cs[a + 2] = c.b; a += 3; }, seg = (i, j) => { lp[l++] = X[i]; lp[l++] = X[i + 1]; lp[l++] = X[i + 2]; lp[l++] = X[j]; lp[l++] = X[j + 1]; lp[l++] = X[j + 2]; }, xyz = (x, y, z, c) => { pos[a] = x; pos[a + 1] = y; pos[a + 2] = z; cs[a] = c.r; cs[a + 1] = c.g; cs[a + 2] = c.b; a += 3; };
    const tint = (v) => RAMP[Math.max(0, Math.min(100, Math.round(100 * v)))], show = (q) => skin || q.kind !== 'skin';
    for (let w = 0; w < 2; w++) {
      const o = w * nodes, cut = broken && w === broken.w ? broken.bay : -1;
      M.quads.forEach((q, i) => {
        const id = q.n.map((k) => 3 * (o + k)), gone = !show(q) || (cut >= 0 && q.bay === cut && q.kind !== 'rib' && broken.t > 0.02); let c;
        if (vib) { let v = 0; q.n.forEach((k) => { v += Math.abs(md.u[3 * k + 2]) / q.n.length; }); c = tint(0.75 * v / peak); } else c = q.kind === 'rib' ? (skin ? PALE : DARK) : tint(use(i));
        if (gone) { for (let k = 0; k < 6; k++) xyz(0, -99, 0, c); } else { tri(id[0], c); tri(id[1], c); tri(id[2], c); if (id.length > 3) { tri(id[0], c); tri(id[2], c); tri(id[3], c); } else for (let k = 0; k < 3; k++) xyz(0, -99, 0, c); }
        const outer = q.kind === 'skin' || (!skin && q.kind === 'web'); if (outer && !(cut >= 0 && q.bay === cut && broken.t > 0.02)) { seg(id[0], id[1]); seg(id[3], id[0]); }
      });
      // flaps and ailerons behind the rear spar: carried along, not part of the model
      const back = (st1) => { const t = 3 * (o + M.N(st1, 0)), b = 3 * (o + M.N(st1, M.per - 1)), ft = 3 * (o + M.N(st1, M.U(M.front))), fb = 3 * (o + M.N(st1, M.L(M.front))), mx = (X[t] + X[b]) / 2, my = (X[t + 1] + X[b + 1]) / 2, mz = (X[t + 2] + X[b + 2]) / 2, k = 0.3 / 0.45 * 0.99; return [mx + (mx - (X[ft] + X[fb]) / 2) * k, my + (my - (X[ft + 1] + X[fb + 1]) / 2) * k, mz + (mz - (X[ft + 2] + X[fb + 2]) / 2) * k, t, b]; };
      for (let i = 0; i < M.nb; i++) { const p = back(i), q = back(i + 1); if (cut === i || !skin) { for (let k = 0; k < 12; k++) xyz(0, -99, 0, PALE); continue; } tri(p[3], PALE); tri(q[3], PALE); xyz(q[0], q[1], q[2], PALE); tri(p[3], PALE); xyz(q[0], q[1], q[2], PALE); xyz(p[0], p[1], p[2], PALE); tri(p[4], PALE); tri(q[4], PALE); xyz(q[0], q[1], q[2], PALE); tri(p[4], PALE); xyz(q[0], q[1], q[2], PALE); xyz(p[0], p[1], p[2], PALE); }
    }
    for (let k = 0; k < M.per - 1; k++) { const r1 = 3 * k, r2 = 3 * (k + 1), l1 = 3 * (nodes + k), l2 = 3 * (nodes + k + 1); [r1, l1, l2, r1, l2, r2].forEach((i) => tri(i, PALE)); }      // over the cabin
    for (; l < lp.length; l++) lp[l] = -99;
    mesh.geometry.attributes.position.needsUpdate = mesh.geometry.attributes.color.needsUpdate = mesh.lines.geometry.attributes.position.needsUpdate = true;
    // caps, stringers and strut as bars
    const bp = bars.geometry.attributes.position.array, bc = bars.geometry.attributes.color.array; let b = 0;
    const bar = (p, q, r, c) => { V[2].subVectors(q, p).normalize(); V[3].set(0, 1, 0); if (Math.abs(V[2].y) > 0.9) V[3].set(0, 0, 1); const h = V[3].clone().cross(V[2]).normalize().multiplyScalar(r), k = V[2].clone().cross(h).normalize().multiplyScalar(r), cr = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, y]) => [p.x + h.x * x + k.x * y, p.y + h.y * x + k.y * y, p.z + h.z * x + k.z * y, q.x + h.x * x + k.x * y, q.y + h.y * x + k.y * y, q.z + h.z * x + k.z * y]); for (let i = 0; i < 4; i++) { const m = cr[i], o = cr[(i + 1) % 4], f = i % 2 ? 1 : 0.86; [[m, 0], [o, 0], [o, 3], [m, 0], [o, 3], [m, 3]].forEach(([e, at]) => { bp[b] = e[at]; bp[b + 1] = e[at + 1]; bp[b + 2] = e[at + 2]; bc[b] = c.r * f; bc[b + 1] = c.g * f; bc[b + 2] = c.b * f; b += 3; }); } };
    const P3 = new THREE.Vector3(), Q3 = new THREE.Vector3(), base = Math.sqrt(Math.max(...M.rods.map((r) => r.A)));
    for (let w = 0; w < 2; w++) { const o = w * nodes, cut = broken && w === broken.w ? broken.bay : -1;
      if (!skin) M.rods.forEach((r, i) => { if (cut === r.bay && broken.t > 0.02) return; const p = 3 * (o + r.n[0]), q = 3 * (o + r.n[1]); bar(P3.set(X[p], X[p + 1], X[p + 2]), Q3.set(X[q], X[q + 1], X[q + 2]), Math.max(0.006, 0.026 * Math.sqrt(r.A) / base), vib ? PALE : tint(s.rod(i))); });
      if (M.strut && !(cut >= 0)) { const p = 3 * (o + M.strut.n), f = M.strut.foot; bar(P3.set((w ? -1 : 1) * f[1], f[2] - z0 + Lo.wingY, f[0]), Q3.set(X[p], X[p + 1], X[p + 2]), 0.032, vib ? PALE : tint(s.strut)); } }
    bars.geometry.setDrawRange(0, b / 3); bars.geometry.attributes.position.needsUpdate = bars.geometry.attributes.color.needsUpdate = true;
  }
  /** Name and strength used of the part under the pointer. */
  const ray = new THREE.Raycaster(), at = new THREE.Vector2();
  function probe(e) {
    const el = $('wing-probe'); if (!el || !mesh || !res || view !== 'load' || e.buttons) return; const b = e.currentTarget.getBoundingClientRect(); at.set(2 * (e.clientX - b.left) / b.width - 1, 1 - 2 * (e.clientY - b.top) / b.height); ray.setFromCamera(at, ctx.view.camera);
    mesh.geometry.computeBoundingSphere(); const M = st.M, hit = ray.intersectObject(mesh, false)[0], per = 2 * (M.quads.length + 2 * M.nb), f = hit ? hit.faceIndex % per >> 1 : -1, q = f >= 0 && hit.faceIndex < 2 * per ? M.quads[f] : null;
    el.textContent = q && q.kind !== 'rib' ? `${q.kind === 'web' ? 'Spar web' : q.top ? 'Upper skin and its stringers' : 'Lower skin and its stringers'}, ${nf((M.ys[q.bay] + M.ys[q.bay + 1]) / 2, 1)} m from the middle: ${nf(100 * worst(state(broken ? broken.n : n), f))} %` : 'Point at the wing to read a part';
  }
  /** Moves the outer part of the wing that has broken off. */
  function snap(X, nodes) {
    const M = st.M, t = broken.t, from = (broken.bay + 1) * M.per, o = broken.w * nodes, h = 3 * (o + M.N(broken.bay + 1, M.U(M.front))), hx = X[h], hy = X[h + 1], a = -(broken.w ? 1 : -1) * Math.sign(broken.n) * Math.min(2.2, 2.6 * t), c = Math.cos(a), s = Math.sin(a), up = Math.sign(broken.n) * 3.2 * t - 4.9 * t * t, out = (broken.w ? -1 : 1) * 1.1 * t, aft = 1.4 * t, floor = ctx.view.craft.Lo.groundY + 0.1;
    for (let i = from; i < nodes; i++) { const q = 3 * (o + i), x = X[q] - hx, y = X[q + 1] - hy; X[q] = hx + x * c - y * s + out; X[q + 1] = Math.max(floor, hy + x * s + y * c + up); X[q + 2] += aft; }
  }

  // -------------------------------------------------------------- the tests
  function pull() {
    if (!res || pulling || busy && !res.down) return; if (broken) { mend(); return; } if (view !== 'load') setView('load'); big = 1; toggles();
    if (ctx.calm) { n = res.up.n; crack(); return; } pulling = { t: performance.now(), from: Math.min(1, n) }; readout();
  }
  function crack() { const at = res.up.at, M = st.M, y = at && at.y != null ? at.y : M.ys[0]; let bay = 0; while (bay < M.nb - 1 && M.ys[bay + 1] < y) bay++; if (at && at.strut) bay = 0; broken = { n: res.up.n, bay: Math.min(bay, M.nb - 2), w: 1, t: ctx.calm ? 0.35 : 0, t0: performance.now() }; pulling = null; paint(); readout(); }
  function mend() { broken = null; n = 1; paint(); readout(); }
  async function sizeIt() {
    if (sizing) { sizing = false; return; } sizing = true; mend(); readout(); let step, best = null, last = null; const it = A.size(Object.assign({}, App.current), App.result);
    for (;;) { const t = performance.now(); do { step = it.next(); if (step.done) break; last = step.value; } while (performance.now() - t < 25); if (step.done) { best = step.value; break; } $('wing-size').textContent = `Trying ${nf(last.set.stSkin, 1)} mm skin, ${nf(2 * last.mass)} kg`; await wait(); if (!on || !sizing) { sizing = false; readout(); return; } }
    sizing = false; if (!best) { ctx.toast('No structure in the workshop carries this wing. Shorten it, thicken the airfoil or change the material.'); readout(); return; }
    const old = 2 * st.mass.total; App.set(Object.assign({}, best.set, { stK: ratio(best.set) }), false); const now = 2 * A.structure(App.current, App.result).mass.total;
    ctx.toast(Math.abs(now - old) < 0.5 ? `This is already the lightest wing that carries the loads: ${nf(now)} kg.` : `Lightest wing that carries the loads: ${nf(now)} kg (was ${nf(old)} kg).`);
  }
  function tick(t) {
    if (!on) return; raf = requestAnimationFrame(tick); clock = t / 1000;
    if (pulling && res) { const e = (t - pulling.t) / 1000; n = pulling.from + e * (0.9 + 0.35 * e); if (n >= res.up.n) { n = res.up.n; crack(); } else { const near = n / res.up.n; paint(); if (near > 0.8) shake(near); readout(true); } }
    else if (broken && broken.t < 2.4 && !ctx.calm) { broken.t = (t - broken.t0) / 1000; paint(); }
    else if (view === 'vibration' && res && res.dyn && !ctx.calm) paint();
  }
  /** The last fifth before the break: the wing trembles. */
  function shake(near) { const a = 0.02 * (near - 0.8) * 5; grp.position.set(0, a * Math.sin(clock * 90), a * Math.cos(clock * 77)); if (near >= 1) grp.position.set(0, 0, 0); }

  // -------------------------------------------------------------- read-outs
  function readout(brief) {
    if (!on || !res) return; const r = App.result, v = r.vn, ac = App.current, s = view === 'load' ? state(broken ? broken.n : n) : null, lim = service(), needs = 1.5 * lim.up, down = 1.5 * lim.down, weak = res.up.n < needs * 0.98 || (res.down && res.down.n > down * 0.98); if (grp && !pulling) grp.position.set(0, 0, 0);
    ctx.tag.classList.toggle('grounded', !!broken || weak && !pulling && view === 'load' || view === 'vibration' && !!res.dyn && fl() < 1.2 * v.vd);
    if (view === 'load') {
      const where = res.up.at && res.up.at.y != null ? `${nf(res.up.at.y - 0.45 * ac.fusWidth, 1)} m from the fuselage` : '';
      ctx.read.innerHTML = `<h2>${broken ? `Broke at ${nf(broken.n, 1)} g` : `Pulling ${nf(n, 1)} g`}</h2><p class="t-place">${nf(v.va / KT)} kt, ${nf(ac.mtow)} kg, tanks empty</p>` + (broken ? `<p class="t-fault">First to go: ${res.up.what}, ${where}. The rules ask for ${nf(needs, 1)} g.</p>` : weak && !pulling ? `<p class="t-fault">Too weak. It breaks at ${nf(res.up.n, 1)} g and ${res.down ? nf(res.down.n, 1) : ''} g; the rules ask for ${nf(needs, 1)} and ${nf(down, 1)}.</p>` : '') +
        `<div class="t-score"><span>Strength used</span><strong>${nf(100 * Math.min(1, Math.max(0, s.used)))}<small> %</small></strong><div class="bar"><i style="width:${Math.min(100, 100 * Math.max(0, broken ? broken.n : n) / Math.max(res.up.n, needs) / 1.05)}%"></i>${[[lim.up, 'Highest load in service'], [needs, 'Load the rules ask for']].map(([q, t]) => `<b class="tick flat" title="${t}" style="left:${100 * q / Math.max(res.up.n, needs) / 1.05}%"></b>`).join('')}</div></div>` +
        ctx.rows([['In service', `${nf(lim.up, 1)}, ${nf(lim.down, 1)}`, 'g'], ['Rules ask for', `${nf(needs, 1)}, ${nf(down, 1)}`, 'g'], ['Breaks at', `${nf(res.up.n, 1)}${res.down ? `, ${nf(res.down.n, 1)}` : ''}`, 'g'], ['Weakest part', res.up.what], ['Tip moves', nf(100 * s.tip), 'cm'], ['Both wings weigh', nf(2 * st.mass.total), 'kg']]);
    } else {
      const m = res.dyn && res.dyn.modes[mode], f = fl(); ctx.read.innerHTML = m ? `<h2>${nf(m.hz, 1)} Hz</h2><p class="t-place">${label(mode)}, slowed down to be seen</p>${f < 1.2 * v.vd ? '<p class="t-fault">Flutter is too close to the dive speed. A thicker skin makes the wing stiffer in twist.</p>' : ''}<div class="t-score"><span>${Number.isFinite(f) ? 'Flutter from' : 'No flutter up to'}</span><strong>${nf((Number.isFinite(f) ? f : 2 * v.vd) / KT)}<small> kt</small></strong></div>` + ctx.rows([['Dive speed', nf(v.vd / KT), 'kt'], ['Rules ask for', nf(1.2 * v.vd / KT), 'kt'], ['Both wings weigh', nf(2 * st.mass.total), 'kg']]) : '<h2>Working out the vibration</h2>';
    }
    const b1 = $('wing-pull'), b2 = $('wing-size'); if (b1) { b1.textContent = broken ? 'Build it again' : pulling ? 'Pulling' : 'Pull until it breaks'; b1.disabled = !!pulling; } if (b2 && !sizing) b2.textContent = 'Size it';
    if (brief) { dials(true); return; } dials(false);
  }
  const fl = () => { const d = res && res.dyn; return d ? Math.min(d.vf || Infinity, d.vd || Infinity) : Infinity; };
  function label(i) { const s = res.dyn.modes[i].shape, h = Math.max(...s.map((q) => Math.abs(q.h))), t = Math.max(...s.map((q) => Math.abs(q.twist))) * 0.5 * st.M.g.chord(st.M.g.half); return `${i + 1}. ${t > h ? 'Twisting' : 'Bending'}`; }
  function dials(only) {
    const ac = App.current, set = (id, v, t) => { const i = $(id); if (!i) return; if (document.activeElement !== i || !i.matches(':active')) i.value = v; $(id + '-o').textContent = t; i.setAttribute('aria-valuetext', t); }; set('wing-n', n, `${nf(n, 1)} g`); if (only) return;
    const get = (k) => (ac[k] == null ? S.DEFAULTS[k] : ac[k]); set('wing-stSkin', get('stSkin'), `${nf(get('stSkin'), 1)} mm`); set('wing-stWeb', get('stWeb'), `${nf(get('stWeb'), 1)} mm`); set('wing-stCap', Math.log(get('stCap')), `${nf(get('stCap'))} mm²`); set('wing-stRib', get('stRib'), `${nf(100 * get('stRib'))} cm`); if ($('wing-stStrut')) set('wing-stStrut', get('stStrut'), `${nf(get('stStrut'))} mm²`); $('wing-mat').value = get('stMat');
  }
  /** Flight envelope with the breaking loads, and what the wing is made of; or damping against speed. */
  function side() {
    if (!on || !res || !$('wing-vn')) return; const v = App.result.vn;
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
    ctx.side.innerHTML = view === 'load' ? `<div class="lab-ramp"><p>Share of its strength each part uses</p><i style="background:linear-gradient(90deg,${USED.map((c) => '#' + c.getHexString()).join(',')})"></i><p><span>0 %</span><span>50 %</span><span>breaks</span></p><p id="wing-probe" class="lab-probe">Point at the wing to read a part</p></div>${ctx.legend([['old', 'Pilot'], ['third', 'Gusts']])}${ctx.figure('wing-vn', 'Loads in service, and where it breaks', 160)}<p class="lab-h">Weight of both wings</p><ul class="lab-bars" id="wing-mass"></ul><p class="lab-note">Shell elements with bars for caps and stringers. Wrinkled skin loses stiffness, as on the real thing. An estimate for learning, not for building.</p>`
      : `<p class="lab-h">Ways the wing can shake</p><div class="lab-modes" id="wing-modes"></div>${ctx.figure('wing-vn', 'Does the air calm it or feed it?', 200)}<p class="lab-note">Below zero the air damps the shaking. Where a line crosses zero, the air feeds it and the wing shakes itself apart: flutter.</p>`;
  }
  function setView(v) { view = v; broken = null; pulling = null; sideHtml(); toggles(); paint(); readout(); side(); }
  function toggles() { document.querySelectorAll('[data-wv]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.wv === view)); document.querySelectorAll('[data-ws]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.ws === '1') === skin)); document.querySelectorAll('[data-wb]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.wb === big)); }
  function controls() {
    const ac = App.current, braced = ac.struts && ac.wingMount !== 'low';
    ctx.tray.innerHTML = `<div class="lab-dials"><ul>${ctx.dial('wing-n', 'Load', -4, 9, 0.1)}${ctx.dial('wing-stSkin', 'Skin', 0.4, 3, 0.1)}${ctx.dial('wing-stWeb', 'Spar web', 0.4, 4, 0.1)}${ctx.dial('wing-stCap', 'Spar caps', Math.log(30), Math.log(3000), 0.01)}${ctx.dial('wing-stRib', 'Rib spacing', 0.2, 0.8, 0.05)}${braced ? ctx.dial('wing-stStrut', 'Strut', 150, 1500, 10) : ''}</ul></div>
      <div class="lab-dials lab-row"><label class="lab-sel">Material <select id="wing-mat">${Object.entries(S.MATERIALS).map(([k, m]) => `<option value="${k}">${m.name}</option>`).join('')}</select></label>
        <div class="fix" role="group" aria-label="Test"><button type="button" data-wv="load">Load</button><button type="button" data-wv="vibration">Vibration</button></div>
        <div class="fix" role="group" aria-label="Show"><button type="button" data-ws="1">Skin</button><button type="button" data-ws="0">Inside</button></div>
        <div class="fix" role="group" aria-label="Bending shown"><button type="button" data-wb="1">True bend</button><button type="button" data-wb="4">4 times</button></div></div>`;
    ctx.act.innerHTML = '<button type="button" class="b-run" id="wing-pull">Pull until it breaks</button><button type="button" class="b-board" id="wing-size">Size it</button>'; sideHtml();
    $('wing-n').addEventListener('input', (e) => { if (broken || view !== 'load') { broken = null; if (view !== 'load') setView('load'); } n = +e.target.value; frame(() => { if (res && n > res.up.n) n = res.up.n; if (res && res.down && n < res.down.n) n = res.down.n; paint(); readout(true); }); });
    const live = (id, k, f, d) => { const i = $(id); if (!i) return; const give = (now) => { broken = null; const v = +f(+i.value).toFixed(d); App.set({ [k]: v, stK: ratio({ [k]: v }) }, now); }; i.addEventListener('input', () => frame(() => give(true))); i.addEventListener('change', () => { frame(null); give(false); }); }, same = (v) => v;
    live('wing-stSkin', 'stSkin', same, 1); live('wing-stWeb', 'stWeb', same, 1); live('wing-stCap', 'stCap', Math.exp, 0); live('wing-stRib', 'stRib', same, 2); live('wing-stStrut', 'stStrut', same, 0);
    $('wing-mat').addEventListener('change', (e) => App.set({ stMat: e.target.value, stK: ratio({ stMat: e.target.value }) }, false));
    $('wing-pull').addEventListener('click', pull); $('wing-size').addEventListener('click', sizeIt); ctx.tray.addEventListener('click', press); ctx.side.addEventListener('click', pick); toggles();
  }
  function press(e) { const q = (k) => e.target.closest(`[data-${k}]`), v = q('wv'), s = q('ws'), b = q('wb'); if (v) setView(v.dataset.wv); if (s) { skin = s.dataset.ws === '1'; toggles(); paint(); } if (b) { big = +b.dataset.wb; toggles(); paint(); } }
  function pick(e) { const b = e.target.closest('[data-mode-n]'); if (!b) return; mode = +b.dataset.modeN; side(); readout(); }
  const canvas = () => ctx.view.renderer.domElement, look = ctx.perFrame(), point = (e) => { const q = { clientX: e.clientX, clientY: e.clientY, buttons: e.buttons, currentTarget: canvas() }; look(() => probe(q)); };
  let calmDown = 0;
  /** After an edit: a quick answer while the ruler moves, the full one when it rests. */
  function changed() { if (!on || !App.result) return; build(); if (designKey() === key && res) { paint(); readout(); return; } analyse(true); key = ''; clearTimeout(calmDown); calmDown = setTimeout(() => { if (on) analyse(false).then(side); }, 160); }
  function camera(cut) { const a = App.current, wide = ctx.view.camera.aspect > 1.15, D = Math.max(a.span, a.fusLength * 1.2) * (wide ? 1.62 : 1.65), c = new THREE.Vector3(0, wide ? 0.2 : 0.6, 0.36 * a.fusLength); ctx.view.camera.fov = wide ? 38 : 68; ctx.view.camera.updateProjectionMatrix(); ctx.flyTo({ pos: c.clone().add(new THREE.Vector3(-0.3, wide ? 0.52 : 0.36, -1).normalize().multiplyScalar(D)), tgt: c }, cut); }
  return {
    open() { on = true; broken = pulling = null; key = ''; ctx.world.dim(true); ctx.view.setOption('liftMode', 'off'); controls(); camera(false); ctx.read.innerHTML = '<h2>Building the wing</h2>'; setTimeout(() => { if (on) analyse(false).then(side); }, 30); raf = requestAnimationFrame(tick); canvas().addEventListener('pointermove', point); },
    close() { on = false; canvas().removeEventListener('pointermove', point); token++; sizing = false; cancelAnimationFrame(raf); clearTimeout(calmDown); clear(); if (ctx.view.craft) ctx.view.craft.wingParts.forEach((o) => { o.visible = true; }); ctx.world.dim(false); ctx.tray.removeEventListener('click', press); ctx.side.removeEventListener('click', pick); },
    changed, redraw() { side(); },
    get state() { return { n, res, st, broken, busy, view }; }, set(q) { n = q; paint(); readout(); }, pull, sizeIt, setView,
  };
}

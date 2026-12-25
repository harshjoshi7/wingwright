/*
 * Test lab, station 2: air loads on the whole aircraft. The panel model of lattice.js at any angle, sideslip and aileron,
 * with the drag and stall of the wing section from airfoil.js, drawn on the aircraft in the hangar.
 */
import * as THREE from 'three';

const D2R = Math.PI / 180, KT = 0.514444, G0 = 9.80665, RHO0 = 1.225, NC = 12;      // NC: colour steps along the chord
const col = (h) => new THREE.Color(h);
// lift pulls up: blue; pressed down: red; no load: light grey (two hues round a neutral middle)
const UP = [col(0xe4e6de), col(0x8fbfe4), col(0x2f7fc0), col(0x0d4377)], DOWN = [col(0xe4e6de), col(0xf0a48f), col(0xd8492e), col(0x8c1c0e)], USED = [col(0xf3eecb), col(0xf0c25a), col(0xe2762c), col(0xb3261a)];
const ramp = (list, t) => { t = Math.max(0, Math.min(1, t)) * (list.length - 1); const i = Math.min(list.length - 2, Math.floor(t)); return list[i].clone().lerp(list[i + 1], t - i); };
const css = (list) => list.map((c) => '#' + c.getHexString()).join(',');
const FULL = 2.4;                 // pressure difference (in dynamic pressures) with the full colour

export function createAir(ctx) {
  const { App, $, nf } = ctx, W = window.WW, AF = window.WWAirfoil, L = window.WWLattice, A = window.WWAnalysis, frame = ctx.perFrame();
  let net = null, on = false, key = '', lat = null, sec = null, r = null, start = null, grp = null, job = 0, der = null, curve = null, colour = 'load';
  const s = { alpha: 4, beta: 0, da: 0 };

  // --------------------------------------------------------------- numbers
  /** Rebuilds the panel model when the design has changed. */
  function model() {
    const ac = App.current, k = JSON.stringify(ac); if (k === key && lat) return; key = k; const res = App.result, at = W.isa(ac.altitude);
    lat = A.lattice(ac, res); sec = L.sections(lat, AF, net, A.sectionOf(ac), ac.cruiseTAS, at.mu / at.rho, { hTc: ac.hTc, vTc: ac.vTc, clmaxFactor: AF.CLMAX_FACTOR, xtr: 0.05 }); start = null; curve = null; der = null;
  }
  /** Drag area of what the panels leave out (fuselage, gear, struts, leaks), from the bench's build-up. */
  function rest() { return App.result.cruise.parts.filter((x) => !/^(Wing|Horizontal tail|Vertical tail)/.test(x.name)).reduce((t, x) => t + x.DA, 0) / App.current.area; }
  function solve(a, o) { const v = lat.runViscous(Object.assign({ alpha: a * D2R, trim: true }, o), sec, o && o.beta ? null : start); if (!o || !o.beta) start = v; v.CD = v.CDi + v.CDp + rest(); return v; }
  function run(rebuilt) {
    if (!on || !net || !App.result) return; model(); r = solve(s.alpha, { beta: s.beta * D2R, da: s.da * D2R });
    ctx.view.setFlight({ theta: s.alpha * D2R, psi: 0, phi: 0, up: 0.35 + Math.max(0, Math.sin(s.alpha * D2R)) * App.current.hArm * 0.85 }); draw(); readout(); span(); if (!curve) sweep(); else polars();
  }
  /** Trimmed polar and derivatives, a few points per frame so that the page stays quick. */
  function sweep() {
    cancelAnimationFrame(job); const pts = [], angles = []; for (let a = -3; a <= 22; a += 1.25) angles.push(a); let st = null, i = 0; const mine = lat;
    const step = () => { if (!on || mine !== lat) return; const t = performance.now(); while (i < angles.length && performance.now() - t < 9) { const v = lat.runViscous({ alpha: angles[i] * D2R, trim: true }, sec, st); st = v; pts.push({ a: angles[i], CL: v.CL, CD: v.CDi + v.CDp + rest(), de: v.de / D2R }); i++; }
      if (i < angles.length) { job = requestAnimationFrame(step); return; } der = L.derivatives(lat, L.trim(lat, App.result.cruise.CL)); curve = pts; polars(); numbers(); readout(); };
    job = requestAnimationFrame(step);
  }

  // -------------------------------------------------------------- the picture
  function clear() { if (!grp) return; grp.removeFromParent(); grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); grp = null; }
  function draw() {
    clear(); const craft = ctx.view.craft; if (!craft) return; grp = new THREE.Group(); const pos = [], cols = [], idx = [], edge = [];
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
    if (!r) return; const ac = App.current, res = App.result, m = res.model.mass, w = lat.strips.map((q, i) => i).filter((i) => lat.strips[i].name === 'wing'), area = (f) => w.reduce((t, i) => t + (f(i) ? lat.strips[i].area : 0), 0) / w.reduce((t, i) => t + lat.strips[i].area, 0), st = area((i) => r.stalled[i]), first = w.filter((i) => r.stalled[i]).map((i) => Math.abs(lat.strips[i].eta)), V = r.CL > 0.05 ? Math.sqrt(2 * m * G0 / (RHO0 * ac.area * r.CL)) : NaN;
    const e = r.CDi > 1e-5 ? r.CL * r.CL / (Math.PI * ac.span * ac.span / ac.area * r.CDi) : NaN, de = r.de / D2R, far = Math.abs(de) > 28; ctx.tag.classList.toggle('grounded', st > 0.02 || far);
    let turn = ''; if ((s.beta || s.da) && der && Number.isFinite(V) && st < 0.02) { const p = -r.Cl / der.Clp * 2 * V / ac.span / D2R; turn = `${nf(Math.abs(p))}°/s ${p > 0 ? 'right' : 'left'}`; }
    ctx.read.innerHTML = `<h2>${Number.isFinite(V) ? `Level at ${nf(V / KT)} kt` : 'No level flight'}</h2><p class="t-place">Sea level, ${nf(m)} kg, elevator in balance</p>` +
      (st > 0.02 ? `<p class="t-fault">${nf(100 * st)} % of the wing has stalled, ${Math.max(...first) > 0.75 ? 'out to the ailerons. Roll control suffers.' : 'the inner part first. The ailerons still work.'}</p>` : '') + (far ? '<p class="t-fault">The elevator cannot reach this angle.</p>' : '') +
      `<div class="t-score"><span>Lift / drag</span><strong>${nf(r.CL / r.CD, 1)}</strong></div>` +
      ctx.rows([['Lift coefficient', nf(r.CL, 2)], ['Drag coefficient', nf(r.CD, 4)], ['Drag due to lift', nf(r.CDi, 4)], ['Elevator', `${nf(Math.abs(de), 1)}°`, de > 0.05 ? 'down' : de < -0.05 ? 'up' : ''], ['Span efficiency', nf(e, 2)]].concat(turn ? [['Rolls at', turn]] : s.beta || s.da ? [['Rolling moment', nf(r.Cl, 4)]] : []));
    const set = (id, v, t) => { const i = $(id); if (!i) return; if (document.activeElement !== i || !i.matches(':active')) i.value = v; $(id + '-o').textContent = t; i.setAttribute('aria-valuetext', t); };
    const way = (v) => (v > 0 ? ' right' : v < 0 ? ' left' : ''); set('air-a', s.alpha, `${nf(s.alpha, 1)}°`); set('air-b', s.beta, `${nf(Math.abs(s.beta))}°${s.beta ? ' from the' + way(s.beta) : ''}`); set('air-d', s.da, `${nf(Math.abs(s.da))}°${way(s.da)}`); set('air-w', ac.washoutDeg, `${nf(ac.washoutDeg, 1)}°`); set('air-t', ac.taper, nf(ac.taper, 2));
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
    const ac = App.current;
    ctx.tray.innerHTML = `<div class="lab-dials"><ul>${ctx.dial('air-a', 'Angle of attack', -3, 22, 0.1)}${ctx.dial('air-b', 'Sideslip, wind', -15, 15, 1)}${ctx.dial('air-d', 'Aileron, roll', -20, 20, 1)}${ctx.dial('air-w', 'Wing twist at the tip', -6, 2, 0.1)}${ctx.dial('air-t', 'Tip chord / root chord', 0.25, 1, 0.01)}</ul>
      <div class="fix" role="group" aria-label="Colour"><button type="button" data-air="load">Pressure</button><button type="button" data-air="stall">Stall</button></div></div>`;
    ctx.act.innerHTML = '<button type="button" class="b-run" id="air-stall">Slow down to the stall</button>';
    ctx.side.innerHTML = `<div class="lab-ramp" id="air-ramp"></div>${ctx.legend([['new', 'This wing'], ['old', 'Ellipse, least drag']])}${ctx.figure('air-span', 'Lift along the span', 150)}${ctx.legend([['new', 'Panel model'], ['old', 'Handbook estimate']])}${ctx.figure('air-polar', 'Lift against drag, whole aircraft', 165)}<details class="lab-more-d"><summary>Stability numbers</summary><div id="air-der"></div></details>`;
    const live = (id, k) => $(id).addEventListener('input', (e) => frame(() => { s[k] = +e.target.value; run(); })); live('air-a', 'alpha'); live('air-b', 'beta'); live('air-d', 'da');
    [['air-w', 'washoutDeg'], ['air-t', 'taper']].forEach(([id, k]) => { $(id).addEventListener('input', (e) => frame(() => App.set({ [k]: +e.target.value }, true))); $(id).addEventListener('change', (e) => { frame(null); App.set({ [k]: +e.target.value }, false); }); });
    ctx.tray.addEventListener('click', press); $('air-stall').addEventListener('click', slow); $('air-b').addEventListener('dblclick', () => { s.beta = 0; run(); }); $('air-d').addEventListener('dblclick', () => { s.da = 0; run(); }); paintKey();
  }
  function press(e) { const b = e.target.closest('[data-air]'); if (!b) return; colour = b.dataset.air; paintKey(); draw(); }
  function paintKey() {
    document.querySelectorAll('[data-air]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.air === colour)); const el = $('air-ramp'); if (!el) return;
    el.innerHTML = colour === 'load' ? `<p>Pressure difference across the surface</p><i style="background:linear-gradient(90deg,${css(DOWN.slice().reverse())},${css(UP.slice(1))})"></i><p><span>pressed down</span><span>none</span><span>pulled up</span></p>` : `<p>Share of the stall angle used by each strip</p><i style="background:linear-gradient(90deg,${css(USED)})"></i><p><span>0 %</span><span>50 %</span><span>stalled</span></p>`;
  }
  let slowing = 0;
  /** Raises the angle until a fifth of the wing has let go. */
  function slow() {
    cancelAnimationFrame(slowing); colour = 'stall'; paintKey(); s.alpha = Math.min(s.alpha, 5); s.beta = s.da = 0; let last = performance.now(); if (ctx.calm) s.alpha = 12;
    const step = (t) => { if (!on) return; s.alpha = Math.min(22, s.alpha + Math.min(0.05, (t - last) / 1000) * 3.2); last = t; run(); const w = lat.strips.map((q, i) => i).filter((i) => lat.strips[i].name === 'wing'); if (s.alpha < 22 && w.filter((i) => r.stalled[i]).length / w.length < 0.2) slowing = requestAnimationFrame(step); };
    slowing = requestAnimationFrame(step);
  }
  function camera(cut) { const a = App.current, S = Math.max(a.span, a.fusLength * 1.25), wide = ctx.view.camera.aspect > 1.15, k = wide ? 1 : 1.35, c = new THREE.Vector3(0, 0.7, 0.42 * a.fusLength); ctx.view.camera.fov = wide ? 38 : 56; ctx.view.camera.updateProjectionMatrix(); ctx.flyTo({ pos: c.clone().add(new THREE.Vector3(-0.58, 0.55, -0.92).normalize().multiplyScalar(1.42 * S * k)), tgt: c }, cut); }
  return {
    open() {
      on = true; ctx.world.dim(true); ctx.view.setOption('liftMode', 'off'); controls(); camera(false); ctx.read.innerHTML = '<h2>Building the panels</h2>';
      ctx.net().then((n) => { net = n; if (on) setTimeout(() => { if (on) run(); }, 30); }).catch(() => { ctx.read.innerHTML = '<h2>No airfoil data</h2><p class="t-fault">Check the connection, then open this station again.</p>'; });
    },
    close() { on = false; cancelAnimationFrame(slowing); clear(); ctx.world.dim(false); ctx.view.setFlight(null); ctx.tray.removeEventListener('click', press); },
    changed() { if (on && net) run(); }, redraw() { if (on && r) { span(); polars(); } },
    get state() { return { s, r, der, curve }; }, set(o) { Object.assign(s, o); run(); },
  };
}

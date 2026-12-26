/*
 * Test lab, station 1: an airfoil in a smoke tunnel. Turn it, pull its surface into another shape, compare it with the
 * section on the aircraft and put it on the wing. Forces and boundary layer from airfoil.js, smoke lines from flow2d.js,
 * pressure, speed and temperature of the air at the chosen height from field.js.
 */
import * as Ink from './contour.js?v=20261226i';
const D2R = Math.PI / 180, KT = 0.514444, FT = 0.3048, NU = 1.4607e-5, H_TOP = 8000;      // NU: kinematic viscosity at sea level

export function createFoil(ctx) {
  const { App, $, nf, calm } = ctx, W = window.WW, AF = window.WWAirfoil, F2 = window.WWFlow2D, F = window.WWField, LIB = window.WWAirfoils, P = window.WW_PRESETS;
  const cv = ctx.cv, g = cv.getContext('2d'), still = document.createElement('canvas'), sg = still.getContext('2d'), frame = ctx.perFrame();
  let net = null, on = false, raf = 0, fromKey = '';
  let k = null, name = '', alpha = 4, kt = 0, rough = true, view = 'field', what = 'pressure', level = true;      // what is in the tunnel and what is shown
  let ref = null, flow = null, op = null, sol = null, lines = [], polar = null, refPolar = null, trip = null, hover = null, drag = null, box = null;
  let A = null, sec = null, lite = null, scale = null, probe = null, high = null;      // air at this height, field round the section, colours

  // --------------------------------------------------------------- numbers
  const mac = () => App.result.model.geom.mac, airAt = (h) => F.air(W, h, kt * KT), Re = (a) => { const q = a || airAt(App.current.altitude); return q.rho * q.V * mac() / q.mu; }, finish = (r, M) => Object.assign({ mach: M || 0 }, r ? { xtrU: 0.05, xtrL: 0.05 } : {});
  const sweep = (w, re, r, step, M) => AF.polar(net, w, re, Object.assign({ from: -8, to: 21, step }, finish(r, M)));
  /** One operating point at a height: forces, boundary layer and surface pressures of the frictionless flow. */
  function point(fl, a, q) { const o = AF.evaluate(net, k, a, Re(q), Object.assign({ bl: true }, finish(rough, q.M))); return { op: o, sol: fl.solve({ alpha: a, bl: o, cl: o.cl * Math.sqrt(1 - q.M * q.M) }) }; }
  /** Angle at which the section carries the aircraft's weight in level flight, or null when it cannot. */
  function levelAt(q) {
    const cl = App.result.model.mass * 9.80665 / (q.q * App.current.area), f = (a) => AF.evaluate(net, k, a, Re(q), finish(rough, q.M)).cl; let lo = -6, hi = polar && polar.aStall ? Math.min(16, polar.aStall) : 14; if (f(hi) < cl) return null;
    for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (f(m) < cl) lo = m; else hi = m; } return (lo + hi) / 2;
  }
  /** What a new shape, angle or speed needs. how: 'turn' (same shape), 'shape', 'air' (speed or height), 'end' (a change is finished). */
  let fine = true;
  function run(how) {
    if (!net || !k) return; fine = how === 'end'; A = airAt(App.current.altitude);
    if ((how !== 'turn' && how !== 'air') || !flow) { flow = F2.create(AF, k, { n: how === 'end' ? 46 : 38 }); lite = F2.create(AF, k, { n: 38, grid: false }); }
    if (level) { const a = levelAt(A); if (a == null) { level = false; ctx.toast(`This section cannot carry the aircraft at ${nf(kt)} kt up here. Fly faster or lower.`); toggles(); } else alpha = a; }
    const p = point(flow, alpha, A); op = p.op; sol = p.sol; sec = F.section(AF, k, flow, sol, op, alpha);
    if (how !== 'turn' || !polar) polar = sweep(k, Re(A), rough, how === 'end' ? 0.5 : 1.5, A.M);
    const key = [ref.key, Re(A), A.M, rough].join(); if (!refPolar || refPolar.key !== key) { refPolar = sweep(ref.k, Re(A), rough, how === 'end' ? 0.5 : 1.5, A.M); refPolar.key = how === 'end' ? key : ''; }
    trip = separation(); smoke(); paintStill(); if (calm) draw(0); readout(); if (view === 'field') heights(); charts();
  }
  /** Lowest and highest value of the shown quantity on the surface at a height, outside the boundary layer. */
  function extremes(q, cp) { const lo = Math.min(...cp), v = [F.state(q, lo, 1), F.state(q, Math.min(1, Math.max(...cp)), 1)], S = F.SHOW[what], g = v.map(S.get); return { free: S.free(q), lo: Math.min(...g), hi: Math.max(...g), peak: v[0] }; }
  /** The same section from sea level to the highest cruise height, at the same true airspeed. */
  function heights() {
    high = []; for (let i = 0; i <= 8; i++) { const h = H_TOP * i / 8, q = airAt(h), a = level ? levelAt(q) : alpha; if (a == null) break; const p = point(lite, a, q); high.push(Object.assign({ h, a, q, op: p.op }, extremes(q, p.sol.cp))); }
  }
  /** Where the flow leaves the surface: turbulent shape factor above 3.3 and staying there. Upper and lower, in chords, or null. */
  function separation() {
    const X = AF.BL_X, f = (s, x0) => { let at = null; for (let i = X.length - 1; i > 0 && X[i] > x0; i--) { if (s.H[i] > 3.3) at = X[i]; else break; } return at != null && at < 0.97 ? at : null; };
    return { u: f(op.upper, op.xtrU + 0.02), l: f(op.lower, op.xtrL + 0.02) };
  }
  /** Two outlines count as the same section when they differ by less than 0.1 % of the chord. */
  const alike = (a, b) => { for (let i = 1; i < 40; i++) { const x = (i / 40) ** 2; if (Math.abs(AF.surface(a, x, 1) - AF.surface(b, x, 1)) > 1e-3 || Math.abs(AF.surface(a, x, -1) - AF.surface(b, x, -1)) > 1e-3) return false; } return true; };
  const same = () => !!ref && alike(k, ref.k);

  /** The section on the aircraft now, for comparison. */
  function reference() { const a = App.current, f = W.parseFoil(a.foil); return { name: f ? f.name : 'NACA ' + a.naca, k: f ? f.k.slice() : AF.naca(a.naca), key: a.foil || a.naca }; }

  // ------------------------------------------------------------- geometry
  /** Where the section goes: beside the card in a window, below it on a phone. */
  function layout() {
    const w = cv.clientWidth, h = cv.clientHeight, r = (el) => el.getBoundingClientRect(), o = r(cv), t = r(ctx.tag), big = t.right - o.left < 0.6 * w, s = r(ctx.side), tr = r(ctx.tray), st = r($('stations'));
    const L = big ? t.right - o.left + 34 : 20, R = big && s.width && s.left > t.right + 160 ? s.left - o.left - 34 : w - 20, ck = r(ctx.key), T = Math.max(big ? st.bottom : t.bottom, big ? ck.bottom : 0) - o.top + 12, B = (!big && ck.height ? ck.top : tr.top) - o.top - 12, S = Math.max(120, Math.min((R - L) * 0.76, (B - T) * 1.25));
    return { w, h, S, x: (L + R) / 2 - 0.25 * S, y: (T + B) / 2, L, R, T, B };
  }
  const SX = (x) => box.x + (x - 0.25) * box.S, SY = (y) => box.y - y * box.S;
  const turn = (bx, by) => { const c = Math.cos(alpha * D2R), s = Math.sin(alpha * D2R), q = bx - 0.25; return [0.25 + q * c + by * s, -q * s + by * c]; };
  const scr = (bx, by) => { const p = turn(bx, by); return [SX(p[0]), SY(p[1])]; };
  function body(px, py) { const x = (px - box.x) / box.S, y = (box.y - py) / box.S, c = Math.cos(alpha * D2R), s = Math.sin(alpha * D2R); return [0.25 + x * c - y * s, x * s + y * c]; }

  function smoke() {
    box = layout(); const x0 = Math.max(-1.65, -box.x / box.S + 0.22), x1 = Math.min(2.95, (box.w - box.x) / box.S + 0.3), top = Math.min(1.6, box.y / box.S), bot = Math.max(-1.6, -(box.h - box.y) / box.S), gap = box.w > 900 ? 0.05 : 0.065;
    lines = []; for (let y = Math.ceil(bot / gap) * gap; y < top; y += gap) lines.push(flow.trace(alpha, x0, y - 0.004, x1));
  }

  /** The air at a point of the screen, or null inside the section. */
  const spot = {}, air1 = {};
  function airOn(px, py, line) {
    const x = (px - box.x) / box.S, y = (box.y - py) / box.S, c = Math.cos(alpha * D2R), s = Math.sin(alpha * D2R), bx = 0.25 + x * c - y * s; sec.at(bx, x * s + y * c, spot);
    return spot.in ? null : F.state(A, spot.cp, line && bx < 1 ? 1 : spot.slow, air1);
  }
  /**
   * Colours: the ends follow the section and the angle; pressures keep the steps they would have at sea level at this speed,
   * so that thinner air shows as fewer lines and paler colours, but never go below a vacuum. A sharp suction peak runs past the end of the scale.
   */
  function scaleNow() {
    const S = F.SHOW[what], q = what === 'pressure' ? airAt(0) : A, c0 = Math.min(-0.4, ...sol.cp), lo = c0 > -1.5 ? c0 : -1.5 + 0.35 * (c0 + 1.5), a = S.get(F.state(q, lo, 1)), b = S.get(F.state(q, 1, 1)), free = S.free(q);
    const d = [Math.min(a, b) - free, Math.max(a, b) - free], here = S.free(A); if (what === 'speed' || what === 'mach') d[0] = -free; if (what === 'pressure') d[0] = Math.max(d[0], -0.95 * here); return Ink.scaleOf(F, here + d[0], here, here + d[1], 24);
  }
  const pic = document.createElement('canvas'), pg = pic.getContext('2d'), close = document.createElement('canvas'), cg = close.getContext('2d');
  function paintField(c) {
    const { w, h } = box, S = F.SHOW[what], px = fine ? 4 : 8, nx = Math.ceil(w / px) + 1, ny = Math.ceil(h / px) + 1, v = new Float32Array(nx * ny), l = new Float32Array(nx * ny); scale = scaleNow();
    for (let r = 0, q = 0; r < ny; r++) for (let i = 0; i < nx; i++, q++) { let s = airOn(i * px, r * px); if (!s) { v[q] = l[q] = NaN; continue; } v[q] = S.get(s); if (spot.slow < 1) s = airOn(i * px, r * px, true); l[q] = S.get(s); }
    const W2 = (nx - 1) * 2 * (px / 4), H2 = (ny - 1) * 2 * (px / 4); if (pic.width !== W2 || pic.height !== H2) { pic.width = W2; pic.height = H2; } const img = pg.createImageData(W2, H2); Ink.paint(img, v, nx, ny, scale); pg.putImageData(img, 0, 0);
    c.imageSmoothingEnabled = true; c.drawImage(pic, 0, 0, (nx - 1) * px, (ny - 1) * px);
    // once more in fine steps close to the surface, for the boundary layer and the start of the wake
    const z = fine ? 1.5 : 3, m = 0.07 * box.S, q0 = scr(0, 0), q1 = scr(1, 0), x0 = Math.max(0, Math.min(q0[0], q1[0]) - m), y0 = Math.max(0, Math.min(q0[1], q1[1]) - 0.16 * box.S), cw = Math.ceil((Math.min(w, Math.max(q0[0], q1[0]) + 0.4 * box.S) - x0) / z), ch = Math.ceil((Math.min(h, Math.max(q0[1], q1[1]) + 0.16 * box.S) - y0) / z);
    if (cw > 2 && ch > 2) {
      const f = new Float32Array(cw * ch); for (let j = 0, q = 0; j < ch; j++) for (let i = 0; i < cw; i++, q++) { const u = airOn(x0 + i * z, y0 + j * z); f[q] = u ? S.get(u) : NaN; }
      close.width = cw; close.height = ch; const im = cg.createImageData(cw, ch); Ink.paint(im, f, cw, ch, scale); cg.putImageData(im, 0, 0); c.drawImage(close, x0, y0, (cw - 1) * z, (ch - 1) * z);
    }
    c.strokeStyle = 'rgba(20,28,18,.36)'; c.lineWidth = 1; c.beginPath(); Ink.isolines(l, nx, ny, scale, (x1, y1, x2, y2) => { c.moveTo(x1 * px, y1 * px); c.lineTo(x2 * px, y2 * px); }); c.stroke();
    const el = ctx.key; if (el) { el.querySelector('.ck').innerHTML = Ink.key(scale, S, nf); }
  }

  // -------------------------------------------------------------- drawing
  const stroke = (c, l, from, to) => { c.beginPath(); for (let i = from; i < to; i++) { const x = SX(l.x[i]), y = SY(l.y[i]); if (i === from) c.moveTo(x, y); else c.lineTo(x, y); } c.stroke(); };
  function outline(c, w) { const p = AF.coords(w, 70); c.beginPath(); p.forEach((q, i) => { const s = scr(q[0], q[1]); if (i) c.lineTo(s[0], s[1]); else c.moveTo(s[0], s[1]); }); c.closePath(); }
  function text(c, s, x, y, o) { o = o || {}; const lit = view === 'field'; c.font = `${o.w || 500} ${o.size || 14}px Saira, "Arial Narrow", sans-serif`; c.textAlign = o.a || 'left'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = lit ? 'rgba(244,245,239,.9)' : 'rgba(16,23,15,.85)'; c.lineWidth = 4; c.strokeText(s, x, y); c.fillStyle = o.c || (lit ? '#1f2a1b' : '#eef1e6'); c.fillText(s, x, y); }

  /** Everything that only changes with the shape, the angle or the speed. */
  function paintStill() {
    const d = Math.min(2, devicePixelRatio || 1), { w, h, S } = box; if (!w) return; [cv, still].forEach((c) => { if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); } });
    const c = sg; c.setTransform(d, 0, 0, d, 0, 0); const bg = c.createRadialGradient(box.x + 0.25 * S, box.y, S * 0.2, box.x + 0.25 * S, box.y, Math.max(w, h) * 0.75); bg.addColorStop(0, '#26331f'); bg.addColorStop(1, '#10170f'); c.fillStyle = bg; c.fillRect(0, 0, w, h); const lit = view === 'field', ink = lit ? '31,42,27' : '236,238,230'; if (lit) paintField(c);
    // turntable in the tunnel wall, with its angle scale
    const R = S * 0.9; c.lineWidth = 1.5; c.strokeStyle = `rgba(${ink},.16)`; c.beginPath(); c.arc(box.x, box.y, R, 0, 7); c.stroke();
    for (let a = -10; a <= 25; a++) { const q = a * D2R, l = a % 5 ? 6 : 13; c.strokeStyle = `rgba(${ink},${a % 5 ? 0.3 : 0.65})`; c.beginPath(); c.moveTo(box.x + R * Math.cos(q), box.y + R * Math.sin(q)); c.lineTo(box.x + (R - l) * Math.cos(q), box.y + (R - l) * Math.sin(q)); c.stroke(); }
    c.lineCap = 'round'; c.lineJoin = 'round'; if (!lit) lines.forEach((l) => { c.strokeStyle = 'rgba(226,238,240,.07)'; c.lineWidth = 6; stroke(c, l, 0, l.x.length); c.strokeStyle = 'rgba(226,238,240,.34)'; c.lineWidth = 1.3; stroke(c, l, 0, l.x.length); });
    // wake and separated air, behind the model
    [['u', 1, op.upper], ['l', -1, op.lower]].forEach(([n, side, s]) => {
      if (lit || trip[n] == null) return; const X = AF.BL_X, dst = (x) => { const f = Math.max(0, Math.min(X.length - 1.001, x * X.length - 0.5)), i = Math.floor(f); const v = (j) => s.theta[j] * s.H[j]; return v(i) + (f - i) * (v(i + 1) - v(i)); };
      c.beginPath(); let first = true; for (let x = trip[n]; x <= 1.0001; x += 0.02) { const q = scr(Math.min(1, x), AF.surface(k, Math.min(1, x), side)); if (first) c.moveTo(q[0], q[1]); else c.lineTo(q[0], q[1]); first = false; }
      for (let x = 1; x >= trip[n]; x -= 0.02) { const q = scr(x, AF.surface(k, x, side) + side * 1.2 * dst(x)); c.lineTo(q[0], q[1]); } c.closePath(); c.fillStyle = 'rgba(198,47,29,.28)'; c.fill();
    });
    if (!same()) { outline(c, ref.k); c.setLineDash([7, 5]); c.strokeStyle = lit ? '#1f2a1b' : '#7fb4dc'; c.lineWidth = 1.8; c.stroke(); c.setLineDash([]); }
    // the model: a rib with lightening holes
    outline(c, k); c.fillStyle = '#c5cd4d'; c.fill(); c.strokeStyle = lit ? '#1f2a1b' : '#f4f6e8'; c.lineWidth = 1.6; c.stroke();
    c.fillStyle = '#8d9431'; [0.14, 0.3, 0.44, 0.57, 0.68, 0.78].forEach((x) => { const u = AF.surface(k, x, 1), l = AF.surface(k, x, -1), q = scr(x, (u + l) / 2), r = Math.min(0.055, 0.3 * (u - l)) * S; if (r > 2) { c.beginPath(); c.arc(q[0], q[1], r, 0, 7); c.fill(); } });
    if (view === 'pressure') pressures(c); else if (!lit) layer(c);
    marks(c);
    const q = alpha * D2R, e = [box.x + (R + 3) * Math.cos(q), box.y + (R + 3) * Math.sin(q)]; c.fillStyle = '#f0683f'; c.beginPath(); c.moveTo(e[0], e[1]); c.lineTo(e[0] + 13 * Math.cos(q - 0.4), e[1] + 13 * Math.sin(q - 0.4)); c.lineTo(e[0] + 13 * Math.cos(q + 0.4), e[1] + 13 * Math.sin(q + 0.4)); c.fill();
    text(c, `${nf(alpha, 1)}°`, box.x + (R - 20) * Math.cos(q), box.y + (R - 20) * Math.sin(q) + (w > 900 ? 0 : 20), { w: 700, size: 17, a: 'right' });
  }
  /** Boundary layer at its true thickness, up to where it leaves the surface. */
  function layer(c) {
    const X = AF.BL_X; [[1, op.upper, trip.u], [-1, op.lower, trip.l]].forEach(([side, s, end]) => {
      const top = [], low = []; X.forEach((x, i) => { if (end != null && x > end) return; const H = Math.max(1.2, s.H[i]), de = s.theta[i] * (3.15 + 1.72 / (H - 1) + H), y = AF.surface(k, x, side), sl = (AF.surface(k, x + 0.004, side) - AF.surface(k, Math.max(0, x - 0.004), side)) / 0.008, m = Math.hypot(1, sl); low.push(scr(x, y)); top.push(scr(x - side * sl / m * de, y + side * de / m)); if (i === X.length - 1) { const q = scr(1.22, AF.surface(k, 1, side) - side * 0.002 + 0.22 * Math.tan(alpha * D2R) * 0.8), r = scr(1, AF.surface(k, 1, side)); low.push(r, q); top.push(q); } });
      if (low.length < 2) return; c.beginPath(); low.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); top.reverse().forEach((p) => c.lineTo(p[0], p[1])); c.closePath(); c.fillStyle = 'rgba(240,104,63,.55)'; c.fill();
    });
  }
  /** Suction pulls the surface outwards, pressure pushes it in: one arrow per panel, true to scale among each other. */
  function pressures(c) {
    let last = -9; const peak = Math.max(2.2, ...sol.cp.map((v) => -v)), len = 0.36 / peak;
    flow.panels.forEach((p, i) => {
      const at = p.cx; if (Math.abs(at - last) < 0.024 && !(at < 0.02 && i % 2)) return; last = at; const v = sol.cp[i], a = scr(p.cx + p.nx * 0.006, p.cy + p.ny * 0.006), b = scr(p.cx + p.nx * (0.006 + Math.abs(v) * len), p.cy + p.ny * (0.006 + Math.abs(v) * len));
      const [s, e] = v < 0 ? [a, b] : [b, a], dx = e[0] - s[0], dy = e[1] - s[1], m = Math.hypot(dx, dy); if (m < 3) return; const ux = dx / m, uy = dy / m, z = Math.min(8, 3 + m * 0.2);
      c.strokeStyle = c.fillStyle = v < 0 ? '#6db4e8' : '#ff7a55'; c.lineWidth = 2; c.beginPath(); c.moveTo(s[0], s[1]); c.lineTo(e[0] - ux * z * 0.7, e[1] - uy * z * 0.7); c.stroke(); c.beginPath(); c.moveTo(e[0], e[1]); c.lineTo(e[0] - ux * z - uy * z * 0.45, e[1] - uy * z + ux * z * 0.45); c.lineTo(e[0] - ux * z + uy * z * 0.45, e[1] - uy * z - ux * z * 0.45); c.fill();
    });
  }
  function marks(c) {
    const pin = (x, side, up, s, col) => { const y = AF.surface(k, x, side), a = scr(x, y), b = scr(x, y + side * (view === 'pressure' ? 0.03 : up)); c.strokeStyle = col; c.lineWidth = 1.5; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); c.fillStyle = col; c.beginPath(); c.arc(a[0], a[1], 4, 0, 7); c.fill(); const right = b[0] + 170 > box.R + 20; if (view !== 'pressure') text(c, s, b[0] + (right ? -7 : 7), b[1] - side * 6, { a: right ? 'right' : 'left' }); };
    if (!rough && op.xtrU < 0.98) pin(op.xtrU, 1, 0.17, 'Turns turbulent here', '#ffd34d'); if (!rough && op.xtrL < 0.98) pin(op.xtrL, -1, 0.13, 'Turns turbulent here', '#ffd34d');
    if (trip.u != null) pin(trip.u, 1, 0.26, 'Leaves the surface here', '#ff7a55'); if (trip.l != null) pin(trip.l, -1, 0.2, 'Leaves the surface here', '#ff7a55');
  }

  // loose air behind the point of separation: drawn, not computed
  const PUFF = Array.from({ length: 64 }, (_, i) => { const r = (n) => { const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5; return v - Math.floor(v); }; return { a: r(1), v: r(2), s: 0.6 + 0.8 * r(3), p: 6.3 * r(4) }; });
  const SOFT = document.createElement('canvas'); SOFT.width = SOFT.height = 64; { const s = SOFT.getContext('2d'), q = s.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, 'rgba(255,226,214,.8)'); q.addColorStop(1, 'rgba(255,226,214,0)'); s.fillStyle = q; s.fillRect(0, 0, 64, 64); }
  function draw(t) {
    if (!box || !op) return; const d = Math.min(2, devicePixelRatio || 1), c = g; c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(still, 0, 0); c.setTransform(d, 0, 0, d, 0, 0);
    if (!calm) {
      const T = t / 1000 * 0.85, gap = 0.42, w = 0.13; c.lineCap = 'round'; c.lineWidth = view === 'smoke' ? 2.4 : 1.4; c.strokeStyle = view === 'pressure' ? 'rgba(236,246,248,.4)' : view === 'field' ? 'rgba(20,28,18,.5)' : 'rgba(240,248,250,.85)'; c.beginPath();
      lines.forEach((l, q) => { const n = l.t.length, end = l.t[n - 1]; let i = 0; for (let a = ((T + (view === 'field' ? q * 0.618 * gap : 0)) % gap) - gap; a < end; a += gap) { while (i < n && l.t[i] < a) i++; let j = i; if (j >= n - 1) break; c.moveTo(SX(l.x[j]), SY(l.y[j])); while (j < n - 1 && l.t[j] < a + w) { j++; c.lineTo(SX(l.x[j]), SY(l.y[j])); } } }); c.stroke();
      [['u', 1], ['l', -1]].forEach(([n, side]) => {
        if (view === 'field' || trip[n] == null) return; const x0 = trip[n], s = side > 0 ? op.upper : op.lower, m = s.H.length - 1, D = Math.max(0.03, 1.15 * s.theta[m] * s.H[m]), ex = 1.75;
        PUFF.forEach((q) => { const back = q.v < 0.35, u = (q.a + (back ? -0.05 : 0.16) * T / (ex - x0) + 9) % 1, x = back ? x0 + u * Math.max(0.05, 1 - x0) : x0 + u * (ex - x0), e = Math.max(0, x - 1), hgt = D * Math.min(1, 0.15 + (Math.min(1, x) - x0) / Math.max(0.05, 1 - x0)), y = (x < 1 ? AF.surface(k, x, side) : AF.surface(k, 1, side) + e * Math.tan(alpha * D2R) * 0.85) + side * hgt * (q.v + 0.18 * Math.sin(q.p + T * 3)) * (1 + 0.5 * e), p = scr(x, y), r = (0.02 + 0.2 * D) * q.s * box.S * (1 + e);
          c.globalAlpha = 0.5 * Math.min(1, 5 * u, 5 * (1 - u)); c.drawImage(SOFT, p[0] - r, p[1] - r, 2 * r, 2 * r); }); c.globalAlpha = 1;
      });
    }
    const h = drag && drag.side ? drag : hover; if (h) handle(c, h); else if (probe && view === 'field' && !drag) reading(c);
  }
  /** What a probe under the pointer would read. */
  function reading(c) {
    const s = airOn(probe[0], probe[1]); if (!s) return; const S = F.SHOW, dp = (s.p - A.p) / 100, L = [[S.speed.name, `${nf(s.V / KT)} kt`], [S.pressure.name, `${nf(s.p / 100, 1)} hPa`], ['Against outside', `${dp < 0 ? '−' : '+'}${nf(Math.abs(dp), 1)} hPa`], [S.temp.name, `${nf(s.T - 273.15, 1)} °C`], [S.mach.name, nf(s.M, 3)]], w = 208, h = 14 + 21 * L.length, x = probe[0] + 20 + w > box.w - 8 ? probe[0] - 20 - w : probe[0] + 20, y = Math.max(8, Math.min(box.h - h - 8, probe[1] - h / 2));
    c.strokeStyle = '#1f2a1b'; c.lineWidth = 1.5; c.beginPath(); c.arc(probe[0], probe[1], 5, 0, 7); c.moveTo(probe[0] + (x > probe[0] ? 5 : -5), probe[1]); c.lineTo(x > probe[0] ? x : x + w, probe[1]); c.stroke(); c.fillStyle = '#1f2a1b'; c.fillRect(x, y, w, h);
    c.textBaseline = 'middle'; L.forEach(([a, b], i) => { const yy = y + 17.5 + 21 * i; c.font = '500 13.500px Saira, "Arial Narrow", sans-serif'; c.fillStyle = '#c9cfbe'; c.textAlign = 'left'; c.fillText(a, x + 12, yy); c.font = '600 14.500px Saira, "Arial Narrow", sans-serif'; c.fillStyle = '#fff'; c.textAlign = 'right'; c.fillText(b, x + w - 12, yy); });
  }
  function handle(c, h) {
    const y = AF.surface(k, h.x, h.side), a = scr(h.x, y), ang = -alpha * D2R, n = [Math.sin(ang), -Math.cos(ang)]; c.save(); c.translate(a[0], a[1]);
    c.fillStyle = '#fff'; c.strokeStyle = '#1f2a1b'; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, 8, 0, 7); c.fill(); c.stroke(); c.fillStyle = '#fff'; [-1, 1].forEach((s) => { c.beginPath(); const o = 14, z = 7; c.moveTo(-n[0] * s * (o + z), -n[1] * s * (o + z)); c.lineTo(-n[0] * s * o + n[1] * z * 0.7, -n[1] * s * o - n[0] * z * 0.7); c.lineTo(-n[0] * s * o - n[1] * z * 0.7, -n[1] * s * o + n[0] * z * 0.7); c.fill(); }); c.restore();
    let cp = 0, best = 9; flow.panels.forEach((p, i) => { const d = Math.abs(p.cx - h.x); if ((p.ny > 0) === (h.side > 0) && d < best) { best = d; cp = sol.cp[i]; } });
    text(c, drag && drag.side ? `Thickness ${nf(100 * AF.measure(k).t, 1)} %` : view === 'pressure' ? `Pressure coefficient ${nf(cp, 2)}` : 'Pull to reshape', a[0] + 18, a[1] - h.side * 24, { w: 600, size: 15 });
  }
  function tick(t) { if (!on) return; if (net) draw(t); raf = requestAnimationFrame(tick); }

  // ------------------------------------------------------------- read-outs
  function readout() {
    const m = AF.measure(k), r = refPolar, b = AF.evaluate(net, ref.k, alpha, Re(A), finish(rough, A.M)), peak = F.state(A, Math.min(...sol.cp), 1), eq = same(), dif = (v, w, d) => (eq || Math.abs(v - w) < 0.5 * Math.pow(10, -d) ? '' : `${v > w ? '+' : '−'}${nf(Math.abs(v - w), d)}`);
    const stalled = trip.u != null && alpha > polar.aStall - 1.01, neg = alpha < 0 && trip.l != null && trip.l < 0.7; ctx.tag.classList.toggle('grounded', stalled || neg);
    ctx.read.innerHTML = `<h2>${name}</h2><p class="t-place">${eq ? 'On the aircraft now' : `The aircraft has ${ref.name}`}, ${nf(kt)} kt at ${nf(A.h / FT)} ft</p>` +
      (stalled || neg ? `<p class="t-fault">Stalled. The air leaves the ${neg ? 'lower' : 'upper'} side ${nf(100 * (neg ? trip.l : trip.u))} % of the way back.</p>` : '') +
      `<div class="t-score"><span>Lift coefficient</span><strong>${nf(op.cl, 2)}</strong></div>` +
      (peak.M > 1 ? `<p class="t-fault">The air reaches Mach ${nf(peak.M, 2)} over the surface. Shock waves are not in this method, so expect more drag than it shows.</p>` : '') +
      ctx.rows([['Drag coefficient', nf(op.cd, 4), '', dif(op.cd, b.cd, 4)], ['Lift / drag', nf(op.cl / op.cd), '', dif(op.cl / op.cd, b.cl / b.cd, 0)], ['Pitching moment', nf(op.cm, 3), '', dif(op.cm, b.cm, 3)],
        ['Highest lift', nf(polar.clmax, 2), `at ${nf(polar.aStall, 0)}°`, dif(polar.clmax, r.clmax, 2)], ['Thickness, camber', `${nf(100 * m.t, 1)}, ${nf(100 * m.c, 1)}`, '%']].concat(view === 'field' ? [] : [['Reynolds number', nf(Re(A) / 1e6, 1), 'million']])) +
      (op.conf < 0.5 ? '<p class="t-fault">The method is less sure at this angle and shape. Treat the numbers as a rough guide.</p>' : '');
    const mt = $('foil-mount'); if (mt) mt.disabled = eq && rough === refRough();
    const set = (id, v, s) => { const i = $(id); if (!i) return; if (document.activeElement !== i || !i.matches(':active')) i.value = v; $(id + '-o').textContent = s; i.setAttribute('aria-valuetext', s); };
    set('foil-a', alpha, `${nf(alpha, 1)}°`); set('foil-v', kt, `${nf(kt)} kt`); set('foil-h', A.h, `${nf(A.h / FT)} ft`); set('foil-t', 100 * m.t, `${nf(100 * m.t, 1)} %`); set('foil-c', 100 * m.c, `${nf(100 * m.c, 1)} %`);
    cv.setAttribute('aria-label', `${name} at ${nf(alpha, 1)} degrees and ${nf(A.h / FT)} feet: lift coefficient ${nf(op.cl, 2)}, drag coefficient ${nf(op.cd, 4)}`);
  }
  /** Side panel of the contour view: this section at sea level and here, and the shown quantity over height. */
  function compare() {
    const el = $('foil-alt'); if (!el || !high || !high.length) return; const S = F.SHOW[what], p = point(lite, alpha, A), here = Object.assign({ q: A, a: alpha, op: p.op }, extremes(A, p.sol.cp)), sea = high[0], chord = mac(), up = (o) => o.op.cl * o.q.q * chord, row = (l, f, d) => `<tr><th>${l}</th><td>${nf(f(sea), d)}</td><td>${nf(f(here), d)}</td></tr>`;
    el.innerHTML = `<table class="lab-table"><thead><tr><th>${nf(kt)} kt true airspeed</th><td>Sea level</td><td>${nf(A.h / FT)} ft</td></tr></thead><tbody>${row('Outside pressure, hPa', (o) => o.q.p / 100, 0)}${row('Outside temperature, °C', (o) => o.q.T - 273.15, 1)}${row('Air density, kg/m³', (o) => o.q.rho, 3)}${row('Mach number', (o) => o.q.M, 3)}${row('Reynolds number, million', (o) => Re(o.q) / 1e6, 1)}${level ? row('Angle for level flight, °', (o) => o.a, 1) : ''}${row('Lift per metre of wing, N', up, 0)}${row('Strongest suction, hPa', (o) => (o.peak.p - o.q.p) / 100, 1)}${row('Fastest air, kt', (o) => o.peak.V / KT, 0)}${row('Coldest air, °C', (o) => o.peak.T - 273.15, 1)}</tbody></table>`;
    // speeds as they are, pressure and temperature as the difference from the outside air, which itself changes far more with height
    const fast = what === 'speed' || what === 'mach', val = (o) => (fast ? [o.hi, o.free] : [o.lo - o.free, 0, o.hi - o.free]), all = high.flatMap(val), a = Math.min(...all), b = Math.max(...all), m = 0.08 * (b - a) || 1, word = { speed: ['Fastest air', 'Flight speed'], mach: ['Highest', 'Flight Mach number'], pressure: ['Strongest suction', 'Outside air', 'Nose'], temp: ['Coldest air', 'Outside air', 'Nose'] }[what], cls = ['new', 'old', 'third'];
    $('foil-altkey').innerHTML = ctx.legend(word.map((t, i) => [cls[i], t])); $('foil-alt-h').textContent = fast ? `${S.name} against height${S.unit ? `, ${S.unit}` : ''}` : `${S.name} above outside air, ${S.unit}`; const f = (v) => `${nf(v, S.d)} ${S.unit}`;
    ctx.plot($('foil-altc'), { title: $('foil-alt-h').textContent, by: 'y', left: 48, x: { min: a - m, max: b + m, n: 4, d: b - a < 1 ? 2 : b - a < 8 ? 1 : 0, f, name: S.name }, y: { min: 0, max: H_TOP / FT, n: 3, d: 0, unit: ' ft', name: 'Height' }, series: word.map((name, i) => ({ name, cls: cls[i], pts: high.map((o) => [val(o)[i], o.h / FT]) })), dots: val(here).map((x, i) => ({ x, y: A.h / FT, cls: cls[i] })) });
  }
  function charts() {
    if (view === 'field') { compare(); return; } if (!$('foil-lift') || !$('foil-lift').clientWidth) return; const eq = same(), S = (f) => (eq ? [] : [{ name: ref.name, cls: 'old', pts: refPolar.pts.map(f) }]).concat({ name: eq ? name : 'In the tunnel', cls: 'new', pts: polar.pts.map(f) });
    $('foil-key').innerHTML = eq ? '' : ctx.legend([['new', name], ['old', `${ref.name}, on the aircraft`]]);
    ctx.plot($('foil-lift'), { title: 'Lift coefficient against angle of attack', x: { min: -8, max: 21, n: 6, d: 0, unit: '°', name: 'Angle' }, y: { min: -0.8, max: 2.4, n: 4, d: 1, f: (v) => nf(v, 2), name: 'Lift' }, series: S((p) => [p.alpha, p.cl]), dots: [{ x: alpha, y: op.cl, cls: 'new' }] });
    ctx.plot($('foil-drag'), { title: 'Drag coefficient against lift coefficient', by: 'y', x: { min: 0, max: 0.03, n: 4, d: 3, f: (v) => nf(v, 4), name: 'Drag' }, y: { min: -0.8, max: 2.4, n: 4, d: 1, f: (v) => nf(v, 2), name: 'Lift' }, series: S((p) => [p.cd, p.cl]), dots: [{ x: op.cd, y: op.cl, cls: 'new' }] });
  }

  // ----------------------------------------------------------- the aircraft
  const preset = () => P[App.presetKey]; let mountedRough = true; const refRough = () => mountedRough;
  /**
   * Puts the section on the wing. The bench's lift slope, maximum lift, zero-lift angle, moment and wing drag belong to the
   * preset's own section on a riveted wing; they are scaled or shifted by what the analysis finds between the two sections.
   */
  function mount() {
    const p = preset(), k0 = AF.naca(p.naca), r = App.result, vs = r.envSL.vsEAS, reS = vs * mac() / NU, air = W.isa(App.current.altitude), reC = App.current.cruiseTAS * mac() * air.rho / air.mu, own = rough && alike(k, k0);
    const before = { stall: vs / KT, cd: r.cruise.CD, sm: r.model.stab.SM }; let v = { naca: p.naca, foil: '', a0: p.a0, clmax: p.clmax };
    if (!own) {
      const a = sweep(k, reS, rough, 0.5), b = sweep(k0, reS, rough, 0.5), c = sweep(k, reC, rough, 0.5), d = sweep(k0, reC, rough, 0.5), base = W.thinAirfoil(p.naca), cl = r.cruise.CL;
      const cd = (w, rf) => { const y = sweep(w, reC, rf, 0.5).pts; let i = y.findIndex((q, j) => j && y[j - 1].cl <= cl && q.cl > cl); if (i < 1) i = 1; const f = Math.max(0, Math.min(1, (cl - y[i - 1].cl) / (y[i].cl - y[i - 1].cl))); return y[i - 1].cd + f * (y[i].cd - y[i - 1].cd); };
      const L0 = base.alphaL0 / D2R + c.alphaL0 - d.alphaL0, cm = base.cmc4 + c.cm0 - d.cm0, n4 = (x) => String(+x.toFixed(4));
      v = { naca: p.naca, a0: p.a0 * c.a0 / d.a0, clmax: p.clmax * a.clmax / b.clmax, foil: [name.replace(/[^\p{L}\p{N} .,()+/-]/gu, '').slice(0, 40).trim() || 'My airfoil', k.map(n4).join('_'), n4(L0), n4(cm), n4(AF.measure(k).t), n4(cd(k, rough) / cd(k0, true))].join('*') };
      if (!W.parseFoil(v.foil)) { ctx.toast('This shape is too extreme for the wing. Give it more thickness or less camber.'); return; }
    }
    mountedRough = rough; App.set(v, false); const q = App.result, d1 = q.envSL.vsEAS / KT - before.stall, d2 = 100 * (q.cruise.CD / before.cd - 1);
    ctx.toast(`${name} is on the wing. Stall ${nf(q.envSL.vsEAS / KT, 0)} kt (${Math.abs(d1) < 0.05 ? 'as before' : (d1 < 0 ? '−' : '+') + nf(Math.abs(d1), 1)}), cruise drag ${d2 < 0 ? '−' : '+'}${nf(Math.abs(d2), 1)} %.`);
  }
  function load(w, n) { k = w.slice(); name = n; hover = drag = null; run('end'); document.querySelectorAll('#foil-lib [data-foil]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.foil === ((LIB.find((f) => f.name === n) || {}).id || ''))); }
  const edited = () => { if (!/, reshaped$/.test(name)) name = `${name.slice(0, 29)}, reshaped`; document.querySelectorAll('#foil-lib [aria-pressed=true]').forEach((b) => b.setAttribute('aria-pressed', 'false')); };
  /** Scales thickness or camber to a value in per cent of the chord. */
  function scaleTo(what, v) {
    const m = AF.measure(k), th = [], ca = []; for (let i = 0; i < 8; i++) { th.push((k[i] - k[8 + i]) / 2); ca.push((k[i] + k[8 + i]) / 2); } let le = k[16];
    if (what === 't') { const f = v / 100 / m.t; for (let i = 0; i < 8; i++) th[i] *= f; }
    else if (Math.abs(m.c) > 0.002) { const f = v / 100 / m.c; for (let i = 0; i < 8; i++) ca[i] *= f; le *= f; } else { const s = AF.naca('4412'); for (let i = 0; i < 8; i++) ca[i] = (s[i] + s[8 + i]) / 2 * v / 4; }
    for (let i = 0; i < 8; i++) { k[i] = ca[i] + th[i]; k[8 + i] = ca[i] - th[i]; } k[16] = le;
  }
  /** Moves the surface at x to height y with the smallest change of the weights that act there. */
  function pull(side, x, y) {
    const o = side > 0 ? 0 : 8, B = [1, 7, 21, 35, 35, 21, 7, 1], C = Math.sqrt(x) * (1 - x), phi = B.map((b, i) => C * b * Math.pow(x, i) * Math.pow(1 - x, 7 - i)), e = Math.max(-0.02, Math.min(0.02, y - AF.surface(k, x, side))), s = phi.reduce((a, p) => a + p ** 4, 0), n = k.slice();
    phi.forEach((p, i) => { n[o + i] += e * p ** 3 / s; }); const t = AF.measure(n).t; for (let q = 0.05; q < 0.96; q += 0.05) if (AF.surface(n, q, 1) - AF.surface(n, q, -1) < Math.min(0.012, 0.5 * (1 - q) * 0.12)) return; if (t < 0.05 || t > 0.27 || n.some((w) => Math.abs(w) > 1.3)) return; k = n;
  }

  // ---------------------------------------------------------------- hands
  const at = (e) => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  function near(px, py, reach) {
    const [x, y] = body(px, py); if (x < 0.012 || x > 0.975) return null; const u = AF.surface(k, x, 1), l = AF.surface(k, x, -1), du = Math.abs(y - u), dl = Math.abs(y - l), side = du < dl ? 1 : -1; return Math.min(du, dl) * box.S < reach ? { side, x } : null;
  }
  function down(e) {
    if (!on || !op) return; const [px, py] = at(e); probe = [px, py]; cv.setPointerCapture(e.pointerId); const h = near(px, py, e.pointerType === 'touch' ? 30 : 16);
    drag = h ? { side: h.side, x: h.x, off: AF.surface(k, h.x, h.side) - body(px, py)[1] } : { a0: alpha, y: py, ang: Math.atan2(py - box.y, px - box.x), r: Math.hypot(px - box.x, py - box.y), sgn: px >= box.x ? 1 : -1 };
  }
  function move(e) {
    if (!on || !op) return; const [px, py] = at(e);
    if (!drag) { probe = [px, py]; hover = e.pointerType === 'touch' ? null : near(px, py, 16); if (calm) draw(0); cv.style.cursor = hover ? 'ns-resize' : 'grab'; return; }
    if (drag.side) { frame(() => { if (!drag) return; edited(); pull(drag.side, drag.x, body(px, py)[1] + drag.off); run('shape'); }); return; }
    let d = drag.r < 70 ? drag.sgn * (py - drag.y) / 6 : (Math.atan2(py - box.y, px - box.x) - drag.ang) / D2R; if (d > 180) d -= 360; if (d < -180) d += 360; const a = Math.max(-6, Math.min(21, drag.a0 + d)); if (level) { level = false; toggles(); } probe = null; frame(() => { alpha = Math.round(a * 10) / 10; run('turn'); }); cv.style.cursor = 'grabbing';
  }
  function up() { if (!drag) return; drag = null; hover = null; cv.style.cursor = 'grab'; frame(null); run('end'); }
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', () => { if (!drag) hover = probe = null; });

  function controls() {
    const pic = (w) => { const p = AF.coords(w, 26); return `<svg viewBox="-2 -16 104 28" aria-hidden="true"><path d="M${p.map((q) => `${(100 * q[0]).toFixed(1)} ${(-100 * q[1]).toFixed(1)}`).join('L')}Z"/></svg>`; };
    ctx.tray.innerHTML = `<div class="foil-top"><div class="foil-lib" id="foil-lib" role="group" aria-label="Airfoils">${LIB.map((f) => `<button type="button" data-foil="${f.id}" title="${f.note}" aria-pressed="false">${pic(f.k)}<span>${f.name.replace('Wortmann ', '')}</span></button>`).join('')}</div>
        <form class="foil-own" id="foil-own"><label for="foil-naca">NACA code</label><input id="foil-naca" inputmode="numeric" maxlength="4" placeholder="4415" autocomplete="off"><button type="submit">Load</button><button type="button" id="foil-file">Open .dat file</button><input type="file" id="foil-dat" accept=".dat,.txt,text/plain" hidden></form></div>
      <div class="lab-dials"><ul>${ctx.dial('foil-a', 'Angle of attack', -6, 21, 0.1)}${ctx.dial('foil-v', 'Airspeed', 30, 220, 1)}${ctx.dial('foil-h', 'Height', 0, H_TOP, 50)}${ctx.dial('foil-t', 'Thickness', 5, 25, 0.1)}${ctx.dial('foil-c', 'Camber', 0, 8, 0.1)}</ul>
        <div class="fix" role="group" aria-label="Show"><button type="button" data-view2="field">Contours</button><button type="button" data-view2="smoke">Smoke</button><button type="button" data-view2="pressure">Arrows</button></div>
        <div class="fix" role="group" aria-label="Surface of the model"><button type="button" data-fin="1">Riveted</button><button type="button" data-fin="0">Smooth</button></div></div>`;
    ctx.act.innerHTML = '<button type="button" class="b-run" id="foil-mount">Put it on the wing</button><button type="button" class="b-board" id="foil-back">Reset</button><button type="button" class="b-board b-level" id="foil-level" aria-pressed="false">Angle for level flight</button>';
    ctx.key.innerHTML = `<div class="fix" role="group" aria-label="Contours of">${Object.entries(F.SHOW).map(([id, q]) => `<button type="button" data-what="${id}">${q.brief || q.name}</button>`).join('')}</div><div class="ck"></div>`;
    panel();
    $('foil-lib').addEventListener('click', (e) => { const b = e.target.closest('[data-foil]'); if (!b || !net) return; const f = LIB.find((q) => q.id === b.dataset.foil); const c = /^NACA (\d{4})$/.exec(f.name); load(c ? AF.naca(c[1]) : f.k, f.name); });
    $('foil-own').addEventListener('submit', (e) => { e.preventDefault(); const c = $('foil-naca').value.trim(); if (!W.parseNaca(c)) { ctx.toast('Type four digits, such as 2412: camber, its position, and two digits of thickness.'); return; } if (net) load(AF.naca(c), 'NACA ' + c); });
    $('foil-file').addEventListener('click', () => $('foil-dat').click());
    $('foil-dat').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f || !net) return; try { const a = AF.parseDat(await f.text()); load(a.k, a.name.replace(/[^\p{L}\p{N} .,()+/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'My airfoil'); } catch (x) { ctx.toast(x.message); } });
    const live = (id, f, lv) => { const i = $(id); i.addEventListener('input', () => frame(() => { f(+i.value); run(lv); })); i.addEventListener('change', () => { frame(null); f(+i.value); run('end'); }); };
    live('foil-a', (v) => { alpha = v; if (level) { level = false; toggles(); } }, 'turn'); live('foil-v', (v) => { kt = v; }, 'air');
    $('foil-h').addEventListener('input', (e) => frame(() => App.set({ altitude: +e.target.value }, true))); $('foil-h').addEventListener('change', (e) => { frame(null); App.set({ altitude: +e.target.value }, false); });
    $('foil-level').addEventListener('click', () => { if (!net) return; level = !level; toggles(); run('end'); }); ctx.key.addEventListener('click', pick); live('foil-t', (v) => { edited(); scaleTo('t', v); }, 'shape'); live('foil-c', (v) => { edited(); scaleTo('c', v); }, 'shape');
    ctx.tray.addEventListener('click', press); $('foil-mount').addEventListener('click', mount); $('foil-back').addEventListener('click', () => { if (!net) return; fromKey = ''; take(); }); toggles();
  }
  function panel() {
    ctx.side.innerHTML = view === 'field' ? `<div id="foil-alt" class="tight"></div><div class="lab-gap"></div>${ctx.figure('foil-altc', '<span id="foil-alt-h"></span>', 150)}<div id="foil-altkey"></div><p class="lab-note">Surface pressures come from a panel method with the boundary layer, corrected for Mach number, in the standard atmosphere. The colours keep their sea level steps for pressure, so thinner air looks paler.</p>`
      : `<div id="foil-key"></div>${ctx.figure('foil-lift', 'Lift against angle')}${ctx.figure('foil-drag', 'Lift against drag')}<p class="lab-note">A neural network trained on XFOIL gives these curves. Wind tunnels measure about 11 % less peak lift, and the aircraft gets the lower value.</p>`;
  }
  let settle = 0;
  function press(e) { const v = e.target.closest('[data-view2]'), f = e.target.closest('[data-fin]'); if (v) { view = v.dataset.view2; toggles(); panel(); run('end'); return; } if (f) rough = f.dataset.fin === '1'; else return; toggles(); run('end'); }
  function toggles() { document.querySelectorAll('[data-view2]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view2 === view)); document.querySelectorAll('[data-fin]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.fin === '1') === rough)); document.querySelectorAll('[data-what]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.what === what)); ctx.key.hidden = view !== 'field'; const l = $('foil-level'); if (l) l.setAttribute('aria-pressed', level); }
  function pick(e) { const b = e.target.closest('[data-what]'); if (!b) return; what = b.dataset.what; toggles(); run('end'); }

  /** Takes the aircraft's section into the tunnel, unless the visitor is still working on another one. */
  function take() {
    ref = reference(); refPolar = null; if (!kt) kt = Math.round(App.current.cruiseTAS / KT); if (fromKey === ref.key && k) { run('end'); return; }
    fromKey = ref.key; const lib = LIB.find((f) => f.name === ref.name); load(ref.k, ref.name); if (lib) document.querySelectorAll('#foil-lib [data-foil]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.foil === lib.id));
  }
  return {
    open() {
      on = true; cv.hidden = false; ctx.view.setPaused(true); controls(); ctx.read.innerHTML = '<h2>Starting the tunnel</h2>';
      ctx.net().then((n) => { net = n; if (!on) return; take(); raf = requestAnimationFrame(tick); }).catch(() => { ctx.read.innerHTML = '<h2>The tunnel did not start</h2><p class="t-fault">The airfoil data could not be loaded. Check the connection, then open this station again.</p>'; });
    },
    close() { on = false; cancelAnimationFrame(raf); cv.hidden = true; ctx.view.setPaused(false); ctx.tray.removeEventListener('click', press); ctx.key.removeEventListener('click', pick); ctx.key.hidden = true; hover = drag = probe = null; },
    changed() { if (!net) return; const r = reference(); if (r.key !== ref.key) { ref = r; refPolar = null; if (same()) fromKey = r.key; run('end'); } else if (App.result && (!A || A.h !== App.current.altitude)) { clearTimeout(settle); settle = setTimeout(() => { if (on) run('end'); }, 160); run('air'); } else if (App.result) readout(); },
    redraw() { if (on && net && op) { smoke(); paintStill(); charts(); if (calm) draw(0); } },
    /** For tests. */
    get state() { return { k, name, alpha, op, sol, polar, trip, box, air: A, scale, high, what, level, probe: (x, y) => { probe = [x, y]; const v = airOn(x, y); return v && Object.assign({}, v); }, same: k && ref ? same() : null }; }, set(a) { alpha = a; run('turn'); },
  };
}

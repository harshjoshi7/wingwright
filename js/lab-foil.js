/*
 * Test lab, station 1: an airfoil in a smoke tunnel. Turn it, pull its surface into another shape, compare it with the
 * section on the aircraft and put it on the wing. Forces and boundary layer from airfoil.js, smoke lines from flow2d.js.
 */
const D2R = Math.PI / 180, KT = 0.514444, NU = 1.4607e-5;      // kinematic viscosity at sea level

export function createFoil(ctx) {
  const { App, $, nf, calm } = ctx, W = window.WW, AF = window.WWAirfoil, F2 = window.WWFlow2D, LIB = window.WWAirfoils, P = window.WW_PRESETS;
  const cv = ctx.cv, g = cv.getContext('2d'), still = document.createElement('canvas'), sg = still.getContext('2d'), frame = ctx.perFrame();
  let net = null, on = false, raf = 0, fromKey = '';
  let k = null, name = '', alpha = 4, kt = 0, rough = true, view = 'smoke';      // what is in the tunnel
  let ref = null, flow = null, op = null, sol = null, lines = [], polar = null, refPolar = null, trip = null, hover = null, drag = null, box = null;

  // --------------------------------------------------------------- numbers
  const mac = () => App.result.model.geom.mac, Re = () => kt * KT * mac() / NU, finish = (r) => (r ? { xtrU: 0.05, xtrL: 0.05 } : {});
  const sweep = (w, re, r, step) => AF.polar(net, w, re, Object.assign({ from: -8, to: 21, step }, finish(r)));
  /** What a new shape, angle or speed needs. level: 'turn' (same shape), 'shape', 'end' (a change is finished). */
  function run(level) {
    if (!net || !k) return;
    if (level !== 'turn' || !flow) { flow = F2.create(AF, k, { n: level === 'end' ? 46 : 38 }); }
    op = AF.evaluate(net, k, alpha, Re(), Object.assign({ bl: true }, finish(rough))); sol = flow.solve({ alpha, bl: op, cl: op.cl });
    if (level !== 'turn' || !polar) polar = sweep(k, Re(), rough, level === 'end' ? 0.5 : 1.5);
    if (!refPolar || refPolar.key !== [ref.key, Re(), rough].join()) { refPolar = sweep(ref.k, Re(), rough, 0.5); refPolar.key = [ref.key, Re(), rough].join(); }
    trip = separation(); smoke(); paintStill(); if (calm) draw(0); readout(); charts();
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
  function layout() {
    const w = cv.clientWidth, h = cv.clientHeight, r = (el) => el.getBoundingClientRect(), o = r(cv), big = w > 900, t = r(ctx.tag), s = r(ctx.side), tr = r(ctx.tray), st = r($('stations'));
    const L = big ? t.right - o.left + 34 : 20, R = big && s.width ? s.left - o.left - 34 : w - 20, T = (big ? st.bottom : t.bottom) - o.top + 12, B = tr.top - o.top - 12, S = Math.max(120, Math.min((R - L) * 0.76, (B - T) * 1.25));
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

  // -------------------------------------------------------------- drawing
  const stroke = (c, l, from, to) => { c.beginPath(); for (let i = from; i < to; i++) { const x = SX(l.x[i]), y = SY(l.y[i]); if (i === from) c.moveTo(x, y); else c.lineTo(x, y); } c.stroke(); };
  function outline(c, w) { const p = AF.coords(w, 70); c.beginPath(); p.forEach((q, i) => { const s = scr(q[0], q[1]); if (i) c.lineTo(s[0], s[1]); else c.moveTo(s[0], s[1]); }); c.closePath(); }
  function text(c, s, x, y, o) { o = o || {}; c.font = `${o.w || 500} ${o.size || 14}px Saira, "Arial Narrow", sans-serif`; c.textAlign = o.a || 'left'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = 'rgba(16,23,15,.85)'; c.lineWidth = 4; c.strokeText(s, x, y); c.fillStyle = o.c || '#eef1e6'; c.fillText(s, x, y); }

  /** Everything that only changes with the shape, the angle or the speed. */
  function paintStill() {
    const d = Math.min(2, devicePixelRatio || 1), { w, h, S } = box; if (!w) return; [cv, still].forEach((c) => { if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); } });
    const c = sg; c.setTransform(d, 0, 0, d, 0, 0); const bg = c.createRadialGradient(box.x + 0.25 * S, box.y, S * 0.2, box.x + 0.25 * S, box.y, Math.max(w, h) * 0.75); bg.addColorStop(0, '#26331f'); bg.addColorStop(1, '#10170f'); c.fillStyle = bg; c.fillRect(0, 0, w, h);
    // turntable in the tunnel wall, with its angle scale
    const R = S * 0.9; c.lineWidth = 1.5; c.strokeStyle = 'rgba(236,238,230,.16)'; c.beginPath(); c.arc(box.x, box.y, R, 0, 7); c.stroke();
    for (let a = -10; a <= 25; a++) { const q = a * D2R, l = a % 5 ? 6 : 13; c.strokeStyle = `rgba(236,238,230,${a % 5 ? 0.3 : 0.65})`; c.beginPath(); c.moveTo(box.x + R * Math.cos(q), box.y + R * Math.sin(q)); c.lineTo(box.x + (R - l) * Math.cos(q), box.y + (R - l) * Math.sin(q)); c.stroke(); }
    c.lineCap = 'round'; c.lineJoin = 'round'; lines.forEach((l) => { c.strokeStyle = 'rgba(226,238,240,.07)'; c.lineWidth = 6; stroke(c, l, 0, l.x.length); c.strokeStyle = 'rgba(226,238,240,.34)'; c.lineWidth = 1.3; stroke(c, l, 0, l.x.length); });
    // wake and separated air, behind the model
    [['u', 1, op.upper], ['l', -1, op.lower]].forEach(([n, side, s]) => {
      if (trip[n] == null) return; const X = AF.BL_X, dst = (x) => { const f = Math.max(0, Math.min(X.length - 1.001, x * X.length - 0.5)), i = Math.floor(f); const v = (j) => s.theta[j] * s.H[j]; return v(i) + (f - i) * (v(i + 1) - v(i)); };
      c.beginPath(); let first = true; for (let x = trip[n]; x <= 1.0001; x += 0.02) { const q = scr(Math.min(1, x), AF.surface(k, Math.min(1, x), side)); if (first) c.moveTo(q[0], q[1]); else c.lineTo(q[0], q[1]); first = false; }
      for (let x = 1; x >= trip[n]; x -= 0.02) { const q = scr(x, AF.surface(k, x, side) + side * 1.2 * dst(x)); c.lineTo(q[0], q[1]); } c.closePath(); c.fillStyle = 'rgba(198,47,29,.28)'; c.fill();
    });
    if (!same()) { outline(c, ref.k); c.setLineDash([7, 5]); c.strokeStyle = '#7fb4dc'; c.lineWidth = 1.8; c.stroke(); c.setLineDash([]); }
    // the model: a rib with lightening holes
    outline(c, k); c.fillStyle = '#c5cd4d'; c.fill(); c.strokeStyle = '#f4f6e8'; c.lineWidth = 1.6; c.stroke();
    c.fillStyle = '#8d9431'; [0.14, 0.3, 0.44, 0.57, 0.68, 0.78].forEach((x) => { const u = AF.surface(k, x, 1), l = AF.surface(k, x, -1), q = scr(x, (u + l) / 2), r = Math.min(0.055, 0.3 * (u - l)) * S; if (r > 2) { c.beginPath(); c.arc(q[0], q[1], r, 0, 7); c.fill(); } });
    if (view === 'pressure') pressures(c); else layer(c);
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
      const T = t / 1000 * 0.85, gap = 0.42, w = 0.13; c.lineCap = 'round'; c.lineWidth = view === 'pressure' ? 1.4 : 2.4; c.strokeStyle = view === 'pressure' ? 'rgba(236,246,248,.4)' : 'rgba(240,248,250,.85)'; c.beginPath();
      lines.forEach((l) => { const n = l.t.length, end = l.t[n - 1]; let i = 0; for (let a = (T % gap) - gap; a < end; a += gap) { while (i < n && l.t[i] < a) i++; let j = i; if (j >= n - 1) break; c.moveTo(SX(l.x[j]), SY(l.y[j])); while (j < n - 1 && l.t[j] < a + w) { j++; c.lineTo(SX(l.x[j]), SY(l.y[j])); } } }); c.stroke();
      [['u', 1], ['l', -1]].forEach(([n, side]) => {
        if (trip[n] == null) return; const x0 = trip[n], s = side > 0 ? op.upper : op.lower, m = s.H.length - 1, D = Math.max(0.03, 1.15 * s.theta[m] * s.H[m]), ex = 1.75;
        PUFF.forEach((q) => { const back = q.v < 0.35, u = (q.a + (back ? -0.05 : 0.16) * T / (ex - x0) + 9) % 1, x = back ? x0 + u * Math.max(0.05, 1 - x0) : x0 + u * (ex - x0), e = Math.max(0, x - 1), hgt = D * Math.min(1, 0.15 + (Math.min(1, x) - x0) / Math.max(0.05, 1 - x0)), y = (x < 1 ? AF.surface(k, x, side) : AF.surface(k, 1, side) + e * Math.tan(alpha * D2R) * 0.85) + side * hgt * (q.v + 0.18 * Math.sin(q.p + T * 3)) * (1 + 0.5 * e), p = scr(x, y), r = (0.02 + 0.2 * D) * q.s * box.S * (1 + e);
          c.globalAlpha = 0.5 * Math.min(1, 5 * u, 5 * (1 - u)); c.drawImage(SOFT, p[0] - r, p[1] - r, 2 * r, 2 * r); }); c.globalAlpha = 1;
      });
    }
    const h = drag && drag.side ? drag : hover; if (h) handle(c, h);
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
    const m = AF.measure(k), r = refPolar, b = AF.evaluate(net, ref.k, alpha, Re(), finish(rough)), eq = same(), dif = (v, w, d) => (eq || Math.abs(v - w) < 0.5 * Math.pow(10, -d) ? '' : `${v > w ? '+' : '−'}${nf(Math.abs(v - w), d)}`);
    const stalled = trip.u != null && alpha > polar.aStall - 1.01, neg = alpha < 0 && trip.l != null && trip.l < 0.7; ctx.tag.classList.toggle('grounded', stalled || neg);
    ctx.read.innerHTML = `<h2>${name}</h2><p class="t-place">${eq ? 'On the aircraft now' : `The aircraft has ${ref.name}`}</p>` +
      (stalled || neg ? `<p class="t-fault">Stalled. The air leaves the ${neg ? 'lower' : 'upper'} side ${nf(100 * (neg ? trip.l : trip.u))} % of the way back.</p>` : '') +
      `<div class="t-score"><span>Lift coefficient</span><strong>${nf(op.cl, 2)}</strong></div>` +
      ctx.rows([['Drag coefficient', nf(op.cd, 4), '', dif(op.cd, b.cd, 4)], ['Lift / drag', nf(op.cl / op.cd), '', dif(op.cl / op.cd, b.cl / b.cd, 0)], ['Pitching moment', nf(op.cm, 3), '', dif(op.cm, b.cm, 3)],
        ['Highest lift', nf(polar.clmax, 2), `at ${nf(polar.aStall, 0)}°`, dif(polar.clmax, r.clmax, 2)], ['Thickness, camber', `${nf(100 * m.t, 1)}, ${nf(100 * m.c, 1)}`, '%']]) +
      (op.conf < 0.5 ? '<p class="t-fault">The method is less sure at this angle and shape. Treat the numbers as a rough guide.</p>' : '');
    const mt = $('foil-mount'); if (mt) mt.disabled = eq && rough === refRough();
    const set = (id, v, s) => { const i = $(id); if (!i) return; if (document.activeElement !== i || !i.matches(':active')) i.value = v; $(id + '-o').textContent = s; i.setAttribute('aria-valuetext', s); };
    set('foil-a', alpha, `${nf(alpha, 1)}°`); set('foil-v', kt, `${nf(kt)} kt, Re ${nf(Re() / 1e6, 1)} M`); set('foil-t', 100 * m.t, `${nf(100 * m.t, 1)} %`); set('foil-c', 100 * m.c, `${nf(100 * m.c, 1)} %`);
    cv.setAttribute('aria-label', `${name} at ${nf(alpha, 1)} degrees: lift coefficient ${nf(op.cl, 2)}, drag coefficient ${nf(op.cd, 4)}`);
  }
  function charts() {
    if (!$('foil-lift') || !$('foil-lift').clientWidth) return; const eq = same(), S = (f) => (eq ? [] : [{ name: ref.name, cls: 'old', pts: refPolar.pts.map(f) }]).concat({ name: eq ? name : 'In the tunnel', cls: 'new', pts: polar.pts.map(f) });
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
    if (!on || !op) return; const [px, py] = at(e); cv.setPointerCapture(e.pointerId); const h = near(px, py, e.pointerType === 'touch' ? 30 : 16);
    drag = h ? { side: h.side, x: h.x, off: AF.surface(k, h.x, h.side) - body(px, py)[1] } : { a0: alpha, y: py, ang: Math.atan2(py - box.y, px - box.x), r: Math.hypot(px - box.x, py - box.y), sgn: px >= box.x ? 1 : -1 };
  }
  function move(e) {
    if (!on || !op) return; const [px, py] = at(e);
    if (!drag) { hover = e.pointerType === 'touch' ? null : near(px, py, 16); cv.style.cursor = hover ? 'ns-resize' : 'grab'; return; }
    if (drag.side) { frame(() => { if (!drag) return; edited(); pull(drag.side, drag.x, body(px, py)[1] + drag.off); run('shape'); }); return; }
    let d = drag.r < 70 ? drag.sgn * (py - drag.y) / 6 : (Math.atan2(py - box.y, px - box.x) - drag.ang) / D2R; if (d > 180) d -= 360; if (d < -180) d += 360; const a = Math.max(-6, Math.min(21, drag.a0 + d)); frame(() => { alpha = Math.round(a * 10) / 10; run('turn'); }); cv.style.cursor = 'grabbing';
  }
  function up() { if (!drag) return; const s = drag.side; drag = null; hover = null; cv.style.cursor = 'grab'; if (s) { frame(null); run('end'); } }
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', () => { if (!drag) hover = null; });

  function controls() {
    const pic = (w) => { const p = AF.coords(w, 26); return `<svg viewBox="-2 -16 104 28" aria-hidden="true"><path d="M${p.map((q) => `${(100 * q[0]).toFixed(1)} ${(-100 * q[1]).toFixed(1)}`).join('L')}Z"/></svg>`; };
    ctx.tray.innerHTML = `<div class="foil-top"><div class="foil-lib" id="foil-lib" role="group" aria-label="Airfoils">${LIB.map((f) => `<button type="button" data-foil="${f.id}" title="${f.note}" aria-pressed="false">${pic(f.k)}<span>${f.name}</span></button>`).join('')}</div>
        <form class="foil-own" id="foil-own"><label for="foil-naca">NACA code</label><input id="foil-naca" inputmode="numeric" maxlength="4" placeholder="4415" autocomplete="off"><button type="submit">Load</button><button type="button" id="foil-file">Open .dat file</button><input type="file" id="foil-dat" accept=".dat,.txt,text/plain" hidden></form></div>
      <div class="lab-dials"><ul>${ctx.dial('foil-a', 'Angle of attack', -6, 21, 0.1)}${ctx.dial('foil-v', 'Airspeed', 30, 220, 1)}${ctx.dial('foil-t', 'Thickness', 5, 25, 0.1)}${ctx.dial('foil-c', 'Camber', 0, 8, 0.1)}</ul>
        <div class="fix" role="group" aria-label="Show"><button type="button" data-view2="smoke">Smoke</button><button type="button" data-view2="pressure">Pressure</button></div>
        <div class="fix" role="group" aria-label="Surface of the model"><button type="button" data-fin="1">Riveted</button><button type="button" data-fin="0">Smooth</button></div></div>`;
    ctx.act.innerHTML = '<button type="button" class="b-run" id="foil-mount">Put it on the wing</button><button type="button" class="b-board" id="foil-back">Reset</button>';
    ctx.side.innerHTML = `<div id="foil-key"></div>${ctx.figure('foil-lift', 'Lift against angle')}${ctx.figure('foil-drag', 'Lift against drag')}<p class="lab-note">A neural network trained on XFOIL gives these curves. Wind tunnels measure about 11 % less peak lift, and the aircraft gets the lower value.</p>`;
    $('foil-lib').addEventListener('click', (e) => { const b = e.target.closest('[data-foil]'); if (!b || !net) return; const f = LIB.find((q) => q.id === b.dataset.foil); const c = /^NACA (\d{4})$/.exec(f.name); load(c ? AF.naca(c[1]) : f.k, f.name); });
    $('foil-own').addEventListener('submit', (e) => { e.preventDefault(); const c = $('foil-naca').value.trim(); if (!W.parseNaca(c)) { ctx.toast('Type four digits, such as 2412: camber, its position, and two digits of thickness.'); return; } if (net) load(AF.naca(c), 'NACA ' + c); });
    $('foil-file').addEventListener('click', () => $('foil-dat').click());
    $('foil-dat').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f || !net) return; try { const a = AF.parseDat(await f.text()); load(a.k, a.name.replace(/[^\p{L}\p{N} .,()+/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'My airfoil'); } catch (x) { ctx.toast(x.message); } });
    const live = (id, f, lv) => { const i = $(id); i.addEventListener('input', () => frame(() => { f(+i.value); run(lv); })); i.addEventListener('change', () => { frame(null); f(+i.value); run('end'); }); };
    live('foil-a', (v) => { alpha = v; }, 'turn'); live('foil-v', (v) => { kt = v; }, 'shape'); live('foil-t', (v) => { edited(); scaleTo('t', v); }, 'shape'); live('foil-c', (v) => { edited(); scaleTo('c', v); }, 'shape');
    ctx.tray.addEventListener('click', press); $('foil-mount').addEventListener('click', mount); $('foil-back').addEventListener('click', () => { if (!net) return; fromKey = ''; take(); }); toggles();
  }
  function press(e) { const v = e.target.closest('[data-view2]'), f = e.target.closest('[data-fin]'); if (v) view = v.dataset.view2; else if (f) rough = f.dataset.fin === '1'; else return; toggles(); run(f ? 'end' : 'turn'); }
  function toggles() { document.querySelectorAll('[data-view2]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view2 === view)); document.querySelectorAll('[data-fin]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.fin === '1') === rough)); }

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
    close() { on = false; cancelAnimationFrame(raf); cv.hidden = true; ctx.view.setPaused(false); ctx.tray.removeEventListener('click', press); hover = drag = null; },
    changed() { if (!net) return; const r = reference(); if (r.key !== ref.key) { ref = r; refPolar = null; if (same()) fromKey = r.key; run('end'); } else if (App.result) readout(); },
    redraw() { if (on && net && op) { smoke(); paintStill(); charts(); if (calm) draw(0); } },
    /** For tests. */
    get state() { return { k, name, alpha, op, polar, trip, box, same: k && ref ? same() : null }; }, set(a) { alpha = a; run('turn'); },
  };
}

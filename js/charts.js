/*
 * SVG line charts for Wingwright, no dependencies.
 *
 * A chart is drawn at the width it has on the page, so the text always keeps its size. The key
 * and the title of the vertical axis stand above the plot. Every label inside the plot looks for
 * a place where it touches no line, no point and no other label, and gets a thin leader if that
 * place is further away. Pointing at the chart reads off the nearest curve.
 */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const FONT = 13, SUB = 10, CH = 17; // text size, subscript size, line height in px

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  // ---------------------------------------------------------------- text
  // "C_L,max" is written with a subscript: split into [text, isSubscript] parts
  function parts(s) {
    const out = [], re = /_([A-Za-z0-9\u0370-\u03ff\u0307]+(?:,[A-Za-z]+)?)/g;
    let i = 0, m;
    while ((m = re.exec(s))) { if (m.index > i) out.push([s.slice(i, m.index), false]); out.push([m[1], true]); i = re.lastIndex; }
    if (i < s.length) out.push([s.slice(i), false]);
    return out;
  }
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** The same for a table or a form label. */
  const html = (s) => parts(String(s)).map(([t, sub]) => (sub ? `<sub>${esc(t)}</sub>` : esc(t))).join('');

  let pen = null, family = '';
  function width(s, size) {
    if (!pen) pen = document.createElement('canvas').getContext('2d');
    if (!family) family = getComputedStyle(document.body).fontFamily;
    return parts(s).reduce((w, [t, sub]) => { pen.font = `500 ${sub ? SUB : size || FONT}px ${family}`; return w + pen.measureText(t).width; }, 0);
  }
  function text(s, attrs, parent) {
    const t = el('text', attrs, parent);
    let down = false;
    parts(s).forEach(([str, sub]) => {
      const a = {};
      if (sub !== down) a.dy = sub ? 3 : -3;
      if (sub) a.class = 'sub';
      el('tspan', a, t).textContent = str;
      down = sub;
    });
    return t;
  }

  // ---------------------------------------------------------------- axes
  function niceStep(span, target) {
    const raw = span / Math.max(1, target);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  }
  function niceDomain(lo, hi, target) {
    if (!(hi > lo)) { const pad = Math.abs(lo) * 0.05 || 1; lo -= pad; hi += pad; }
    const step = niceStep(hi - lo, target);
    return { min: Math.floor(lo / step + 1e-9) * step, max: Math.ceil(hi / step - 1e-9) * step, step };
  }
  function fmtTick(v, step, top) {
    const d = Math.min(4, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)));
    const a = Math.abs(v) < step * 1e-6 ? 0 : v;
    return a.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: Math.max(Math.abs(a), top || 0) >= 10000 }).replace('-', '\u2212');
  }
  const ticksOf = (d) => { const out = []; for (let i = 0, n = Math.round((d.max - d.min) / d.step); i <= n; i++) out.push(d.min + i * d.step); return out; };

  // ---------------------------------------------------------------- labels
  /** Puts each label where it covers nothing. ink: points along all lines, in px. */
  function placer(box, ink, dots) {
    const taken = [];
    const near = (r, p, pad) => p[0] > r.x - pad && p[0] < r.x + r.w + pad && p[1] > r.y - pad && p[1] < r.y + r.h + pad;
    function cost(r) {
      if (r.x < box.x + 3 || r.y < box.y + 2 || r.x + r.w > box.x + box.w - 3 || r.y + r.h > box.y + box.h - 2) return Infinity;
      let c = 0;
      for (const p of ink) if (near(r, p, 3)) c += 6;
      for (const p of dots) if (near(r, p, 6)) c += 60;
      for (const t of taken) if (r.x < t.x + t.w + 6 && r.x + r.w + 6 > t.x && r.y < t.y + t.h + 2 && r.y + r.h + 2 > t.y) c += 4000;
      return c;
    }
    return {
      taken,
      /** spots: [{x, y, extra}] top left corners; returns the cheapest rectangle */
      put(w, h, spots) {
        let best = null, low = Infinity;
        for (const s of spots) {
          const r = { x: s.x, y: s.y, w, h }, c = cost(r) + (s.extra || 0);
          if (c < low) { low = c; best = r; best.far = s.far; }
          if (low === 0) break;
        }
        if (best) taken.push(best);
        return best;
      },
    };
  }
  function around(x, y, w, h, side) {
    const out = [];
    [9, 18, 30, 46, 66, 90].forEach((d, k) => {
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * 2 * Math.PI, ux = Math.cos(a), uy = Math.sin(a);
        // the point of the rectangle that faces the mark sits at distance d
        const cx = x + ux * (d + w / 2 * Math.abs(ux)), cy = y + uy * (d + h / 2 * Math.abs(uy));
        const wrong = side === 'end' ? ux > 0.2 : ux < -0.2;
        out.push({ x: cx - w / 2, y: cy - h / 2, far: k > 1, extra: k * 5 + (wrong ? 3 : 0) + (uy > 0.2 ? 1 : 0) });
      }
    });
    return out.sort((a, b) => a.extra - b.extra);
  }

  /** Points every 4 px along a line, but only where it runs through the plot: a curve that shoots out of it can be endlessly long. */
  const sample = (pts, out, box) => {
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 4));
      let a = 0, b = 1; // the part of the line inside the box, from 0 to 1
      for (const [p, q, lo, hi] of [[x0, x1, box.x - 8, box.x + box.w + 8], [y0, y1, box.y - 8, box.y + box.h + 8]]) {
        if (p === q) { if (p < lo || p > hi) b = -1; continue; }
        const s = (lo - p) / (q - p), e = (hi - p) / (q - p);
        a = Math.max(a, Math.min(s, e)); b = Math.min(b, Math.max(s, e));
      }
      for (let k = Math.ceil(a * n); k <= b * n; k++) out.push([x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n]);
    }
  };
  /** Keeps a position within what a drawing can hold; a million px is far outside any plot. */
  const held = (v) => Math.max(-1e6, Math.min(1e6, v));
  const ok = (p) => Number.isFinite(p[0]) && Number.isFinite(p[1]);

  // ---------------------------------------------------------------- drawing
  /**
   * cfg: { x:{label, min?, max?}, y:{label, min?, max?},
   *        series:[{pts, cls, name}], marks:[{x, y, cls, label, anchor}],
   *        hlines:[{y, cls, label}], vlines:[{x, cls, label}], legend:[{cls, label}], h? }
   */
  function draw(svg, W) {
    const cfg = svg.wwChart.cfg;
    svg.wwChart.w = W;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const series = cfg.series.map((s) => ({ ...s, pts: s.pts.filter(ok) })).filter((s) => s.pts.length);
    const all = series.flatMap((s) => s.pts), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    (cfg.hlines || []).forEach((h) => ys.push(h.y));
    if (!xs.length) xs.push(0, 1);
    if (!ys.length) ys.push(0, 1);
    const H0 = cfg.h || Math.round(Math.max(200, Math.min(300, W * 0.52)));
    const yd = niceDomain(cfg.y.min ?? Math.min(...ys), cfg.y.max ?? Math.max(...ys), Math.max(4, Math.round(H0 / 50)));
    const yt = ticksOf(yd), ytext = yt.map((v) => fmtTick(v, yd.step, yd.max));

    // the key, in as many rows as it needs
    let ky = 0, kx = 0;
    const keys = (cfg.legend || []).map((it) => {
      const w = 26 + width(it.label);
      if (kx && kx + w > W) { kx = 0; ky += CH + 2; }
      const k = { ...it, x: kx, y: ky }; kx += w + 18; return k;
    });
    const m = { l: Math.ceil(Math.max(...ytext.map((t) => width(t)))) + 10, r: 18, t: (keys.length ? ky + CH + 8 : 0) + CH + 10, b: 2 * CH + 17 };
    const pw = W - m.l - m.r, H = m.t + H0 + m.b;
    const xd = niceDomain(cfg.x.min ?? Math.min(...xs), cfg.x.max ?? Math.max(...xs), Math.max(3, Math.min(9, Math.floor(pw / 62))));
    const px = (x) => held(m.l + (x - xd.min) / (xd.max - xd.min) * pw);
    const py = (y) => held(m.t + H0 - (y - yd.min) / (yd.max - yd.min) * H0);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const lg = el('g', { class: 'key' }, svg);
    keys.forEach((k) => {
      if (k.dot) el('circle', { cx: k.x + 10, cy: k.y + 9, r: 3.5, class: 'mark ' + k.cls }, lg);
      else el('line', { x1: k.x, x2: k.x + 20, y1: k.y + 9, y2: k.y + 9, class: 'series ' + k.cls }, lg);
      text(k.label, { x: k.x + 26, y: k.y + 13.5, class: 'note' }, lg);
    });

    const g = el('g', { class: 'axes' }, svg);
    ticksOf(xd).forEach((v) => {
      el('line', { x1: px(v), x2: px(v), y1: m.t, y2: m.t + H0, class: 'grid' }, g);
      text(fmtTick(v, xd.step, xd.max), { x: px(v), y: m.t + H0 + CH + 3, class: 'tick', 'text-anchor': 'middle' }, g);
    });
    yt.forEach((v, i) => {
      el('line', { x1: m.l, x2: W - m.r, y1: py(v), y2: py(v), class: 'grid' }, g);
      text(ytext[i], { x: m.l - 7, y: py(v) + 4.5, class: 'tick', 'text-anchor': 'end' }, g);
    });
    el('path', { d: `M${m.l} ${m.t}V${m.t + H0}H${W - m.r}`, class: 'frame' }, g);
    text(cfg.y.label, { x: 0, y: m.t - 14, class: 'axis-label' }, g);
    text(cfg.x.label, { x: m.l + pw / 2, y: H - 9, class: 'axis-label', 'text-anchor': 'middle' }, g);

    const clip = 'c' + Math.random().toString(36).slice(2, 8), cp = el('clipPath', { id: clip }, svg);
    el('rect', { x: m.l, y: m.t, width: pw, height: H0 }, cp);
    const plot = el('g', { 'clip-path': `url(#${clip})` }, svg), over = el('g', { class: 'labels' }, svg);
    const box = { x: m.l, y: m.t, w: pw, h: H0 }, ink = [], dots = [], inX = (x) => x >= m.l - 1 && x <= W - m.r + 1, inY = (y) => y >= m.t - 1 && y <= m.t + H0 + 1;

    (cfg.hlines || []).forEach((h) => { el('line', { x1: m.l, x2: W - m.r, y1: py(h.y), y2: py(h.y), class: 'ref ' + (h.cls || '') }, plot); sample([[m.l, py(h.y)], [W - m.r, py(h.y)]], ink, box); });
    (cfg.vlines || []).forEach((v) => { el('line', { x1: px(v.x), x2: px(v.x), y1: m.t, y2: m.t + H0, class: 'ref ' + (v.cls || '') }, plot); sample([[px(v.x), m.t], [px(v.x), m.t + H0]], ink, box); });
    series.forEach((s) => {
      s.px = s.pts.map((p) => [px(p[0]), py(p[1])]);
      el('path', { d: s.px.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' '), class: 'series ' + (s.cls || '') }, plot);
      sample(s.px, ink, box);
    });
    const marks = (cfg.marks || []).filter((k) => ok([k.x, k.y])).map((k) => ({ ...k, px: px(k.x), py: py(k.y) }));
    marks.forEach((k) => {
      if (k.cls !== 'm-none') { el('circle', { cx: k.px, cy: k.py, r: 4, class: 'mark ' + (k.cls || '') }, plot); dots.push([k.px, k.py]); }
    });

    // labels last, the ones tied to a point first
    const seat = placer(box, ink, dots);
    const write = (s, r, cls) => text(s, { x: r.x, y: r.y + 12.5, class: 'note ' + (cls || '') }, over);
    marks.filter((k) => k.label && inX(k.px) && inY(k.py)).forEach((k) => {
      const w = width(k.label), r = seat.put(w, CH, around(k.px, k.py, w, CH, k.anchor));
      if (!r) return;
      if (r.far) {
        const ex = Math.max(r.x, Math.min(r.x + r.w, k.px)), ey = Math.max(r.y, Math.min(r.y + r.h, k.py)), d = Math.hypot(ex - k.px, ey - k.py) || 1;
        el('line', { x1: k.px + (ex - k.px) * 6 / d, y1: k.py + (ey - k.py) * 6 / d, x2: ex, y2: ey, class: 'leader' }, over);
      }
      write(k.label, r);
    });
    (cfg.vlines || []).filter((v) => v.label && inX(px(v.x))).forEach((v) => {
      const w = width(v.label), x = px(v.x), spots = [];
      for (let y = m.t + 4, k = 0; y + CH < m.t + H0; y += 9, k++) spots.push({ x: x + 6, y, extra: k * 0.7 }, { x: x - w - 6, y, extra: k * 0.7 + 0.5 });
      const r = seat.put(w, CH, spots.sort((a, b) => a.extra - b.extra));
      if (r) write(v.label, r, v.cls);
    });
    (cfg.hlines || []).filter((h) => h.label && inY(py(h.y))).forEach((h) => {
      const w = width(h.label), y = py(h.y), spots = [];
      for (let x = W - m.r - w - 5, k = 0; x > m.l + 3; x -= 14, k++) spots.push({ x, y: y - CH - 3, extra: k * 0.7 }, { x, y: y + 4, extra: k * 0.7 + 0.5 });
      const r = seat.put(w, CH, spots.sort((a, b) => a.extra - b.extra));
      if (r) write(h.label, r, h.cls);
    });

    // reading values off with the pointer
    const read = el('g', { class: 'read', visibility: 'hidden' }, svg);
    const dot = el('circle', { r: 4.5 }, read), card = el('rect', { rx: 3, height: 2 * CH + 5 }, read), l1 = el('g', {}, read), l2 = el('g', {}, read);
    Object.assign(svg.wwChart, { series, marks, read, dot, card, l1, l2, area: { x: m.l, y: m.t, w: pw, h: H0 }, xd, yd, W });
    return { px, py };
  }

  const unitOf = (label) => { const m = /\(([^()]*)\)[^()]*$/.exec(label); return m ? m[1].split(',')[0] : ''; };
  const nameOf = (label) => label.replace(/\s*\([^()]*\).*$/, '');
  function fmtRead(v, d) { const dp = Math.max(0, Math.min(5, 1 - Math.floor(Math.log10(d.step) + 1e-9))); return fmtTick(v, Math.pow(10, -dp)); }
  function hover(svg, e) {
    const c = svg.wwChart;
    if (!c || !c.read) return;
    const b = svg.getBoundingClientRect(), s = c.W / b.width, x = (e.clientX - b.left) * s, y = (e.clientY - b.top) * s, a = c.area;
    if (x < a.x - 8 || x > a.x + a.w + 8 || y < a.y - 8 || y > a.y + a.h + 8) { c.read.setAttribute('visibility', 'hidden'); return; }
    let best = null, low = Infinity;
    c.series.forEach((sr) => sr.px.forEach((q, i) => {
      if (!i && sr.px.length > 1) return;
      const p = sr.px[Math.max(0, i - 1)], dx = q[0] - p[0], dy = q[1] - p[1], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / L)) : 0;
      const hx = p[0] + t * dx, hy = p[1] + t * dy, d = Math.hypot(hx - x, hy - y);
      if (d < low - 0.01 && hx >= a.x - 1 && hx <= a.x + a.w + 1 && hy >= a.y - 1 && hy <= a.y + a.h + 1) {
        const P = sr.pts[Math.max(0, i - 1)], Q = sr.pts[i];
        low = d; best = { x: hx, y: hy, vx: P[0] + t * (Q[0] - P[0]), vy: P[1] + t * (Q[1] - P[1]), sr };
      }
    }));
    c.marks.forEach((k) => { const d = Math.hypot(k.px - x, k.py - y); if (d < Math.min(low + 4, 12)) { low = d; best = { x: k.px, y: k.py, vx: k.x, vy: k.y, sr: { name: k.label } }; } });
    if (!best) { c.read.setAttribute('visibility', 'hidden'); return; }
    const cfg = c.cfg, line = (ax, v, d) => `${nameOf(ax.label)} ${fmtRead(v, d)}${unitOf(ax.label) ? ' ' + unitOf(ax.label) : ''}`;
    const t1 = line(cfg.y, best.vy, c.yd), t2 = line(cfg.x, best.vx, c.xd);
    const w = Math.max(width(t1), width(t2)) + 18, h = 2 * CH + 5;
    let rx = best.x + 14, ry = best.y - h - 10;
    if (rx + w > c.W - 2) rx = best.x - w - 14;
    if (rx < 2) rx = Math.max(2, Math.min(c.W - w - 2, best.x - w / 2));
    if (ry < 2) ry = best.y + 14;
    c.dot.setAttribute('cx', best.x); c.dot.setAttribute('cy', best.y);
    c.card.setAttribute('x', rx); c.card.setAttribute('y', ry); c.card.setAttribute('width', w);
    c.l1.replaceChildren(); c.l2.replaceChildren();
    text(t1, { x: rx + 9, y: ry + 16 }, c.l1); text(t2, { x: rx + 9, y: ry + 16 + CH }, c.l2);
    c.read.setAttribute('visibility', 'visible');
  }

  // ---------------------------------------------------------------- life cycle
  const charts = new Set();
  const room = (svg) => { const p = svg.parentElement; if (!p || !p.clientWidth) return 0; const s = getComputedStyle(p); return Math.floor(p.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)); };
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver((list) => list.forEach((e) => {
    const svg = e.target.querySelector('svg.chart');
    if (!svg || !svg.wwChart) return;
    const w = room(svg);
    if (w > 0 && (svg.wwChart.stale || Math.abs(w - svg.wwChart.w) > 1)) { svg.wwChart.stale = false; draw(svg, w); }
  })) : null;

  function lineChart(svg, cfg) {
    if (!svg.wwChart) {
      charts.forEach((c) => { if (!c.isConnected) { charts.delete(c); } });
      charts.add(svg); svg.wwChart = {};
      if (watch) watch.observe(svg.parentElement);
      svg.addEventListener('pointermove', (e) => hover(svg, e));
      svg.addEventListener('pointerdown', (e) => hover(svg, e));
      svg.addEventListener('pointerleave', () => svg.wwChart.read && svg.wwChart.read.setAttribute('visibility', 'hidden'));
    }
    svg.wwChart.cfg = cfg;
    const w = room(svg);
    if (!w && watch) { svg.wwChart.stale = true; return; } // in a closed tab: drawn as soon as it is seen
    svg.wwChart.stale = false;
    draw(svg, w || 460);
  }
  /** Draws every chart that is still waiting, for the printed report. */
  function flush(w) { charts.forEach((svg) => { if (svg.wwChart.stale) draw(svg, w || 460); }); }
  // the first drawing may have measured the text before the font was there
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => charts.forEach((svg) => { if (!svg.wwChart.stale && svg.wwChart.w) draw(svg, svg.wwChart.w); }));

  root.WWChart = { lineChart, flush, html, el };
})(typeof self !== 'undefined' ? self : this);

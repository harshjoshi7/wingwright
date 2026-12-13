/* Minimal dependency-free SVG line charts for Wingwright. */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function niceStep(span, target) {
    const raw = span / Math.max(1, target);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  }
  function niceDomain(lo, hi, target) {
    if (!(hi > lo)) { hi = lo + 1; }
    const step = niceStep(hi - lo, target);
    return { min: Math.floor(lo / step + 1e-9) * step, max: Math.ceil(hi / step - 1e-9) * step, step };
  }
  function fmtTick(v, step) {
    const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    return v.toFixed(Math.min(d, 4));
  }

  /**
   * cfg: { x:{label, min?, max?}, y:{label, min?, max?}, series:[{pts, cls, label}],
   *        marks:[{x, y, cls, label, anchor}], hlines:[{y, cls, label}], vlines:[{x, cls, label}],
   *        legend:[{cls, label}] }
   */
  function lineChart(svg, cfg) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const W = cfg.w || 460, H = cfg.h || 300, m = { l: 58, r: 16, t: 14, b: 44 };
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const all = cfg.series.flatMap((s) => s.pts).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    (cfg.hlines || []).forEach((h) => ys.push(h.y));
    const xd = niceDomain(cfg.x.min ?? Math.min(...xs), cfg.x.max ?? Math.max(...xs), 6);
    const yd = niceDomain(cfg.y.min ?? Math.min(...ys), cfg.y.max ?? Math.max(...ys), 5);
    const px = (x) => m.l + (x - xd.min) / (xd.max - xd.min) * (W - m.l - m.r);
    const py = (y) => H - m.b - (y - yd.min) / (yd.max - yd.min) * (H - m.t - m.b);

    const g = el('g', { class: 'axes' }, svg);
    for (let v = xd.min; v <= xd.max + xd.step * 1e-6; v += xd.step) {
      el('line', { x1: px(v), x2: px(v), y1: m.t, y2: H - m.b, class: 'grid' }, g);
      el('text', { x: px(v), y: H - m.b + 16, class: 'tick', 'text-anchor': 'middle' }, g).textContent = fmtTick(v, xd.step);
    }
    for (let v = yd.min; v <= yd.max + yd.step * 1e-6; v += yd.step) {
      el('line', { x1: m.l, x2: W - m.r, y1: py(v), y2: py(v), class: 'grid' }, g);
      el('text', { x: m.l - 7, y: py(v) + 4, class: 'tick', 'text-anchor': 'end' }, g).textContent = fmtTick(v, yd.step);
    }
    el('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, class: 'frame' }, g);
    el('text', { x: (m.l + W - m.r) / 2, y: H - 8, class: 'axis-label', 'text-anchor': 'middle' }, g).textContent = cfg.x.label;
    el('text', { x: 14, y: (m.t + H - m.b) / 2, class: 'axis-label', 'text-anchor': 'middle',
      transform: `rotate(-90 14 ${(m.t + H - m.b) / 2})` }, g).textContent = cfg.y.label;

    const clip = 'c' + Math.random().toString(36).slice(2, 8);
    const cp = el('clipPath', { id: clip }, svg);
    el('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b }, cp);
    const plot = el('g', { 'clip-path': `url(#${clip})` }, svg);

    (cfg.hlines || []).forEach((h) => {
      el('line', { x1: m.l, x2: W - m.r, y1: py(h.y), y2: py(h.y), class: 'ref ' + (h.cls || '') }, plot);
      if (h.label) el('text', { x: W - m.r - 4, y: py(h.y) - 5, class: 'note', 'text-anchor': 'end' }, plot).textContent = h.label;
    });
    (cfg.vlines || []).forEach((v) => {
      el('line', { x1: px(v.x), x2: px(v.x), y1: m.t, y2: H - m.b, class: 'ref ' + (v.cls || '') }, plot);
      if (v.label) el('text', { x: px(v.x) + 4, y: H - m.b - 6, class: 'note' }, plot).textContent = v.label;
    });
    cfg.series.forEach((s) => {
      const d = s.pts.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .map((p, i) => (i ? 'L' : 'M') + px(p[0]).toFixed(1) + ' ' + py(p[1]).toFixed(1)).join(' ');
      if (d) el('path', { d, class: 'series ' + (s.cls || '') }, plot);
    });
    (cfg.marks || []).forEach((k) => {
      if (!Number.isFinite(k.x) || !Number.isFinite(k.y)) return;
      el('circle', { cx: px(k.x), cy: py(k.y), r: 4, class: 'mark ' + (k.cls || '') }, plot);
      if (k.label) {
        const right = k.anchor !== 'end';
        el('text', { x: px(k.x) + (right ? 7 : -7), y: py(k.y) - 7, class: 'note', 'text-anchor': right ? 'start' : 'end' }, plot).textContent = k.label;
      }
    });
    if (cfg.legend) {
      let lx = m.l + 8;
      const lg = el('g', { class: 'legend' }, svg);
      cfg.legend.forEach((it) => {
        el('line', { x1: lx, x2: lx + 18, y1: m.t + 12, y2: m.t + 12, class: 'series ' + it.cls }, lg);
        const t = el('text', { x: lx + 22, y: m.t + 16, class: 'note' }, lg);
        t.textContent = it.label;
        lx += 30 + it.label.length * 5.6;
      });
    }
    return { px, py };
  }

  root.WWChart = { lineChart, el };
})(typeof self !== 'undefined' ? self : this);

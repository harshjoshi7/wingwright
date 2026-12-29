/*
 * The test lab: four stations that analyse the design on screen. An airfoil in a wind tunnel (lab-foil.js), the air
 * loads on the whole aircraft (lab-air.js), the structure of the wing (lab-wing.js) and that of the fuselage (lab-body.js).
 * This file holds what they share: switching, charts, the airfoil network. The numbers come from airfoil.js, lattice.js,
 * structure.js, fuselage.js and analysis.js.
 */
import { createFoil } from './lab-foil.js?v=20261229d';
import { createAir } from './lab-air.js?v=20261229d';
import { createWing } from './lab-wing.js?v=20261229d';
import { createBody } from './lab-body.js?v=20261229d';

const App = window.WWApp, $ = (id) => document.getElementById(id);
const nf = (v, d = 0) => (Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/^-(?=[0.,]*$)/, '').replace('-', '−') : 'none');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } } };

let netP = null;
const net = () => netP || (netP = fetch(new URL('airfoil-net.bin', import.meta.url)).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(window.WWAirfoil.unpack).catch((e) => { netP = null; throw e; }));

function toast(text) {
  const t = $('toast');
  clearTimeout(toast.h);
  t.textContent = text;
  t.classList.toggle('on', !!text);
  if (text) toast.h = setTimeout(() => t.classList.remove('on'), 5200);
}

/** Runs the newest of a series of requests once per frame. */
function perFrame() { let job = null, raf = 0; return (f) => { job = f; if (f && !raf) raf = requestAnimationFrame(() => { raf = 0; const j = job; job = null; if (j) j(); }); }; }

/** Round tick marks, about n of them. */
function ticks(a, b, n) {
  const raw = (b - a) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), s = [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= raw), out = [];
  for (let v = Math.ceil(a / s - 1e-9) * s, i = 0; v <= b + 1e-9 * s && i < 4 * n; v += s, i++) out.push(Math.abs(v) < 1e-9 * s ? 0 : v); return out;
}

/**
 * Line chart with a reading line under the pointer. c: { x, y: { min, max, n ticks, d (decimals on the axis), f (text of a reading), unit, name }, series: [{ name, cls, pts, end }],
 * dots: [{ x, y, cls }], refs: [{ x | y, text }], by: 'y' to read along the vertical axis, title }.
 */
function plot(el, c) {
  const W = el.clientWidth || 300, H = el.clientHeight || 180, m = { l: c.left || 34, r: 16, t: 10, b: 24 }, w = W - m.l - m.r, h = H - m.t - m.b;
  const X = (v) => m.l + (v - c.x.min) / (c.x.max - c.x.min) * w, Y = (v) => m.t + h - (v - c.y.min) / (c.y.max - c.y.min) * h, T = (a) => (v) => nf(v, a.d || 0), F = (a) => a.f || T(a);
  const inX = (v) => v >= c.x.min - 1e-9 && v <= c.x.max + 1e-9, inY = (v) => v >= c.y.min - 1e-9 && v <= c.y.max + 1e-9;
  const path = (p) => { let s = '', pen = false; p.forEach(([x, y]) => { if (!Number.isFinite(x + y) || !inX(x) || !inY(y)) { pen = false; return; } s += `${pen ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`; pen = true; }); return s; };
  let s = '';
  ticks(c.y.min, c.y.max, c.y.n || 4).forEach((v) => { s += `<path class="g${v === 0 ? ' z' : ''}" d="M${m.l} ${Y(v).toFixed(1)}h${w}"/><text x="${m.l - 7}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${T(c.y)(v)}</text>`; });
  ticks(c.x.min, c.x.max, c.x.n || 5).forEach((v) => { s += `<text x="${X(v).toFixed(1)}" y="${H - 6}" text-anchor="middle">${T(c.x)(v)}</text>`; });
  (c.refs || []).forEach((r) => { s += r.y != null ? `<path class="ref" d="M${m.l} ${Y(r.y).toFixed(1)}h${w}"/><text class="rt" x="${W - m.r}" y="${(Y(r.y) - 5).toFixed(1)}" text-anchor="end">${r.text}</text>` : `<path class="ref" d="M${X(r.x).toFixed(1)} ${m.t}v${h}"/><text class="rt" x="${(X(r.x) + 5).toFixed(1)}" y="${m.t + 11}">${r.text}</text>`; });
  c.series.forEach((q) => { s += `<path class="l ${q.cls}" d="${path(q.pts)}"/>`; });
  (c.dots || []).forEach((d) => { if (inX(d.x) && inY(d.y)) s += `<circle class="dot ${d.cls}" cx="${X(d.x).toFixed(1)}" cy="${Y(d.y).toFixed(1)}" r="5"/>`; });
  el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.innerHTML = s + '<g class="read"></g>'; el.setAttribute('role', 'img'); el.setAttribute('aria-label', c.title || '');
  const read = el.lastChild, tip = el.parentNode.querySelector('.tip'), i = c.by === 'y' ? 1 : 0;
  const hide = () => { read.innerHTML = ''; if (tip) tip.hidden = true; };
  el.onpointerleave = hide;
  el.onpointermove = (e) => {
    const b = el.getBoundingClientRect(), px = (e.clientX - b.left) * W / b.width, py = (e.clientY - b.top) * H / b.height, v = i ? c.y.min + (m.t + h - py) / h * (c.y.max - c.y.min) : c.x.min + (px - m.l) / w * (c.x.max - c.x.min);
    if (px < m.l || px > W - m.r || py < m.t || py > m.t + h) { hide(); return; }
    let g = '', rows = '', at = null;
    c.series.forEach((q) => { if (q.mute) return; let best = null; q.pts.forEach((p) => { if (inX(p[0]) && inY(p[1]) && (!best || Math.abs(p[i] - v) < Math.abs(best[i] - v))) best = p; }); if (!best || Math.abs(best[i] - v) > 0.12 * (i ? c.y.max - c.y.min : c.x.max - c.x.min)) return; at = at == null ? best[i] : at; g += `<circle class="dot ${q.cls}" cx="${X(best[0])}" cy="${Y(best[1])}" r="4.500"/>`; rows += `<li><i class="${q.cls}"></i><span>${q.name}</span><b>${(i ? F(c.x) : F(c.y))(best[1 - i])}</b></li>`; });
    if (at == null) { hide(); return; }
    read.innerHTML = (i ? `<path class="cross" d="M${m.l} ${Y(at)}h${w}"/>` : `<path class="cross" d="M${X(at)} ${m.t}v${h}"/>`) + g;
    if (tip) { tip.hidden = false; tip.innerHTML = `<p>${(i ? c.y : c.x).name} ${(i ? F(c.y) : F(c.x))(at)}${(i ? c.y : c.x).unit || ''}</p><ul>${rows}</ul>`; const o = el.parentNode.getBoundingClientRect(); tip.style.left = `${Math.max(0, Math.min(o.width - tip.offsetWidth, e.clientX - o.left - tip.offsetWidth - 14))}px`; tip.style.top = `${Math.max(0, e.clientY - o.top - tip.offsetHeight - 10)}px`; }
  };
}
/** A chart with its heading, ready for plot(). */
const figure = (id, title, h) => `<figure><figcaption>${title}</figcaption><svg id="${id}" class="lab-chart" style="height:${h || 170}px"></svg><div class="tip" hidden></div></figure>`;
const legend = (list) => `<ul class="lab-key">${list.map(([cls, text]) => `<li><i class="${cls}"></i>${text}</li>`).join('')}</ul>`;
const rows = (list) => `<dl class="t-read">${list.map(([l, v, u, d]) => `<div><dt>${l}</dt><dd>${v}${u ? ` <small>${u}</small>` : ''}${d ? `<i>${d}</i>` : ''}</dd></div>`).join('')}</dl>`;
const dial = (id, label, min, max, step) => `<li><label for="${id}">${label}</label><output id="${id}-o" for="${id}"></output><input type="range" id="${id}" min="${min}" max="${max}" step="${step}"></li>`;

function start() {
  const H = window.WWHangar, lab = $('lab'), ctx = { App, $, nf, calm, store, net, toast, perFrame, plot, figure, legend, rows, dial, view: H.view, world: H.world, frame: H.eye.frame, door: H.door, read: $('lab-read'), act: $('lab-act'), side: $('lab-side'), tray: $('lab-tray'), key: $('lab-key'), tag: $('lab-tag'), cv: $('lab-cv'), go: (name) => show(name) };
  new ResizeObserver(() => lab.style.setProperty('--tray', `${ctx.tray.offsetHeight}px`)).observe(ctx.tray);   // card and charts end just above the sliders
  const made = {}, make = { foil: createFoil, air: createAir, wing: createWing, body: createBody }; let now = null;
  // the charts stand open where there is room for them; a choice made with the button is remembered
  const roomy = matchMedia('(min-width: 1361px) and (min-height: 781px)'), phone = matchMedia('(max-width: 900px), (max-height: 620px)');
  function charts(on) { lab.classList.toggle('charts', on); $('lab-more').setAttribute('aria-expanded', on); }
  function show(name) {
    if (!make[name]) name = 'foil'; if (now === name) return;
    if (now) made[now].close(); now = name; store.set('ww-lab', name); lab.dataset.st = name; lab.scrollTop = 0; document.dispatchEvent(new CustomEvent('ww:station')); ctx.tag.classList.remove('grounded'); charts(phone.matches ? false : store.get('ww-charts', roomy.matches));
    document.querySelectorAll('[data-st]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.st === name));
    (made[name] = made[name] || make[name](ctx)).open();
  }
  $('stations').addEventListener('click', (e) => { const b = e.target.closest('[data-st]'); if (b) show(b.dataset.st); });
  $('lab-more').addEventListener('click', () => { const on = !lab.classList.contains('charts'); charts(on); if (!phone.matches) store.set('ww-charts', on); if (now) made[now].redraw(); H.eye.again(); });
  document.addEventListener('ww:lab', (e) => { lab.hidden = !e.detail; if (e.detail) show(store.get('ww-lab', 'foil')); else if (now) { made[now].close(); now = null; document.dispatchEvent(new CustomEvent('ww:station')); } });
  document.addEventListener('ww:render', () => { if (now) made[now].changed(); });
  new ResizeObserver(() => { if (now) made[now].redraw(); }).observe(lab);
  if (document.body.classList.contains('in-lab')) { lab.hidden = false; show(store.get('ww-lab', 'foil')); }   // the page was opened in the lab
  window.WWLab = { show, get station() { return now; }, get made() { return made; } };
}
if (window.WWHangar) start(); else document.addEventListener('ww:hangar', start, { once: true });

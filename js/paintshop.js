/*
 * The paint shop: a panel in the hangar with the themes of livery.js, ready colours for each and any colour of one's own.
 * What is chosen is kept for the next visit and goes along to the simulator.
 */
import { THEMES, FINISHES, paintJob, theme, tipColour, draw } from './livery.js?v=20261229d';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** Colours side by side with sharp edges. */
const strips = (list) => `linear-gradient(115deg, ${list.map((c, i) => `${c} ${(100 * i / list.length).toFixed(1)}% ${(100 * (i + 1) / list.length).toFixed(1)}%`).join(', ')})`;

/** view: the 3D view, store: get and set, opened(on): the panel came or went. */
export function createPaintShop({ view, store, opened }) {
  const $ = (id) => document.getElementById(id), panel = $('shop'), button = $('btn-paint'), kept = {};
  let job = paintJob(store.get('ww-paint', 0)), on = false, waiting = false;

  /** The aircraft from the side, small, in a paint job. */
  function picture(cv, q) {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height, S = view.craft && view.craft.Lo.shape; g.clearRect(0, 0, W, H); if (!S) return;
    const flat = (part, w, h, pw, ph) => { const c = document.createElement('canvas'), k = c.getContext('2d'); c.width = pw; c.height = ph; k.scale(pw / w, ph / h); draw(k, q, part, w, h); return c; };
    const body = flat('body', 8.28, 2.4, W, 96), top = 0.35 * H, k = 0.56 * H / 1.5, y = (v) => top + (0.95 - v) * k, x0 = 0.03 * W, L = 0.88 * W;
    // fin: up is x of its picture, aft is y; it leans back and narrows
    const fin = flat('fin', 1.5, 1.2, 96, 96), rise = 0.46 * H; for (let i = 0; i < 96; i++) { const f = i / 95; g.setTransform(0, -rise / 96 - 0.5, 0.2 * L * (1 - 0.45 * f) / 96, 0, x0 + (0.8 + 0.13 * f) * L, y(0.36) - rise * f); g.drawImage(fin, i, 0, 1, 96, 0, 0, 1, 96); }
    g.resetTransform();
    for (let i = 0; i < W; i++) { const t = (i + 0.5) / W, a = y(S.top(t) / S.sw), b = y(S.bottom(t) / S.sw); g.drawImage(body, i, 0, 1, 96, x0 + t * L, a, L / W + 0.7, b - a); }
    g.fillStyle = theme(q).metalSpinner ? '#d0d3d6' : tipColour(q); g.beginPath(); g.ellipse(x0 + 0.036 * L, y(0), 0.034 * L, 0.15 * k, 0, Math.PI / 2, 1.5 * Math.PI); g.fill();
    g.fillStyle = '#22374a'; g.beginPath(); const z = (v, h) => [x0 + v / 8.28 * L, y(h)]; [[1.5, 0.45], [2.1, 0.86], [4, 0.8], [4.35, 0.52], [3.9, 0.36], [1.8, 0.34]].forEach((p, i) => (i ? g.lineTo(...z(...p)) : g.moveTo(...z(...p)))); g.fill();
  }

  panel.innerHTML = `<div class="shop-head"><div class="looks" role="group" aria-label="Paint shop"><button type="button" data-page="themes">Themes</button><button type="button" data-page="own">Colours</button></div><button type="button" id="shop-x">Done</button></div>
    <div class="shop-in"><div class="themes" id="themes" role="group" aria-label="Theme">${THEMES.map((t) => `<button type="button" data-theme="${t.id}"><canvas width="448" height="208" aria-hidden="true"></canvas><span>${t.name}</span></button>`).join('')}</div>
    <div id="own" hidden><h3>Your own colours</h3><div class="owns" id="owns"></div><label class="shop-tip"><input type="checkbox" id="tip-auto"> <span>Tips in the main colour of the fuselage</span></label>
    <h3>Finish</h3><div class="looks" id="finish" role="group" aria-label="Finish">${Object.entries(FINISHES).map(([k, [n]]) => `<button type="button" data-finish="${k}">${n}</button>`).join('')}</div></div></div>
    <div class="shop-foot"><h3 id="shop-sets">Ready colours</h3><div class="sets" id="sets" role="group" aria-labelledby="shop-sets"></div></div>`;
  function page(k) { panel.querySelectorAll('[data-page]').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.page === k); $(b.dataset.page).hidden = b.dataset.page !== k; }); panel.querySelector('.shop-in').scrollTop = 0; }
  page('themes');

  /** Marks what is chosen. all: also the colour fields, which are left alone while one of them is in use. */
  function show(all) {
    const t = theme(job); button.style.setProperty('--c', strips([...job.colors.slice(0, 3), tipColour(job)])); if (!on) return;
    panel.querySelectorAll('[data-theme]').forEach((b) => { const mine = b.dataset.theme === job.theme; b.setAttribute('aria-pressed', mine); if (mine || !b.dataset.drawn) { b.dataset.drawn = 1; picture(b.firstChild, mine ? job : kept[b.dataset.theme] || paintJob({ theme: b.dataset.theme })); } });
    panel.querySelectorAll('[data-finish]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.finish === job.finish)); $('tip-auto').checked = !job.tip;
    if (all) {
      $('sets').innerHTML = t.sets.map(([n, ...c], i) => `<button type="button" data-set="${i}" aria-label="${esc(n)}" title="${esc(n)}" style="--c:${strips(c)}"></button>`).join('');
      $('owns').innerHTML = [...t.colours, 'Tips'].map((n, i) => `<label><input type="color" data-own="${i}" value="${job.colors[i] || tipColour(job)}"><span>${esc(n)}</span></label>`).join('');
    }
    if (!job.tip) $('owns').lastChild.firstChild.value = tipColour(job);
    panel.querySelectorAll('[data-set]').forEach((b) => b.setAttribute('aria-pressed', t.sets[b.dataset.set].slice(1).join() === job.colors.join()));
  }
  /** quick: the colour is still being chosen; the fine pictures follow when it stands still. */
  let settle = 0, quick = false;
  function set(q, all, moving) {
    quick = !!moving; clearTimeout(settle); if (moving) settle = setTimeout(() => { quick = false; apply(); }, 350);
    job = paintJob(q); kept[job.theme] = job; store.set('ww-paint', job); show(all);
    if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; apply(); }); }
  }
  /** Puts the paint on the aircraft. */
  function apply() { view.setOption('quick', quick); view.setOption('paint', job); view.setOption('liftMode', 'off'); }

  panel.addEventListener('click', (e) => {
    const q = (k) => { const b = e.target.closest(`[data-${k}]`); return b && b.dataset[k]; }, t = q('theme'), s = q('set'), f = q('finish'), g = q('page');
    if (g) page(g); else if (t && t !== job.theme) set({ ...(kept[t] || { theme: t }), finish: job.finish }, true); else if (s) set({ ...job, colors: theme(job).sets[s].slice(1) }, true); else if (f) set({ ...job, finish: f });
  });
  $('owns').addEventListener('input', (e) => { const i = +e.target.dataset.own, c = job.colors.slice(); if (i < c.length) { c[i] = e.target.value; set({ ...job, colors: c }, false, true); } else set({ ...job, tip: e.target.value }, false, true); });
  $('tip-auto').addEventListener('change', (e) => set({ ...job, tip: e.target.checked ? null : tipColour(job) }));
  function open(yes) { if (on === yes) return; on = yes; panel.hidden = !yes; button.setAttribute('aria-pressed', yes); document.body.classList.toggle('painting', yes); if (yes) { panel.querySelectorAll('[data-drawn]').forEach((b) => delete b.dataset.drawn); show(true); } opened(yes); }
  $('shop-x').addEventListener('click', () => { open(false); button.focus({ preventScroll: true }); });
  show(false);
  return { open, apply, set: (q) => set(q, true), get on() { return on; }, get job() { return job; } };
}

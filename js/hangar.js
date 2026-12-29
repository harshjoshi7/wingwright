/*
 * The hangar: jobs to win, an aircraft you pull into shape, smoke over the wing and test runs to watch.
 * It edits the same design as the engineering bench and reads the same analysis; the bench is one click away.
 */
import * as THREE from 'three';
import { createWorld } from './world.js?v=20261229c';
import { createSmoke } from './smoke.js?v=20261229c';
import { createFraming } from './framing.js?v=20261229c';
import { setSlider } from './slider.js?v=20261229c';

const App = window.WWApp, J = window.WWJobs, P = window.WW_PRESETS;
const KT = 0.514444, FT = 0.3048, KMH = 3.6, D2R = Math.PI / 180;
const $ = (id) => document.getElementById(id);
const nf = (v, d = 0) => (Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−') : 'none');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } } };

if (App && App.scene) document.fonts.load('700 40px Saira').catch(() => {}).then(start); else { document.body.classList.replace('hangar', 'bench'); document.body.classList.add('no-hangar', 'loaded'); if (App) App.set({}); }   // no 3D here: the bench works without it

function start() {
  const view = App.scene, world = createWorld(view), smoke = createSmoke(view), body = document.body, stageEl = $('stage');
  let job = null, begin = null, verdict = null, runNow = null, smokeOn = false, ctlOn = false, drag = null, shownWorld = '', lab = false;
  let won = store.get('ww-jobs', {});            // { jobId: { medal, value, design } }

  // ---------------------------------------------------------------- jobs
  const free = () => !job;
  function openJob(id, design) {
    job = J.JOBS.find((j) => j.id === id) || null; stopSmoke(); stopControls();
    if (job) {
      begin = J.startOf(job, P); App.load(job.preset, begin, design ? Object.assign({}, begin, design) : begin);
    }
    store.set('ww-job', job ? job.id : null); drawTag(true); drawDials(); refresh(); lookAt('iso'); closeBoard();
  }
  /** Changed since the job began. Free build then carries on with that design, and otherwise starts from the ready aircraft. */
  const touched = () => App.FIELDS.some((f) => App.current[f.k] !== App.baseline[f.k]);
  function openFree(key) {
    job = null; stopSmoke(); stopControls(); store.set('ww-job', null);
    if (key) { const s = Object.assign({}, P[key]); delete s.name; delete s.note; App.load(key, s); }
    begin = App.baseline; drawTag(true); drawDials(); refresh(); lookAt('iso'); closeBoard();
  }

  const FREE_READ = [
    ['Stall speed', 'kt', (r) => r.envSL.vsEAS / KT, 0], ['Climb', 'ft/min', (r) => r.envSL.rocMax * 196.85, 0],
    ['Range', 'nm', (r) => r.range.rangeCruise / 1852, 0], ['Take-off over trees', 'm', (r) => r.field.takeoff.total, 0], ['Ceiling', 'ft', (r) => r.ceil.service / FT, 0, '> 39,000'],
  ];
  /** Position on the score bar, 0..1, with the stock aircraft near the left and gold near the right. */
  function scale(j, v) {
    const m = j.score.medals, b = j.score.better, stock = j._stock == null ? (j._stock = j.score.f(window.WW.analyse(J.startOf(j, P)))) : j._stock;
    const lo = b > 0 ? Math.min(stock, m[0]) : Math.max(stock, m[0]), gap = (m[2] - lo) || 1, a = lo - gap * 0.12, z = m[2] + gap * 0.18;
    return Math.max(0, Math.min(1, (v - a) / (z - a)));
  }
  /** The bench's warning in workshop words, with something to try. */
  function advice(text) {
    const a = App.current, w = App.result.model.wb;
    if (/^Take-off mass/.test(text)) return `${nf(Math.max(1, Math.ceil(-w.mtowMargin)))} kg over the maximum mass. ${a.massFuel > begin.massReserve + 15 ? 'Drain some fuel, or build a smaller wing.' : 'Build a smaller wing.'}`;
    if (/forward of the limit/.test(text)) return 'Nose-heavy: the balance point is too far forward. Move the wing forward.';
    if (/aft of the limit|behind the limit/.test(text)) return 'Tail-heavy: the balance point is too far back. Move the wing back.';
    if (/^Statically unstable/.test(text)) return 'Unstable: the nose will not settle. Move the wing back, or give it more tail.';
    if (/^Not enough power/.test(text)) return 'Not enough power for this cruise speed. Slow down, or use a coarser propeller pitch.';
    return text;
  }
  function drawTag(fresh) {
    const el = $('tag'), r = App.result; if (!r) return;
    if (ctlOn) { drawControls(el, r); return; }
    if (fresh) $('hint').textContent = job ? job.hint : 'Take hold of a white handle and pull. The dashed line shows where you started.';
    if (free()) {
      verdict = null; const bad = r.warnings.filter((w) => w.level === 'bad');
      el.className = 'tag-card' + (bad.length ? ' grounded' : '');
      $('tag-body').innerHTML = `<h2>Free build</h2><p class="t-place">${P[App.presetKey].name.replace(/\s*\(.*\)/, '')}</p>` +
        (bad.length ? `<p class="t-fault">Grounded. ${advice(bad[0].text)}</p>` : '<p class="t-brief">Change anything and see what it does.</p>') +
        `<dl class="t-read">${FREE_READ.map(([l, u, f, d, over]) => { const v = f(r), b = f(App.baseResult), df = v - b; return `<div><dt>${l}</dt><dd>${v === Infinity && over ? over : nf(v, d)} <small>${u}</small>${Number.isFinite(df) && Math.abs(df) >= 0.5 ? `<i>${df > 0 ? '+' : '−'}${nf(Math.abs(df), d)}</i>` : ''}</dd></div>`; }).join('')}</dl>`;
      $('run').textContent = 'Try a take-off'; $('run').disabled = !r.field.takeoff.possible; return;
    }
    verdict = J.judge(job, App.current, r, begin); const v = verdict, s = job.score, g = !v.airworthy;
    el.className = 'tag-card' + (g ? ' grounded' : '');
    const ticks = s.medals.map((m, i) => `<b class="tick m${i + 1}" style="left:${scale(job, m) * 100}%"></b>`).join('');
    const next = v.medal < 3 ? s.medals[v.onTarget ? (v.medal || [0, 1, 2].find((i) => (s.better > 0 ? v.value < s.medals[i] : v.value > s.medals[i])) || 0) : 0] : null;
    $('tag-body').innerHTML = `<h2>${job.title}</h2><p class="t-place">${job.place}</p>` +
      (g ? `<p class="t-fault">Grounded. ${advice(v.faults[0])}</p>` : `<p class="t-brief">${job.brief}</p>`) +
      `<div class="t-score"><span>${s.label}</span><strong>${nf(v.value, s.d)}<small> ${s.unit}</small></strong><div class="bar"><i style="width:${scale(job, v.value) * 100}%"></i>${ticks}</div>` +
      `<p class="t-next">${v.medal === 3 ? 'Gold standard. Run the test to claim it.' : next == null ? '' : `${['Bronze', 'Silver', 'Gold'][s.medals.indexOf(next)]} at ${nf(next, s.d)} ${s.unit}`}</p></div>` +
      `<ul class="t-needs">${v.needs.map((n) => `<li class="${n.ok ? 'ok' : 'no'}"><span>${n.label}, ${n.max ? 'at most' : 'at least'} ${nf(n.limit, n.d)} ${n.unit}</span><b>${nf(n.value, n.d)}</b></li>`).join('')}` +
      `<li class="${v.inBudget ? 'ok' : 'no'}"><span>Workshop hours, at most ${job.budget}</span><b>${nf(Math.max(0, Math.ceil(v.spent - 1e-6)))}</b></li></ul>`;
    $('run').textContent = 'Run the test'; $('run').disabled = g || !v.inBudget;
    $('run').title = g ? 'Fix the fault on the tag first' : v.inBudget ? '' : 'Too many workshop hours: undo some changes';

  }

  /** The tag while the control surfaces are being sized: what they can do, and the change from the start. */
  const CTL_READ = [
    ['Rolls at cruise, full aileron', '°/s', (r) => r.ctl.rate / D2R, 0], ['From 30° left to 30° right', 's', (r) => r.ctl.t60, 1], ['Elevator needed at the stall', '° up', (r) => r.ctl.pull, 0],
    ['Stability, stick held', '% chord', (r) => r.ctl.fixed * 100, 1], ['Stability, stick let go', '% chord', (r) => r.ctl.free * 100, 1], ['Crosswind it can hold', 'kt', (r) => r.ctl.wind / KT, 0],
  ];
  let ctlFrom = {};
  function drawControls(el, r) {
    const bad = r.warnings.filter((w) => /^(Elevator too small|Slow in roll|Rudder and ailerons|Unstable with|Statically unstable)/.test(w.text))[0], k0 = JSON.stringify(begin); if (k0 !== ctlFrom.key) ctlFrom = { key: k0, r: window.WW.analyse(begin) }; const w0 = ctlFrom.r;
    el.className = 'tag-card' + (bad ? ' grounded' : '');
    $('tag-body').innerHTML = `<h2>Control surfaces</h2><p class="t-place">${P[App.presetKey].name.replace(/\s*\(.*\)/, '')}</p>` + (bad ? `<p class="t-fault">${bad.text}</p>` : '<p class="t-brief">Pull a hinge line or an aileron end. The surface moves to its stops while you hold it.</p>') +
      `<dl class="t-read">${CTL_READ.map(([l, u, f, d]) => { const v = f(r), df = v - f(w0), step = 0.5 * Math.pow(10, -d); return `<div><dt>${l}</dt><dd>${nf(v, d)} <small>${u}</small>${Math.abs(df) >= step ? `<i>${df > 0 ? '+' : '−'}${nf(Math.abs(df), d)}</i>` : ''}</dd></div>`; }).join('')}</dl>`;
    $('run').textContent = 'Done'; $('run').disabled = false; $('run').title = '';
  }

  // --------------------------------------------------------------- job board
  // small scenes for the job cards, 220 x 130
  const sky = (c) => `<rect width="220" height="130" fill="${c}"/>`, fir = (x, y, h, c = '#33431f') => `<path d="M${x} ${y - h}l${h * 0.24} ${h * 0.42}h-${h * 0.1}l${h * 0.18} ${h * 0.46}h-${h * 0.64}l${h * 0.18}-${h * 0.46}h-${h * 0.1}z" fill="${c}"/>`;
  const plane = (x, y, r, s = 1, c = '#fff') => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})" fill="${c}"><path d="M-24-3q2-5 14-5h9q9 0 13 4l20 3-1-13h6l5 14q-2 4-14 4h-38q-14 0-14-7z"/><path d="M-9-11h24v4h-24z"/><path d="M-27-10h2v14h-2z"/><path d="M-8 6l-4 8M2 6l5 8" stroke="${c}" stroke-width="2"/><circle cx="-12" cy="15" r="3.4"/><circle cx="7" cy="15" r="3.4"/></g>`;
  const ART = {
    farm: sky('#9cc7dc') + '<path d="M0 92h220v38H0z" fill="#7f9a4a"/><path d="M40 92h110l70 38H0z" fill="#a9bd64"/>' + [18, 36, 53, 72].map((x, i) => fir(x, 98, 44 + (i % 2) * 9)).join('') + plane(140, 47, 13),
    bush: sky('#c4d8d3') + '<path d="M0 74q60-34 120-10t100-14v80H0z" fill="#5e7a6b"/><path d="M0 96h220v34H0z" fill="#b9b3a3"/><path d="M0 118q110-16 220 0v12H0z" fill="#3d7f93"/>' + plane(118, 80, 0, 1.15) + '<path d="M40 100v-22h16l-4 5 4 5H42v12z" fill="#c62f1d"/>',
    altiport: sky('#5d9bcf') + '<path d="M0 98L42 34l26 34 38-54 44 62 24-26 46 50v32H0z" fill="#f2f6f8"/><path d="M106 14l44 62 24-26 46 50v32h-90z" fill="#c8d8e3"/><path d="M58 130l44-34h22l20 34z" fill="#5b6066"/><path d="M110 128l1-10h3l2 10zM111 113l1-6h2l1 6z" fill="#fff"/>' + plane(66, 40, 10, 0.8, '#1f2a1b'),
    rockies: sky('#3f7cb4') + '<path d="M0 112l52-50 30 26 46-48 40 42 52-30v78H0z" fill="#dfe9ef"/><path d="M0 130v-10l60-26 46 20 58-28 56 24v20z" fill="#6f8494"/>' + plane(110, 26, 16) + '<path d="M196 112V40m-8 9l8-10 8 10" stroke="#fff" stroke-width="4" fill="none"/>',
    green: sky('#d8e9c9') + '<path d="M0 100q60-22 110-8t110-8v46H0z" fill="#86a152"/><path d="M34 56q76-8 152-3l-1 4q-76-1-151 3z" fill="#fff"/><path d="M92 56q14-13 40-5l44 2 4-14h5l-2 20-49 3q-26 7-42-6z" fill="#fff"/><path d="M28 96c0-9 7-15 7-23 5 8 8 14 8 23a7.500 7.500 0 0 1-15 0z" fill="#c62f1d"/>',
    atlantic: sky('#22405f') + '<circle cx="176" cy="30" r="13" fill="#f3efd2"/><path d="M0 92h220v38H0z" fill="#23607f"/><path d="M18 78Q110 8 202 78" stroke="#fff" stroke-width="2.500" stroke-dasharray="6 6" fill="none"/><circle cx="18" cy="78" r="5" fill="#c5cd4d"/><path d="M190 92l8-34q3-14 4-20 1 6 4 20l8 34h-6q-6-12-12 0z" fill="#0f1c2a"/>' + plane(94, 47, 0, 0.9),
  };
  Object.keys(ART).forEach((k) => { ART[k] = `<svg class="art" style="--up:${{ farm: .11, bush: .3, altiport: .16, rockies: .03, green: .25, atlantic: .12 }[k]}" viewBox="0 0 220 130" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${ART[k]}</svg>`; });
  const coin = (m) => `<span class="coin c${m}" role="img" aria-label="${J.MEDALS[m]}"></span>`;
  function drawBoard() {
    $('cards').innerHTML = J.JOBS.map((j) => { const w = won[j.id]; return `<li><button type="button" class="job" data-job="${j.id}">${ART[j.id]}<span class="hole"></span><span class="j-title">${j.title}</span><span class="j-place">${j.place}</span><span class="j-brief">${j.brief}</span><span class="j-foot">${w ? coin(w.medal) + `<span>${nf(w.value, j.score.d)} ${j.score.unit}</span>` : `<span>${P[j.preset].name.replace(/\s*\(.*\)/, '')}</span>`}</span></button></li>`; }).join('');
    $('frees').innerHTML = Object.entries(P).map(([k, p]) => `<button type="button" class="pill" data-free="${k}">${p.name.replace(/\s*\(.*\)/, '')}</button>`).join('');
    const n = Object.values(won).reduce((s, w) => s + w.medal, 0); $('tally').textContent = n ? `${n} of ${J.JOBS.length * 3} medal points won` : 'Six customers, three medals each';
  }
  function openBoard() { if (runNow) return; drawBoard(); $('board').hidden = false; body.classList.add('board-open'); const f = $('cards').querySelector('button'); if (f) f.focus({ preventScroll: true }); }
  function closeBoard() { $('board').hidden = true; body.classList.remove('board-open'); store.set('ww-seen', 1); eye.again(); }   // the panels are back, so the free part of the window is smaller
  // ----------------------------------------------------------- start screen
  let homeOn = false;
  function openHome() { if (runNow) return; if (lab || body.classList.contains('bench')) mode('hangar'); stopSmoke(); stopControls(); bare(false); closeBoard(); homeOn = true; $('home').hidden = false; body.classList.add('home-open'); lookAt('home'); }
  function closeHome() { if (!homeOn) return; homeOn = false; $('home').hidden = true; body.classList.remove('home-open'); once.set(); lookAt('iso'); }
  const once = { get: () => { try { return sessionStorage.getItem('ww-home'); } catch (e) { return null; } }, set: () => { try { sessionStorage.setItem('ww-home', '1'); } catch (e) { /* private window */ } } };
  $('btn-home').addEventListener('click', () => (homeOn ? closeHome() : openHome())); $('door-free').addEventListener('click', () => { closeHome(); if (job) openFree(touched() ? null : App.presetKey); }); $('door-job').addEventListener('click', () => { closeHome(); openBoard(); });
  $('door-fly').addEventListener('click', once.set); $('nav-fly').addEventListener('click', once.set);
  // ------------------------------------------- folded cards, hidden panels, full screen
  function fold(on) { body.classList.toggle('folded', on); store.set('ww-fold', on); document.querySelectorAll('[data-fold]').forEach((b) => { b.setAttribute('aria-expanded', !on); b.setAttribute('aria-label', on ? 'Unfold this card' : 'Fold this card'); }); eye.again(); }
  document.querySelectorAll('[data-fold]').forEach((b) => b.addEventListener('click', () => fold(!body.classList.contains('folded'))));
  function bare(on) { if (body.classList.contains('bare') === on) return; body.classList.toggle('bare', on); const b = $('btn-bare'), t = on ? 'Show the panels' : 'Hide the panels'; b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', t); b.title = `${t} (H)`; eye.again(); }
  $('btn-bare').addEventListener('click', () => bare(!body.classList.contains('bare')));
  const full = $('btn-full'); full.hidden = !document.fullscreenEnabled; full.addEventListener('click', () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); });
  document.addEventListener('fullscreenchange', () => { const on = !!document.fullscreenElement; full.setAttribute('aria-pressed', on); full.title = on ? 'Leave full screen' : 'Full screen'; full.setAttribute('aria-label', full.title); });
  document.addEventListener('keydown', (e) => { if (e.key.toLowerCase() !== 'h' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range' || runNow || homeOn || !body.classList.contains('hangar') || !$('board').hidden || document.querySelector('dialog[open]')) return; bare(!body.classList.contains('bare')); });
  $('btn-board').addEventListener('click', openBoard); $('board-x').addEventListener('click', closeBoard);
  $('board').addEventListener('click', (e) => { const a = e.target.closest('[data-job]'), f = e.target.closest('[data-free]'); if (a) openJob(a.dataset.job, (won[a.dataset.job] || {}).design); else if (f) openFree(f.dataset.free); else if (e.target.id === 'board') closeBoard(); });
  document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (!$('board').hidden) closeBoard(); else if (runNow) endRun(); else if (homeOn) closeHome(); else if (body.classList.contains('bare')) bare(false); });

  // ------------------------------------------------------------------ dials
  const DIAL = {
    massFuel: { l: 'Fuel', u: 'kg', s: 1, d: 0 }, propPitch: { l: 'Propeller pitch', u: 'in', s: 0.0254, d: 0, step: 0.0127 }, washoutDeg: { l: 'Wing twist at the tip', u: '°', s: 1, d: 1 },
    taper: { l: 'Tip chord / root chord', u: '', s: 1, d: 2 }, cruiseTAS: { l: 'Cruise speed', u: 'kt', s: KT, d: 0, step: KT }, altitude: { l: 'Cruise height', u: 'ft', s: FT, d: 0, step: 100 * FT },
    mtow: { l: 'Maximum mass', u: 'kg', s: 1, d: 0, step: 5 }, ailMax: { l: 'Aileron travel', u: '°', s: 1, d: 0, step: 1 }, elevMax: { l: 'Elevator travel, up', u: '°', s: 1, d: 0, step: 1 }, rudMax: { l: 'Rudder travel', u: '°', s: 1, d: 0, step: 1 }, powerSL: { l: 'Engine power', u: 'kW', s: 1000, d: 0, step: 1000 },
  };
  function range(k) {
    const b = begin[k], big = job && job.id === 'atlantic';
    return { massFuel: [Math.min(b, begin.massReserve), big ? 800 : begin.fuelCap], propPitch: [0.8 * b, 1.4 * b], washoutDeg: [-6, 2], taper: [0.25, 1], cruiseTAS: [Math.min(b, 34), b * 1.35], altitude: [0, 7000], mtow: [b * 0.9, 2300], powerSL: [b * 0.6, b * 1.8], ailMax: [5, 30], elevMax: [10, 35], rudMax: [8, 35] }[k];
  }
  function drawDials() {
    const list = ctlOn ? ['ailMax', 'elevMax', 'rudMax'] : [...(job ? job.dials : ['massFuel', 'powerSL', 'propPitch', 'washoutDeg', 'cruiseTAS', 'altitude']), 'taper'];
    $('dials').innerHTML = list.map((k) => { const q = DIAL[k], [a, b] = range(k); return `<li><label for="d-${k}">${q.l}</label><output id="o-${k}"></output><input type="range" id="d-${k}" data-k="${k}" min="${a}" max="${b}" step="${q.step || (b - a) / 200}"></li>`; }).join('');
    syncDials();
  }
  function syncDials() { document.querySelectorAll('#dials input').forEach((i) => { const k = i.dataset.k, q = DIAL[k]; setSlider(i, App.current[k], `${nf(App.current[k] / q.s, q.d)} ${q.u}`); }); }
  function setDial(k, v, live) {
    const c = { [k]: v };
    if (k === 'massFuel') c.fuelCap = Math.max(begin.fuelCap, v);
    App.set(c, live);
  }
  $('dials').addEventListener('input', (e) => { const i = e.target; queue(() => setDial(i.dataset.k, +i.value, true)); });
  $('dials').addEventListener('change', (e) => { queue(null); setDial(e.target.dataset.k, +e.target.value, false); });
  let queued = null, raf = 0;
  function queue(f) { queued = f; if (f && !raf) raf = requestAnimationFrame(() => { raf = 0; if (queued) { queued(); queued = null; } }); }

  // ---------------------------------------------------------------- handles
  // at: point on the aircraft (metres), axis: direction it can be pulled, pull: change for d metres from the state at grab
  const HANDLES = [
    { id: 'span', l: 'Wing span', at: (a, L) => tip(a, L, -1), axis: [-1, 0, 0], pull: (s, d) => { const b = clamp(s.span + 2 * d, 6, 25); return { span: b, area: s.area * b / s.span }; }, say: (a) => `Span ${nf(a.span, 1)} m` },
    { id: 'span2', l: 'Wing span, other side', at: (a, L) => tip(a, L, 1), axis: [1, 0, 0], pull: (s, d) => HANDLES[0].pull(s, d), say: (a) => `Span ${nf(a.span, 1)} m` },
    { id: 'chord', l: 'Wing chord', at: (a, L) => { const e = 0.5, c = L.geom.cr * (1 - (1 - a.taper) * e); return [-e * a.span / 2, wingY(a, L, e), a.xWing + 0.75 * c]; }, axis: [0, 0, 1], pull: (s, d, L) => { const c = L.geom.cr * (1 - (1 - s.taper) * 0.5); return { area: s.area * clamp((c + d / 0.75) / c, 0.45, 2.2) }; }, say: (a) => `Wing area ${nf(a.area, 1)} m²` },
    { id: 'move', l: 'Wing position', at: (a, L) => [0, L.wingY + (a.wingMount === 'low' ? 1.0 : 0.22), a.xWing], axis: [0, 0, 1], pull: (s, d) => { d = clamp(d, 1.6 - s.xWing, 1.3); return { xWing: s.xWing + d, hArm: s.hArm - d, xFuel: s.xFuel + d }; }, say: (a) => `Wing ${nf(Math.abs(a.xWing - begin.xWing) * 100)} cm ${a.xWing < begin.xWing ? 'forward' : 'back'}` },
    { id: 'tail', l: 'Tail size', at: (a, L) => [-a.hSpan / 2, L.tailY, L.zTail], axis: [-1, 0, 0], pull: (s, d) => { const b = clamp(s.hSpan + 2 * d, 1.6, 6.5); return { hSpan: b, hArea: s.hArea * b / s.hSpan }; }, say: (a) => `Tailplane ${nf(a.hArea, 2)} m²` },
    { id: 'arm', l: 'Tail length', at: (a, L) => [0, L.shape.yc(0.97), a.fusLength + 0.25], axis: [0, 0, 1], pull: (s, d) => { d = clamp(d, 2.4 - s.hArm, 3); return { hArm: s.hArm + d, fusLength: s.fusLength + d }; }, say: (a) => `Tail arm ${nf(a.hArm, 2)} m` },
    { id: 'fin', l: 'Fin height', at: (a, L) => [0, L.finBase + a.vHeight, L.finTE - L.cv + a.vHeight * 0.7 + 0.25 * L.cv], axis: [0, 1, 0], pull: (s, d) => { const h = clamp(s.vHeight + d, 0.7, 3); return { vHeight: h, vArea: s.vArea * h / s.vHeight }; }, say: (a) => `Fin ${nf(a.vArea, 2)} m²` },
    // control surfaces, shown on their own
    { id: 'ailIn', ctl: 'ail', l: 'Aileron length', at: (a, L) => { const e = a.ailIn, c = L.geom.cr * (1 - (1 - a.taper) * e); return [-e * a.span / 2, wingY(a, L, e) + 0.05, a.xWing + 0.62 * c]; }, axis: [1, 0, 0], pull: (s, d) => ({ ailIn: clamp(s.ailIn - 2 * d / s.span, 0.2, 0.85) }), say: (a) => `Ailerons over the outer ${nf((0.95 - a.ailIn) * a.span / 2, 2)} m` },
    { id: 'ailC', ctl: 'ail', l: 'Aileron chord', at: (a, L) => { const e = (a.ailIn + 0.95) / 2, c = L.geom.cr * (1 - (1 - a.taper) * e); return [e * a.span / 2, wingY(a, L, e) + 0.05, a.xWing + (0.75 - a.ailChord) * c]; }, axis: [0, 0, -1], pull: (s, d, L) => ({ ailChord: clamp(s.ailChord + d / (L.geom.cr * (1 - (1 - s.taper) * (s.ailIn + 0.95) / 2)), 0.1, 0.4) }), say: (a) => `Aileron chord ${nf(a.ailChord * 100)} % of the wing` },
    { id: 'elevC', ctl: 'elev', l: 'Elevator chord', at: (a, L) => [-0.24 * a.hSpan, L.tailY + 0.04, L.zTail + (-0.25 + 0.072 + (1 - a.elevChord) * 0.832) * L.crh], axis: [0, 0, -1], pull: (s, d, L) => ({ elevChord: clamp(s.elevChord + d / (0.832 * L.crh), 0.15, 0.6) }), say: (a) => `Elevator ${nf(a.elevChord * 100)} % of the tailplane` },
    { id: 'rudC', ctl: 'rud', l: 'Rudder chord', at: (a, L) => [0, L.finBase + 0.6 * a.vHeight, L.finTE - L.cv + 0.42 * a.vHeight + (1 - a.rudChord) * 0.73 * L.cv], axis: [0, 0, -1], pull: (s, d, L) => ({ rudChord: clamp(s.rudChord + d / (0.73 * L.cv), 0.15, 0.6) }), say: (a) => `Rudder ${nf(a.rudChord * 100)} % of the fin` },
    { id: 'prop', l: 'Propeller diameter', at: (a, L) => [0, a.propDiam / 2, 0.1], axis: [0, 1, 0], pull: (s, d) => ({ propDiam: clamp(s.propDiam + 2 * d, 1.2, 2.6) }), say: (a) => `Propeller ${nf(a.propDiam, 2)} m` },
  ];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function wingY(a, L, e) { return L.wingY + e * a.span / 2 * Math.tan((a.dihedralDeg || 0) * D2R); }
  function tip(a, L, s) { return [s * a.span / 2, wingY(a, L, 1), a.xWing + 0.1]; }
  const hEls = HANDLES.map((h) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'grip'; b.dataset.h = h.id; b.setAttribute('aria-label', `${h.l}: drag, or use the arrow keys`); b.innerHTML = '<i></i><span></span>'; $('grips').appendChild(b); return b; });
  const v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
  function project(p, out) { out.set(p[0], p[1], p[2]).project(view.camera); return [(out.x + 1) / 2 * stageEl.clientWidth, (1 - out.y) / 2 * stageEl.clientHeight, out.z]; }
  function placeGrips() {
    const show = !runNow && !smokeOn && body.classList.contains('hangar') && view.craft; $('grips').hidden = !show; if (!show) return;
    const a = App.current, L = view.craft.Lo, seen = [];
    HANDLES.forEach((h, i) => {
      if (!!h.ctl !== ctlOn) { hEls[i].style.visibility = 'hidden'; return; }
      const p = h.at(a, L), s = project(p, v3), q = project([p[0] + h.axis[0] * 0.5, p[1] + h.axis[1] * 0.5, p[2] + h.axis[2] * 0.5], v4), dx = q[0] - s[0], dy = q[1] - s[1], len = Math.hypot(dx, dy), el = hEls[i];
      const held = drag && drag.el === el, clash = !held && seen.some((o) => Math.hypot(o[0] - s[0], o[1] - s[1]) < 40), vis = held || (s[2] < 1 && len > 4 && !clash);
      el.style.visibility = vis ? 'visible' : 'hidden'; if (vis) seen.push(s);      // hidden when it points straight at the eye or sits on another grip
      el.style.transform = `translate(${s[0].toFixed(1)}px,${s[1].toFixed(1)}px)`; el.firstChild.style.transform = `rotate(${Math.atan2(dy, dx).toFixed(3)}rad)`; el._ax = [dx / 0.5, dy / 0.5];
    });
  }
  hEls.forEach((el, i) => {
    const h = HANDLES[i];
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.focus({ preventScroll: true }); el.setPointerCapture(e.pointerId); drag = { h, el, x: e.clientX, y: e.clientY, from: Object.assign({}, App.current), L: view.craft.Lo, ax: el._ax.slice(), before: App.result }; body.classList.add('pulling'); el.classList.add('on'); say(el, h); });
    el.addEventListener('pointermove', (e) => { if (!drag || drag.el !== el) return; const [ax, ay] = drag.ax, d = ((e.clientX - drag.x) * ax + (e.clientY - drag.y) * ay) / (ax * ax + ay * ay); drag.moved = true; queue(() => { if (!drag) return; App.set(drag.h.pull(drag.from, d, drag.L), true); say(el, h); }); });
    const up = () => { if (!drag || drag.el !== el) return; const moved = drag.moved; drag = null; body.classList.remove('pulling'); el.classList.remove('on'); if (queued) { queued = null; } if (moved) { App.set({}, false); $('hint').textContent = effect(h); } };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('keydown', (e) => { const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (!k) return; e.preventDefault(); App.set(h.pull(App.current, k * (e.shiftKey ? 0.25 : 0.05), view.craft.Lo), false); say(el, h); });
    el.addEventListener('focus', () => say(el, h));
    el.addEventListener('pointerenter', () => say(el, h));
  });
  function say(el, h) { el.lastChild.textContent = h.say(App.current); }
  function effect(h) {
    return { span: 'A longer span cuts drag at low speed, but the wing gets heavier.', span2: 'A longer span cuts drag at low speed, but the wing gets heavier.', chord: 'More wing area lowers the stall speed and adds skin friction.', move: 'Moving the wing shifts the balance: watch for a red tag.', tail: 'A bigger tailplane steadies the nose and adds drag.', arm: 'A longer tail arm steadies the nose with less tail area.', fin: 'The fin keeps the nose pointing into the wind.', ailIn: 'Longer ailerons roll faster and leave less wing for the flaps.', ailC: 'A deeper aileron rolls faster.', elevC: 'A bigger elevator has more reach. Let go of the stick and it trails with the wind, so the aircraft is less steady.', rudC: 'A bigger rudder holds more crosswind.', prop: 'A bigger propeller pulls harder from a standstill, if the engine can turn it.' }[h.id];
  }

  // ------------------------------------------------------------------ smoke
  function stopSmoke() { if (!smokeOn) return; smokeOn = false; smoke.clear(); world.dim(false); body.classList.remove('smoking'); $('btn-smoke').setAttribute('aria-pressed', 'false'); view.setFlight(null); view.setOption('liftMode', 'off'); view.setPropRate(0); }
  function drawSmoke() {
    const a = +$('alpha').value * D2R, s = smoke.draw(App.current, App.result, a);
    view.setFlight({ theta: s.theta }); view.setOption('liftAlpha', a); view.setOption('liftMode', 'alpha');
    $('alpha-out').textContent = `${nf(+$('alpha').value, 1)}°`;
    const st = App.result.model.stall;
    $('smoke-read').innerHTML = s.stalled ? `<b class="bad">${nf(s.stalled * 100)} % of the wing has stalled.</b> It let go first ${nf(st.eta * 100)} % of the way out to the tip.` : `<b>Lift coefficient ${nf(s.CL, 2)}.</b> The wing starts to stall at ${nf(st.alpha / D2R, 1)}°.`;
  }
  $('btn-smoke').addEventListener('click', () => { if (runNow) return; stopControls(); if (smokeOn) { stopSmoke(); lookAt('iso'); return; } smokeOn = true; world.dim(true); body.classList.add('smoking'); $('btn-smoke').setAttribute('aria-pressed', 'true'); $('alpha').value = Math.min(8, App.result.model.stall.alpha / D2R - 2).toFixed(1); drawSmoke(); lookAt('smoke'); });
  $('alpha').addEventListener('input', () => queue(drawSmoke));

  // ------------------------------------------------------- control surfaces
  let ctlT = 0;
  function stopControls() { if (!ctlOn) return; ctlOn = false; body.classList.remove('sizing'); $('btn-ctl').setAttribute('aria-pressed', 'false'); drawTag(true); drawDials(); if (view.craft) Object.values(view.craft.movers).forEach((m) => m.userData.turn(0)); App.render(); }
  $('btn-ctl').addEventListener('click', () => { if (runNow) return; if (ctlOn) { stopControls(); lookAt('iso'); return; } stopSmoke(); ctlOn = true; ctlT = performance.now(); body.classList.add('sizing'); $('btn-ctl').setAttribute('aria-pressed', 'true'); drawTag(true); drawDials(); $('hint').textContent = 'The flaps end where the ailerons begin. A bigger surface does more and takes workshop hours.'; lookAt('ctl'); });
  /** Moves the surface in hand to its stops and back; on opening each one shows itself once. */
  function wave(now) {
    const c = view.craft, a = App.current, q = PAINT[store.get('ww-paint', 0)] || PAINT[0], dialK = document.activeElement && document.activeElement.matches('#dials input:active') ? document.activeElement.dataset.k : '';
    const hand = drag ? drag.h.ctl : { ailMax: 'ail', elevMax: 'elev', rudMax: 'rud' }[dialK], t = (now - ctlT) / 1000, show = ['ail', 'elev', 'rud'][Math.floor(t / 1.8)], s = (k) => (hand === k ? (calm ? 1 : Math.sin(now / 420)) : !hand && !calm && show === k ? Math.sin((t % 1.8) / 1.8 * 2 * Math.PI) : 0) * D2R;
    const m = c.movers, d = { ailR: s('ail') * a.ailMax, ailL: -s('ail') * a.ailMax, elevL: -s('elev') * a.elevMax, elevR: -s('elev') * a.elevMax, rud: s('rud') * a.rudMax }; Object.keys(d).forEach((k) => { const c = m[k].material; if (c.vertexColors) { c.vertexColors = false; c.needsUpdate = true; } c.color.set(q[1]); m[k].userData.turn(d[k]); });      // one colour all over, also where the tip is painted
  }

  // ----------------------------------------------------------------- camera
  const eye = createFraming(view, world, stageEl, calm);
  const LOOKS = { iso: [-0.62, 0.34, -0.98], top: [-0.001, 1, 0.02], side: [-1, 0.1, 0.02], front: [0.03, 0.14, -1], home: [-0.5, 0.2, -1], smoke: [-0.62, 0.34, 0.95], ctl: [-0.5, 0.62, 0.95] };
  /** Standing room outside the open door is only used by narrow windows, which need the distance. */
  const door = () => stageEl.clientWidth < 1.15 * stageEl.clientHeight;
  function lookAt(name, cut) { eye.frame({ from: LOOKS[name], pad: body.classList.contains('hangar') && !lab ? 44 : 26, door: door() }, cut); }
  document.querySelectorAll('[data-look]').forEach((b) => b.addEventListener('click', () => lookAt(b.dataset.look)));
  function offset() { if (runNow) eye.centre(); else eye.again(true); }
  new ResizeObserver(offset).observe(stageEl);

  // --------------------------------------------------------------- test runs
  const ease = (t) => t * t * (3 - 2 * t);
  /** Height above the runway x metres after brake release, from the take-off analysis. */
  function climbPath(t) {
    if (!Number.isFinite(t.total)) return () => 0;   // airborne, but without the power to climb away
    const x0 = t.groundRoll, x1 = x0 + t.transition, g = Math.tan(Math.atan(t.climbGradient)), hT = Math.max(0, 15.24 - t.climb * g);
    return (x) => (x <= x0 ? 0 : x < x1 ? hT * ((x - x0) / t.transition) ** 2 : hT + (x - x1) * g);
  }
  function startRun() {
    if (runNow || !App.result) return; if (ctlOn) { stopControls(); lookAt('iso'); return; } stopSmoke(); closeBoard();
    const r = App.result, a = App.current, spec = job ? job.run : { kind: 'field', scene: 'farm', strip: J.freeStrip(r.field.takeoff) };
    const v = job ? J.judge(job, a, r, begin) : null, gy = view.craft.Lo.groundY;
    view.setOption('markers', false); view.setOption('ghost', false); view.controls.enabled = false;
    runNow = { spec, r, a: Object.assign({}, a), v, t0: performance.now(), done: false, phase: 0 }; body.classList.add('running'); $('result').hidden = true; $('run-skip').hidden = false; $('fade').classList.add('on');
    setTimeout(() => {
      if (!runNow) return;
      if (spec.kind === 'field') { const g = world.field(spec.scene, spec.strip, gy); const z = a.xWing + 0.5; g.position.z = z; g.userData.gate.visible = !job || job.id !== 'bush'; fieldPlan(runNow); }
      else skyPlan(runNow);
      shownWorld = 'run'; view.setPropRate(0.9); offset(); runNow.t0 = performance.now(); runNow.live = true; $('fade').classList.remove('on');
    }, calm ? 0 : 380);
  }
  function fieldPlan(R) {
    const t = R.r.field.takeoff, l = R.r.field.landing, strip = R.spec.strip, h = climbPath(t), bush = job && job.id === 'bush';
    const n = clamp(t.vLof * t.rollTime / t.groundRoll - 1, 0.35, 2), T = t.rollTime, over = h(strip) - 15.24, clear = over >= -0.05;
    const xEnd = bush ? t.total + 40 : clear ? strip + 190 : strip - 6, vAir = t.vLof * 1.06, short = !bush && xEnd < t.groundRoll, T2 = (xEnd - t.groundRoll) / vAir;
    // clock: real time, sped up for long rolls so that no run lasts longer than about 14 s
    const total = short ? T * Math.pow(xEnd / t.groundRoll, n / (n + 1)) : T + T2, rate = Math.max(1, total / 11);
    R.dur = total / rate; R.kindNote = rate > 1.05 ? `Shown ${nf(rate, 1)} times faster than real life` : 'Shown in real time';
    R.track = { max: strip * 1.08, marks: bush ? [] : [[strip, 'trees']] };
    R.step = (sec) => {
      const s = Math.min(sec * rate, total); let x, v;
      if (s < T) { const q = s / T; v = t.vLof * Math.pow(q, 1 / n) ; x = t.groundRoll * Math.pow(q, 1 + 1 / n); v = Math.min(v, t.vLof); } else { x = t.groundRoll + (s - T) * vAir; v = vAir; }
      const y = h(x), slope = (h(x + 1) - h(x - 1)) / 2, rot = clamp((s - T + 1) / 1, 0, 1);
      return { fwd: x, up: y, theta: rot * 0.1 + Math.atan(slope) * 0.8, big: x <= strip * 1.5 ? x : x, unit: 'm', kmh: v * KMH, bar: x, air: s >= T };
    };
    if (bush) {   // then the landing, on the same gravel
      const T3 = 2 * l.groundRoll / l.vTD, first = R.dur, step1 = R.step; R.dur = first + 1.2 + T3 + 0.6;
      R.track.max = Math.max(t.groundRoll, l.groundRoll) * 1.25; R.track.marks = [[t.groundRoll, 'airborne']];
      R.step = (sec) => { if (sec < first) { const q = step1(sec); q.bar = Math.min(q.fwd, t.groundRoll); q.big = q.bar; q.say = 'Take-off roll'; return q; }
        const s = Math.min(sec - first, 1.2 + T3), air = s < 1.2, q = air ? 0 : (s - 1.2) / T3, x = air ? (s - 1.2) * l.vTD : l.groundRoll * (2 * q - q * q);
        return { fwd: x + 45, up: air ? (1.2 - s) * 2.6 : 0, theta: air ? 0.09 : 0.09 * Math.max(0, 1 - q * 4), big: Math.max(0, x), unit: 'm', kmh: (air ? 1 : 1 - q) * l.vTD * KMH, bar: Math.max(0, x), say: 'Landing roll', cut: true }; };
    }
    R.low = !bush && !clear; R.end = () => ({ ok: clear, over });
  }
  function skyPlan(R) {
    const s = R.spec, r = R.r; world.sky(s.scene); view.setPropRate(0.9); view.camera.near = 1; view.camera.far = 30000;
    if (s.kind === 'climb') {
      const top = Math.min(r.ceil.service, 12000) / FT, from = s.from; R.dur = 9; R.kindNote = 'The climb, shortened to nine seconds';
      R.track = { max: Math.max(top, job.score.medals[2]) * 1.04, min: from, marks: [[s.peak, 'Mount Elbert'], ...job.score.medals.map((m, i) => [m, '', i + 1])] };
      R.step = (sec) => { const q = Math.min(1, sec / R.dur), e = 1 - Math.pow(1 - q, 1.8), h = from + (top - from) * e; return { up: 0, fwd: 0, theta: 0.16 * (1 - 0.6 * q), sink: (h - from) * 0.16, big: h, unit: 'ft', kmh: r.envSL.vy * KMH, bar: h, drift: 60, say: 'Height' }; };
    } else {
      const goal = s.goal / 1000, dist = r.range.rangeCruise / 1000, green = job.id === 'green', end = green ? Math.min(goal, dist) : dist, mi = green ? 1.609344 : 1; R.dur = 10;
      R.kindNote = `${nf(end / (r.model.ac.cruiseTAS * KMH), 1)} hours of flying in ten seconds`;
      R.track = { max: (green ? goal : Math.max(dist, goal)) * 1.04 / mi, marks: [[goal / mi, s.label]] };
      R.step = (sec) => { const q = Math.min(1, sec / R.dur), x = end * q; return { up: 0, fwd: 0, theta: 0.01 + 0.006 * Math.sin(sec * 1.3), phi: 0.02 * Math.sin(sec * 0.8), big: x / mi, unit: green ? 'mi' : 'km', kmh: r.model.ac.cruiseTAS * KMH, bar: x / mi, drift: 170, night: s.scene === 'ocean' ? Math.pow(Math.sin(Math.PI * Math.min(1, q * 1.05)), 2) : null, say: 'Distance' }; };
    }
    R.end = () => ({ ok: true });
  }
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3();
  function runFrame(now) {
    const R = runNow; if (!R || !R.live) return;
    const sec = (now - R.t0) / 1000 * (window.__wwRunSpeed || 1), q = R.step(Math.min(sec, R.dur)), S = Math.max(R.a.span, 9) * (view.camera.aspect < 1 ? 1.75 : 1);
    view.setFlight(q);
    const p = view.rig.position, u = Math.min(1, sec / R.dur), sky = R.spec.kind !== 'field';
    if (sky) {
      const an = -0.75 + 0.9 * ease(u); camPos.set(p.x - Math.cos(an) * S * 1.25, p.y + S * 0.32, p.z + Math.sin(an) * S * 1.25); camTgt.copy(p);
      const g = shownSky(); g.below.position.y = -(R.spec.kind === 'climb' ? 430 + q.sink : 900); g.clouds.forEach((c) => { c.position.z += q.drift * R.dt; if (R.spec.kind === 'climb') c.position.y -= 16 * R.dt * (1 - u); if (c.position.z > 420) c.position.z -= 1900; if (c.position.y < -330) c.position.y += 420; }); g.tex.offset.y += R.dt * 0.016; if (q.night != null) world.night(q.night);
    } else {
      const side = Math.min(1, u * 1.5), gy = view.craft.Lo.groundY;
      camPos.set(p.x - S * (1.0 - 0.35 * side), Math.max(gy + 1.3, p.y + S * (0.16 + 0.1 * side)), p.z + S * (0.55 + 1.15 * side)); camTgt.set(p.x - (view.camera.aspect < 1 ? 1 : 0), p.y + 0.3, p.z - S * (view.camera.aspect < 1 ? 0.12 : 0.5) * side);
      if (R.low) { const k = ease(clamp((u - 0.72) / 0.28, 0, 1)), to = v3.set(p.x - S * 1.9, p.y + 1.5, p.z + S * 1.5); camPos.lerp(to, k); }   // swing out to show how low it is
    }
    view.camera.position.copy(camPos);
    view.camera.fov = 42; view.camera.updateProjectionMatrix(); view.camera.lookAt(camTgt); world.follow(p);
    const lo = R.track.min || 0, f = (x) => clamp((x - lo) / (R.track.max - lo), 0, 1) * 100;
    $('run-say').textContent = q.say || (q.air ? 'Airborne' : 'Take-off roll'); $('run-big').innerHTML = `${nf(q.big)}<small> ${q.unit}</small>`; $('run-kmh').textContent = `${nf(q.kmh)} km/h`; $('run-fill').style.width = f(q.bar) + '%';
    if (!R.drawn) { R.drawn = true; $('run-note').textContent = R.kindNote; $('run-marks').innerHTML = R.track.marks.map(([x, l, m]) => `<b class="${m ? 'tick m' + m : ''}" style="left:${f(x)}%">${l ? `<span>${l}</span>` : ''}</b>`).join(''); }
    if (sec >= R.dur && !R.done) { R.done = true; finish(R); }
  }
  const shownSky = () => world.sky(runNow.spec.scene).userData;
  function finish(R) {
    const e = R.end(), v = R.v; let head, text, medal = 0;
    if (!job) { head = e.ok ? 'Over the trees' : 'Too low at the trees'; const t = R.r.field.takeoff; text = `Airborne after ${nf(t.groundRoll)} m, ` + (Number.isFinite(t.total) ? `and 50 ft up after ${nf(t.total)} m.` : 'but the engine is too weak to climb from there.'); }
    else {
      medal = v.medal; const s = job.score, val = `${nf(v.value, s.d)} ${s.unit}`.trim(), miss = v.needs.find((n) => !n.ok), nx = s.medals[medal], gap = medal < 3 && Number.isFinite(v.value) ? Math.abs(nx - v.value) : 0;
      head = medal ? `${J.MEDALS[medal]} medal` : job.id === 'farm' && !e.ok ? 'Not over the trees' : 'No medal yet';
      text = miss ? `${s.label}: ${val}. But the ${miss.label.toLowerCase()} must be ${miss.max ? 'at most' : 'at least'} ${nf(miss.limit, miss.d)} ${miss.unit}, and yours is ${nf(miss.value, miss.d)}.`
        : `${s.label}: ${val}.` + (medal < 3 && gap ? ` ${J.MEDALS[medal + 1]} is ${nf(Math.max(gap, s.d ? 0.1 : 1), s.d)} ${s.unit} away.`.replace('  ', ' ') : ` Done in ${nf(Math.ceil(v.spent))} of ${job.budget} workshop hours.`);
      const old = won[job.id], better = medal && (!old || medal > old.medal || (medal === old.medal && (s.better > 0 ? v.value > old.value : v.value < old.value)));
      if (better) { const d = {}; Object.keys(R.a).forEach((k) => { if (R.a[k] !== begin[k]) d[k] = R.a[k]; }); won[job.id] = { medal, value: v.value, design: d }; store.set('ww-jobs', won); }
    }
    $('res-coin').className = 'coin big c' + medal; $('res-coin').hidden = !medal; $('res-head').textContent = head; $('res-text').textContent = text; $('res-note').textContent = job ? job.note : '';
    const left = J.JOBS.filter((j) => !won[j.id]), nextJob = job && medal ? (left[0] || null) : null; $('res-next').hidden = !nextJob; if (nextJob) { $('res-next').textContent = `Next job: ${nextJob.title}`; $('res-next').dataset.job = nextJob.id; }
    $('result').hidden = false; $('run-skip').hidden = true; $('res-back').focus({ preventScroll: true });
  }
  function endRun() { if (!runNow) return; runNow = null; $('fade').classList.add('on'); setTimeout(() => { $('fade').classList.remove('on'); body.classList.remove('running'); $('result').hidden = true; view.setFlight(null); view.controls.enabled = true; shownWorld = ''; enter(); lookAt('iso', true); refresh(); }, calm ? 0 : 300); }
  $('run').addEventListener('click', startRun); $('res-back').addEventListener('click', endRun); $('run-skip').addEventListener('click', () => { if (runNow && !runNow.done && runNow.live) runNow.t0 = -1e9; });
  $('res-next').addEventListener('click', () => { const id = $('res-next').dataset.job; endRun(); setTimeout(() => openJob(id), calm ? 10 : 320); });

  // ------------------------------------------------------------------- rest
  const PAINT = [['Signal orange', 0xff7a3d, 0x2b3440], ['Primer green', 0xa8b43c, 0x33431f], ['Barn red', 0xc3301f, 0x4a1a14], ['Lake blue', 0x2f7fb8, 0x173a5a], ['Yellow and black', 0xf0be1d, 0x22221f]];
  $('paints').innerHTML = PAINT.map(([n, c], i) => `<button type="button" data-paint="${i}" aria-label="${n}" title="${n}" style="--c:#${c.toString(16).padStart(6, '0')}"></button>`).join('');
  function setPaint(i) { const q = PAINT[i] || PAINT[0]; store.set('ww-paint', i); view.setOption('paint2', q[2]); view.setOption('paint', q[1]); view.setOption('liftMode', smokeOn ? 'alpha' : 'off'); document.querySelectorAll('[data-paint]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.paint === String(i))); }
  $('paints').addEventListener('click', (e) => { const b = e.target.closest('[data-paint]'); if (b) setPaint(+b.dataset.paint); });
  $('h-undo').addEventListener('click', () => $('btn-undo').click()); $('h-reset').addEventListener('click', () => { App.load(App.presetKey, begin); });
  new MutationObserver(() => { $('h-undo').disabled = $('btn-undo').disabled; }).observe($('btn-undo'), { attributes: true });

  function refresh() { drawTag(false); syncDials(); if (smokeOn) drawSmoke(); }
  document.addEventListener('ww:render', () => {
    if (!body.classList.contains('hangar')) return;
    if (!job) begin = App.baseline;
    refresh();
    aids();
  });
  document.addEventListener('ww:station', () => { if (body.classList.contains('hangar') && begin && App.result) aids(); });
  /** Balance markers and the outline of the aircraft before the changes; neither belongs to the bare fuselage in the test lab. */
  function aids() {
    // the balance markers matter when the balance is wrong or being changed
    const w = App.result.model.wb, off = !(w.to.ok && w.landing.ok && w.zfm.ok) || App.result.model.stab.SM < 0.05, body3 = !!window.WWLab && WWLab.station === 'body', m = !runNow && !body3 && (off || !!(drag && ['move', 'tail', 'arm'].includes(drag.h.id)));
    const mod = Object.keys(begin).some((k) => begin[k] !== App.current[k]) && !runNow && !body3; if (mod !== ghostOn) { ghostOn = mod; view.setOption('ghost', mod); }
    if (m !== marksOn) { marksOn = m; view.setOption('markers', m); body.classList.toggle('marks', m); }
  }
  let marksOn = null, ghostOn = null;

  function enter() {
    body.classList.remove('bench'); body.classList.add('hangar'); room(); view.setPropRate(0);
    view.setOption('ghost', false); view.setOption('liftMode', 'off'); marksOn = ghostOn = null; $('btn-fly').classList.add('go');
  }
  /** The aircraft parked in the hangar, with the camera's limits. */
  function room() {
    view.setStage(false); view.controls.minDistance = 4; view.controls.enablePan = false;
    if (shownWorld !== 'hangar') { world.hangar(view.craft.Lo.groundY); shownWorld = 'hangar'; }
  }
  let benchDrawn = false;
  /** The engineering bench: the same aircraft in the same hangar, in a pane between the numbers. */
  function bench() {
    stopSmoke(); stopControls(); closeBoard(); body.classList.remove('hangar', 'marks'); body.classList.add('bench'); room(); view.setPropRate(0);
    view.setOption('markers', $('opt-markers').checked); view.setOption('ghost', $('opt-ghost').checked); const on = document.querySelector('[data-lift].on'); view.setOption('liftMode', on ? on.dataset.lift : 'cruise');
    App.render(); if (!benchDrawn) { benchDrawn = true; App.drawValidation(); } scrollTo(0, 0); view.setView('iso', true);
  }
  let look = 'iso'; view.setView = (name, cut) => { look = LOOKS[name] ? name : 'iso'; const air = shownWorld === 'air'; eye.frame({ from: LOOKS[look], pad: 30, door: door(), open: air, moved: air ? carried : null }, cut); };
  // a stability mode plays in the air, where it belongs: the land lies far below, clouds drift past, and the camera keeps the whole motion in the picture
  let motion = null, posed = null, flown = 0; const pose = view.setPose, turn = new THREE.Matrix4(), tilt = new THREE.Euler(0, 0, 0, 'YXZ');
  /** The outline of the aircraft at every moment of the motion. */
  const carried = (pts) => (motion ? motion.poses : [{}]).flatMap((q) => { turn.makeRotationFromEuler(tilt.set(q.theta || 0, -(q.psi || 0), -(q.phi || 0))); return pts.map((p) => { const v = p.clone().sub(view.cg).applyMatrix4(turn).add(view.cg); v.x += q.right || 0; v.y += q.up || 0; v.z -= q.fwd || 0; return v; }); });
  view.setMotion = (m) => { motion = m; if (shownWorld === 'air') eye.again(); };
  view.setPose = (p) => {
    const to = p ? 'air' : 'hangar', moved = body.classList.contains('bench') && shownWorld !== to; pose(p); posed = p;
    if (moved) { shownWorld = to; if (p) { world.sky('country'); flown = p.t; } else { motion = null; world.hangar(view.craft.Lo.groundY); view.setPropRate(0); view.setView(look, true); } }
  };
  /** The air of the time that has passed in the motion, at most two and a half times as fast as in life; a still picture stands still. */
  function drift(dt) { const s = Math.max(0, posed.t - flown), way = Math.min(s, 2.5 * dt) * motion.V; flown = posed.t; view.setPropRate(s ? 0.9 : 1e-9); world.flow(-Math.sin(posed.psi) * way, Math.cos(posed.psi) * way); world.follow(view.rig.position); }
  // the test lab (lab.js) is drawn over the hangar and shares its camera and light
  const tellLab = (on) => { lab = on; body.classList.toggle('in-lab', on); document.dispatchEvent(new CustomEvent('ww:lab', { detail: on })); };
  function mode(m) { if (runNow) return; closeHome(); bare(false); stopControls(); const anim = $('mode-sel'); if (anim.value) { anim.value = ''; anim.dispatchEvent(new Event('change')); } if (lab) tellLab(false); document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === m)); store.set('ww-mode', m); if (m === 'bench') bench(); else { enter(); setPaint(store.get('ww-paint', 0)); App.render(); drawTag(true); drawDials(); lookAt('iso', true); if (m === 'lab') { stopSmoke(); tellLab(true); } } }
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => mode(b.dataset.mode)));

  let last = 0, gy = 0, framed = App.presetKey;
  view.onFrame((now) => {
    if (runNow) { runNow.dt = Math.min(0.05, (now - last) / 1000); runFrame(now); }
    else if (shownWorld === 'air') { drift(Math.min(0.1, (now - last) / 1000)); eye.tick(now, true, true); }
    else {
      if (App.presetKey !== framed) { framed = App.presetKey; eye.again(); }
      eye.tick(now, door()); if (homeOn) eye.drift(now); const f = view.craft && view.craft.Lo.groundY;
      if (f !== gy && shownWorld === 'hangar') { gy = f; world.hangar(f); } world.follow(view.rig.position); if (ctlOn) wave(now); if (body.classList.contains('hangar')) placeGrips();
    }
    if (smokeOn && !calm) smoke.tick(now); last = now;
  });

  // open where the visitor left off: a shared design opens as it was sent, a new visitor sees the job board
  const jid = store.get('ww-job', null), known = J.JOBS.find((j) => j.id === jid);
  begin = App.baseline;
  if (App.fromLink) { if (known && App.presetKey === known.preset && J.hours(J.startOf(known, P), App.baseline) < 1e-6) { job = known; begin = J.startOf(known, P); } }
  else { job = known || J.JOBS[0]; begin = J.startOf(job, P); const w = won[job.id]; App.load(job.preset, begin, w ? Object.assign({}, begin, w.design) : begin); }
  window.WWHangar = { openJob, openFree, startRun, endRun, mode, view, world, lookAt, eye, door, get verdict() { return verdict; }, get running() { return runNow; } };
  // ?view=hangar, lab or bench opens that section; the simulator links here that way
  const asked = new URLSearchParams(location.search).get('view'), views = ['hangar', 'lab', 'bench']; if (views.includes(asked)) { once.set(); history.replaceState(null, '', location.pathname + location.hash); }
  mode(views.includes(asked) ? asked : store.get('ww-mode', 'hangar') === 'bench' ? 'bench' : 'hangar');
  body.classList.toggle('folded', !!store.get('ww-fold', false)); if (body.classList.contains('folded')) fold(true);
  body.classList.add('ready');
  if (!once.get() && !App.fromLink) openHome();
  document.dispatchEvent(new CustomEvent('ww:hangar'));
  requestAnimationFrame(() => requestAnimationFrame(() => body.classList.add('loaded')));
}

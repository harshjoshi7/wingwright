/* Wingwright UI: inputs, 3D view, HUD, datasheet and charts. */
import { createScene } from './scene3d.js?v=20261230a';

(function () {
  'use strict';
  const W = window.WW, PRESETS = window.WW_PRESETS, C = window.WWChart;
  const plain = (t) => t.replace(/_/g, ''); // for places that cannot show a subscript
  const KT = 0.514444, FT = 0.3048, FPM = 196.850394; const LB = 0.45359237;

  // ----------------------------------------------------------- input schema
  // scale: displayed value = internal / scale
  const GROUPS = [
    { title: 'Wing', open: true, fields: [
      { k: 'span', label: 'Span', unit: 'm', min: 5, max: 25, step: 0.1 },
      { k: 'area', label: 'Area', unit: 'm²', min: 5, max: 40, step: 0.1 },
      { k: 'taper', label: 'Taper ratio (tip/root)', unit: '', min: 0.2, max: 1, step: 0.01 },
      { k: 'washoutDeg', label: 'Tip twist (− = washout)', unit: '°', min: -8, max: 3, step: 0.5 },
      { k: 'naca', label: 'Section (NACA 4-digit)', unit: '', text: true },
      { k: 'a0', label: 'Section lift slope a₀', unit: '/rad', min: 4.5, max: 6.6, step: 0.01 },
      { k: 'clmax', label: 'Section c_l,max', unit: '', min: 0.8, max: 2.2, step: 0.01 },
      { k: 'flapDCLmax', label: 'Flap ΔC_L,max', unit: '', min: 0, max: 1.2, step: 0.05 },
      { k: 'incidenceDeg', label: 'Root incidence', unit: '°', min: -3, max: 6, step: 0.1 },
      { k: 'xWing', label: 'Quarter-chord station', unit: 'm', min: 0.5, max: 8, step: 0.01 },
      { k: 'wingWeight', label: 'Estimate wing weight change', unit: '', bool: true },
    ] },
    { title: 'Fuselage & tail', open: false, fields: [
      { k: 'fusLength', label: 'Fuselage length', unit: 'm', min: 4, max: 18, step: 0.05 },
      { k: 'fusWidth', label: 'Fuselage max width', unit: 'm', min: 0.5, max: 2.5, step: 0.01 },
      { k: 'hArea', label: 'Tailplane area', unit: 'm²', min: 0.4, max: 8, step: 0.05 },
      { k: 'hSpan', label: 'Tailplane span', unit: 'm', min: 1, max: 8, step: 0.05 },
      { k: 'hArm', label: 'Tail arm (a.c. to a.c.)', unit: 'm', min: 1.5, max: 10, step: 0.05 },
      { k: 'hTc', label: 'Tailplane t/c', unit: '', min: 0.04, max: 0.2, step: 0.005 },
      { k: 'vArea', label: 'Fin area', unit: 'm²', min: 0.3, max: 5, step: 0.05 },
      { k: 'vHeight', label: 'Fin height', unit: 'm', min: 0.5, max: 4, step: 0.05 },
      { k: 'vTc', label: 'Fin t/c', unit: '', min: 0.04, max: 0.2, step: 0.005 },
    ] },
    { title: 'Extra drag', open: false, help: 'Drag areas D/q not covered by the skin-friction buildup. Set landing gear to 0 for a retractable conversion.', fields: [
      { k: 'gearDA', label: 'Landing gear D/q', unit: 'm²', min: 0, max: 0.4, step: 0.005 },
      { k: 'otherDA', label: 'Struts, cooling, other D/q', unit: 'm²', min: 0, max: 0.5, step: 0.005 },
    ] },
    { title: 'Mass & balance', open: true, fields: [
      { k: 'massEmpty', label: 'Empty mass (unusable fuel, oil)', unit: 'kg', min: 150, max: 3000, step: 0.1 },
      { k: 'xEmpty', label: 'Empty-mass CG station', unit: 'm', min: 0.5, max: 8, step: 0.001 },
      { k: 'massFront', label: 'Front seats', unit: 'kg', min: 0, max: 400, step: 0.1, alt: (v) => (v / LB).toFixed(0) + ' lb' },
      { k: 'massRear', label: 'Rear seats', unit: 'kg', min: 0, max: 600, step: 0.1, alt: (v) => (v / LB).toFixed(0) + ' lb' },
      { k: 'massBag', label: 'Baggage', unit: 'kg', min: 0, max: 200, step: 0.1, alt: (v) => (v / LB).toFixed(0) + ' lb' },
      { k: 'massFuel', label: 'Usable fuel on board', unit: 'kg', min: 0, max: 800, step: 1, alt: (v) => (v / 0.72 / 3.785).toFixed(0) + ' US gal' },
      { k: 'fuelCap', label: 'Usable tank capacity', unit: 'kg', min: 0, max: 800, step: 1, alt: (v) => (v / 0.72 / 3.785).toFixed(0) + ' US gal' },
      { k: 'massReserve', label: 'Reserve fuel (not burned)', unit: 'kg', min: 0, max: 200, step: 1 },
    ] },
    { title: 'Loading stations', open: false, help: 'Distance of each load\'s centre of gravity aft of the nose.', fields: [
      { k: 'xFront', label: 'Front seats', unit: 'm', min: 0.5, max: 8, step: 0.001 },
      { k: 'xRear', label: 'Rear seats', unit: 'm', min: 0.5, max: 8, step: 0.001 },
      { k: 'xBag', label: 'Baggage', unit: 'm', min: 0.5, max: 8, step: 0.001 },
      { k: 'xFuel', label: 'Fuel tanks', unit: 'm', min: 0.5, max: 8, step: 0.001 },
    ] },
    { title: 'Mass and CG limits', open: false, help: 'CG limits are % of the wing mean aerodynamic chord, so they move with the wing. Forward limit: constant up to the break mass, then a straight line to the value at maximum take-off mass.', fields: [
      { k: 'mtow', label: 'Maximum take-off mass', unit: 'kg', min: 150, max: 4000, step: 0.1, alt: (v) => (v / LB).toFixed(0) + ' lb' },
      { k: 'cgFwdLight', label: 'Forward CG limit, light', unit: '% MAC', min: 0, max: 50, step: 0.01 },
      { k: 'massFwdBreak', label: 'Forward limit break mass', unit: 'kg', min: 100, max: 4000, step: 0.1 },
      { k: 'cgFwdMtow', label: 'Forward CG limit at max mass', unit: '% MAC', min: 0, max: 50, step: 0.01 },
      { k: 'cgAft', label: 'Aft CG limit', unit: '% MAC', min: 0, max: 60, step: 0.01 },
    ] },
    { title: 'Powerplant', open: true, fields: [
      { k: 'powerSL', label: 'Rated power (sea level)', unit: 'kW', min: 20, max: 600, step: 1, scale: 1000 },
      { k: 'propDiam', label: 'Propeller diameter', unit: 'm', min: 0.8, max: 3, step: 0.01 },
      { k: 'propPitch', label: 'Propeller pitch (at 75 % radius)', unit: 'm', min: 0.5, max: 3, step: 0.01, alt: (v) => (v / 0.0254).toFixed(0) + ' in' },
      { k: 'propRpm', label: 'Rated engine speed', unit: 'rpm', min: 1500, max: 3500, step: 10 },
      { k: 'bsfc', label: 'Specific fuel consumption', unit: 'g/kWh', min: 180, max: 400, step: 1 },
    ] },
    { title: 'Cruise condition', open: true, fields: [
      { k: 'altitude', label: 'Pressure altitude (ISA)', unit: 'm', min: 0, max: 8000, step: 50, alt: (v) => Math.round(v / FT).toLocaleString() + ' ft' },
      { k: 'cruiseTAS', label: 'True airspeed', unit: 'm/s', min: 15, max: 150, step: 0.5, alt: (v) => (v / KT).toFixed(0) + ' kt' },
    ] },
    { title: 'Trim and dynamics', open: false, help: 'Inputs used only by trim and dynamic stability. Radii of gyration are Roskam\'s non-dimensional values (default: from published Cessna 172 inertias).', fields: [
      { k: 'dihedralDeg', label: 'Wing dihedral', unit: '°', min: -5, max: 12, step: 0.1 },
      { k: 'tailIncDeg', label: 'Tailplane incidence', unit: '°', min: -8, max: 4, step: 0.1 },
      { k: 'rgx', label: 'Radius of gyration R_x (roll)', unit: '', min: 0.1, max: 0.5, step: 0.001 },
      { k: 'rgy', label: 'Radius of gyration R_y (pitch)', unit: '', min: 0.1, max: 0.6, step: 0.001 },
      { k: 'rgz', label: 'Radius of gyration R_z (yaw)', unit: '', min: 0.1, max: 0.6, step: 0.001 },
    ] },
    { title: 'Control surfaces', open: false, help: 'Sizes of the ailerons, elevator and rudder and how far they move. The flaps end where the ailerons begin. Beyond about 20° a real surface loses grip, which this linear model leaves out.', fields: [
      { k: 'ailChord', label: 'Aileron chord / wing chord', unit: '', min: 0.1, max: 0.4, step: 0.01 },
      { k: 'ailIn', label: 'Aileron inner end / half span', unit: '', min: 0.2, max: 0.85, step: 0.01 },
      { k: 'ailMax', label: 'Aileron travel', unit: '°', min: 5, max: 30, step: 1 },
      { k: 'elevChord', label: 'Elevator chord / tailplane chord', unit: '', min: 0.15, max: 0.6, step: 0.01 },
      { k: 'elevMax', label: 'Elevator travel, up', unit: '°', min: 10, max: 35, step: 1 },
      { k: 'rudChord', label: 'Rudder chord / fin chord', unit: '', min: 0.15, max: 0.6, step: 0.01 },
      { k: 'rudMax', label: 'Rudder travel', unit: '°', min: 8, max: 35, step: 1 },
    ] },
    { title: 'Airfield', open: false, help: 'Short-field take-off and landing at maximum mass, ISA day, paved dry runway, no wind.', fields: [
      { k: 'fieldElev', label: 'Field pressure altitude (ISA)', unit: 'm', min: 0, max: 4500, step: 10, alt: (v) => Math.round(v / FT).toLocaleString() + ' ft' },
    ] },
  ];
  const FIELDS = GROUPS.flatMap((g) => g.fields);
  // set in the test lab (lab.js); saved, shared and undone like the inputs above
  const LAB_FIELDS = [
    { k: 'foil', label: 'Wing section from the test lab', text: true, ok: (v) => v === '' || !!W.parseFoil(v), show: (v) => (v ? W.parseFoil(v).name : 'none') },
    { k: 'stMat', label: 'Wing structure: material', text: true, ok: (v) => Object.keys(window.WWStructure.MATERIALS).includes(v), show: (v) => window.WWStructure.MATERIALS[v].name },
    { k: 'stSkin', label: 'Wing structure: skin thickness', unit: 'mm', min: 0.3, max: 6 }, { k: 'stWeb', label: 'Wing structure: spar web thickness', unit: 'mm', min: 0.3, max: 8 },
    { k: 'stCap', label: 'Wing structure: front spar cap area', unit: 'mm²', min: 20, max: 8000 }, { k: 'stStr', label: 'Wing structure: stringers a side', unit: '', min: 0, max: 12 },
    { k: 'stStrA', label: 'Wing structure: stringer area', unit: 'mm²', min: 0, max: 400 }, { k: 'stRib', label: 'Wing structure: rib spacing', unit: 'm', min: 0.1, max: 2 },
    { k: 'stSpars', label: 'Wing structure: spars', unit: '', min: 1, max: 5 }, { k: 'stRibs', label: 'Wing structure: ribs a side (0: from their spacing)', unit: '', min: 0, max: 40 },
    { k: 'stFront', label: 'Wing structure: front spar', unit: '% chord', min: 10, max: 45, scale: 0.01 }, { k: 'stRear', label: 'Wing structure: rear spar', unit: '% chord', min: 50, max: 80, scale: 0.01 },
    { k: 'stStrut', label: 'Wing structure: strut area', unit: 'mm²', min: 50, max: 6000 }, { k: 'stK', label: 'Wing structure: mass over the original', unit: '', min: 0.2, max: 8 },
    { k: 'bdMat', label: 'Fuselage: material', text: true, ok: (v) => Object.keys(window.WWStructure.MATERIALS).includes(v), show: (v) => window.WWStructure.MATERIALS[v].name },
    { k: 'bdSkin', label: 'Fuselage: skin thickness', unit: 'mm', min: 0.3, max: 6 }, { k: 'bdStr', label: 'Fuselage: stringers', unit: '', min: 0, max: 48 },
    { k: 'bdStrA', label: 'Fuselage: stringer area', unit: 'mm²', min: 0, max: 400 }, { k: 'bdFrames', label: 'Fuselage: frames', unit: '', min: 5, max: 60 },
    { k: 'bdFrame', label: 'Fuselage: frame depth', unit: 'mm', min: 10, max: 300 }, { k: 'bdCap', label: 'Fuselage: cap area of the strong frames', unit: 'mm²', min: 10, max: 5000 },
    { k: 'bdGear', label: 'Landing gear: travel', unit: 'm', min: 0.05, max: 1 }, { k: 'bdPress', label: 'Cabin pressure above the outside air', unit: 'kPa', min: 0, max: 100 },
    { k: 'bdMass', label: 'Fuselage: mass over the original', unit: 'kg', min: -300, max: 3000 },
  ];

  // ------------------------------------------------------------------ state
  const firstKey = Object.keys(PRESETS)[0];
  let presetKey = firstKey;
  let baseline = clone(PRESETS[firstKey]);
  let current = clone(baseline);
  let baseResult = null;
  const inputs = {};

  function clone(o) { const c = { ...o }; delete c.name; delete c.note; return c; }
  function fmtNum(v, d) { return Number.isFinite(v) ? v.toFixed(d) : '—'; }
  function display(f, v) { return f.show ? f.show(v) : f.bool ? (v ? 'on' : 'off') : f.text ? v : +(v / (f.scale || 1)).toFixed(6); }

  // ------------------------------------------------------------- build form
  const form = document.getElementById('mods');
  GROUPS.forEach((g) => {
    const det = document.createElement('details');
    det.open = g.open;
    det.innerHTML = `<summary>${g.title}</summary>` + (g.help ? `<p class="help">${g.help}</p>` : '');
    g.fields.forEach((f) => {
      const id = 'in-' + f.k;
      const row = document.createElement('div');
      row.className = f.bool ? 'field bool' : 'field';
      row.innerHTML = `<label for="${id}">${C.html(f.label)}${f.unit ? ` <span class="unit">(${f.unit})</span>` : ''}</label>` +
        `<input id="${id}" ${f.bool ? 'type="checkbox"' : f.text ? 'type="text" maxlength="4" inputmode="numeric" pattern="[0-9]{4}"' :
          `type="number" min="${f.min}" max="${f.max}" step="${f.step}"`}>` +
        (f.text || f.bool ? '' : `<input type="range" aria-label="${plain(f.label)}" min="${f.min}" max="${f.max}" step="${f.step}" tabindex="-1">`) +
        `<div class="meta"><span class="basev"></span><span class="chip"></span></div>`;
      det.appendChild(row);
      const inp = row.querySelector('input');
      const rng = row.querySelector('input[type=range]');
      inputs[f.k] = { inp, rng, f, basev: row.querySelector('.basev'), chip: row.querySelector('.chip') };
      inp.addEventListener('input', () => onEdit(f, inp, false));
      inp.addEventListener('change', () => onEdit(f, inp, true));
      if (rng) {
        rng.addEventListener('input', () => { inp.value = rng.value; onEdit(f, inp, true); });
        ['pointerdown', 'keydown'].forEach((e) => [inp, rng].forEach((x) => x.addEventListener(e, () => { x.step = f.step; })));
        inp.addEventListener('blur', () => rest(f)); rng.addEventListener('pointerup', () => rest(f));
      }
    });
    form.appendChild(det);
  });

  /**
   * Puts the slider on a value. One between two steps, such as the 3,026 m of a job's airfield, is exact in the box and on the
   * slider; the steps come back as soon as one of them is used.
   */
  function slide(f, v) {
    const { inp, rng } = inputs[f.k]; if (!rng) return;
    rng.step = f.step; rng.value = v;
    if (+rng.value !== +v) { rng.step = 'any'; rng.value = v; }
    if (document.activeElement !== inp) inp.step = rng.step;
  }
  const rest = (f) => slide(f, display(f, current[f.k]));

  const presetSel = document.getElementById('preset');
  Object.entries(PRESETS).forEach(([k, p]) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = p.name; presetSel.appendChild(o);
  });
  presetSel.addEventListener('change', () => {
    presetKey = presetSel.value;
    baseline = clone(PRESETS[presetKey]);
    current = clone(baseline);
    baseResult = null;
    document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === 'iso'));
    syncInputs(); schedule();
  });
  document.getElementById('btn-rebase').addEventListener('click', () => {
    baseline = clone(current); baseResult = null; syncInputs(); schedule();
  });
  document.getElementById('btn-reset').addEventListener('click', () => {
    current = clone(baseline); syncInputs(); schedule();
  });

  function onEdit(f, inp, commit) {
    if (f.bool) { current[f.k] = inp.checked ? 1 : 0; updateMeta(f.k); schedule(); return; }
    if (f.text) {
      const ok = W.parseNaca(inp.value) !== null;
      inp.classList.toggle('invalid', !ok);
      if (ok) { current[f.k] = inp.value.trim(); current.foil = ''; updateMeta(f.k); schedule(); }
      else if (commit) { inp.value = shown(f); inp.classList.remove('invalid'); }
      return;
    }
    const raw = parseFloat(inp.value);
    if (!Number.isFinite(raw)) {
      inp.classList.add('invalid');
      if (commit) { inp.value = display(f, current[f.k]); inp.classList.remove('invalid'); }
      return;
    }
    const clamped = Math.min(f.max, Math.max(f.min, raw));
    inp.classList.toggle('invalid', clamped !== raw && !commit);
    if (commit && clamped !== raw) { inp.value = clamped; inp.classList.remove('invalid'); }
    current[f.k] = clamped * (f.scale || 1);
    slide(f, clamped);
    updateMeta(f.k); schedule();
  }

  function updateMeta(k) {
    const { inp, f, basev, chip } = inputs[k];
    const b = baseline[k], c = current[k];
    const changed = f.text ? b !== c : Math.abs(b - c) > 1e-9 * Math.max(1, Math.abs(b));
    inp.classList.toggle('changed', changed);
    basev.textContent = 'base ' + display(f, b) + (f.alt ? ' · ' + f.alt(c) + ' now' : '');
    if (!changed || f.text || f.bool) { chip.textContent = changed ? 'changed' : ''; return; }
    chip.textContent = Math.abs(b) > 1e-9 ? ((c - b) / Math.abs(b) * 100 >= 0 ? '+' : '') + ((c - b) / Math.abs(b) * 100).toFixed(1) + ' %'
      : '+' + display(f, c);
  }

  /** Text of an input box. A wing section from the test lab shows by its name until a NACA code replaces it. */
  const shown = (f) => (f.k === 'naca' && current.foil ? W.parseFoil(current.foil).name : display(f, current[f.k]));

  function syncInputs() {
    presetSel.value = presetKey;
    document.getElementById('preset-note').textContent = PRESETS[presetKey].note;
    FIELDS.forEach((f) => {
      const { inp } = inputs[f.k];
      if (f.bool) inp.checked = !!current[f.k]; else inp.value = shown(f);
      rest(f);
      inp.classList.remove('invalid');
      updateMeta(f.k);
    });
  }

  // ------------------------------------------------------------ scheduling
  let timer = 0;
  function schedule() { clearTimeout(timer); timer = setTimeout(render, 90); }

  // ------------------------------------------------- the hangar (hangar.js)
  let lastResult = null, liveEdit = false;
  const inHangar = () => document.body.classList.contains('hangar');
  const announce = () => document.dispatchEvent(new CustomEvent('ww:render'));

  // ------------------------------------------------------------- rendering
  /** The wing has to stay behind the propeller: a wing set too far forward for its chord moves back. */
  function clearPropeller() {
    const least = window.WWFuselage.leastXWing(current); if (current.xWing >= least - 1e-9) return;
    current.xWing = least; const { inp, f } = inputs.xWing || {}; if (inp && document.activeElement !== inp) { inp.value = display(f, least); rest(f); updateMeta('xWing'); } toast('The wing stays behind the propeller, so it moved back.');
  }
  function render() {
    let res; clearPropeller();
    try {
      if (!baseResult) baseResult = W.analyse(baseline);
      res = W.analyse(current);
    } catch (e) {
      showWarnings([{ level: 'bad', text: 'Could not evaluate this configuration: ' + e.message }]);
      return;
    }
    lastResult = res;
    if (inHangar()) { // the hangar draws its own read-outs; the bench is redrawn when it is opened
      if (scene) scene.update(current, res, baseline, baseResult, presetKey);
      if (!liveEdit) share.record(res);
      announce();
      return;
    }
    showWarnings(res.warnings);
    drawKpis(res, baseResult);
    if (scene) scene.update(current, res, baseline, baseResult, presetKey);
    const n = FIELDS.filter((f) => (f.text ? baseline[f.k] !== current[f.k] : Math.abs(baseline[f.k] - current[f.k]) > 1e-9 * Math.max(1, Math.abs(baseline[f.k])))).length;
    document.getElementById('modcount').textContent = n ? n + (n === 1 ? ' change' : ' changes') : '';
    const dw = res.model.wb.wingDelta;
    inputs.wingWeight.basev.textContent = current.wingWeight ? 'wing ' + (dw < 0 ? '−' : '+') + Math.abs(dw).toFixed(1) + ' kg against the original' : 'off: enter empty mass by hand';
    drawTitleBlock(res, n);
    drawDatasheet(res, baseResult);
    drawModeShapes(res);
    player.refresh(res);
    trade.refresh(res);
    share.record(res);
    drawDragTable(res, baseResult);
    drawCharts(res, baseResult);
  }

  function showWarnings(list) {
    const box = document.getElementById('status');
    box.innerHTML = '';
    const items = list.length ? list : [{ level: 'ok', text: 'Nominal: no envelope or stability flags' }];
    items.forEach((w) => {
      const d = document.createElement('li');
      d.className = 'flag ' + w.level; d.textContent = w.text; box.appendChild(d);
    });
    const nb = list.filter((w) => w.level === 'bad').length, nw = list.length - nb;
    document.getElementById('checkcount').textContent = list.length ? [nb && nb + ' fail', nw && nw + ' caution'].filter(Boolean).join(' · ') : 'all clear';
    document.getElementById('checkcount').className = 'count ' + (nb ? 'bad' : nw ? 'warn' : 'ok');
  }

  function drawTitleBlock(r, n) {
    const p = PRESETS[presetKey], wb = r.model.wb.to, today = new Date().toISOString().slice(0, 10);
    const name = p.name.replace(/\s*\(.*\)\s*$/, '');
    document.getElementById('titleblock').innerHTML =
      `<tr><th>Aircraft</th><td colspan="3">${name}</td></tr>` +
      `<tr><th>Config.</th><td colspan="3">${n ? 'Modified, ' + n + (n === 1 ? ' change' : ' changes') : 'Baseline'}</td></tr>` +
      `<tr><th>T-O mass</th><td>${wb.m.toFixed(0)} kg</td><th>CG</th><td>${wb.pct.toFixed(1)} % MAC</td></tr>` +
      `<tr><th>Cruise</th><td>${(current.cruiseTAS / KT).toFixed(0)} KTAS</td><th>Date</th><td>${today}</td></tr>`;
  }

  /** The ceiling search ends at 12,000 m (39,370 ft); a design that still climbs there has an infinite value. */
  const OVER_FT = '> 39,000', ceilM = (h) => (h === Infinity ? '> 12,000' : Math.round(h).toLocaleString()) + ' m';
  // HUD cards: [label, value fn, unit, digits, better, secondary fn]
  const KPIS = [
    ['Clean stall speed', (r) => r.envSL.vsEAS / KT, 'KEAS', 1, -1, (r) => (r.envSL.vsEAS).toFixed(1) + ' m/s'],
    ['Max climb, sea level', (r) => r.envSL.rocMax * FPM, 'ft/min', 0, 1, (r) => r.envSL.rocMax.toFixed(2) + ' m/s'],
    ['Cruise L/D', (r) => r.cruise.LD, '', 2, 1, (r) => 'C_L ' + r.cruise.CL.toFixed(3) + ' · C_D ' + r.cruise.CD.toFixed(4)],
    ['Range at cruise', (r) => r.range.rangeCruise / 1852, 'nm', 0, 1, (r) => r.range.cruiseFlyable ? (r.range.rangeCruise / 1000).toFixed(0) + ' km' : 'cruise point not flyable'],
    ['Service ceiling', (r) => r.ceil.service / FT, 'ft', 0, 1, (r) => ceilM(r.ceil.service)],
    ['Static margin', (r) => r.model.stab.SM * 100, '% MAC', 1, 0, (r) => 'NP ' + r.model.stab.xNp.toFixed(2) + ' m'],
  ];
  function drawKpis(r, rb) {
    document.getElementById('kpis').innerHTML = '<tbody>' + KPIS.map(([k, f, u, d, better, sec]) => {
      const v = f(r), vb = f(rb), diff = v - vb;
      let cls = 'flat', txt = '·';
      if (Number.isFinite(diff) && Math.abs(diff) >= Math.pow(10, -d) / 2) {
        cls = better ? (diff * better > 0 ? 'good' : 'bad') : 'flat';
        txt = (diff > 0 ? '+' : '−') + Math.abs(diff).toFixed(d);
      }
      const vs = Number.isFinite(v) ? v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }) : (v === Infinity ? OVER_FT : '—');
      return `<tr><th scope="row">${k}<span class="sec">${C.html(sec(r))}</span></th><td class="v">${vs}<span class="u">${Number.isFinite(v) || v === Infinity ? u : ''}</span></td><td class="delta ${cls}">${txt}</td></tr>`;
    }).join('') + '</tbody>';
  }

  // ------------------------------------------------------------ datasheet
  // better: +1 higher is better, -1 lower is better, 0 neutral
  const ROWS = [
    { g: 'Wing and aerodynamics' },
    { l: 'Aspect ratio', f: (r) => r.model.geom.AR, d: 2, b: 0 },
    { l: 'Mean aerodynamic chord', u: 'm', f: (r) => r.model.geom.mac, d: 3, b: 0 },
    { l: 'Wing lift-curve slope C_Lα', u: '/rad', f: (r) => r.model.llt.CLalpha, d: 3, b: 0 },
    { l: 'C_L,max clean (first section stall)', f: (r) => r.model.CLmaxClean, d: 3, b: 1 },
    { l: 'C_L,max with flaps', f: (r) => r.model.CLmaxFlap, d: 3, b: 1 },
    { l: 'First stall at', u: '% semi-span', f: (r) => r.model.stall.eta * 100, d: 0, b: -1 },
    { l: 'Zero-lift drag C_D0 (cruise)', f: (r) => r.cruise.cd0, d: 4, b: -1 },
    { l: 'Span efficiency (lifting line, cruise)', f: (r) => r.model.llt.spanEff(r.cruise.CL), d: 3, b: 1 },
    { l: 'Maximum L/D (sea level)', f: (r) => r.envSL.LDmax, d: 2, b: 1 },
    { g: 'Cruise', gf: (a) => `at ${Math.round(a.altitude / FT).toLocaleString()} ft, ${(a.cruiseTAS / KT).toFixed(0)} KTAS` },
    { l: 'Lift coefficient', f: (r) => r.cruise.CL, d: 3, b: 0 },
    { l: 'Root angle of attack', u: '°', f: (r) => r.cruise.alphaRoot / W.DEG, d: 2, b: 0 },
    { l: 'Fuselage pitch attitude', u: '°', f: (r, a) => r.cruise.alphaRoot / W.DEG - a.incidenceDeg, d: 2, b: 0 },
    { l: 'Lift-to-drag ratio', f: (r) => r.cruise.LD, d: 2, b: 1 },
    { l: 'Drag', u: 'N', f: (r) => r.cruise.D, d: 0, b: -1 },
    { l: 'Shaft power required', u: 'kW', f: (r) => r.cruise.Preq / r.cruise.etaProp / 1000, d: 1, b: -1 },
    { l: 'Shaft power required', u: '% rated', f: (r) => r.cruise.powerFracRated * 100, d: 1, b: -1 },
    { l: 'Propeller efficiency', f: (r) => r.cruise.etaProp, d: 3, b: 1 },
    { l: 'Engine speed', u: 'rpm', f: (r) => r.cruise.rpm, d: 0, b: 0 },
    { l: 'Advance ratio J = V/(nD)', f: (r) => r.cruise.J, d: 3, b: 0 },
    { l: 'Fuel flow', u: 'kg/h', f: (r) => r.range.fuelFlow, d: 1, b: -1, alt: (v) => (v / 0.72 / 3.785).toFixed(1) + ' US gal/h' },
    { l: 'Mach number', f: (r) => r.cruise.mach, d: 3, b: 0 },
    { l: 'Reynolds number (MAC)', f: (r) => r.cruise.Re / 1e6, d: 2, b: 0, u: 'million' },
    { g: 'Envelope' },
    { l: 'Stall speed, clean (EAS)', u: 'kt', f: (r) => r.envSL.vsEAS / KT, d: 1, b: -1 },
    { l: 'Stall speed, flaps (EAS)', u: 'kt', f: (r) => r.envSL.vs0EAS / KT, d: 1, b: -1 },
    { l: 'Best-climb speed V_y, sea level', u: 'kt', f: (r) => r.envSL.vy / KT, d: 0, b: 0 },
    { l: 'Max rate of climb, sea level', u: 'ft/min', f: (r) => r.envSL.rocMax * FPM, d: 0, b: 1, alt: (v) => (v / FPM).toFixed(2) + ' m/s' },
    { l: 'Full-throttle engine speed at V_y, sea level', u: 'rpm', f: (r) => W.levelPoint(r.model, 0, r.envSL.vy).rpmFull, d: 0, b: 0 },
    { l: 'Max level speed, sea level', u: 'kt', f: (r) => r.envSL.vmax / KT, d: 0, b: 1, cap: (r) => r.envSL.vmaxCapped },
    { l: 'Max level speed, cruise altitude', u: 'kt', f: (r) => r.envCr.vmax / KT, d: 0, b: 1, cap: (r) => r.envCr.vmaxCapped },
    { l: 'Service ceiling (100 ft/min)', u: 'ft', f: (r) => r.ceil.service / FT, d: 0, b: 1, over: OVER_FT, alt: (v) => ceilM(v * FT) },
    { l: 'Absolute ceiling', u: 'ft', f: (r) => r.ceil.absolute / FT, d: 0, b: 1, over: OVER_FT },
    { g: 'Take-off and landing', gf: (a) => `short field, ${Math.round((a.fieldElev || 0) / FT).toLocaleString()} ft ISA, paved, no wind` },
    { l: 'Take-off ground roll (flaps 10°)', u: 'ft', f: (r) => r.field.takeoff.groundRoll / FT, d: 0, b: -1, alt: (v) => Math.round(v * FT) + ' m' },
    { l: 'Take-off distance over 50 ft', u: 'ft', f: (r) => r.field.takeoff.total / FT, d: 0, b: -1, alt: (v) => Math.round(v * FT) + ' m' },
    { l: 'Lift-off speed (1.1 V_s, flaps 10°)', u: 'KTAS', f: (r) => r.field.takeoff.vLof / KT, d: 0, b: 0 },
    { l: 'Landing distance over 50 ft (flaps full)', u: 'ft', f: (r) => r.field.landing.total / FT, d: 0, b: -1, alt: (v) => Math.round(v * FT) + ' m' },
    { l: 'Landing ground roll', u: 'ft', f: (r) => r.field.landing.groundRoll / FT, d: 0, b: -1, alt: (v) => Math.round(v * FT) + ' m' },
    { l: 'Approach speed (1.3 V_s0)', u: 'KTAS', f: (r) => r.field.landing.vApp / KT, d: 0, b: 0 },
    { g: 'Structural flight envelope', gf: () => 'normal category, 14 CFR 23.333–23.341, max take-off mass, sea level' },
    { l: 'Limit load factor, positive / negative', u: 'g', f: (r) => r.vn.nPos, d: 2, b: 0, alt: (v, r) => '/ ' + r.vn.nNeg.toFixed(2) },
    { l: 'Design manoeuvring speed V_A', u: 'KEAS', f: (r) => r.vn.va / KT, d: 0, b: 0 },
    { l: 'Design cruising speed V_C (minimum)', u: 'KEAS', f: (r) => r.vn.vc / KT, d: 0, b: 0 },
    { l: 'Design dive speed V_D (minimum)', u: 'KEAS', f: (r) => r.vn.vd / KT, d: 0, b: 0, alt: (v) => 'V_NE ≈ 0.9 V_D = ' + (0.9 * v).toFixed(0) },
    { l: 'Gust load factor at V_C (±50 ft/s)', u: 'g', f: (r) => r.vn.gust.vc.up, d: 2, b: -1, alt: (v, r) => '/ ' + r.vn.gust.vc.down.toFixed(2) },
    { l: 'Design limit load factor (manoeuvre or gust)', u: 'g', f: (r) => r.vn.nDesignPos, d: 2, b: -1, alt: (v, r) => '/ ' + r.vn.nDesignNeg.toFixed(2) },
    { g: 'Trim at cruise', gf: () => 'wing + tail, moments about the take-off CG' },
    { l: 'Tail lift (negative = down)', u: 'N', f: (r) => r.cruise.Lt, d: 0, b: 0, alt: (v, r) => (100 * v / r.model.W).toFixed(1) + ' % of weight' },
    { l: 'Wing lift coefficient (airplane C_L shown in Cruise)', f: (r) => r.cruise.CLw, d: 3, b: 0 },
    { l: 'Tail lift coefficient', f: (r) => r.cruise.CLt, d: 3, b: 0 },
    { l: 'Elevator angle to trim (trailing edge down +)', u: '°', f: (r) => r.cruise.elevDeg, d: 1, b: 0 },
    { l: 'Trim drag (tail induced drag)', u: '% of drag', f: (r) => 100 * r.cruise.CDtrim / r.cruise.CD, d: 2, b: -1 },
    { l: 'Stick-fixed elevator gradient dδe/dV', u: '°/kt', f: (r) => elevSlope(r), d: 3, b: 0, alt: (v) => (v > 0 ? 'stable: more nose-down with speed' : 'unstable gradient') },
    { g: 'Control surfaces', gf: () => 'sea level, take-off mass; approach at 1.3 V_s' },
    { l: 'Roll rate at cruise, full aileron', u: '°/s', f: (r) => r.ctl.rate / W.DEG, d: 0, b: 1, alt: (v, r) => 'pb/2V = ' + r.ctl.helix.toFixed(3) },
    { l: '30° bank to 30° the other way, approach', u: 's', f: (r) => r.ctl.t60, d: 1, b: -1, alt: () => 'CS 23.157: 4 s or less' },
    { l: 'Elevator to hold the stall, CG at the forward limit', u: '° up', f: (r) => r.ctl.pull, d: 1, b: -1, alt: (v, r) => 'of ' + r.ctl.c.elevMax + '°' },
    { l: 'Static margin, stick let go', u: '% MAC', f: (r) => r.ctl.free * 100, d: 1, b: 0, sm: true, alt: () => 'plain elevator, no balance' },
    { l: 'Crosswind held in a sideslip at touchdown', u: 'kt', f: (r) => r.ctl.wind / KT, d: 0, b: 1, alt: (v, r) => (r.ctl.beta > 24.9 * W.DEG ? 'or more; ' : '') + 'CS 23.233: ' + (r.ctl.windMin / KT).toFixed(0) },
    { g: 'Dynamic stability at cruise', gf: () => 'controls fixed; Level 1 = MIL-F-8785C, Class I, cruise' },
    { l: 'Short period: natural frequency', u: 'rad/s', f: (r) => dv(r, 'sp', 'wn'), d: 2, b: 0 },
    { l: 'Short period: damping ratio', f: (r) => dv(r, 'sp', 'zeta'), d: 3, b: 0, note: true, alt: (v, r) => lvl(r, 'sp') },
    { l: 'Phugoid: period', u: 's', f: (r) => dv(r, 'ph', 'period'), d: 1, b: 0 },
    { l: 'Phugoid: damping ratio', f: (r) => dv(r, 'ph', 'zeta'), d: 3, b: 1, note: true, alt: (v, r) => lvl(r, 'ph') },
    { l: 'Dutch roll: period', u: 's', f: (r) => dv(r, 'dr', 'period'), d: 2, b: 0 },
    { l: 'Dutch roll: damping ratio', f: (r) => dv(r, 'dr', 'zeta'), d: 3, b: 1, alt: (v, r) => lvl(r, 'dr') },
    { l: 'Roll mode: time constant', u: 's', f: (r) => dv(r, 'roll', 'tau'), d: 3, b: -1, alt: (v, r) => lvl(r, 'roll') },
    { l: 'Spiral: time to half (+) or double (−) amplitude', u: 's', f: (r) => (r.dyn ? (r.dyn.spiral.re <= 0 ? r.dyn.spiral.tHalf : -r.dyn.spiral.tDouble) : NaN), d: 0, b: 0, alt: (v, r) => lvl(r, 'spiral') },
    { l: 'Weathercock stability C_nβ', u: '/rad', f: (r) => dv2(r, 'lat', 'Cnb'), d: 4, b: 1 },
    { l: 'Dihedral effect C_lβ', u: '/rad', f: (r) => dv2(r, 'lat', 'Clb'), d: 4, b: 0 },
    { g: 'Range and endurance', gf: () => 'Breguet, still air, reserve kept' },
    { l: 'Range at the cruise condition', u: 'km', f: (r) => r.range.rangeCruise / 1000, d: 0, b: 1, alt: (v) => (v / 1.852).toFixed(0) + ' nm' },
    { l: 'Maximum range (best η·L/D, flyable speeds)', u: 'km', f: (r) => r.range.rangeMax / 1000, d: 0, b: 1, alt: (v) => (v / 1.852).toFixed(0) + ' nm' },
    { l: 'Speed for maximum range', u: 'KTAS', f: (r) => r.range.vRange / KT, d: 0, b: 0 },
    { l: 'Speed for maximum L/D', u: 'KTAS', f: (r) => r.range.vMaxLD / KT, d: 0, b: 0 },
    { l: 'Endurance at the cruise condition', u: 'h', f: (r) => r.range.enduranceCruise / 3600, d: 2, b: 1 },
    { l: 'Maximum endurance (≥ 1.2 V_s)', u: 'h', f: (r) => r.range.enduranceMax / 3600, d: 2, b: 1 },
    { g: 'Weight and balance', gf: () => 'CG as % of MAC; landing = fuel burned to the reserve' },
    { l: 'Take-off mass', u: 'kg', f: (r) => r.model.mass, d: 1, b: 0, alt: (v) => (v / LB).toFixed(0) + ' lb' },
    { l: 'Wing weight change (estimate)', u: 'kg', f: (r) => r.model.wb.wingDelta, d: 1, b: 0 },
    { l: 'Margin to maximum take-off mass', u: 'kg', f: (r) => r.model.wb.mtowMargin, d: 1, b: 0 },
    { l: 'CG at take-off', u: '% MAC', f: (r) => r.model.wb.to.pct, d: 1, b: 0, alt: (v, r) => r.model.wb.to.x.toFixed(3) + ' m' },
    { l: 'CG at landing', u: '% MAC', f: (r) => r.model.wb.landing.pct, d: 1, b: 0 },
    { l: 'CG at zero fuel', u: '% MAC', f: (r) => r.model.wb.zfm.pct, d: 1, b: 0 },
    { l: 'Forward / aft limit at take-off mass', u: '% MAC', f: (r) => r.model.wb.to.fwdLimit, d: 1, b: 0, alt: (v, r) => '/ ' + r.model.wb.to.aftLimit.toFixed(1) },
    { l: 'Loading within limits', f: (r) => (r.model.wb.to.ok && r.model.wb.landing.ok && r.model.wb.zfm.ok ? 1 : 0), d: 0, b: 1, txt: (v) => (v ? 'yes' : 'NO') },
    { g: 'Mass and stability' },
    { l: 'Wing loading', u: 'kg/m²', f: (r, a) => r.model.mass / a.area, d: 1, b: 0 },
    { l: 'Power loading', u: 'kg/kW', f: (r, a) => r.model.mass / (a.powerSL / 1000), d: 2, b: -1 },
    { l: 'Tail volume coefficient V_H', f: (r) => r.model.stab.VH, d: 3, b: 0 },
    { l: 'Downwash gradient dε/dα', f: (r) => r.model.stab.downwash, d: 3, b: 0 },
    { l: 'Neutral point station', u: 'm', f: (r) => r.model.stab.xNp, d: 3, b: 0 },
    { l: 'Neutral point (stick fixed)', u: '% MAC', f: (r) => r.model.stab.npPctMac, d: 1, b: 0 },
    { l: 'Static margin', u: '% MAC', f: (r) => r.model.stab.SM * 100, d: 1, b: 0, sm: true },
    { l: 'Static margin at the aft CG limit', u: '% MAC', f: (r) => r.model.stab.smAftLimit * 100, d: 1, b: 1 },
  ];

  const grows = (m) => m.re > 0 && !m.im;
  const secs = (t) => t.toFixed(t < 10 ? 2 : 0) + ' s';
  const dv = (r, mode, k) => (!r.dyn || ((k === 'wn' || k === 'zeta') && grows(r.dyn[mode])) ? NaN : r.dyn[mode][k]);
  const dv2 = (r, g, k) => (r.dyn ? r.dyn.der[g][k] : NaN);
  const lvl = (r, mode) => (!r.dyn ? '' : (mode === 'sp' || mode === 'ph') && grows(r.dyn[mode]) ? 'diverges, doubles in ' + secs(r.dyn[mode].tDouble) : r.dyn.fq[mode] ? 'Level 1' : 'not Level 1');
  function elevSlope(r) {
    const h = r.model.ac.altitude, V = r.model.ac.cruiseTAS, dV = 2;
    const e = (v) => W.levelPoint(r.model, h, v).elevDeg;
    return (e(V + dV) - e(V - dV)) / (2 * dV / KT);
  }
  function deltaCell(row, vb, vc) {
    if (!Number.isFinite(vb) || !Number.isFinite(vc)) return '<td class="delta flat">—</td>';
    if (row.txt) return vb === vc ? '<td class="delta flat">·</td>' : `<td class="delta ${vc > vb ? 'good' : 'bad'}">${vc > vb ? 'now within' : 'now outside'}</td>`;
    const diff = vc - vb;
    const tolAbs = Math.pow(10, -row.d) / 2;
    if (Math.abs(diff) < tolAbs) return '<td class="delta flat">·</td>';
    let txt = (diff > 0 ? '+' : '−') + Math.abs(diff).toFixed(row.d);
    if (Math.abs(vb) > 1e-9 && !row.sm) txt += ` (${diff > 0 ? '+' : '−'}${Math.abs(diff / vb * 100).toFixed(1)} %)`;
    let cls = 'flat';
    if (row.b) cls = diff * row.b > 0 ? 'good' : 'bad';
    if (row.sm) { // closer to a 10-25 % band is better
      const dist = (v) => (v < 10 ? 10 - v : v > 25 ? v - 25 : 0);
      cls = dist(vc) < dist(vb) ? 'good' : dist(vc) > dist(vb) ? 'bad' : 'flat';
    }
    return `<td class="delta ${cls}">${txt}</td>`;
  }

  function cellVal(row, r, a) {
    const v = row.f(r, a);
    let s = fmtNum(v, row.d);
    if (row.cap && row.cap(r)) s = '> ' + s;
    if (row.txt) s = row.txt(v);
    const over = v === Infinity && row.over; // beyond the end of the search, and not without a result
    if (!Number.isFinite(v)) s = over || '—';
    return { v, s, alt: row.alt && (over || row.note || Number.isFinite(v)) ? `<span class="alt">${C.html(row.alt(v, r))}</span>` : '' };
  }

  // which analysis tab each datasheet group belongs to
  const TAB_OF = {
    'Wing and aerodynamics': 'perf', 'Cruise': 'perf', 'Envelope': 'perf', 'Range and endurance': 'perf',
    'Take-off and landing': 'field', 'Structural flight envelope': 'field',
    'Weight and balance': 'mass', 'Mass and stability': 'mass',
    'Trim at cruise': 'stab', 'Dynamic stability at cruise': 'stab',
  };
  function drawDatasheet(r, rb) {
    const out = {}; let tab = 'perf', grp = null;
    ROWS.forEach((row) => {
      if (row.g) {
        tab = TAB_OF[row.g] || tab; grp = { head: `<tr class="group"><td colspan="4">${row.g}${row.gf ? ` <span class="fine">${C.html(row.gf(current))}</span>` : ''}</td></tr>`, rows: '', changed: 0 };
        (out[tab] = out[tab] || []).push(grp);
        return;
      }
      const b = cellVal(row, rb, baseline), c = cellVal(row, r, current), dc = deltaCell(row, b.v, c.v);
      const same = /delta flat">[·—]</.test(dc);
      if (!same) grp.changed++;
      grp.rows += `<tr${same ? ' class="same"' : ''}><td>${C.html(row.l)}${row.u ? ` <span class="unit">${row.u}</span>` : ''}</td>` +
        `<td class="num base">${b.s}</td><td class="num mod">${c.s}${c.alt}</td>${dc}</tr>`;
    });
    const head = '<thead><tr><th scope="col">Quantity</th><th scope="col">Baseline</th><th scope="col">Modified</th><th scope="col">Δ</th></tr></thead>';
    document.querySelectorAll('table.datasheet[data-tab]').forEach((t) => {
      const groups = out[t.dataset.tab] || [];
      const changed = groups.reduce((s2, g) => s2 + g.changed, 0);
      t.innerHTML = head + groups.map((g) => `<tbody class="grp${g.changed ? '' : ' nochange'}">` + g.head + g.rows + '</tbody>').join('') +
        `<tbody class="empty-note"><tr><td colspan="4">No quantity on this tab differs from the baseline. Edit a value on the left, or clear “Changed rows only”.</td></tr></tbody>`;
      t.classList.toggle('has-changes', changed > 0);
      const tabBtn = document.getElementById('tab-' + t.dataset.tab);
      if (tabBtn) tabBtn.dataset.changed = changed || '';
    });
  }

  function drawDragTable(r, rb) {
    const S = current.area, Sb = baseline.area;
    let h = '<thead><tr><th>Item</th><th>Baseline D/q (m²)</th><th>Modified D/q (m²)</th><th>Share of C<sub>D0</sub></th></tr></thead><tbody>';
    const tot = r.cruise.parts.reduce((s, p) => s + p.DA, 0);
    r.cruise.parts.forEach((p, i) => {
      const pb = rb.cruise.parts[i];
      h += `<tr><td>${p.name}</td><td class="num base">${pb.DA.toFixed(4)}</td><td class="num mod">${p.DA.toFixed(4)}</td><td class="num">${(p.DA / tot * 100).toFixed(1)} %</td></tr>`;
    });
    const tb = rb.cruise.parts.reduce((s, p) => s + p.DA, 0);
    h += `<tr><td><b>Total</b> (C<sub>D0</sub> = D/q ÷ S)</td><td class="num base">${tb.toFixed(4)} → ${(tb / Sb).toFixed(4)}</td><td class="num mod">${tot.toFixed(4)} → ${(tot / S).toFixed(4)}</td><td class="num">100 %</td></tr>`;
    document.getElementById('dragtable').innerHTML = h + '</tbody>';
  }

  // ---------------------------------------------------------------- charts
  function powerCurve(r, a) {
    const pts = { req: [], av: [] };
    const vLo = Math.max(15, r.envCr.vs * 0.98), vHi = Math.max(vLo + 10, Math.min(160, Math.max(a.cruiseTAS, r.envCr.vmax || 0) * 1.15));
    for (let i = 0; i <= 50; i++) {
      const V = vLo + (vHi - vLo) * i / 50;
      const p = W.levelPoint(r.model, a.altitude, V);
      pts.req.push([V / KT, p.Preq / 1000]);
      pts.av.push([V / KT, p.Pavail / 1000]);
    }
    return pts;
  }
  function climbCurve(r) {
    const pts = [];
    for (let h = 0; h <= 8000; h += 500) {
      const e = W.envelopeAt(r.model, h);
      pts.push([e.rocMax * FPM, h / FT]);
      if (e.rocMax <= 0) break;
    }
    return pts;
  }
  function polarCurve(r) {
    const pts = [];
    const cd0 = r.cruise.cd0;
    for (let i = 0; i <= 40; i++) {
      const cl = r.model.CLmaxClean * i / 40;
      pts.push([W.dragCoeff(r.model, cl, cd0), cl]);
    }
    return pts;
  }
  function spanCurves(r) {
    const llt = r.model.llt, st = r.model.stall;
    const atStall = [], atCruise = [];
    const alC = llt.alphaForCL(r.cruise.CL);
    for (let i = 0; i <= 60; i++) {
      const eta = Math.min(0.995, i / 60);
      atStall.push([eta * 100, llt.sectionCl(st.alpha, eta)]);
      atCruise.push([eta * 100, llt.sectionCl(alC, eta)]);
    }
    return { atStall, atCruise };
  }

  // the baseline is drawn only where it differs from the design on show: two lines on top of each other read as neither
  const differs = () => FIELDS.concat(LAB_FIELDS).some((f) => (f.text ? baseline[f.k] !== current[f.k] : Math.abs(baseline[f.k] - current[f.k]) > 1e-9 * Math.max(1, Math.abs(baseline[f.k]))));
  const withBase = (list) => list.filter((x) => x && (differs() || !/^s-base/.test(x.cls)));
  function drawCharts(r, rb) {
    const pc = powerCurve(r, current), pb = powerCurve(rb, baseline);
    C.lineChart(document.getElementById('ch-power'), {
      x: { label: 'True airspeed (kt)' }, y: { label: 'Power (kW)', min: 0 },
      series: withBase([
        { pts: pb.req, cls: 's-base' }, { pts: pb.av, cls: 's-base2' },
        { pts: pc.av, cls: 's-mod2' }, { pts: pc.req, cls: 's-mod' },
      ]),
      marks: [{ x: current.cruiseTAS / KT, y: r.cruise.Preq / 1000, label: 'cruise', anchor: 'end' }],
      legend: withBase([{ cls: 's-mod', label: 'needed' }, { cls: 's-mod2', label: 'available' }, { cls: 's-base', label: 'baseline, needed' }, { cls: 's-base2', label: 'baseline, available' }]),
    });

    const cc = climbCurve(r), cb = climbCurve(rb);
    C.lineChart(document.getElementById('ch-climb'), {
      x: { label: 'Best rate of climb (ft/min)', min: 0 }, y: { label: 'Pressure altitude (ft)', min: 0 },
      series: withBase([{ pts: cb, cls: 's-base' }, { pts: cc, cls: 's-mod' }]),
      vlines: [{ x: 100 }],
      marks: Number.isFinite(r.ceil.service) ? [{ x: 100, y: r.ceil.service / FT, cls: 'm-ink', label: `service ceiling ${(Math.round(r.ceil.service / FT / 100) * 100).toLocaleString('en-US')} ft`, anchor: 'start' }] : [],
      legend: withBase([{ cls: 's-mod', label: 'this design' }, { cls: 's-base', label: 'baseline' }]),
    });

    const pl = polarCurve(r), plb = polarCurve(rb);
    // tangent from origin: point of max CL/CD on the curve
    let best = pl[0];
    pl.forEach((p) => { if (p[1] / p[0] > best[1] / best[0]) best = p; });
    C.lineChart(document.getElementById('ch-polar'), {
      x: { label: 'Drag coefficient C_D', min: 0 }, y: { label: 'Lift coefficient C_L', min: 0 },
      series: withBase([{ pts: plb, cls: 's-base' }, { pts: pl, cls: 's-mod' },
        { pts: [[0, 0], [best[0] * 1.3, best[1] * 1.3]], cls: 's-thin' }]),
      marks: [{ x: best[0], y: best[1], label: `best L/D ${(best[1] / best[0]).toFixed(1)}`, anchor: 'end' },
        { x: r.cruise.CD, y: r.cruise.CL, cls: 'm-ink', label: 'cruise', anchor: 'start' }],
      legend: withBase([{ cls: 's-mod', label: 'this design' }, { cls: 's-thin', label: 'best glide line' }, { cls: 's-base', label: 'baseline' }]),
    });

    const sc = spanCurves(r), sb = spanCurves(rb);
    C.lineChart(document.getElementById('ch-span'), {
      x: { label: 'Distance from the root (% of half span)', min: 0, max: 100 }, y: { label: 'Section lift coefficient c_l', min: 0, max: Math.max(current.clmax * 1.18, ...sb.atStall.map((p) => p[1])) },
      series: withBase([{ pts: sb.atStall, cls: 's-base' }, { pts: sc.atCruise, cls: 's-thin' }, { pts: sc.atStall, cls: 's-mod' }]),
      hlines: [{ y: current.clmax, cls: 'limit', label: `section limit c_l,max ${current.clmax.toFixed(2)}` }],
      marks: [{ x: r.model.stall.eta * 100, y: current.clmax, label: 'stalls here first', anchor: r.model.stall.eta > 0.6 ? 'end' : 'start' }],
      legend: withBase([{ cls: 's-mod', label: 'when the stall starts' }, { cls: 's-thin', label: 'in cruise' }, { cls: 's-base', label: 'baseline, stall' }]),
    });
    drawWb(r, rb);
    drawVn(r, rb);
    drawTrim(r, rb);
    drawResponse(r, rb);
  }

  function vnCurves(r) {
    const v = r.vn, kt = (p) => [p[0] / KT, p[1]];
    const gust = [];
    for (let k = 0; k <= 40; k++) { const V = v.vd * k / 40; gust.push([V / KT, v.gustAt(V, 1)]); }
    const gustDn = gust.map(([x], k) => [x, v.gustAt(v.vd * k / 40, -1)]);
    return { env: v.env.map(kt), gust, gustDn };
  }
  function elevCurves(r) {
    const m = r.model, ac = m.ac, h = ac.altitude, S = ac.area;
    const vLo = Math.max(15, r.envCr.vs * 1.05), vHi = Math.max(vLo + 10, Math.min(V_MAXPLOT(r), 1.2 * ac.cruiseTAS));
    const xAt = (pct) => m.stab.xLeMac + pct / 100 * m.geom.mac - m.stab.xAc;
    const cgs = { cur: m.trim.d, fwd: xAt(m.wb.to.fwdLimit), aft: xAt(ac.cgAft) };
    const out = { cur: [], fwd: [], aft: [] };
    for (let k = 0; k <= 30; k++) {
      const V = vLo + (vHi - vLo) * k / 30, q = 0.5 * W.isa(h).rho * V * V, CL = m.W / (q * S);
      for (const key in cgs) out[key].push([V / KT, W.trimAt(m, CL, cgs[key]).elev / W.DEG]);
    }
    return out;
  }
  const V_MAXPLOT = (r) => (Number.isFinite(r.envCr.vmax) ? r.envCr.vmax : 1.5 * r.model.ac.cruiseTAS);
  function drawTrim(r, rb) {
    const c = elevCurves(r), b = elevCurves(rb);
    C.lineChart(document.getElementById('ch-trim'), {
      x: { label: 'True airspeed at cruise altitude (kt)' },
      y: { label: 'Elevator to trim (°, trailing edge down +)', max: Math.ceil(Math.max(...[c.fwd, c.aft, c.cur, b.cur].flat().map((p) => p[1]).filter(Number.isFinite))) + 5 },
      series: withBase([{ pts: b.cur, cls: 's-base' }, { pts: c.fwd, cls: 's-mod2' }, { pts: c.aft, cls: 's-thin' }, { pts: c.cur, cls: 's-mod' }]),
      hlines: [{ y: 0 }],
      marks: [{ x: current.cruiseTAS / KT, y: r.cruise.elevDeg, label: 'cruise', anchor: 'end' }],
      legend: withBase([{ cls: 's-mod', label: 'CG at take-off' }, { cls: 's-mod2', label: 'CG at forward limit' }, { cls: 's-thin', label: 'CG at aft limit' }, { cls: 's-base', label: 'baseline' }]),
    });
  }
  // free response of the linearised modes to a 5-kt speed disturbance and a 5° sideslip disturbance
  function response(r) {
    if (!r.dyn) return { u: [], b: [] };
    const sim = (A, x0, T, dt) => {
      const f = (x) => A.map((row) => row.reduce((s2, a, j) => s2 + a * x[j], 0));
      let x = x0.slice(); const out = [[0, x]];
      for (let t = dt; t <= T + 1e-9; t += dt) {
        const k1 = f(x), k2 = f(x.map((v, i) => v + dt / 2 * k1[i])), k3 = f(x.map((v, i) => v + dt / 2 * k2[i])), k4 = f(x.map((v, i) => v + dt * k3[i]));
        x = x.map((v, i) => v + dt / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
        out.push([t, x]);
      }
      return out;
    };
    const u = sim(r.dyn.Alon, [5 * KT, 0, 0, 0], 60, 0.02).filter((_, i) => i % 10 === 0).map(([t, x]) => [t, x[0] / KT]);
    const b = sim(r.dyn.Alat, [5 * W.DEG, 0, 0, 0], 60, 0.01).filter((_, i) => i % 10 === 0).map(([t, x]) => [t, x[0] / W.DEG]);
    return { u, b };
  }
  function drawResponse(r, rb) {
    const c = response(r), b = response(rb);
    const top = (list, floor) => { const m = Math.max(floor, ...list.flat().map((p) => Math.abs(p[1])).filter(Number.isFinite)); return Math.min(4 * floor, m); };
    const u = top([c.u, b.u], 5), v = top([c.b, b.b], 5), short = (pts) => pts.filter((p) => p[0] <= 20);
    C.lineChart(document.getElementById('ch-resp'), {
      x: { label: 'Time after the disturbance (s)', min: 0, max: 60 }, y: { label: 'Change of airspeed (kt)', min: -u, max: u },
      series: withBase([{ pts: b.u, cls: 's-base' }, { pts: c.u, cls: 's-mod' }]), hlines: [{ y: 0 }],
      legend: withBase([{ cls: 's-mod', label: 'this design' }, { cls: 's-base', label: 'baseline' }]),
    });
    C.lineChart(document.getElementById('ch-resp2'), {
      x: { label: 'Time after the disturbance (s)', min: 0, max: 20 }, y: { label: 'Sideslip (°)', min: -v, max: v },
      series: withBase([{ pts: short(b.b), cls: 's-base' }, { pts: short(c.b), cls: 's-mod' }]), hlines: [{ y: 0 }],
      legend: withBase([{ cls: 's-mod', label: 'this design' }, { cls: 's-base', label: 'baseline' }]),
    });
  }
  function drawWb(r, rb) {
    const w = r.model.wb, wb = rb.model.wb;
    const path = [[w.zfm.pct, w.zfm.m], [w.landing.pct, w.landing.m], [w.to.pct, w.to.m]];
    const xs = w.envelope.concat(wb.envelope, path).map((p) => p[0]).concat([r.model.stab.npPctMac]);
    const ms = w.envelope.concat(wb.envelope, path).map((p) => p[1]);
    C.lineChart(document.getElementById('ch-wb'), {
      x: { label: 'Centre of gravity (% MAC)', min: Math.floor(Math.min(...xs) / 5) * 5 - 5, max: Math.ceil(Math.max(...xs) / 5) * 5 + 5 },
      y: { label: 'Mass (kg)', min: Math.floor(Math.min(...ms) / 50) * 50, max: Math.ceil(Math.max(...ms) * 1.12 / 50) * 50 },
      series: withBase([{ pts: wb.envelope, cls: 's-base' }, { pts: w.envelope, cls: 's-mod2' }, { pts: path, cls: 's-mod' }]),
      vlines: [{ x: r.model.stab.npPctMac, cls: 'limit', label: 'neutral point' }],
      marks: [{ x: w.to.pct, y: w.to.m, label: 'take-off', anchor: 'start' }, { x: w.landing.pct, y: w.landing.m, cls: 'm-ink', label: 'landing', anchor: 'start' },
        { x: w.zfm.pct, y: w.zfm.m, cls: 'm-ink', label: 'zero fuel', anchor: 'end' }],
      legend: withBase([{ cls: 's-mod2', label: 'allowed area' }, { cls: 's-mod', label: 'burning fuel' }, { cls: 's-base', label: 'baseline' }]),
    });
  }
  function drawVn(r, rb) {
    const c = vnCurves(r), b = vnCurves(rb), v = r.vn;
    const yTop = Math.ceil(Math.max(v.nDesignPos, rb.vn.nDesignPos) + 1.2);
    const yBot = Math.floor(Math.min(v.nDesignNeg, rb.vn.nDesignNeg) - 0.3);
    C.lineChart(document.getElementById('ch-vn'), {
      x: { label: 'Equivalent airspeed (kt)', min: 0, max: Math.ceil(Math.max(v.vd, rb.vn.vd) / KT / 10) * 10 + 10 },
      y: { label: 'Load factor n (g)', min: yBot, max: yTop },
      series: withBase([{ pts: b.env, cls: 's-base' }, { pts: c.gust, cls: 's-thin' }, { pts: c.gustDn, cls: 's-thin' }, { pts: c.env, cls: 's-mod' }]),
      hlines: [{ y: 0 }],
      vlines: [{ x: v.va / KT, label: 'V_A' }, { x: v.vc / KT, label: 'V_C' }, { x: v.vd / KT, label: 'V_D' }],
      marks: [{ x: v.vs1 / KT, y: 1, cls: 'm-ink', label: 'stall V_S1', anchor: 'start' }, { x: v.vc / KT, y: v.gust.vc.up, cls: 'm-ink', label: 'gust ' + v.gust.vc.up.toFixed(2) + ' g', anchor: 'end' }],
      legend: withBase([{ cls: 's-mod', label: 'manoeuvres' }, { cls: 's-thin', label: 'gusts, 50 ft/s to V_C and 25 ft/s at V_D' }, { cls: 's-base', label: 'baseline' }]),
    });
  }

  // ------------------------------------------------------------- 3D view
  let scene = null;
  try {
    scene = createScene(document.getElementById('stage'), document.getElementById('labels'));
  } catch (e) {
    document.getElementById('stage').innerHTML = '<p class="no3d">This browser cannot draw the 3D view because WebGL is off. The numbers and charts here still work. To see the hangar, switch on hardware acceleration in the browser settings.</p>';
  }
  const segOn = (sel, btn) => document.querySelectorAll(sel).forEach((b) => b.classList.toggle('on', b === btn));
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { segOn('[data-view]', b); scene && scene.setView(b.dataset.view); }));
  document.querySelectorAll('[data-lift]').forEach((b) => b.addEventListener('click', () => { segOn('[data-lift]', b); scene && scene.setOption('liftMode', b.dataset.lift); }));
  document.getElementById('opt-ghost').addEventListener('change', (e) => scene && scene.setOption('ghost', e.target.checked));
  document.getElementById('opt-markers').addEventListener('change', (e) => scene && scene.setOption('markers', e.target.checked));

  // ------------------------------------------------------- mode animation
  const R2D = 180 / Math.PI;
  // ref: index of the reference state (lon u,w,q,theta; lat beta,p,r,phi); amp(V) in SI
  const MODES = {
    sp: { name: 'Short period', lon: true, ref: 1, amp: (V) => V * 3 / R2D, refTxt: 'α = 3°', view: 'side',
      vals: [['α', (x) => x.alpha * R2D, '°', 2], ['θ', (x) => x.theta * R2D, '°', 2], ['q', (x) => x.q * R2D, '°/s', 1], ['Δh', (x) => x.h, 'm', 2]],
      plot: [['α', (x) => x.alpha], ['θ', (x) => x.theta]] },
    ph: { name: 'Phugoid', lon: true, ref: 0, amp: () => 5 * KT, refTxt: 'Δu = 5 kt', view: 'side',
      vals: [['Δu', (x) => x.u / KT, 'kt', 2], ['θ', (x) => x.theta * R2D, '°', 2], ['Δh', (x) => x.h, 'm', 1], ['α', (x) => x.alpha * R2D, '°', 2]],
      plot: [['Δu', (x) => x.u], ['Δh', (x) => x.h]] },
    dr: { name: 'Dutch roll', lon: false, ref: 0, amp: () => 5 / R2D, refTxt: 'β = 5°', view: 'iso',
      vals: [['β', (x) => x.beta * R2D, '°', 2], ['φ', (x) => x.phi * R2D, '°', 2], ['ψ', (x) => x.psi * R2D, '°', 2], ['r', (x) => x.r * R2D, '°/s', 1]],
      plot: [['β', (x) => x.beta], ['φ', (x) => x.phi]] },
    roll: { name: 'Roll mode', lon: false, ref: 3, amp: () => 15 / R2D, refTxt: 'φ = 15°', view: 'front',
      vals: [['φ', (x) => x.phi * R2D, '°', 2], ['p', (x) => x.p * R2D, '°/s', 1], ['β', (x) => x.beta * R2D, '°', 3], ['ψ', (x) => x.psi * R2D, '°', 2]],
      plot: [['φ', (x) => x.phi], ['p', (x) => x.p]] },
    spiral: { name: 'Spiral', lon: false, ref: 3, amp: () => 15 / R2D, refTxt: 'φ = 15°', view: 'iso',
      vals: [['φ', (x) => x.phi * R2D, '°', 2], ['ψ', (x) => x.psi * R2D, '°', 1], ['β', (x) => x.beta * R2D, '°', 2], ['y', (x) => x.y, 'm', 0]],
      plot: [['φ', (x) => x.phi], ['ψ', (x) => x.psi]] },
  };
  // The picture is taken from an aircraft that flies alongside at the trimmed speed. What is left of the motion is drawn to the
  // first of these scales that keeps the aircraft near the middle; one that flies off for good is followed instead.
  const DRAWN = [1, 1 / 2, 1 / 5, 1 / 10, 1 / 20], ROOM = { along: 0.4, across: 0.3 };   // of the length, and of the span
  const SPEEDS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50];
  function modeWindow(m) {
    const s = m.re, osc = m.im > 0, P = osc ? 2 * Math.PI / m.im : 0;
    if (s < 0) return osc ? Math.max(P, Math.min(3 * P, Math.log(20) / -s)) : 3 / -s;
    if (s > 0) return osc ? Math.max(P, Math.min(3 * P, Math.log(4) / s)) : Math.log(4) / s;
    return osc ? 3 * P : 30;
  }
  /** The motion over the time T. One that does not swing starts from heading, track and height zero, and its track follows the heading. */
  function motionOf(d, key, M, T) {
    const at = W.modeHistory(d, key, M.amp(d.V), M.ref); if (d[key].im > 0) return at;
    const N = 400, a = at(0), side = [0], off = (t) => { const x = at(t); return M.lon ? 0 : Math.sin(x.psi - a.psi + x.beta); };
    for (let i = 1; i <= N; i++) side.push(side[i - 1] + d.V * T / N * (off(T * (i - 1) / N) + off(T * i / N)) / 2);
    return (t) => { const x = at(t), k = Math.min(N - 1e-9, Math.max(0, t / T * N)), i = Math.floor(k); return M.lon ? Object.assign(x, { h: x.h - a.h, x: x.x - a.x }) : Object.assign(x, { psi: x.psi - a.psi, y: side[i] + (side[i + 1] - side[i]) * (k - i) }); };
  }
  const player = (function () {
    const sel = document.getElementById('mode-sel'), btnPlay = document.getElementById('mode-play'), btnRe = document.getElementById('mode-restart');
    const panel = document.getElementById('modepanel'), cvs = document.getElementById('mp-trace'), ctx = cvs.getContext('2d');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let key = '', res = null, H = null, T = 1, speed = 1, t = 0, playing = !reduce, last = 0, hold = 0, trace = null, raf = 0, drawn = 1;
    function setPlaying(p) {
      playing = p; btnPlay.classList.toggle('paused', !p); btnPlay.setAttribute('aria-label', p ? 'Pause' : 'Play');
      if (p) loop();
    }
    function build() {
      const M = MODES[key], d = res && res.dyn;
      if (!M || !d) { H = null; return; }
      const m = d[key];
      T = modeWindow(m); H = motionOf(d, key, M, T);
      const want = T / 8; speed = SPEEDS.reduce((b, v) => (Math.abs(Math.log(v / want)) < Math.abs(Math.log(b / want)) ? v : b), 1);
      // trace samples, each variable scaled to its own peak
      const N = 240, xs = Array.from({ length: N + 1 }, (_, i) => T * i / N), st = xs.map(H);
      trace = M.plot.map(([lbl, f]) => { const ys = st.map(f), pk = Math.max(...ys.map(Math.abs)) || 1; return { lbl, ys: ys.map((y) => y / pk), pk }; });
      const a = current, far = Math.max(...st.map((x) => (M.lon ? Math.hypot(x.h, x.x) : Math.abs(x.y)))); drawn = DRAWN.find((k) => far * k <= (M.lon ? ROOM.along * a.fusLength : ROOM.across * a.span)) || 0;
      scene && scene.setMotion({ V: d.V, poses: xs.filter((_, i) => i % 8 === 0).map(poseAt) });
      const stab = m.re < 0 ? 'stable' : m.re > 0 ? 'unstable' : 'neutral';
      const eig = m.im > 0 ? `λ = ${m.re.toFixed(3)} ± ${m.im.toFixed(3)}i · T ${m.period.toFixed(m.period < 10 ? 2 : 1)} s · ζ ${m.zeta.toFixed(3)}`
        : `λ = ${m.re.toFixed(m.re > -0.1 ? 4 : 2)} · ${m.re < 0 ? 'τ ' + m.tau.toFixed(m.tau < 1 ? 3 : 1) + ' s' : 'doubles in ' + secs(m.tDouble)}`;
      document.getElementById('mp-name').textContent = M.name;
      document.getElementById('mp-eig').textContent = eig + ' · ' + stab;
      document.getElementById('mp-keys').innerHTML = trace.map((tr, i) => `<span class="k${i}">${tr.lbl}</span>`).join('') + '<span class="kn">each trace scaled to its own peak</span>';
    }
    function poseAt(t) { const x = H(t), k = drawn; return MODES[key].lon ? { t, theta: x.theta, phi: 0, psi: 0, fwd: x.x * k, right: 0, up: x.h * k } : { t, theta: 0, phi: x.phi, psi: x.psi, fwd: 0, right: x.y * k, up: 0 }; }
    function draw() {
      const w = cvs.width, h = cvs.height, pad = 4;
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = '#46543f'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, h / 2 + 0.5); ctx.lineTo(w, h / 2 + 0.5); ctx.stroke();
      ['#c5cd4d', '#8fc1e6'].forEach((col, i) => {
        const tr = trace[i]; if (!tr) return;
        ctx.strokeStyle = col; ctx.lineWidth = i ? 1.4 : 1.8; ctx.setLineDash(i ? [4, 3] : []); ctx.beginPath();
        tr.ys.forEach((y, k) => { const X = k / (tr.ys.length - 1) * w, Y = h / 2 - y * (h / 2 - pad); k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
        ctx.stroke();
      });
      ctx.setLineDash([]);
      const cx = Math.min(1, t / T) * w;
      ctx.strokeStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(cx + 0.5, 0); ctx.lineTo(cx + 0.5, h); ctx.stroke();
    }
    function show() {
      if (!H) return;
      const M = MODES[key], x = H(t);
      scene && scene.setPose(poseAt(t));
      document.getElementById('mp-vals').innerHTML = '<tr>' + M.vals.map(([l, f, u, dg]) => `<th>${l}</th><td>${f(x).toFixed(dg)}<span>${u}</span></td>`).join('') + '</tr>';
      document.getElementById('mp-note').textContent = `t = ${t.toFixed(t < 10 ? 2 : 1)} s of ${T.toFixed(T < 10 ? 2 : 0)} s · playback ×${speed} · start ${M.refTxt} · controls fixed, linear · ${drawn === 1 ? 'displacements drawn to scale' : drawn ? `displacements drawn at 1/${Math.round(1 / drawn)}` : 'the view follows the aircraft'}`;
      draw();
    }
    function loop() {
      cancelAnimationFrame(raf); last = performance.now();
      const step = (now) => {
        if (!playing || !H) return;
        const dt = Math.min(0.1, (now - last) / 1000); last = now;
        if (hold > 0) { hold -= dt; if (hold <= 0) t = 0; } else { t += dt * speed; if (t >= T) { t = T; hold = 1.2; } }
        show(); raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }
    function select(k) {
      key = k; t = 0; hold = 0;
      panel.hidden = !k; btnPlay.disabled = btnRe.disabled = !k; ['opt-ghost', 'opt-markers'].forEach((id) => { document.getElementById(id).disabled = !!k; });   // both belong to the parked aircraft
      if (!k) { cancelAnimationFrame(raf); H = null; scene && scene.setPose(null); return; }
      build(); show();
      const v = MODES[k].view; scene && scene.setView(v);
      document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
      if (playing) loop();
    }
    sel.addEventListener('change', () => select(sel.value));
    btnPlay.addEventListener('click', () => setPlaying(!playing));
    btnRe.addEventListener('click', () => { t = 0; hold = 0; show(); });
    btnPlay.classList.toggle('paused', !playing); btnPlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    return {
      refresh(r) {
        res = r; sel.disabled = !r.dyn;
        sel.title = r.dyn ? '' : 'Modes unavailable: the cruise point is not flyable';
        if (!r.dyn && key) { sel.value = ''; select(''); return; }
        if (key) { build(); t = Math.min(t, T); show(); }
      },
      stop() { if (key) { sel.value = ''; select(''); } },
      /** Stand still at a share of the motion, 0 to 1. For the tests. */
      seek(f) { setPlaying(false); hold = 0; t = f * T; show(); return H && H(t); },
    };
  })();

  // mode shapes: eigenvector components in engineering units, phase relative to the reference state
  function drawModeShapes(r) {
    const host = document.getElementById('modeshapes');
    if (!r.dyn) { host.innerHTML = '<tbody><tr><td>Modes unavailable: the cruise point is not flyable.</td></tr></tbody>'; return; }
    const d = r.dyn, V = d.V;
    const LON = [['Δu', KT, 'kt'], ['α', V / R2D, '°'], ['q', 1 / R2D, '°/s'], ['θ', 1 / R2D, '°']];
    const LAT = [['β', 1 / R2D, '°'], ['p', 1 / R2D, '°/s'], ['r', 1 / R2D, '°/s'], ['φ', 1 / R2D, '°']];
    let h = '<thead><tr><th scope="col">Mode</th><th scope="col">Eigenvalue (1/s)</th><th scope="col">Components: magnitude ∠ phase</th></tr></thead><tbody>';
    Object.entries(MODES).forEach(([k, M]) => {
      const m = d[k], v = m.vec, ref = v[M.ref], sc = M.amp(V);
      const units = M.lon ? LON : LAT;
      const comps = v.map((z, i) => {
        const rel = [(z[0] * ref[0] + z[1] * ref[1]) / (ref[0] ** 2 + ref[1] ** 2), (z[1] * ref[0] - z[0] * ref[1]) / (ref[0] ** 2 + ref[1] ** 2)];
        const mag = Math.hypot(rel[0], rel[1]) * sc / units[i][1], ph = Math.round(Math.atan2(rel[1], rel[0]) * R2D) === -180 ? 180 : Math.atan2(rel[1], rel[0]) * R2D;
        return `${units[i][0]} ${mag < 0.01 ? mag.toExponential(1) : mag.toFixed(mag < 1 ? 3 : 2)} ${units[i][2]} ∠ ${Math.round(ph)}°`;
      }).join('  ·  ');
      const lam = m.im > 0 ? `${m.re.toFixed(3)} ± ${m.im.toFixed(3)}i` : m.re.toFixed(4);
      h += `<tr><td>${M.name}</td><td class="num">${lam}</td><td>${comps}</td></tr>`;
    });
    host.innerHTML = h + '</tbody>';
  }

  // ---------------------------------------------------------- trade studies
  const trade = (function () {
    const $ = (id) => document.getElementById(id);
    const NUMF = FIELDS.filter((f) => !f.text && !f.bool);
    const OUTS = ROWS.map((r, i) => ({ r, i })).filter((o) => !o.r.g && !o.r.txt);
    const groupOf = (() => { const g = {}; let cur = ''; ROWS.forEach((r, i) => { if (r.g) cur = r.g; else g[i] = cur; }); return g; })();
    const outLabel = (o) => o.r.l + (o.r.u ? ` (${o.r.u})` : '');
    const inLabel = (f) => f.label + (f.unit ? ` (${f.unit})` : '');
    const findOut = (prefix) => OUTS.find((o) => o.r.l.startsWith(prefix));
    let lastRes = null, prStale = true;

    function fillInputs(sel, k0) {
      sel.innerHTML = GROUPS.map((g) => `<optgroup label="${g.title}">` + g.fields.filter((f) => !f.text && !f.bool).map((f) => `<option value="${f.k}"${f.k === k0 ? ' selected' : ''}>${plain(inLabel(f))}</option>`).join('') + '</optgroup>').join('');
    }
    function fillOutputs(sel, i0, allowNone) {
      let h = allowNone ? '<option value="">None</option>' : '', g = '';
      OUTS.forEach((o) => {
        if (groupOf[o.i] !== g) { if (g) h += '</optgroup>'; g = groupOf[o.i]; h += `<optgroup label="${g}">`; }
        h += `<option value="${o.i}"${o.i === i0 ? ' selected' : ''}>${plain(outLabel(o))}</option>`;
      });
      sel.innerHTML = h + '</optgroup>';
    }
    const fieldOf = (k) => NUMF.find((f) => f.k === k);
    function defaultRange(k, lo, hi) {
      const f = fieldOf(k), v = display(f, current[k]);
      let a = v === 0 ? f.min : v * 0.8, b = v === 0 ? f.max : v * 1.2;
      if (a > b) [a, b] = [b, a];
      a = Math.max(f.min, a); b = Math.min(f.max, b);
      const dp = Math.max(0, -Math.floor(Math.log10(f.step || 0.01)));
      lo.value = +a.toFixed(dp); hi.value = +b.toFixed(dp);
    }
    // evaluate one design; returns analyse result or null
    function evalDesign(over) {
      const a = Object.assign(clone(current), over);
      try { return { r: W.analyse(a), a }; } catch (e) { return null; }
    }
    const outVal = (o, e) => { if (!e) return NaN; try { const v = o.r.f(e.r, e.a); return Number.isFinite(v) ? v : NaN; } catch (err) { return NaN; } };
    // run a list of jobs in small slices so the page stays responsive
    function runJobs(jobs, prog, done) {
      const out = new Array(jobs.length); let i = 0; const t0 = performance.now();
      const step = () => {
        const tEnd = performance.now() + 40;
        while (i < jobs.length && performance.now() < tEnd) { out[i] = jobs[i](); i++; }
        prog.textContent = i < jobs.length ? `Computing ${i} / ${jobs.length}…` : `${jobs.length} analyses in ${((performance.now() - t0) / 1000).toFixed(1)} s`;
        if (i < jobs.length) setTimeout(step, 0); else done(out);
      };
      prog.textContent = `Computing 0 / ${jobs.length}…`; setTimeout(step, 0);
    }
    const linspace = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));
    /** The two ends of a study: { ends, note }, or { fault } when there is nothing to vary. Boxes keep what was typed until the ends are good. */
    function readRange(lo, hi, f) {
      const a = parseFloat(lo.value), b = parseFloat(hi.value), into = (v) => Math.max(f.min, Math.min(f.max, v)), ends = [into(a), into(b)], all = `${f.min} to ${f.max}${f.unit ? ' ' + f.unit : ''}`;
      if (!Number.isFinite(a) || !Number.isFinite(b)) return { fault: `Enter two numbers for ${plain(f.label)}.` };
      if (a === b) return { fault: `Enter two different values for ${plain(f.label)}.` };
      if (ends[0] === ends[1]) return { fault: `${plain(f.label)} goes from ${all}. Both of your values end up at ${ends[0]}, so there is nothing to compare.` };
      lo.value = ends[0]; hi.value = ends[1]; return { ends, note: ends[0] !== a || ends[1] !== b ? ` · ${plain(f.label)} only goes from ${all}` : '' };
    }
    /** Says why a study did not run, and that the charts on the page are older. */
    const refuse = (prog, why, old) => { prog.textContent = why + (old ? ' The charts still show the study before.' : ''); };

    // ------- sweep
    function runSweep() {
      const f = fieldOf($('sw-in').value), rg = readRange($('sw-lo'), $('sw-hi'), f), old = !!$('sw-figs').firstChild;
      if (rg.fault) { refuse($('sw-prog'), rg.fault, old); return; }
      const outs = ['sw-o1', 'sw-o2', 'sw-o3', 'sw-o4'].map((id) => $(id).value).filter((v) => v !== '').map((v) => OUTS.find((o) => o.i === +v));
      if (!outs.length) { refuse($('sw-prog'), 'Choose at least one output.', old); return; }
      const xs = linspace(rg.ends[0], rg.ends[1], +$('sw-n').value), sc = f.scale || 1;
      $('sw-run').disabled = true;
      runJobs(xs.map((x) => () => evalDesign({ [f.k]: x * sc })), $('sw-prog'), (res) => {
        $('sw-run').disabled = false; $('sw-prog').textContent += rg.note;
        const xNow = display(f, current[f.k]);
        $('sw-figs').innerHTML = outs.map((o, j) => `<figure><figcaption>${C.html(outLabel(o))}</figcaption><svg id="sw-ch${j}" class="chart"></svg></figure>`).join('');
        outs.forEach((o, j) => {
          const pts = xs.map((x, k) => [x, outVal(o, res[k])]);
          if (!baseResult) baseResult = W.analyse(baseline); // another aircraft was chosen a moment ago
          const yb = o.r.f(baseResult, baseline);
          C.lineChart($('sw-ch' + j), {
            x: { label: inLabel(f) }, y: { label: o.r.u || 'value' },
            series: [{ pts, cls: 's-mod' }],
            marks: pts.filter((p) => Number.isFinite(p[1])).map((p) => ({ x: p[0], y: p[1], cls: 'm-small' })),
            vlines: xNow >= Math.min(...xs) && xNow <= Math.max(...xs) ? [{ x: xNow, label: 'current' }] : [],
            hlines: Number.isFinite(yb) ? [{ y: yb, label: 'baseline' }] : [],
          });
        });
      });
    }

    // ------- carpet
    function runCarpet() {
      const fa = fieldOf($('cp-a').value), fb = fieldOf($('cp-b').value);
      const old = !!$('ch-carpet').firstChild;
      if (fa === fb) { refuse($('cp-prog'), 'Choose two different inputs.', old); return; }
      const ra = readRange($('cp-alo'), $('cp-ahi'), fa), rb = readRange($('cp-blo'), $('cp-bhi'), fb);
      if (ra.fault || rb.fault) { refuse($('cp-prog'), ra.fault || rb.fault, old); return; }
      const n = +$('cp-n').value, A = linspace(ra.ends[0], ra.ends[1], n), B = linspace(rb.ends[0], rb.ends[1], n);
      const ox = OUTS.find((o) => o.i === +$('cp-x').value), oy = OUTS.find((o) => o.i === +$('cp-y').value);
      const jobs = []; A.forEach((a) => B.forEach((b) => jobs.push(() => evalDesign({ [fa.k]: a * (fa.scale || 1), [fb.k]: b * (fb.scale || 1) }))));
      $('cp-run').disabled = true;
      runJobs(jobs, $('cp-prog'), (res) => {
        $('cp-run').disabled = false; $('cp-prog').textContent += ra.note + rb.note;
        const P = (i, j) => { const e = res[i * n + j]; return [outVal(ox, e), outVal(oy, e)]; };
        // Keep the precision of the actual levels, including intermediate half steps.
        const labels = values => {
          for (let digits = 0; digits <= 12; digits++) {
            const shown = values.map(v => +v.toFixed(digits));
            if (new Set(shown).size === values.length &&
                shown.every((v, i) => Math.abs(v - values[i]) <= 8 * Number.EPSILON * Math.max(1, Math.abs(v)))) return shown;
          }
          return values;
        };
        const labelA = labels(A), labelB = labels(B);
        const series = [], marks = [], missing = [];
        const curve = (pts, cls, label, anchor) => {
          series.push({ pts, cls });
          const usable = pts.filter(p => p.every(Number.isFinite));
          const point = anchor === 'start' ? usable.at(-1) : usable[0];
          if (point) marks.push({ x: point[0], y: point[1], cls: 'm-none', label, anchor });
          else missing.push(label);
        };
        A.forEach((_, i) => curve(B.map((_, j) => P(i, j)), 's-mod', `${fa.label.split(' (')[0]} ${labelA[i]}`, 'start'));
        B.forEach((_, j) => curve(A.map((_, i) => P(i, j)), 's-base', `${fb.label.split(' (')[0]} ${labelB[j]}`, 'end'));
        const cx = outVal(ox, { r: lastRes, a: current }), cy = outVal(oy, { r: lastRes, a: current });
        if (Number.isFinite(cx) && Number.isFinite(cy)) marks.push({ x: cx, y: cy, cls: 'm-ink', label: 'current design', anchor: 'start' });
        const all = series.slice(0,n).flatMap(sr => sr.pts).filter(p => p.every(Number.isFinite));
        if (!all.length) { refuse($('cp-prog'), 'No valid points for these inputs and axes.', old); return; }
        if (all.length < jobs.length) $('cp-prog').textContent += ` · ${all.length} of ${jobs.length} points plotted`;
        if (missing.length) $('cp-prog').textContent += ' · no valid points for ' + missing.join(', ');
        $('cp-cap').innerHTML = C.html(`${outLabel(oy)} against ${outLabel(ox)}`);
        const xl = Math.min(...all.map((p) => p[0])), xh = Math.max(...all.map((p) => p[0])), yl = Math.min(...all.map((p) => p[1])), yh = Math.max(...all.map((p) => p[1]));
        const dx = (xh - xl) || 1, dy = (yh - yl) || 1;
        C.lineChart($('ch-carpet'), {
          h: 400, x: { label: outLabel(ox), min: xl - 0.16 * dx, max: xh + 0.16 * dx }, y: { label: outLabel(oy), min: yl - 0.08 * dy, max: yh + 0.12 * dy }, series, marks,
          legend: [{ cls: 's-mod', label: 'constant ' + fa.label.split(' (')[0].toLowerCase() }, { cls: 's-base', label: 'constant ' + fb.label.split(' (')[0].toLowerCase() }],
        });
      });
    }

    // ------- payload-range
    function drawPR() {
      if ($('pane-trade').hidden) { prStale = true; return; }
      prStale = false;
      let pr; try { pr = W.payloadRange(current); } catch (e) { return; }
      const line = (arr) => arr.map((p) => [p.range, p.payload]).filter((p) => Number.isFinite(p[0]));
      const marks = [];
      if (Number.isFinite(pr.current.range)) marks.push({ x: pr.current.range, y: pr.current.payload, cls: 'm-ink', label: 'current loading', anchor: 'end' });
      if (Number.isFinite(pr.pilotOnly.range)) marks.push({ x: pr.pilotOnly.range, y: pr.pilotOnly.payload, label: 'pilot only', anchor: 'end' });
      C.lineChart($('ch-pr'), {
        x: { label: 'Range at cruise, reserve kept (nm)', min: 0 }, y: { label: 'Payload (kg)', min: 0, max: pr.pMax * 1.3 },
        series: [{ pts: line(pr.mtowLine), cls: 's-mod' }, { pts: line(pr.capLine), cls: 's-mod2' }],
        marks, legend: [{ cls: 's-mod', label: 'at maximum take-off mass' }, { cls: 's-mod2', label: 'tanks full' }],
      });
      const row = (l, p) => `<tr><td>${l}</td><td class="num">${p.payload.toFixed(0)}</td><td class="num">${p.fuel.toFixed(0)}</td><td class="num">${Number.isFinite(p.range) ? p.range.toFixed(0) : '—'}</td></tr>`;
      const m0 = pr.mtowLine[0], m1 = pr.mtowLine[pr.mtowLine.length - 1];
      $('prtable').innerHTML = '<thead><tr><th>Point</th><th>Payload (kg)</th><th>Fuel (kg)</th><th>Range (nm)</th></tr></thead><tbody>' +
        row('Max payload at MTOW, reserve fuel only', m0) + row(pr.capLine.length ? 'Full tanks at MTOW' : 'Max fuel at MTOW (tanks not full)', m1) +
        row('Pilot only (77 kg)', pr.pilotOnly) + row('Current loading', pr.current) + '</tbody>';
    }

    // ------- variants
    const VKEY = 'ww-variants';
    const load = () => { try { return JSON.parse(localStorage.getItem(VKEY)) || []; } catch (e) { return []; } };
    const store = (v) => { try { localStorage.setItem(VKEY, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } };
    const vCache = new Map();
    const VM = [
      ['Take-off mass', 'kg', 1, (r) => r.model.mass],
      ['Clean stall speed', 'KEAS', 1, (r) => r.envSL.vsEAS / KT],
      ['Max climb, sea level', 'ft/min', 0, (r) => r.envSL.rocMax * FPM],
      ['Service ceiling', 'ft', 0, (r) => r.ceil.service / FT, OVER_FT],
      ['Cruise L/D', '', 2, (r) => r.cruise.LD],
      ['Range at cruise', 'nm', 0, (r) => r.range.rangeCruise / 1852],
      ['Take-off over 50 ft', 'ft', 0, (r) => r.field.takeoff.total / FT],
      ['Landing over 50 ft', 'ft', 0, (r) => r.field.landing.total / FT],
      ['Static margin', '% MAC', 1, (r) => r.model.stab.SM * 100],
      ['Dutch roll damping', 'ζ', 3, (r) => (r.dyn ? r.dyn.dr.zeta : NaN)],
      ['Phugoid damping', 'ζ', 3, (r) => (r.dyn ? r.dyn.ph.zeta : NaN)],
      ['Checks raised', '', 0, (r) => r.warnings.length],
    ];
    function resultOf(v) {
      const key = JSON.stringify(v.values);
      if (!vCache.has(key)) { let r = null; try { r = W.analyse(v.values); } catch (e) { /* invalid */ } vCache.set(key, r); }
      return vCache.get(key);
    }
    const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function drawVariants() {
      const vs = load();
      const cols = [{ name: 'Baseline', r: baseResult }, ...vs.map((v, i) => ({ name: v.name, r: resultOf(v), i, preset: v.preset })), { name: 'Current', r: lastRes }];
      let h = '<thead><tr><th scope="col">Quantity</th>' + cols.map((c) => `<th scope="col" class="num">${esc(c.name)}${c.i != null && c.preset !== presetKey ? `<span class="vp">${esc((PRESETS[c.preset] || {}).name || c.preset).replace(/\s*\(.*$/, '')}</span>` : ''}</th>`).join('') + '</tr></thead><tbody>';
      VM.forEach(([l, u, d, f, over]) => {
        h += `<tr><td>${l}${u ? ` <span class="unit">${u}</span>` : ''}</td>` + cols.map((c) => { let v = NaN; try { v = c.r ? f(c.r) : NaN; } catch (e) { /* n/a */ } return `<td class="num">${Number.isFinite(v) ? v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }) : (v === Infinity && over) || '—'}</td>`; }).join('') + '</tr>';
      });
      if (vs.length) h += '<tr class="vact"><td></td><td></td>' + vs.map((v, i) => `<td class="num"><button type="button" class="lbtn" data-load="${i}">Load</button> <button type="button" class="lbtn" data-del="${i}" aria-label="Delete ${esc(v.name)}">Delete</button></td>`).join('') + '<td></td></tr>';
      else h += `<tr><td colspan="${cols.length + 1}" class="fine">No saved variants yet. Change the design, name it above and save it to compare.</td></tr>`;
      $('vartable').innerHTML = h + '</tbody>';
    }
    $('vartable').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const vs = load();
      if (b.dataset.del != null) { vs.splice(+b.dataset.del, 1); store(vs); drawVariants(); return; }
      const v = vs[+b.dataset.load]; if (!v) return;
      if (v.preset !== presetKey && PRESETS[v.preset]) { presetKey = v.preset; presetSel.value = v.preset; baseline = clone(PRESETS[v.preset]); baseResult = null; }
      current = Object.assign(clone(baseline), v.values); syncInputs(); schedule();
    });
    $('var-save').addEventListener('click', () => {
      const vs = load(), nm = $('var-name').value.trim() || `Variant ${vs.length + 1}`;
      vs.push({ name: nm, preset: presetKey, values: clone(current) }); store(vs); $('var-name').value = ''; drawVariants();
    });

    // ------- setup
    fillInputs($('sw-in'), 'span'); fillInputs($('cp-a'), 'span'); fillInputs($('cp-b'), 'area');
    const pick = (p) => (findOut(p) || OUTS[0]).i;
    fillOutputs($('sw-o1'), pick('Stall speed, clean'), false);
    fillOutputs($('sw-o2'), pick('Max rate of climb'), true);
    fillOutputs($('sw-o3'), pick('Range at the cruise'), true);
    fillOutputs($('sw-o4'), pick('Take-off distance over 50'), true);
    fillOutputs($('cp-x'), pick('Stall speed, clean'), false);
    fillOutputs($('cp-y'), pick('Range at the cruise'), false);
    const syncRanges = () => { defaultRange($('sw-in').value, $('sw-lo'), $('sw-hi')); defaultRange($('cp-a').value, $('cp-alo'), $('cp-ahi')); defaultRange($('cp-b').value, $('cp-blo'), $('cp-bhi')); };
    $('sw-in').addEventListener('change', () => defaultRange($('sw-in').value, $('sw-lo'), $('sw-hi')));
    $('cp-a').addEventListener('change', () => defaultRange($('cp-a').value, $('cp-alo'), $('cp-ahi')));
    $('cp-b').addEventListener('change', () => defaultRange($('cp-b').value, $('cp-blo'), $('cp-bhi')));
    $('sw-run').addEventListener('click', runSweep);
    $('cp-run').addEventListener('click', runCarpet);
    presetSel.addEventListener('change', () => setTimeout(syncRanges, 0));
    let rangesSet = false, doneFor = '', later = 0;
    // both studies follow the design while the tab is open, so there is never an empty chart
    function studies() {
      clearTimeout(later);
      if ($('pane-trade').hidden || !lastRes) return;
      later = setTimeout(() => {
        const key = JSON.stringify(current);
        if (key === doneFor || $('sw-run').disabled || $('cp-run').disabled) return;
        doneFor = key; runSweep(); runCarpet();
      }, doneFor ? 700 : 0);
    }
    return {
      refresh(r) { lastRes = r; if (!rangesSet) { syncRanges(); rangesSet = true; } drawPR(); drawVariants(); studies(); },
      shown() { if (prStale) drawPR(); studies(); },
    };
  })();

  // analysis tabs (WAI-ARIA tabs pattern, automatic activation)
  const tabs = [...document.querySelectorAll('[role=tab]')];
  function selectTab(t, focus) {
    tabs.forEach((b) => {
      const on = b === t;
      b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1;
      document.getElementById(b.getAttribute('aria-controls')).hidden = !on;
    });
    if (t.id === 'tab-trade') trade.shown();
    document.querySelector('.dock .only').hidden = t.id === 'tab-trade' || t.id === 'tab-val';
    if (focus) t.focus();
    // if the tab bar is pinned (dock scrolled past), bring the new pane's top into view
    const dock = document.querySelector('.dock'), bar = document.querySelector('.topbar');
    if (initDone && dock.getBoundingClientRect().top < bar.offsetHeight) dock.scrollIntoView({ block: 'start' });
    try { localStorage.setItem('ww-tab', t.id); } catch (e) { /* storage unavailable */ }
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => selectTab(t));
    t.addEventListener('keydown', (e) => {
      const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (k) { e.preventDefault(); selectTab(tabs[(i + k + tabs.length) % tabs.length], true); }
      if (e.key === 'Home') { e.preventDefault(); selectTab(tabs[0], true); }
      if (e.key === 'End') { e.preventDefault(); selectTab(tabs[tabs.length - 1], true); }
    });
  });
  let initDone = false;
  try { const saved = document.getElementById(localStorage.getItem('ww-tab')); if (saved && tabs.includes(saved)) selectTab(saved); } catch (e) { /* ignore */ }
  initDone = true;
  document.getElementById('opt-changed').addEventListener('change', (e) => document.querySelector('.dock').classList.toggle('only-changed', e.target.checked));

  // -------------------------------------------- validation against handbook
  function drawValidation() {
    const POH = window.WW_POH, VAL = window.WW_VAL, host = document.getElementById('validation');
    if (!POH || !VAL || !host) return;
    let v;
    try { v = VAL.compare(W, PRESETS.trainer4, POH); } catch (e) { host.querySelector('.fine').textContent = 'Validation could not run: ' + e.message; return; }
    const sl = v.climb[0];
    const rows = [
      ['Propeller power coefficient C_P(J)', 'calibrated', `${v.cp.length} points`, `rms ${v.rms.cpPct.toFixed(1)} %`],
      ['Cruise true airspeed', 'calibrated', `${v.cruise.length} points, 2,000–12,000 ft`, `rms ${v.rms.kt.toFixed(1)} kt`],
      ['Cruise shaft power', 'predicted', `${v.cruise.length} points`, `rms ${v.rms.mcp.toFixed(1)} % MCP`],
      ['Cruise fuel flow', 'consistency', 'bsfc taken from the handbook', `rms ${v.rms.gph.toFixed(2)} US gal/h`],
      ['Max rate of climb, sea level', 'predicted', `POH ${sl.fpmP} ft/min`, `model ${sl.fpmBest.toFixed(0)} ft/min (${((sl.fpmBest / sl.fpmP - 1) * 100).toFixed(0)} %)`],
      ['Max rate of climb, 2,000–12,000 ft', 'predicted', `${v.climb.length - 1} points`, `rms ${v.rms.fpm.toFixed(0)} ft/min, model high`],
      ['Service ceiling', 'predicted', `POH ${v.ceiling.poh.toLocaleString()} ft`, `model ${Math.round(v.ceiling.model).toLocaleString()} ft (${((v.ceiling.model / v.ceiling.poh - 1) * 100).toFixed(0)} %)`],
      ['Clean stall speed', 'predicted', `POH ${v.stall.poh} KCAS`, `model ${v.stall.model.toFixed(1)} KEAS (${((v.stall.model / v.stall.poh - 1) * 100).toFixed(0)} %)`],
      ['Full-throttle static engine speed', 'calibrated', `POH approx. 2,300–2,400 rpm`, `model ${v.staticRpm.model.toFixed(0)} rpm (sets blade chord)`],
      ['Limit load factors', 'predicted', `POH +${v.limits.poh.nPos} / ${v.limits.poh.nNeg} g`, `FAR 23.337 +${v.limits.nPos.toFixed(2)} / ${v.limits.nNeg.toFixed(2)} g`],
      ['V_C (FAR 23.335 min.) vs V_NO', 'predicted', `POH V_NO ${v.limits.poh.vno} KCAS`, `model ${v.limits.vc.toFixed(0)} KEAS`],
      ['0.9 V_D vs V_NE', 'predicted', `POH V_NE ${v.limits.poh.vne} KCAS`, `model ${v.limits.vne.toFixed(0)} KEAS`],
      ['Manoeuvring speed V_A at 2,550 lb', 'predicted', `POH ${v.limits.poh.va} KCAS`, `model ${v.limits.va.toFixed(0)} KEAS (${((v.limits.va / v.limits.poh.va - 1) * 100).toFixed(0)} %)`],
      ['Sample loading problem (Fig. 6-3)', 'consistency', `${v.wb.sample.pohLb} lb at ${v.wb.sample.pohCgIn.toFixed(2)} in, inside envelope`, `${v.wb.sample.lb.toFixed(0)} lb at ${v.wb.sample.cgIn.toFixed(2)} in, ${v.wb.sample.ok ? 'inside' : 'outside'}`],
      ['Mean aerodynamic chord', 'predicted', `${v.wb.pohMacIn.toFixed(2)} in (Fig. 6-1)`, `model ${v.wb.macIn.toFixed(2)} in (${((v.wb.macIn / v.wb.pohMacIn - 1) * 100).toFixed(1)} %)`],
      ['Aft CG limit vs model neutral point', 'predicted', `aft limit 47.3 in = ${v.wb.aftPohPct.toFixed(1)} % MAC`, `NP ${v.wb.npPct.toFixed(1)} % MAC: ${(v.wb.smAft * 100).toFixed(1)} % MAC margin (no fuselage term)`],
      ...(() => {
        const d = v.dyn, o = d.own.der, rf = d.refDer, f = (x, n) => x.toFixed(n === undefined ? 3 : n);
        const lonTxt = `C_Lα ${f(o.lon.CLa, 2)}/${rf.lon.CLa}, C_mα ${f(o.lon.Cma, 2)}/${rf.lon.Cma}, C_mq ${f(o.lon.Cmq, 1)}/${rf.lon.Cmq}, C_mα̇ ${f(o.lon.Cmad, 1)}/${rf.lon.Cmad}, C_mδe ${f(o.lon.Cmde, 2)}/${rf.lon.Cmde}`;
        const latTxt = `C_Yβ ${f(o.lat.CYb, 2)}/${rf.lat.CYb}, C_lβ ${f(o.lat.Clb)}/${rf.lat.Clb}, C_nβ ${f(o.lat.Cnb)}/${rf.lat.Cnb}, C_lp ${f(o.lat.Clp, 2)}/${rf.lat.Clp}, C_nr ${f(o.lat.Cnr)}/${rf.lat.Cnr}`;
        const m = (k, key, n) => `${f(d.own[k][key], n)} / ${f(d.ref[k][key], n)}`;
        return [
          ['Longitudinal derivatives (model / published)', 'predicted', 'UIUC C172 linear model, Roskam-based', lonTxt],
          ['Lateral derivatives (model / published)', 'predicted', 'same source', latTxt],
          ['Short period ω_n, ζ', 'predicted', 'modes from the published derivatives', `${m('sp', 'wn', 2)} rad/s, ${m('sp', 'zeta', 2)}`],
          ['Phugoid period, ζ', 'predicted', 'same flight condition and inertia', `${m('ph', 'period', 1)} s, ${m('ph', 'zeta', 3)}`],
          ['Dutch roll period, ζ', 'predicted', 'same flight condition and inertia', `${m('dr', 'period', 2)} s, ${m('dr', 'zeta', 3)}`],
          ['Roll time constant; spiral time to half', 'predicted', 'same flight condition and inertia', `${m('roll', 'tau', 3)} s; ${m('spiral', 'tHalf', 0)} s`],
        ];
      })(),
      ...[['Short-field take-off ground roll', 'toRoll'], ['Short-field take-off over 50 ft', 'toTot'], ['Short-field landing ground roll', 'ldRoll'], ['Short-field landing over 50 ft', 'ldTot']].map(([lbl, k]) => {
        const rat = v.field.map((f) => f[k + 'M'] / f[k + 'P']), lo = Math.min(...rat), hi = Math.max(...rat), f0 = v.field[0];
        return [lbl, 'predicted', `sea level ${Math.round(f0[k + 'P']).toLocaleString()} ft (ISA)`, `model ${Math.round(f0[k + 'M']).toLocaleString()} ft; ${Math.round((lo - 1) * 100)} to ${Math.round((hi - 1) * 100)} % over SL–8,000 ft`];
      }),
    ];
    document.getElementById('valtable').innerHTML = '<thead><tr><th>Quantity</th><th>Status</th><th>Handbook data</th><th>Agreement</th></tr></thead><tbody>' +
      rows.map((r) => `<tr><td>${C.html(r[0])}</td><td><span class="tagv ${r[1]}">${r[1]}</span></td><td>${C.html(r[2])}</td><td>${C.html(r[3])}</td></tr>`).join('') + '</tbody>';

    C.lineChart(document.getElementById('ch-val-climb'), {
      x: { label: 'Max rate of climb (ft/min)', min: 0 }, y: { label: 'Pressure altitude (ft)', min: 0, max: 15000 },
      series: [{ pts: v.climb.map((c) => [c.fpmBest, c.ft]), cls: 's-mod' }],
      marks: v.climb.map((c) => ({ x: c.fpmP, y: c.ft, cls: 'm-base' })),
      legend: [{ cls: 's-mod', label: 'model' }, { cls: 'm-base', dot: true, label: 'handbook' }],
    });
    const lo = 85, hi = 128;
    C.lineChart(document.getElementById('ch-val-cruise'), {
      x: { label: 'Handbook true airspeed (kt)', min: lo, max: hi }, y: { label: 'Model true airspeed (kt)', min: lo, max: hi },
      series: [{ pts: [[lo, lo], [hi, hi]], cls: 's-thin' }],
      marks: v.cruise.map((c) => ({ x: c.ktP, y: c.ktM, cls: 'm-base' })),
      legend: [{ cls: 's-thin', label: 'perfect agreement' }, { cls: 'm-base', dot: true, label: 'handbook points' }],
    });
    const blade = W.buildModel(PRESETS.trainer4).prop.blade, curve = [];
    for (let J = 0.3; J <= 0.95; J += 0.01) curve.push([J, W.bemtPoint(J, blade, 0).CP]);
    C.lineChart(document.getElementById('ch-val-prop'), {
      x: { label: 'Advance ratio J = V/(nD)', min: 0.3, max: 0.95 }, y: { label: 'Power coefficient C_P', min: 0, max: 0.075 },
      series: [{ pts: curve, cls: 's-mod' }],
      marks: v.cp.map((p) => ({ x: p.J, y: p.Cp, cls: 'm-base' })),
      legend: [{ cls: 's-mod', label: 'blade-element model' }, { cls: 'm-base', dot: true, label: 'from the handbook' }],
    });
    const fl = v.field;
    C.lineChart(document.getElementById('ch-val-field'), {
      x: { label: 'Distance over 50 ft obstacle (ft)', min: 0, max: 4000 }, y: { label: 'Pressure altitude, ISA (ft)', min: 0, max: 10000 },
      series: [{ pts: fl.map((f) => [f.toTotM, f.ft]), cls: 's-mod' }, { pts: fl.map((f) => [f.ldTotM, f.ft]), cls: 's-mod2' }],
      marks: fl.flatMap((f) => [{ x: f.toTotP, y: f.ft, cls: 'm-base' }, { x: f.ldTotP, y: f.ft, cls: 'm-base' }]),
      legend: [{ cls: 's-mod', label: 'take-off' }, { cls: 's-mod2', label: 'landing' }, { cls: 'm-base', dot: true, label: 'handbook' }],
    });
  }

  // --------------------------------------------- sharing, files, history, report
  const share = (function () {
    const $ = (id) => document.getElementById(id);
    const ALL = FIELDS.concat(LAB_FIELDS), fieldByK = Object.fromEntries(ALL.map((f) => [f.k, f]));
    let lastRes = null;
    function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), Math.max(3200, 60 * msg.length)); } // long enough to read it
    function valid(k, v) {
      const f = fieldByK[k]; if (!f) return false;
      if (f.text) return typeof v === 'string' && (f.ok ? f.ok(v) : W.parseNaca(v) !== null);
      if (f.bool) return v === 0 || v === 1;
      if (typeof v !== 'number' || !Number.isFinite(v)) return false;
      const d = v / (f.scale || 1); return d >= f.min - 1e-9 && d <= f.max + 1e-9;
    }
    // copy only known inputs that pass the same range checks as the input boxes
    function sanitize(obj, ref) {
      const out = clone(ref), skipped = [];
      Object.keys(obj || {}).forEach((k) => {
        if (!fieldByK[k]) { if (!(k in ref)) skipped.push(k); return; } // fixed preset data (name, prop type…) keeps the preset value
        let v = obj[k]; if (!fieldByK[k].text && typeof v === 'string') v = Number(v);
        if (valid(k, v)) out[k] = v; else skipped.push(k);
      });
      return { out, skipped };
    }
    const differs = (f, x, y) => (f.text ? x !== y : Math.abs(x - y) > 1e-9 * Math.max(1, Math.abs(y)));
    const diff = (a, ref) => { const d = {}; ALL.forEach((f) => { if (differs(f, a[f.k], ref[f.k])) d[f.k] = a[f.k]; }); return d; };
    const snap = () => ({ p: presetKey, b: clone(baseline), c: clone(current) });
    function apply(st) {
      presetKey = st.p; baseline = clone(st.b); current = clone(st.c); baseResult = null;
      syncInputs(); schedule();
    }
    // link: #p=<preset>&b.<key>=<baseline change>&<key>=<modification>
    function toHash() {
      const q = new URLSearchParams(), fmt = (v) => (typeof v === 'number' ? String(+v.toPrecision(10)) : v);
      q.set('p', presetKey);
      Object.entries(diff(baseline, PRESETS[presetKey])).forEach(([k, v]) => q.set('b.' + k, fmt(v)));
      Object.entries(diff(current, baseline)).forEach(([k, v]) => q.set(k, fmt(v)));
      return '#' + q.toString();
    }
    function fromHash(h) {
      const q = new URLSearchParams((h || '').replace(/^#/, '')), p = q.get('p');
      if (!p || !Object.hasOwn(PRESETS, p)) return null;
      const b = {}, c = {};
      q.forEach((v, k) => { if (k === 'p') return; if (k.startsWith('b.')) b[k.slice(2)] = v; else c[k] = v; });
      const B = sanitize(b, PRESETS[p]), Cc = sanitize(c, B.out);
      return { st: { p, b: B.out, c: Cc.out }, skipped: B.skipped.concat(Cc.skipped) };
    }

    // undo / redo over whole-design snapshots, one per committed recalculation
    const hist = []; let pos = -1, replaying = false;
    function updBtns() { $('btn-undo').disabled = pos <= 0; $('btn-redo').disabled = pos >= hist.length - 1; }
    function record(r) {
      lastRes = r;
      const st = snap(), key = JSON.stringify(st);
      if (replaying) replaying = false;
      else if (pos < 0 || JSON.stringify(hist[pos]) !== key) { hist.splice(pos + 1); hist.push(st); if (hist.length > 100) hist.shift(); pos = hist.length - 1; }
      updBtns();
      try { history.replaceState(null, '', toHash()); } catch (e) { /* file:// or sandbox */ }
    }
    function go(d) { const n = pos + d; if (n < 0 || n >= hist.length) return; pos = n; replaying = true; apply(hist[pos]); updBtns(); }
    $('btn-undo').addEventListener('click', () => go(-1));
    $('btn-redo').addEventListener('click', () => go(1));
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.target.closest && e.target.closest('input, select, textarea')) return; // keep the box's own undo
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); go(-1); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); go(1); }
    });

    // files
    function download(name, text, type) {
      const url = URL.createObjectURL(new Blob([text], { type }));
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    const stamp = () => new Date().toISOString().slice(0, 10);
    const slug = () => presetKey + (Object.keys(diff(current, baseline)).length ? '-modified' : '');
    function exportJson() {
      const doc = { format: 'wingwright-design', version: 1, saved: new Date().toISOString(), preset: presetKey, presetName: PRESETS[presetKey].name,
        units: 'SI as used internally (m, m², kg, W, m/s, degrees for angles)', baseline: clone(baseline), design: clone(current) };
      download(`wingwright-${slug()}-${stamp()}.json`, JSON.stringify(doc, null, 2), 'application/json');
      toast('Design downloaded as JSON.');
    }
    function importJson(file) {
      const rd = new FileReader();
      rd.onload = () => {
        let doc; try { doc = JSON.parse(rd.result); } catch (e) { toast('Could not read the file: it is not valid JSON.'); return; }
        const list = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : null), given = list(doc) && list(doc.design);
        if (!list(doc) || doc.format !== 'wingwright-design' || !Object.hasOwn(PRESETS, String(doc.preset))) { toast('This file is not a Wingwright design, or its aircraft preset is unknown. Your aircraft is unchanged.'); return; }
        const B = sanitize(list(doc.baseline), PRESETS[doc.preset]), Cc = sanitize(given, B.out), own = given ? ALL.filter((f) => Object.hasOwn(given, f.k)) : [];
        // the aircraft on screen only gives way to a file that really holds one
        if (!own.some((f) => !Cc.skipped.includes(f.k))) { toast('This file holds no design values. Your aircraft is unchanged.'); return; }
        apply({ p: doc.preset, b: B.out, c: Cc.out });
        const sk = B.skipped.concat(Cc.skipped), gaps = FIELDS.filter((f) => !own.includes(f)).length;
        toast('Design opened.' + (sk.length ? ` ${sk.length} value(s) out of range or unknown were left at the preset: ${sk.slice(0, 4).join(', ')}${sk.length > 4 ? '…' : ''}.` : '') + (gaps ? ` ${gaps} value(s) are missing in the file and were filled in.` : ''));
      };
      rd.readAsText(file);
    }
    const q = (v) => { const t = String(v); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    function exportCsv() {
      const r = lastRes, rb = baseResult; if (!r || !rb) return;
      const lines = [['Wingwright datasheet'], ['Aircraft', PRESETS[presetKey].name], ['Saved', new Date().toISOString()], ['Link', location.href], [],
        ['Group', 'Quantity', 'Unit', 'Baseline', 'Modified', 'Change']];
      let grp = '';
      ROWS.forEach((row) => {
        if (row.g) { grp = row.g; return; }
        const b = cellVal(row, rb, baseline), c = cellVal(row, r, current);
        const num = (x) => (row.txt ? row.txt(x) : Number.isFinite(x) ? x.toFixed(row.d) : (x === Infinity && row.over) || '');
        lines.push([grp, row.l, row.u || '', num(b.v), num(c.v), !row.txt && Number.isFinite(b.v) && Number.isFinite(c.v) ? (c.v - b.v).toFixed(row.d) : '']);
      });
      download(`wingwright-datasheet-${slug()}-${stamp()}.csv`, '\ufeff' + lines.map((l) => l.map(q).join(',')).join('\r\n'), 'text/csv');
      toast('Datasheet downloaded as CSV.');
    }
    function exportOpenFlight() {
      const r = lastRes; if (!r) return;
      if (!r.dyn) { toast('Export needs a flyable cruise point: the dynamic-stability model has no result for this design.'); return; }
      const modded = Object.keys(diff(current, baseline)).length > 0;
      const id = ('WW_' + presetKey + (modded ? '_MOD' : '')).toUpperCase();
      let out;
      try { out = window.WWOpenFlight.toYaml(W, current, r, { id, title: PRESETS[presetKey].name + (modded ? ' (modified in Wingwright)' : ''), link: location.href }); }
      catch (e) { toast('Export failed: ' + e.message); return; }
      download(`${id}.linearized.aero_prop.yaml`, out.text, 'application/x-yaml');
      toast(`Saved ${id}.linearized.aero_prop.yaml. Put it in OpenFLIGHT's hangar folder ${id}; the file's header says how to fly it.`);
    }
    // Fly this design: the link target is filled in at the moment of the click, from the current results. The panel model and
    // the finite-element wing take most of a second, so they start when the pointer or the focus reaches the button.
    let flown = { key: null, out: null };
    function analysed() {
      const key = JSON.stringify(current); if (flown.key === key) return flown.out;
      let out = null; try { out = window.WWAnalysis.forFlight(current, lastRes); } catch (e) { console.warn('Flying on the handbook estimate only:', e); }
      flown = { key, out }; return out;
    }
    const warm = () => setTimeout(() => { if (lastRes && lastRes.dyn) analysed(); }, 0);
    // the simulator's biggest files come in while you design, so that it opens quickly
    if (/^http/.test(location.protocol) && !(navigator.connection && navigator.connection.saveData)) setTimeout(() => ['js/files.js', 'js/main.js', 'js/craft.js', 'vendor/three/three.module.min.js', 'scenery/LOWI/height.bin', 'scenery/LOWI/field-quick.avif', 'scenery/LOWI/near-quick.avif', 'scenery/LOWI/mid-quick.avif'].forEach((f) => { fetch('fly/' + f, { priority: 'low' }).then((r) => r.blob()).catch(() => {}); }), 6000);
    $('btn-fly').addEventListener('pointerenter', warm); $('btn-fly').addEventListener('focus', warm);
    // The simulator's own check of a design, so that one it cannot fly is stopped here and not on the runway. It comes in
    // with the files above or with the pointer, and a tap that is faster than both waits for it.
    let accepts = null; const fetchCheck = () => (fetchCheck.asked = fetchCheck.asked || import(new URL('fly/js/design.js', document.baseURI)).then((m) => { accepts = (d) => { m.check(d); m.setupDesign(d); }; }, () => { accepts = () => {}; }));
    if (/^http/.test(location.protocol)) setTimeout(fetchCheck, 6000);
    $('btn-fly').addEventListener('pointerenter', fetchCheck); $('btn-fly').addEventListener('focus', fetchCheck);
    $('btn-fly').addEventListener('click', (e) => {
      const r = lastRes;
      if (!r || !r.dyn) { e.preventDefault(); toast('This design cannot fly level at its cruise speed and altitude, so there is nothing to fly yet. Check the flags under Checks.'); return; }
      const modded = Object.keys(diff(current, baseline)).length > 0;
      let rec;
      try { rec = window.WWFlySim.record(W, current, r, { name: PRESETS[presetKey].name.replace(/ \(.*\)$/, '') + (modded ? ', modified' : ''), link: toHash(), analysis: analysed(), paint: scene && scene.paint }); $('btn-fly').href = window.WWFlySim.link(rec); }
      catch (err) { e.preventDefault(); toast('Could not prepare the design for flight: ' + err.message); return; }
      if (!accepts) { e.preventDefault(); fetchCheck().then(() => $('btn-fly').click()); return; }
      const why = (r.warnings || []).find((w) => w.level === 'bad');
      try { accepts(rec); } catch { e.preventDefault(); toast('The simulator cannot fly this design yet. ' + (why ? why.text : 'Its numbers are too far from a real aircraft.')); }
    });
    async function copyLink() {
      try { await navigator.clipboard.writeText(location.href); toast('Link copied. It opens this exact design.'); }
      catch (e) { toast('Copy failed: copy the address bar instead.'); }
    }

    // printable report
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function cloneChart(id, cap) {
      const svg = $(id); if (!svg || !svg.firstChild) return '';
      const c = svg.cloneNode(true); c.removeAttribute('id');
      c.querySelectorAll('clipPath').forEach((cp) => {
        const nid = cp.id + 'r'; c.querySelectorAll(`[clip-path="url(#${cp.id})"]`).forEach((g) => g.setAttribute('clip-path', `url(#${nid})`)); cp.id = nid;
      });
      return `<figure><figcaption>${esc(cap)}</figcaption>${c.outerHTML}</figure>`;
    }
    function buildReport() {
      const r = lastRes, rb = baseResult; if (!r || !rb) return false;
      C.flush();
      const p = PRESETS[presetKey], mods = diff(current, baseline), nm = Object.keys(mods).length;
      let img = ''; try { img = scene ? scene.renderer.domElement.toDataURL('image/png') : ''; } catch (e) { img = ''; }
      const kp = KPIS.map(([k, f, u, d]) => { const v = f(r), vb = f(rb); const s2 = (x) => (Number.isFinite(x) ? x.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }) : x === Infinity ? OVER_FT : '—');
        return `<tr><td>${k}</td><td class="n">${s2(vb)}</td><td class="n"><b>${s2(v)}</b></td><td class="n">${Number.isFinite(v - vb) && Math.abs(v - vb) >= Math.pow(10, -d) / 2 ? (v > vb ? '+' : '−') + Math.abs(v - vb).toFixed(d) : '·'}</td><td>${u}</td></tr>`; }).join('');
      const modRows = nm ? Object.keys(mods).map((k) => { const f = fieldByK[k]; return `<tr><td>${C.html(f.label)}</td><td>${f.unit || ''}</td><td class="n">${display(f, baseline[k])}</td><td class="n"><b>${display(f, current[k])}</b></td></tr>`; }).join('')
        : '<tr><td colspan="4">None: the design equals the baseline.</td></tr>';
      const checks = (r.warnings.length ? r.warnings : [{ level: 'ok', text: 'Nominal: no envelope or stability flags' }]).map((w) => `<li class="${w.level}">${esc(w.text)}</li>`).join('');
      let ds = '';
      ROWS.forEach((row) => {
        if (row.g) { ds += `<tr class="g"><td colspan="4">${row.g}${row.gf ? ` <span>${C.html(row.gf(current))}</span>` : ''}</td></tr>`; return; }
        const b = cellVal(row, rb, baseline), c = cellVal(row, r, current), dc = deltaCell(row, b.v, c.v).replace(/^<td class="delta (\w+)">/, '<td class="n $1">');
        ds += `<tr><td>${C.html(row.l)}${row.u ? ` <span class="u">${row.u}</span>` : ''}</td><td class="n">${b.s}</td><td class="n"><b>${c.s}</b></td>${dc}</tr>`;
      });
      const charts = [['ch-power', 'Power at cruise altitude'], ['ch-climb', 'Best rate of climb vs altitude'], ['ch-polar', 'Drag polar'], ['ch-span', 'Section lift along the span'],
        ['ch-wb', 'Weight and balance envelope'], ['ch-vn', 'V-n diagram (sea level, max take-off mass)'], ['ch-trim', 'Elevator to trim, cruise altitude'], ['ch-resp', 'Airspeed after a 5 kt disturbance, hands off (phugoid)'], ['ch-resp2', 'Sideslip after a 5° disturbance, hands off (Dutch roll)']].map(([id, cap]) => cloneChart(id, cap)).join('');
      const today = new Date().toISOString().slice(0, 10);
      $('report').innerHTML = `
        <header class="r-head">
          <div><h1>Wingwright design report</h1><p>${esc(p.name)} · ${nm ? `modified, ${nm} change${nm === 1 ? '' : 's'} from the baseline` : 'baseline design'} · ${today}</p></div>
          <table class="r-tb"><tr><th>Take-off mass</th><td>${r.model.wb.to.m.toFixed(0)} kg</td><th>CG</th><td>${r.model.wb.to.pct.toFixed(1)} % MAC</td></tr>
          <tr><th>Cruise</th><td>${Math.round(current.altitude / FT).toLocaleString()} ft, ${(current.cruiseTAS / KT).toFixed(0)} KTAS</td><th>Checks</th><td>${r.warnings.length ? r.warnings.length + ' raised' : 'all clear'}</td></tr></table>
        </header>
        <p class="r-note">Conceptual-design estimates from Wingwright (lifting-line aerodynamics, blade-element propeller, textbook stability derivatives). Not for flight planning or certification. Methods, sources and limitations: github.com/harshjoshi7/wingwright. Design link: <span class="r-link">${esc(location.href)}</span></p>
        <div class="r-two">
          ${img ? `<figure class="r-img"><img src="${img}" alt="3D view of the design"><figcaption>3D view (dashed outline: baseline)</figcaption></figure>` : ''}
          <section><h2>Key results</h2><table class="r-t"><thead><tr><th></th><th class="n">Baseline</th><th class="n">Modified</th><th class="n">Δ</th><th></th></tr></thead><tbody>${kp}</tbody></table>
          <h2>Checks</h2><ul class="r-checks">${checks}</ul></section>
        </div>
        <h2>Modifications</h2><table class="r-t"><thead><tr><th>Input</th><th>Unit</th><th class="n">Baseline</th><th class="n">Modified</th></tr></thead><tbody>${modRows}</tbody></table>
        <h2>Charts</h2><p class="r-note">Red solid: modified design. Blue dashed: baseline. Thin dotted lines are limits or reference curves named on the chart.</p><div class="r-charts">${charts}</div>
        <h2>Datasheet</h2><table class="r-t r-ds"><thead><tr><th>Quantity</th><th class="n">Baseline</th><th class="n">Modified</th><th class="n">Δ</th></tr></thead><tbody>${ds}</tbody></table>
        <h2 class="r-break">Validation of the stock C172S preset</h2><p class="r-note">${esc(document.querySelector('.val-note').textContent)}</p>
        ${$('valtable').outerHTML.replace('id="valtable"', '').replace('class="datasheet compact"', 'class="r-t"')}`;
      return true;
    }
    function printReport() { if (!buildReport()) { toast('Results are still being computed: try again in a moment.'); return; } setTimeout(() => window.print(), 50); }

    // menu
    const btn = $('btn-file'), list = $('filemenu-list');
    const items = () => [...list.querySelectorAll('[role=menuitem]')];
    function openMenu(o) { list.hidden = !o; btn.setAttribute('aria-expanded', o); if (o) items()[0].focus(); }
    btn.addEventListener('click', () => openMenu(list.hidden));
    document.addEventListener('click', (e) => { if (!list.hidden && !e.target.closest('#filemenu')) openMenu(false); });
    list.addEventListener('keydown', (e) => {
      const it = items(), i = it.indexOf(document.activeElement);
      if (e.key === 'Escape') { openMenu(false); btn.focus(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); it[(i + 1) % it.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); it[(i - 1 + it.length) % it.length].focus(); }
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      openMenu(false);
      ({ link: copyLink, report: printReport, json: exportJson, csv: exportCsv, ofl: exportOpenFlight, open: () => $('file-open').click(), about: () => $('about').showModal() })[b.dataset.act]();
    });
    $('file-open').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importJson(f); e.target.value = ''; });

    // start from a shared link, if the page was opened with one
    function boot() {
      const h = fromHash(location.hash); if (!h) { if (/^#p=./.test(location.hash)) setTimeout(() => toast('This link names an aircraft that is not here, so nothing was opened from it.'), 300); return; }
      presetKey = h.st.p; baseline = h.st.b; current = h.st.c; baseResult = null;
      if (h.skipped.length) setTimeout(() => toast(`Link opened. ${h.skipped.length} value(s) out of range or unknown were ignored.`), 300);
    }
    window.addEventListener('hashchange', () => { const h = fromHash(location.hash); if (h && location.hash !== toHash()) apply(h.st); });
    return { record, boot, buildReport, fromHash, toHash };
  })();

  // ------------------------------------------------------------------- go
  window.WWApp = {
    scene, FIELDS,
    get current() { return current; }, get baseline() { return baseline; }, get presetKey() { return presetKey; },
    get result() { return lastResult; }, get baseResult() { return baseResult; },
    /** Replace the design and its baseline, for example when a job starts. */
    load(key, base, cur) { presetKey = key; baseline = clone(base); current = clone(cur || base); baseResult = null; syncInputs(); render(); },
    /** Change inputs. live = true while a handle is being dragged: not yet a step in the undo history. */
    set(values, live) {
      Object.keys(values).forEach((k) => {
        const f = (inputs[k] || {}).f; let v = values[k];
        if (f && !f.text && !f.bool) { const q = f.scale || 1; v = Math.min(f.max * q, Math.max(f.min * q, v)); }
        current[k] = v;
      });
      liveEdit = !!live; if (!live) syncInputs(); render(); liveEdit = false;
    },
    render() { syncInputs(); render(); },
    drawValidation, seek: player.seek,
    fromLink: /^#p=/.test(location.hash),
  };
  share.boot();
  syncInputs();
  render();
  setTimeout(drawValidation, 50);
})();

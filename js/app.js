/* Wingwright UI: inputs, datasheet, plan view and charts. */
(function () {
  'use strict';
  const W = window.WW, PRESETS = window.WW_PRESETS, C = window.WWChart;
  const KT = 0.514444, FT = 0.3048, FPM = 196.850394;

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
      { k: 'massEmpty', label: 'Empty mass', unit: 'kg', min: 150, max: 3000, step: 1 },
      { k: 'massPayload', label: 'Crew + payload', unit: 'kg', min: 0, max: 1000, step: 1 },
      { k: 'massFuel', label: 'Fuel on board', unit: 'kg', min: 0, max: 800, step: 1 },
      { k: 'massReserve', label: 'Reserve fuel (not burned)', unit: 'kg', min: 0, max: 200, step: 1 },
      { k: 'xCg', label: 'CG station', unit: 'm', min: 0.5, max: 8, step: 0.01 },
    ] },
    { title: 'Powerplant', open: true, fields: [
      { k: 'powerSL', label: 'Rated power (sea level)', unit: 'kW', min: 20, max: 600, step: 1, scale: 1000 },
      { k: 'propDiam', label: 'Propeller diameter', unit: 'm', min: 0.8, max: 3, step: 0.01 },
      { k: 'propProfileEff', label: 'Propeller profile efficiency', unit: '', min: 0.6, max: 0.95, step: 0.01 },
      { k: 'bsfc', label: 'Specific fuel consumption', unit: 'g/kWh', min: 180, max: 400, step: 1 },
    ] },
    { title: 'Cruise condition', open: true, fields: [
      { k: 'altitude', label: 'Pressure altitude (ISA)', unit: 'm', min: 0, max: 8000, step: 50, alt: (v) => Math.round(v / FT).toLocaleString() + ' ft' },
      { k: 'cruiseTAS', label: 'True airspeed', unit: 'm/s', min: 15, max: 150, step: 0.5, alt: (v) => (v / KT).toFixed(0) + ' kt' },
    ] },
  ];
  const FIELDS = GROUPS.flatMap((g) => g.fields);

  // ------------------------------------------------------------------ state
  const firstKey = Object.keys(PRESETS)[0];
  let presetKey = firstKey;
  let baseline = clone(PRESETS[firstKey]);
  let current = clone(baseline);
  let baseResult = null;
  const inputs = {};

  function clone(o) { const c = {}; FIELDS.forEach((f) => { c[f.k] = o[f.k]; }); return c; }
  function fmtNum(v, d) { return Number.isFinite(v) ? v.toFixed(d) : '—'; }
  function display(f, v) { return f.text ? v : +(v / (f.scale || 1)).toFixed(6); }

  // ------------------------------------------------------------- build form
  const form = document.getElementById('mods');
  GROUPS.forEach((g) => {
    const det = document.createElement('details');
    det.open = g.open;
    det.innerHTML = `<summary>${g.title}</summary>` + (g.help ? `<p class="help">${g.help}</p>` : '');
    g.fields.forEach((f) => {
      const id = 'in-' + f.k;
      const row = document.createElement('div');
      row.className = 'field';
      row.innerHTML = `<label for="${id}">${f.label}${f.unit ? ` <span class="unit">(${f.unit})</span>` : ''}</label>` +
        `<input id="${id}" ${f.text ? 'type="text" maxlength="4" inputmode="numeric" pattern="[0-9]{4}"' :
          `type="number" min="${f.min}" max="${f.max}" step="${f.step}"`}>` +
        `<div class="meta"><span class="basev"></span><span class="chip"></span></div>`;
      det.appendChild(row);
      const inp = row.querySelector('input');
      inputs[f.k] = { inp, f, basev: row.querySelector('.basev'), chip: row.querySelector('.chip') };
      inp.addEventListener('input', () => onEdit(f, inp, false));
      inp.addEventListener('change', () => onEdit(f, inp, true));
    });
    form.appendChild(det);
  });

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
    syncInputs(); schedule();
  });
  document.getElementById('btn-rebase').addEventListener('click', () => {
    baseline = clone(current); baseResult = null; syncInputs(); schedule();
  });
  document.getElementById('btn-reset').addEventListener('click', () => {
    current = clone(baseline); syncInputs(); schedule();
  });

  function onEdit(f, inp, commit) {
    if (f.text) {
      const ok = W.parseNaca(inp.value) !== null;
      inp.classList.toggle('invalid', !ok);
      if (ok) { current[f.k] = inp.value.trim(); updateMeta(f.k); schedule(); }
      else if (commit) { inp.value = current[f.k]; inp.classList.remove('invalid'); }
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
    updateMeta(f.k); schedule();
  }

  function updateMeta(k) {
    const { inp, f, basev, chip } = inputs[k];
    const b = baseline[k], c = current[k];
    const changed = f.text ? b !== c : Math.abs(b - c) > 1e-9 * Math.max(1, Math.abs(b));
    inp.classList.toggle('changed', changed);
    basev.textContent = 'base ' + display(f, b) + (f.alt ? ' · ' + f.alt(c) + ' now' : '');
    if (!changed || f.text) { chip.textContent = changed ? 'changed' : ''; return; }
    chip.textContent = Math.abs(b) > 1e-9 ? ((c - b) / Math.abs(b) * 100 >= 0 ? '+' : '') + ((c - b) / Math.abs(b) * 100).toFixed(1) + ' %'
      : '+' + display(f, c);
  }

  function syncInputs() {
    presetSel.value = presetKey;
    document.getElementById('preset-note').textContent = PRESETS[presetKey].note;
    FIELDS.forEach((f) => {
      const { inp } = inputs[f.k];
      inp.value = display(f, current[f.k]);
      inp.classList.remove('invalid');
      updateMeta(f.k);
    });
  }

  // ------------------------------------------------------------ scheduling
  let timer = 0;
  function schedule() { clearTimeout(timer); timer = setTimeout(render, 90); }

  // ------------------------------------------------------------- rendering
  function render() {
    let res;
    try {
      if (!baseResult) baseResult = W.analyse(baseline);
      res = W.analyse(current);
    } catch (e) {
      showWarnings([{ level: 'bad', text: 'Could not evaluate this configuration: ' + e.message }]);
      return;
    }
    showWarnings(res.warnings);
    drawPlanform(res, baseResult);
    drawDatasheet(res, baseResult);
    drawDragTable(res, baseResult);
    drawCharts(res, baseResult);
  }

  function showWarnings(list) {
    const box = document.getElementById('warnings');
    box.innerHTML = '';
    if (!list.length) {
      const d = document.createElement('div');
      d.className = 'warn-item ok'; d.textContent = 'No envelope or stability flags for this configuration.';
      box.appendChild(d); return;
    }
    list.forEach((w) => {
      const d = document.createElement('div');
      d.className = 'warn-item ' + w.level; d.textContent = w.text; box.appendChild(d);
    });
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
    { l: 'Fuel flow', u: 'kg/h', f: (r) => r.range.fuelFlow, d: 1, b: -1, alt: (v) => (v / 0.72 / 3.785).toFixed(1) + ' US gal/h' },
    { l: 'Mach number', f: (r) => r.cruise.mach, d: 3, b: 0 },
    { l: 'Reynolds number (MAC)', f: (r) => r.cruise.Re / 1e6, d: 2, b: 0, u: 'million' },
    { g: 'Envelope' },
    { l: 'Stall speed, clean (EAS)', u: 'kt', f: (r) => r.envSL.vsEAS / KT, d: 1, b: -1 },
    { l: 'Stall speed, flaps (EAS)', u: 'kt', f: (r) => r.envSL.vs0EAS / KT, d: 1, b: -1 },
    { l: 'Best-climb speed V_y, sea level', u: 'kt', f: (r) => r.envSL.vy / KT, d: 0, b: 0 },
    { l: 'Max rate of climb, sea level', u: 'ft/min', f: (r) => r.envSL.rocMax * FPM, d: 0, b: 1, alt: (v) => (v / FPM).toFixed(2) + ' m/s' },
    { l: 'Max level speed, sea level', u: 'kt', f: (r) => r.envSL.vmax / KT, d: 0, b: 1, cap: (r) => r.envSL.vmaxCapped },
    { l: 'Max level speed, cruise altitude', u: 'kt', f: (r) => r.envCr.vmax / KT, d: 0, b: 1, cap: (r) => r.envCr.vmaxCapped },
    { l: 'Service ceiling (100 ft/min)', u: 'ft', f: (r) => r.ceil.service / FT, d: 0, b: 1, alt: (v) => Math.round(v * FT).toLocaleString() + ' m' },
    { l: 'Absolute ceiling', u: 'ft', f: (r) => r.ceil.absolute / FT, d: 0, b: 1 },
    { g: 'Range and endurance', gf: () => 'Breguet, still air, reserve kept' },
    { l: 'Range at the cruise condition', u: 'km', f: (r) => r.range.rangeCruise / 1000, d: 0, b: 1, alt: (v) => (v / 1.852).toFixed(0) + ' nm' },
    { l: 'Maximum range (at max L/D)', u: 'km', f: (r) => r.range.rangeMax / 1000, d: 0, b: 1, alt: (v) => (v / 1.852).toFixed(0) + ' nm' },
    { l: 'Speed for maximum range', u: 'KTAS', f: (r) => r.range.vRange / KT, d: 0, b: 0 },
    { l: 'Endurance at the cruise condition', u: 'h', f: (r) => r.range.enduranceCruise / 3600, d: 2, b: 1 },
    { l: 'Maximum endurance (≥ 1.2 V_s)', u: 'h', f: (r) => r.range.enduranceMax / 3600, d: 2, b: 1 },
    { g: 'Mass and stability' },
    { l: 'Take-off mass', u: 'kg', f: (r) => r.model.mass, d: 0, b: 0 },
    { l: 'Wing loading', u: 'kg/m²', f: (r, a) => r.model.mass / a.area, d: 1, b: 0 },
    { l: 'Power loading', u: 'kg/kW', f: (r, a) => r.model.mass / (a.powerSL / 1000), d: 2, b: -1 },
    { l: 'Tail volume coefficient V_H', f: (r) => r.model.stab.VH, d: 3, b: 0 },
    { l: 'Downwash gradient dε/dα', f: (r) => r.model.stab.downwash, d: 3, b: 0 },
    { l: 'Neutral point station', u: 'm', f: (r) => r.model.stab.xNp, d: 3, b: 0 },
    { l: 'Static margin', u: '% MAC', f: (r) => r.model.stab.SM * 100, d: 1, b: 0, sm: true },
  ];

  function deltaCell(row, vb, vc) {
    if (!Number.isFinite(vb) || !Number.isFinite(vc)) return '<td class="delta flat">—</td>';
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
    if (!Number.isFinite(v)) s = v === Infinity ? '> 39,000' : '—';
    return { v, s, alt: row.alt && Number.isFinite(v) ? `<span class="alt">${row.alt(v)}</span>` : '' };
  }

  function drawDatasheet(r, rb) {
    let h = '<thead><tr><th>Quantity</th><th>Baseline</th><th>Modified</th><th>Δ</th></tr></thead><tbody>';
    ROWS.forEach((row) => {
      if (row.g) {
        h += `<tr class="group"><td colspan="4">${row.g}${row.gf ? ` <span class="fine">${row.gf(current)}</span>` : ''}</td></tr>`;
        return;
      }
      const b = cellVal(row, rb, baseline), c = cellVal(row, r, current);
      h += `<tr><td>${row.l}${row.u ? ` <span class="unit">${row.u}</span>` : ''}</td>` +
        `<td class="num base">${b.s}</td><td class="num mod">${c.s}${c.alt}</td>${deltaCell(row, b.v, c.v)}</tr>`;
    });
    document.getElementById('datasheet').innerHTML = h + '</tbody>';
  }

  function drawDragTable(r, rb) {
    const S = current.area, Sb = baseline.area;
    let h = '<thead><tr><th>Item</th><th>Baseline D/q (m²)</th><th>Modified D/q (m²)</th><th>Share of C_D0</th></tr></thead><tbody>';
    const tot = r.cruise.parts.reduce((s, p) => s + p.DA, 0);
    r.cruise.parts.forEach((p, i) => {
      const pb = rb.cruise.parts[i];
      h += `<tr><td>${p.name}</td><td class="num base">${pb.DA.toFixed(4)}</td><td class="num mod">${p.DA.toFixed(4)}</td><td class="num">${(p.DA / tot * 100).toFixed(1)} %</td></tr>`;
    });
    const tb = rb.cruise.parts.reduce((s, p) => s + p.DA, 0);
    h += `<tr><td><b>Total</b> (C_D0 = D/q ÷ S)</td><td class="num base">${tb.toFixed(4)} → ${(tb / Sb).toFixed(4)}</td><td class="num mod">${tot.toFixed(4)} → ${(tot / S).toFixed(4)}</td><td class="num">100 %</td></tr>`;
    document.getElementById('dragtable').innerHTML = h + '</tbody>';
  }

  // ------------------------------------------------------------- plan view
  function planGeom(a, r) {
    const g = r.model.geom;
    return { a, g, xNp: r.model.stab.xNp, SM: r.model.stab.SM };
  }
  function drawPlanform(r, rb) {
    const svg = document.getElementById('planform');
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const P = planGeom(current, r), B = planGeom(baseline, rb);
    const halfSpan = Math.max(P.a.span, B.a.span) / 2;
    const xMax = Math.max(P.a.fusLength, B.a.fusLength, P.a.xWing + P.a.hArm + 0.6, B.a.xWing + B.a.hArm + 0.6);
    const pad = 0.9;
    const vbW = 2 * halfSpan + 2 * pad, vbH = xMax + 1.6;
    const s = 60; // px per metre in viewBox units
    svg.setAttribute('viewBox', `0 0 ${(vbW * s).toFixed(0)} ${(vbH * s).toFixed(0)}`);
    const X = (y) => (y + halfSpan + pad) * s;   // spanwise -> svg x
    const Y = (x) => (x + 0.5) * s;              // longitudinal -> svg y (nose up)
    const el = C.el;

    const fuselagePath = (a) => {
      const L = a.fusLength, w = a.fusWidth / 2, pts = [];
      const N = 40;
      for (let i = 0; i <= N; i++) {
        const t = i / N, x = t * L;
        let half;
        if (t < 0.18) half = w * Math.sqrt(1 - Math.pow(1 - t / 0.18, 2));
        else if (t < 0.45) half = w;
        else half = w * (1 - 0.82 * Math.pow((t - 0.45) / 0.55, 1.2));
        pts.push([half, x]);
      }
      const right = pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`);
      const left = pts.slice().reverse().map((p) => `${X(-p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`);
      return 'M' + right.concat(left).join(' L') + ' Z';
    };
    const surfacePath = (xqc, cr, ct, halfb) => {
      const pts = [[-halfb, xqc - ct / 4], [0, xqc - cr / 4], [halfb, xqc - ct / 4],
        [halfb, xqc + 3 * ct / 4], [0, xqc + 3 * cr / 4], [-halfb, xqc + 3 * ct / 4]];
      return 'M' + pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' L') + ' Z';
    };
    const tailChords = (a) => { const lam = 0.6, cr = 2 * a.hArea / (a.hSpan * (1 + lam)); return { cr, ct: lam * cr }; };

    // baseline ghost
    const tb = tailChords(B.a);
    el('path', { d: fuselagePath(B.a), class: 'ghost' }, svg);
    el('path', { d: surfacePath(B.a.xWing, B.g.cr, B.g.ct, B.a.span / 2), class: 'ghost' }, svg);
    el('path', { d: surfacePath(B.a.xWing + B.a.hArm, tb.cr, tb.ct, B.a.hSpan / 2), class: 'ghost' }, svg);

    // modified aircraft
    const tc = tailChords(P.a);
    el('path', { d: surfacePath(P.a.xWing + P.a.hArm, tc.cr, tc.ct, P.a.hSpan / 2), class: 'surf' }, svg);
    el('path', { d: fuselagePath(P.a), class: 'fus' }, svg);
    el('path', { d: surfacePath(P.a.xWing, P.g.cr, P.g.ct, P.a.span / 2), class: 'surf' }, svg);
    el('line', { x1: X(-P.a.span / 2), x2: X(P.a.span / 2), y1: Y(P.a.xWing), y2: Y(P.a.xWing), class: 'qc' }, svg);
    // fin (seen edge-on from above)
    const fx = P.a.xWing + P.a.hArm, fc = P.a.vArea / P.a.vHeight;
    el('line', { x1: X(0), x2: X(0), y1: Y(fx - 0.45 * fc), y2: Y(fx + 0.75 * fc), stroke: '#1f2a33', 'stroke-width': 3 }, svg);

    // MAC bar on right wing
    const yM = P.g.yMac, xLeMac = P.a.xWing - P.g.mac / 4;
    el('line', { x1: X(yM), x2: X(yM), y1: Y(xLeMac), y2: Y(xLeMac + P.g.mac), class: 'mac' }, svg);
    el('text', { x: X(yM) + 8, y: Y(xLeMac + P.g.mac) + 16, class: 'lbl' }, svg).textContent = `MAC ${P.g.mac.toFixed(2)} m`;

    // span dimension
    const yd = Y(-0.15);
    el('path', { d: `M${X(-P.a.span / 2)},${yd - 6} V${yd + 6} M${X(P.a.span / 2)},${yd - 6} V${yd + 6} M${X(-P.a.span / 2)},${yd} H${X(P.a.span / 2)}`, class: 'dim' }, svg);
    el('text', { x: X(P.a.span * 0.25), y: yd - 6, class: 'dimtext', 'text-anchor': 'middle' }, svg).textContent = `b = ${P.a.span.toFixed(2)} m`;

    // CG and NP symbols, drawn at the left of the fuselage with leader lines
    const cgY = Y(P.a.xCg), npY = Y(P.xNp), lx = X(-P.a.fusWidth / 2) - 18;
    const r0 = 7;
    el('circle', { cx: X(0), cy: cgY, r: r0, class: 'cg-b' }, svg);
    el('path', { d: `M${X(0)},${cgY} L${X(0) + r0},${cgY} A${r0},${r0} 0 0 1 ${X(0)},${cgY + r0} Z M${X(0)},${cgY} L${X(0) - r0},${cgY} A${r0},${r0} 0 0 1 ${X(0)},${cgY - r0} Z`, class: 'cg-a' }, svg);
    el('path', { d: `M${X(0) - 7},${npY - 6} L${X(0) + 7},${npY - 6} L${X(0)},${npY + 6} Z`, class: 'np' }, svg);
    el('line', { x1: X(0) - 10, x2: lx, y1: cgY, y2: cgY, class: 'dim' }, svg);
    el('line', { x1: X(0) - 10, x2: lx, y1: npY, y2: npY, class: 'dim' }, svg);
    const bot = Math.max(cgY, npY);
    el('text', { x: lx - 4, y: cgY + (cgY <= npY ? -4 : 14), class: 'lbl', 'text-anchor': 'end' }, svg).textContent = `CG ${P.a.xCg.toFixed(2)} m`;
    el('text', { x: lx - 4, y: npY + (npY > cgY ? 14 : -4), class: 'lbl', 'text-anchor': 'end' }, svg).textContent = `NP ${P.xNp.toFixed(2)} m`;
    el('text', { x: lx - 4, y: bot + 30, class: 'dimtext', 'text-anchor': 'end' }, svg).textContent = `static margin ${(P.SM * 100).toFixed(1)} % MAC`;

    // scale bar
    const sy = Y(xMax + 0.6);
    el('path', { d: `M${X(halfSpan - 1)},${sy} H${X(halfSpan)} M${X(halfSpan - 1)},${sy - 5} V${sy + 5} M${X(halfSpan)},${sy - 5} V${sy + 5}`, class: 'dim' }, svg);
    el('text', { x: X(halfSpan - 0.5), y: sy - 8, class: 'dimtext', 'text-anchor': 'middle' }, svg).textContent = '1 m';
    el('text', { x: X(-halfSpan), y: sy + 4, class: 'dimtext' }, svg).textContent = 'stations from nose · quarter-chord line dash-dot';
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
      const eta = i / 60 * 0.98;
      atStall.push([eta * 100, llt.sectionCl(st.alpha, eta)]);
      atCruise.push([eta * 100, llt.sectionCl(alC, eta)]);
    }
    return { atStall, atCruise };
  }

  function drawCharts(r, rb) {
    const pc = powerCurve(r, current), pb = powerCurve(rb, baseline);
    C.lineChart(document.getElementById('ch-power'), {
      x: { label: 'True airspeed (kt)' }, y: { label: 'Power (kW)', min: 0 },
      series: [
        { pts: pb.req, cls: 's-base' }, { pts: pb.av, cls: 's-base2' },
        { pts: pc.av, cls: 's-mod2' }, { pts: pc.req, cls: 's-mod' },
      ],
      marks: [{ x: current.cruiseTAS / KT, y: r.cruise.Preq / 1000, label: 'cruise', anchor: 'end' }],
      legend: [{ cls: 's-mod', label: 'required' }, { cls: 's-mod2', label: 'available' }, { cls: 's-base', label: 'baseline' }],
    });

    const cc = climbCurve(r), cb = climbCurve(rb);
    C.lineChart(document.getElementById('ch-climb'), {
      x: { label: 'Best rate of climb (ft/min)', min: 0 }, y: { label: 'Pressure altitude (ft)', min: 0 },
      series: [{ pts: cb, cls: 's-base' }, { pts: cc, cls: 's-mod' }],
      vlines: [{ x: 100, label: 'service ceiling: 100 ft/min' }],
      legend: [{ cls: 's-mod', label: 'modified' }, { cls: 's-base', label: 'baseline' }],
    });

    const pl = polarCurve(r), plb = polarCurve(rb);
    // tangent from origin: point of max CL/CD on the curve
    let best = pl[0];
    pl.forEach((p) => { if (p[1] / p[0] > best[1] / best[0]) best = p; });
    C.lineChart(document.getElementById('ch-polar'), {
      x: { label: 'Drag coefficient C_D', min: 0 }, y: { label: 'Lift coefficient C_L', min: 0 },
      series: [{ pts: plb, cls: 's-base' }, { pts: pl, cls: 's-mod' },
        { pts: [[0, 0], [best[0] * 1.3, best[1] * 1.3]], cls: 's-thin' }],
      marks: [{ x: best[0], y: best[1], label: `L/D max ${(best[1] / best[0]).toFixed(1)}`, anchor: 'start' },
        { x: r.cruise.CD, y: r.cruise.CL, cls: 'm-ink', label: 'cruise' }],
      legend: [{ cls: 's-mod', label: 'modified' }, { cls: 's-base', label: 'baseline' }],
    });

    const sc = spanCurves(r), sb = spanCurves(rb);
    C.lineChart(document.getElementById('ch-span'), {
      x: { label: 'Spanwise station (% semi-span, root = 0)', min: 0, max: 100 }, y: { label: 'Section lift coefficient c_l', min: 0 },
      series: [{ pts: sb.atStall, cls: 's-base' }, { pts: sc.atCruise, cls: 's-thin' }, { pts: sc.atStall, cls: 's-mod' }],
      hlines: [{ y: current.clmax, cls: 'limit', label: `section c_l,max ${current.clmax.toFixed(2)}` }],
      marks: [{ x: r.model.stall.eta * 100, y: current.clmax, label: 'first to stall', anchor: r.model.stall.eta > 0.6 ? 'end' : 'start' }],
      legend: [{ cls: 's-mod', label: 'at stall onset' }, { cls: 's-thin', label: 'at cruise' }, { cls: 's-base', label: 'baseline at stall' }],
    });
  }

  // ------------------------------------------------------------------- go
  syncInputs();
  render();
})();

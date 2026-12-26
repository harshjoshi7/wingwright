/* Airfoil analysis against the Python package it was ported from. Run: node tests/airfoil.js */
'use strict';
const fs = require('fs'), path = require('path');
const A = require('../js/airfoil.js'), LIB = require('../js/airfoils.js');
const ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'airfoil_ref.json')));
const raw = fs.readFileSync(path.join(__dirname, '../js/airfoil-net.bin')), net = A.unpack(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
let bad = 0; const ok = (name, pass, note) => { if (!pass) bad++; console.log(`${pass ? '  ok ' : 'FAIL '} ${name}${note ? '  ' + note : ''}`); };

// 1. Same numbers as the Python package (the weights here are 16-bit, there 32-bit)
const worst = {};
ref.forEach((c) => c.alpha.forEach((a, i) => {
  const r = A.evaluate(net, c.k, a, c.Re, { mach: c.mach, ncrit: c.ncrit, bl: true });
  const d = { cl: r.cl - c.cl[i], cd: r.cd / c.cd[i] - 1, cm: r.cm - c.cm[i], transition: r.xtrU - c.xtr[i], confidence: r.conf - c.conf[i], 'edge speed': r.upper.ue[5] - c.ue5[i], theta: r.upper.theta[25] / c.theta25[i] - 1, H: r.upper.H[25] / c.H25[i] - 1 };
  Object.entries(d).forEach(([k, v]) => { worst[k] = Math.max(worst[k] || 0, Math.abs(v)); });
}));
const LIMIT = { cl: 0.004, cd: 0.01, cm: 0.001, transition: 0.01, confidence: 0.01, 'edge speed': 0.01, theta: 0.02, H: 0.02 };
Object.entries(LIMIT).forEach(([k, l]) => ok(`${k}: largest difference in ${ref.length * ref[0].alpha.length} points`, worst[k] < l, `${worst[k].toExponential(1)} (limit ${l})`));

// 2. Own Kulfan fit
['2412', '0012', '4415', '6409'].forEach((code) => {
  const k = A.naca(code), c = ref.find((r) => r.name === 'naca' + code).k, r = A.evaluate(net, k, 5, 3e6), q = A.evaluate(net, c, 5, 3e6);
  const e = Math.max(...A.nacaPoints(code, 60).slice(1, 60).filter((p) => p[0] > 0.01).map((p) => Math.abs(p[1] - A.surface(k, p[0], 1))));
  ok(`NACA ${code} shape behind the nose`, e < 1e-3 && Math.abs(r.cl - q.cl) < 0.01 && Math.abs(r.cd / q.cd - 1) < 0.03, `largest misfit ${(e * 1e3).toFixed(2)} mm on a 1 m chord, cl ${r.cl.toFixed(3)} / ${q.cl.toFixed(3)}`);
});

// Thickness and camber set by the sliders of the test lab come out as asked, whichever was moved before
{ const from = LIB.map((a) => a.k).concat(['2412', '0012', '6409'].map((c) => A.naca(c))); let worstT = 0, worstC = 0, other = 0;
  from.forEach((k0) => [[5, 0], [25, 0], [5, 8], [25, 8], [12, 2], [8, 0.5]].forEach(([t, c]) => [['t', 'c'], ['c', 't']].forEach((order) => {
    let k = A.scaled(k0, 't', 0.05); k = A.scaled(k, 'c', 0); order.forEach((w) => { k = A.scaled(k, w, (w === 't' ? t : c) / 100); });
    const m = A.measure(k); worstT = Math.max(worstT, Math.abs(100 * m.t - t)); worstC = Math.max(worstC, Math.abs(100 * m.c - c));
    other = Math.max(other, Math.abs(A.surface(k, 1, 1) - A.surface(k0, 1, 1))); })));
  ok('thickness and camber can be set exactly', worstT < 0.01 && worstC < 0.01 && other < 1e-9, `off by at most ${worstT.toFixed(4)} and ${worstC.toFixed(4)} % of the chord`); }

// 3. Against wind-tunnel values: Abbott and von Doenhoff, Theory of Wing Sections, NACA 2412 and 0012, smooth
const p24 = A.polar(net, A.naca('2412'), 3.1e6), p00 = A.polar(net, A.naca('0012'), 3.0e6);
console.log('NACA 2412', JSON.stringify(Object.fromEntries(Object.entries(p24).filter(([k]) => k !== 'pts').map(([k, v]) => [k, +v.toPrecision(4)]))));
ok('NACA 2412 zero-lift angle, tunnel -2.0 deg', Math.abs(p24.alphaL0 + 2.0) < 0.3, p24.alphaL0.toFixed(2));
ok('NACA 2412 pitching moment, tunnel -0.047', Math.abs(p24.cm0 + 0.047) < 0.01, p24.cm0.toFixed(3));
// like XFOIL, the network gives too much maximum lift; the aircraft analysis multiplies it by CLMAX_FACTOR
ok('NACA 2412 largest lift, tunnel 1.6 to 1.7', p24.clmax * A.CLMAX_FACTOR > 1.5 && p24.clmax * A.CLMAX_FACTOR < 1.7, `${p24.clmax.toFixed(2)} from the network, ${(p24.clmax * A.CLMAX_FACTOR).toFixed(2)} used`);
ok('NACA 0012 is symmetric', Math.abs(p00.alphaL0) < 1e-6 && Math.abs(p00.cm0) < 1e-3);

// 4. Library and coordinate files
ok('library', LIB.every((a) => { const p = A.polar(net, a.k, 3e6, { step: 1 }); return a.k.length === 18 && p.clmax > 1 && p.clmax < 2.4 && p.a0 > 5 && p.a0 < 7.5 && p.pts.every((q) => q.cd > 0.002); }), LIB.map((a) => a.name).join(', '));
const dat = 'Test 4415\n' + A.nacaPoints('4415', 30).map((p) => { const c = Math.cos(0.05), s = Math.sin(0.05); return `${(3 * (c * p[0] - s * p[1]) + 1).toFixed(5)} ${(3 * (s * p[0] + c * p[1])).toFixed(5)}`; }).join('\n');
const read = A.parseDat(dat), m = A.measure(read.k);
ok('turned, shifted and scaled coordinate file', read.name === 'Test 4415' && Math.abs(m.t - 0.15) < 0.002 && Math.abs(m.c - 0.04) < 0.002, `thickness ${(100 * m.t).toFixed(1)} %, camber ${(100 * m.c).toFixed(1)} %`);
const up = A.nacaPoints('2412', 25).slice(0, 26).reverse(), lo = A.nacaPoints('2412', 25).slice(25), led = `NACA 2412\n 26. 26.\n\n${up.map((p) => p.join(' ')).join('\n')}\n\n${lo.map((p) => p.join(' ')).join('\n')}`;
ok('Lednicer file', Math.abs(A.measure(A.parseDat(led).k).t - 0.12) < 0.002);
let threw = 0; ['', 'hello\n1 2\n', Array.from({ length: 40 }, (_, i) => `${i} ${Math.sin(i * 7)}`).join('\n')].forEach((t) => { try { A.parseDat(t); } catch (e) { threw++; } });
ok('files that are not airfoils are refused', threw === 3);
const t0 = Date.now(); for (let i = 0; i < 200; i++) A.evaluate(net, LIB[1].k, i / 20, 2e6); console.log(`speed: ${((Date.now() - t0) / 200).toFixed(2)} ms a point`);
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);

/* The charts of the engineering bench with curves no screen can hold: node tests/charts.js */
'use strict';
let bad = 0; const ok = (name, good, note) => { if (!good) bad++; console.log(`${good ? 'PASS' : 'FAIL'}  ${name}${note ? '  ' + note : ''}`); };

// just enough of a page to draw on
const node = (tag) => ({ tag, attrs: {}, kids: [], setAttribute(k, v) { this.attrs[k] = String(v); }, appendChild(c) { this.kids.push(c); return c; }, removeChild(c) { this.kids.splice(this.kids.indexOf(c), 1); }, get firstChild() { return this.kids[0]; }, addEventListener() {}, isConnected: true });
global.document = { createElementNS: (ns, tag) => node(tag), createElement: () => ({ getContext: () => ({ measureText: (t) => ({ width: 7 * t.length }) }) }), body: {} };
global.getComputedStyle = () => ({ paddingLeft: '0', paddingRight: '0', fontFamily: 'x' });
const { WWChart } = require('../js/charts.js');
function chart(cfg) {
  const svg = node('svg'); svg.parentElement = { clientWidth: 520 }; const t0 = Date.now(); WWChart.lineChart(svg, cfg);
  const all = []; (function walk(n) { all.push(n); n.kids.forEach(walk); })(svg);
  return { ms: Date.now() - t0, all, paths: all.filter((n) => n.tag === 'path' && /series/.test(n.attrs.class)).map((n) => n.attrs.d), text: all.map((n) => n.textContent).filter(Boolean).join(' '), junk: all.some((n) => Object.values(n.attrs).some((v) => /NaN|Infinity|e\+/.test(v))) };
}
const time = Array.from({ length: 301 }, (_, i) => i / 5), axes = { x: { label: 'Time (s)', min: 0, max: 60 }, y: { label: 'Change of airspeed (kt)', min: -20, max: 20 } };

// an unstable aircraft: the disturbance grows without end
[1, 6, 11].forEach((s) => {
  const c = chart({ ...axes, series: [{ pts: time.map((t) => [t, 5 * Math.exp(s * t) * Math.cos(t)]), cls: 'a' }], hlines: [{ y: 0 }], legend: [{ cls: 'a', label: 'this design' }] });
  ok(`curve that grows to 10^${Math.round(Math.log10(5) + s * 60 / Math.LN10)}`, c.ms < 500 && !c.junk && c.paths.length === 1, `${c.ms} ms`);
});
const wild = chart({ ...axes, series: [{ pts: [[0, 0], [1, 1e308], [2, -1e308], [3, Infinity], [4, NaN], [5, 3]], cls: 'a' }], hlines: [{ y: 1e300, label: 'limit' }], vlines: [{ x: 1e300, label: 'far' }], marks: [{ x: 1e300, y: 1e300, label: 'mark' }, { x: 5, y: 3, label: 'here' }] });
ok('largest numbers, no number at all, lines and marks far outside', wild.ms < 500 && !wild.junk && /here/.test(wild.text) && !/far|limit/.test(wild.text), `${wild.ms} ms`);
// an ordinary curve is drawn through its points
const flat = chart({ ...axes, series: [{ pts: [[0, -20], [30, 0], [60, 20]], cls: 'a' }] }).paths[0].match(/-?[\d.]+/g).map(Number);
ok('ordinary curve', Math.abs(flat[2] - (flat[0] + flat[4]) / 2) < 0.11 && Math.abs(flat[3] - (flat[1] + flat[5]) / 2) < 0.11 && flat[1] > flat[5]);
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);

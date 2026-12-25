/* Writes the design records the 6-DOF simulator's tests fly (flight-model/tests/js/designs.json):
 *   node tests/make_sim_designs.js > flight-model/tests/js/designs.json */
const path = require('path');
const js = (f) => require(path.join(__dirname, '..', 'js', f));
const W = js('physics.js'), P = js('presets.js'), F = js('flysim.js'), X = js('analysis.js');
const cases = Object.keys(P).map((k) => [k, P[k]]);
cases.push(['c172_long_wing', { ...P.trainer4, span: 14, area: 18 }]);
cases.push(['c172_low_power', { ...P.trainer4, powerSL: 95000 }]);
cases.push(['tourer_small_tail', { ...P.tourer, hArea: 2.2, vArea: 1.1 }]);
const out = {};
for (const [key, ac] of cases) { const r = W.analyse(ac); out[key] = F.record(W, ac, r, { c172: P.trainer4, name: ac.name, analysis: X.forFlight(ac, r) }); }
console.log('{\n' + Object.entries(out).map(([k, d]) => JSON.stringify(k) + ': ' + JSON.stringify(d)).join(',\n') + '\n}');

/*
 * The wing, the tail and the body fit together on every design the sliders and handles can reach: a high wing covers the roof
 * from its leading to its trailing edge, a low wing stays inside the belly, the wing keeps clear of the propeller and the body
 * reaches the tailplane. Also: the usual body is unchanged. Run: node tests/joint.js
 */
'use strict';
const F = require('../js/fuselage.js'), W = require('../js/physics.js'), P = require('../js/presets.js'); let bad = 0;
const say = (ok, text) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); }, list = P.PRESETS || P;

/** Worst places of one design [m]: roof above the wing, wing below the belly, tail behind the body, wing in front of the propeller. */
function worst(a) {
  const cr = 2 * a.area / (a.span * (1 + a.taper)), Lo = F.layout(a, { cr, ct: cr * a.taper }, a.xWing + 0.25), S = Lo.shape, R = Lo.root, w = { roof: -9, belly: -9, tail: Lo.zTail - S.L, prop: 0.75 * S.spinL - R.LE, bend: 0 };
  for (let i = 1; i < 60; i++) { const z = R.LE + (R.TE - R.LE) * i / 60; if (z < S.spinL || z > S.L) continue; if (R.high) w.roof = Math.max(w.roof, S.topZ(z) - R.skin(z) - R.thick(z)); else w.belly = Math.max(w.belly, S.botZ(z) - (R.skin(z) - R.thick(z))); }
  let was = -1; for (let i = 0; i <= 200; i++) { const b = S.share(S.L * i / 200); if (!(b > was)) w.bend++; was = b; }      // stations of the body keep their order
  return w;
}
{ const a = list.trainer4, cr = 2 * a.area / (a.span * (1 + a.taper)), S = F.bodyOf(a, cr), Q = F.shape(a.fusLength, a.fusWidth); let d = 0; for (let z = 0; z < 8.28; z += 0.05) d = Math.max(d, Math.abs(S.topZ(z) - Q.topZ(z)), Math.abs(S.botZ(z) - Q.botZ(z))); say(d < 1e-9, `The Cessna 172 as it comes keeps its body (largest change ${d.toExponential(1)} m)`); }
let seed = 5; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647, RANGE = { span: [5, 25], area: [5, 40], taper: [0.2, 1], incidenceDeg: [-3, 6], xWing: [0.5, 8], fusLength: [4, 18], fusWidth: [0.5, 2.5], hArea: [0.4, 8], hSpan: [1, 8], hArm: [1.5, 10] };
for (const [name, p] of Object.entries(list)) {
  const top = { roof: -9, belly: -9, tail: -9, prop: -9, bend: 0 }, keep = (w) => Object.keys(top).forEach((k) => { top[k] = Math.max(top[k], w[k]); }); let n = 0;
  const go = (c) => { const a = Object.assign({}, p, c); a.xWing = Math.max(a.xWing, F.leastXWing(a)); keep(worst(a)); n++; };
  for (let x = 1.6; x <= p.xWing + 1.3; x += 0.1) for (const k of [0.45, 1, 2.2]) go({ xWing: x, hArm: p.hArm + p.xWing - x, area: p.area * k });      // the handles of the hangar
  for (let i = 0; i < 4000; i++) { const c = { naca: ['0006', '2412', '4415', '6424'][i % 4], wingMount: i % 2 ? 'high' : 'low' }; for (const [k, [lo, hi]] of Object.entries(RANGE)) if (r() < 0.5) c[k] = lo + (hi - lo) * r(); go(c); }      // every slider of the bench
  say(top.roof <= 0.001 && top.belly <= 0.001 && top.tail < 0 && top.prop < 0 && !top.bend, `${name}, ${n} designs: roof over the wing ${top.roof.toFixed(3)}, wing under the belly ${top.belly.toFixed(3)}, tail behind the body ${top.tail.toFixed(3)}, wing ahead of the propeller ${top.prop.toFixed(3)} m (all must be below zero)`);
}
process.exit(bad ? 1 : 0);

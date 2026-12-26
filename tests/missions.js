/*
 * Checks for the hangar jobs. Run: node tests/missions.js
 *   - every job starts airworthy, inside the rules and without a medal, so there is something to win;
 *   - gold can be reached in every job with a design found by search (GOLD below), inside the workshop hours;
 *   - the smoke's vortex model agrees with lifting-line theory.
 */
'use strict';
const path = require('path'), fs = require('fs');
const js = (f) => path.join(__dirname, '..', 'js', f);
const W = require(js('physics.js')), P = require(js('presets.js')), J = require(js('missions.js'));
let pass = 0, fail = 0;
const ok = (name, cond, detail) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' (' + detail + ')' : ''}`); };

const GOLD = JSON.parse(fs.readFileSync(path.join(__dirname, 'gold_designs.json'), 'utf8'));

for (const job of J.JOBS) {
  const s = J.startOf(job, P), v0 = J.judge(job, s, W.analyse(s), s);
  ok(`${job.id}: stock aircraft is airworthy and costs no hours`, v0.airworthy && v0.spent === 0);
  ok(`${job.id}: stock aircraft wins nothing`, v0.medal === 0, `${v0.value.toFixed(1)} ${job.score.unit}`);
  const m = job.score.medals, b = job.score.better;
  ok(`${job.id}: medals get harder`, (m[1] - m[0]) * b > 0 && (m[2] - m[1]) * b > 0);
  const d = Object.assign({}, s, GOLD[job.id]), v = J.judge(job, d, W.analyse(d), s);
  ok(`${job.id}: gold within reach`, v.medal === 3, `${v.value.toFixed(1)} ${job.score.unit}, ${v.spent.toFixed(0)} of ${job.budget} h${v.faults.length ? ', ' + v.faults[0] : ''}`);
  const over = Object.assign({}, d, { span: d.span + 1 + job.budget / J.HOURS.span });
  ok(`${job.id}: no medal over the hours`, J.judge(job, over, W.analyse(over), s).medal === 0);
}
{ // a fault grounds the aircraft whatever the score
  const job = J.JOBS[0], s = J.startOf(job, P), d = Object.assign({}, s, GOLD.farm, { massBag: 200, xBag: 6 }), v = J.judge(job, d, W.analyse(d), s);
  ok('a balance fault grounds the aircraft', !v.airworthy && v.medal === 0, v.faults[0]);
}

(async () => {   // smoke.js is a browser module that imports three.js; take only its vortex functions
  const src = fs.readFileSync(js('smoke.js'), 'utf8').replace(/^import .*$/m, '').replace(/export function createSmoke[\s\S]*$/, '');
  const { sheet, induced } = await import('data:text/javascript,' + encodeURIComponent(src));
  // untwisted wing with an elliptical chord is close to taper 0.45: downwash at the lifting line = CL / (pi A), twice that far behind
  const ac = Object.assign({}, P.trainer4, { washoutDeg: 0, taper: 0.45, naca: '0012', span: 16, area: 16 }), r = { model: W.buildModel(ac) };
  const sh = sheet(ac, r, 5 * Math.PI / 180), want = sh.CL / (Math.PI * 16);
  const near = -induced(sh, 1.0, 0, 0).w, far = -induced(sh, 1.0, 0, 60).w;
  ok('downwash at the wing', Math.abs(near / want - 1) < 0.15, `${near.toFixed(4)} against ${want.toFixed(4)}`);
  ok('downwash far behind is twice as large', Math.abs(far / near - 2) < 0.1, (far / near).toFixed(3));
  // the free build lets any aircraft that leaves the ground try a take-off
  const weak = Object.assign({}, P.trainer4, { powerSL: 60000, massFront: 300 }), tw = W.analyse(weak).field.takeoff, tn = W.analyse(P.trainer4).field.takeoff;
  ok('free build: runway for the stock aircraft', J.freeStrip(tn) >= tn.total && J.freeStrip(tn) < tn.total + 101, `${J.freeStrip(tn)} m`);
  ok('free build: an engine too weak to climb still gets a runway with an end', tw.possible && tw.total === Infinity && J.freeStrip(tw) > tw.groundRoll && J.freeStrip(tw) <= 4000, `${J.freeStrip(tw)} m`);
  ok('upwash outside the tip', induced(sh, 9.5, 0, 10).w > 0);
  ok('air is faster above the wing than below', induced(sh, 2, 0.3, 0).u > 0 && induced(sh, 2, -0.3, 0).u < 0);
  ok('smoke above the wing drifts inwards', induced(sh, 7.5, 0.5, 10).v < 0 && induced(sh, 7.5, -0.5, 10).v > 0);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();

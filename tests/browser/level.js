/*
 * When the simulator lowers or raises its graphics level by itself during a flight, the picture must not stand still: the shaders of the new
 * level are built beforehand, none in the picture that changes over.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const { local } = require('./local.js');
let failed = 0; const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

(async () => {
  const s = await local(), p = await s.page({ viewport: { width: 480, height: 300 } }), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (/THREE\.|INVALID|GL_/.test(m.text()) && !/ReadPixels/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  const ready = async () => { await p.waitForFunction(() => window.__sim && __sim.land?.there && document.body.classList.contains('ready-to-fly'), null, { timeout: 90000 });   await p.evaluate(() => { document.querySelector('[data-start=air]').click(); __gfx.tuned = __gfx.tune.bind(__gfx); __gfx.tune = () => {}; }); await p.waitForTimeout(6000); };
  await p.addInitScript(() => localStorage.setItem('sixdof-graphics', JSON.stringify({ pick: 'auto', level: 'medium', ratio: 0.85 })));
  await p.goto(s.base, { waitUntil: 'domcontentloaded', timeout: 90000 }); await ready();
  const level = await p.evaluate(async () => {                       // another airport in the middle of it: half of what is being prepared is thrown away
    const a = document.getElementById('airport'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); __gfx.turn('low'); while (!__gfx.coming?.had) await wait(5); a.value = (+a.value + 1) % a.options.length; a.dispatchEvent(new Event('change'));
    const t = performance.now(); while ((__gfx.level !== 'low' || !__sim.land.there) && performance.now() - t < 90000) await wait(50); await wait(1500); return __gfx.level;
  });
  say(level === 'low', 'another airport while the level changes');
  await p.reload({ waitUntil: 'domcontentloaded' }); await ready();
  for (const [to, work] of [['low', 99], ['medium', 1]]) {
    const r = await p.evaluate(async ([to, work]) => {
      const g = __gfx, gl = g.gl, link = gl.linkProgram, draw = g.render, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); let n = 0, inside = 0, early = 0, at = null, level = g.level, most = 0, ahead = false, stray = 0; const prepare = g.prepare; g.prepare = function (...a) { ahead = true; try { return prepare.apply(g, a); } finally { ahead = false; } };
      gl.linkProgram = function (x) { if (at === null) { early++; if (!ahead) stray++; } else if (n <= at + 1) inside++; return link.call(gl, x); };
      g.render = function (a, b) { if (at === null && g.level !== level) at = n; n++; const e = early; draw.call(g, a, b); most = Math.max(most, early - e); if (at === null && g.level !== level) at = n; };
      const q = g.spent; for (let i = 0; i < 9 && !g.coming; i++) { q.slow = q.calm = 9; q.wait = 0; q.up = false; g.lowered = -1e9; g.ratio = work > 9 ? g.low : g.top; g.quality.reach = g.L.reach; g.took.push(work, work, work); q.n = 99; q.sum = 99 / 60; g.tuned(1 / 60, false); }
      const asked = !!g.coming, t = performance.now(); while ((g.level !== to || n < at + 3) && performance.now() - t < 60000) await wait(50); gl.linkProgram = link; g.render = draw;
      delete g.prepare; return { stray, asked, level: g.level, early, inside, most };
    }, [to, work]);
    say(r.asked && r.level === to, `automatic change to ${to}`); say((r.early > 5 || to === 'medium') && r.inside === 0 && r.stray === 0 && r.most < 3, `${to}: ${r.early} shaders built beforehand, at most ${r.most} in one picture, ${r.stray} while drawing, ${r.inside} in the picture that changes over`);
    await p.waitForTimeout(2000);
  }
  say(!errors.length, `no errors ${[...new Set(errors)].slice(0, 2).join(' | ')}`); await s.close(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/*
 * The paint shop: in every theme and every set of ready colours the tips have the colour that covers most of the fuselage besides
 * the base coat, a change reaches the aircraft and the simulator, and what older visits and links stored still works.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const { local } = require('./local.js');
let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

(async () => {
  const s = await local(), site = s.base.replace(/fly\/$/, ''), p = await s.page({ viewport: { width: 1081, height: 839 } }), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(60000);
  try {
    await p.addInitScript(() => { if (!localStorage['ww-seen']) Object.entries({ 'ww-seen': 1, 'ww-mode': 'hangar', 'ww-paint': 2 }).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))); });
    await p.goto(site, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.WWHangar && document.body.classList.contains('loaded'));
    const out = await p.evaluate(async () => {
      const L = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/livery.js'))), rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), rows = [];
      const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true }); cv.width = 400; cv.height = 120;
      const px = (part, w, h, job) => { g.setTransform(cv.width / w, 0, 0, cv.height / h, 0, 0); L.draw(g, job, part, w, h); return g.getImageData(0, 0, cv.width, cv.height).data; };
      for (const t of L.THEMES) for (const [n, ...colors] of t.sets) {
        const job = L.paintJob({ theme: t.id, colors }), pal = job.colors.map(rgb), area = pal.map(() => 0), d = px('body', 8.28, 2.4, job);
        for (let i = 0; i < d.length; i += 4) { let best = 0, near = 1e9; pal.forEach((c, k) => { const q = (c[0] - d[i]) ** 2 + (c[1] - d[i + 1]) ** 2 + (c[2] - d[i + 2]) ** 2; if (q < near) { near = q; best = k; } }); area[best]++; }
        const tips = ['wing', 'tail', 'fin'].every((part) => { const e = px(part, 5, 1.5, job), i = 4 * (60 * cv.width + cv.width - 6), m = rgb(L.tipColour(job)); return m.every((v, k) => Math.abs(v - e[i + k]) < 12); });
        rows.push({ name: `${t.id}, ${n}`, main: area.slice(1).every((v) => v <= area[1]), tips: tips && L.tipColour(job) === job.colors[1], area: area.map((v) => Math.round(100 * v / (d.length / 4))) });
      }
      const old = [L.paintJob(2).colors[1], L.paintJob(['#112233', '#445566']).colors.join(), L.paintJob({ theme: 'gone', colors: ['red'], finish: 'constructor' }).theme, L.paintJob(null).theme];
      return { rows, old };
    });
    for (const r of out.rows) if (!r.main || !r.tips) say(false, `${r.name}: main colour ${r.main ? 'covers most' : 'does not cover most'}, tips ${r.tips ? 'match' : 'differ'} (${r.area} %)`);
    say(out.rows.length > 50, `${out.rows.length} paint jobs looked at: tips in the main colour of the fuselage`);
    say(out.old.join(' ') === '#c3301f #f4f4f2,#112233,#445566 classic classic', `older paints are still read (${out.old.join(' ')})`);
    await p.evaluate(() => { WWHangar.mode('hangar'); WWHangar.openFree(); });
    say(await p.evaluate(() => WWHangar.view.paint.colors[1] === '#c3301f'), 'the paint of an earlier visit is on the aircraft');
    await p.click('#btn-paint'); await p.click('[data-theme="flames"]'); await p.click('[data-set="3"]'); await p.click('[data-page="own"]'); await p.fill('[data-own="4"]', '#00ff88'); await p.click('[data-finish="satin"]');
    await p.waitForFunction(() => WWHangar.view.paint.finish === 'satin');
    say(await p.evaluate(() => { const q = WWHangar.view.paint; return q.theme === 'flames' && q.colors[1] === '#1c5fe0' && q.tip === '#00ff88' && !document.getElementById('tip-auto').checked; }), 'theme, ready colours, own tip colour and finish reach the aircraft');
    await p.click('#tip-auto'); say(await p.evaluate(() => document.querySelector('[data-own="4"]').value === '#1c5fe0'), 'the tips go back to the main colour');
    await p.click('#shop-x'); say(await p.evaluate(() => document.getElementById('shop').hidden && document.querySelector('.tag-card').offsetWidth > 0), 'the panel closes and the hangar is back');
    await p.click('#btn-ctl'); await p.waitForTimeout(400); await p.click('#btn-ctl'); say(await p.evaluate(() => Object.values(WWHangar.view.craft.movers).every((m) => m.material.map)), 'the control surfaces keep their paint after they were shown');
    await p.click('#btn-fly'); await p.waitForFunction(() => window.__plane && window.__sim);
    say(await p.evaluate(() => { const q = __sim.design.shape.paint; return q.theme === 'flames' && q.finish === 'satin' && q.tip === null && !!__plane.userData.parts.hull[0].material.map; }), 'the simulator has the same paint job');
  } catch (e) { say(false, e.message.slice(0, 400)); }
  if (errors.length) say(false, errors.slice(0, 3).join(' | '));
  await s.close(); console.log(failed ? `${failed} failed` : 'The paint shop works'); process.exit(failed ? 1 : 0);
})();

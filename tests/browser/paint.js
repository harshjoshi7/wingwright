/*
 * The windows and the stripes of a design must be on its skin in the simulator, not under it. They lie 6 mm above the skin and
 * are lifted by a depth offset, which once worked the wrong way round and left every design plain white. Here each of them is
 * painted in one plain colour, and what is seen of them is compared with what is seen when nothing lies under them.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const { local } = require('./local.js');

let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

/** Runs in the page: share of the windows and stripes that is seen, from the side, from behind above and from ahead. */
function seen() {
  const T = __THREE, g = __gfx.renderer, W = 600, H = 400, plane = __plane, home = plane.parent, { hull } = plane.userData.parts, skin = hull[0], trim = hull.slice(1), out = [];
  const S = new T.Scene(), c = new T.PerspectiveCamera(38, W / H, 0.1, 30000), rt = new T.WebGLRenderTarget(W, H), px = new Uint8Array(W * H * 4), at = plane.position.clone(), axis = (...v) => new T.Vector3(...v).applyQuaternion(plane.quaternion);
  const draws = window.__draws; draws.on = true; S.add(plane); hull.forEach((o) => { o.visible = true; });
  const kept = trim.map((o) => o.material); trim.forEach((o, i) => { const m = kept[i]; o.material = new T.MeshBasicMaterial({ color: 0xff00ff, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits }); });
  const count = () => { g.setRenderTarget(rt); g.clear(); g.render(S, c); g.readRenderTargetPixels(rt, 0, 0, W, H, px); g.setRenderTarget(null); let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 200 && px[i + 1] < 60 && px[i + 2] > 200) n++; return n; };
  for (const [name, a, r, u] of [['from the side', 0, 1, 0.12], ['from behind', -0.8, -0.7, 0.5], ['from ahead', 0.8, -0.8, 0.35]]) {
    c.position.copy(at).addScaledVector(axis(1, 0, 0), 13 * a).addScaledVector(axis(0, 1, 0), 13 * r).addScaledVector(axis(0, 0, -1), 13 * u); c.up.copy(axis(0, 0, -1)); c.lookAt(at); c.updateMatrixWorld();
    const n = count(); skin.visible = false; const all = count(); skin.visible = true; out.push({ name, n, all });
  }
  trim.forEach((o, i) => { o.material = kept[i]; }); home.add(plane); draws.on = false; return { out, reversed: __gfx.reversed };
}

(async () => {
  const s = await local(), site = s.base.replace(/fly\/$/, '');
  const DESIGNS = [['trainer4', false], ['tourer', false], ['trainer4', true]];
  for (const [preset, phone] of DESIGNS) {
    const p = await (await s.browser.newContext(phone ? { viewport: { width: 800, height: 380 }, isMobile: true, hasTouch: true } : { viewport: { width: 1081, height: 839 } })).newPage(), tag = `${preset}${phone ? ' on a phone' : ''}`; p.setDefaultTimeout(90000);
    try {
      await p.route(/arcgis|wien|basemap|usgs|amazonaws|linz|ign\.es|ca\.gov/, (r) => r.abort());
      await p.addInitScript(() => {
        Object.entries({ 'ww-seen': 1, 'ww-mode': 'hangar' }).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))); window.__draws = { on: false };
        for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) { const real = WebGL2RenderingContext.prototype[f]; WebGL2RenderingContext.prototype[f] = function (...a) { if (window.__draws.on) real.apply(this, a); }; }
      });
      await p.goto(site, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.WWHangar && document.body.classList.contains('loaded'));
      await p.evaluate((k) => { WWHangar.openFree(); WWApp.set({ ...window.WW_PRESETS[k] }, false); document.getElementById('btn-fly').click(); }, preset);
      await p.waitForFunction(() => window.__plane && window.__gfx && window.__sim && __sim.land && __sim.land.there);
      const { out, reversed } = await p.evaluate(seen);
      for (const { name, n, all } of out) say(all > 300 && n > 0.93 * all && n < 1.07 * all, `${tag}, ${name}: ${(100 * n / all).toFixed(0)} % of the windows and stripes are seen (${all} points, depth ${reversed ? 'from far to near' : 'by logarithm'})`);
    } catch (e) { say(false, `${tag}: ${e.message.slice(0, 300)}`); }
    await p.context().close();
  }
  await s.close(); console.log(failed ? `${failed} failed` : 'Windows and stripes are on the skin'); process.exit(failed ? 1 : 0);
})();

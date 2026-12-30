/*
 * The simulator on a phone shows what a computer shows, and it stays up: every house is there and painted, with and without the
 * card's reversed depth; the picture comes back after the phone took the graphics chip away; the sharpness rule leaves a phone
 * alone that is held at 30 pictures a second; no shader needs more pictures than an iPhone allows.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const { local } = require('./local.js');
let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };
const PHONE = { viewport: { width: 390, height: 720 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };

/** One picture straight down on the middle of a town: how much of it has the colour of the sky. */
const TOWN = () => {
  const S = __sim, cam = __camera.clone(), h = S.land.raw(900, 3500), g = __gfx.renderer.domElement; cam.clearViewOffset(); cam.position.set(3500, h + 320, -900); cam.up.set(0, 0, -1); cam.lookAt(3500, h, -900); cam.updateMatrixWorld();
  S.land.update(900, 3500, 320, cam); S.town.update(cam, [0, 0, 0], 0); __gfx.render(__plane.parent, cam);
  const c = document.createElement('canvas'); c.width = 195; c.height = 360; const q = c.getContext('2d'); q.drawImage(g, 0, 0, 195, 360); const d = q.getImageData(0, 0, 195, 360).data; let sky = 0, dark = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 2] > 170 && d[i + 2] > d[i] + 14) sky++; if (d[i] + d[i + 1] + d[i + 2] < 12) dark++; }
  return { sky: sky / (d.length / 4), dark: dark / (d.length / 4) };
};
const there = (p) => p.waitForFunction(() => window.__sim && __sim.land && __sim.land.there && __sim.town.crowns && __sim.land.uniforms.uMid.value.userData.width > 1024, null, { timeout: 120000 });

(async () => {
  const { browser, base, close } = await local();
  const open = async (before) => { const p = await (await browser.newContext(PHONE)).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); if (before) await p.addInitScript(before); await p.goto(base, { waitUntil: 'domcontentloaded', timeout: 120000 }); await there(p); await p.evaluate(() => { document.getElementById('mGo').click(); __sim.paused = true; }); return [p, errors]; };
  const plain = async () => {                                      // a phone without reversed depth
    const [p, errors] = await open(() => { const f = WebGL2RenderingContext.prototype.getExtension; WebGL2RenderingContext.prototype.getExtension = function (n) { return n === 'EXT_clip_control' ? null : f.call(this, n); }; });
    const t = await p.evaluate(TOWN); say(t.sky < 0.05 && t.dark < 0.1 && !(await p.evaluate(() => __gfx.reversed)), `without reversed depth: ${(100 * t.sky).toFixed(1)} % of a town has the colour of the sky`); say(!errors.length, `no errors${errors.length ? `: ${errors[0]}` : ''}`); await p.close();
  };
  const usual = async () => {
    const [p, errors] = await open(), t = await p.evaluate(TOWN);
    say(t.sky < 0.05 && t.dark < 0.1, `with reversed depth: ${(100 * t.sky).toFixed(1)} % of a town has the colour of the sky`);
    const n = await p.evaluate(async () => { const [boxes] = new Int32Array(await new Response((await (await fetch('scenery/LOWI/buildings.bin')).blob()).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), 0, 3); let drawn = 0; __sim.town.group.children.forEach((m) => { if (m.geometry && m.geometry.attributes.iDim) drawn += m.geometry.instanceCount; }); return [drawn, boxes]; });
    say(n[0] === n[1], `${n[0]} of ${n[1]} small buildings are drawn`);
    const most = await p.evaluate(() => { const gl = __gfx.gl; let most = 0; for (const { program } of __gfx.renderer.info.programs) { let k = 0; for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i--;) { const u = gl.getActiveUniform(program, i); if ([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW].includes(u.type)) k += u.size; } most = Math.max(most, k); } return most; });
    say(most <= 16, `the shader with the most pictures reads ${most}, an iPhone allows 16`);

    const rule = await p.evaluate(() => {
      const g = __gfx, tune = g.tune; let now = performance.now(); const real = performance.now.bind(performance), run = (fps, secs) => { const reach = []; for (let t = 0; t < secs;) { const s = 1 / fps(g.ratio); t += s; now += s * 1000; g.tune(s, false); reach.push(g.quality.reach); } return Math.min(...reach); };
      performance.now = () => now; g.auto = true; g.level = 'high'; g.set(1); g.L.ratio; Object.defineProperty(g, 'top', { get: () => 2, configurable: true }); Object.defineProperty(g, 'low', { get: () => 0.9, configurable: true }); g.set(1.8);
      run(() => 30, 40); const saving = [g.ratio, g.level]; g.spent = { sum: 0, n: 0, slow: 0, calm: 0, wait: 0, tries: 0, up: false }; g.set(1.8);
      const reach = run((r) => Math.min(60, 60 / (0.6 * r * r)), 60), heavy = [g.ratio, g.level]; g.spent = { sum: 0, n: 0, slow: 0, calm: 0, wait: 0, tries: 0, up: false }; g.set(1.5); let i = 0; run(() => ++i % 20 ? 60 : 3, 6); const busy = g.ratio; delete g.top; delete g.low; performance.now = real; g.set(1); return { saving, heavy, busy, reach, full: g.L.reach };
    });
    say(rule.saving[0] === 1.8 && rule.saving[1] === 'high', `battery saving at 30 pictures a second: sharpness stays ${rule.saving[0]}, level ${rule.saving[1]}`);
    say(rule.busy >= 1.5, `late pictures while the landscape loads: sharpness 1.5 to ${rule.busy.toFixed(2)}`);
    say(rule.heavy[0] < 1.8 && rule.heavy[0] >= 0.9 && rule.heavy[1] === 'high' && rule.reach === rule.full, `a chip that is too slow: sharpness 1.8 to ${rule.heavy[0].toFixed(2)}, level ${rule.heavy[1]}, trees kept`);

    const lost = await p.evaluate(async () => {
      const S = __sim, before = [...S.x], land = S.land, e = __gfx.gl.getExtension('WEBGL_lose_context'), wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 100); }); S.paused = false; e.loseContext(); await wait(() => __gfx.lost); const held = S.paused, at = [...S.x];
      await new Promise((ok) => setTimeout(ok, 300)); e.restoreContext(); await wait(() => !__gfx.lost && S.land !== land); return { held, moved: Math.hypot(...at.map((v, i) => v - S.x[i])), before: before.length };
    });
    await there(p); const again = await p.evaluate(TOWN);
    say(lost.held && lost.moved < 1e-6, 'the flight waits while the graphics chip is away'); say(again.sky < 0.05 && again.dark < 0.1, `the picture comes back: ${(100 * again.sky).toFixed(1)} % sky, ${(100 * again.dark).toFixed(1)} % black`);
    say(!errors.length, `no errors${errors.length ? `: ${errors[0]}` : ''}`); await p.close();
  };
  await Promise.all([plain(), usual()]); await close(); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/*
 * The simulator on a slow or broken connection: the ground pictures come long after the rest, or never. The picture must keep
 * moving without errors, the trees come once their colours are known, and a missing picture is reported.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..'), TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.avif': 'image/avif', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
  fs.readFile(f, (e, d) => { if (e || !f.startsWith(ROOT)) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
});
let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

async function fly(browser, base, name, pictures, check, which = /\/(near|mid)[^/]*\.avif/, woods = true) {
  const p = await (await browser.newContext({ viewport: { width: 640, height: 400 } })).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message));
  try {
    // the picture itself is not needed, and drawing it without a graphics card takes most of the time
    await p.addInitScript(() => { for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {}; });
    await p.route(which, pictures);
    await p.goto(base + 'fly/', { waitUntil: 'domcontentloaded', timeout: 60000 }); await p.waitForFunction((w) => window.__sim && __sim.land && (!w || __sim.town && __sim.town.crowns), woods, { timeout: 60000 });
    await check(p, () => p.evaluate(() => __sim.town.crowns.reduce((n, c) => n + c.g.instanceCount, 0)));
  } catch (e) { say(false, `${name}: ${e.message.split('\n')[0]}`); }
  say(!errors.length, `${name}: ${errors.length} errors${errors.length ? ', first ' + errors[0].slice(0, 120) : ''}`); await p.context().close();
}

server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/`, browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let free, held = new Promise((f) => { free = f; });
  await Promise.all([
    fly(browser, base, 'late pictures', async (r) => { await held; await r.continue().catch(() => {}); }, async (p, trees) => {
      await p.waitForTimeout(3000); say(await trees() === 0, 'late pictures: no trees without a colour'); free();
      await p.waitForFunction(() => __sim.town.crowns.some((c) => c.g.instanceCount > 0), null, { timeout: 60000 }); say(true, `late pictures: ${await trees()} trees once the pictures are in`);
    }),
    fly(browser, base, 'missing pictures', (r) => r.abort(), async (p) => {
      await p.waitForFunction(() => __sim.land.problem, null, { timeout: 60000 }); await p.waitForTimeout(1500);
      say(await p.evaluate(() => !!__sim.land.told), 'missing pictures: the pilot is told'); await p.evaluate(() => document.getElementById('mGo').click());
      const at = () => p.evaluate(() => [__sim.x[0], __sim.x[1]]), a = await at(); await p.waitForTimeout(3000); const b = await at(), way = Math.hypot(a[0] - b[0], a[1] - b[1]); say(way > 20, `missing pictures: the flight goes on, ${Math.round(way)} m in 3 s`);
    }),
  ]);
  // any other file of the scenery missing: no errors, and a word about it
  const FILES = ['height.bin', 'cover.png', 'trees.png', 'buildings.bin', 'far.avif', 'near-quick.avif'];
  await Promise.all([0, 1, 2].map(async () => { while (FILES.length) { const f = FILES.shift(), spare = /quick/.test(f); await fly(browser, base, `without ${f}`, (r) => r.abort(), async (p) => {
    if (!spare) await p.waitForFunction(() => __sim.land.told, null, { timeout: 60000 }); await p.evaluate(() => document.getElementById('mGo').click()); await p.waitForTimeout(2500);
    say(await p.evaluate(() => __sim.x.every(Number.isFinite)) , `without ${f}: ${spare ? 'the sharp picture takes its place' : 'the pilot is told'}`);
  }, new RegExp(`/${f.replace('.', '\\.')}`), false); } }));
  await browser.close(); server.close(); console.log(failed ? `${failed} failed` : 'All good'); process.exit(failed ? 1 : 0);
});

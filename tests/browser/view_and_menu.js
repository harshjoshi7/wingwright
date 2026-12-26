/*
 * Turning the view, the Esc menu and what follows a crash, in the simulator. A drag must turn the view wherever it begins
 * and in every situation, and it must end when the button is let go. One press of Esc must bring the menu, after a crash
 * too. The parts of a crashed aircraft must come to rest nearby, and the camera must look across at them, not down on a map.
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

async function open(browser, base, hash = '', options = { viewport: { width: 1081, height: 839 } }) {
  const p = await (await browser.newContext(options)).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(60000);
  await p.addInitScript(() => { for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {}; });      // the picture is not needed
  await p.route(/arcgis|wien|basemap|usgs|amazonaws|linz|ign\.es|ca\.gov/, (r) => r.abort());
  await p.goto(base + 'fly/' + hash, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__pause && __sim.land && __sim.land.there && document.body.classList.contains('ready-to-fly'));
  return { p, errors, close: () => p.context().close() };
}
const frames = (p, n = 3) => p.evaluate((k) => new Promise((done) => { const f = () => (k-- ? requestAnimationFrame(f) : done()); f(); }), n);
/** How far the view is turned [radians, sideways and up], whatever turns it at the moment. */
const turned = (p) => p.evaluate(() => { const c = __camera.position.clone().sub(__plane.position); return __menu.on ? [__menu.turn, __menu.tilt] : __wreck.on ? [__crashView.want, __crashView.wantUp] : __sim.cam === 'orbit' ? [Math.atan2(c.z, c.x), 0] : [...__sim.look]; });
const drag = async (p, x, y, dx, dy, button = 'left') => { await p.mouse.move(x, y); await p.mouse.down({ button }); for (let i = 1; i <= 4; i++) await p.mouse.move(x + dx * i / 4, y + dy * i / 4); await p.mouse.up({ button }); };
/** What lies under a point: a name for the report, and whether it needs the pointer itself. */
const under = (p, x, y) => p.evaluate(([a, b]) => { const e = document.elementFromPoint(a, b); return { name: `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} "${(e.textContent || '').trim().slice(0, 24)}"`, own: !!e.closest('input, select, label, [data-hold], #panel, #help, #map') }; }, [x, y]);

/** Drags across a grid of points; every one that does not need the pointer itself must turn the view, and leave it alone afterwards. */
async function everywhere(p, name, size, still = 0.04) {
  const wrong = [], url = p.url(); let n = 0;
  for (let y = 14; y < size.height - 4; y += Math.round(size.height / 9)) for (let x = 20; x < size.width - 10; x += Math.round(size.width / 7)) {
    const at = await under(p, x, y); if (at.own) continue; n++; const dx = x > size.width / 2 ? -90 : 90, a = await turned(p); await drag(p, x, y, dx, n % 2 ? 24 : -24); const b = await turned(p); await p.mouse.move(x - dx, y); await p.mouse.move(x, y); const c = await turned(p);
    if (!(Math.abs(b[0] - a[0]) > 0.25)) wrong.push(`${x},${y} on ${at.name}: no turn (${(b[0] - a[0]).toFixed(2)})`); else if (Math.abs(c[0] - b[0]) > still) wrong.push(`${x},${y} on ${at.name}: it sticks to the mouse`);
    if (p.url() !== url) { wrong.push(`${x},${y} on ${at.name}: left the page`); break; }
  }
  say(!wrong.length && n > 20, `${name}: a drag turns the view from ${n} places${wrong.length ? ', but not everywhere: ' + wrong.slice(0, 4).join('; ') : ''}`);
}

async function start(browser, base, size) {
  const { p, errors, close } = await open(browser, base, '', { viewport: size }), tag = `start page at ${size.width} x ${size.height}`;
  for (const id of ['mFly', 'mTask', 'mPlane', 'mPlace', 'mSky', 'mStart']) { await p.evaluate((i) => { const m = document.getElementById('menu'); m.style.scrollSnapType = 'none'; m.scrollTop = document.getElementById(i).offsetTop; }, id); await everywhere(p, `${tag}, ${id}`, size); }
  await p.evaluate(() => { document.getElementById('menu').scrollTop = 0; }); const c = { x: size.width * 0.6, y: size.height * 0.35 };
  for (const [name, dx, dy, button] of [['up and down', 0, -90, 'left'], ['with the right button', 90, 0, 'right'], ['with the middle button', 90, 0, 'middle']]) { const a = await turned(p); await drag(p, c.x, c.y, dx, dy, button); const b = await turned(p), i = dy ? 1 : 0; say(Math.abs(b[i] - a[i]) > 0.25, `${tag}: it turns ${name}`); }
  // let go outside the window, or interrupted: the view must not stick to the mouse
  await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.mouse.move(c.x + 60, c.y); await p.evaluate(() => dispatchEvent(new Event('blur'))); const a = await turned(p); await p.mouse.move(c.x + 160, c.y); await p.mouse.up(); const b = await turned(p); say(Math.abs(b[0] - a[0]) < 0.04, `${tag}: a drag ends when the window loses the mouse`);
  // the aircraft follows the mouse, as in the hangar
  const s = () => p.evaluate(() => { __menu.rest = 9; const v = new __THREE.Vector3(3, 0, 0).applyQuaternion(__plane.quaternion).add(__plane.position), f = __camera.position.distanceTo(v) < __camera.position.distanceTo(__plane.position) ? 1 : -1; return f * v.project(__camera).x; }); await frames(p, 3); const u = await s(); await drag(p, c.x, c.y, 40, 0); await frames(p, 3); const v = await s(); say(v > u, `${tag}: the aircraft follows the mouse`);
  await p.click('#toPlanes'); await p.waitForFunction(() => document.getElementById('menu').scrollTop > 100); say(true, `${tag}: a click on a link still works after all the drags`); say(!errors.length, `${tag}: ${errors.length} errors ${errors[0] || ''}`); await close();
}

const st = (p) => p.evaluate(() => ({ menu: __pause.open, seen: !!document.getElementById('pause').offsetWidth, title: document.getElementById('pauseT').textContent, text: document.getElementById('pauseP').textContent, buttons: [...document.querySelectorAll('#pause button')].filter((b) => b.offsetWidth).map((b) => b.textContent), paused: __sim.paused, crashed: __sim.crashed, map: __map.open, help: document.getElementById('help').classList.contains('open'), panel: !document.getElementById('panel').classList.contains('collapsed'), start: __menu.on, t: __sim.t }));
const press = async (p, key) => { await p.keyboard.press(key); await frames(p, 3); return st(p); };

async function flight(browser, base) {
  const size = { width: 1081, height: 839 }, { p, errors, close } = await open(browser, base, '#aircraft=c172p'); await p.click('#mGo'); await frames(p, 4); let s = await press(p, 'Escape');
  say(s.menu && s.seen && s.paused && s.title === 'Paused' && s.buttons.includes('Continue'), `in flight Esc opens the menu: ${s.buttons.join(', ')}`); const t = s.t; await p.waitForTimeout(400); s = await st(p); say(s.t === t, 'the flight waits behind it'); await everywhere(p, 'menu open', size);
  s = await press(p, 'ArrowDown'); const on = await p.evaluate(() => document.activeElement.closest('#pause') && document.activeElement.textContent); say(!!on && s.menu, `the arrow keys move through the menu (${on})`); s = await press(p, 'Escape'); say(!s.menu && !s.paused, 'Esc again closes it and the flight goes on');
  for (const cam of ['chase', 'cockpit', 'tower', 'orbit']) { await p.evaluate((c) => document.querySelector(`[data-cam=${c}]`).click(), cam); await frames(p, 3); if (cam !== 'orbit') await everywhere(p, `in flight, ${cam} view`, size, 0.3); else { const a = await turned(p); await drag(p, 520, 300, 120, 0); await frames(p, 8); const b = await turned(p); say(Math.abs(b[0] - a[0]) > 0.2, 'in flight, orbit view: a drag turns it'); } s = await press(p, 'Escape'); say(s.menu, `Esc opens the menu in the ${cam} view`); await press(p, 'Escape'); }
  await p.evaluate(() => document.querySelector('[data-cam=chase]').click()); await p.keyboard.press('p'); await frames(p); await everywhere(p, 'paused with P', size); s = await press(p, 'Escape'); say(s.menu, 'Esc opens the menu while paused'); s = await press(p, 'Escape'); say(!s.menu && !s.paused, 'and Esc continues the flight');
  await p.click('#btnMore'); await frames(p); s = await press(p, 'Escape'); say(s.menu && !s.panel, 'with the settings open, one press of Esc brings the menu'); await p.click('#pauseSettings'); await frames(p); s = await st(p); say(s.panel && s.menu && s.paused, 'the settings open from the menu'); s = await press(p, 'Escape'); say(!s.panel && s.menu, 'Esc closes them and the menu stays');
  await p.click('#pauseHelp'); await frames(p); s = await st(p); say(s.help, 'How to fly opens from the menu'); s = await press(p, 'Escape'); say(!s.help && s.menu, 'Esc closes it and the menu stays'); s = await press(p, 'y'); say(!s.menu && !s.paused, 'Y starts again from the menu');
  s = await press(p, 'm'); say(s.map, 'M opens the map'); s = await press(p, 'Escape'); say(!s.map && !s.menu && !s.paused, 'Esc closes the map'); s = await press(p, 'Escape'); say(s.menu, 'and opens the menu with the next press'); s = await press(p, 'r'); say(!s.menu && !s.paused, 'R starts on the runway'); await everywhere(p, 'on the runway', size); s = await press(p, 'Escape'); say(s.menu, 'Esc opens the menu on the runway'); await press(p, 'Escape');
  await p.click('#btnMenu'); await frames(p); s = await st(p); say(s.menu, 'the Menu button opens the same menu'); await p.click('#pauseMain'); await frames(p); s = await st(p); say(s.start && !s.menu && !s.paused, 'Main menu leads to the start page'); s = await press(p, 'Escape'); say(s.start && !s.menu, 'Esc does nothing on the start page'); say(!errors.length, `flight: ${errors.length} errors ${errors[0] || ''}`); await close();
}

// into the ground, a town and a forest, slow and fast; seen from the first picture until everything lies still
async function crash(browser, base, plane, place, at, V, dive, most) {
  const size = { width: 1081, height: 839 }, { p, errors, close } = await open(browser, base, `#aircraft=${plane}`), tag = `${plane} at ${V} m/s, ${dive}° down, ${place}`; await p.selectOption('#airport', { label: await p.evaluate((k) => [...document.querySelectorAll('#airport option')].find((o) => o.textContent.startsWith(k)).textContent, place) }, { force: true }).catch(() => p.evaluate((k) => { const a = document.getElementById('airport'); a.value = [...a.options].find((o) => o.textContent.startsWith(k)).value; a.dispatchEvent(new Event('change')); }, place));
  await p.waitForFunction(() => __sim.land.there); await p.click('#mGo'); await p.waitForFunction(() => __sim.land.there && __sim.obstacles?.items.length > 100);
  await p.evaluate(([[N, E, up, hdg], v, d]) => {
    const S = __sim, q = S.x, a = hdg * Math.PI / 360, b = -d * Math.PI / 360, c = Math.cos, s = Math.sin; S.setAssisted(false); q[0] = N; q[1] = E; q[2] = -(S.known(N, E) + up); q.splice(3, 10, v, 0, 0, 0, 0, 0, c(b) * c(a), -s(b) * s(a), s(b) * c(a), c(b) * s(a));
    window.__seen = { steep: 90, n: 0 }; const look = () => { if (__wreck.on) { const y = new __THREE.Vector3(0, 0, -1).applyQuaternion(__camera.quaternion).y, deg = Math.asin(y) * 180 / Math.PI; __seen.steep = Math.min(__seen.steep, deg); __seen.n++; if (__wreck.rest) __seen.rest ??= __wreck.t; __seen.hit ??= __wreck.pieces.map((k) => [...k.part.x]); } requestAnimationFrame(look); }; look();
  }, [at, V, dive]);
  await p.waitForFunction(() => __sim.crashed, null, { timeout: 150000 }); await frames(p, 2); let s = await press(p, 'Escape'); say(s.menu && s.seen && s.title === 'Crashed' && !s.buttons.includes('Continue') && s.buttons.includes('On the runway') && s.text.length > 8, `${tag}: Esc opens the menu right after the crash: "${s.text}"`); s = await press(p, 'Escape'); say(!s.menu, 'Esc closes it');
  await everywhere(p, `${tag}, wreck still moving`, size); await p.evaluate(() => { __crashView.own = false; __crashView.want = __crashView.a; __seen.steep = 90; __seen.n = 0; }); await p.waitForFunction(() => __seen.n > 90 && __wreck.rest || __wreck.t > 60, null, { timeout: 150000 });
  const e = await p.evaluate(() => ({ t: __seen.rest ?? __wreck.t, rest: __wreck.rest, far: __wreck.pieces.map((k, i) => Math.round(Math.hypot(k.part.x[0] - __seen.hit[i][0], k.part.x[2] - __seen.hit[i][2]))), steep: __seen.steep }));
  say(e.rest && e.t < 40, `${tag}: everything lies still after ${e.t.toFixed(0)} s`); say(e.far.length > 3 && Math.max(...e.far) < most, `${tag}: the parts lie ${e.far.join(', ')} m from the crash (at most ${most})`); say(e.steep > -58 && e.steep < 0, `${tag}: the camera never looks down on a map (steepest ${e.steep.toFixed(0)}°)`);
  say(await p.evaluate(() => { let n = 0; for (const k of __wreck.pieces) k.mesh.traverseVisible(o => { if (o.geometry?.type === 'CircleGeometry' && o.material.opacity > 0) n++; }); return n === 0; }), `${tag}: no propeller turns on the wreck`);
  await everywhere(p, `${tag}, wreck at rest`, size); s = await press(p, 'Escape'); say(s.menu && s.title === 'Crashed', `${tag}: Esc opens the menu when all is still`); await everywhere(p, `${tag}, menu open`, size); await p.click('#pauseApproach'); await frames(p, 3); s = await st(p); say(!s.menu && !s.crashed && !s.paused && (await p.evaluate(() => !__wreck.on && !__wreck.pieces.length && __plane.visible)), `${tag}: a new flight starts from the menu`);
  say(!errors.length, `${tag}: ${errors.length} errors ${errors[0] || ''}`); await close();
}

server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/`, browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), only = process.argv[2];
  const jobs = { start: () => start(browser, base, { width: 1081, height: 839 }), wide: () => start(browser, base, { width: 1600, height: 900 }), flight: () => flight(browser, base), airbus: () => crash(browser, base, 'a320', 'LOWI', [3000, 1500, 300, 80], 250, 8, 900), cessna: () => crash(browser, base, 'c172p', 'LOWI', [900, 900, 25, 80], 70, 25, 260), fighter: () => crash(browser, base, 'f16', 'KSFO', [-900, -2600, 160, 250], 280, 10, 1300) };
  const todo = Object.keys(jobs).filter((k) => !only || only.split(',').includes(k)); try { for (let i = 0; i < todo.length; i += 3) await Promise.all(todo.slice(i, i + 3).map((k) => jobs[k]().catch((e) => say(false, `${k}: ${e.message.split('\n')[0]}`)))); }
  finally { await browser.close(); server.close(); } console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
});

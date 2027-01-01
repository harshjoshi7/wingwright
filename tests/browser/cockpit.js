/*
 * The view from the cockpit: the flag over the runway never lies on the panel, a window post or the nose, in any aircraft and at any bank,
 * and the throttle lever of a design moves with the power and can be pushed with the mouse and with a finger.
 * From outside no windscreen is an open hole through which the country behind the aircraft shows, and that glass is not in the pilot's way.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const { local } = require('./local.js');
let failed = 0; const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };
const READY = ['c172p', 'c101', 'f16', 'a320', 'p51d', 'spitfire', 'cub', 'dr400', 'dhc6', 'ask21', 'navion'], OWN = ['trainer4', 'motorglider', 'tourer'];

(async () => {
  const { browser, base, close } = await local(), site = base.replace(/fly\/$/, '');
  const fly = async (name, own, options = {}) => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options }), p = await c.newPage(), errors = []; p.setDefaultTimeout(120000); p.on('pageerror', (e) => errors.push(e.message)); await p.route('https://**/*', (r) => r.abort());
    await p.addInitScript(() => {
      localStorage.setItem('ww-seen', '1');
      for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {};
      // where the text of the flag is written, in shares of the view
      const write = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, x, y, ...more) {
        if (this.canvas.id === 'hud' && (/^Runway \d/.test(t) || (/^\d+(\.\d)? nm$/.test(t) && !window.flag))) { const m = this.getTransform(), q = m.transformPoint({ x, y }), e = m.transformPoint({ x: x + this.measureText(t).width, y }); window.flag = { x0: q.x / this.canvas.width, x1: e.x / this.canvas.width, y: q.y / this.canvas.height }; } return write.call(this, t, x, y, ...more);
      };
    });
    if (own) {
      await p.goto(site, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.WWHangar && document.body.classList.contains('loaded'));
      await p.evaluate((n) => { WWHangar.openFree(); WWApp.set({ ...WW_PRESETS[n] }, false); document.getElementById('btn-fly').click(); }, name);
    } else await p.goto(`${base}#aircraft=${name}`, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.__sim?.land?.there && document.body.classList.contains('ready-to-fly'));
    await p.evaluate(() => { if (__menu.on) document.getElementById('mGo').click(); }); await p.waitForFunction(() => !__menu.on);
    await p.keyboard.press('y'); await p.evaluate(() => document.querySelector('[data-cam=cockpit]').click()); await p.waitForFunction(() => __windows.mask); return { p, errors, c };
  };

  const label = async (name, own) => {
    const { p, errors, c } = await fly(name, own);
    const r = await p.evaluate(async () => {
      const { quatFromEuler } = await import('./js/physics.js'), T = __THREE, wait = (n) => new Promise((ok) => { const f = () => n-- ? requestAnimationFrame(f) : ok(); f(); });
      __sim.paused = true; const x = __sim.x.slice(), [, pitch, head] = __euler(), solid = []; const turns = (o) => { for (; o; o = o.parent) if (!o.visible || o === __plane.userData.parts.prop || o.userData.r?.t === 'spin') return true; return false; };
      __plane.traverse((o) => { const m = [o.material].flat()[0]; if (o.isMesh && !turns(o) && !(m.transparent && !m.userData.solid)) solid.push(o); });
      const ray = new T.Raycaster(), seen = [], bad = []; ray.near = 0.05;
      for (const bank of [0, 20, -20, 45, -45]) for (const nose of [0, 0.1, -0.12]) for (const yaw of [0, 0.35, -0.35]) {
        __sim.x = [...x.slice(0, 9), ...quatFromEuler(bank / 57.3, pitch + nose, head + yaw), ...x.slice(13)]; await wait(2); window.flag = null; await wait(2); const f = window.flag, at = `bank ${bank}, nose ${(nose * 57.3).toFixed(0)}, yaw ${(yaw * 57.3).toFixed(0)}`; if (!f) continue; seen.push(at);
        for (const u of [f.x0, (f.x0 + f.x1) / 2, f.x1]) { ray.setFromCamera(new T.Vector2(2 * u - 1, 1 - 2 * f.y), __camera); const hit = ray.intersectObjects(solid, false)[0]; if (hit) { bad.push(`${at}: ${hit.object.name || hit.object.parent?.name || 'part'}`); break; } }
      }
      __sim.x = x; return { seen: seen.length, level: seen.includes('bank 0, nose 0, yaw 0'), bad };
    });
    say(!r.bad.length && r.seen > 0 && !errors.length, `${name}: the flag over the runway is on glass in all ${r.seen} of 45 attitudes that show it${r.level ? '' : ' (not straight ahead)'}${r.bad.length ? `, but not at ${r.bad.slice(0, 3).join('; ')}` : ''}${errors.length ? `, error ${errors[0]}` : ''}`); await c.close();
  };

  // straight lines from outside through the windscreen and the side windows: each one meets something of the aircraft, glass included
  const closed = async (name) => {
    const { p, errors, c } = await fly(name), r = await p.evaluate(async () => {
      const T = __THREE, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), ray = new T.Raycaster(), [x, y, z] = __plane.userData.parts.eye, side = Math.sign(y) || 1; __sim.paused = true;
      const through = () => {
        const list = []; __plane.traverse((o) => { for (let q = o; q; q = q.parent) if (!q.visible || q.userData.blur) return; if (o.isMesh) list.push(o); }); __plane.updateWorldMatrix(true, true); const open = [];
        for (const [name, from] of [['ahead', [12, 0, -1.5]], ['ahead left', [9, -8, -1]], ['ahead right', [9, 8, -1]], ['the left', [0.6, -12, -0.6]], ['the right', [0.6, 12, -0.6]]]) for (const seat of y ? [side, -side] : [1]) for (const dz of [0, 0.06]) {
          const to = new T.Vector3(x + 0.15, seat * Math.abs(y), z + dz), a = to.clone().add(new T.Vector3(...from)); __plane.localToWorld(to); __plane.localToWorld(a); ray.set(a, to.sub(a).normalize()); if (!ray.intersectObjects(list, false).length) open.push(name);
        } return [...new Set(open)];
      };
      document.querySelector('[data-cam=orbit]').click(); const pane = []; __plane.traverse((o) => { if (o.material?.userData?.pane) pane.push(o); }); const turned = async (on) => { await wait(600); for (let i = 0; i < 100 && !pane.every((o) => o.visible === on); i++) await wait(200); };      // a slow computer needs longer for the next picture
      await turned(true); const out = through(), shown = pane.every((o) => o.visible);
      document.querySelector('[data-cam=cockpit]').click(); await turned(false); return { out, shown, clear: pane.every((o) => !o.visible), panes: pane.length };
    });
    say(!r.out.length && r.shown && r.clear && !errors.length, `${name}: from outside no window is an open hole${r.out.length ? `, but one looks through from ${r.out.join(', ')}` : ''}${r.panes ? ', and from the seat that glass is gone' : ''}${errors.length ? `, error ${errors[0]}` : ''}`); await c.close();
  };

  const lever = async (touch) => {
    const { p, errors, c } = await fly('trainer4', true, touch ? { hasTouch: true, isMobile: true, viewport: { width: 1180, height: 820 } } : {}), how = touch ? 'a finger' : 'the mouse', line = await c.newCDPSession(p);
    const state = () => p.evaluate(() => { const v = __cabin.handle(new __THREE.Vector3()).project(__camera), r = document.getElementById('view').getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, power: __input.throttle, turn: __cabin.levers.throttle.rotation.x, look: __sim.look.slice(), on: document.elementFromPoint(r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height)?.id }; });
    const drag = async (x, y, X, Y) => {
      const at = (k) => [x + (X - x) * k, y + (Y - y) * k];
      if (touch) { const send = (type, k) => line.send('Input.dispatchTouchEvent', { type, touchPoints: k === null ? [] : [{ x: at(k)[0], y: at(k)[1], id: 1 }] }); await send('touchStart', 0); for (let i = 1; i <= 8; i++) { await send('touchMove', i / 8); await p.waitForTimeout(16); } await send('touchEnd', null); }
      else { await p.mouse.move(x, y); await p.mouse.down(); for (let i = 1; i <= 8; i++) { await p.mouse.move(...at(i / 8)); await p.waitForTimeout(16); } await p.mouse.up(); }
      await p.waitForTimeout(400);
    };
    await p.evaluate(() => { __sim.paused = false; __input.throttle = 0.5; const b = document.getElementById('panel'); if (!b.classList.contains('collapsed')) [...b.querySelectorAll('button')].find((e) => e.textContent === 'Close').click(); }); await p.waitForTimeout(500); const a = await state();
    await drag(a.x, a.y, a.x, a.y + 45); const b = await state(); say(b.power < 0.35 && b.turn !== a.turn && Math.hypot(...b.look) < 0.02, `${how} pulls the throttle lever back: ${(a.power * 100).toFixed(0)} to ${(b.power * 100).toFixed(0)} %, and the view stays`);
    await drag(b.x, b.y, b.x, b.y - 300); const d = await state(); say(d.power === 1, `${how} pushes it to the stop: ${(d.power * 100).toFixed(0)} %`);
    await drag(640, 250, 740, 250); const e = await state(); say(Math.abs(e.look[0]) > 0.05 && e.power === 1, `${how} beside the lever still turns the view`);
    say(!errors.length, `${how}: no errors${errors.length ? `: ${errors[0]}` : ''}`); await c.close();
  };

  try {
    const jobs = [...OWN.map((n) => () => label(n, true)), ...READY.map((n) => () => label(n)), () => lever(false), () => lever(true), ...READY.filter((n) => n !== 'navion').map((n) => () => closed(n))], some = process.argv[2]; const todo = some ? jobs.filter((_, i) => `${[...OWN, ...READY, 'mouse', 'finger', ...READY.filter((n) => n !== 'navion').map((n) => `closed ${n}`)][i]}`.match(some)) : jobs;
    await Promise.all([0, 1, 2].map(async () => { while (todo.length) await todo.shift()(); }));
  } finally { await close(); }
  console.log(failed ? `${failed} failed` : 'All passed'); process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });

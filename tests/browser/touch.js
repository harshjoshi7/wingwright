/*
 * What fingers do on a phone: a tap starts the sound, tabs never run into each other, one finger turns the view, which stays there,
 * two fingers move and zoom it, a drag may begin on a button, and "View ahead" puts everything back.
 * The runway's label in the view keeps clear of the buttons.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const { local } = require('./local.js');
let failed = 0; const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

(async () => {
  const { browser, base, close } = await local(['--autoplay-policy=document-user-activation-required']), site = base.replace(/fly\/$/, '');
  const open = async (url, width, height, memory = {}) => {
    const c = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }), p = await c.newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript((m) => {
      for (const [k, v] of Object.entries(m)) localStorage.setItem(k, v);
      for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {};
      const Own = window.AudioContext; window.AudioContext = class extends Own { constructor() { super(); window.heard = this; } };
    }, memory);
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }); const line = await c.newCDPSession(p), send = (type, touchPoints) => line.send('Input.dispatchTouchEvent', { type, touchPoints });
    /** fingers: where they start; move(i, k): how far finger i has moved when the share k of the way is done */
    const drag = async (fingers, move) => {
      const at = (k) => fingers.map(([x, y], id) => { const [dx, dy] = move(id, k); return { x: x + dx, y: y + dy, id }; });
      await send('touchStart', at(0).slice(0, 1)); if (fingers.length > 1) await send('touchStart', at(0)); for (let i = 1; i <= 8; i++) { await send('touchMove', at(i / 8)); await p.waitForTimeout(16); } await send('touchEnd', []); await p.waitForTimeout(250);
    };
    return { p, errors, drag };
  };

  // the tabs at the top, also with the larger text that some phones are set to
  const tabs = async (url, name, ready, memory) => {
    const { p } = await open(url, 390, 760, memory); await p.waitForFunction(ready, null, { timeout: 90000 }); await p.evaluate(() => document.fonts.ready); const bad = [];
    for (const larger of [false, true]) {
      if (larger) await p.addStyleTag({ content: ':is(.bar nav, .modes) :is(a, button), :is(.bar nav, .modes) [href$=bench] span::after, .modes [data-mode=bench]::after { font-size: 19px !important; }' });
      for (const [w, h] of [[320, 568], [360, 640], [390, 760], [430, 860], [667, 375], [844, 390]]) {
        await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(120);
        const over = await p.evaluate(() => [...document.querySelectorAll('.bar nav a, .modes button, .modes a')].filter((a) => a.offsetWidth && a.scrollWidth > a.clientWidth + 1).map((a) => a.textContent)); if (over.length) bad.push(`${w}${larger ? ' larger text' : ''}: ${over.join(', ')}`);
      }
    }
    say(!bad.length, `${name}: every tab has room for its text${bad.length ? `, but not ${bad.join('; ')}` : ''}`); await p.close();
  };

  const flight = async (width, height) => {
    const { p, errors, drag } = await open(base, width, height), name = `${width} x ${height}`;
    await p.waitForFunction(() => window.__sim && document.body.classList.contains('ready-to-fly'), null, { timeout: 90000 });
    await p.tap('#mGo'); const plays = () => p.waitForFunction(() => window.heard && heard.state === 'running', null, { timeout: 4000 }).then(() => true, () => false);
    const x = width / 2, y = height > width ? height * 0.6 : height * 0.36;
    await p.evaluate(() => heard.suspend()); await drag([[x, y]], () => [0, 0]); say(await plays(), `${name}: a tap brings the sound back after a call`);
    const look = () => p.evaluate(() => ({ turn: __sim.look[0], far: __camera.position.distanceTo(__plane.position), mid: __plane.position.clone().project(__camera).toArray().slice(0, 2), button: !document.getElementById('pAhead')?.hidden }));
    await p.waitForTimeout(700); const start = await look(); await drag([[x, y]], (i, k) => [90 * k, 0]); const a = await look(); await p.waitForTimeout(2000); const b = await look();
    say(Math.abs(a.turn) > 0.3 && Math.abs(b.turn - a.turn) < 0.01, `${name}: one finger turns the view by ${(a.turn * 57.3).toFixed(0)} degrees, 2 s later it is ${(b.turn * 57.3).toFixed(0)}`);
    await drag([[x - 30, y], [x + 30, y]], (i, k) => [(i ? 45 : -45) * k, 0]); await p.waitForTimeout(900); const c = await look(); say(c.far < b.far * 0.75, `${name}: two fingers apart come closer, ${b.far.toFixed(0)} to ${c.far.toFixed(0)} m`);
    say(Math.abs(c.turn - b.turn) < 0.05, `${name}: and don't turn the view`);
    await drag([[x - 30, y], [x + 30, y]], (i, k) => [60 * k, 30 * k]); const d = await look(); say(d.mid[0] - c.mid[0] > 0.1 && d.mid[1] < c.mid[1] - 0.02, `${name}: two fingers move the picture`);
    say(!start.button && d.button, `${name}: View ahead shows up when the view is away`); await p.tap('#pAhead'); await p.waitForTimeout(1200); const e = await look();
    say(e.turn === 0 && Math.abs(e.far - start.far) < start.far * 0.15 && Math.abs(e.mid[0]) < 0.05 && !e.button, `${name}: View ahead puts it back`);
    await p.tap('#pPause'); await p.waitForFunction(() => __sim.paused); await p.waitForTimeout(200); const go = await p.locator('#pGo').boundingBox(); await drag([[go.x + go.width / 2, go.y + go.height / 2]], (i, k) => [90 * k, 0]); const f = await look();
    say(Math.abs(f.turn) > 0.3 && await p.evaluate(() => __sim.paused), `${name}: a drag that begins on Continue turns the view and is no tap`);
    say(!errors.length, `${name}: no errors${errors.length ? `: ${errors[0]}` : ''}`); await p.close();
  };

  // Without a script of the test before the tap: the browser counts such a script as a tap of its own, and then allows the sound anyway.
  const sound = async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true }), p = await c.newPage();
    await p.addInitScript(() => {
      for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {};
      const Own = window.AudioContext; window.AudioContext = class extends Own { constructor() { super(); window.heard = this; } };
      const look = setInterval(() => { if (!document.body?.classList.contains('ready-to-fly')) return; clearInterval(look); const r = document.getElementById('mGo').getBoundingClientRect(); console.log(`tap ${r.x + r.width / 2} ${r.y + r.height / 2}`); }, 200);
    });
    const ready = p.waitForEvent('console', { predicate: (m) => m.text().startsWith('tap '), timeout: 90000 }); await p.goto(base, { waitUntil: 'commit' }); const [, x, y] = (await ready).text().split(' ').map(Number);
    await p.touchscreen.tap(x, y); await p.waitForTimeout(1200); const state = await p.evaluate(() => window.heard?.state); say(state === 'running', `the first tap starts the sound${state === 'running' ? '' : `, but it is ${state}`}`); await p.close();
  };

  // the runway's label in the view, with the runway brought to every part of the screen
  const label = async (width, height) => {
    const { p, errors } = await open(base, width, height); await p.waitForFunction(() => window.__sim && document.body.classList.contains('ready-to-fly'), null, { timeout: 90000 });
    await p.tap('#mGo'); await p.waitForTimeout(14000);      // until the messages are gone, which would hide the label
    const r = await p.evaluate(async () => {
      const own = CanvasRenderingContext2D.prototype.roundRect; let at = null; CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) { if (Math.abs(h - 21.6) < 0.1) at = [x, y, x + w, y + h]; return own.call(this, x, y, w, h, r); };
      const frame = () => new Promise(requestAnimationFrame), bad = new Set(); let seen = 0;
      for (let v = -0.5; v <= 0.5; v += 0.05) for (let u = -0.4; u <= 0.4; u += 0.1) {
        __sim.look = [u, v]; await frame(); at = null; await frame(); await frame(); if (!at) continue; seen++;
        for (const k of ['pBar', 'fd-open', 'pActs', 'tThrottle', 'tStick', 'mini']) { const b = document.getElementById(k).getBoundingClientRect(); if (b.width && at[2] > b.left && at[0] < b.right && at[3] > b.top && at[1] < b.bottom) bad.add(k); }
      }
      return { seen, bad: [...bad] };
    });
    say(r.seen > 15 && !r.bad.length, `${width} x ${height}: the runway's label, seen ${r.seen} times, keeps clear of the buttons${r.bad.length ? `, but not of ${r.bad.join(', ')}` : ''}`); say(!errors.length, `${width} x ${height}: no errors with the label${errors.length ? `: ${errors[0]}` : ''}`); await p.close();
  };

  const hangar = async (mode) => {
    const { p, errors, drag } = await open(`${site}?view=${mode}`, 390, 760, { 'ww-seen': '1' }); await p.waitForFunction(() => window.WWHangar && document.body.classList.contains('loaded'), null, { timeout: 60000 }); await p.waitForTimeout(1600);
    const room = () => p.evaluate(() => { for (let y = innerHeight * 0.3; y < innerHeight; y += 12) for (let x = 60; x < innerWidth - 60; x += 12) if ([-30, 0, 30].every((d) => document.elementFromPoint(x + d, y)?.tagName === 'CANVAS')) return [x, y]; return null; });
    let at = await room(); for (let i = 0; i < 20 && !at; i++) { await p.waitForTimeout(500); at = await room(); }      // a slow computer needs longer for the page to settle
    const look = () => p.evaluate(() => { const { controls: c, camera: k } = WWHangar.view; return { turn: c.getAzimuthalAngle(), far: c.getDistance(), x: k.view.offsetX, y: k.view.offsetY }; });
    if (!at) { say(false, `${mode}: room for two fingers`); return p.close(); } const [x, y] = at, a = await look();
    await drag([[x, y]], (i, k) => [50 * k, 0]); const b = await look(); say(Math.abs(b.turn - a.turn) > 0.1, `${mode}: one finger turns the aircraft`);
    await drag([[x - 30, y], [x + 30, y]], (i, k) => [40 * k, 30 * k]); const c = await look(); say(Math.abs(c.x - b.x + 40) < 6 && Math.abs(c.y - b.y + 30) < 6, `${mode}: two fingers move it`);
    await drag([[x - 30, y], [x + 30, y]], (i, k) => [(i ? 25 : -25) * k, 0]); const d = await look(); say(d.far < c.far * 0.9, `${mode}: and bring it closer, ${c.far.toFixed(1)} to ${d.far.toFixed(1)} m`);
    say(!errors.length, `${mode}: no errors${errors.length ? `: ${errors[0]}` : ''}`); await p.close();
  };

  const safe = (f) => f.catch((e) => say(false, e.message.split('\n')[0]));
  await Promise.all([flight(390, 760), flight(800, 360), sound()].map(safe));
  await Promise.all([label(390, 760), label(800, 360)].map(safe));
  await Promise.all([hangar('hangar'), hangar('bench'), tabs(base, 'simulator', () => document.body.classList.contains('ready-to-fly')), tabs(site, 'hangar', () => document.body.classList.contains('loaded'), { 'ww-seen': '1' })].map(safe));
  await close(); console.log(failed ? `${failed} failed` : 'All good'); process.exit(failed ? 1 : 0);
})();

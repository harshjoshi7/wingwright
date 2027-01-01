/*
 * The lamps of the simulator: every lamp of every ready aircraft sits on the skin, in the right colour on the right side, and goes out
 * without power; each airport has its street lamps, none of them on the runway; the PAPI changes colour with the height.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const { local } = require('./local.js');
let failed = 0; const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };
const PLANES = process.argv[2] ? process.argv.slice(2) : ['navion', 'c172p', 'a320', 'f16', 'p51d', 'spitfire', 'ask21', 'dr400', 'dhc6', 'cub', 'c101'], PLACES = ['LOWI', 'KSFO', 'LXGB', 'NZQN', 'EGLC'];

(async () => {
  const s = await local(), todo = PLANES.map((id, i) => [id, PLACES[i]]);
  const work = async () => {
    for (let t; (t = todo.shift());) {
      const [id, place] = t, p = await s.page({ viewport: { width: 640, height: 420 } }), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (/street lamps|runway lamps/.test(m.text())) errors.push(m.text()); });
      try {
        await p.goto(`${s.base}#aircraft=${id}`, { waitUntil: 'domcontentloaded', timeout: 90000 }); await p.waitForFunction(() => window.__lamps?.ready && __sim.land.there, null, { timeout: 90000 });
        const r = await p.evaluate(async () => {
          document.getElementById('btnRunway').click(); __sim.paused = true; const T = __THREE, L = __lamps, time = document.getElementById('time'); time.value = 20.5; time.dispatchEvent(new Event('input')); const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); await wait(900);
          __plane.updateMatrixWorld(true); const back = __plane.matrixWorld.clone().invert(), v = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), tri = new T.Triangle(), m = new T.Matrix4(), out = new T.Vector3(), at = L.list.map((l) => ({ kind: l.kind, side: l.side, p: l.g.position.clone().applyMatrix4(back), d: 1e9, k: l.k }));
          __plane.traverse((o) => { const g = o.isMesh && !o.userData.blur && o.geometry, P = g && g.attributes.position; if (!P) return; m.multiplyMatrices(back, o.matrixWorld); const n = g.index ? g.index.count : P.count, get = (x, i) => x.fromBufferAttribute(P, g.index ? g.index.getX(i) : i).applyMatrix4(m); for (let i = 0; i < n; i += 3) { get(a, i); if (!at.some((l) => a.distanceTo(l.p) < Math.max(l.d, 3))) continue; get(b, i + 1); get(c, i + 2); tri.set(a, b, c); if (tri.getArea() > 1e-9) for (const l of at) l.d = Math.min(l.d, tri.closestPointToPoint(l.p, out).distanceTo(l.p)); } });
          const A = L.lamps.mesh.geometry.attributes, lit = () => [...A.power.array].filter((_, i) => i % 2 === 0).reduce((x, y) => x + y, 0), on = lit(), sides = L.list.filter((l) => l.kind === 'tip').map((l) => [l.side, A.hue.getX(l.no.nav) > A.hue.getY(l.no.nav), Math.sign(l.g.position.clone().applyMatrix4(back).y)]);
          __sim.systems.enabled = true; __sim.systems.electric = true; { const u = L.update; let seen = 0; L.update = function (...x) { const r = u.apply(L, x); if (x[0] === false) seen++; return r; }; for (let i = 0; i < 600 && !seen; i++) await wait(50); delete L.update; } const off = lit(); __sim.systems.enabled = __sim.systems.electric = false;
          return { at: at.map(({ kind, side, d, k }) => ({ kind, side, d, k })), on, off, sides };
        });
        const loose = r.at.filter((l) => !(l.d < (l.kind === 'beacon' ? 0.05 : 0.03))); say(!loose.length && r.at.length >= 3, `${id}: ${r.at.length} lamps on the skin, the furthest ${(100 * Math.max(...r.at.map((l) => l.d))).toFixed(1)} cm away${loose.map((l) => `, LOOSE ${l.kind} ${l.side} ${l.d.toFixed(3)}`).join('')}`);
        say(r.sides.length === 2 && r.sides.every(([side, red, y]) => red === (side < 0) && y === side), `${id}: red on the left, green on the right`); say(r.on > 0 && r.off === 0, `${id}: lamps on, and off without electrical power (${Math.round(r.on)} and ${r.off} cd)`);
        if (place) {
          await p.evaluate((code) => { const a = document.getElementById('airport'); a.value = [...a.options].findIndex((o) => o.textContent.includes(code)); a.dispatchEvent(new Event('change')); }, place); await p.waitForFunction((code) => __sim.place.icao === code && __sim.town.streets.loaded, place, { timeout: 90000 });
          const q = await p.evaluate(() => { const S = __sim.strip, L = __sim.town.streets.list, on = L.filter((l) => { const k = S.local(l[1], l[0]); return l[3] < 2 && k.s > -60 && k.s < S.L + 60 && Math.abs(k.c) < 60; }).length, hue = (h) => { S.updatePapi(S.point(-3000, 0).N, S.point(-3000, 0).E, h); return S.papi[0].units.map((u) => (S.lamps.mesh.geometry.attributes.hue.getY(u.i[0]) > 0.5 ? 'w' : 'r')).join(''); }, h = S.papi[0].aim.h, far = 3000 + S.local(S.papi[0].aim.N, S.papi[0].aim.E).s; return { n: L.length, on, flat: L.filter((l) => !Number.isFinite(l.y)).length, papi: [2, 3, 4].map((d) => hue(h + far * Math.tan(d * Math.PI / 180))) }; });
          say(q.n > 3000 && !q.on && !q.flat, `${place}: ${q.n} street lamps, ${q.on} on the runway`); say(q.papi.join() === 'rrrr,rrww,wwww', `${place}: PAPI at 2, 3 and 4 degrees: ${q.papi.join(', ')}`);
        }
        say(!errors.length, `${id}: no errors ${errors.slice(0, 2).join(' | ')}`);
      } catch (e) { say(false, `${id}: ${e.message.slice(0, 300)}`); }
      await p.close();
    }
  };
  await Promise.all([work(), work(), work()]); await s.close(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
})();

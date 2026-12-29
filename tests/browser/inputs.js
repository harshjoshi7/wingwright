/*
 * What goes in and what the page says about it must agree: a file without a design leaves the aircraft alone, a study needs two
 * different ends inside the limits, and every slider stands at the value printed beside it, however extreme the design.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..'), TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
  fs.readFile(f, (e, d) => { if (e || !f.startsWith(ROOT)) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
});

let failed = 0, base = '', browser;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); };

async function open(query, memory) {
  const p = await (await browser.newContext({ viewport: { width: 1081, height: 839 } })).newPage(); p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  await p.addInitScript((m) => {
    Object.entries(m).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
    // the picture itself is not needed, and drawing it without a graphics card takes most of the time
    for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {};
  }, { 'ww-seen': 1, ...memory });
  await p.goto(base + query, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction(() => window.WWHangar && window.WWLab && document.body.classList.contains('loaded'), null, { timeout: 60000 });
  return p;
}
const close = async (p, name) => { say(!p.errors.length, `${name}: no errors on the page${p.errors.length ? ': ' + p.errors[0] : ''}`); await p.context().close(); };

// ---------------------------------------------------------------- design files
async function files() {
  const p = await open('?view=bench'), doc = { format: 'wingwright-design', version: 1, preset: 'trainer4' };
  const read = async (d) => {
    await p.evaluate(() => { document.getElementById('toast').textContent = ''; WWApp.set({ span: 14.2 }); });
    await p.locator('#file-open').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(typeof d === 'string' ? d : JSON.stringify(d)) });
    await p.waitForFunction(() => document.getElementById('toast').textContent); return p.evaluate(() => ({ span: WWApp.current.span, area: WWApp.current.area, note: document.getElementById('toast').textContent }));
  };
  const bad = { 'no design': doc, 'design null': { ...doc, design: null }, 'design {}': { ...doc, design: {} }, 'design []': { ...doc, design: [] }, 'design as text': { ...doc, design: 'abc' }, 'only a baseline': { ...doc, baseline: { span: 12 } }, 'only unknown values': { ...doc, design: { wings: 3 } }, 'only impossible values': { ...doc, design: { span: 400 } }, 'preset "constructor"': { ...doc, preset: 'constructor', design: { span: 12 } }, 'preset missing': { ...doc, preset: undefined, design: { span: 12 } }, 'another format': { ...doc, format: 'x', design: { span: 12 } }, 'null': 'null', 'a list': '[]', 'no JSON': 'span: 12' };
  for (const [name, d] of Object.entries(bad)) { const r = await read(d); say(r.span === 14.2 && !/^Design opened/.test(r.note), `file, ${name}: span ${r.span} m, "${r.note}"`); }
  const part = await read({ ...doc, design: { span: 12.5 } }); say(part.span === 12.5 && /missing in the file/.test(part.note), `file, one value: span ${part.span} m, "${part.note}"`);
  const [got] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => { WWApp.set({ span: 13.3 }); document.querySelector('[data-act=json]').click(); })]);
  const all = await read(fs.readFileSync(await got.path(), 'utf8')); say(all.span === 13.3 && all.note === 'Design opened.', `file, saved here before: span ${all.span} m, "${all.note}"`);
  await close(p, 'design files');
}

// ---------------------------------------------------------------- studies
async function studies() {
  const p = await open('?view=bench'); await p.click('#tab-trade');
  const done = (id) => p.waitForFunction((i) => !document.getElementById(i).disabled, id), text = (id) => p.textContent('#' + id);
  await done('sw-run'); await done('cp-run');
  const sweep = async (k, lo, hi) => { await p.selectOption('#sw-in', k); await p.fill('#sw-lo', String(lo)); await p.fill('#sw-hi', String(hi)); await p.click('#sw-run'); await done('sw-run'); return { lo: await p.inputValue('#sw-lo'), hi: await p.inputValue('#sw-hi'), note: await text('sw-prog') }; };
  for (const [lo, hi] of [[25, 30], [1, 3], [12, 12]]) { const r = await sweep('span', lo, hi); say(!/analyses/.test(r.note) && r.lo === String(lo) && r.hi === String(hi), `sweep of the span from ${lo} to ${hi} m: "${r.note}"`); }
  { const r = await sweep('span', 8, 14); say(/analyses in [\d.]+ s$/.test(r.note), `sweep of the span from 8 to 14 m: "${r.note}"`); }
  { const r = await sweep('span', 20, 30); say(/analyses/.test(r.note) && /only goes from/.test(r.note) && r.hi === '25', `sweep of the span from 20 to 30 m: "${r.note}", now up to ${r.hi} m`); }
  // the ends that the page itself proposes, for every input there is
  const poor = await p.evaluate(() => { const s = document.getElementById('sw-in'), out = []; for (const o of s.options) { s.value = o.value; s.dispatchEvent(new Event('change')); const [a, b] = ['sw-lo', 'sw-hi'].map((i) => parseFloat(document.getElementById(i).value)); if (!(b > a)) out.push(`${o.textContent}: ${a} to ${b}`); } return out; });
  say(!poor.length, `the proposed ends differ for every input${poor.length ? ', but not for ' + poor.join(', ') : ''}`);
  await p.fill('#cp-alo', '25'); await p.selectOption('#cp-a', 'span'); await p.fill('#cp-alo', '26'); await p.fill('#cp-ahi', '30'); await p.click('#cp-run'); await done('cp-run');
  { const t = await text('cp-prog'); say(!/analyses/.test(t), `two inputs, span from 26 to 30 m: "${t}"`); }
  await close(p, 'studies');
}

// ---------------------------------------------------------------- sliders
const EXTREME = {
  hangar: { altitude: [0, 8000, 3026], taper: [0.2, 1, 0.333], washoutDeg: [-8, 4, -2.77], massFuel: [5, 400], powerSL: [30000, 400000, 71234], propPitch: [0.6, 3], cruiseTAS: [20, 150, 61.7] },
  air: { altitude: [0, 8000, 3026], taper: [0.2, 1, 0.333], washoutDeg: [-8, 4, -2.77] },
  wing: { stSpars: [1, 5], stRibs: [3, 40], stStr: [0, 12], stFront: [0.1, 0.45, 0.237], stRear: [0.5, 0.8, 0.655], stSkin: [0.3, 6, 0.813], stWeb: [0.3, 8, 1.27], stCap: [20, 8000, 333], stStrA: [5, 400, 77], stStrut: [50, 6000, 333] },
  body: { bdStr: [0, 48, 13], bdFrames: [5, 60], bdGear: [0.05, 1, 0.213], bdPress: [0, 100, 33.3], bdSkin: [0.3, 6, 0.813], bdStrA: [10, 400, 77], bdFrame: [10, 300, 52], bdCap: [10, 5000, 333] },
};
/** Sliders whose thumb is not where the design is, or whose number is not the thumb's. */
const wrong = (p) => p.evaluate(() => [...document.querySelectorAll('.lab-dials input[type=range], #wing-dials input[type=range], #body-dials input[type=range], #dials input[type=range]')].filter((i) => i.getClientRects().length && !i.disabled).map((i) => {
  const o = document.querySelector(`output[for="${i.id}"]`) || document.getElementById('o-' + i.dataset.k), v = +i.value, t = o.textContent, n = parseFloat(t.replace(/[,\s\u2009\u202f]/g, '').replace('−', '-'));
  const unit = { ft: 1 / 0.3048, kt: 1.9438445, in: 1 / 0.0254, kW: 1e-3, cm: 100, '%': /^wing/.test(i.id) ? 100 : 1 }[(t.match(/(?:^|\s)(ft|kt|in|kW|cm|%)(?=\s|$)/) || [])[1]] || 1, log = /Cap$|StrA$/.test(i.id), shown = (log ? Math.exp(v) : v) * (i.id === 'foil-v' ? 1 : unit);
  const off = Math.abs(v - +i.dataset.v) > +i.dataset.st / 100 + 1e-9, odd = Number.isFinite(n) && !/^(wing-stRibs|body-bdFrames|body-x|air-c|air-b|air-d)$/.test(i.id) && Math.abs(Math.abs(shown) - Math.abs(n)) > 0.51 * 10 ** -((t.match(/\d\.(\d+)/) || ['', ''])[1].length);
  return off || odd || i.getAttribute('aria-valuetext') !== t ? `${i.id} at ${v}, text "${t}"` : null;
}).filter(Boolean));
async function sliders(name, query, memory, tabs) {
  const p = await open(query, memory); if (name === 'hangar' && await p.isVisible('#door-free')) await p.click('#door-free');
  await p.waitForSelector(name === 'hangar' ? '#dials input' : `.lab-dials input, #${name}-dials input`); await p.waitForFunction(() => [...document.querySelectorAll('.lab-dials output')].filter((o) => o.getClientRects().length).every((o) => o.textContent), null, { timeout: 60000 });
  const start = await p.evaluate(() => ({ ...WWApp.current })), bad = new Set(); let tried = 0;
  for (const tab of tabs || [null]) {
    if (tab) { const b = p.locator(tab).first(); if (await b.count()) await b.click(); await p.waitForTimeout(300); }
    (await wrong(p)).forEach((w) => bad.add('as it comes: ' + w));
    for (const [k, list] of Object.entries(EXTREME[name])) for (const v of [...list, start[k]]) {
      await p.evaluate(([key, x]) => { if (x === undefined || x === null) delete WWApp.current[key]; WWApp.set(x === undefined || x === null ? {} : { [key]: x }); }, [k, v]); await p.waitForTimeout(60); tried++;
      (await wrong(p)).forEach((w) => bad.add(`${k} = ${v}: ${w}`));
    }
  }
  say(!bad.size, `sliders, ${name}: ${tried} designs${bad.size ? ', wrong: ' + [...bad].slice(0, 8).join('; ') : ''}`);
  await close(p, `sliders, ${name}`);
}
async function airfoils() {
  const p = await open('?view=lab', { 'ww-lab': 'foil' }); await p.waitForSelector('#foil-t'); await p.waitForTimeout(1200); const bad = [], state = (id) => p.evaluate((i) => [+document.getElementById(i).value, document.getElementById(i + '-o').textContent], id);
  for (const code of ['2426', '2404', '9412', '0025', '4415']) {
    await p.fill('#foil-naca', code); await p.click('#foil-own button[type=submit]'); await p.waitForTimeout(500); const [t] = await state('foil-t'), [c] = await state('foil-c');
    if (Math.abs(t - +code.slice(2)) > 0.15 || Math.abs(c - +code[0]) > 0.15) bad.push(`NACA ${code}: sliders at ${t} and ${c} %`); bad.push(...(await wrong(p)).map((w) => `NACA ${code}: ${w}`));
  }
  // from 26 % one key press goes back into the usual range; the way back to the loaded section stays open until the next one is loaded
  await p.fill('#foil-naca', '2426'); await p.click('#foil-own button[type=submit]'); await p.waitForTimeout(500); await p.focus('#foil-t'); await p.press('#foil-t', 'PageDown'); await p.waitForTimeout(500);
  const [t, text] = await state('foil-t'), max = await p.getAttribute('#foil-t', 'max'); if (!(t < 25) || Math.abs(max - 26) > 0.15 || Math.abs(parseFloat(text) - t) > 0.051) bad.push(`after a key press: ${t}, "${text}", up to ${max}`);
  // the same with the mouse: a click on the thumb changes nothing, and pulling it down ends in the usual range
  await p.fill('#foil-naca', '2426'); await p.click('#foil-own button[type=submit]'); await p.waitForTimeout(500);
  const b = await p.locator('#foil-t').boundingBox(), y = b.y + b.height / 2, end = b.x + b.width - 8; await p.mouse.move(end, y); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(500);
  { const [v, s] = await state('foil-t'); if (Math.abs(v - 26) > 0.15 || Math.abs(parseFloat(s) - v) > 0.051) bad.push(`after a click on the thumb: ${v}, "${s}"`); }
  await p.mouse.move(end, y); await p.mouse.down(); await p.mouse.move(b.x + b.width / 2, y, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(500);
  { const [v, s] = await state('foil-t'), m = await p.getAttribute('#foil-t', 'max'); if (Math.abs(v - 15.5) > 1 || Math.abs(parseFloat(s) - v) > 0.051 || Math.abs(m - 26) > 0.15) bad.push(`after a pull to the middle: ${v}, "${s}", up to ${m}`); }
  await p.fill('#foil-naca', '2412'); await p.click('#foil-own button[type=submit]'); await p.waitForTimeout(500);
  { const m = await p.getAttribute('#foil-t', 'max'); if (m !== '25') bad.push(`after loading a usual section: up to ${m}`); }
  say(!bad.length, `airfoil codes outside the usual range${bad.length ? ': ' + bad.join('; ') : ''}`); await close(p, 'airfoil codes');
}

(async () => {
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const only = process.argv.slice(2), lab = (s) => ['?view=lab', { 'ww-lab': s }];
  const runs = { files, studies, airfoils, hangar: () => sliders('hangar', '', { 'ww-mode': 'hangar' }), air: () => sliders('air', ...lab('air')), wing: () => sliders('wing', ...lab('wing'), ['[data-wt=layout]', '[data-wt=sizes]']), body: () => sliders('body', ...lab('body'), ['[data-bt=layout]', '[data-bt=sizes]']) };
  const todo = Object.entries(runs).filter(([k]) => !only.length || only.includes(k));
  await Promise.all([0, 1, 2].map(async () => { while (todo.length) { const [k, f] = todo.shift(); try { await f(); } catch (e) { say(false, `${k}: ${e.message.split('\n')[0]}`); } } }));
  await browser.close(); server.close(); console.log(failed ? `${failed} failed` : 'All good'); process.exit(failed ? 1 : 0);
})();

/*
 * What desk.js, rain.js and paint.js share: a small server for the files of this repository on a free port, and a browser that leaves out
 * the drawing itself. The tests read what the simulator does; without a graphics card the drawing takes most of the time.
 * Needs Playwright with Chromium: npm install playwright && npx playwright install chromium
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..'), TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.avif': 'image/avif', '.png': 'image/png', '.webp': 'image/webp' };

/** @returns {{ base: string, browser: import('playwright').Browser, page: (options) => Promise, close: () => Promise }} base ends in /fly/ */
exports.local = async (args = []) => {
  const server = http.createServer((q, r) => {
    let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
    fs.readFile(f, (e, d) => { if (e || !f.startsWith(ROOT)) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
  });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...args] });
  return {
    browser,
    base: `http://127.0.0.1:${server.address().port}/fly/`,
    async page(options) {
      const p = await browser.newPage(options);
      await p.addInitScript(() => { for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {}; });
      return p;
    },
    async close() { await browser.close(); server.close(); },
  };
};

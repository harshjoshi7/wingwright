// How evenly the simulator runs on a real computer: a real browser window over the whole screen, an aircraft on its way to
// Innsbruck, once looking ahead and once while the mouse turns the view, as people do.   node tests/browser/pace.mjs [address or folder] ...
// CARD=strong asks for the faster of two graphics cards; the answer names the card that was really used.
// PHONE=iphone or android shows the page as a phone does (size, sharpness, touch), upright; AIRPORT=LXGB flies elsewhere.
// OVER=-2700,750,120,57 starts there instead of on the approach: metres east, north and above the runway, heading.
// AIRCRAFT=navion takes another aircraft, VIEW=cockpit another view, HOUR=20.5 another time of day, RAIN=0.8 rain.
// Without an address it tests this folder. Every address is flown `ROUNDS` times in turn, so that a busy moment hits all.
// Prints per flight: screen rate, pictures a second, gaps between pictures [ms] as middle/90 %/99 %/longest, work of the
// processor and the graphics card per picture, and how unevenly the ground moves from picture to picture [%].
import { createServer } from "node:http"; import { spawn } from "node:child_process";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises"; import { existsSync } from "node:fs";
import { join, extname, normalize, resolve, dirname } from "node:path"; import { fileURLToPath } from "node:url"; import { tmpdir } from "node:os";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), sites = process.argv.slice(2).length ? process.argv.slice(2) : [ROOT], ROUNDS = +(process.env.ROUNDS || 2), SECONDS = +(process.env.SECONDS || 15);
const TYPE = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const servers = [], serve = async folder => { const s = createServer(async (q, r) => { let p = decodeURIComponent(new URL(q.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html"; const f = normalize(join(folder, p)); if (!f.startsWith(folder)) return r.writeHead(403).end(); try { const b = await readFile(f); r.writeHead(200, { "content-type": TYPE[extname(f)] || "application/octet-stream" }).end(b); } catch { r.writeHead(404).end(); } }); await new Promise(ok => s.listen(0, "127.0.0.1", ok)); servers.push(s); return `http://127.0.0.1:${s.address().port}`; };
const pf = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean);
const exe = process.env.BROWSER_EXE || pf.flatMap(p => [join(p, "Google/Chrome/Application/chrome.exe"), join(p, "Microsoft/Edge/Application/msedge.exe")]).find(existsSync); if (!exe) throw new Error("no Chrome or Edge found");
const profile = await mkdtemp(join(tmpdir(), "wingwright-pace-")), extra = process.env.BROWSER_ARGS?.split(" ") ?? [];
const child = spawn(exe, ["--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--mute-audio", "--start-maximized", ...(process.env.CARD === "strong" ? ["--force_high_performance_gpu"] : []), ...extra, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const address = await new Promise((ok, no) => { let t = ""; const h = setTimeout(() => no(new Error("the browser did not start")), 30000); child.stderr.on("data", d => { t += d; const m = t.match(/ws:\/\/\S+/); if (m) { clearTimeout(h); ok(m[0]); } }); });
const ws = new WebSocket(address); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); ws.onclose = () => { if (!done) { console.log("STOPPED: the browser window was closed before the flights were over"); process.exit(2); } }; let done = false, n = 0, sid; const wait = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data), w = wait.get(m.id); if (!w) return; wait.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); };
const send = (method, params = {}, s = sid) => new Promise((ok, no) => { const id = ++n; wait.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params, ...(s ? { sessionId: s } : {}) })); });
const sleep = ms => new Promise(ok => setTimeout(ok, ms)), js = async x => { const r = await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
const until = async (x, s = 90) => { const t = Date.now(); while (Date.now() - t < s * 1000) { if (await js(x).catch(() => false)) return; await sleep(200); } throw new Error("waited in vain for " + x); };
const { targetInfos } = await send("Target.getTargets", {}, null); sid = (await send("Target.attachToTarget", { targetId: targetInfos.find(t => t.type === "page").targetId, flatten: true }, null)).sessionId;
// Written into the page: notes every picture. The ground's step is how far the camera moved over the ground per second, seen from the aircraft's own path.
const NOTE = `(() => { const N = window.__pace = { rows: null }, own = requestAnimationFrame.bind(window), p = v => [v.x, v.y, v.z];
  window.requestAnimationFrame = f => own(now => { const a = performance.now(); f(now); if (N.rows) N.rows.push([now, performance.now() - a, ...p(__camera.position), ...p(__plane.position), __gfx.work ?? 0, __gfx.ratio]); }); })()`;
await send("Page.enable"); await send("Page.addScriptToEvaluateOnNewDocument", { source: NOTE });
const PHONE = { iphone: [390, 760, 3, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1"], android: [412, 820, 2.625, "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"] }[process.env.PHONE];
if (PHONE) { const [width, height, deviceScaleFactor, userAgent] = PHONE; await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); await send("Emulation.setUserAgentOverride", { userAgent }); }
const finger = (type, x, y) => PHONE ? send("Input.dispatchTouchEvent", { type: { mousePressed: "touchStart", mouseMoved: "touchMove", mouseReleased: "touchEnd" }[type], touchPoints: type === "mouseReleased" ? [] : [{ x, y }] }) : send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, ...(type === "mouseMoved" ? {} : { clickCount: 1 }) });
const of = (v, f) => { const s = [...v].sort((a, b) => a - b); return +(s[Math.floor(f * (s.length - 1))] ?? 0).toFixed(1); }, four = v => [.5, .9, .99, 1].map(f => of(v, f)).join("/");
function sum(R) {
  const gap = R.slice(1).map((r, i) => r[0] - R[i][0]), speed = R.slice(1).map((r, i) => Math.hypot(r[5] - R[i][5], r[6] - R[i][6], r[7] - R[i][7]) / (r[0] - R[i][0]) * 1000), mid = of(speed, .5);
  const away = R.map(r => Math.hypot(r[2] - r[5], r[3] - r[6], r[4] - r[7])), jump = away.slice(2).map((a, i) => Math.abs(a - 2 * away[i + 1] + away[i]));
  return { pictures_a_second: +(1000 * gap.length / (R.at(-1)[0] - R[0][0])).toFixed(1), gaps: four(gap), late: +(100 * gap.filter(g => g > 1.5 * of(gap, .5)).length / gap.length).toFixed(1), cpu: four(R.map(r => r[1])), gpu: of(R.map(r => r[8]), .5), sharpness: `${of(R.map(r => r[9]), 0)}..${of(R.map(r => r[9]), 1)}`,
    aircraft_speed_uneven_percent: +(100 * of(speed.map(s => Math.abs(s / mid - 1) * 100), .9) / 100).toFixed(1), aircraft_jumps_cm: four(jump.map(j => j * 100)) };
}
const all = []; try {
  const places = await Promise.all(sites.map(async s => [s, /^https?:/.test(s) ? s.replace(/\/$/, "") : await serve(resolve(s))]));
  for (let round = 1; round <= ROUNDS; round++) for (const [name, base] of places) {
    await send("Page.navigate", { url: `${base}/fly/#aircraft=${process.env.AIRCRAFT || "c172p"}` }); await sleep(500); await until("document.body.classList.contains('ready-to-fly')"); await sleep(1500);
    if (process.env.AIRPORT) { await js(`(() => { const a = document.getElementById("airport"); a.value = [...a.options].findIndex(o => o.textContent.includes("${process.env.AIRPORT}")); a.dispatchEvent(new Event("change")); })()`); await until(`__sim.place.icao === "${process.env.AIRPORT}" && __sim.land.there && !!__sim.town?.crowns`); }
    await js("document.querySelector('[data-start=air]').click()"); await sleep(1000); if (process.env.OVER) { const [E, N, h, t] = process.env.OVER.split(",").map(Number), a = t * Math.PI / 360; await js(`(() => { const x = [...__sim.x]; x[0] = ${N}; x[1] = ${E}; x[2] = -(__sim.land.raw(0, 0) + ${h}); x.splice(9, 4, ${Math.cos(a)}, 0, 0, ${Math.sin(a)}); __sim.x = x; })()`); }
    for (const [id, v] of [["clock", process.env.HOUR], ["rain", process.env.RAIN]]) if (v) await js(`(() => { const e = document.getElementById("${id}"); e.value = ${+v}; e.dispatchEvent(new Event("input")); })()`);
    await js("document.querySelector('[data-start=air]').click()"); await sleep(1000); if (process.env.VIEW) { await js(`document.querySelector('[data-cam=${process.env.VIEW}]').click()`); await until(`__sim.cam === "${process.env.VIEW}"`, 5); }
    const size = await js("({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, level: __gfx.level, card: (() => { const g = __gfx.gl, e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; })() })"), x = size.w / 2, y = size.h * .3;
    const turn = async s => { let at = x, way = 9; const t = Date.now(); await finger("mousePressed", x, y); while (Date.now() - t < s * 1000) { at += way; if (at > size.w * .72 || at < size.w * .28) way = -way; await finger("mouseMoved", at, y + 25 * Math.sin(at / 90)); await sleep(12); } await finger("mouseReleased", at, y); };
    await turn(6); const row = { site: name, round, ...size };                                                     // the picture settles
    await js("__pace.rows = []"); await sleep(SECONDS * 1000); row.straight = sum(await js("(() => { const r = __pace.rows; __pace.rows = null; return r; })()"));
    await js("__pace.rows = []"); await turn(SECONDS); row.turning = sum(await js("(() => { const r = __pace.rows; __pace.rows = null; return r; })()")); row.after = await js("({ level: __gfx.level, ratio: __gfx.ratio, photos: __sim.land.photos.ok, photos_missing: __sim.land.photos.failed, lost: __gfx.gl.isContextLost(), told: document.getElementById('no3d')?.offsetParent ? document.getElementById('no3d').textContent : '' })");
    if (process.env.PICTURES) await writeFile(`${process.env.PICTURES}/pace-${all.length}.jpg`, Buffer.from((await send("Page.captureScreenshot", { format: "jpeg", quality: 85 })).data, "base64"));
    await send("Page.navigate", { url: "about:blank" }); await sleep(500);
    if (round === 1) { row.screen_rate = await js("new Promise(ok => { const d = []; let l = 0; const f = t => { if (l) d.push(t - l); l = t; d.length < 120 ? requestAnimationFrame(f) : ok(Math.round(1000 / d.sort((a, b) => a - b)[60])); }; requestAnimationFrame(f); })").catch(() => null); }
    all.push(row); console.log(JSON.stringify(row, null, 1));
  }
} finally { done = true; await send("Browser.close", {}, null).catch(() => {}); servers.forEach(s => s.close()); await sleep(1500); child.kill(); await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }).catch(() => {}); }
process.exit(0);

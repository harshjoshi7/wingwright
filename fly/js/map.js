// The map. A small round one is always on the screen: the aircraft in the middle, the way it points at the top, and a
// range that grows with the distance, so the runway is on it wherever you are. A click or M opens the large one, north up,
// with the whole scenery, the towns and the way flown; the flight waits behind it. In the view itself a flag stands over
// the runway from a mile away, and before the scenery ends a message gives the heading back.
import { Vector3 } from "three";
import { NEAR, MID, FIELD, FAR } from "./terrain.js";
import { curvatureDrop } from "./geo.js";
import { dcm } from "./physics.js";
import { towns } from "./places.js";

const NM = 1852, D = Math.PI / 180, TAU = 2 * Math.PI, $ = id => document.getElementById(id);
const AMBER = "#ffb000", WAY = "#ff7af5", INK = "#fff", DARK = "#141c11";                        // the colours of the dials: amber the aircraft, magenta where to fly
const RANGES = [1.5, 3, 6, 12, 24, 36, 60].map(n => n * NM), EDGE = [50000, 57000];                   // the ground fades into the haze from 50 km and is gone at 61
const font = (px, bold) => `semi-condensed ${bold ? 700 : 600} ${px}px Saira, "Segoe UI", sans-serif`;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), three = a => String(Math.round(a / D + 720) % 360).padStart(3, "0") + "°";
const miles = m => `${(m / NM).toFixed(1)} nm`;

const MINI = `<canvas></canvas><kbd>M</kbd><span><b></b><i></i></span>`;
const LARGE = `<header><div><h2></h2><p></p></div><button type="button" id="mapClose" data-key="M">Close</button></header>
  <div id="mapBox"><canvas></canvas><div><button type="button" aria-label="Zoom in">+</button><button type="button" aria-label="Zoom out">−</button><button type="button" aria-label="Show the aircraft and the runway" title="Show the aircraft and the runway"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v5M12 17v5M2 12h5M17 12h5M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/></svg></button></div></div>
  <footer><p></p><button type="button">Back to the 3 mile final</button></footer>`;

/** S: the flight. flash: message to the pilot. again: starts on the 3 mile final. small: a device with little memory. */
import { trafficAt } from "./systems.js";
export function flightMap({ S, hud, menu, phone, camera, windows, flash, again, small }) {
  const make = (tag, id, html) => { const e = document.createElement(tag); e.id = id; e.innerHTML = html; document.body.append(e); return e; };
  const mini = make("button", "mini", MINI), big = make("div", "map", LARGE); mini.type = "button"; mini.title = "Open the large map"; big.hidden = true; big.setAttribute("role", "dialog"); big.setAttribute("aria-label", "Map");
  const face = mini.querySelector("canvas"), box = $("mapBox"), sheet = box.querySelector("canvas"), [head, line] = big.querySelectorAll("h2, header p"), foot = big.querySelector("footer p");
  const layers = [["uFar", FAR, small ? 1024 : 2048], ["uMid", MID, small ? 1024 : 2048], ["uNear", NEAR, 1024], ["uField", FIELD, 1024]].map(([key, half, px]) => ({ key, half, px, img: null, from: null, wait: 0 }));
  let land = null, names = [], track = [], size = 0, dpr = 1, range = RANGES[0], step = 0, patch = null, open = false, was = false, stale = true, view = null, told = 0, warned = 0, tick = 0, turned = 0, drawn = 0, to = null, look = "";

  // ---------------------------------------------------------------- what both maps are made of
  /** Small copies of the ground pictures. The originals are up to 4096 pixels wide, far more than a map needs. */
  function copies() {
    if (land !== S.land) { land = S.land; names = towns(S.place.icao); view = null; for (const l of layers) { l.img?.close(); l.img = l.from = null; } stale = true; }
    for (const l of layers) {
      const img = land.look(l.key); if (!(img?.width > 1) || l.from === img || l.wait > performance.now()) continue;
      const of = land; l.wait = Infinity;
      createImageBitmap(img, { resizeWidth: l.px, resizeHeight: l.px, resizeQuality: "medium" }).then(b => { if (of !== S.land) return b.close(); l.img?.close(); l.img = b; l.from = img; l.wait = 0; stale = true; drawn = 0; }).catch(() => { l.wait = performance.now() + 1000; });      // closed meanwhile: a sharper one is there
    }
  }
  /** The ground, north up: the point N, E at x, y with k pixels per metre. */
  function ground(g, x, y, N, E, k, w, h) {
    for (const { img, half } of layers) {
      if (!img || 2 * half * k < 6) continue;
      const m = img.width / (2 * half), W = Math.max(-half, E - x / k), O = Math.min(half, E + (w - x) / k), T = Math.min(half, N + y / k), B = Math.max(-half, N - (h - y) / k); if (O <= W || T <= B) continue;
      g.drawImage(img, (W + half) * m, (half - T) * m, (O - W) * m, (T - B) * m, x + (W - E) * k, y - (T - N) * k, (O - W) * k, (T - B) * k);
    }
    for (const [how, by] of [["screen", "#24281f"], ["color-dodge", "#303030"]]) { g.globalCompositeOperation = how; g.fillStyle = by; g.fillRect(0, 0, w, h); } g.globalCompositeOperation = "source-over";      // seen from space, woods are nearly black
  }
  function say(g, text, x, y, px, color = INK, bold = false) { g.font = font(px, bold); g.lineWidth = 3; g.lineJoin = "round"; g.strokeStyle = "#141c11d0"; g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y); }
  function stroke(g, pts, color, width, dash = [], back = 0) {
    g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.lineCap = dash.length ? "butt" : "round"; g.lineJoin = "round";
    if (back) { g.setLineDash([]); g.strokeStyle = "#141c1199"; g.lineWidth = width + back; g.stroke(); } g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = width; g.stroke(); g.setLineDash([]);
  }
  /** The runway, never shorter than least pixels, and the way in to the end in use. P: from N, E to the canvas. */
  function runway(g, P, k, least) {
    const s = S.strip, at = (d, c = 0) => { const p = s.point(d, c); return P(p.N, p.E); }, len = Math.max(s.L, least / k), a = (s.L - len) / 2, b = a + len, end = S.end === 0 ? 0 : s.L, out = S.end === 0 ? -1 : 1, far = 8 * NM;
    g.beginPath(); [at(end), at(end + out * far, -far * 0.05), at(end + out * far * 0.94), at(end + out * far, far * 0.05)].forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = "#ffffff4d"; g.fill(); g.strokeStyle = "#ffffffd0"; g.lineWidth = 1; g.stroke();      // the feather of an approach chart
    const w = Math.max(s.W * k, 4); g.lineCap = "butt"; const [p, q] = [at(a), at(b)]; for (const [c, t] of [[DARK, w + 4], [INK, w]]) { g.strokeStyle = c; g.lineWidth = t; g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); }
  }
  // Same route and traffic as the radio desk. The compact map rotates with
  // the pilot. The large map reserves label space before drawing town names.
  function fixes(g, P, free) {
    const fix = S.waypoint;
    const mark = (x,y,r,color) => stroke(g,[[x,y-r],[x+r,y],[x,y+r],[x-r,y],[x,y-r]],color,2,[],2);
    const label = (x,y,t,color) => {
      if (!free) return;
      const width = t.length * 8;
      for (const offset of [-20,20,-40,40]) if (free(x-width/2,y+offset-9,width,18)) {
        say(g,t,x,y+offset,13,color,true); break;
      }
    };
    if (fix) {
      const a = P(fix.N,fix.E), cyan = "#63f4ff";
      stroke(g,[P(to.N,to.E),a],cyan,2,[7,5],2);
      if (fix.label === "Search beacon") {
        const p = P(fix.N+400,fix.E), radius = Math.hypot(a[0]-p[0],a[1]-p[1]);
        g.strokeStyle=cyan; g.lineWidth=1.5; g.beginPath(); g.arc(...a,radius,0,TAU); g.stroke();
      }
      mark(...a,free ? 8 : 5,cyan); label(...a,fix.label,cyan);
    }
    if (S.systems?.traffic) {
      const other=trafficAt(S.strip,S.t), a=P(other.N,other.E), alt=Math.round((other.h+S.x[2])/.3048/100);
      const color = Math.abs(alt)<5?"#ffb93d":"#f2f5fd";
      mark(...a,free ? 7 : 4,color);
      label(...a,"Traffic "+(alt>=0?"+":"")+alt*100+" ft",color);
    }
  }
  function aircraft(g, x, y, turn, r) {
    g.save(); g.translate(x, y); g.rotate(turn); g.scale(r, r); g.beginPath();
    for (const [i, [u, v]] of [[0, -1], [.13, -.72], [.13, -.32], [1, .02], [1, .22], [.13, .1], [.1, .6], [.4, .78], [.4, .94], [0, .86], [-.4, .94], [-.4, .78], [-.1, .6], [-.13, .1], [-1, .22], [-1, .02], [-.13, -.32], [-.13, -.72]].entries()) i ? g.lineTo(u, v) : g.moveTo(u, v);
    g.closePath(); g.lineJoin = "round"; g.strokeStyle = DARK; g.lineWidth = 3.6 / r; g.stroke(); g.fillStyle = AMBER; g.fill(); g.restore();
  }
  /** Where the runway is from here: distance to the touchdown point, course to it, and the speed over the ground. */
  function where() {
    const x = S.x, aim = S.strip.aimPoint(S.end), dN = aim.N - x[0], dE = aim.E - x[1], C = dcm(x), v = Math.hypot(C[0] * x[3] + C[3] * x[4] + C[6] * x[5], C[1] * x[3] + C[4] * x[4] + C[7] * x[5]);
    const psi = Math.atan2(C[1], C[0]), l = S.strip.local(x[0], x[1]), on = l.s > -60 && l.s < S.strip.L + 60 && Math.abs(l.c) < S.strip.W / 2 + 5 && S.contacts.length > 0;
    return { N: x[0], E: x[1], psi, away: Math.hypot(dN, dE), course: Math.atan2(dE, dN), aim, v, on, name: `Runway ${S.end === 0 ? S.place.le.id : S.place.he.id}` };
  }

  // ---------------------------------------------------------------- the small one
  function round(dt) {
    const r = size / 2, { N, E, psi } = to, mid = S.strip.point(S.strip.L / 2, 0), d = Math.hypot(mid.N - N, mid.E - E) + S.strip.L * 0.35;
    while (step < RANGES.length - 1 && d > RANGES[step] * 0.8) step++; while (step && d < RANGES[step - 1] * 0.74) step--;            // the next range before the runway leaves the map, and back a little later
    range += (RANGES[step] - range) * (dt ? Math.min(1, dt * 4) : 1); if (Math.abs(range / RANGES[step] - 1) < 0.004) range = RANGES[step];
    const k = r / range, side = Math.ceil(size * 1.5 * dpr);
    // the ground is drawn north up on a larger patch and only turned after that, until the aircraft has left its middle
    if (!patch) patch = { c: document.createElement("canvas") }; const p = patch;
    if (stale || p.k !== k || p.c.width !== side || Math.hypot(N - p.N, E - p.E) * k > r * 0.45) {
      if (p.c.width !== side) p.c.width = p.c.height = side; Object.assign(p, { N, E, k }); stale = false;
      const g = p.c.getContext("2d"); g.fillStyle = "#0e140c"; g.fillRect(0, 0, side, side); g.imageSmoothingQuality = "high"; ground(g, side / 2, side / 2, N, E, k * dpr, side, side);
    }
    const g = face.getContext("2d"), c = Math.cos(psi), s = Math.sin(psi), P = (n, e) => { const u = (e - E) * k, v = (n - N) * k; return [u * c - v * s, -(u * s + v * c)]; };
    g.setTransform(dpr, 0, 0, dpr, r * dpr, r * dpr); g.clearRect(-r, -r, size, size); g.textAlign = "center"; g.textBaseline = "middle";
    const band = Math.max(9, r * 0.14), rim = r - band / 2; g.save(); g.beginPath(); g.arc(0, 0, r - 1, 0, TAU); g.clip();
    g.save(); g.rotate(-psi); const q = side / dpr; g.drawImage(p.c, -q / 2 + (p.E - E) * k, -q / 2 - (p.N - N) * k, q, q); g.restore();
    if (track.length > 1) stroke(g, [...track.slice(-160).map(t => P(...t)), [0, 0]], AMBER, 1.6);
    const goal = P(to.aim.N, to.aim.E); if (!to.on) stroke(g, [[0, 0], goal], WAY, 2, [6, 5]); runway(g, P, k, 13); fixes(g,P);
    g.strokeStyle = "#141c11c4"; g.lineWidth = band; g.beginPath(); g.arc(0, 0, rim, 0, TAU); g.stroke();
    // the compass turns on the edge; the pink mark on it is the course to the runway
    for (let a = 0; a < 360; a += 30) { const t = a * D - psi, x = Math.sin(t), y = -Math.cos(t); if (a % 90) { g.strokeStyle = "#ffffffb0"; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x * (rim - band * 0.22), y * (rim - band * 0.22)); g.lineTo(x * (rim + band * 0.22), y * (rim + band * 0.22)); g.stroke(); } else { g.font = font(band * 0.95, true); g.fillStyle = a ? INK : AMBER; g.fillText("NESW"[a / 90], x * rim, y * rim + 0.5); } }
    if (!to.on) { g.save(); g.rotate(to.course - psi); g.beginPath(); g.moveTo(0, -r + 1); g.lineTo(-band * 0.62, -r + band * 1.12); g.lineTo(band * 0.62, -r + band * 1.12); g.closePath(); g.fillStyle = WAY; g.strokeStyle = DARK; g.lineWidth = 1.5; g.fill(); g.stroke(); g.restore(); }
    g.restore(); aircraft(g, 0, 0, 0, Math.max(9, r * 0.13));
    if (size > 130) say(g, `${RANGES[step] / NM} nm`, 0, r - band - 11, 12);
  }

  // ---------------------------------------------------------------- the large one
  const least = () => Math.min(box.clientWidth, box.clientHeight) / (2 * FAR) * 0.97, most = 0.4;                  // pixels per metre: the whole scenery to one runway
  function fit() {
    const w = box.clientWidth, h = box.clientHeight, a = S.strip.A, b = S.strip.B, N = [to.N, a.N, b.N], E = [to.E, a.E, b.E], n = [Math.min(...N), Math.max(...N)], e = [Math.min(...E), Math.max(...E)], pad = Math.min(75, w * 0.14);
    return { N: (n[0] + n[1]) / 2, E: (e[0] + e[1]) / 2, k: Math.max(least(), Math.min((w - 2 * pad) / (e[1] - e[0] + 1), (h - 2 * pad) / (n[1] - n[0] + 1), Math.min(w, h) / (4 * NM))) };
  }
  const zoom = (f, x = box.clientWidth / 2, y = box.clientHeight / 2) => {
    const v = view ?? fit(), k = Math.max(least(), Math.min(most, v.k * f)), u = x - box.clientWidth / 2, t = y - box.clientHeight / 2;
    view = keep({ N: v.N - t / v.k + t / k, E: v.E + u / v.k - u / k, k }); drawn = 0;
  };
  const keep = v => ({ ...v, N: Math.max(-FAR, Math.min(FAR, v.N)), E: Math.max(-FAR, Math.min(FAR, v.E)) });
  function large() {
    const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; const W = Math.round(w * dpr), H = Math.round(h * dpr); if (sheet.width !== W || sheet.height !== H) { sheet.width = W; sheet.height = H; }
    const v = view ?? fit(), k = v.k, P = (N, E) => [w / 2 + (E - v.E) * k, h / 2 - (N - v.N) * k], g = sheet.getContext("2d"), used = [];
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = "#0e140c"; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = "high"; ground(g, w / 2, h / 2, v.N, v.E, k, w, h);
    const [x0, y0] = P(FAR, -FAR), side = 2 * FAR * k; g.strokeStyle = "#ffffff80"; g.lineWidth = 1; g.strokeRect(x0, y0, side, side);
    const free = (x, y, a, b) => { const r = [x - 3, y - 3, x + a + 3, y + b + 3]; if (r[0] < 2 || r[1] < 2 || r[2] > w - 2 || r[3] > h - 2 || used.some(u => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1])) return false; used.push(r); return true; };
    used.push([w - 62, h - 166, w, h]);                                                                              // the buttons
    // distances from the runway
    const mid = S.strip.point(S.strip.L / 2, 0), [mx, my] = P(mid.N, mid.E), every = [1, 2, 5, 10, 20].find(n => n * NM * k > 62) ?? 20; g.textBaseline = "middle"; g.textAlign = "center";
    for (let n = every; n <= 45 && n * NM * k < 2.2 * Math.hypot(w, h); n += every) {
      const r = n * NM * k; g.strokeStyle = "#ffffff59"; g.lineWidth = 1; g.beginPath(); g.arc(mx, my, r, 0, TAU); g.stroke();
      for (const [x, y] of [[mx, my - r], [mx, my + r], [mx - r, my], [mx + r, my]]) if (free(x - 22, y - 8, 44, 16)) { say(g, `${n} nm`, x, y, 12); break; }
    }
    if (track.length > 1) stroke(g, [...track.map(t => P(...t)), P(to.N, to.E)], AMBER, 2, [], 2);
    if (!to.on) stroke(g, [P(to.N, to.E), P(to.aim.N, to.aim.E)], WAY, 2.5, [9, 6], 2);
    runway(g, P, k, 18); fixes(g,P,free);
    const [ax, ay] = P(to.N, to.E); used.push([ax - 15, ay - 15, ax + 15, ay + 15]);
    // the airport, the ends of its runway, then as many towns as there is room for, the largest first
    if (S.strip.L * k > 46) for (const [s, id] of [[-1, S.place.le.id], [1, S.place.he.id]]) { const p = S.strip.point(s < 0 ? -15 / k : S.strip.L + 15 / k, 0), [x, y] = P(p.N, p.E); say(g, id, x, y, 13, INK, true); used.push([x - 12, y - 9, x + 12, y + 9]); }
    g.textAlign = "left"; const town = S.place.name.split(",")[0];
    { const t = `${town} airport`; g.font = font(15, true); const a = g.measureText(t).width; for (const [x, y] of [[mx - a / 2, my + 14], [mx - a / 2, my - 32], [mx + 16, my - 9], [mx - a - 16, my - 9]]) if (free(x, y, a, 18)) { say(g, t, x, y + 9, 15, INK, true); break; } }
    for (const t of names) { const [x, y] = P(t.N, t.E); if (x < 0 || y < 0 || x > w || y > h) continue; g.font = font(13); const a = g.measureText(t.name).width; if (!free(x - 3, y - 8, a + 12, 16)) continue; g.fillStyle = INK; g.strokeStyle = DARK; g.lineWidth = 1; g.beginPath(); g.arc(x, y, 2.4, 0, TAU); g.fill(); g.stroke(); say(g, t.name, x + 7, y + 0.5, 13); }
    aircraft(g, ax, ay, to.psi, 14);
    if (y0 > 24) { g.textAlign = "center"; say(g, "The scenery ends here", w / 2, y0 - 12, 13); }
    { const x = 24, y = 30; g.textAlign = "center"; g.beginPath(); g.moveTo(x, y - 18); g.lineTo(x + 6, y - 4); g.lineTo(x - 6, y - 4); g.closePath(); g.fillStyle = INK; g.strokeStyle = DARK; g.lineWidth = 2; g.stroke(); g.fill(); say(g, "N", x, y + 5, 14, INK, true); }
  }
  function show(v, focus = false) {
    if (v === open || v && (menu.on || S.crashed)) return; open = v; big.hidden = !v; document.body.classList.toggle("mapped", v); if (!v) { if (S.paused && !was) S.paused = false; return; }
    was = S.paused; S.paused = true; view = null; drawn = 0; head.textContent = S.place.name.split(",")[0]; place(); if (focus) $("mapClose").focus();
  }
  mini.onclick = e => { show(true, !e.detail); if (e.detail) mini.blur(); }; $("mapClose").onclick = () => show(false);
  big.querySelector("footer button").onclick = () => { show(false); again(); };
  { const [more, less, centre] = box.querySelectorAll("button"); more.onclick = () => zoom(1.6); less.onclick = () => zoom(1 / 1.6); centre.onclick = () => { view = null; drawn = 0; }; }
  big.addEventListener("click", e => { if (e.detail) e.target.closest("button")?.blur(); });
  // one finger or the mouse moves the map, two fingers or the wheel zoom it
  const down = new Map(), spot = e => { const r = sheet.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  sheet.addEventListener("pointerdown", e => { down.set(e.pointerId, spot(e)); sheet.setPointerCapture(e.pointerId); });
  sheet.addEventListener("pointermove", e => {
    const a = down.get(e.pointerId); if (!a) return; const b = spot(e), other = [...down].find(([id]) => id !== e.pointerId)?.[1]; down.set(e.pointerId, b);
    if (other) zoom(Math.hypot(b[0] - other[0], b[1] - other[1]) / Math.max(1, Math.hypot(a[0] - other[0], a[1] - other[1])), (b[0] + other[0]) / 2, (b[1] + other[1]) / 2);
    const v = view ?? fit(), part = other ? 0.5 : 1; view = keep({ ...v, N: v.N + part * (b[1] - a[1]) / v.k, E: v.E - part * (b[0] - a[0]) / v.k }); drawn = 0;
  });
  for (const ev of ["pointerup", "pointercancel"]) sheet.addEventListener(ev, e => down.delete(e.pointerId));
  box.addEventListener("wheel", e => { e.preventDefault(); zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaMode ? e.deltaY * 30 : e.deltaY)) * 0.003), ...spot(e)); }, { passive: false });
  sheet.addEventListener("dblclick", e => zoom(2, ...spot(e)));

  // ---------------------------------------------------------------- places on the screen
  const state = () => `${document.body.className} ${$("panel").className}`;
  function place() {
    dpr = hud.dpr || 1; const W = innerWidth, H = innerHeight, r = id => $(id).getBoundingClientRect(), keys = r("keys"), acts = r("acts"), touch = document.body.classList.contains("touch"), dials = r("dials"), deck = r("board"), board = dials.height ? dials.top : deck.top + 10, panel = r("panel"), end = panel.width && panel.left < W - 9 && !touch ? panel.left : W;      // end: where the open settings begin
    look = state(); hud.part = null;
    if (phone.on) { size = Math.min(104, Math.max(60, H - 244), Math.round(Math.min(W, H) * 0.27)); mini.classList.remove("none"); const c = r("attrib"); mini.style.cssText = !menu.on && c.width && c.right > W - size - 20 ? `top: ${Math.round(c.bottom + 8)}px` : ""; }      // below the map credit while that is there
    else {      // under the keys on the left, down to the dials, or to the edge of the window where the dials leave that corner free
      const x = Math.max(12, keys.width ? keys.left : 0), y = (keys.width ? keys.bottom : 38) + 10, beside = touch ? 0 : (dials.width ? dials.left : deck.left + deck.width / 2 - 430) - x, room = f => Math.floor(Math.min(f - y - 56, 230));
      const over = room(board), low = beside > 156 ? Math.min(beside - 8, room(H - 12)) : 0; size = Math.max(over, low); const wide = low > over ? beside : Math.max(size, Math.min(keys.width, 240)), fits = size >= 96, gap = acts.left - keys.right, right = !fits && keys.width && gap > 420;      // a low window: to the right of the keys instead
      if (!fits) size = Math.max(96, Math.min(140, Math.round(gap * 0.24))); mini.classList.toggle("none", !fits && !right);
      mini.style.left = `${Math.round(right ? keys.right + 12 + Math.max(0, 152 - size) / 2 : x + (wide - size) / 2)}px`; mini.style.top = `${Math.round(right ? keys.top : y)}px`; if (right) hud.part = [keys.right + 176, acts.left - 12];
    }
    mini.style.setProperty("--d", `${size}px`); const px = Math.round(size * dpr); if (face.width !== px) face.width = face.height = px;
    // the messages keep to what is left of the picture beside the small map
    const m = mini.getBoundingClientRect(); disc = phone.on && m.width ? m : null; if (m.width && (phone.on || !keys.width)) { const left = m.left < W / 2, gap = left ? m.right + 12 : W - m.left + 8; hud.part = W > 1.4 * H || W > 1000 ? [gap, W - gap] : left ? [gap, W - 12] : [8, W - gap]; }
    else if (end < W && keys.width && !hud.part) hud.part = [keys.right + 12, end - 12];
    // on an upright tablet the desk's guide line moves into the space beside the small map
    const beside = !phone.on && m.width && m.top < 110 && m.left < W / 2 && W - 2 * m.right < 560, desk = document.body.style;
    desk.setProperty("--guide-x", beside ? `${Math.round((m.right + W) / 2)}px` : ""); desk.setProperty("--guide-w", beside ? `${Math.round(W - m.right - 24)}px` : "");
    if (!open) return;
    if (touch) big.style.cssText = "";
    else {      // between the keys and above the dials, so that the instruments stay in sight
      const a = (keys.width || mini.offsetWidth && !mini.classList.contains("none") ? Math.max(keys.right, mini.getBoundingClientRect().right) : 0) + 12, b = W - Math.min(end, acts.width ? acts.left : W) + 12, w = Math.min(1100, W - a - b), h = Math.min(860, (board > H * 0.55 ? board : H) - 12 - 34);
      Object.assign(big.style, w < 420 || h < 320 ? { left: "12px", top: "34px", width: `${W - 24}px`, height: `${H - 46}px` } : { left: `${Math.round(a + (W - a - b - w) / 2)}px`, top: "34px", width: `${Math.round(w)}px`, height: `${Math.round(h)}px` });
    }
    drawn = 0;
  }

  // ---------------------------------------------------------------- the flag over the runway, in the view itself
  const v3 = new Vector3(); let disc = null, solid = [];      // disc: where the small map lies on a phone; solid: the controls that lie on the view there, from the top
  let spot2 = null;                                                                                                    // where the label stood in the last picture, so that it does not jump between two places
  /** In the pilot's view the flag lies behind the cabin: the label only on glass, the line down to the edge of the panel at most. Returns [left, low, foot] or null. */
  function onGlass(x, y, w, h, up) {
    const at = (u, v) => windows.clear(u / hud.ow * 2 - 1, 1 - v / hud.oh * 2, camera), deep = hud.oh * 0.045; let foot = y; while (foot > y - deep && !at(x, foot)) foot -= 3; if (!at(x, foot)) return null;
    const free = (l, b) => { if (l < 6 || l + w > hud.ow - 6 || b - h < 6) return false; for (let i = 0; i <= 14; i++) for (const q of [b + 5, b - h / 2, b - h - 3]) if (!at(l - 4 + (w + 8) * i / 14, q)) return false; return true; };
    const tries = []; for (const more of [0, 14, 28, 44, 62]) for (const side of [0.5, 0.25, 0.75, 0.04, 0.96]) tries.push([side, more]); if (spot2) tries.unshift(spot2);
    for (const t of tries) { const l = x - w * t[0], b = foot - up - t[1]; if (free(l, b)) { spot2 = t; return [l, b, foot]; } } spot2 = null; return null;
  }
  hud.under = g => {
    if (!to || menu.on || !S.showHud || S.crashed || open) return; const s = S.strip, m = s.point(s.L / 2, 0), near = Math.min(1, (to.away / NM - 1) / 0.4); if (near <= 0) return;
    v3.set(m.E, s.elev(s.L / 2) - curvatureDrop(m.N, m.E) + 4, -m.N).project(camera); if (v3.z > 1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1) return;
    const x = (v3.x + 1) / 2 * hud.ow, y = (1 - v3.y) / 2 * hud.oh, up = phone.on ? 34 : 46, t = to.name, d = miles(to.away), px = phone.on ? 12 : 14;
    g.save(); g.globalAlpha = near; g.textBaseline = "middle"; g.textAlign = "left"; g.font = font(px, true); const a = g.measureText(t).width; g.font = font(px); const b = g.measureText(d).width, full = a + b + px * 2.2, h = px * 1.8, q = hud.said, beside = disc && y - up > disc.top - 6 && y - up - h < disc.bottom + 6, most = beside ? disc.left - 6 : hud.ow - 6, l = Math.max(6, Math.min(most - full, x - full / 2)); let w = full, short = false;      // l: the label's left edge, always on the screen and beside the small map
    if (beside && x > disc.left - 8) { g.restore(); return; }                                                         // behind the small map, which names the runway itself
    let low = y - up, left = l;                                                                                       // low: the label's lower edge
    const hits = b => left + w > b.left - 6 && left < b.right + 6 && low > b.top - 6 && low - h < b.bottom + 6;
    for (const b of solid) if (hits(b)) {                                                                             // clear of a control: below it if the runway stays free, or else beside it
      if (b.bottom + 7 + h < y - 4) low = b.bottom + 7 + h;
      else if (x > b.right + 12 && b.right + 7 + w < most) left = b.right + 7;
      else if (x < b.left - 12 && b.left - 7 - w > 6) left = b.left - 7 - w;
    }
    let foot = y; if (windows.on) { let p = onGlass(x, y, w, h, up); if (!p) { short = true; p = onGlass(x, y, w = b + px * 1.4, h, up); } if (!p) { g.restore(); return; } [left, low, foot] = p; }      // between two window posts there may be room for the distance only
    if (solid.some(hits) || low !== y - up && disc && hits(disc)) { g.restore(); return; }
    if (q && left + w > q[0] && left < q[2] && low < q[3] + 12 + h && y > q[1]) { g.restore(); return; }                  // never half behind a message
    g.strokeStyle = "#141c1199"; g.lineWidth = 4; g.beginPath(); g.moveTo(x, foot); g.lineTo(x, low); g.stroke(); g.strokeStyle = WAY; g.lineWidth = 2; g.stroke();
    g.fillStyle = "#141c11d0"; g.beginPath(); g.roundRect(left, low - h, w, h, 6); g.fill(); g.fillStyle = WAY; g.fillRect(left + 5, low - 2, w - 10, 2);
    g.fillStyle = INK; if (!short) { g.font = font(px, true); g.fillText(t, left + px * 0.7, low - h / 2 + 1); } g.font = font(px); g.fillText(d, left + (short ? px * 0.7 : px * 1.3 + a), low - h / 2 + 1); g.restore();
  };

  // The photographed ground under that map is drawn north up, larger than the display, and only turned and moved after that. A new
  // piece is drawn when the aircraft nears its edge, in strips, one each time, so that no picture has to wait for it.
  const STRIPS = 8; let sheetNow = null, sheetNext = null;
  function under(g, k, size) {
    const fits = s => s?.of && s.k === k && s.size === size && s.of.every((img, i) => img === layers[i].img) && Math.hypot(to.N - s.N, to.E - s.E) * k < 130;
    if (!fits(sheetNow)) {
      if (!fits(sheetNext)) { const c = sheetNext?.c ?? document.createElement("canvas"); c.width = c.height = size; sheetNext = { c, g: c.getContext("2d", { willReadFrequently: true }), of: layers.map(l => l.img), N: to.N, E: to.E, k, size, done: 0 }; sheetNext.g.imageSmoothingQuality = "medium"; }
      const n = sheetNext, h = Math.ceil(size / STRIPS); do { const y = n.done * h; n.g.save(); n.g.translate(0, y); n.g.beginPath(); n.g.rect(0, 0, size, h); n.g.clip(); n.g.fillStyle = "#0e140c"; n.g.fillRect(0, 0, size, h); ground(n.g, size / 2, size / 2 - y, n.N, n.E, k, size, h); n.g.restore(); } while (++n.done < STRIPS && !sheetNow);
      if (n.done >= STRIPS) [sheetNow, sheetNext] = [n, sheetNow && { c: sheetNow.c }];
    }
    if (!sheetNow) return; const s = sheetNow, z = k / s.k, w = s.size * z; g.drawImage(s.c, (s.E - to.E) * k - w / 2, (to.N - s.N) * k - w / 2, w, w);
  }
  /** The moving map on a display in the cabin: the way the aircraft points is up. Drawn into the box x, y, w, h. */
  function paint(g, x, y, w, h) {
    g.fillStyle = "#0e140c"; g.fillRect(x, y, w, h); if (!to || !land) return; const far = Math.max(range || RANGES[0], RANGES[0]), k = h * 0.62 / far, D2 = 2 * Math.hypot(w / 2, h * 0.68), c = Math.cos(to.psi), s = Math.sin(to.psi), P = (n, e) => { const u = (e - to.E) * k, v = (n - to.N) * k; return [u * c - v * s, -(u * s + v * c)]; };
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x + w / 2, y + h * 0.68); g.save(); g.rotate(-to.psi); under(g, k, Math.ceil(D2) + 320); g.restore(); g.textAlign = "center"; g.textBaseline = "middle";
    const ring = h * 0.42, cut = d => (d / NM).toFixed(d < 10 * NM ? 1 : 0); g.strokeStyle = "#ffffffa0"; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, ring, 0, TAU); g.stroke();
    for (let a = 0; a < 360; a += 30) { const t = a * D - to.psi, X = Math.sin(t), Y = -Math.cos(t); stroke(g, [[X * ring, Y * ring], [X * (ring - 12), Y * (ring - 12)]], "#fff", 2.5); say(g, a % 90 ? String(a / 10) : "NESW"[a / 90], X * (ring + 18), Y * (ring + 18), 26, a % 90 ? INK : AMBER, true); }
    if (track.length > 1) stroke(g, [...track.slice(-260).map(t => P(...t)), [0, 0]], AMBER, 3); if (!to.on) stroke(g, [[0, 0], P(to.aim.N, to.aim.E)], WAY, 4, [14, 9], 2); runway(g, P, k, 26); fixes(g, P); aircraft(g, 0, 0, 0, 30); g.restore();
    g.save(); g.textBaseline = "middle"; const tag = (t, X, Y, wide, color) => { g.fillStyle = "#0a0f14d8"; g.beginPath(); g.roundRect(X, Y, wide, 40, 7); g.fill(); g.textAlign = "center"; g.fillStyle = color; g.font = font(27, true); g.fillText(t, X + wide / 2, Y + 21); };
    tag(to.on ? "ON THE RUNWAY" : `${to.name.toUpperCase()}   ${miles(to.away).toUpperCase()}   ${three(to.course)}`, x + 12, y + 12, to.on ? 230 : 350, to.on ? INK : WAY); tag(`${cut(ring / k)} NM`, x + w - 112, y + h - 52, 100, INK); g.restore();
  }

  return {
    paint,
    get open() { return open; }, get range() { return range; }, get view() { return view ?? fit(); }, where, place, toggle() { show(!open); }, close() { show(false); },
    /** A new start: the way flown begins again. */
    restart() { track = []; told = 0; step = 0; range = 0; if (open) show(false); },
    /** Once per frame. */
    update() {
      if (look !== state()) place(); copies(); if (menu.on || S.crashed) { if (open) show(false); if (menu.on) { to = null; return; } }
      to = where(); const last = track.at(-1), far = last ? Math.hypot(to.N - last[0], to.E - last[1]) : 0, now = performance.now(), go = to.course - to.psi, off = wrap(go) / D;
      if (far > 2000) track = []; if (!last || far > 60) { track.push([to.N, to.E]); if (track.length > 3000) track = track.filter((t, i) => i % 2 === 0 || i > 1500); }
      const out = Math.max(Math.abs(to.N), Math.abs(to.E)); if (out < 45000) told = 0;
      if (!S.paused && (told < 2 ? out > EDGE[told] : now - warned > 45000 && Math.abs(off) > 90)) { warned = now; told = out > EDGE[1] ? 2 : 1; flash(told === 1 ? "The scenery ends ahead" : "There is no more scenery here", `Turn ${off < 0 ? "left" : "right"} to ${three(to.course)}: ${to.name.toLowerCase()} is ${miles(to.away)} away`, 9, "#a35200"); }
      if (now - turned > 28 && mini.offsetWidth && !mini.classList.contains("none")) { round(range && turned ? Math.min(0.2, (now - turned) / 1000) : 0); turned = now; }
      if (open && (!drawn || !S.paused && now - drawn > 60)) { large(); drawn = now; }
      if (now - tick < 150) return; tick = now; if (phone.on) { const [m, ...b] = [mini, ...["pBar", "fd-open", "tThrottle", "tStick", "pActs"].map($)].map(e => e?.getBoundingClientRect()); disc = m.width ? m : null; solid = b.filter(r => r?.width); } else solid = []; const put = (e, t) => { if (e.textContent !== t) e.textContent = t; }, [b, i] = mini.querySelectorAll("b, i"), min = to.away / Math.max(1, to.v) / 60;
      put(b, to.on ? "On the runway" : to.name); put(i, to.on ? "" : phone.on ? miles(to.away) : `${miles(to.away)}, heading ${three(to.course)}`); mini.setAttribute("aria-label", `Map. ${b.textContent} ${i.textContent}. Open the large map`);
      if (!open) return;
      put(line, to.on ? `You are on ${to.name.toLowerCase()}.` : `${to.name} is ${miles(to.away)} away. ${Math.abs(off) < 8 ? "Keep" : `Turn ${off < 0 ? "left" : "right"} to`} heading ${three(to.course)}${to.v > 15 && !S.contacts.length ? `, about ${Math.max(1, Math.round(min))} ${min < 1.5 ? "minute" : "minutes"} at this speed` : ""}.`);
      put(foot, !S.paused ? "The flight goes on." : hud.touch ? "The flight waits while the map is open." : "The flight waits. P flies on with the map open.");
    },
  };
}

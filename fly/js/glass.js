// The two large displays of the cabin that Wingwright designs and the Navion have (cockpit.js): flight data in front of the
// pilot, engine and moving map beside it. Every value shown is one the simulator works out. Sizes are in canvas pixels.
export const GLASS = [840, 600];
const D = Math.PI / 180, KT = 0.514444, FT = 0.3048, [W, H] = GLASS;
const C = { back: "#05080b", line: "#f4f7f9", dim: "#8f9ba6", green: "#3fe67a", cyan: "#4fd8ff", pink: "#ff7af5", amber: "#ffb52e", red: "#ff4433", yellow: "#ffd83a", box: "#0a0f14" };
const wrap = d => ((d % 360) + 360) % 360, off = (a, b) => ((a - b + 540) % 360 + 360) % 360 - 180, pad = (v, n) => String(Math.round(v)).padStart(n, "0"), lim = (v, a, b) => Math.max(a, Math.min(b, v));
const text = (g, t, x, y, px, color = C.line, align = "center", w = 600) => { g.font = `semi-condensed ${w} ${px}px Saira, "Segoe UI", sans-serif`; g.fillStyle = color; g.textAlign = align; g.textBaseline = "middle"; g.fillText(t, x, y + px * 0.05); };
const line = (g, pts, color, w = 3) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
const fill = (g, pts, color) => { g.fillStyle = color; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };

/** A moving scale. side 1: its marks are on the right edge. */
function tape(g, x, y, w, h, v, step, every, per, side, name) {
  g.save(); g.fillStyle = "#0b1218a6"; g.fillRect(x, y, w, h); g.beginPath(); g.rect(x, y, w, h); g.clip(); const c = y + h / 2, n = Math.ceil(h / 2 / per / step) + 1, mid = Math.round(v / step), e = side > 0 ? x + w : x;
  for (let i = mid - n; i <= mid + n; i++) { const Y = c + (v - i * step) * per; if (i < 0) continue; const big = i % every === 0; line(g, [[e, Y], [e - side * (big ? 18 : 10), Y]], C.line, big ? 3 : 2); if (big) text(g, name(i * step), e - side * 24, Y, 27, C.line, side > 0 ? "right" : "left"); }
  g.restore();
}
/** The value now, in a box with a tip towards the scale. */
function readout(g, x, y, w, h, side, t, px, color = C.line) {
  const a = side > 0 ? x : x + w, b = side > 0 ? x + w : x; g.lineJoin = "round"; g.beginPath(); g.moveTo(a, y - h / 2); g.lineTo(b, y - h / 2); g.lineTo(b, y - 9); g.lineTo(b + side * 12, y); g.lineTo(b, y + 9); g.lineTo(b, y + h / 2); g.lineTo(a, y + h / 2); g.closePath(); g.fillStyle = C.box; g.fill(); g.strokeStyle = C.line; g.lineWidth = 2.5; g.stroke();
  text(g, t, x + w / 2, y, px, color, "center", 700);
}

export function flightDisplay(g, s) {
  const roll = s.phi / D, pitch = s.theta / D, hdg = wrap(s.psi / D), ias = s.Veas / KT, alt = s.hMSL / FT, vs = s.vs / FT * 60, cx = 420, cy = 232, k = 8.4;
  g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
  // the horizon fills the whole display
  g.save(); g.translate(cx, cy); g.rotate(-s.phi); const o = lim(pitch, -60, 60) * k, sky = g.createLinearGradient(0, o - 420, 0, o), ground = g.createLinearGradient(0, o, 0, o + 420);
  sky.addColorStop(0, "#0b4fa3"); sky.addColorStop(1, "#4fa3e3"); ground.addColorStop(0, "#8a5f34"); ground.addColorStop(1, "#4b3119"); g.fillStyle = sky; g.fillRect(-1100, o - 1400, 2200, 1400); g.fillStyle = ground; g.fillRect(-1100, o, 2200, 1400); line(g, [[-1100, o], [1100, o]], C.line, 3);
  g.beginPath(); g.rect(-150, -118, 300, 250); g.clip();
  for (let p = -60; p <= 60; p += 5) { const y = o - p * k; if (!p || Math.abs(y) > 190) continue; const q = p % 10 ? 26 : 58; line(g, [[-q, y], [q, y]], C.line, 2.5); if (p % 10 === 0) for (const d of [-1, 1]) text(g, Math.abs(p), d * 82, y, 23); }
  g.restore();
  // bank scale
  const R = 168; g.save(); g.translate(cx, cy); for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const a = (b - 90) * D, L = b % 30 ? 10 : 19; line(g, [[Math.cos(a) * R, Math.sin(a) * R], [Math.cos(a) * (R + L), Math.sin(a) * (R + L)]], C.line, 3); }
  g.rotate(-lim(roll, -70, 70) * D); fill(g, [[0, -R + 2], [-12, -R + 23], [12, -R + 23]], C.yellow); const ball = lim(-(s.slip || 0) * 130, -34, 34); fill(g, [[ball - 13, -R + 27], [ball + 13, -R + 27], [ball + 15, -R + 35], [ball - 15, -R + 35]], C.line); g.restore();
  if (s.fd) { const x = cx + lim((s.fd.phi / D - roll) * 3, -80, 80), y = cy - lim((s.fd.theta / D - pitch) * k, -90, 90); line(g, [[x, cy - 72], [x, cy + 72]], C.pink, 5); line(g, [[cx - 84, y], [cx + 84, y]], C.pink, 5); }
  if (Number.isFinite(s.fpa)) { const a = -s.phi, y = lim((pitch - s.fpa / D) * k, -110, 120), x = cx - y * Math.sin(a), Y = cy + y * Math.cos(a); g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath(); g.arc(x, Y, 9, 0, 7); g.moveTo(x - 26, Y); g.lineTo(x - 9, Y); g.moveTo(x + 9, Y); g.lineTo(x + 26, Y); g.moveTo(x, Y - 9); g.lineTo(x, Y - 20); g.stroke(); }
  for (const d of [-1, 1]) for (const [c, w] of [["#111", 13], [C.yellow, 7]]) line(g, [[cx + d * 132, cy], [cx + d * 62, cy], [cx + d * 62, cy + 18]], c, w); g.fillStyle = C.yellow; g.fillRect(cx - 6, cy - 6, 12, 12);

  // speed, with the stall and the never-exceed speed as red bands
  const [ty, th, tc] = [62, 340, 232]; tape(g, 44, ty, 104, th, ias, 5, 2, 4.2, 1, q => q);
  const [stall, never] = [s.speedBugs?.[0]?.[0], s.speedBugs?.[1]?.[1] === "#ff4b3a" ? s.speedBugs[1][0] : null], Y = v => tc + (ias - v) * 4.2; g.save(); g.beginPath(); g.rect(148, ty, 12, th); g.clip(); if (stall) { g.fillStyle = C.red; g.fillRect(148, Y(stall), 10, 2000); g.fillStyle = C.amber; g.fillRect(148, Y(stall * 1.15), 10, stall * 0.15 * 4.2); } if (never) { g.fillStyle = C.red; g.fillRect(148, Y(never) - 2000, 10, 2000); } g.restore();
  readout(g, 26, tc, 112, 58, 1, Math.round(ias), 44, never && ias > never ? C.red : stall && ias < stall * 1.05 && ias > 15 ? C.amber : C.line); if (s.selSpd) { g.fillStyle = C.box; g.fillRect(44, ty - 34, 104, 34); text(g, Math.round(s.selSpd), 96, ty - 17, 29, C.pink); } text(g, "KT", 96, ty + th + 18, 21, C.line);
  // height and climb
  tape(g, 672, ty, 112, th, alt, 20, 5, 0.62, -1, q => q); if (s.selAlt) { g.fillStyle = C.box; g.fillRect(672, ty - 34, 112, 34); text(g, Math.round(s.selAlt), 728, ty - 17, 29, C.pink); }
  readout(g, 684, tc, 132, 58, -1, Math.round(alt / 10) * 10, 40); text(g, "FT", 728, ty + th + 18, 21, C.line);
  g.fillStyle = "#0b1218a6"; g.fillRect(800, ty + 30, 30, th - 60); const vy = tc - lim(vs, -2000, 2000) * 0.066; for (const q of [-2, -1, 1, 2]) line(g, [[800, tc - q * 66], [812, tc - q * 66]], C.line, 2); if (Math.abs(vs) > 40) { g.fillStyle = C.green; g.fillRect(817, Math.min(vy, tc), 9, Math.abs(vy - tc)); } if (Math.abs(vs) >= 100) text(g, `${vs > 0 ? "+" : "−"}${Math.abs(Math.round(vs / 50) * 50)}`, 832, vs > 0 ? ty + 14 : ty + th - 14, 22, C.green, "right");

  // way to the runway: the diamonds show where it lies
  const near = s.dme < 25 && Math.abs(off(s.course / D, hdg)) < 90; if (near) {
    for (const i of [-2, -1, 1, 2]) { g.strokeStyle = C.line; g.lineWidth = 2.5; g.beginPath(); g.arc(652, tc + i * 46, 5, 0, 7); g.stroke(); } line(g, [[641, tc], [663, tc]], C.line, 3); const y = tc - lim(s.gs, -1, 1) * 92; fill(g, [[640, y], [652, y - 13], [664, y], [652, y + 13]], C.pink);
  }
  // compass
  const hx = 420, hy = 494, r = 92; g.fillStyle = "#070c11c9"; g.beginPath(); g.arc(hx, hy, r + 9, 0, 7); g.fill(); g.save(); g.translate(hx, hy);
  for (let q = 0; q < 360; q += 10) { const a = (q - hdg - 90) * D, L = q % 30 ? 8 : 14; line(g, [[Math.cos(a) * r, Math.sin(a) * r], [Math.cos(a) * (r - L), Math.sin(a) * (r - L)]], C.line, 2); if (q % 30 === 0) { g.save(); g.rotate((q - hdg) * D); text(g, q % 90 ? q / 10 : "NESW"[q / 90], 0, -r + 28, 23, q % 90 ? C.line : C.yellow); g.restore(); } }
  if (Number.isFinite(s.hdgBug)) { g.save(); g.rotate(s.hdgBug - s.psi); fill(g, [[-11, -r - 6], [11, -r - 6], [11, -r + 4], [0, -r + 12], [-11, -r + 4]], C.pink); g.restore(); }
  g.save(); g.rotate(s.course - s.psi); line(g, [[0, r - 40], [0, 34]], C.pink, 4); line(g, [[0, -34], [0, -r + 44]], C.pink, 4); if (near) { const x = lim(s.cdi, -1, 1) * 40; line(g, [[x, -30], [x, 30]], C.pink, 5); } g.restore();
  line(g, [[0, -13], [0, 15]], C.line, 4); line(g, [[-13, -2], [13, -2]], C.line, 4); g.restore(); g.fillStyle = C.box; g.fillRect(hx - 40, hy - r - 32, 80, 34); g.strokeStyle = C.line; g.lineWidth = 2; g.strokeRect(hx - 40, hy - r - 32, 80, 34); text(g, `${pad(hdg % 360, 3) === "360" ? "000" : pad(hdg, 3)}°`, hx + 3, hy - r - 15, 28);

  // corners: distance and height above the ground, speed over the ground and wind-free figures
  const cell = (x, y, name, value, color = C.line) => { text(g, name, x, y, 21, C.line, "left"); text(g, value, x + 214, y, 29, color, "right"); };
  for (const x of [26, 576]) { g.fillStyle = "#070c11c9"; g.beginPath(); g.roundRect(x, 446, 238, 128, 10); g.fill(); }
  cell(38, 472, "RUNWAY", `${pad(wrap(s.course / D), 3)}°`, C.pink); cell(38, 510, "DISTANCE", s.dme < 100 ? `${s.dme.toFixed(1)} NM` : "--", C.pink); cell(38, 548, "RADIO ALT", s.agl / FT < 2500 ? `${Math.max(0, Math.round(s.agl / FT / (s.agl > 30 ? 10 : 1)) * (s.agl > 30 ? 10 : 1))} FT` : "--", s.agl < 60 ? C.amber : C.line);
  cell(588, 472, "TAS", `${Math.round(s.V / KT)} KT`); cell(588, 510, "AOA", Number.isFinite(s.alpha) ? `${(s.alpha / D).toFixed(0).replace("-", "−").replace(/^−0$/, "0")}°` : "--"); cell(588, 548, "LOAD", `${s.nz.toFixed(1).replace("-", "−")} G`);
  // what the autopilot does
  if (s.fma) { g.fillStyle = "#070c11d9"; g.fillRect(166, 0, 484, 40); s.fma.modes.forEach((m, i) => text(g, m, 230 + i * 132, 20, 25, C.green)); text(g, s.fma.ap ? "AP" : "FD", 616, 20, 27); }
  g.restore();
}

/** paint: draws the moving map into a box (map.js). */
export function engineDisplay(g, s, more, paint) {
  g.fillStyle = C.back; g.fillRect(0, 0, W, H); const M = 262;
  paint(g, M, 0, W - M, H); line(g, [[M, 0], [M, H]], "#39434d", 3);
  // power
  const cx = 131, cy = 118, r = 88, at = f => (150 + 240 * f) * D, p = lim(s.power, 0, 1); g.lineWidth = 13; g.strokeStyle = "#26303a"; g.beginPath(); g.arc(cx, cy, r, at(0), at(1)); g.stroke(); g.strokeStyle = C.green; g.beginPath(); g.arc(cx, cy, r, at(0), at(Math.max(0.004, p))); g.stroke();
  { const a = at(lim(s.throttle, 0, 1)), q = (d, w) => [cx + Math.cos(a + w) * d, cy + Math.sin(a + w) * d]; fill(g, [q(r - 9, 0), q(r + 15, 0.09), q(r + 15, -0.09)], C.cyan); }      // where the lever stands
  text(g, more.running ? `${Math.round(p * 100)}` : "OFF", cx, cy + 2, 56, more.running ? C.line : C.amber, "center", 700); text(g, "POWER %", cx, cy + 46, 21, C.dim);
  const row = (i, name, value, color = C.line) => { const y = 222 + i * 42; text(g, name, 16, y, 22, C.dim, "left"); text(g, value, M - 16, y, 30, color, "right"); };
  row(0, "RPM", Math.round(more.rpm / 10) * 10); row(1, "FLAPS", s.flap < 0.02 ? "UP" : `${Math.round(s.flap * 100)} %`, s.flap < 0.02 ? C.line : C.cyan); row(2, "TRIM", `${(s.trim / D).toFixed(1).replace("-", "−").replace("−0.0", "0.0")}°`);
  row(3, "GEAR", more.fixed ? "FIXED" : s.gearUp ? "UP" : "DOWN", more.fixed || s.gearUp ? C.line : C.green); row(4, "BRAKES", s.park ? "PARKED" : s.brake > 0.05 ? "ON" : "OFF", s.park || s.brake > 0.05 ? C.amber : C.line); if (more.fuel !== null) row(5, "FUEL KG", more.fuel.toFixed(0), more.low ? C.amber : C.line);
  // the control surfaces
  const y0 = 512; line(g, [[16, y0 - 44], [M - 16, y0 - 44]], "#39434d", 2); const bar = (x, y, v, name, flat) => { const L = 34, q = lim(v, -1, 1) * L; line(g, flat ? [[x - L, y], [x + L, y]] : [[x, y - L], [x, y + L]], C.dim, 3); fill(g, flat ? [[x + q, y - 3], [x + q - 10, y - 18], [x + q + 10, y - 18]] : [[x + 3, y + q], [x + 18, y + q - 10], [x + 18, y + q + 10]], C.green); text(g, name, x + (flat ? 0 : 6), y0 + 58, 20, C.dim); };
  bar(40, y0 + 6, -s.stick[0], "L AIL"); bar(104, y0 + 6, -s.stick[1], "ELEV"); bar(222, y0 + 6, s.stick[0], "R AIL"); bar(164, y0 + 20, s.pedal || 0, "RUD", true);
}

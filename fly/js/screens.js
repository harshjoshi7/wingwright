// The glass displays of the ready aircraft: attitude and navigation displays, engine and system pages, and a head-up display that
// lies on the real horizon. Each is drawn on a picture that the cockpit model then carries. Every value shown is one the simulator works out.
import * as THREE from "three";

const D2R = Math.PI / 180, wrap = d => ((d % 360) + 360) % 360, off = (a, b) => ((a - b + 540) % 360) - 180, pad = (v, n) => String(Math.round(v)).padStart(n, "0");
const C = { sky: "#1f8fd8", ground: "#8a5a26", white: "#f2f5f7", green: "#33e36b", cyan: "#39d5ff", yellow: "#ffe14a", amber: "#ffab2e", grey: "#4b545e", dark: "#20262d", pink: "#e06cff" };
const font = (g, px, w = 600) => { g.font = `semi-condensed ${w} ${px}px Saira, system-ui, sans-serif`; };
const text = (g, t, x, y, px, color = C.white, align = "center") => { font(g, px); g.fillStyle = color; g.textAlign = align; g.textBaseline = "middle"; g.fillText(t, x, y); };
const line = (g, pts, color, w = 3) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
const shape = (g, pts, fill) => { g.fillStyle = fill; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };

/** Horizon, pitch ladder, bank scale and flight director in the box x, y, w, h; k: pixels per degree. */
function attitude(g, s, x, y, w, h, k, small) {
  const cx = x + w / 2, cy = y + h / 2; g.save(); g.beginPath(); g.roundRect(x, y, w, h, small ? 6 : 34); g.clip(); g.translate(cx, cy); g.rotate(-s.roll * D2R); g.translate(0, s.pitch * k);
  g.fillStyle = C.sky; g.fillRect(-900, -1800, 1800, 1800); g.fillStyle = C.ground; g.fillRect(-900, 0, 1800, 1800); line(g, [[-900, 0], [900, 0]], C.white, 3);
  for (let p = -40; p <= 40; p += small ? 10 : 5) if (p && Math.abs(p - s.pitch) < h / k / 2 - 3) { const q = p % 10 ? 22 : 46; line(g, [[-q, -p * k], [q, -p * k]], C.white, 2); if (p % 10 === 0 && !small) { text(g, Math.abs(p), -q - 20, -p * k, 18); text(g, Math.abs(p), q + 20, -p * k, 18); } }
  g.restore(); g.save(); g.translate(cx, cy); const R = h / 2 - (small ? 6 : 16);
  for (const b of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) { const a = (b - 90) * D2R; line(g, [[Math.cos(a) * R, Math.sin(a) * R], [Math.cos(a) * (R - (b % 30 ? 8 : 13)), Math.sin(a) * (R - (b % 30 ? 8 : 13))]], C.white, 2); }
  g.rotate(-Math.max(-60, Math.min(60, s.roll)) * D2R); shape(g, [[0, -R + 14], [-9, -R + 30], [9, -R + 30]], C.yellow); g.restore();
  if (s.fd && !small) { const dx = Math.max(-60, Math.min(60, (s.fd.phi / D2R - s.roll) * 2.4)), dy = Math.max(-70, Math.min(70, (s.pitch - s.fd.theta / D2R) * k)); line(g, [[cx + dx, cy - 62], [cx + dx, cy + 62]], C.green, 4); line(g, [[cx - 62, cy + dy], [cx + 62, cy + dy]], C.green, 4); }
  const q = small ? 0.55 : 1; for (const d of [-1, 1]) { line(g, [[cx + d * 100 * q, cy], [cx + d * 46 * q, cy], [cx + d * 46 * q, cy + 16 * q]], "#000", 11 * q); line(g, [[cx + d * 100 * q, cy], [cx + d * 46 * q, cy], [cx + d * 46 * q, cy + 16 * q]], C.yellow, 5 * q); } g.fillStyle = C.yellow; g.fillRect(cx - 5, cy - 5, 10, 10);
}
/** A moving scale beside the horizon. side: 1 with its marks on the right. */
function tape(g, x, y, w, h, v, step, every, per, side, name, top = Infinity) {
  g.save(); g.fillStyle = C.grey; g.fillRect(x, y, w, h); g.beginPath(); g.rect(x, y, w, h); g.clip(); const c = y + h / 2, n = Math.ceil(h / 2 / per / step);
  for (let i = -n; i <= n; i++) { const q = (Math.round(v / step) + i) * step, Y = c + (v - q) * per; if (q < 0) continue; line(g, side > 0 ? [[x + w, Y], [x + w - 11, Y]] : [[x, Y], [x + 11, Y]], C.white, 2); if (Math.round(q / step) % every === 0) text(g, name(q), side > 0 ? x + w - 16 : x + 16, Y, 21, C.white, side > 0 ? "right" : "left"); }
  if (top < Infinity) { const Y = c + (v - top) * per; g.fillStyle = "#ff3b2e"; if (Y > y) for (let q = y; q < Y; q += 14) g.fillRect(side > 0 ? x + w - 8 : x, q, 8, 8); } g.restore();
}
const clear = g => { g.fillStyle = "#04070a"; g.fillRect(0, 0, 512, 512); };

const DRAW = {
  pfd(g, s) {
    clear(g); const fma = s.fma; if (fma) { fma.modes.slice(0, 3).forEach((m, i) => text(g, m, 80 + i * 150, 24, 21, C.green)); } text(g, s.apOn ? "AP1" : fma ? "1FD" : "", 480, 24, 20);
    attitude(g, s, 98, 74, 288, 330, 9.6);
    tape(g, 14, 74, 66, 330, s.ias, 10, 2, 3.4, 1, q => pad(q, 3), s.vmax); line(g, [[8, 239], [92, 239]], C.yellow, 4); if (s.selSpd) text(g, pad(s.selSpd, 3), 46, 58, 22, C.cyan); else text(g, s.mach > 0.5 ? s.mach.toFixed(3).slice(1) : "", 46, 426, 24, C.green);
    tape(g, 404, 74, 58, 330, s.alt, 100, 5, 0.33, -1, q => pad(q / 100, 3)); g.fillStyle = "#04070a"; g.fillRect(402, 218, 86, 42); g.strokeStyle = C.yellow; g.lineWidth = 3; g.strokeRect(402, 218, 86, 42); text(g, Math.round(s.alt / 20) * 20, 445, 240, 25, C.green); if (s.selAlt) text(g, Math.round(s.selAlt), 434, 58, 22, C.cyan);
    if (s.agl < 2500) text(g, s.agl > 50 ? Math.round(s.agl / 10) * 10 : Math.max(0, Math.round(s.agl)), 242, 384, 27, s.agl < 400 ? C.amber : C.green);
    g.fillStyle = C.grey; g.fillRect(490, 110, 20, 258); const vs = Math.max(-2000, Math.min(2000, s.vs)); line(g, [[508, 239], [490, 239 - vs * 0.06]], C.green, 4);
    if (s.dme < 30) { for (const i of [-2, -1, 1, 2]) { g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.arc(242 + i * 44, 418, 4, 0, 7); g.moveTo(396, 239 + i * 44); g.arc(392, 239 + i * 44, 4, 0, 7); g.stroke(); } shape(g, [[242 + s.cdi * 88 - 13, 418], [242 + s.cdi * 88, 410], [242 + s.cdi * 88 + 13, 418], [242 + s.cdi * 88, 426]], C.pink); shape(g, [[392, 239 - s.gs * 88 - 13], [384, 239 - s.gs * 88], [392, 239 - s.gs * 88 + 13], [400, 239 - s.gs * 88]], C.pink); }
    g.save(); g.fillStyle = C.grey; g.fillRect(98, 440, 288, 50); g.beginPath(); g.rect(98, 440, 288, 50); g.clip(); for (let i = -4; i <= 4; i++) { const q = (Math.round(s.hdg / 5) + i) * 5, X = 242 + off(q, s.hdg) * 8; line(g, [[X, 440], [X, q % 10 ? 448 : 454]], C.white, 2); if (q % 10 === 0) text(g, pad(wrap(q) / 10, 2), X, 472, 21); } const X = 242 + off(s.bug, s.hdg) * 8; shape(g, [[X - 9, 440], [X + 9, 440], [X, 454]], C.cyan); g.restore(); line(g, [[242, 432], [242, 458]], C.yellow, 5);
  },
  nd(g, s) {
    clear(g); const cx = 256, cy = 372, R = 262, sc = [5, 10, 20, 40, 80].find(q => q > s.dme * 1.15) || 160; g.save(); g.beginPath(); g.rect(0, 0, 512, 512); g.clip();
    g.strokeStyle = C.white; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R, -160 * D2R, -20 * D2R); g.stroke(); g.setLineDash([8, 10]); g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, R / 2, -170 * D2R, -10 * D2R); g.stroke(); g.setLineDash([]); text(g, sc / 2, cx - R / 2 * 0.95, cy - 34, 20, C.cyan);
    for (let q = 0; q < 360; q += 5) { const d = off(q, s.hdg); if (Math.abs(d) > 66) continue; const a = (d - 90) * D2R, L = q % 10 ? 8 : 15; line(g, [[cx + Math.cos(a) * R, cy + Math.sin(a) * R], [cx + Math.cos(a) * (R + L), cy + Math.sin(a) * (R + L)]], C.white, 2); if (q % 30 === 0) text(g, q / 10, cx + Math.cos(a) * (R + 30), cy + Math.sin(a) * (R + 30), 24); }
    const a = (off(s.course, s.hdg) - 90) * D2R, b = (s.brg - 90) * D2R, d = Math.min(1.4, s.dme / sc) * R, X = cx + Math.cos(b) * d, Y = cy + Math.sin(b) * d; line(g, [[X - Math.cos(a) * 420, Y - Math.sin(a) * 420], [X, Y]], C.green, 3); line(g, [[X, Y], [X + Math.cos(a) * 26, Y + Math.sin(a) * 26]], C.white, 11);
    g.restore(); line(g, [[cx, cy - 20], [cx, cy + 34]], C.yellow, 5); line(g, [[cx - 28, cy], [cx + 28, cy]], C.yellow, 5); line(g, [[cx - 11, cy + 26], [cx + 11, cy + 26]], C.yellow, 5); line(g, [[cx, cy - R - 16], [cx, cy - R + 8]], C.yellow, 5);
    text(g, `GS ${pad(s.gspd, 3)}   TAS ${pad(s.tas, 3)}`, 16, 24, 21, C.green, "left"); text(g, `RWY ${pad(s.course, 3)}°`, 496, 24, 21, C.green, "right"); text(g, `${s.dme.toFixed(1)} NM`, 496, 52, 21, C.green, "right");
  },
  ewd(g, s) {
    clear(g); const dial = (x, y, r, v, lo, hi, red, label, d) => { const at = q => (150 + 240 * (q - lo) / (hi - lo)) * D2R; g.lineWidth = 4; g.strokeStyle = C.white; g.beginPath(); g.arc(x, y, r, at(lo), at(red)); g.stroke(); g.strokeStyle = "#ff3b2e"; g.beginPath(); g.arc(x, y, r, at(red), at(hi)); g.stroke(); const a = at(v); line(g, [[x + Math.cos(a) * r * 0.25, y + Math.sin(a) * r * 0.25], [x + Math.cos(a) * r * 1.08, y + Math.sin(a) * r * 1.08]], C.green, 5); text(g, v.toFixed(d), x + 14, y + r * 0.62, 27, C.green); if (label) text(g, label, 200, y, 18); };
    for (const x of [92, 308]) { dial(x, 86, 60, s.n1, 0, 110, 101, x < 200 && "N1 %", 1); dial(x, 222, 52, 380 + 470 * s.power, 0, 1000, 915, x < 200 && "EGT °C", 0); text(g, s.n2.toFixed(1), x, 312, 26, C.green); text(g, Math.round(600 + 4300 * s.power), x, 350, 26, C.green); } text(g, "N2 %", 200, 312, 18); text(g, "FF KG/H", 200, 350, 18);
    line(g, [[0, 384], [512, 384]], C.white, 2); text(g, "S", 404, 150, 18); text(g, "F", 484, 150, 18); text(g, "FLAP", 446, 206, 18); const f = Math.round(s.flap * 2); shape(g, [[428, 164], [462, 164], [466, 178], [424, 178]], C.white); line(g, [[424, 172], [404 - 12 * s.flap, 172 + 14 * s.flap]], C.green, 6); line(g, [[466, 172], [482 + 6 * s.flap, 172 + 26 * s.flap]], C.green, 6); text(g, ["0", "1+F", "FULL"][f] ?? "", 446, 236, 23, C.green);
    const m = []; if (s.gear > 0.02) m.push(["LDG GEAR DN", s.gear > 0.98 ? C.green : C.amber]); if (s.brk > 0.05) m.push(["SPEED BRK", s.power > 0.4 ? C.amber : C.green]); if (s.park) m.push(["PARK BRK", C.green]); if (s.fma) m.push([s.apOn ? "AP 1 ENGAGED" : "FD ON", C.green]); if (s.warning) m.unshift([s.warning.split(":")[0].toUpperCase().slice(0, 26), C.amber]); m.slice(0, 4).forEach(([t, c], i) => text(g, t, 18, 410 + i * 27, 22, c, "left"));
  },
  sd(g, s) {
    clear(g); text(g, "F/CTL", 18, 26, 26, C.white, "left"); const bar = (x, y, v, name) => { line(g, [[x, y - 48], [x, y + 48]], C.white, 2); for (const q of [-48, 0, 48]) line(g, [[x - 6, y + q], [x + 6, y + q]], C.white, 2); shape(g, [[x + 4, y + v * 48], [x + 20, y + v * 48 - 9], [x + 20, y + v * 48 + 9]], C.green); text(g, name, x, y + 72, 18); };
    bar(60, 176, s.ail, "L AIL"); bar(440, 176, -s.ail, "R AIL"); bar(150, 330, s.elev, "L ELEV"); bar(350, 330, s.elev, "R ELEV"); for (let i = 0; i < 4; i++) for (const d of [-1, 1]) { const x = 256 + d * (44 + i * 32), y = 112 - i * 3; line(g, [[x - 11, y], [x + 11, y]], C.green, 4); if (s.brk > 0.05) { line(g, [[x, y - 4], [x, y - 24]], C.green, 4); shape(g, [[x - 7, y - 20], [x + 7, y - 20], [x, y - 32]], C.green); } } text(g, "SPD BRK", 256, 146, 18);
    line(g, [[206, 396], [306, 396]], C.white, 2); g.save(); g.translate(256, 300); g.rotate(-s.rud * 25 * D2R); shape(g, [[-7, 0], [7, 0], [4, 84], [-4, 84]], C.green); g.restore(); text(g, "RUD", 256, 280, 18);
    line(g, [[0, 440], [512, 440]], C.white, 2); const T = Math.max(-56.5, 15 - s.alt * 0.0019812); text(g, `SAT ${T.toFixed(0)} °C`, 18, 474, 22, C.green, "left"); text(g, `${pad(Math.floor(s.daysec / 3600), 2)} H ${pad(Math.floor(s.daysec / 60) % 60, 2)}`, 256, 474, 22, C.green); text(g, `G ${s.g.toFixed(1)}`, 494, 474, 22, C.green, "right");
  },
  iesi(g, s) { clear(g); attitude(g, s, 96, 10, 320, 490, 9, true); tape(g, 0, 10, 92, 490, s.ias, 10, 2, 4, 1, q => pad(q, 3)); tape(g, 420, 10, 92, 490, s.alt, 100, 5, 0.4, -1, q => pad(q / 100, 3)); g.fillStyle = "#04070a"; g.fillRect(0, 226, 92, 58); g.fillRect(420, 226, 92, 58); text(g, pad(s.ias, 3), 46, 256, 40, C.green); text(g, Math.round(s.alt / 20) * 20, 466, 256, 31, C.green); },
  mcdu(g, s) {
    clear(g); text(g, "FLIGHT", 256, 34, 34, C.white); const rows = [["RUNWAY COURSE", `${pad(s.course, 3)}°`], ["DISTANCE", `${s.dme.toFixed(1)} NM`], ["HEIGHT ABOVE GROUND", `${Math.round(s.agl / 10) * 10} FT`], ["GROUND SPEED", `${pad(s.gspd, 3)} KT`], ["STALL SPEED", `${pad(s.vstall, 3)} KT`]];
    rows.forEach(([a, b], i) => { text(g, a, 22, 92 + i * 80, 24, C.white, "left"); text(g, b, 22, 126 + i * 80, 34, i % 2 ? C.green : C.cyan, "left"); });
  },
  // ---- F-16
  hsd(g, s) {
    clear(g); const cx = 256, cy = 330, sc = [5, 10, 20, 40, 80].find(q => q > s.dme * 1.15) || 160, R = 230, G = "#7dffb0"; for (const k of [1 / 3, 2 / 3, 1]) { g.strokeStyle = G; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, R * k, 0, 7); g.stroke(); }
    for (let q = 0; q < 360; q += 30) { const a = (off(q, s.hdg) - 90) * D2R; line(g, [[cx + Math.cos(a) * R, cy + Math.sin(a) * R], [cx + Math.cos(a) * (R - 14), cy + Math.sin(a) * (R - 14)]], G, 3); if (q % 90 === 0) text(g, "NESW"[q / 90], cx + Math.cos(a) * (R - 32), cy + Math.sin(a) * (R - 32), 26, G); }
    const a = (off(s.course, s.hdg) - 90) * D2R, b = (s.brg - 90) * D2R, d = Math.min(1.5, s.dme / sc) * R, X = cx + Math.cos(b) * d, Y = cy + Math.sin(b) * d; line(g, [[X - Math.cos(a) * 400, Y - Math.sin(a) * 400], [X, Y]], "#ffe14a", 3); line(g, [[X, Y], [X + Math.cos(a) * 24, Y + Math.sin(a) * 24]], C.white, 11);
    shape(g, [[cx, cy - 20], [cx + 13, cy + 16], [cx - 13, cy + 16]], C.cyan); text(g, "HSD", 256, 26, 24, C.white); text(g, sc, 26, 66, 26, C.white, "left"); text(g, `${pad(s.brg + s.hdg, 3).slice(-3)}° ${s.dme.toFixed(1)}`, 492, 66, 24, "#ffe14a", "right");
  },
  sys(g, s) {
    clear(g); const G = "#7dffb0"; text(g, "ENG / FLCS", 256, 26, 24, C.white); const col = (x, v, name, val, hot) => { g.strokeStyle = G; g.lineWidth = 2; g.strokeRect(x - 24, 80, 48, 200); g.fillStyle = hot ? C.amber : G; g.fillRect(x - 24, 280 - 200 * Math.max(0, Math.min(1, v)), 48, 200 * Math.max(0, Math.min(1, v))); text(g, val, x, 304, 24, C.white); text(g, name, x, 60, 20, G); };
    col(70, s.n2 / 110, "RPM %", Math.round(s.n2), false); col(170, s.burn, "A/B %", Math.round(s.burn * 100), s.burn > 0); col(270, (s.alpha + 5) / 30, "AOA °", s.alpha.toFixed(0), s.alpha > 20); col(370, s.g / 9, "G", s.g.toFixed(1), s.g > 7); col(460, s.brk, "SPD BRK", Math.round(s.brk * 100), false);
    const pair = (x, v, n) => { text(g, n, x, 344, 20, G); line(g, [[x - 34, 400], [x + 34, 400]], G, 2); line(g, [[x - 26, 400 + v * 36], [x + 26, 400 + v * 36]], C.white, 5); }; pair(90, s.ail, "L FLAPERON"); pair(256, s.elev, "STABS"); pair(422, -s.ail, "R FLAPERON"); text(g, s.gear > 0.98 ? "GEAR DOWN" : s.gear < 0.02 ? "GEAR UP" : "GEAR MOVING", 256, 474, 24, s.gear > 0.02 && s.gear < 0.98 ? C.amber : G);
  },
  // the two small text displays of the fighter: navigation data beside the head-up display, warnings below
  ded(g, s) {
    const G = "#8dffb4", t = new Date(), two = v => pad(v, 2), row = (i, a, b) => { text(g, a, 18, 26 + i * 40, 31, G, "left"); text(g, b, 494, 26 + i * 40, 31, G, "right"); }; g.fillStyle = "#04120a"; g.fillRect(0, 0, 512, 172);
    row(0, "ILS " + pad(s.course, 3) + "°", (s.dme < 100 ? s.dme.toFixed(1) : "--") + " NM"); row(1, "BRG " + pad(wrap(s.hdg + s.brg), 3) + "°", "HDG " + pad(s.hdg, 3) + "°"); row(2, "RALT", s.agl < 5000 ? Math.round(s.agl / 10) * 10 + " FT" : "----"); row(3, "TIME", [t.getHours(), t.getMinutes(), t.getSeconds()].map(two).join(":"));
  },
  pfl(g, s) { g.fillStyle = "#04120a"; g.fillRect(0, 0, 512, 172); text(g, "FAULTS", 256, 46, 34, "#8dffb4"); text(g, s.warning || "NONE", 256, 112, 40, s.warning ? C.amber : "#8dffb4"); },
};

/** Symbols on the glass that lie on the real horizon and flight path. box: lower edge height and distance aft, upper edge the same, width [m, model axes]; eye: the pilot's eye. */
function hud(g, s, box, eye) {
  g.fillStyle = "#000"; g.fillRect(0, 0, 512, 512); const [y0, x0, y1, x1, wide] = box, px = 512 / wide, col = "#5cff86";
  // where the line of sight at this angle above the nose meets the slanted glass, as a share of its height
  const at = e => { const t = Math.tan(e * D2R), A = eye[1] - y0 + t * (eye[0] - x0), B = y1 - y0 + t * (x1 - x0); return A / B; }, X = (az, e) => { const f = at(e), D = eye[0] - (x0 + (x1 - x0) * f); return 256 + Math.tan(az * D2R) * D * px; }, Y = e => 512 * (1 - at(e));
  const r = s.roll * D2R, seen = (az, p) => { const de = p - s.pitch; return [az * Math.cos(r) + de * Math.sin(r), -az * Math.sin(r) + de * Math.cos(r)]; }, P = (az, p) => { const [a, e] = seen(az, p); return [X(a, e), Y(e)]; };
  g.shadowColor = col; g.shadowBlur = 5; line(g, [P(-9, 0), P(-1.4, 0)], col, 3); line(g, [P(1.4, 0), P(9, 0)], col, 3);
  for (let p = -60; p <= 60; p += 5) if (p && Math.abs(p - s.pitch + 8) < 13) { if (p < 0) g.setLineDash([9, 7]); for (const d of [-1, 1]) { line(g, [P(d * 1.4, p), P(d * 3.4, p)], col, 2.5); g.setLineDash([]); const [x, y] = P(d * 4, p); text(g, Math.abs(p), x, y, 19, col); if (p < 0) g.setLineDash([9, 7]); } g.setLineDash([]); }
  const ex = X(0, 0), ey = Y(0); if (ey > 8) { line(g, [[ex - 9, ey], [ex + 9, ey]], col, 2.5); line(g, [[ex, ey - 9], [ex, ey + 9]], col, 2.5); }
  if (s.gspd > 30) { const x = X(-s.drift || 0, -s.alpha), y = Math.min(480, Y(-s.alpha)); g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); line(g, [[x - 26, y], [x - 9, y]], col, 3); line(g, [[x + 9, y], [x + 26, y]], col, 3); line(g, [[x, y - 9], [x, y - 20]], col, 3); }
  const box2 = (x, t, a) => { g.strokeStyle = col; g.lineWidth = 2; g.strokeRect(x, 236, 74, 32); text(g, t, a, 253, 25, col); }; box2(30, Math.round(s.ias), 67); box2(408, Math.round(s.alt / 10) * 10, 445);
  text(g, s.g.toFixed(1), 67, 206, 22, col); text(g, `M ${s.mach.toFixed(2)}`, 67, 300, 22, col); text(g, `α ${s.alpha.toFixed(0)}`, 67, 328, 22, col); if (s.agl < 5000) text(g, `R ${Math.round(s.agl / 10) * 10}`, 445, 300, 22, col); text(g, `${s.dme.toFixed(1)}`, 445, 328, 22, col); text(g, pad(s.hdg, 3), 256, 488, 24, col); g.shadowBlur = 0;
}

/** Puts a picture on every display of the cabin; returns the function that redraws one of them per call, so that the work is spread out. */
export function displays(mats, eye) {
  const list = mats.filter(m => m.userData.screen).map(m => {
    const c = document.createElement("canvas"), kind = m.userData.screen; c.width = 512; c.height = kind === "ded" || kind === "pfl" ? 172 : 512; const g = c.getContext("2d"), t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4;
    m.map = null; m.color.set(0x000000); m.emissive = new THREE.Color(1, 1, 1); m.emissiveMap = t; m.emissiveIntensity = 1; m.roughness = 0.35; if (kind === "hud") { m.transparent = true; m.blending = THREE.AdditiveBlending; m.depthWrite = false; m.side = THREE.DoubleSide; m.emissiveIntensity = 1.4; m.fog = false; } m.needsUpdate = true;
    return s => { if (kind === "hud") hud(g, s, m.userData.box, eye); else DRAW[kind]?.(g, s); t.needsUpdate = true; };
  });
  const huds = mats.filter(m => m.userData.screen).map((m, i) => (m.userData.screen === "hud" ? i : -1)).filter(i => i >= 0); let n = 0;
  return s => { if (!list.length) return; for (const i of huds) list[i](s); for (let k = 0; k < 2; k++) { n = (n + 1) % list.length; if (!huds.includes(n)) list[n](s); } };
}

// Six round dials of dark glass over the picture, and the messages above them.
// Dials: airspeed, artificial horizon, altimeter, turn and slip, heading, climb. Amber marks belong to
// the aircraft (speed limit), magenta marks to the autopilot and flight director (selected values, cues).
const KT = 1 / 0.514444, FTm = 1 / 0.3048, D = Math.PI / 180, TAU = 2 * Math.PI;
const PLATE = "#141c11", FACE = "rgba(20,28,17,0.7)", INK = "#fff", AMBER = "#ffb000", MAG = "#ff7af5", GREEN = "#7dff9b", NAVY = "#1f2a1b";
const font = (px, bold) => `semi-condensed ${bold ? 700 : 500} ${px}px Saira, "Segoe UI", sans-serif`;

export class Hud {
  constructor(over, dials) { this.over = over; this.dials = dials; this.low = 0; this.clear = this.part = null; this.vMax = 220; this.vsMax = 2000; }
  // size the two canvases to the boxes the page layout gives them
  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.touch = document.body.classList.contains("touch");
    const box = Math.min(1000, this.dials.parentElement.clientWidth || innerWidth - 40), H = innerHeight;
    this.cols = box >= (H < 500 ? 420 : 640) ? 6 : 3;
    const lab = this.lab = innerHeight < 500 ? 0 : 24, share = this.cols === 6 ? 0.19 : H < 500 ? 0.2 : 0.105;
    this.size = Math.floor(Math.max(60, Math.min(156, box / this.cols - 12, H * share)));
    const h = (6 / this.cols) * (this.size + lab + 6), fit = (c, w, hh) => {
      c.style.height = hh + "px"; const W = Math.round(w * this.dpr), Hh = Math.round(hh * this.dpr); if (c.width !== W || c.height !== Hh) { c.width = W; c.height = Hh; } };
    this.w = box; this.h = h; fit(this.dials, box, h);
    const o = this.over.parentElement; this.ow = o.clientWidth; this.oh = o.clientHeight; fit(this.over, this.ow, this.oh);
  }
  draw(s) {
    const o = this.over.getContext("2d"); o.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); o.clearRect(0, 0, this.ow, this.oh); this.under?.(o);
    this.messages(o, s);
    if (!s.show) return;
    if (s.inCabin || this.clear) return;                                            // the dials are on the panel in the cabin instead
    const g = this.dials.getContext("2d"); g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.h);
    this.dialsOn(g, this.w, this.cols, this.size, this.lab + 6, s, false);
  }
  // the six dials in a grid; on the panel each one fills its cut-out and has no label
  dialsOn(g, width, cols, size, gap, s, cabin) {
    const draw = [["Airspeed", r => this.speed(g, r, s)], ["Horizon", r => this.horizon(g, r, s)], ["Altitude", r => this.altitude(g, r, s)],
      ["Turn and slip", r => this.turn(g, r, s)], ["Heading", r => this.heading(g, r, s)], ["Climb", r => this.climb(g, r, s)]];
    const cw = width / cols, r = size / 2;
    draw.forEach(([name, f], i) => {
      const top = Math.floor(i / cols) * (size + gap) + (cabin ? gap / 2 : 1);
      g.save(); g.translate(cw * (i % cols + 0.5), top + r);
      const f0 = r * 0.97; g.fillStyle = cabin ? "#0a0c0f" : FACE; g.beginPath(); g.arc(0, 0, f0, 0, TAU); g.fill();
      g.textAlign = "center"; g.textBaseline = "middle"; g.lineCap = "butt"; f(f0); g.restore();
      if (!cabin && this.lab) { g.fillStyle = INK; g.font = font(Math.min(13, size * 0.115), true); g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillText(name, cw * (i % cols + 0.5), top + size + 16); }
    });
  }
  // ------------------------------------------------------------- dial parts; angles in degrees clockwise from the top
  tick(g, r, deg, len, w = 1.5, color = INK) {
    const a = (deg - 90) * D, c = Math.cos(a), s = Math.sin(a);
    g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(c * r * 0.97, s * r * 0.97); g.lineTo(c * r * (0.97 - len), s * r * (0.97 - len)); g.stroke();
  }
  text(g, r, deg, at, str, px, color = INK, bold = false) { const a = (deg - 90) * D; g.fillStyle = color; g.font = font(px, bold); g.fillText(str, Math.cos(a) * r * at, Math.sin(a) * r * at + 1); }
  needle(g, r, deg, len, w, color = INK) {
    g.save(); g.rotate(deg * D); g.fillStyle = color; g.beginPath(); g.moveTo(-w / 2, r * 0.16); g.lineTo(-w / 2, -r * (len - 0.08)); g.lineTo(0, -r * len); g.lineTo(w / 2, -r * (len - 0.08)); g.lineTo(w / 2, r * 0.16); g.closePath(); g.fill(); g.restore();
  }
  hub(g, r) { g.fillStyle = "#fff"; g.beginPath(); g.arc(0, 0, r * 0.085, 0, TAU); g.fill(); }
  bug(g, r, deg, color) { g.save(); g.rotate(deg * D); g.fillStyle = color; g.beginPath(); g.moveTo(0, -r * 0.8); g.lineTo(-r * 0.09, -r); g.lineTo(r * 0.09, -r); g.closePath(); g.fill(); g.restore(); }
  window(g, r, y, str) {                                          // a counter in its own small window, over the needles so that they never cross the figures
    g.font = font(r * 0.23, true); const w = g.measureText(str).width + r * 0.17, h = r * 0.3;
    g.fillStyle = PLATE; g.beginPath(); g.roundRect(-w / 2, y - h / 2, w, h, r * 0.07); g.fill(); g.strokeStyle = "#ffffff3a"; g.lineWidth = 1; g.stroke();
    g.fillStyle = INK; g.fillText(str, 0, y + 1);
  }
  speed(g, r, s) {
    const max = this.vMax, at = v => 20 + 320 * Math.max(0, Math.min(max * 1.02, v)) / max, big = max > 400 ? 100 : max > 260 ? 50 : max > 180 ? 40 : 20, small = max > 600 ? 50 : max > 400 ? 20 : 10;
    for (let v = 0; v <= max; v += small) this.tick(g, r, at(v), v % big === 0 ? 0.14 : v % (big / 2) === 0 ? 0.1 : 0.06, v % big === 0 ? 2.5 : 1.3);
    for (let v = 0; v <= max; v += big) this.text(g, r, at(v), 0.67, String(v), r * 0.2);
    for (const [v, c] of s.speedBugs || []) this.bug(g, r, at(v), c);
    this.needle(g, r, at(s.Veas * KT), 0.86, r * 0.055); this.hub(g, r);
    this.window(g, r, r * 0.34, `${Math.round(s.Veas * KT)} kt`);
  }
  altitude(g, r, s) {
    const h = s.hMSL * FTm;
    for (let i = 0; i < 50; i++) this.tick(g, r, i * 7.2, i % 5 ? 0.05 : 0.12, i % 5 ? 1.2 : 2.5);
    for (let i = 0; i < 10; i++) this.text(g, r, i * 36, 0.71, String(i), r * 0.21);
    for (const [v] of s.altBugs || []) this.bug(g, r, (v % 1000) * 0.36, MAG);
    this.needle(g, r, (h % 10000) * 0.036, 0.52, r * 0.1); this.needle(g, r, (h % 1000) * 0.36, 0.86, r * 0.05); this.hub(g, r);
    this.window(g, r, r * 0.34, `${(Math.round(h / 10) * 10).toLocaleString("en-GB")} ft`);
  }
  climb(g, r, s) {
    const max = this.vsMax, at = v => 270 + 150 * Math.max(-1.03, Math.min(1.03, v / max)), v = s.vs * FTm * 60;
    for (let i = -20; i <= 20; i++) this.tick(g, r, at(i * max / 20), i % 10 === 0 ? 0.14 : i % 5 === 0 ? 0.1 : 0.05, i % 10 === 0 ? 2.5 : 1.2);
    for (const i of [-2, -1, 0, 1, 2]) this.text(g, r, at(i * max / 2), 0.68, String(Math.abs(i * max / 2000)), r * 0.21);
    this.text(g, r, 90, 0.36, "1000", r * 0.13); g.fillText("ft/min", r * 0.36, r * 0.17);
    this.needle(g, r, at(v), 0.86, r * 0.055); this.hub(g, r);
  }
  turn(g, r, s) {
    for (const t of [-20, 0, 20]) this.tick(g, r, t, 0.13, t ? 2.5 : 3);                            // outer marks: standard rate, 3 deg/s
    this.text(g, r, -34, 0.72, "L", r * 0.2); this.text(g, r, 34, 0.72, "R", r * 0.2);
    const y = r * 0.12, R = r * 1.1, sw = 0.42;                                                       // slip ball in its curved tube
    g.strokeStyle = "#dcdccb"; g.lineWidth = r * 0.2; g.lineCap = "round"; g.beginPath(); g.arc(0, y - R * 0.5, R, Math.PI / 2 - sw, Math.PI / 2 + sw); g.stroke(); g.lineCap = "butt";
    g.strokeStyle = NAVY; g.lineWidth = 1.5; for (const q of [-0.1, 0.1]) { const a = Math.PI / 2 + q; g.beginPath(); g.moveTo(Math.cos(a) * R * 0.91, y - R * 0.5 + Math.sin(a) * R * 0.91); g.lineTo(Math.cos(a) * R * 1.09, y - R * 0.5 + Math.sin(a) * R * 1.09); g.stroke(); }
    const b = Math.PI / 2 - Math.max(-sw, Math.min(sw, (s.slip || 0) * 2.2)); g.fillStyle = NAVY; g.beginPath(); g.arc(Math.cos(b) * R, y - R * 0.5 + Math.sin(b) * R, r * 0.075, 0, TAU); g.fill();
    this.needle(g, r, Math.max(-50, Math.min(50, (s.turnRate || 0) / D * 20 / 3)), 0.84, r * 0.07); this.hub(g, r);
  }
  heading(g, r, s) {
    const h = ((s.psi / D) % 360 + 360) % 360;
    for (let d = 0; d < 360; d += 10) this.tick(g, r, d - h, d % 30 === 0 ? 0.13 : 0.07, d % 30 === 0 ? 2.5 : 1.3);
    for (let d = 0; d < 360; d += 30) { g.save(); g.rotate((d - h) * D); g.fillStyle = d % 90 ? INK : AMBER; g.font = font(r * 0.21, d % 90 === 0); g.fillText({ 0: "N", 90: "E", 180: "S", 270: "W" }[d] ?? String(d / 10), 0, -r * 0.69); g.restore(); }
    if (s.hdgBug !== null && s.hdgBug !== undefined) this.bug(g, r, s.hdgBug / D - h, MAG);
    g.fillStyle = AMBER; g.beginPath(); g.moveTo(0, -r * 0.96); g.lineTo(-r * 0.05, -r * 1.05); g.lineTo(r * 0.05, -r * 1.05); g.fill();
    g.strokeStyle = AMBER; g.lineWidth = r * 0.055; g.beginPath(); g.moveTo(0, -r * 0.42); g.lineTo(0, r * 0.1); g.moveTo(-r * 0.27, -r * 0.14); g.lineTo(r * 0.27, -r * 0.14); g.moveTo(-r * 0.11, r * 0.08); g.lineTo(r * 0.11, r * 0.08); g.stroke();
    this.window(g, r, r * 0.34, String(Math.round(h) % 360).padStart(3, "0") + "°");
  }
  /** A small horizon without figures, for a phone. */
  ball(g, r, s) { const f = g.fillText; g.fillText = () => {}; this.horizon(g, r, s); g.fillText = f; }
  horizon(g, r, s) {
    const { phi, theta, fpa, fd } = s, ppd = r / 25;                                                  // pixels per degree of pitch
    g.save(); g.beginPath(); g.arc(0, 0, r * 0.97, 0, TAU); g.clip(); g.rotate(-phi);
    const off = Math.max(-1.7 * r, Math.min(1.7 * r, theta / D * ppd));
    g.fillStyle = "#6fa8d3"; g.fillRect(-2 * r, -4 * r, 4 * r, 4 * r + off); g.fillStyle = "#6f5233"; g.fillRect(-2 * r, off, 4 * r, 4 * r);
    g.strokeStyle = "#fff"; g.lineWidth = 2; g.beginPath(); g.moveTo(-2 * r, off); g.lineTo(2 * r, off); g.stroke();
    g.fillStyle = "#fff"; g.font = font(r * 0.13); g.lineWidth = 1.4;
    for (let p = -30; p <= 30; p += 5) if (p) {
      const y = off - p * ppd, w = p % 10 === 0 ? r * 0.42 : r * 0.2; g.beginPath(); g.moveTo(-w / 2, y); g.lineTo(w / 2, y); g.stroke();
      if (p % 10 === 0) g.fillText(Math.abs(p), w / 2 + r * 0.13, y + 1);
    }
    if (Number.isFinite(fpa)) {                                                                       // where the aircraft is really going
      const y = off - fpa / D * ppd, q = r * 0.07; g.strokeStyle = GREEN; g.lineWidth = 2; g.beginPath(); g.arc(0, y, q, 0, TAU);
      g.moveTo(-2.4 * q, y); g.lineTo(-q, y); g.moveTo(q, y); g.lineTo(2.4 * q, y); g.moveTo(0, y - q); g.lineTo(0, y - 2 * q); g.stroke();
    }
    g.restore();
    for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) this.tick(g, r, a, a % 30 === 0 ? 0.12 : 0.07, 2);
    g.save(); g.rotate(-phi); g.fillStyle = AMBER; g.beginPath(); g.moveTo(0, -r * 0.86); g.lineTo(-r * 0.07, -r * 0.72); g.lineTo(r * 0.07, -r * 0.72); g.fill(); g.restore();
    g.strokeStyle = AMBER; g.lineWidth = r * 0.055; g.lineJoin = "round"; g.beginPath();
    g.moveTo(-r * 0.62, 0); g.lineTo(-r * 0.24, 0); g.lineTo(-r * 0.14, r * 0.1); g.moveTo(r * 0.62, 0); g.lineTo(r * 0.24, 0); g.lineTo(r * 0.14, r * 0.1); g.stroke();
    g.fillStyle = AMBER; g.beginPath(); g.arc(0, 0, r * 0.045, 0, TAU); g.fill();
    if (fd) {                                                                                         // flight director: bars move toward the commanded pitch and bank
      const lim = r * 0.62, c = v => Math.max(-lim, Math.min(lim, v)), dy = c(-(fd.theta - theta) / D * ppd), dx = c((fd.phi - phi) / D * r * 0.03);
      g.strokeStyle = MAG; g.lineWidth = Math.max(2, r * 0.04); g.beginPath(); g.moveTo(-r * 0.45, dy); g.lineTo(r * 0.45, dy); g.moveTo(dx, -r * 0.45); g.lineTo(dx, r * 0.45); g.stroke();
    }
  }
  // ------------------------------------------------------------- over the windscreen
  messages(g, s) {
    const W = this.ow, H = this.oh, clear = this.clear, small = W <= 700 || H < 330 || !!clear, side = this.side || 0, card = small ? 0 : s.card || 0, part = card ? null : this.part, mid = card ? (card + W - side) / 2 : part ? (part[0] + part[1]) / 2 : W / 2, free = part ? part[1] - part[0] : clear ? clear.wide : card ? W - side - card - 40 : W - 40 - 2 * side;     // beside the score card, if it is open
    g.textBaseline = "middle"; g.textAlign = "center";
    const box = (lines, y, px, back, ink, x = W / 2) => {
      g.font = font(px, true); const lh = px * 1.35, w = Math.max(...lines.map(l => g.measureText(l).width)) + px * 1.8, h = lines.length * lh + px * 0.8;
      g.fillStyle = back; g.fillRect(x - w / 2, y, w, h); g.fillStyle = ink; lines.forEach((l, i) => g.fillText(l, x, y + px * 0.4 + lh * (i + 0.5))); return y + h;
    };
    let low = H - this.low - (small ? 6 : 12); this.said = null;                                       // where the message stands, for what is drawn under it
    if (s.show && s.fma) {                                                                            // annunciator lights: power, lateral, vertical, status
      const cells = [...s.fma.modes, [s.fma.ap ? "AP" : "", s.fma.fd ? "FD" : ""].filter(Boolean).join(" ")], cw = Math.min(104, (W - 24) / 4, free / 4), x0 = (part ? mid : W / 2) - 2 * cw, h = 28, top = Math.max(s.overlayTop || 0, clear ? clear.top : 46);
      cells.forEach((t, i) => { g.fillStyle = FACE; g.fillRect(x0 + i * cw + 2, top, cw - 4, h); g.fillStyle = i === 3 ? INK : GREEN; g.font = font(13, true); g.fillText(t, x0 + (i + 0.5) * cw, top + h / 2 + 1, cw - 8); });
    }
    if (s.apDisc) { box(["Autopilot off"], low - 32, 15, AMBER, "#111"); low -= 40; }
    if (s.warning) { g.font = font(15, true); const l = wrapText(g, s.warning, clear ? clear.foot - 28 : W - 60); box(l, low - l.length * 20.25 - 12, 15, AMBER, "#111"); }
    if (s.message) {
      const px = small ? 16 : 21, top = Math.max(s.overlayTop || 0, clear ? clear.top : s.fma ? 46 : small ? 44 : 40) + (s.fma ? 34 : 0); g.font = font(px, true);
      let y = box(wrapText(g, s.message, free - 30), top, px, s.messageColor, "#fff", mid); this.said = [mid - free / 2, top, mid + free / 2, y];
      if (s.submessage) { const p2 = small ? 13 : 15; g.font = font(p2); const l = wrapText(g, s.submessage, Math.min(free - 20, 760)), w = Math.max(...l.map(q => g.measureText(q).width)) + 20, lh = p2 * 1.4;
        g.fillStyle = "#fff"; g.fillRect(mid - w / 2, y, w, l.length * lh + 10); this.said[3] += l.length * lh + 10; g.fillStyle = NAVY; l.forEach((q, i) => g.fillText(q, mid, y + 5 + lh * (i + 0.5))); }
    }
    g.textAlign = "left";
  }
}

// Split text into lines no wider than max, in the current font.
function wrapText(g, text, max) {
  const lines = [""];
  for (const word of text.split(" ")) {
    const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines[lines.length - 1] && g.measureText(next).width > max) lines.push(word); else lines[lines.length - 1] = next;
  }
  return lines;
}

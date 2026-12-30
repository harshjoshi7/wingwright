// Sound made in the browser, no recordings: engine, air, wheels, stall horn, tyre chirp. Starts with the first click
// or key (browsers allow it only then). On a touch screen the finger has to be lifted first: a touch that only begins doesn't count.
// A small loudspeaker plays nothing below some 400 Hz, so on phones and tablets the engine gets brighter and louder overtones.
// The two low tones follow the blades passing by, the third the engine behind them: idle and full pitch [Hz], shape, pitch over theirs, loudness.
const VOICES = { prop: [26, 80, "square", 0.5, 1], warbird: [38, 98, "sawtooth", 3.1, 1.25], turboprop: [76, 106, "sine", 24, 0.9], glider: [0, 0, "sine", 1, 0], jet: [0, 0, "sine", 1, 0] };
export class Sound {
  constructor(kind = "prop", small = false) { this.small = small; this.kind = VOICES[kind] ? kind : "prop"; this.jet = kind === "jet"; this.on = true; this.ctx = null; 
    for (const t of ["pointerdown", "pointerup", "touchend", "click", "keydown"]) addEventListener(t, e => { if (t !== "pointerdown" || e.pointerType === "mouse") this.wake(); }, { capture: true, passive: true });
    if (small) document.addEventListener("visibilitychange", () => { const c = this.ctx; if (c) (document.hidden ? c.suspend() : c.resume()).catch(() => {}); });      // no engine from a phone in the pocket
  }
  /** Starts the sound, or starts it again after a call or another app has stopped it. */
  wake() {
    if (this.ctx) { if (this.ctx.state !== "running" && !document.hidden) this.ctx.resume().catch(() => {}); return; }
    const Ctx = window.AudioContext; if (!Ctx) return;
    if (this.small && navigator.audioSession) try { navigator.audioSession.type = "playback"; } catch { /* an iPhone set to silent stays silent */ }
    const c = this.ctx = new Ctx(); if (c.state === "suspended") c.resume().catch(() => {});
    this.out = c.createGain(); this.out.gain.value = 0; const comp = c.createDynamicsCompressor(); this.out.connect(comp).connect(c.destination); this.fx = c.createGain(); this.fx.gain.value = 0.5; this.fx.connect(comp);       // bangs are heard after the engine has gone
    const len = 2 * c.sampleRate, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0); let b = 0; for (let i = 0; i < len; i++) { b = 0.96 * b + 0.28 * (Math.random() * 2 - 1); d[i] = b; } this.buf = buf;
    const hiss = (type, f, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.out); s.start(0, Math.random()); return { f: fl.frequency, g: g.gain }; };
    const tone = (type, f) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; const fl = c.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.value = 400; const g = c.createGain(); g.gain.value = 0; o.connect(fl).connect(g).connect(this.out); o.start(); return { f: o.frequency, cut: fl.frequency, g: g.gain }; };
    this.rain = hiss("highpass", 2400, .4); this.spray = hiss("bandpass", 1700, .7);
    this.air = hiss("bandpass", 500, 0.6); this.roll = hiss("lowpass", 130, 0.7); this.gas = hiss("bandpass", 900, 0.5); this.a = tone("sawtooth", 60); this.b = tone("sawtooth", 61); this.c = tone(VOICES[this.kind][2], 30); this.horn = tone("square", 640); this.horn.cut.value = 2200;
  }
  /** V airspeed [m/s], turning: engine speed as a share of idle, 0 when it stands still, wheels: ground speed with wheels down or 0 */
  update({ throttle, turning = 1, V, wheels, stall, inside, silent, dt = 1 / 60, rain = 0, wet = 0, distance = 0, radial = 0 }) {
    if (!this.ctx) return; const t = this.ctx.currentTime, set = (p, v, k = 0.08) => p.setTargetAtTime(v, t, k); set(this.out.gain, this.on && !silent ? 0.5 : 0, 0.15); this.spool = (this.spool ?? throttle) + (throttle - (this.spool ?? throttle)) * (1 - Math.exp(-dt * (this.jet ? 1.21 : 7.67)));
    // Air rushing past the canopy brightens the rain, tyres hiss only on contact.
    set(this.rain.f, 1900 + Math.min(1, V / 75) * 1100);
    set(this.rain.g, rain * (inside ? 1.6 : .82) * (.68 + .32 * Math.min(1, V / 65)), .16);
    set(this.spray.g, wet / Math.sqrt(1 + (distance / 95) ** 2) * Math.min(1, wheels / 37) * (inside ? .22 : .57));
    // Compressed distance falloff keeps fly-bys audible at the tower.
    const falloff = 1 / Math.sqrt(1 + (distance / 95) ** 2);
    const shift = 343 / (343 + Math.max(-122, Math.min(150, radial)));
    const p = this.spool, near = falloff * (inside ? 0.75 : 1) * Math.min(1, turning * 1.4), cut = inside ? 0.6 : 1;
    if (this.jet) { set(this.a.g, 0); set(this.b.g, 0); set(this.c.f, (1400 * turning + 2600 * p) * shift); set(this.c.cut, 6000 * cut); set(this.c.g, (0.012 + 0.02 * p) * near); set(this.gas.f, (260 + 900 * p) * shift); set(this.gas.g, (0.25 + 1.5 * p * p) * near); }
    else { const [lo, hi, , up, loud] = VOICES[this.kind], f = shift * (lo + (hi - lo) * Math.max(p, turning < 1 ? 0 : Math.min(0.5, V / 140))) * (0.15 + 0.85 * turning), thin = this.kind === "turboprop" ? 0.12 : 1; set(this.a.f, f); set(this.b.f, f * 1.007 + 0.4); set(this.c.f, f * up); for (const o of [this.a, this.b]) { set(o.cut, (this.small ? 1500 + 900 * p : 180 + 900 * p) * cut); set(o.g, (this.small ? 0.22 : 0.06 + 0.13 * p) * near * loud); } set(this.c.cut, Math.max(160 + 200 * p, 1.6 * f * up)); set(this.c.g, (0.05 + 0.08 * p) * near * loud * thin); set(this.gas.f, 500 + 500 * p); set(this.gas.g, 0.25 * p * near * loud); }
    set(this.air.f, 280 + 9 * V); set(this.air.g, falloff * Math.min(0.9, (V / (this.kind === "glider" ? 48 : 95)) ** 2) * (inside ? 0.8 : 0.45)); set(this.roll.g, falloff * Math.min(1.4, wheels / 28)); set(this.horn.g, stall ? .05 * falloff : 0, 0.02);
  }
  /** a short burst: tyres at touchdown (hard: 0..1), or a crash */
  hit(hard, crash = false) {
    if (!this.ctx || !this.on) return; const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime; s.buffer = this.buf; f.type = crash ? "lowpass" : "bandpass"; f.frequency.value = crash ? 420 : 1500; f.Q.value = crash ? 0.3 : 3;
    g.gain.setValueAtTime(crash ? 4 : 0.7 + 1.6 * hard, t); g.gain.exponentialRampToValueAtTime(0.001, t + (crash ? 2.8 : 0.22)); s.connect(f).connect(g).connect(this.fx); s.start(t, Math.random()); s.stop(t + 3);
  }
}

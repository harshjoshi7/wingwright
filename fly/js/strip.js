// Runway geometry without any drawing: used by the flight model (flight.js), the 3D runway (runway.js) and the
// headless flight tests.
const FT = 0.3048;
const smooth = x => x * x * (3 - 2 * x);

export class Strip {
  constructor(ap, frame) {
    this.ap = ap;
    const a = frame.toLocal(ap.le.lat, ap.le.lon), b = frame.toLocal(ap.he.lat, ap.he.lon);
    this.A = a; this.B = b;
    this.hA = ap.le.elev_ft * FT; this.hB = ap.he.elev_ft * FT;
    this.L = Math.hypot(b.N - a.N, b.E - a.E);
    this.W = ap.width_ft * FT;
    this.ux = { N: (b.N - a.N) / this.L, E: (b.E - a.E) / this.L };   // along, le -> he
    this.hdg = Math.atan2(this.ux.E, this.ux.N);                       // true heading le -> he [rad]
    this.dispA = (ap.le.disp_ft || 0) * FT; this.dispB = (ap.he.disp_ft || 0) * FT;
  }
  // along-track s from the le end and cross-track c (positive right of le->he)
  local(N, E) {
    const dN = N - this.A.N, dE = E - this.A.E;
    return { s: dN * this.ux.N + dE * this.ux.E, c: -dN * this.ux.E + dE * this.ux.N };
  }
  point(s, c) { return { N: this.A.N + s * this.ux.N - c * this.ux.E, E: this.A.E + s * this.ux.E + c * this.ux.N }; }
  elev(s) { const f = Math.min(Math.max(s / this.L, 0), 1); return this.hA + f * (this.hB - this.hA); }
  // terrain filter: the runway strip is exactly flat (linear slope between the ends) and the
  // surrounding terrain blends into it over 300 m.
  flatten(N, E, h) {
    const { s, c } = this.local(N, E);
    const ds = Math.max(-s - 150, s - this.L - 150, 0), dc = Math.max(Math.abs(c) - this.W / 2 - 75, 0);
    const d = Math.hypot(ds, dc);
    if (d >= 300) return h;
    const w = d <= 0 ? 1 : 1 - smooth(d / 300);
    return h + w * (this.elev(s) - h);
  }
  // exact runway-strip height (used by the flight model) where the terrain is fully flattened
  core(N, E) {
    const { s, c } = this.local(N, E);
    return s >= -150 && s <= this.L + 150 && Math.abs(c) <= this.W / 2 + 75 ? this.elev(s) : null;
  }
  /** Asphalt, as against the grass of the strip on both sides of it. */
  paved(N, E) { const { s, c } = this.local(N, E); return s >= 0 && s <= this.L && Math.abs(c) <= this.W / 2; }
  // spawn positions
  threshold(end) {          // end 0: land/take off from le towards he; end 1: the reverse
    const s = end === 0 ? this.dispA + 20 : this.L - this.dispB - 20;
    const p = this.point(s, 0);
    return { ...p, h: this.elev(s), hdg: end === 0 ? this.hdg : this.hdg + Math.PI };
  }
  aimPoint(end) {           // touchdown aiming point, 300 m past the landing threshold
    const s = end === 0 ? this.dispA + 300 : this.L - this.dispB - 300;
    return { ...this.point(s, 0), h: this.elev(s), s };
  }
}

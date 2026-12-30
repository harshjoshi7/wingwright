// How the pilot's stick, pedals and trim reach the control surfaces.
//
// Assisted (the default): the stick asks for a pitch rate and a roll rate, and with the stick centred the aircraft
// keeps its attitude, as in an airliner with electronic flight controls. The surfaces that give the wanted angular
// acceleration follow from the aircraft's own moments (dynamic inversion of physics.js), so the same law suits every
// design. It also keeps the wing below its stall angle and the load below N_MAX, holds the turn coordinated, keeps
// the runway track while the pedals are centred, swings the nose into line with the runway before touchdown, and
// raises it if the aircraft sinks too fast close to the ground.
// Direct: stick and pedals move the surfaces themselves, with the trim added, as in the real light aircraft.
//
// Signs (Nelson): +de trailing edge down (nose down), +da rolls left, +dr yaws left. Stick: roll right +, pull +.
import { AC, GEAR, LIMITS, G0, aero, maxLift, stallAngle } from "./physics.js";

const D2R = Math.PI / 180;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = a => a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));

export const LAW = {
  PITCH: 7 * D2R, ROLL: 28 * D2R, BANK: 45 * D2R, SLIP: 8 * D2R,   // full stick: pitch rate, roll rate, bank limit; full pedal: sideslip
  LEVEL: 5 * D2R,                                                  // hands off, a bank smaller than this returns to level
  TH: [-25 * D2R, 28 * D2R],                                       // pitch attitude the law will hold
  N_MAX: 3, N_MIN: 0.2,                                            // load factor
  K_th: 1.8, K_q: 6, K_i: 0.6, K_al: 2.5,                          // 1/s
  K_phi: 2.2, K_p: 6, K_beta: 1.2, K_r: 5,
  SLEW: 80 * D2R,                                                  // surface speed, rad/s
};

/** Largest angle of attack the assisted law flies to: 85 % of the stall angle and at least 2 deg below it (the Navion model has no stall: 10.5 deg). */
export const alphaMax = (flap = 0) => (AC.alphaStall === undefined ? 10.5 * D2R : Math.min(0.85 * stallAngle(flap), stallAngle(flap) - 2 * D2R));

/** Nose-wheel angle that turns the aircraft at no more than 0.25 g: 20 deg while taxiing, under 1 deg at take-off speed. */
export function steerLimit(V) {
  const L = Math.abs(GEAR.points[0].r[0] - GEAR.points[1].r[0]);
  return Math.min(GEAR.steer_max, Math.atan(L * 0.25 * G0 / Math.max(V * V, 1)));
}

/** Share of full travel a held key may reach in Direct (roll, pitch, yaw). A pilot feels the stick get heavier with
 *  speed; a key has no feel, so it stops where the wing is just past its stall angle, at 3.5 g, or at 12 deg of sideslip. */
export function keyReach(qbar) {
  const a = AC, CLa = a.CLa, stall = a.alphaStall ?? 14 * D2R, q = Math.max(qbar, 1);
  const a1 = (a.W / (q * a.S) - a.CL0) / CLa, up = Math.min(1.15 * stall, (3.5 * a.W / (q * a.S) - a.CL0) / CLa) - Math.min(a1, stall * 0.8);
  const de = Math.max(up, 3 * D2R) * Math.max(-a.Cma, 0.15) / -a.Cmde + 1.5 * D2R;
  const dr = 12 * D2R * Math.max(a.Cnb, 0.02) / Math.abs(a.Cndr);
  return [1, clamp(de / (LIMITS.de * D2R), 0.12, 1), clamp(dr / (LIMITS.dr * D2R), 0.2, 1)];
}

export class Assist {
  constructor() { this.lean = 7 * D2R; this.reset(); }
  /** Start again from the attitude the aircraft has now (after a reset, the autopilot, or switching the law on). */
  reset() { this.live = false; this.limiting = false; this.I = 0; this.out = null; this.cRef = null; }

  direct(inp, V) {
    const de = LIMITS.de * D2R, da = LIMITS.da * D2R, dr = LIMITS.dr * D2R;
    this.live = false; this.limiting = false;
    return { de: clamp(inp.trim - inp.stick[1] * de, -de, de), da: -inp.stick[0] * da, dr: -inp.pedal * dr, steer: inp.pedal * steerLimit(V) };
  }

  /** x state, env as for aero(), m from autopilot.measure(), wheels names in contact, track { course, c } of the runway below or null. */
  update({ x, env, m, inp, flap, thrust, dt, wheels, Fmain, brake, wheelTurn, track, deRest }) {
    const L = LAW, [roll, pull] = inp.stick, ac = AC, main = wheels.some(n => n !== "nose"), nose = wheels.includes("nose");
    const a = aero(x, { de: 0, da: 0, dr: 0, thrust, flap }, 0, env), { alpha, beta, V } = a.diag;
    if (!this.live) {
      this.live = true; this.th = m.theta; this.phi = Math.abs(m.phi) < L.LEVEL ? 0 : clamp(m.phi, -L.BANK, L.BANK); this.I = 0; this.rolling = false;
      this.out = this.out || { de: deRest, da: 0, dr: 0 };
    }
    const Vs = Math.sqrt(2 * ac.W / (a.diag.rho * ac.S * maxLift(flap))), qS = Math.max(a.diag.qbar, 0.125 * a.diag.rho * Vs * Vs) * ac.S;   // not below half the stall speed
    const cphi = Math.max(0.5, Math.cos(m.phi)), sphi = Math.sin(m.phi), cth = Math.cos(m.theta);

    // ---- pitch: hold th, moved by the stick; never past the stall angle or the load limit
    let de; this.limiting = false;
    const CL0 = ac.CL0 + (ac.flaps ? flap * ac.flaps.dCL : 0);
    const aHi = Math.min(alphaMax(flap), (L.N_MAX * ac.W / qS - CL0) / ac.CLa), aLo = Math.max(-0.6 * alphaMax(), (L.N_MIN * ac.W / qS - CL0) / ac.CLa);
    if (main && !(pull > 0.03 && V > 0.5 * Vs)) {
      // on the wheels, stick not pulled: lower the nose gently, then leave the elevator where take-off wants it
      this.th = m.theta; this.I = 0;
      // with a tail wheel: tail up on take-off as soon as there is speed for it; after landing down as soon as the wing no longer flies
      const up = inp.throttle > 0.5 ? (V > 0.7 * Vs ? 3 * D2R : this.rest) : V > Vs ? clamp(m.theta, 0, this.rest) : this.rest;
      de = this.rest ? this.pitch(x, a, qS, clamp(1.5 * (up - m.theta), -5 * D2R, 5 * D2R), m, Fmain, brake) : nose ? deRest : this.pitch(x, a, qS, -3 * D2R, m, Fmain, brake);
    } else {
      let rate = pull * Math.min(L.PITCH, 1.5 * G0 / Math.max(V, 15));
      // near the ground: raise the nose if it sinks too fast for the height left, and with the power off keep a pull from
      // turning into a climb. A jet's path follows its nose later, so it gets more height and a longer look ahead.
      const fast = Math.min(1.5, Math.max(1, V / 45)), sink = -m.hdot - 2 * (fast - 1) * (-(a.F[2] / ac.m) * cth - G0);
      if (!main && m.hw < 12 * fast) {
        const over = sink - 1.5 - 0.35 / fast * m.hw, spare = sink - 0.35 - 0.12 * m.hw;
        if (over > 0) rate = Math.max(rate, Math.min(L.PITCH, 1.8 * over / Math.max(V, 15)));
        if (inp.throttle < 0.1) rate = Math.min(rate, Math.max(-0.5 * L.PITCH, 1.8 * spare / Math.max(V, 15)));
      }
      // near the ground the tail must clear it: up to there, and no turning on when the nose is there
      const clear = main || m.hw < 2 ? (this.tail ?? 1) - 0.5 * D2R : 1;
      if (main) this.th = clamp(Math.min(this.th + Math.max(rate, 0) * dt, m.theta + 4 * D2R), 0, Math.min(clear, aHi - 1 * D2R));   // rotation
      else this.th = clamp(this.th + rate * dt, L.TH[0], Math.min(L.TH[1], clear));
      rate = Math.min(rate, Math.max(0, L.K_th * ((main ? Math.min(clear, aHi - 1 * D2R) : clear) - m.theta)));
      const lift = main ? 0 : (1 / Math.max(0.6, Math.cos(this.phi)) - 1) * (ac.W / (qS * ac.CLa));                   // the extra angle of attack a level turn needs
      const e = this.th + lift - m.theta;
      let q = (rate + L.K_th * e + x[8] * sphi) / cphi;
      const along = -((a.F[2] - qS * ac.CLde * this.out.de) / ac.m + G0 * cth * Math.cos(m.phi)) / Math.max(V, 10);                                    // pitch rate that keeps the angle of attack
      const hi = along + L.K_al * (aHi - alpha), lo = along + L.K_al * (aLo - alpha);
      if (!main && q > hi) { q = hi; this.limiting = alpha > 0.9 * aHi; this.th = Math.min(this.th, m.theta + 1 * D2R - lift); } else if (!main && q < lo) { q = lo; this.th = Math.max(this.th, m.theta - 1 * D2R - lift); }
      else if (!main) this.I = clamp(this.I + L.K_i * e * dt, -0.1, 0.1);                // on the wheels the elevator is still too weak at first: what adds up then would throw the nose up later
      de = this.pitch(x, a, qS, q + L.K_i * this.I * 5, m, main ? Fmain : 0, brake);
    }

    // ---- roll: hold phi, moved by the stick
    if (roll) { this.phi = clamp(this.phi + roll * L.ROLL * dt, -L.BANK, L.BANK); this.rolling = true; }
    else {
      if (this.rolling) { this.rolling = false; this.phi = clamp(m.phi + 0.2 * x[6], -L.BANK, L.BANK); }                // let go: stop here
      if (Math.abs(this.phi) < L.LEVEL) this.phi -= clamp(this.phi, -L.LEVEL * dt, L.LEVEL * dt);
    }
    // low over the runway: point the nose along it, and lean into the wind by just enough to stay on track
    const low = track && !main && m.hw < 7 && Math.abs(wrap(m.psi - track.course)) < 30 * D2R ? clamp((7 - m.hw) / 4, 0, 1) : 0;
    let lean = 0;
    if (low) {
      const Y = a.F[1] + 0.5 * a.diag.rho * V * V * ac.S * ac.CYdr * this.out.dr, across = -m.vN * Math.sin(track.course) + m.vE * Math.cos(track.course);
      lean = low * clamp(-Math.asin(clamp(Y / ac.W, -0.2, 0.2)) - 0.03 * across, -this.lean, this.lean);
    }
    const phiRef = main ? 0 : clamp(this.phi + lean, -L.BANK, L.BANK);
    const pDot = L.K_p * (L.K_phi * (phiRef - m.phi) + (main ? 0 : roll * L.ROLL) - x[6]);

    // ---- yaw: no sideslip (or what the pedals ask for); on the wheels, along the runway
    let rCmd, steer = inp.pedal * steerLimit(V);
    const gs = Math.hypot(m.vN, m.vE);
    if (main) {
      if (track && !inp.pedal && Math.abs(wrap(m.psi - track.course)) < 25 * D2R && gs > 2) {
        if (this.cRef === null) this.cRef = track.c;
        this.cRef -= clamp(this.cRef, -0.8 * dt, 0.8 * dt);                                                              // back to the centreline at 0.8 m/s
        const want = track.course - clamp((track.c - this.cRef) / 25, -8 * D2R, 8 * D2R), e = wrap(want - m.psi);
        rCmd = clamp(1.6 * e, -8 * D2R, 8 * D2R);
        steer = clamp(1.4 * e - 0.4 * x[8], -1, 1) ; const most = this.rest ? Math.max(8 * D2R, steerLimit(V)) : steerLimit(V) * 1.6 + 0.4 * (GEAR.points[0].slip || 0); steer = clamp(steer, -most, most);
      } else { this.cRef = null; rCmd = inp.pedal * 0.25 * G0 / Math.max(gs, 8); }
    } else {
      this.cRef = null;
      const slip = -inp.pedal * L.SLIP, turn = (G0 * sphi * cth + a.F[1] / ac.m) / Math.max(V, 15) + x[6] * Math.sin(alpha);
      rCmd = turn + L.K_beta * (beta - slip);
      if (low && !inp.pedal) rCmd = (1 - low) * rCmd + low * (1.6 * wrap(track.course - m.psi));
    }
    const rDot = L.K_r * (rCmd - x[8]);
    const Cl = ac.Ix * pDot / (qS * ac.b) - a.M[0] / (qS * ac.b), Cn = ac.Iz * rDot / (qS * ac.b) - (a.M[2] + (wheelTurn || 0)) / (qS * ac.b);
    const det = ac.Clda * ac.Cndr - ac.Cldr * ac.Cnda;
    const da = (Cl * ac.Cndr - ac.Cldr * Cn) / det, dr = (ac.Clda * Cn - ac.Cnda * Cl) / det;

    const move = (n, v, lim) => { const o = this.out[n], s = LAW.SLEW * dt; v = clamp(v, -lim, lim); return clamp(v, o - s, o + s); };
    this.out = { de: move("de", de, LIMITS.de * D2R), da: move("da", da, LIMITS.da * D2R), dr: move("dr", dr, LIMITS.dr * D2R), steer };
    return this.out;
  }

  // elevator for a wanted pitch rate; M0 has the aircraft's own moments, Fmain the load on the main wheels behind the CG
  pitch(x, a, qS, q, m, Fmain, brake = 0) {
    let [arm, , z] = GEAR.points[1].r;                                                          // wheels behind the CG push the nose down, wheels ahead of it up
    const s = Math.sin(m.theta), k = Math.cos(m.theta), mu = GEAR.mu_roll + GEAR.mu_brake * brake; arm = arm * k + z * s - mu * (z * k - arm * s);   // nose up, the wheels come forward under the CG; their friction holds the nose down
    const ac = AC, gear = Fmain * arm;
    return (ac.Iy * LAW.K_q * (q - x[7]) - a.M[1] - gear) / (qS * ac.c * ac.Cmde);
  }
}

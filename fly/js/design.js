// Loads an aircraft designed in Wingwright (js/flysim.js one folder up) from the
// page link, #design=<base64url JSON>, and turns it into the setup setAircraft() needs. The link can be
// edited by anyone, so every number is range-checked; anything missing or implausible rejects the design.
// No DOM: used by main.js and tested in Node (tests/js/check_design.mjs).
import { G0, NAVION } from "./physics.js";
import { scaledGains } from "./autopilot.js";
import { OUTSIDE } from "./touch.js";

const D2R = Math.PI / 180;
const MAX_LINK = 20000;
// Accepted range of every number in the record. Wide on purpose: the hangar can build aircraft that fly badly, and those
// must arrive here as they are. Outside are only numbers no aircraft with a wing and a tail has (tests/any_design.mjs).
const R = {
  m: [100, 8e4], Ix: [30, 6e6], Iy: [30, 6e6], Iz: [30, 6e6], S: [2, 150], b: [3, 45], c: [0.2, 6], CLmax: [0.3, 5],
  aero: {
    CL0: [-1, 2], CLa: [1, 12], CLq: [-60, 250], CLadot: [-5, 40], CLde: [0, 3], CDp: [0.005, 0.3], K: [0.003, 2.5],
    Cm0: [-3, 3], Cma: [-90, 30], Cmq: [-2500, 0], Cmadot: [-200, 0], Cmde: [-35, -0.02],
    CYb: [-4, 0], CYp: [-2, 2], CYr: [-2, 4], CYdr: [0, 2], Clb: [-1, 1], Clp: [-1.5, -0.05], Clr: [-1, 1.5], Clda: [-1, -0.01], Cldr: [-0.5, 0.5],
    Cnb: [-0.5, 1], Cnp: [-1, 1], Cnr: [-4, 0.1], Cnda: [-0.2, 0.2], Cndr: [-1, -0.001],
  },
  geom: {
    xNose: [0.3, 20], L: [2, 45], w: [0.4, 4], xWing: [-5, 5], taper: [0.05, 1.5], dihedral: [-15, 20], inc: [-10, 15],
    xTail: [-20, -0.5], hArea: [0.1, 40], hSpan: [0.3, 20], vArea: [0.1, 30], vHeight: [0.2, 8], propD: [0.5, 5],
  },
};
const ok = (v, [lo, hi]) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const list = (a, n, r) => Array.isArray(a) && a.length === n && a.every(v => ok(v, r));
const listOrNull = (a, n, r) => Array.isArray(a) && a.length === n && a.every(v => v === null || ok(v, r));
const rising = a => a.every((v, i) => i === 0 || v > a[i - 1]);

// where the hangar draws the parts, below the centre of gravity [m], and what the picture needs: optional for links made before 26 Dec 2026
const PLACE = { zWing: [-5, 4], zTail: [-4, 4], zFin: [-14, 3], zBelly: [0, 4] }, SHAPE = { washout: [-10, 10], hTc: [0.03, 0.3], vTc: [0.03, 0.3] };
const FLAPS = { dCL: [0, 3], cdTO: [0, 0.2], cdL: [0, 0.4] };     // optional: links made before the simulator had flaps lack it

// strength of the wing, optional too: [up, down] load factors, speeds [m/s EAS], bending [Hz] and wing-tip movement per g [m]
const STRUCT = { limit: [[1, 20], [-15, 0]], breaks: [[0.05, 1e3], [-1e3, -1e-6]], vd: [10, 450], hz: [0.1, 1e3], tip: [-10, 10] };

// only the ready aircraft bring these: control travel [deg], thrust lag [s], air brake drag, Mach number of the drag rise
const EXTRA = { spool: [0.05, 10], brake: [0, 0.3], takeoffFlap: [0, 2], engines: [1, 4] };
const KINDS = ["prop", "warbird", "turboprop", "jet", "glider"];
/** Aircraft that come with the simulator, by the name in the link (#aircraft=c101). */
export const READY = Object.fromEntries(["c101", "c172p", "dr400", "cub", "dhc6", "ask21", "spitfire", "p51d", "f16", "a320"].map(k => [k, `aircraft/${k}.json`]));

/** Where Wingwright lives; every link to it on the page uses this. */
export const WINGWRIGHT = "../";

/** Design record from location.hash: null when there is none; throws with a readable reason when it is bad. */
export function readDesign(hash) {
  const h = /^#design=([A-Za-z0-9_-]+)$/.exec(hash || "");
  if (!h) { if (/^#design=/.test(hash || "")) throw new Error("the link is damaged"); return null; }
  if (h[1].length > MAX_LINK) throw new Error("the link is too long");
  let d;
  try { d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(h[1].replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)))); }
  catch { throw new Error("the link is damaged or incomplete"); }
  check(d);
  return d;
}

const COLOUR = /^#[0-9a-f]{6}$/i;
/** A paint job (js/livery.js one folder up), or the two colours that older links carry. Unknown themes are drawn as the plain one. */
const painted = p => Array.isArray(p) ? p.length === 2 && p.every(c => COLOUR.test(c))
  : !!p && /^[a-z]{1,20}$/.test(p.theme) && Array.isArray(p.colors) && p.colors.length > 0 && p.colors.length <= 6 && p.colors.every(c => COLOUR.test(c)) && (p.tip === null || COLOUR.test(p.tip)) && /^[a-z]{1,20}$/.test(p.finish);

export function check(d) {
  const bad = n => { throw new Error(`${n} is missing or outside the range the simulator accepts`); };
  if (!d || d.v !== 1) throw new Error("it was made by a different version of Wingwright");
  for (const [k, r] of Object.entries(R)) {
    if (Array.isArray(r)) { if (!ok(d[k], r)) bad(k); } else for (const [n, q] of Object.entries(r)) if (!d[k] || !ok(d[k][n], q)) bad(`${k}.${n}`);
  }
  const t = d.thrust, g = d.gear, p = d.predict;
  if (!t || !Array.isArray(t.h) || !Array.isArray(t.V) || t.h.length < 2 || t.V.length < 2 || t.h.length > 20 || t.V.length > 60) bad("thrust");
  if (!list(t.h, t.h.length, [-500, 16000]) || !rising(t.h) || !list(t.V, t.V.length, [0, 700]) || !rising(t.V)) bad("thrust");
  if (!Array.isArray(t.T) || t.T.length !== t.h.length || !t.T.every(row => list(row, t.V.length, [-4e5, 4e5]))) bad("thrust");
  if (!g || !list(g.nose, 2, [-15, 20]) || !list(g.main, 3, [-5, 8]) || (g.tail ? g.nose[1] < 0.05 || g.nose[0] > -1 || g.main[0] < 0.1 : g.nose[1] < 0.3 || g.nose[0] < 0.2 || g.main[0] > -0.1) || g.main[1] < 0.3 || g.main[2] < 0.3) bad("gear");
  if (!p || !Array.isArray(p.h) || p.h.length < 2 || !list(p.h, p.h.length, [-500, 16000]) || !rising(p.h)) bad("predict");
  if (!listOrNull(p.roc, p.h.length, [-50, 300]) || !listOrNull(p.vy, p.h.length, [5, 700]) || !listOrNull(p.vmax, p.h.length, [5, 700]) || !listOrNull(p.toRoll, p.h.length, [1, 1e5])) bad("predict");
  if (d.flaps) for (const [n, r] of Object.entries(FLAPS)) if (!ok(d.flaps[n], r)) bad(`flaps.${n}`);
  if (d.flaps && d.flaps.dCLmax !== undefined && !ok(d.flaps.dCLmax, [0, 3])) bad("flaps.dCLmax");
  if (d.geom.surf && !(list(d.geom.surf, 5, [0.05, 1]) && d.geom.surf[1] > d.geom.surf[0])) bad("geom.surf");
  if (d.geom.low !== undefined && !(Array.isArray(d.geom.low) && d.geom.low.length > 1 && d.geom.low.length <= 16 && d.geom.low.every(q => list(q, 3, [-30, 20])))) bad("geom.low");
  for (const [n, r] of Object.entries(PLACE)) if (d.geom[n] !== undefined && !ok(d.geom[n], r)) bad(`geom.${n}`);
  const f = d.shape;
  if (f && (!Object.entries(SHAPE).every(([n, r]) => ok(f[n], r)) || !/^\d{4}$/.test(f.naca) || typeof f.foil !== "string" || f.foil.length > 600 || !(f.paint === null || painted(f.paint)))) bad("shape");
  if (p && p.helix !== undefined && !ok(p.helix, [0.005, 0.6])) bad("predict.helix");
  if (d.struct) for (const [n, r] of Object.entries(STRUCT)) if (Array.isArray(r[0]) ? !Array.isArray(d.struct[n]) || !r.every((q, i) => ok(d.struct[n][i], q)) : !ok(d.struct[n], r)) bad(`struct.${n}`);
  if (d.struct && !(d.struct.vf === null || ok(d.struct.vf, [5, 1000]))) bad("struct.vf");
  if (d.cruise && !(ok(d.cruise.h, [0, 14000]) && ok(d.cruise.V, [10, 330]))) bad("cruise");
  if (d.limits && !["de", "da", "dr"].every(k => ok(d.limits[k], [5, 45]))) bad("limits");
  for (const [k, r] of Object.entries(EXTRA)) if (d[k] !== undefined && !ok(d[k], r)) bad(k);
  if (d.aero.Mcr !== undefined && !ok(d.aero.Mcr, [0.4, 1])) bad("aero.Mcr");
  const w = d.aero.wave; if (w !== undefined && !(Array.isArray(w) && w.length > 1 && w.length < 20 && w.every(r => list(r, 2, [0, 5])) && rising(w.map(r => r[0])))) bad("aero.wave");
  if (d.kind !== undefined && !KINDS.includes(d.kind)) bad("kind");
  if (!ok(p.vsEAS, [5, 100]) || !ok(p.vLof, [5, 120])) bad("predict");
}

const densityISA = h => 1.225 * Math.pow(1 - 0.0065 * h / 288.15, G0 / (287.05287 * 0.0065) - 1);

/** Autoland flare for aircraft that come in faster than about 120 kt: it starts higher and pitches more gently, since the path follows the nose later. */
function fastFlare(k, ac) {
  const V = 1.3 * Math.sqrt(2 * ac.W / (1.225 * ac.S * (ac.CLmax + (ac.flaps ? ac.flaps.dCLmax ?? ac.flaps.dCL : 0)))), s = Math.max(1, V / 62);
  return { ...k, H_RETARD: k.H_RETARD + 20 * (s - 1), H_FLARE: k.H_FLARE * s * s, K_vf: k.K_vf / (s * s), K_ivf: k.K_ivf / (s * s), TH_RATE_F: k.TH_RATE_F / (s * s) };
}

/** Everything the simulator needs to fly the record. */
export function setupDesign(d) {
  const a = d.aero, g = d.geom;
  const ac = { ...a, m: d.m, W: d.m * G0, S: d.S, b: d.b, c: d.c, Ix: d.Ix, Iy: d.Iy, Iz: d.Iz, Ixz: 0, CLmax: d.CLmax, flaps: d.flaps && d.flaps.dCL > 0 ? { ...d.flaps } : null, CDbrake: d.brake || 0 };
  // Stall angle: where the lift with the elevator that trims it reaches Wingwright's trimmed CL,max, so the
  // 1 g stall speed is Wingwright's. Inverted stall at -0.8 CL,max (assumed).
  const slope = a.CLa - a.CLde * a.Cma / a.Cmde;
  ac.alphaStall = (d.CLmax - a.CL0 + a.CLde * a.Cm0 / a.Cmde) / slope;
  ac.alphaStallNeg = (-0.8 * d.CLmax - a.CL0) / a.CLa;
  if (!(ac.alphaStall > 2 * D2R && ac.alphaStall < 40 * D2R)) throw new Error("its stall angle is not plausible");
  // thrust table on ascending density
  const order = d.thrust.h.map((_, i) => i).reverse();
  ac.thrustTable = { rho: order.map(i => densityISA(d.thrust.h[i])), V: d.thrust.V, T: order.map(i => d.thrust.T[i]) };
  const at36 = d.thrust.V.reduce((k, v, i) => (Math.abs(v - 36) < Math.abs(d.thrust.V[k] - 36) ? i : k), 0);
  ac.Tref = Math.max(d.thrust.T[0][at36], 100);
  const ref = { ...NAVION, Tref: 2900 };        // Navion full-throttle thrust at 36 m/s (physics.js thrust())

  // struts and tyres of the Navion, scaled with weight (static deflection and damping ratio unchanged)
  const f = d.m / NAVION.m, [xn, zn] = d.gear.nose, [xm, ym, zm] = d.gear.main;
  const rest = d.gear.tail ? Math.atan((zm - zn) / (xm - xn)) : 0;                // on a tail wheel the aircraft stands nose up
  const gear = [
    { name: "nose", r: [xn, 0, zn], k: 40e3 * f, c: 4.0e3 * f, steer: d.gear.tail ? -1 : 1, brake: false },          // the third wheel, on some aircraft at the tail
    { name: "left", r: [xm, -ym, zm], k: 70e3 * f, c: 7.0e3 * f, steer: false, brake: true },
    { name: "right", r: [xm, ym, zm], k: 70e3 * f, c: 7.0e3 * f, steer: false, brake: true },
  ];
  if (rest || 0.7 * zm > 0.9 * ym) gear.forEach(k => { k.slip = 0.1; });          // tail wheel, or a narrow track that full sideways grip would tip over: grip builds up to about 6 degrees of slip (assumed)
  const zWing = g.zWing ?? (g.high ? -0.85 : 0.40) * g.w, zTip = zWing - d.b / 2 * Math.tan(g.dihedral * D2R);
  const frame = [[g.xNose, 0, 0.1], [g.xNose - g.L, 0, g.zTail ?? -0.15 * g.w], [g.xWing, -d.b / 2, zTip], [g.xWing, d.b / 2, zTip], [g.xNose - g.L, 0, g.zFin ?? -0.3 * g.w - g.vHeight]];
  // The underside as the hangar draws it. A link made before 30 Dec 2026 has only the belly and the end of the tail cone.
  const zBelly = g.zBelly ?? 0.56 * g.w, zEnd = (g.zTail ?? -0.15 * g.w) + 0.05 * g.w, ct = 2 * d.S / d.b * g.taper / (1 + g.taper), twist = Math.tan((g.inc + (d.shape?.washout ?? -3)) * D2R), low = (g.low || [[g.xNose - 0.05 * g.L, 0, zBelly * 0.6], [1, 0, zBelly], [-1, 0, zBelly], [g.xNose - g.L, 0, zEnd], [g.xTail - 0.7 * g.hArea / g.hSpan, g.hSpan / 2, zEnd]]);
  const outside = OUTSIDE[d.model] || { stand: [...low, ...[[0.24, 0.01], [0.08, 0.04], [-0.72, 0.01]].map(([x, z]) => [g.xWing + x * ct, d.b / 2, zTip + (z - x * twist) * ct])], belly: null };
  const limits = d.limits || { de: 28, da: 20, dr: 16 };    // deg: the Cessna 172 travel Wingwright's estimates assume
  const vs = d.predict.vsEAS;
  // the inputs of the hangar's drawing by their names there
  const [ailIn, ailOut, ailChord, elevChord, rudChord] = g.surf || [0.54, 0.95, 0.26, 0.4, 0.4], pic = d.shape || { naca: "2412", foil: "", washout: -3, hTc: 0.12, vTc: 0.12, paint: null };
  const shape = d.model ? null : {
    fusLength: g.L, fusWidth: g.w, wingMount: g.high ? "high" : "low", struts: !!g.struts, area: d.S, span: d.b, taper: g.taper, xWing: g.xNose - g.xWing, hArm: g.xWing - g.xTail, dihedralDeg: g.dihedral, incidenceDeg: g.inc, washoutDeg: pic.washout,
    naca: pic.naca, foil: pic.foil, hArea: g.hArea, hSpan: g.hSpan, hTc: pic.hTc, vArea: g.vArea, vHeight: g.vHeight, vTc: pic.vTc, propDiam: g.propD, gearDA: d.gear.retract ? 0 : 1, ailIn, ailOut, ailChord, elevChord, rudChord, paint: pic.paint, xCG: g.xNose,
  };
  return {
    ac, gear, frame, outside, limits, shape, geom: { ...g, zWing, S: d.S, b: d.b }, name: String(d.name || "Wingwright design").slice(0, 80), predict: d.predict, cruise: d.cruise || null, retract: !!d.gear.retract, jet: !!d.jet, kind: d.kind || (d.jet ? "jet" : "prop"), engines: d.engines || 1, look: d.look || null, rest, takeoffFlap: d.takeoffFlap || 0, model: READY[d.model] ? d.model : null, spool: d.spool || 0, airbrake: !!d.brake,
    strength: d.struct ? { limit: d.struct.limit, breaks: d.struct.breaks, where: [0, 1].map(i => String(d.struct.where?.[i] ?? "the wing").slice(0, 60)), vd: d.struct.vd, vf: d.struct.vf, hz: d.struct.hz, tip: d.struct.tip } : null,
    editUrl: WINGWRIGHT + (/^#p=[\w.%&=+*-]*$/.test(d.link || "") ? d.link : ""),
    gains: fastFlare(scaledGains(ref, ac), ac), lim: { de: limits.de * D2R, da: limits.da * D2R, dr: limits.dr * D2R }, mainGear: [gear[1].r, gear[2].r],
    lever: Math.min(1, 0.4 * ac.W / ac.Tref),                 // a powerful engine needs a finer hand
    vApp: 1.3 * vs, vRotate: d.predict.vLof,    // m/s EAS, flaps up
  };
}

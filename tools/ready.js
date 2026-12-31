/*
 * Flight models of the ready aircraft in the simulator: writes fly/aircraft/<name>.json, in the format of js/flysim.js.
 * Run: node tools/ready.js [name ...]        (the C-101 has its own file, tools/c101.js)
 *
 * Every aircraft is a list of published figures (`from` names the source of each) and of measurements on its 3D model.
 * Calculated from them here:
 *   - stability and control from the panel model (js/lattice.js), with the centre of gravity at its published place;
 *   - the parasite drag that makes the published top speed come out with the published power;
 *   - the largest lift from the published stall speeds;
 *   - for wings up to about ten tonnes, a wing structure that carries the published load factors (js/structure.js), and from
 *     it how it bends, flutters and breaks. Wooden and fabric-covered wings and the heavy ones are taken to break at 1.5
 *     times the limit load, the usual factor;
 *   - the induced drag that makes the published climb come out (Oswald factor kept between 0.6 and 0.95).
 * Assumed: NACA 24xx in place of a wing section Wingwright does not know, propeller efficiency (0.87 at speed, 0.57 standing still; fixed-pitch propellers: js/physics.js, less
 * `loss` standing still for the cowling behind them), how jet thrust falls with speed and
 * height, radii of gyration where no inertias are published, drag of flaps and air brakes, incidence of the tailplane.
 * The table this prints compares published climb, take-off and stall with what the finished model does.
 */
'use strict';
const fs = require('fs'), path = require('path'), js = (f) => require(path.join(__dirname, '../js', f));
const W = js('physics.js'), P = js('presets.js'), A = js('analysis.js'), L = js('lattice.js');
const G0 = 9.80665, KT = 0.514444, D2R = Math.PI / 180, HP = 745.7, LB = 0.45359, FT = 0.3048, FPM = 0.00508, MPH = 0.44704, KMH = 1 / 3.6, SLUG = 1.35582;

const table = (t) => (x) => { let i = 1; if (x <= t[0][0]) return t[0][1]; while (i < t.length && x > t[i][0]) i++; if (i === t.length) return t[i - 1][1]; const [a, b] = t[i - 1], [c, d] = t[i]; return b + (d - b) * (x - a) / (c - a); };
/** Piston engine without a supercharger: Gagg and Ferrar's fall of power with density. */
const piston = (P0) => (h) => { const s = W.isa(h).rho / 1.225; return P0 * Math.max(0, s - (1 - s) / 7.55); };

const WIKI = 'https://en.wikipedia.org/wiki/';
const AIRCRAFT = {
  c172p: {
    name: 'Cessna 172P Skyhawk', kind: 'prop',
    from: { 'speeds, climb, take-off, weight, power': 'https://172guide.com/models/172P-81.htm', 'wing, tail, controls': 'js/presets.js (Cessna 172S, the same airframe)' },
    m: 2400 * LB, S: 16.17, b: 10.97, len: 8.16, w: 1.12, high: true, struts: true, taper: 0.687, wash: -3, inc: 1.5, naca: '2412', dihedral: 1.73, cg: 0.30,
    tail: { S: 3.35, b: 3.54, inc: -1.8 }, fin: { S: 1.73, h: 1.5 }, surf: [0.54, 0.95, 0.26, 0.4, 0.4], travel: [28, 20, 16],
    look: { eye: [0.36, 0.273, 0.21, -12], cut: [1.6, 3.6], back: 15, props: [[-1.82, -0.154, 0, 0.95, 2]], rpm: [750, 2700] },
    model: { nose: -2.14, wing: 0.23, tail: 4.55, up: -0.3, wheels: [[-1.05, -1.42], [0.59, 1.11, -1.31]] },
    fixed: { P: 160 * HP, rpm: 2700, D: 1.905, pitch: 1.42, loss: 0.2 },
    stall: [51 * KT, 46 * KT], lift: 60 * KT, top: [123 * KT, 0], cruise: [120 * KT, 8000 * FT], vne: 158 * KT, limit: [3.8, -1.52], climb: 700 * FPM, run: 890 * FT, ceiling: 13000 * FT, mat: { stSkin: 0.5, stWeb: 0.5, stCap: 184 },
  },
  dr400: {
    name: 'Robin DR400/180 Régent', kind: 'prop',
    from: { 'speeds, climb, take-off, centre of gravity, load factors': 'https://cockpitseeker.com/wp-content/uploads/goodies/ac/DR400/POH_DR400-180.pdf', 'top speed, size': WIKI + 'Robin_DR400' },
    m: 1100, S: 14.2, b: 8.72, len: 6.96, w: 1.14, taper: 0.75, wash: -2, inc: 2, naca: '2412', dihedral: 7, wood: true, cg: 0.29,
    tail: { S: 2.88, b: 3.3, inc: -1 }, fin: { S: 1.35, h: 1.25 }, surf: [0.63, 0.99, 0.25, 0.95, 0.5], travel: [15, 18, 25],
    look: { eye: [-1.2, 0.555, 0.195, -13], cut: [1.7, 1.6], back: 14, props: [[-3.15, 0.029, 0, 0.95, 2]], rpm: [750, 2700] },
    model: { nose: -3.48, wing: -1.33, tail: 2.42, up: -0.05, wheels: [[-2.36, -1.18], [-0.83, 1.24, -1.16]] },
    fixed: { P: 180 * HP, rpm: 2700, D: 1.93, pitch: 1.61, loss: 0.1 },
    stall: [105 * KMH, 95 * KMH], lift: 115 * KMH, top: [278 * KMH, 0], cruise: [260 * KMH, 2100], vne: 308 * KMH, limit: [3.8, -1.9], climb: 4.2, run: 315, ceiling: 15500 * FT,
  },
  dhc6: {
    name: 'de Havilland Canada DHC-6-300 Twin Otter', kind: 'turboprop', engines: 2,
    from: { 'size, weight, power, top speed, climb': 'https://aerospaceweb.org/aircraft/commuter/dhc6/', 'stall speeds, speed limits': 'https://www.pprune.org/tech-log/372165-number-twin-otter.html' },
    m: 5670, S: 39.02, b: 19.81, len: 15.77, w: 1.75, high: true, struts: true, taper: 1, wash: 0, inc: 2, naca: '2416', dihedral: 3, cg: 0.33, kv: 22,
    tail: { S: 9.1, b: 6.5, inc: -1 }, fin: { S: 7.6, h: 3.4 }, surf: [0.62, 0.97, 0.22, 0.42, 0.4], travel: [22, 18, 18],
    look: { eye: [-3.15, 0.76, 0.46, -13], cut: [3.6, 5.2], back: 28, props: [[-2.74, 1.012, 2.857, 1.29, 3], [-2.74, 1.012, -2.857, 1.29, 3]], rpm: [1200, 2110] },
    model: { nose: -5.49, wing: -0.65, tail: 7.05, up: 0.25, wheels: [[-4.47, -1.80], [0.08, 1.9, -1.84]] },
    power: (h) => 2 * 620 * HP * Math.min(1, Math.pow(W.isa(h).rho / W.isa(3200).rho, 0.75)), D: 2.59, discs: 2,        // flat rated: full power up to about 3,200 m
    stall: [73 * KT, 56 * KT], lift: 78 * KT, top: [215 * MPH, 10000 * FT], cruise: [170 * KT, 10000 * FT], vne: 166 * KT / 0.9, limit: [3.17, -1.27], climb: 1600 * FPM, ceiling: 26700 * FT,
  },
  cub: {
    name: 'Piper J-3C-65 Cub', kind: 'prop', third: 'tail',
    from: { 'speeds, climb, size, weight': 'https://www.univair.com/content/PIP_SM041.pdf', power: 'https://www.aopa.org/go-fly/aircraft-and-ownership/aircraft-guide/aircraft/piper-j-3-cub' },
    m: 1220 * LB, S: 16.58, b: 10.74, len: 6.83, w: 0.72, high: true, struts: true, taper: 1, wash: -2, inc: 1.5, naca: '4412', dihedral: 1, wood: true, cg: 0.28,
    tail: { S: 2.28, b: 2.92, inc: -2 }, fin: { S: 0.98, h: 1.35 }, surf: [0.39, 0.89, 0.25, 0.42, 0.55], travel: [27, 18, 28],
    look: { eye: [0.98, -0.2, 0, -4], cut: [1.5, 3.4], back: 14, props: [[-1.385, -0.508, 0, 0.94, 2]], rpm: [650, 2350] },
    model: { nose: -1.45, wing: 0.38, tail: 4.40, up: -0.55, wheels: [[5.15, -0.72], [0.03, 0.9, -1.88]] },
    fixed: { P: 65 * HP, rpm: 2300, D: 1.83, pitch: 1.07, loss: 0.33 },
    stall: [38 * MPH, null], lift: 42 * MPH, top: [87 * MPH, 3000 * FT], cruise: [75 * MPH, 3000 * FT], vne: 122 * MPH, limit: [3.8, -1.52], climb: 450 * FPM, ceiling: 11500 * FT,
  },
  spitfire: {
    name: 'Supermarine Spitfire Mk IIa', kind: 'warbird', third: 'tail',
    from: { 'size, weight, power, top speed, climb (P7280)': WIKI + 'Comparison_of_Supermarine_Spitfire_variants', 'centre of gravity, tail, largest lift (Mk VA)': 'https://ntrs.nasa.gov/api/citations/19930092582/downloads/19930092582.pdf', 'diving speed limit (Mk IX)': 'https://forum.il2sturmovik.com/applications/core/interface/file/attachment.php?id=44986' },
    m: 2799, S: 22.5, b: 11.23, len: 9.12, w: 0.95, taper: 0.45, wash: -2.25, inc: 2, naca: '2412', dihedral: 6, cg: 0.314, kv: 55,
    tail: { S: 20.1 * FT * FT + 13.25 * FT * FT, b: 10.5 * FT, inc: 0 }, fin: { S: (4.61 + 8.38) * FT * FT, h: 1.66 }, surf: [0.55, 0.87, 0.22, 0.4, 0.55], travel: [24, 22, 26],
    look: { eye: [3.88, 0.5265, 0, -12], cut: [1.8, 6.6], back: 17, props: [[0.4, 0, 0, 1.72, 3, 1]], rpm: [600, 1430] },
    model: { nose: 0, wing: 2.42, tail: 8.0, up: -0.3, wheels: [[8.49, -0.63], [2.20, 0.87, -2.01]] },
    power: table([[0, 1010 * HP], [3734, 1135 * HP], [5349, 1060 * HP], [7600, 760 * HP], [10500, 460 * HP], [12000, 330 * HP]]), D: 3.27, discs: 1,           // +9 lb/in2 from the published 1,135 hp at 3,734 m
    stall: [null, null], CL: [1.23, 1.68], lift: 90 * MPH, top: [354 * MPH, 5349], cruise: [280 * MPH, 4500], vne: 450 * MPH, limit: [8, -4], climb: 2995 * FPM, climbAt: 10000 * FT, ceiling: 37600 * FT,
  },
  p51d: {
    name: 'North American P-51D Mustang', kind: 'warbird', third: 'tail',
    from: { 'size, weight, power, speeds, climb, drag': WIKI + 'P-51', 'stall with flaps, take-off speed': 'https://avialogs.com/text-versions/an-01-60je-1-pilot-s-handbook-for-models-p-51d-and-k-series-airplanes-text-version' },
    m: 9200 * LB, S: 21.8, b: 11.28, len: 9.83, w: 0.95, taper: 0.46, wash: -2, inc: 1, naca: '2412', dihedral: 5, cg: 0.265,
    tail: { S: 3.9, b: 4.02, inc: 0 }, fin: { S: 1.95, h: 1.5 }, surf: [0.59, 0.97, 0.22, 0.38, 0.45], travel: [25, 15, 25],
    look: { eye: [3.29, 0.675, 0, -12], cut: [1.9, 6.0], back: 18, props: [[-0.42, -0.075, 0, 1.74, 4, 1]], rpm: [350, 1437], mp: 61 },
    model: { nose: -0.83, wing: 2.28, tail: 7.35, up: -0.25, wheels: [[6.87, -0.89], [1.91, 1.83, -2.24]] },
    power: table([[0, 1490 * HP], [1900, 1590 * HP], [3110, 1720 * HP], [4700, 1430 * HP], [5900, 1505 * HP], [7600, 1310 * HP], [9200, 1010 * HP], [12000, 610 * HP]]), D: 3.40, discs: 1,         // two-speed supercharger
    stall: [100 * MPH, 94 * MPH], lift: 97 * MPH, top: [440 * MPH, 7600], cruise: [362 * MPH, 7600], vne: 505 * MPH, limit: [7, -3.5], climb: 3200 * FPM, ceiling: 41900 * FT, Mcr: 0.68,
  },
  f16: {
    name: 'General Dynamics F-16C Fighting Falcon', kind: 'jet',
    from: { 'size, weight, thrust, top speeds, load factors': 'https://aerospaceweb.org/aircraft/fighter/f16/', 'drag, largest lift': 'https://archive.aoe.vt.edu/mason/Mason_f/F16S04.pdf', 'centre of gravity, inertias': 'https://ntrs.nasa.gov/search.jsp?R=19800005879 (NASA TP-1538)' },
    // At its published centre of gravity (35 % of the mean chord) the panel model calls it neutral, as the real one is; its
    // computers make it fly like a stable aircraft. Here the centre of gravity sits at 29 % instead, which gives the same feel.
    // Lift and stability do not change with Mach number.
    m: 27100 * LB, S: 27.88, b: 9.14, len: 14.5, w: 1.3, taper: 0.2275, sweep: 32, wash: -3, inc: 0, naca: '2406', dihedral: 0, cg: 0.29, e: 0.85, CDp: 0.0175,
    tail: { S: 5.92, b: 5.6, inc: 0 }, fin: { S: 5.09, h: 3.0 }, surf: [0.35, 0.78, 0.23, 0.95, 0.3], travel: [25, 21.5, 30], inertia: [9496 * SLUG, 55814 * SLUG, 63100 * SLUG],
    look: { eye: [-3.99, 0.862, 0, -9], cut: [1.7, 2.6], back: 26 },
    model: { nose: -8.41, wing: -1.55, tail: 4.05, up: 0, wheels: [[-3.02, -1.93], [0.56, 1.23, -1.81]] },
    wave: [[0, 0], [0.85, 0], [0.95, 0.007], [1.02, 0.021], [1.1, 0.0275], [1.3, 0.0265], [1.6, 0.0235], [2, 0.0215], [2.5, 0.02]],
    // full afterburner; the lever is proportional to thrust, so the burner lights at 0.61, dry thrust over full thrust
    thrust: (V, h) => { const i = W.isa(h), M = V / i.a; return 116e3 * Math.pow(i.rho / 1.225, 0.8) * (M < 1 ? 1 + 0.07 * M + (0.05 + 0.4 * (1 - i.rho / 1.225)) * M * M : Math.min(1.12 + 0.4 * (1 - i.rho / 1.225) + 0.55 * (M - 1) * (1 - i.rho / 1.225), 2)); },
    CL: [1.6, 1.8], lift: 165 * KT, top: [915 * MPH, 0], cruise: [490 * KT, 36000 * FT], vne: 800 * KT, limit: [9, -3], ceiling: 50000 * FT, spool: 1.1, brake: 0.06, hz: 6, tip: 0.02,
  },
  a320: {
    name: 'Airbus A320-200', kind: 'jet', engines: 2,
    from: { 'size, weight, thrust, speeds': 'https://booksite.elsevier.com/9780340741528/appendices/data%2Da/table-1/table.htm', 'clean stall speed, take-off speed': 'https://aircraftinvestigation.info/airplanes/Airbus_A320-200_V2500.html', 'inertias in roll and pitch': 'https://github.com/legoboyvdlp/A320-family' },
    m: 64500, S: 122.4, b: 33.91, len: 37.57, w: 3.95, taper: 0.24, sweep: 25, wash: -4, inc: 3, naca: '2412', dihedral: 5, cg: 0.33, e: 0.8,
    tail: { S: 31, b: 12.45, inc: -1 }, fin: { S: 21.5, h: 6.26 }, surf: [0.78, 0.96, 0.25, 0.35, 0.3], travel: [28, 25, 25], inertia: [709691 * SLUG, 1837076 * SLUG],
    look: { eye: [-16.193, 1.403, 0.45, -13], cut: [7.2, 11.5], back: 62, closed: true,
      // corners of the windscreen openings on one side, measured on the model: it has no glass there (fly/js/fgmodel.js panes)
      panes: [[[-17.372, 1.124, 0.153], [-16.942, 1.171, 0.869], [-16.906, 1.195, 0.893], [-16.519, 1.641, 0.783], [-16.965, 1.601, 0.021], [-17.41, 1.155, 0.02]],
        [[-16.483, 1.639, 0.826], [-16.857, 1.206, 0.939], [-16.836, 1.155, 0.987], [-16.345, 1.056, 1.32], [-16.169, 1.056, 1.389], [-16.142, 1.082, 1.381], [-16.142, 1.603, 1.032], [-16.177, 1.64, 0.988]],
        [[-16.064, 1.056, 1.428], [-15.526, 1.074, 1.603], [-15.512, 1.501, 1.341], [-15.652, 1.638, 1.2], [-16.06, 1.64, 1.042], [-16.091, 1.604, 1.053], [-16.091, 1.083, 1.4]]] },
    model: { nose: -18.8, wing: -6, tail: 15.4, up: -0.2, wheels: [[-13.65, -3.48], [-1.13, 3.87, -3.58]] },
    thrust: (V, h) => { const i = W.isa(h), M = V / i.a; return 2 * 111200 * Math.pow(i.rho / 1.225, 0.7) * (1 - 0.95 * M + 0.32 * M * M); }, Mcr: 0.755,
    // the published clean stall speed (165 kt) is taken at the largest weight, 73.5 t, the one with flaps (109 kt) at the largest landing weight
    // slats: the wing stalls later, so the largest lift grows by more than the lift at a given angle (0.7 puts the nose about 1 deg up on approach)
    CL: [1.335, 2.68], lift: 149 * KT, top: [487 * KT, 28000 * FT], cruise: [448 * KT, 37000 * FT], vne: 381 * KT, limit: [2.5, -1], ceiling: 11900, spool: 2.2, brake: 0.045, flapCD: { dCL: 0.7, dCLmax: 1.345, cdTO: 0.02, cdL: 0.075 }, takeoffFlap: 1, hz: 3, tip: 0.8,
  },
  ask21: {
    name: 'Schleicher ASK 21', kind: 'glider',
    from: { all: WIKI + 'Schleicher_ASK_21' },
    m: 600, S: 17.95, b: 17, len: 8.35, w: 0.7, taper: 0.42, wash: -2, inc: 3, naca: '4415', dihedral: 4, cg: 0.32, e: 0.93, wood: true, glide: 34,
    tail: { S: 1.92, b: 3.02, inc: 0 }, fin: { S: 1.35, h: 1.4 }, surf: [0.61, 0.94, 0.2, 0.3, 0.3], travel: [23, 20, 30],
    look: { eye: [-2.56, 0.95, 0, -9], cut: [1.6, 2.6], back: 18 },
    model: { nose: -4.19, wing: -1.35, tail: 3.45, up: 0.62, wheels: [[-3.27, 0.08], [-1.01, 0.9, 0.0]] },          // one main wheel in the middle; the track of 1.8 m stands in for the helper at the wing tip
    thrust: () => 0, stall: [65 * KMH, null], lift: 75 * KMH, top: [250 * KMH, 0], cruise: [90 * KMH, 1500], vne: 280 * KMH, limit: [6.5, -4], ceiling: 6000, brake: 0.1, hz: 2.6, tip: 0.12,
  },
};

function build(key) {
  const a = AIRCRAFT[key], M = a.model, mac = 2 / 3 * (2 * a.S / (a.b * (1 + a.taper))) * (1 + a.taper + a.taper ** 2) / (1 + a.taper), yMac = a.b / 6 * (1 + 2 * a.taper) / (1 + a.taper), sweep = Math.tan((a.sweep || 0) * D2R);
  const xCG = M.wing + yMac * sweep + (a.cg - 0.25) * mac, cg = xCG - M.nose, W0 = a.m * G0, q0 = 0.5 * 1.225, [elev, ail, rud] = a.travel, F = a.fixed || { P: 1e6, rpm: 1500, D: 2.5, pitch: 3 };
  // the same aircraft as a Wingwright design, for its engines of analysis
  const base = (h, V) => Object.assign({}, P[a.high ? 'trainer4' : 'tourer'], {
    name: a.name, wingMount: a.high ? 'high' : 'low', struts: !!a.struts, span: a.b, area: a.S, taper: a.taper, sweepDeg: a.sweep || 0, washoutDeg: a.wash, incidenceDeg: a.inc, naca: a.naca, foil: '', clmax: 1.5, dihedralDeg: a.dihedral,
    xWing: M.wing - M.nose, fusLength: a.len, fusWidth: a.w, hArea: a.tail.S, hSpan: a.tail.b, hArm: M.tail - M.wing, tailIncDeg: a.tail.inc, vArea: a.fin.S, vHeight: a.fin.h,
    ailIn: a.surf[0], ailOut: a.surf[1], ailChord: a.surf[2], elevChord: a.surf[3], rudChord: a.surf[4], elevMax: elev, ailMax: ail, rudMax: rud,
    massEmpty: 0.78 * a.m, massFront: 0.05 * a.m, massRear: 0.04 * a.m, massBag: 0, massFuel: 0.13 * a.m, fuelCap: 0.2 * a.m, massReserve: 0.03 * a.m, mtow: a.m, xEmpty: cg, xFront: cg, xRear: cg, xBag: cg, xFuel: cg,
    powerSL: F.P, propDiam: F.D, propPitch: F.pitch, propRpm: F.rpm, propType: 'fixed', altitude: h, cruiseTAS: V,
  }, { stMat: 'al2024', stSkin: 1, stWeb: 1, stCap: 400, stStr: 6, stStrA: 60, stRib: 0.4 }, a.mat);
  let ac = base(a.cruise[1], a.cruise[0]), r = W.analyse(ac), lat = A.lattice(ac, r); const CL = W0 / (0.5 * W.isa(a.cruise[1]).rho * a.cruise[0] ** 2 * a.S), at = L.trim(lat, CL), d = L.derivatives(lat, at);

  // ---- power, thrust, drag
  const area = Math.PI * (a.D || 1) ** 2 / 4 * (a.discs || 1), kProp = (V) => 0.87 - 0.30 * Math.exp(-V / (a.kv || 25));
  const thrust = a.thrust || (a.fixed ? (V, h) => { const i = W.isa(h); return W.propOperate(r.model.prop, F.P, W.pistonLapse(i.rho / 1.225), V, i.rho, 'full').T * (1 - F.loss * Math.max(0, 1 - V / a.top[0])); }
    : (V, h) => { const rho = W.isa(h).rho, Pw = kProp(V) * a.power(h); let v = 20; for (let i = 0; i < 60; i++) { const f = 2 * rho * area * v * (V + v) ** 2 - Pw, g = 2 * rho * area * ((V + v) ** 2 + 2 * v * (V + v)); v = Math.max(0.01, v - f / g); } return Pw / (V + v); });
  const ar = a.b * a.b / a.S, MCR = a.Mcr || 0, wave = a.wave ? table(a.wave) : (m) => (MCR ? 20 * Math.max(0, m - MCR) ** 4 : 0), [vTop, hTop] = a.top, Q = (V, h) => 0.5 * W.isa(h).rho * V * V * a.S;
  let e, K, CDp; const polar = (oswald) => { e = oswald; K = 1 / (Math.PI * ar * e); CDp = a.CDp || (a.glide ? 1 / (4 * K * a.glide ** 2) : 0) || thrust(vTop, hTop) / Q(vTop, hTop) - K * (W0 / Q(vTop, hTop)) ** 2 - wave(vTop / W.isa(hTop).a); };
  const drag = (V, h) => { const q = Q(V, h), cl = W0 / q; return q * (CDp + K * cl * cl + wave(V / W.isa(h).a)); };
  const lift = (V) => W0 / (q0 * V * V * a.S), CLmax = a.CL ? a.CL[0] : lift(a.stall[0]), CLland = a.CL ? a.CL[1] : a.stall[1] ? lift(a.stall[1]) : CLmax, vs = Math.sqrt(W0 / (q0 * a.S * CLmax));
  const top = a.wave ? 640 : (a.kind === 'prop' ? 1.5 : 1.25) * vTop, V = []; for (let i = 0; i <= 24; i++) V.push(Math.round(top * i / 24)); const H = []; for (let h = 0, dh = a.ceiling > 6500 ? 1500 : 1000; h <= Math.min(a.ceiling + 500, 15000); h += dh) H.push(h);
  const best = (h) => { let roc = -99, vy = null, vmax = null; const v0 = 1.1 * vs * Math.sqrt(1.225 / W.isa(h).rho); for (let v = v0; v < top; v += a.wave ? 1 : 0.25) { const e = (thrust(v, h) - drag(v, h)) * v / W0; if (e > roc) { roc = e; vy = v; } if (e >= 0) vmax = v; } return { roc, vy, vmax }; };
  polar(a.e || 0.95); if (!a.e) for (let lo = 0.6, hi = 0.95, i = 0; i < 12; i++) { polar((lo + hi) / 2); if (best(a.climbAt || 0).roc > a.climb) hi = e; else lo = e; } const env = H.map(best);
  const roll = (h) => { const rho = W.isa(h).rho, vL = a.lift * Math.sqrt(1.225 / rho), CLg = 0.3; let v = 0, x = 0; while (v < vL && x < 9000) { const q = 0.5 * rho * v * v * a.S, acc = (thrust(v, h) - q * (CDp + K * CLg * CLg) - 0.03 * Math.max(0, W0 - q * CLg)) / a.m; if (acc <= 0) return null; v += acc * 0.02; x += v * 0.02; } return x; };

  // ---- structure: the wing that carries the published load factors, then how it bends, flutters and breaks
  const vn = { va: vs * Math.sqrt(a.limit[0]), vc: 0.75 * a.vne, vd: a.vne, nPos: a.limit[0], nNeg: a.limit[1], gust: { vc: { up: Math.min(3.5, a.limit[0]), down: Math.max(-1.5, a.limit[1]) } } }, rs = Object.assign({}, r, { vn });
  let struct, X = null; if (a.wood || a.m > 10000) { X = A.forFlight(ac, rs, { lat }); struct = { limit: a.limit, breaks: a.limit.map((n) => 1.5 * n), where: ['the main spar', 'the main spar'], vd: a.vne, vf: null, hz: a.hz || 8, tip: a.tip || 0.02 }; }
  else { let step, it = A.size(ac, rs); do step = it.next(); while (!step.done); if (!step.value) throw new Error(key + ': no wing found'); ac = Object.assign({}, ac, step.value.set); X = A.forFlight(ac, rs, { lat }); struct = Object.assign({}, X.struct, { limit: a.limit, breaks: X.struct.breaks.map((n) => n * a.limit[0] / X.struct.limit[0]) }); }

  const T4 = W.analyse(P.trainer4), rig = js('flysim.js').record(W, P.trainer4, T4, { name: '', link: '' }).aero.Clda / (-L.derivatives(A.lattice(P.trainer4, T4), {}).Clda);
  const R = a.gyration || (a.kind === 'prop' ? [0.202, 0.319] : [0.23, 0.33]), I = a.inertia || [a.m * (a.b * R[0] / 2) ** 2, a.m * (a.len * R[1] / 2) ** 2], Iz = I[2] || 0.97 * (I[0] + I[1]);
  const alpha0 = at.alpha, Clda = -Math.abs(d.Clda) * rig, x = (m) => xCG - m, z = (y) => M.up - y + 0.06, [n, mw] = M.wheels, tipX = M.wing - M.nose;                 // 0.06 m: how far the struts give under the weight
  const out = {
    v: 1, name: a.name, link: '', model: key, kind: a.kind, engines: a.engines || 1, jet: a.kind === 'jet', m: a.m, Ix: I[0], Iy: I[1], Iz, S: a.S, b: a.b, c: mac,
    aero: { CL0: CL - d.CLa * alpha0, CLa: d.CLa, CLq: d.CLq, CLadot: 0.3 * d.CLq, CLde: d.CLde, CDp, K, Cm0: -d.Cma * alpha0, Cma: d.Cma, Cmq: d.Cmq, Cmadot: 0.4 * d.Cmq, Cmde: d.Cmde,
      CYb: d.CYb, CYp: d.CYp, CYr: d.CYr, CYdr: X.controls.CYdr, Clb: d.Clb, Clp: d.Clp, Clr: d.Clr, Clda, Cldr: X.controls.Cldr, Cnb: d.Cnb, Cnp: d.Cnp, Cnr: d.Cnr, Cnda: Clda * X.controls.yawPerRoll, Cndr: X.controls.Cndr, ...(MCR ? { Mcr: MCR } : {}), ...(a.wave ? { wave: a.wave } : {}) },
    CLmax, ...(CLland > CLmax ? { flaps: Object.assign({ dCL: CLland - CLmax, cdTO: 0.015, cdL: 0.06 }, a.flapCD) } : {}), thrust: { h: H, V, T: H.map((h) => V.map((v) => thrust(v, h))) }, limits: { de: elev, da: ail, dr: rud }, ...(a.spool ? { spool: a.spool } : {}), ...(a.brake ? { brake: a.brake } : {}), ...(a.takeoffFlap ? { takeoffFlap: a.takeoffFlap } : {}),
    gear: { nose: [x(n[0]), z(n[1])], main: [x(mw[0]), mw[1], z(mw[2])], retract: a.kind === 'warbird' || a.kind === 'jet', ...(a.third ? { tail: true } : {}) },
    geom: { xNose: cg, L: a.len, w: a.w, high: !!a.high, struts: false, xWing: cg - tipX, taper: a.taper, dihedral: a.dihedral, inc: a.inc, xTail: cg - (M.tail - M.nose), hArea: a.tail.S, hSpan: a.tail.b, vArea: a.fin.S, vHeight: a.fin.h, propD: Math.min(5, F.D) },
    cruise: { h: a.cruise[1], V: a.cruise[0], a: null },
    predict: { h: H, roc: env.map((e) => e.roc), vy: env.map((e) => e.vy), vmax: env.map((e) => e.vmax), vsEAS: vs, toRoll: H.map((h) => (h > 4000 ? null : roll(h))), vLof: a.lift },
    struct, look: Object.assign({ cg: [xCG, M.up] }, a.look),
  };
  fs.writeFileSync(path.join(__dirname, `../fly/aircraft/${key}.json`), JSON.stringify(out, (k, v) => (typeof v === 'number' ? (Number.isFinite(v) ? +v.toPrecision(5) : null) : v)) + '\n');
  const at0 = best(a.climbAt || 0), t = (V, k = KT) => Math.round(V / k), row = [
    `${key}: CG ${cg.toFixed(2)} m from the nose, static margin ${(100 * d.sm).toFixed(0)} %, main wheels ${(out.gear.main[0]).toFixed(2)} m, height ${out.gear.main[2].toFixed(2)}, CDp ${CDp.toFixed(4)}, e ${e.toFixed(2)}, L/D max ${(1 / (2 * Math.sqrt(CDp * K))).toFixed(1)}, CLmax ${CLmax.toFixed(2)}/${CLland.toFixed(2)}`,
    `   climb ${Math.round(at0.roc / FPM)} ft/min at ${t(at0.vy)} kt (published ${a.climb ? Math.round(a.climb / FPM) : '-'}), take-off run ${roll(0) && Math.round(roll(0))} m (published ${a.run ? Math.round(a.run) : '-'}), stall ${t(vs)} kt, static thrust ${Math.round(thrust(0, 0))} N, climb at ceiling ${Math.round(best(Math.min(a.ceiling, 14000)).roc / FPM)}`,
    `   Cma ${d.Cma.toFixed(2)} Cmde ${d.Cmde.toFixed(2)} Cnb ${d.Cnb.toFixed(3)} Clp ${d.Clp.toFixed(2)} Clda ${Clda.toFixed(3)} trim ${(at.alpha / D2R).toFixed(1)}/${(at.de / D2R).toFixed(1)} deg, wing breaks ${struct.breaks.map((v) => v.toFixed(1))} flutter ${struct.vf && t(struct.vf)} kt, ${struct.hz.toFixed(1)} Hz, tip ${struct.tip.toFixed(3)} m/g`,
  ]; console.log(row.join('\n'));
}
const want = process.argv.slice(2); for (const k of want.length ? want : Object.keys(AIRCRAFT)) build(k);

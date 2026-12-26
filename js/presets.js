/*
 * Starting aircraft. The four-seat trainer is anchored to published Cessna 172S
 * data (POH / type-certificate level figures); the others are illustrative
 * class examples, not data for any specific type.
 * All values SI: m, m^2, kg, W, g/kWh, deg where named *Deg.
 * wingMount and struts only change the 3D drawing, not the physics.
 * Loading stations (x*) are metres aft of the nose; CG limits are % of the wing MAC.
 * Loading and limits of the three illustrative aircraft are illustrative too.
 * fuelCap: usable tank capacity (C172S 53 US gal at 6 lb/gal, POH Section 1; other presets assume the listed fuel is full tanks).
 * Dynamics: dihedralDeg (C172S 1 deg 44 min, from J. McIver's 2003 C172 assessment citing 1956 prototype data; others illustrative); tailIncDeg is assumed,
 * set so that the elevator is near zero at the preset cruise (not a published value); elevChord is
 * the elevator chord / tailplane chord (assumed 0.4); the other control surfaces: ailChord and rudChord likewise (assumed), ailIn the inner
 * end of the ailerons as a share of the semi-span (assumed), elevMax, ailMax, rudMax their travel (UIUC C172 model); rgx, rgy, rgz are Roskam's non-dimensional
 * radii of gyration, I_xx = m (b R_x/2)^2, I_yy = m (L R_y/2)^2, I_zz = m ((b+L)/2 R_z/2)^2,
 * derived from the Cessna 172 inertias 948/1346/1967 slug ft^2 at 2,300 lb (UIUC C172 model)
 * and applied to every preset.
 * st*: wing structure for js/structure.js (material, skin and web thickness mm, front spar cap mm2, stringers a side and their
 * mm2, rib spacing m, strut mm2). Not published values: found by analysis.js size(), the lightest that carries the CS-23 loads.
 * bd*: fuselage structure for js/fuselage.js (material, skin mm, stringers and their mm2, frames and their depth mm, caps of the
 * strong frames mm2, gear travel m, cabin pressure kPa). Not published values either: picked by hand near the lightest body that
 * carries the loads. bdMass: mass a changed body adds to the empty aircraft, kg.
 */
(function (root) {
  'use strict';
  const PRESETS = {
    trainer4: {
      name: 'Cessna 172S Skyhawk (published data)',
      note: 'Span, area, MTOW, power, fuel and NACA 2412 section follow Cessna 172S published data; tail, drag-area and propeller values are estimates.',
      wingMount: 'high', struts: true, 
      span: 11.0, area: 16.17, taper: 0.687, washoutDeg: -3.0, incidenceDeg: 1.5,
      naca: '2412', a0: 5.97, clmax: 1.55, flapDCLmax: 0.6,
      xWing: 2.59, fusLength: 8.28, fusWidth: 1.12,
      hArea: 3.35, hSpan: 3.45, hArm: 4.5, hTc: 0.09,
      vArea: 1.73, vHeight: 1.5, vTc: 0.09,
      gearDA: 0.09, otherDA: 0.209,
      // Loading (POH Section 6). Stations are metres from the nose in this model's frame,
      // x = 1.5604 m + FS(in) x 0.0254: the firewall datum (FS 0) is placed so that the handbook's MAC
      // leading edge (FS 25.90) falls on the model's MAC leading edge. Empty mass and arm are the
      // handbook's sample airplane (1,642 lb at FS 38.12, unusable fuel and full oil included);
      // seats FS 37 and 73, baggage area A FS 95, usable fuel FS 48. Payload: 340 lb front,
      // 194 lb rear, 56 lb baggage, full fuel 53 US gal -> 2,550 lb.
      massEmpty: 744.8, xEmpty: 2.529, massFront: 154.2, xFront: 2.5, massRear: 88, xRear: 3.415,
      massBag: 25.4, xBag: 3.973, massFuel: 144, xFuel: 2.78, fuelCap: 144, massReserve: 22,
      // Normal-category limits (POH Section 2) as % of the model MAC: forward 35.0 in at 1,950 lb or
      // less, straight line to 41.0 in at 2,550 lb; aft 47.3 in at all weights.
      mtow: 1156.7, cgFwdLight: 15.55, massFwdBreak: 884.5, cgFwdMtow: 25.8, cgAft: 36.56,
      powerSL: 134000, propDiam: 1.93, propPitch: 1.524, propRpm: 2700, propType: 'fixed', propBlades: 2, propC75: 0.0768, propAlphaL0Deg: -4.29, bsfc: 274,
      dihedralDeg: 1.73, tailIncDeg: -1.8, elevChord: 0.4, ailChord: 0.26, ailIn: 0.54, rudChord: 0.4, elevMax: 28, ailMax: 20, rudMax: 16,
      rgx: 0.202, rgy: 0.319, rgz: 0.332,
      altitude: 2438.4, cruiseTAS: 61.2, fieldElev: 0,
      stMat: 'al2024', stSkin: 0.5, stWeb: 0.5, stCap: 184, stStr: 5, stStrA: 40, stRib: 0.35, stRibs: 0, stSpars: 2, stFront: 0.25, stRear: 0.7, stStrut: 480,
      bdMat: 'al2024', bdSkin: 0.6, bdStr: 14, bdStrA: 40, bdFrames: 16, bdFrame: 40, bdCap: 100, bdGear: 0.32, bdPress: 0, bdMass: 0,
    },
    trainer2: {
      name: 'Two-seat high-wing trainer (C152-class)',
      note: 'Illustrative two-seat trainer with roughly C152-class size, weight and power.',
      wingMount: 'high', struts: true, 
      span: 10.17, area: 14.9, taper: 0.69, washoutDeg: -3.0, incidenceDeg: 1.5,
      naca: '2412', a0: 5.97, clmax: 1.55, flapDCLmax: 0.6,
      xWing: 2.35, fusLength: 7.3, fusWidth: 1.0,
      hArea: 2.7, hSpan: 3.0, hArm: 4.1, hTc: 0.09,
      vArea: 1.4, vHeight: 1.4, vTc: 0.09,
      gearDA: 0.08, otherDA: 0.11,
      massEmpty: 490, xEmpty: 2.469, massFront: 170, xFront: 2.15, massRear: 0, xRear: 2.75,
      massBag: 10, xBag: 2.95, massFuel: 67, xFuel: 2.45, fuelCap: 67, massReserve: 15,
      mtow: 737, cgFwdLight: 15, massFwdBreak: 590, cgFwdMtow: 22, cgAft: 36,
      powerSL: 82000, propDiam: 1.75, propPitch: 1.37, propRpm: 2550, propType: 'fixed', propBlades: 2, propC75: 0.0768, propAlphaL0Deg: -4.29, bsfc: 280,
      dihedralDeg: 1.0, tailIncDeg: -2.0, elevChord: 0.4, ailChord: 0.26, ailIn: 0.54, rudChord: 0.4, elevMax: 28, ailMax: 20, rudMax: 16,
      rgx: 0.202, rgy: 0.319, rgz: 0.332,
      altitude: 2000, cruiseTAS: 52, fieldElev: 0,
      stMat: 'al2024', stSkin: 0.5, stWeb: 0.5, stCap: 60, stStr: 5, stStrA: 40, stRib: 0.35, stRibs: 0, stSpars: 2, stFront: 0.25, stRear: 0.7, stStrut: 480,
      bdMat: 'al2024', bdSkin: 0.5, bdStr: 12, bdStrA: 35, bdFrames: 15, bdFrame: 40, bdCap: 60, bdGear: 0.3, bdPress: 0, bdMass: 0,
    },
    motorglider: {
      name: 'Touring motor-glider (illustrative)',
      note: 'Illustrative high-aspect-ratio touring motor-glider; not data for any specific type.',
      wingMount: 'low', struts: false, 
      span: 16.6, area: 15.0, taper: 0.45, washoutDeg: -2.0, incidenceDeg: 1.0,
      naca: '4412', a0: 6.0, clmax: 1.6, flapDCLmax: 0.3,
      xWing: 2.45, fusLength: 7.6, fusWidth: 0.95,
      hArea: 1.9, hSpan: 3.0, hArm: 4.3, hTc: 0.10,
      vArea: 1.1, vHeight: 1.3, vTc: 0.10,
      gearDA: 0.03, otherDA: 0.05,
      massEmpty: 560, xEmpty: 2.624, massFront: 180, xFront: 2.1, massRear: 0, xRear: 2.6,
      massBag: 10, xBag: 2.75, massFuel: 58, xFuel: 2.5, fuelCap: 58, massReserve: 12,
      mtow: 808, cgFwdLight: 18, massFwdBreak: 650, cgFwdMtow: 25, cgAft: 40,
      powerSL: 73500, propDiam: 1.7, propPitch: 1.6, propRpm: 2400, propType: 'fixed', propBlades: 2, propC75: 0.0768, propAlphaL0Deg: -4.29, bsfc: 265,
      dihedralDeg: 4.0, tailIncDeg: -1.5, elevChord: 0.4, ailChord: 0.26, ailIn: 0.54, rudChord: 0.4, elevMax: 28, ailMax: 20, rudMax: 16,
      rgx: 0.202, rgy: 0.319, rgz: 0.332,
      altitude: 3000, cruiseTAS: 55, fieldElev: 0,
      stMat: 'carbon', stSkin: 0.5, stWeb: 0.57, stCap: 3724, stStr: 5, stStrA: 40, stRib: 0.35, stRibs: 0, stSpars: 2, stFront: 0.25, stRear: 0.7, stStrut: 480,
      bdMat: 'carbon', bdSkin: 0.6, bdStr: 10, bdStrA: 40, bdFrames: 14, bdFrame: 30, bdCap: 100, bdGear: 0.3, bdPress: 0, bdMass: 0,
    },
    tourer: {
      name: 'Fast retractable tourer (illustrative)',
      note: 'Illustrative six-seat retractable-gear single (Bonanza-class size and power); not data for any specific type.',
      wingMount: 'low', struts: false, 
      span: 10.2, area: 16.8, taper: 0.5, washoutDeg: -3.0, incidenceDeg: 1.0,
      naca: '2415', a0: 5.95, clmax: 1.5, flapDCLmax: 0.7,
      xWing: 2.9, fusLength: 8.4, fusWidth: 1.15,
      hArea: 3.0, hSpan: 3.8, hArm: 4.6, hTc: 0.09,
      vArea: 1.5, vHeight: 1.5, vTc: 0.09,
      gearDA: 0.0, otherDA: 0.12,
      massEmpty: 1050, xEmpty: 3.013, massFront: 170, xFront: 2.45, massRear: 150, xRear: 3.35,
      massBag: 30, xBag: 3.9, massFuel: 210, xFuel: 2.85, fuelCap: 210, massReserve: 35,
      mtow: 1610, cgFwdLight: 14, massFwdBreak: 1290, cgFwdMtow: 22, cgAft: 36,
      powerSL: 224000, propDiam: 2.03, propPitch: 2.03, propRpm: 2700, propCruiseRpm: 2400, propType: 'cs', propBlades: 3, propC75: 0.0768, propAlphaL0Deg: -4.29, bsfc: 280,
      dihedralDeg: 6.0, tailIncDeg: -1.7, elevChord: 0.4, ailChord: 0.26, ailIn: 0.54, rudChord: 0.4, elevMax: 28, ailMax: 20, rudMax: 16,
      rgx: 0.202, rgy: 0.319, rgz: 0.332,
      altitude: 2500, cruiseTAS: 80, fieldElev: 0,
      stMat: 'al2024', stSkin: 0.5, stWeb: 0.5, stCap: 875, stStr: 5, stStrA: 40, stRib: 0.35, stRibs: 0, stSpars: 2, stFront: 0.25, stRear: 0.7, stStrut: 480,
      bdMat: 'al2024', bdSkin: 0.8, bdStr: 16, bdStrA: 45, bdFrames: 18, bdFrame: 50, bdCap: 130, bdGear: 0.25, bdPress: 0, bdMass: 0,
    },
  };
  // Wing-weight estimate: on by default, measured from each preset's own wing (included in its empty mass).
  Object.values(PRESETS).forEach((p) => {
    p.wingWeight = 1;
    p.foil = ''; p.stK = 1;      // set in the test lab: another wing section, another wing structure
    p.wingRef = { span: p.span, area: p.area, taper: p.taper, naca: p.naca, mtow: p.mtow };
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = PRESETS;
  else root.WW_PRESETS = PRESETS;
})(typeof self !== 'undefined' ? self : this);

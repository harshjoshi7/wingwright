/*
 * Starting aircraft. The four-seat trainer is anchored to published Cessna 172S
 * data (POH / type-certificate level figures); the others are illustrative
 * class examples, not data for any specific type.
 * All values SI: m, m^2, kg, W, g/kWh, deg where named *Deg.
 * wingMount and struts only change the 3D drawing, not the physics.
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
      gearDA: 0.09, otherDA: 0.218,
      massEmpty: 743, massPayload: 270, massFuel: 144, massReserve: 22, xCg: 2.65,
      powerSL: 134000, propDiam: 1.93, propPitch: 1.524, propRpm: 2700, propType: 'fixed', propBlades: 2, propC75: 0.0768, propAlphaL0Deg: -4.29, bsfc: 274,
      altitude: 2438.4, cruiseTAS: 61.2, fieldElev: 0,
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
      massEmpty: 490, massPayload: 180, massFuel: 67, massReserve: 15, xCg: 2.4,
      powerSL: 82000, propDiam: 1.75, propPitch: 1.37, propRpm: 2550, propType: 'fixed', propBlades: 2, propC75: 0.0768, propAlphaL0Deg: -4.29, bsfc: 280,
      altitude: 2000, cruiseTAS: 52, fieldElev: 0,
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
      massEmpty: 560, massPayload: 190, massFuel: 58, massReserve: 12, xCg: 2.5,
      powerSL: 73500, propDiam: 1.7, propPitch: 1.6, propRpm: 2400, propType: 'fixed', propBlades: 2, propC75: 0.0768, propAlphaL0Deg: -4.29, bsfc: 265,
      altitude: 3000, cruiseTAS: 55, fieldElev: 0,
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
      massEmpty: 1050, massPayload: 350, massFuel: 210, massReserve: 35, xCg: 2.98,
      powerSL: 224000, propDiam: 2.03, propPitch: 2.03, propRpm: 2700, propCruiseRpm: 2400, propType: 'cs', propBlades: 3, propC75: 0.0768, propAlphaL0Deg: -4.29, bsfc: 280,
      altitude: 2500, cruiseTAS: 80, fieldElev: 0,
    },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = PRESETS;
  else root.WW_PRESETS = PRESETS;
})(typeof self !== 'undefined' ? self : this);

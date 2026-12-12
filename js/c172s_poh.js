/*
 * Cessna 172S reference data, transcribed from the Cessna Model 172S NAV III Information
 * Manual 172SIMAUS-03 (2005), which reproduces POH/AFM 172SPHAUS-04 (Rev. 4, 12 Oct 2006):
 *   Section 1 (engine 180 BHP at 2700 RPM; McCauley 1A170E/JHA7660 fixed-pitch, 2 blades, 76 in),
 *   Fig. 5-1 airspeed calibration (normal static source, flaps up),
 *   Fig. 5-3 stall speeds at 2550 lb (power off, 0 deg bank),
 *   Fig. 5-7 time, fuel and distance to climb at 2550 lb (standard temperature),
 *   Fig. 5-8 cruise performance at 2550 lb (standard-temperature columns).
 * Service ceiling from the Information Manual specification page.
 */
(function (root) {
  'use strict';
  const POH = {
    source: 'Cessna 172S NAV III Information Manual 172SIMAUS-03 (POH 172SPHAUS-04), Sections 1 and 5',
    weightLb: 2550,
    // [pressure altitude ft, RPM, % MCP, KTAS, US gal/h]
    cruise: [
      [2000, 2550, 77, 118, 10.5], [2000, 2500, 73, 115, 9.9], [2000, 2400, 64, 110, 9.0], [2000, 2300, 57, 104, 8.1], [2000, 2200, 50, 97, 7.3], [2000, 2100, 44, 90, 6.6],
      [4000, 2600, 77, 120, 10.4], [4000, 2550, 73, 117, 9.9], [4000, 2500, 69, 115, 9.5], [4000, 2400, 61, 109, 8.5], [4000, 2300, 54, 102, 7.7], [4000, 2200, 48, 96, 7.0], [4000, 2100, 42, 89, 6.4],
      [6000, 2650, 77, 122, 10.4], [6000, 2600, 73, 119, 9.9], [6000, 2500, 65, 114, 9.0], [6000, 2400, 57, 108, 8.2], [6000, 2300, 51, 101, 7.4], [6000, 2200, 45, 94, 6.7],
      [8000, 2700, 77, 124, 10.4], [8000, 2650, 72, 122, 9.9], [8000, 2600, 68, 119, 9.4], [8000, 2500, 61, 112, 8.6], [8000, 2400, 54, 106, 7.8], [8000, 2300, 48, 99, 7.1], [8000, 2200, 43, 92, 6.5],
      [10000, 2700, 72, 123, 9.8], [10000, 2650, 68, 120, 9.4], [10000, 2600, 64, 117, 9.0], [10000, 2500, 57, 111, 8.2], [10000, 2400, 51, 104, 7.5], [10000, 2300, 46, 97, 6.8],
      [12000, 2650, 64, 119, 8.9], [12000, 2600, 61, 116, 8.5], [12000, 2500, 54, 109, 7.8], [12000, 2400, 49, 102, 7.1], [12000, 2300, 44, 95, 6.6],
    ],
    // [pressure altitude ft, climb speed KIAS, rate of climb ft/min]
    climb: [[0, 74, 730], [1000, 73, 695], [2000, 73, 655], [3000, 73, 620], [4000, 73, 600], [5000, 73, 550], [6000, 73, 505],
      [7000, 73, 455], [8000, 72, 410], [9000, 72, 360], [10000, 72, 315], [11000, 72, 265], [12000, 72, 220]],
    // [KIAS, KCAS]
    cal: [[50, 56], [60, 62], [70, 70], [80, 78], [90, 87], [100, 97], [110, 107], [120, 117], [130, 127], [140, 137], [150, 147], [160, 157]],
    stallKCAS: { up: 53, full: 48 },
    ceilingFt: 14000,
    mcpW: 180 * 745.7,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = POH;
  else root.WW_POH = POH;
})(typeof self !== 'undefined' ? self : this);

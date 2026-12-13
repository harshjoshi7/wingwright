/*
 * Cessna 172S reference data, transcribed from the Cessna Model 172S NAV III Information
 * Manual 172SIMAUS-03 (2005), which reproduces POH/AFM 172SPHAUS-04 (Rev. 4, 12 Oct 2006):
 *   Section 1 (engine 180 BHP at 2700 RPM; McCauley 1A170E/JHA7660 fixed-pitch, 2 blades, 76 in),
 *   Section 2 (Fig. 2-1 airspeed limitations; flight load factor limits),
 *   Section 4 (take-off power check: static rpm),
 *   Fig. 5-1 airspeed calibration (normal static source, flaps up),
 *   Fig. 5-3 stall speeds at 2550 lb (power off, 0 deg bank),
 *   Fig. 5-5 short-field take-off distance and Fig. 5-11 short-field landing distance at 2550 lb,
 *   Section 2 weight and CG limits, Section 6 (Figs. 6-1, 6-3, 6-5, 6-8) weight and balance,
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
    // Section 4 take-off power check: full-throttle static speed "approximately 2300 - 2400 RPM"
    staticRpm: 2350,
    // Section 2, Fig. 2-1 airspeed limitations (KCAS) and flight load factors (normal category, 2550 lb)
    limits: { vne: 160, vno: 126, va: 102, nPos: 3.8, nNeg: -1.52 },
    // Fig. 5-5 short-field take-off (flaps 10, full throttle before brake release, lift-off 51 KIAS,
    // 50 ft at 56 KIAS) and Fig. 5-11 short-field landing (flaps full, power off, maximum braking,
    // 61 KIAS at 50 ft); paved, level, dry, zero wind. Columns 0, 10, 20, 30, 40 deg C.
    // Each row: [pressure altitude ft, [ground roll ft x5], [total over 50 ft x5]]
    takeoff: [
      [0, [860, 925, 995, 1070, 1150], [1465, 1575, 1690, 1810, 1945]],
      [1000, [940, 1010, 1090, 1170, 1260], [1600, 1720, 1850, 1990, 2135]],
      [2000, [1025, 1110, 1195, 1285, 1380], [1755, 1890, 2035, 2190, 2355]],
      [3000, [1125, 1215, 1310, 1410, 1515], [1925, 2080, 2240, 2420, 2605]],
      [4000, [1235, 1335, 1440, 1550, 1660], [2120, 2295, 2480, 2685, 2880]],
      [5000, [1355, 1465, 1585, 1705, 1825], [2345, 2545, 2755, 2975, 3205]],
      [6000, [1495, 1615, 1745, 1875, 2010], [2605, 2830, 3075, 3320, 3585]],
      [7000, [1645, 1785, 1920, 2065, 2215], [2910, 3170, 3440, 3730, 4045]],
      [8000, [1820, 1970, 2120, 2280, 2450], [3265, 3575, 3880, 4225, 4615]],
    ],
    landing: [
      [0, [545, 565, 585, 605, 625], [1290, 1320, 1350, 1380, 1415]],
      [1000, [565, 585, 605, 625, 650], [1320, 1350, 1385, 1420, 1450]],
      [2000, [585, 610, 630, 650, 670], [1355, 1385, 1420, 1455, 1490]],
      [3000, [610, 630, 655, 675, 695], [1385, 1425, 1460, 1495, 1530]],
      [4000, [630, 655, 675, 700, 725], [1425, 1460, 1495, 1535, 1570]],
      [5000, [655, 680, 705, 725, 750], [1460, 1500, 1535, 1575, 1615]],
      [6000, [680, 705, 730, 755, 780], [1500, 1540, 1580, 1620, 1660]],
      [7000, [705, 730, 760, 785, 810], [1545, 1585, 1625, 1665, 1705]],
      [8000, [735, 760, 790, 815, 840], [1585, 1630, 1670, 1715, 1755]],
    ],
    fieldTempsC: [0, 10, 20, 30, 40],
    // Not handbook data: published Cessna 172 stability derivatives (per rad) and inertias
    // (slug ft^2 at 2,300 lb) of the UIUC linear C172 model (J. Scott and M. Selig, University of
    // Illinois, 2000; values attributed to Roskam). The flight condition and CG are not stated.
    deriv: {
      source: 'UIUC Cessna 172 linear model (Scott & Selig, 2000), Roskam-based',
      lon: { CLa: 5.143, Cma: -0.89, Cmq: -12.4, Cmad: -5.2, CLq: 3.9, CLad: 1.7, Cmde: -1.28, CLde: 0.43 },
      lat: { CYb: -0.31, CYp: -0.037, CYr: 0.21, Clb: -0.089, Clp: -0.47, Clr: 0.096, Cnb: 0.065, Cnp: -0.03, Cnr: -0.099 },
      inertiaSlugFt2: { Ixx: 948, Iyy: 1346, Izz: 1967, weightLb: 2300 },
    },
    // Section 6 weight and balance (datum: lower front face of firewall, FS 0; inches, pounds).
    // Fig. 6-1: MAC 58.80 in, leading edge FS 25.90. Section 2: normal-category CG range, forward
    // 35.0 in at 1,950 lb or less, straight line to 41.0 in at 2,550 lb; aft 47.3 in at all weights;
    // utility category forward 35.0 in at 1,950 lb to 37.5 in at 2,200 lb, aft 40.5 in.
    // Fig. 6-5 loading arms; Fig. 6-3 sample loading problem (weights in lb, moments in lb-in/1000).
    wb: {
      macIn: 58.80, leMacIn: 25.90,
      normal: { fwdLightIn: 35.0, breakLb: 1950, fwdMtowIn: 41.0, aftIn: 47.3, mtowLb: 2550 },
      utility: { fwdLightIn: 35.0, breakLb: 1950, fwdMtowIn: 37.5, aftIn: 40.5, mtowLb: 2200 },
      arms: { front: 37, rear: 73, bagA: 95, bagB: 123, fuel: 48 },
      sample: {
        items: [['Basic empty weight', 1642, 62.6], ['Usable fuel, 30 gal', 180, 8.6], ['Pilot and front passenger', 340, 12.6],
          ['Rear passengers', 340, 24.8], ['Baggage A', 56, 4.6], ['Fuel for start, taxi and run-up', -8, -0.4]],
        takeoff: [2550, 112.8],
      },
    },
    mcpW: 180 * 745.7,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = POH;
  else root.WW_POH = POH;
})(typeof self !== 'undefined' ? self : this);

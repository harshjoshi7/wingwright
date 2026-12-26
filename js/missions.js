/*
 * Wingwright jobs: what each customer wants, how it is scored and what the workshop may change.
 * Every score is read from the same analysis as the engineering bench (physics.js); nothing here adds
 * physics of its own. Real places and events are named with the figure taken from them and its source.
 * Workshop hours are a game rule, not an estimate of real labour.
 *
 * Runs in the browser (window.WWJobs) and in Node (module.exports).
 */
(function (root) {
  'use strict';
  const FT = 0.3048, NM = 1852, MI = 1609.344, GAL = 0.72 * 3.785411784; // kg of avgas in a US gallon

  /*
   * Workshop hours for changing one unit of each input. Loading and flying choices (fuel within the tanks,
   * speed, height) are free.
   */
  const HOURS = {
    span: 9, area: 8, taper: 60, washoutDeg: 5, xWing: 70, hArea: 12, hSpan: 6, hArm: 25,
    vArea: 14, vHeight: 6, propDiam: 40, propPitch: 25,
    ailChord: 60, ailIn: 40, elevChord: 40, rudChord: 30, elevMax: 0.3, ailMax: 0.3, rudMax: 0.3,
  };
  const HOURS_PER_KG_TANK = 0.06, HOURS_SECTION = 25, HOURS_STRUCTURE = 15;      // from the test lab: another wing section, another wing structure
  const STRUCTURE = ['stMat', 'stSkin', 'stWeb', 'stCap', 'stStr', 'stStrA', 'stRib', 'stRibs', 'stSpars', 'stFront', 'stRear', 'stStrut', 'bdMat', 'bdSkin', 'bdStr', 'bdStrA', 'bdFrames', 'bdFrame', 'bdCap', 'bdGear', 'bdPress'];

  /** Hours spent turning design `from` into design `to`. */
  function hours(from, to) {
    let h = 0;
    for (const k in HOURS) h += HOURS[k] * Math.abs((to[k] || 0) - (from[k] || 0));
    if ((to.foil || '') !== (from.foil || '')) h += HOURS_SECTION;
    if (STRUCTURE.some((k) => to[k] !== from[k])) h += HOURS_STRUCTURE;
    return h + HOURS_PER_KG_TANK * Math.max(0, to.fuelCap - from.fuelCap);
  }

  const occupants = (a) => Math.max(1, Math.round((a.massFront + a.massRear) / 77));
  const milesPerGallon = (r) => (r.model.ac.cruiseTAS / MI) / (r.range.fuelFlow / 3600 / GAL);

  /*
   * medals: [bronze, silver, gold] thresholds of the main score. better: 1 = more is better, -1 = less.
   * needs: extra conditions that must hold for any medal.
   * dials: the settings on the bench for this job. handles: null = every handle.
   */
  const JOBS = [
    {
      id: 'farm', title: 'The short strip', place: 'A farm field at sea level',
      brief: 'The farmer cut 380 m of grass and left the trees standing. A standard Skyhawk clips them, so it needs to get off the ground sooner.',
      preset: 'trainer4', set: { fieldElev: 0, massBag: 0 }, budget: 60,
      score: { label: 'Distance to clear the trees', unit: 'm', better: -1, d: 0, medals: [380, 345, 310], f: (r) => (r.field.takeoff.possible ? r.field.takeoff.total : Infinity) },
      needs: [{ label: 'Fuel on board', unit: 'kg', min: 100, d: 0, f: (r) => r.model.ac.massFuel }],
      dials: ['massFuel', 'propPitch', 'washoutDeg'],
      hint: 'Grab the back edge of the wing and pull. More wing area lifts off sooner.',
      run: { kind: 'field', scene: 'farm', strip: 380 },
      note: 'Trees are 50 ft (15.2 m) tall, the standard take-off obstacle. The strip is flat, dry and paved in the model.',
    },
    {
      id: 'bush', title: 'The bush contest', place: 'Gravel bar, sea level',
      brief: 'The shortest take-off roll plus landing roll wins.',
      preset: 'trainer2', set: { fieldElev: 0 }, budget: 90,
      score: { label: 'Take-off roll + landing roll', unit: 'm', better: -1, d: 0, medals: [215, 195, 178], f: (r) => (r.field.takeoff.possible ? r.field.takeoff.groundRoll + r.field.landing.groundRoll : Infinity) },
      needs: [{ label: 'Climb', unit: 'ft/min', min: 900, d: 0, f: (r) => r.envSL.rocMax * 196.850394 }],
      dials: ['massFuel', 'propPitch', 'washoutDeg', 'cruiseTAS'],
      hint: 'Light and slow wins. Drain the tanks you do not need, then grow the wing.',
      run: { kind: 'field', scene: 'river', strip: 300 },
      note: 'Scored like the Valdez contest in Alaska: take-off distance plus landing distance. The Light Touring winner there in 2018 needed 183 ft in total, with headwind, technique and a much lighter aircraft.',
    },
    {
      id: 'altiport', title: 'The mountain altiport', place: 'Courchevel, France, 2,008 m up',
      brief: 'The runway is 537 m long and the air is thin. Land, take off again and keep a margin.',
      preset: 'trainer4', set: { fieldElev: 2008 }, budget: 100,
      score: { label: 'Runway left after take-off', unit: 'm', better: 1, d: 0, medals: [0, 55, 100], f: (r) => (r.field.takeoff.possible ? 537 - r.field.takeoff.total : -Infinity) },
      needs: [{ label: 'Landing distance', unit: 'm', max: 537, d: 0, f: (r) => r.field.landing.total }, { label: 'Fuel on board', unit: 'kg', min: 100, d: 0, f: (r) => r.model.ac.massFuel }],
      dials: ['massFuel', 'propPitch', 'washoutDeg', 'cruiseTAS'],
      hint: 'A finer propeller pitch lets the engine rev and pull harder at low speed.',
      run: { kind: 'field', scene: 'alps', strip: 537 },
      note: 'Runway length and elevation are the real ones. The real runway slopes 18.6 %, which this model leaves out: here it is flat.',
    },
    {
      id: 'rockies', title: 'Over the Rockies', place: 'Leadville, Colorado, 3,026 m up',
      brief: 'Four people and full tanks at the highest airport in North America, with mountains on every side. Build something that climbs.',
      preset: 'trainer4', set: { fieldElev: 3026, massBag: 0 }, budget: 110,
      score: { label: 'Service ceiling', unit: 'ft', better: 1, d: 0, medals: [16500, 17500, 18300], f: (r) => Math.min(r.ceil.service, 12000) / FT },
      needs: [{ label: 'Fuel on board', unit: 'kg', min: 140, d: 0, f: (r) => r.model.ac.massFuel }],
      dials: ['massFuel', 'propPitch', 'washoutDeg', 'cruiseTAS'],
      hint: 'Thin air punishes a short wing. Pull the wingtips out and keep the chord slim.',
      run: { kind: 'climb', scene: 'alps', from: 9934, peak: 14440 },
      note: 'Leadville airport stands at 9,934 ft and Mount Elbert next to it at 14,440 ft. Service ceiling is where the best climb falls to 100 ft/min.',
    },
    {
      id: 'green', title: 'The green flight prize', place: '200 miles in under two hours',
      brief: 'Take two people in a motor-glider on as little fuel as possible. Fly too fast and you burn it, too slow and you miss the clock.',
      preset: 'motorglider', set: {}, budget: 110,
      score: { label: 'Passenger miles per US gallon', unit: '', better: 1, d: 0, medals: [90, 100, 108], f: (r) => (r.range.cruiseFlyable ? milesPerGallon(r) * occupants(r.model.ac) : 0) },
      needs: [{ label: 'Speed', unit: 'mph', min: 100, d: 0, f: (r) => r.model.ac.cruiseTAS * 3600 / MI }],
      dials: ['cruiseTAS', 'altitude', 'propPitch', 'massFuel', 'washoutDeg'],
      hint: 'Higher up, the same true airspeed costs less drag. A coarser propeller helps in the cruise.',
      run: { kind: 'cruise', scene: 'country', goal: 200 * MI, label: '200 miles' },
      note: 'After the 2011 CAFE Green Flight Challenge, which asked for 200 miles in under two hours on less than a gallon per person. The winners were electric.',
    },
    {
      id: 'atlantic', title: 'New York to Paris', place: '5,800 km, alone, no stops',
      brief: 'It is 1927 again. Strip the seats, fill the cabin with fuel and stretch the wing until it reaches Paris.',
      preset: 'trainer4', set: { massFront: 77, massRear: 0, massBag: 10, fieldElev: 0, xFuel: 2.6 }, budget: 260,
      score: { label: 'Range', unit: 'km', better: 1, d: 0, medals: [5800, 6800, 7800], f: (r) => (r.range.cruiseFlyable && r.field.takeoff.possible ? r.range.rangeCruise / 1000 : 0) },
      needs: [{ label: 'Take-off roll', unit: 'm', max: 1500, d: 0, f: (r) => (r.field.takeoff.possible ? r.field.takeoff.groundRoll : Infinity) }],
      dials: ['massFuel', 'cruiseTAS', 'altitude', 'mtow', 'propPitch', 'washoutDeg'],
      hint: 'Raise the maximum mass first, then the fuel. Fly slowly: the best range speed is lower than you think.',
      run: { kind: 'cruise', scene: 'ocean', goal: 5800e3, label: 'Paris' },
      note: 'Lindbergh flew about 3,600 miles with tanks for 450 US gallons and a wing 10 ft longer than the Ryan M-1 it came from. Maximum mass is a free dial here; a real increase needs a stronger structure and a new certificate.',
    },
  ];

  /** Score a design against a job. r = analyse(design), start = the design the job began with. */
  function judge(job, design, r, start) {
    const value = job.score.f(r), m = job.score.medals, b = job.score.better;
    const reach = (t) => Number.isFinite(value) && (b > 0 ? value >= t - 1e-9 : value <= t + 1e-9);
    const needs = job.needs.map((n) => {
      const v = n.f(r);
      return { label: n.label, unit: n.unit, d: n.d, value: v, limit: n.max != null ? n.max : n.min, max: n.max != null, ok: Number.isFinite(v) && (n.max != null ? v <= n.max + 1e-6 : v >= n.min - 1e-6) };
    });
    const spent = hours(start, design), faults = r.warnings.filter((w) => w.level === 'bad').map((w) => w.text);
    const allowed = !faults.length && spent <= job.budget + 1e-6 && needs.every((n) => n.ok);
    const medal = !allowed ? 0 : reach(m[2]) ? 3 : reach(m[1]) ? 2 : reach(m[0]) ? 1 : 0;
    return { value, medal, needs, spent, budget: job.budget, faults, airworthy: !faults.length, inBudget: spent <= job.budget + 1e-6, onTarget: reach(m[0]) };
  }

  /** Runway for a take-off in the free build: long enough to get 50 ft up, but never longer than 4 km, however weak the engine is. */
  function freeStrip(t) {
    const need = Number.isFinite(t.total) ? t.total : t.groundRoll + 600; // total is infinite for an aircraft that cannot climb away
    return Math.max(300, Math.min(4000, Math.ceil(need / 50 + 1) * 50));
  }

  /** The design a job starts from: its preset with the job's loading and airfield. */
  function startOf(job, presets) {
    const s = Object.assign({}, presets[job.preset], job.set); delete s.name; delete s.note; return s;
  }

  const API = { JOBS, HOURS, HOURS_PER_KG_TANK, hours, judge, freeStrip, startOf, occupants, MEDALS: ['No medal', 'Bronze', 'Silver', 'Gold'] };
  root.WWJobs = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

/*
 * Export of a Wingwright design as an OpenFLIGHT linear aircraft model.
 *
 * OpenFLIGHT (github.com/Openflight-sim/OpenFLIGHT_2026_v4, GPL-3.0) is a separate Julia + browser
 * flight simulator. This file contains no OpenFLIGHT code: it only writes a YAML file in the
 * documented layout of its "*.linearized.aero_prop.yaml" aircraft files (schema 3.0), using the key
 * names its loader reads in linear mode. Checked against the loader source of that repository as
 * published on 2026-04-26.
 *
 * What the simulator's linear model does with the file (so the numbers below are chosen for it):
 *   CL = CL_0 + CL_alpha*alpha + CL_q_hat*q_hat + CL_delta_e*de        (alpha = body-axis angle)
 *   CD = CD0 + CL^2 / (pi*AR*e)
 *   Cm = Cm0 + Cm_alpha*alpha + Cm_q_hat*q_hat + Cm_delta_e*de
 *   lateral: CY, Cl, Cn linear in beta, p_hat, r_hat, da, dr
 *   thrust = throttle * one constant maximum thrust (no speed or altitude dependence)
 * It has no alpha-dot terms, so Wingwright's Cm_alpha_dot and CL_alpha_dot are added to the q
 * terms (exact for the short-period approximation, where alpha-dot ~ q). Any derivative missing from
 * the file is silently replaced by a generic default inside OpenFLIGHT, so every term is written.
 *
 * Runs in the browser (window.WWOpenFlight) and in Node (module.exports).
 */
(function (root) {
  'use strict';

  const DEG = Math.PI / 180;
  // Control-surface assumptions (Wingwright models the elevator only).
  const AIL_ETA = [0.54, 0.95];      // aileron span, fraction of semi-span (as drawn in the 3D view)
  const AIL_CHORD = 0.25;             // aileron chord / wing chord (assumed)
  const RUD_CHORD = 0.4;              // rudder chord / fin chord (assumed)
  // Reference: UIUC Cessna 172 linear model (J. Scott and M. Selig, 2000, values attributed to Roskam),
  // de3mirror.flightgear.org/fgdata/fgdata_2020_3/Aircraft-uiuc/models/cessna172/linear.html
  // Deflection limits, deg (elevator 28/23, aileron 20/15, rudder 16/16), used for every preset;
  // OpenFLIGHT uses max(|lo|, |hi|) symmetrically. Cl_da magnitude 0.178 /rad calibrates the aileron.
  const LIMITS = { elevator: [-28, 23], aileron: [-20, 15], rudder: [-16, 16] };
  const UIUC = { Clda: 0.178, Cndr: 0.0657, Cldr: 0.0147, CYdr: 0.187, Cmde: -1.28, CLde: 0.43 };
  // aileron strip theory, Cl_da = 2 aW tau / (S b) * integral of c(y) y dy over the aileron span
  function stripClda(W, ac, model) {
    const s = model.stab, g = model.geom, semi = ac.span / 2, lam = ac.taper, cr = g.cr;
    const I = (y) => cr * (y * y / 2 + (lam - 1) * y * y * y / (3 * semi));
    return 2 * s.aW * W.elevatorTau(AIL_CHORD) / (ac.area * ac.span) * (I(AIL_ETA[1] * semi) - I(AIL_ETA[0] * semi));
  }
  let kAilCache = null;
  /** Factor that makes strip theory reproduce the UIUC C172 value on the stock C172S preset. */
  function aileronFactor(W, c172) {
    if (!c172) return 1;
    if (!kAilCache || kAilCache.ref !== c172) kAilCache = { ref: c172, k: UIUC.Clda / stripClda(W, c172, W.buildModel(c172)) };
    return kAilCache.k;
  }

  // the names OpenFLIGHT's linear model reads from runtime_model (from its loader's import list)
  const RUNTIME_KEYS = ['CL_0', 'CL_alpha', 'CL_q_hat', 'CL_delta_e', 'CD0', 'Cm0', 'Cm_alpha', 'Cm_q_hat', 'Cm_de_per_deg',
    'CY_beta', 'CY_delta_r', 'Cl_beta', 'Cl_p_hat', 'Cl_r', 'Cl_da_per_deg', 'Cl_delta_r',
    'Cn_beta', 'Cn_p', 'Cn_r_hat', 'Cn_delta_a', 'Cn_dr_per_deg', 'alpha_stall_positive', 'alpha_stall_negative', 'CL_max',
    'stall_speed_sea_level_m_s', 'recommended_initial_velocity_m_s'];

  /** Linear model of the design at its cruise point. W = physics API, r = W.analyse(ac). */
  function linearModel(W, ac, r, c172) {
    const m = r.model, s = m.stab, g = m.geom, cr = r.cruise;
    if (!r.dyn) throw new Error('no dynamic-stability result: the cruise point is not flyable');
    const lon = r.dyn.der.lon, lat = r.dyn.der.lat;
    const S = ac.area, b = ac.span, A = g.AR, cbar = g.mac;

    // trim state at cruise, body (fuselage) axis
    const alphaB = cr.alphaRoot - ac.incidenceDeg * DEG;           // rad
    const de = cr.elevDeg * DEG;                                    // rad, trailing edge down +
    const CLa = lon.CLa, Cma = lon.Cma, CLde = lon.CLde, Cmde = lon.Cmde;
    const CL0 = cr.CL - CLa * alphaB - CLde * de;
    const Cm0 = -Cma * alphaB - Cmde * de;
    // drag: CD0 from the component build-up at cruise; e fitted so the polar passes through cruise CD
    const e = cr.CL * cr.CL / (Math.PI * A * (cr.CD - cr.cd0));

    // aileron: strip theory, calibrated so the stock C172S gives the UIUC value
    const kAil = aileronFactor(W, c172), ClStrip = stripClda(W, ac, m), Clda = kAil * ClStrip;
    // rudder: fin lift slope (Wingwright's Helmbold value) times flap effectiveness, at eta_t q.
    // Positive dr = right pedal = nose right (OpenFLIGHT convention): the fin is pushed to the left.
    const tauR = W.elevatorTau(RUD_CHORD), etaV = s.etaT;
    const av = W.stabilityDerivatives(m, r.dyn.pt).av;                     // fin lift slope (Helmbold), /rad
    const CYdr = -etaV * (ac.vArea / S) * av * tauR;
    const lv = ac.hArm, zv = 0.3 * 1.2 * ac.fusWidth + 0.4 * ac.vHeight;   // same fin arm and height as the derivatives
    const Cndr = -CYdr * lv / b;
    const Cldr = CYdr * zv / b;

    // stall, in body angle of attack
    const aStall = (m.CLmaxTrim - CL0) / CLa / DEG;
    // one constant thrust: full-throttle thrust at V_y, sea level (OpenFLIGHT thrust does not vary with speed)
    const vy = r.envSL.vy, pY = W.levelPoint(m, 0, vy);
    const thrust = pY.Pavail / vy;

    return {
      ref: { mass: m.mass, S, b, cbar, A, xCg: m.wb.to.x, I: r.dyn.inertia, e },
      trim: { alphaB, de, CL: cr.CL, V: ac.cruiseTAS, h: ac.altitude },
      rt: {
        CL_0: CL0, CL_alpha: CLa, CL_q_hat: lon.CLq + lon.CLad, CL_delta_e: CLde, CD0: cr.cd0,
        Cm0, Cm_alpha: Cma, Cm_q_hat: lon.Cmq + lon.Cmad, Cm_de_per_deg: Cmde * DEG,
        CY_beta: lat.CYb, CY_delta_r: CYdr,
        Cl_beta: lat.Clb, Cl_p_hat: lat.Clp, Cl_r: lat.Clr, Cl_da_per_deg: Clda * DEG, Cl_delta_r: Cldr,
        Cn_beta: lat.Cnb, Cn_p: lat.Cnp, Cn_r_hat: lat.Cnr, Cn_delta_a: 0, Cn_dr_per_deg: Cndr * DEG,
        alpha_stall_positive: aStall, alpha_stall_negative: -aStall, CL_max: m.CLmaxTrim,
        stall_speed_sea_level_m_s: r.envSL.vs, recommended_initial_velocity_m_s: ac.cruiseTAS,
      },
      thrust, vy, kAil, ClStrip, folded: { Cmq: lon.Cmq, Cmad: lon.Cmad, CLq: lon.CLq, CLad: lon.CLad },
    };
  }

  const num = (v) => { if (!Number.isFinite(v)) return '0'; const t = +v.toPrecision(6); return String(Object.is(t, -0) ? 0 : t); };
  const q = (s) => '"' + String(s).replace(/["\\]/g, '') + '"';
  const xyz = (x, y, z) => `{x: ${num(x)}, y: ${num(y)}, z: ${num(z)}}`;

  /** YAML text of an OpenFLIGHT linear aircraft model. id: folder/file name token. */
  function toYaml(W, ac, r, opts) {
    const o = opts || {}, L = linearModel(W, ac, r, o.c172), m = r.model, g = m.geom, R = L.ref, rt = L.rt;
    const id = o.id || 'WINGWRIGHT', title = o.title || 'Wingwright design';
    const zW = (ac.wingMount === 'low' ? -0.35 : 0.55) * ac.fusWidth, zT = 0.25 * ac.fusWidth;
    const crh = 2 * ac.hArea / (ac.hSpan * 1.6), cth = 0.6 * crh;
    const cv = 2 * ac.vArea / (ac.vHeight * 1.55), ctv = 0.55 * cv;
    const xT = ac.xWing + ac.hArm;
    const lines = [
      '# OpenFLIGHT linear aircraft model written by Wingwright (harshjoshi7.github.io/wingwright).',
      `# Design: ${title}. Exported ${o.date || new Date().toISOString()}.`,
      `# Link to the design: ${o.link || '(not available)'}`,
      '#',
      '# To fly it: put this file in a new folder ' + `🏭_HANGAR/${id}/` + ' of OpenFLIGHT and set, in default_mission.yaml,',
      `#   aircraft_name: "${id}"`,
      '#   aerodynamic_model_mode: "linear"',
      `#   initial_velocity: ${num(ac.cruiseTAS)}        # m/s, the Wingwright cruise speed`,
      `#   initial_altitude: ${num(Math.max(ac.altitude, 300))}`,
      '#   auto_pitch_trim_mode: "initial"',
      '#',
      '# Linearised about the cruise point; not valid near the stall or at large sideslip.',
      '# Conceptual-design estimates, not certified data. See "quality" at the end for what is assumed.',
      'schema_version: "3.0"',
      `model_name: ${q(title)}`,
      '',
      'meta:',
      `  aircraft_id: ${id}`,
      `  created_utc: ${q(o.date || new Date().toISOString())}`,
      '  author: Wingwright',
      `  notes: ${q(`Linearised at ${Math.round(ac.altitude)} m ISA, ${num(ac.cruiseTAS)} m/s TAS, take-off mass and CG. Body-axis alpha at trim ${num(L.trim.alphaB / DEG)} deg, elevator ${num(L.trim.de / DEG)} deg.`)}`,
      '',
      'conventions:',
      '  angles: deg',
      '  rates: rad_s',
      '  forces: N',
      '  moments: N_m',
      '  coeff_axes: stability',
      '  body_axes: x_forward_y_right_z_down',
      '  coefficient_order: [CX, CY, CZ, Cl, Cm, Cn]',
      '  nondim_rates: {p_hat: "p*b/(2V)", q_hat: "q*c/(2V)", r_hat: "r*b/(2V)"}',
      '',
      'reference:',
      `  mass_kg: ${num(R.mass)}`,
      `  geometry: {S_ref_m2: ${num(R.S)}, b_ref_m: ${num(R.b)}, c_ref_m: ${num(R.cbar)}}`,
      `  cg_ref_m: ${xyz(R.xCg, 0, 0)}`,
      '  inertia:',
      `    principal_moments_kgm2: {Ixx_p: ${num(R.I.Ixx)}, Iyy_p: ${num(R.I.Iyy)}, Izz_p: ${num(R.I.Izz)}}`,
      '    principal_axes_rotation_deg: {pitch: 0, roll: 0, yaw: 0}',
      '',
      'limits:',
      `  mach: [${num(r.cruise.mach)}, ${num(r.cruise.mach)}]`,
      `  alpha_deg: [${num(rt.alpha_stall_negative)}, ${num(rt.alpha_stall_positive)}]`,
      '  beta_deg: [-20, 20]',
      '  controls_deg:',
      `    da: [${LIMITS.aileron.join(', ')}]`,
      `    de: [${LIMITS.elevator.join(', ')}]`,
      `    dr: [${LIMITS.rudder.join(', ')}]`,
      '',
      'configurations:',
      '  - id: clean',
      '    flap_deg: 0',
      '    gear: fixed',
      '',
      'runtime_model:',
      ...RUNTIME_KEYS.map((k) => `  ${k}: ${num(rt[k])}`),
      '  constants:',
      `    AR: ${num(R.A)}`,
      `    Oswald_factor: ${num(R.e)}`,
      `    x_CoG: ${num(R.xCg)}`,
      `    x_aero_reference_CoG: ${num(R.xCg)}`,
      '    y_aero_reference_CoG: 0',
      '    z_aero_reference_CoG: 0',
      `    x_wing_aerodynamic_center: ${num(m.stab.xAc)}`,
      `    x_wing_body_neutral_point: ${num(m.stab.xAc)}`,
      `    horizontal_tail_reference_area: ${num(ac.hArea)}`,
      `    vertical_tail_reference_area: ${num(ac.vArea)}`,
      `    x_horizontal_tail_aerodynamic_center: ${num(xT)}`,
      `    x_vertical_tail_aerodynamic_center: ${num(xT)}`,
      '',
      'visual_geometry:',
      `  cg_position_m: ${xyz(R.xCg, 0, 0)}`,
      '  coordinate_system: x_aft_y_right_z_up',
      '  engines:',
      '    - id: Engine_1',
      '      orientation_deg: {pitch: 0, roll: 0, yaw: 0}',
      `      position_m: ${xyz(0.3, 0, 0)}`,
      '  fuselages:',
      `    - {name: fuselage_main, diameter_m: ${num(1.2 * ac.fusWidth)}, length_m: ${num(ac.fusLength)}, nose_position_m: ${xyz(0, 0, 0)}}`,
      '  lifting_surfaces:',
      ...surface('main_wing', 'wing', ac.area, ac.span, ac.taper, g.cr, ac.xWing - 0.25 * g.cr, zW, ac.dihedralDeg || 0, ac.incidenceDeg, nearestNaca(W, ac), false,
        { name: 'main_wing_aileron', type: 'aileron', chord_fraction: AIL_CHORD, eta_start: AIL_ETA[0], eta_end: AIL_ETA[1] }, ac.washoutDeg),
      ...surface('HTP', 'horizontal_stabilizer', ac.hArea, ac.hSpan, cth / crh, crh, xT - 0.25 * crh, zT, 0, ac.tailIncDeg || 0, '0009', false,
        { name: 'HTP_elevator', type: 'elevator', chord_fraction: ac.elevChord, eta_start: 0.05, eta_end: 1 }, 0),
      ...surface('VTP', 'vertical_stabilizer', ac.vArea, ac.vHeight, ctv / cv, cv, xT - 0.1 * cv, zT, 0, 0, '0009', true,
        { name: 'VTP_rudder', type: 'rudder', chord_fraction: RUD_CHORD, eta_start: 0.05, eta_end: 1 }, 0),
      '  propeller:',
      `    diameter_m: ${num(ac.propDiam)}`,
      `    position_m: ${xyz(0.05, 0, 0)}`,
      `  reference_chord_m: ${num(R.cbar)}`,
      `  reference_span_m: ${num(R.b)}`,
      '',
      'propulsion:',
      '  engine_count: 1',
      '  throttle_input_mode: single_lever',
      '  engines:',
      '    - id: "Engine_1"',
      '      position_body_m: [0, 0, 0]          # thrust line through the CG, as in Wingwright',
      '      orientation_deg: {pitch: 0, roll: 0, yaw: 0}',
      `      max_thrust_n: ${num(L.thrust)}`,
      '      thrust_scale: 1',
      '      spool_up_1_s: 1.5',
      '      spool_down_1_s: 1.5',
      '',
      'actuators:',
      '  surface_rate_limit_deg_s: {HTP_elevator: 60, VTP_rudder: 60, main_wing_aileron: 60}',
      '  position_limit_deg:',
      `    HTP_elevator: [${LIMITS.elevator.join(', ')}]`,
      `    VTP_rudder: [${LIMITS.rudder.join(', ')}]`,
      `    main_wing_aileron: [${LIMITS.aileron.join(', ')}]`,
      '',
      'quality:',
      '  missing_term_policy: zero',
      '  provenance: {linear_core: Wingwright (lifting line, Nelson/Etkin textbook derivatives), propulsion: Wingwright blade-element propeller}',
      '  assumptions:',
      `    - "Cm_q_hat includes Cm_alpha_dot (${num(L.folded.Cmq)} + ${num(L.folded.Cmad)}) and CL_q_hat includes CL_alpha_dot: OpenFLIGHT's linear model has no alpha-dot terms."`,
      `    - "Thrust is constant: ${num(L.thrust)} N, the full-throttle value at V_y (${num(L.vy)} m/s) at sea level. OpenFLIGHT's linear thrust does not fall with speed or altitude, so top speed and ceiling will be too high."`,
      `    - "Drag polar CD0 + CL^2/(pi AR e) fitted through the Wingwright cruise point (e = ${num(R.e)} includes trim and viscous drag-due-to-lift)."`,
      `    - "Aileron: strip theory over ${AIL_ETA[0]}-${AIL_ETA[1]} of the semi-span, chord ratio ${AIL_CHORD} (assumed), times ${num(L.kAil)} so the stock C172S matches the UIUC C172 model (0.178 /rad). Adverse aileron yaw (Cn_delta_a) is not modelled: 0."`,
      `    - "Rudder: chord ratio ${RUD_CHORD} (assumed), Helmbold fin lift slope, flap effectiveness as for the elevator. Not calibrated; on the stock C172S it is within 2 % of the UIUC Cn_dr."`,
      '    - "Deflection limits (elevator 28, aileron 20, rudder 16 deg) are the UIUC C172 model values, used for every preset."',
      '    - "Flaps are not modelled in the simulator file: clean configuration only."',
      '',
    ];
    return { text: lines.join('\n'), model: L };
  }

  /** The format takes NACA 4-digit codes only: for a section from the test lab, the code with its camber and thickness. */
  function nearestNaca(W, ac) {
    const foil = W.parseFoil(ac.foil); if (!foil) return ac.naca;
    const AF = root.WWAirfoil || require('./airfoil.js');
    const m = AF.measure(foil.k), c = Math.min(9, Math.max(0, Math.round(100 * m.c)));
    return '' + c + (c ? Math.min(9, Math.max(1, Math.round(10 * m.xc))) : 0) + String(Math.round(100 * m.t)).padStart(2, '0');
  }

  function surface(name, role, area, span, taper, cr, xLE, z, dih, inc, naca, vertical, cs, twist) {
    const ct = cr * taper, semi = vertical ? span : span / 2, AR = span * span / area;
    const mac = (2 / 3) * cr * (1 + taper + taper * taper) / (1 + taper);
    return [
      `    - name: ${name}`,
      `      role: ${role}`,
      `      AR: ${num(AR)}`,
      `      TR: ${num(taper)}`,
      `      airfoil: {root: "${naca}", tip: "${naca}", type: NACA}`,
      '      control_surfaces:',
      `        - {name: ${cs.name}, type: ${cs.type}, chord_fraction: ${num(cs.chord_fraction)}, eta_start: ${cs.eta_start}, eta_end: ${cs.eta_end}}`,
      `      dihedral_deg: ${num(dih)}`,
      `      incidence_deg: ${num(inc)}`,
      `      mean_aerodynamic_chord_m: ${num(mac)}`,
      `      mirror: ${!vertical}`,
      `      symmetric: ${!vertical}`,
      `      vertical: ${vertical}`,
      `      root_LE_m: ${xyz(xLE, 0, z)}`,
      `      root_chord_m: ${num(cr)}`,
      `      tip_chord_m: ${num(ct)}`,
      `      semi_span_m: ${num(semi)}`,
      `      span_m: ${num(span)}`,
      `      surface_area_m2: ${num(area)}`,
      `      sweep_quarter_chord_deg: 0`,
      `      tip_LE_m: ${vertical ? xyz(xLE + 0.25 * (cr - ct), 0, z + span) : xyz(xLE + 0.25 * (cr - ct), semi, z + semi * Math.tan(dih * DEG))}`,
      `      twist_tip_deg: ${num(twist || 0)}`,
    ];
  }

  const API = { linearModel, toYaml, stripClda, RUNTIME_KEYS, LIMITS, UIUC, AIL_ETA, AIL_CHORD, RUD_CHORD };
  root.WWOpenFlight = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);

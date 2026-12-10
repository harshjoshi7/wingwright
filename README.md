# Wingwright

A light-aircraft modification bench in the browser. Start from a baseline aircraft, change the wing, tail, mass, engine, propeller or cruise condition, and watch a 3D model of the aircraft reshape while stall speed, climb, ceiling, range, endurance and pitch stability update. Every result is shown next to the baseline value with the change.

Live: https://harshjoshi7.github.io/wingwright/

It is plain HTML, CSS and JavaScript with no build step. The only library is [three.js](https://threejs.org/) (r187, MIT), vendored unmodified in `vendor/three/` for the 3D view. All calculations run in the page.

## What it shows

- **3D view:** a procedural model built from the inputs, with NACA wing and tail sections, taper, twist, fuselage, fin, propeller, gear and struts. You can orbit, zoom and pan, or jump to 3/4, top, side and front views. The wing can be coloured by local c_l / c_l,max at cruise or at stall onset, so you can see where it stalls first. A dashed teal outline shows the baseline aircraft, and CG and neutral-point markers drop to the ground with labels.
- **Live readout cards** over the 3D view: stall speed, best climb, cruise L/D, range, service ceiling and static margin, each with its change from the baseline. Flags for envelope or stability problems appear at the top.
- **Modifications panel:** every input has a number box and a slider, shows the baseline value, and reports the change in %.
- **Datasheet:** about 45 quantities (aerodynamics, cruise, envelope, range and endurance, mass and stability), with baseline, modified and the change. Green means better, red means worse, grey means neutral.
- **Charts:** power required and available against speed, best rate of climb against altitude, the drag polar with the maximum-L/D tangent, and section lift along the span at stall onset. The last chart shows where the wing stalls first.
- **Drag buildup:** each component's drag area, D/q, and its share of C_D0.
- **Flags:** unstable or very nose-heavy CG, cruise below or near stall, too little power, tip stall, Mach above 0.4, and no climb at sea level.

The 3D model is a visual aid. Its fuselage shape, canopy, dihedral, wing position (high or low), struts, gear layout and propeller are drawn for illustration and do not feed the physics. The fuselage is a Cessna 172-style loft through stations I estimated from published C172S overall dimensions, scaled by the length and width inputs; it is not a surveyed shape. Only the inputs listed in the modifications panel do.

Starting aircraft: a four-seat high-wing trainer based on published Cessna 172S figures, plus three illustrative class examples (two-seat trainer, touring motor-glider, fast retractable tourer). The illustrative ones are not data for any real type.

## Physics and method

All internal quantities are SI (m, m², kg, N, W, Pa, K, s, rad). The display also shows knots, feet, ft/min, nautical miles and US gallons of avgas (0.72 kg/L).

| Part | Method | Source |
|---|---|---|
| Atmosphere | ISA to 20 km geopotential: troposphere lapse −6.5 K/km, isothermal above 11 km. Sutherland viscosity. | ICAO Doc 7488; U.S. Standard Atmosphere 1976 |
| Section | NACA 4-digit mean line. Thin-airfoil theory gives the zero-lift angle α_L0 and C_m,c/4, integrated numerically on each side of the camber kink. Lift slope a₀ and c_l,max are inputs. | Anderson, *Fundamentals of Aerodynamics*, ch. 4 |
| Wing | Prandtl lifting-line theory, Glauert Fourier-series solution: 40 odd terms, straight taper, linear twist. The solution is linear in angle of attack, so C_L, induced drag C_Di(C_L), span efficiency and section c_l(y) come out exactly for any C_L. | Anderson ch. 5; Glauert |
| Wing C_L,max | Critical-section method: the wing C_L at which the first section reaches c_l,max. Flap ΔC_L,max is a user input. | Phillips, *Mechanics of Flight* |
| Parasite drag | Component buildup C_D0 = Σ C_f·FF·Q·S_wet / S. Turbulent Prandtl–Schlichting C_f with compressibility and surface-roughness cut-off; Raymer form factors; Torenbeek fuselage wetted area. Landing-gear and "struts, cooling, other" drag areas are inputs. Leakage and protuberances add 5 %. | Raymer, *Aircraft Design: A Conceptual Approach*, ch. 12 |
| Drag polar | C_D = C_D0 + C_Di,LLT(C_L)/s + 0.38·C_D0·C_L², with fuselage factor s = 1 − 2(d/b)². | Kroo, *Aircraft Design: Synthesis and Analysis* |
| Engine | Normally aspirated piston lapse P/P₀ = 1.132σ − 0.132 (Gagg–Ferrar). | Gudmundsson, *General Aviation Aircraft Design* |
| Propeller | Actuator-disk momentum theory with a constant profile-loss factor, so efficiency falls at low speed and the static thrust is finite. | McCormick, *Aerodynamics, Aeronautics and Flight Mechanics* |
| Performance | Steady level flight (L = W). Golden-section searches find the minimum-drag speed, minimum-power speed and best-climb speed. Bisection finds the maximum level speed and the absolute (0 ft/min) and service (100 ft/min) ceilings. | Anderson, *Aircraft Performance and Design* |
| Range and endurance | Breguet equations for propeller aircraft, using L/D and propeller efficiency at the chosen condition. Maximum endurance maximises η·C_L^1.5/C_D, flying no slower than 1.2 V_s. Reserve fuel is not burned. | Anderson; Raymer ch. 17 |
| Stability | Stick-fixed neutral point from wing plus tailplane: h_n = h_ac + η_t·V_H·(a_t/a_w)·(1 − dε/dα). Wing slope a_w from lifting-line theory, tail slope a_t from Helmbold's formula, downwash dε/dα = 2a_w/(πA), η_t = 0.9. | Nelson, *Flight Stability and Automatic Control* |

Stall speeds are given as equivalent airspeed (EAS). Cruise and max-range speeds are true airspeed (TAS).

## Validation

Run `node tests/validate.js` (Node 18 or later). The current result is **59 passed, 0 failed**.

| Group | What is checked | Result |
|---|---|---|
| ISA | T, p and ρ at 0, 1, 5, 11, 15 and 20 km against the standard tables; sea-level a and μ; a at 11 km | all within 0.005 % |
| Thin airfoil | NACA 2412 α_L0 = −2.077° (Anderson, *Fundamentals*, Example 4.6) | −2.0772° |
| | C_m,c/4 against an independent integration; NACA 0012 symmetric; α_L0 linear in camber | match |
| Lifting line | Elliptic wing: e = 1, C_Lα = a₀/(1 + a₀/πA), C_Di = C_L²/πA, uniform section c_l (exact closed forms) | match to 1e-6 |
| | Rectangular wing, A = 6: δ = 0.048, against the ≈0.05 read from Anderson Fig. 5.20 | within reading band |
| | C_Lα against Helmbold's formula (independent method) | 0.04 % apart |
| | Minimum induced drag near taper 0.35; grid convergence for N = 40 against N = 80; washout moves the stall inboard | pass |
| Skin friction | Prandtl–Schlichting against the Kármán–Schoenherr relation at Re = 10⁶, 10⁷ and 10⁸ | within 3 % |
| Performance | Anderson's CP-1 example: (L/D)max = 13.6, plus the closed-form V_md, V_mp = V_md/3^¼ and C_L at minimum power | 13.61; exact |
| Propulsion | Gagg–Ferrar lapse at sea level; actuator-disk static thrust (2ρAP²)^⅓; Glauert form of ideal efficiency | exact |
| Breguet | Same range case computed in SI and in US units | identical |
| C172S sanity | Model outputs for the four-seat preset against wide bands around POH values (below) | in band |

The C172S rows are sanity checks, not validation. The bands are wide on purpose.

| Quantity | Wingwright | Cessna 172S POH (approx.) |
|---|---|---|
| Clean stall speed | 55 KEAS | 53 KCAS (48 KIAS), flaps up, power idle, wings level at 2,550 lb ([POH Fig. 5-3](https://calaero.edu/wp-content/uploads/2023/05/Cessna_172SP_NavIII_POH_opt.pdf#page=167)) |
| Cruise C_D0 | 0.030 | about 0.027–0.032 in published estimates |
| Power at 8,000 ft, 122 KTAS | 67 % of rated | about 75 % |
| Max rate of climb, sea level | 1,040 ft/min | 730 ft/min |
| Service ceiling | 18,800 ft | 14,000 ft |

So the model is **optimistic in climb and ceiling** by roughly 30–40 %. The likely reasons, none of which are modelled:

- A fixed-pitch propeller cannot reach rated rpm at climb speed, so less than full power is available.
- Cooling drag, trim drag and propeller-slipstream drag rise in climb.
- Installation losses.

The landing-gear and "other" drag areas of the C172S preset were chosen to give C_D0 ≈ 0.030. They are a calibration, not a prediction.

Passing these checks shows that the equations are implemented correctly and agree with textbook cases. It does not show that the model predicts the performance of a real aircraft.

## Assumptions and limitations

- Wings are straight-tapered with an unswept quarter-chord line. The wing has one airfoil section, linear twist and no dihedral effects. Lifting-line theory loses accuracy for aspect ratios below about 4 and for swept wings.
- The flow is incompressible and attached. Stall is the first section reaching c_l,max; post-stall behaviour is not modelled. Results are flagged above Mach 0.4.
- Section c_l,max, a₀ and the flap increment are inputs. Reynolds-number effects on them are ignored.
- The wing carries all the lift. Tail trim load, elevator deflection and trim drag are not modelled.
- The neutral point leaves out the fuselage, nacelle and propeller contributions, which usually move it forward by several % MAC. The static margin shown is therefore optimistic.
- There is no structural or weight model. Empty mass is an input, and MTOW and load limits are not checked.
- The propeller has a constant profile efficiency, with no blade-element model, pitch or rpm limits. Power does not depend on mixture or rpm.
- Only steady, still-air ISA conditions are covered. There is no take-off, landing, turn, wind or temperature deviation.
- The results are for learning and comparing modifications. They are not for flight planning, operations or certification.

## Run locally

Serve the folder with any static web server (for example `npx serve .` or `python -m http.server`) and open it in a browser with WebGL. Opening `index.html` straight from disk does not work, because browsers block ES modules from `file://` pages. To check the physics, run:

```
node tests/validate.js
```

Files: `js/physics.js` holds the physics core (shared by the page and the tests), `js/presets.js` the starting aircraft, `js/scene3d.js` the procedural 3D aircraft, `js/charts.js` the SVG charts, `js/app.js` the interface, `tests/validate.js` the validation, and `vendor/three/` the three.js library and its licence.

## Credit

Inspired by [PlaneMod Pro](https://github.com/saxenatrishir9/planemod-pro) by Trishir Saxena ([live app](https://planemodpro.vercel.app/)), a 3D aircraft design app with a vortex-lattice solver. Both apps put an interactive 3D aircraft next to a live physics model. Wingwright is an independent implementation: its code, text, 3D geometry and visual design are its own. It also uses different methods: lifting-line theory, critical-section stall, a momentum-theory propeller and baseline-versus-modified comparison.

3D rendering uses [three.js](https://github.com/mrdoob/three.js) (MIT licence, copyright the three.js authors).

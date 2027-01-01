# Wingwright

Design a light aircraft in the browser, analyse it, then fly it. Shape it in the hangar, test its airfoil, its air loads and the structure of its wing and fuselage in the test lab, and take it up in a six-degree-of-freedom flight simulator over real terrain. The aircraft you fly has the stability, the stall and the strength that the analysis found, so a wing you made too weak will come off. Eleven ready aircraft, from a Piper Cub to an F-16, are there for comparison.

**[Open Wingwright](https://wingwrightaero.vercel.app/)** · **[Go straight to the simulator](https://wingwrightaero.vercel.app/fly/)** · **[Pick a ready aircraft](https://wingwrightaero.vercel.app/fly/#choose)**

The current version is 1.4.1. The [releases](https://github.com/harshjoshi7/wingwright/releases) list what each version added, from the first modification bench to the flight simulator.

![The start screen in the hangar: take a job, design freely or fly now](docs/start.jpg)

The start screen offers three ways in. **Take a job** gives you a customer and a target, **Design freely** opens the hangar, and **Fly now** goes to the simulator without designing anything. The bar at the top switches between the hangar, the test lab, the engineering bench and the simulator at any time. The eye button hides every panel, and the button next to it fills the screen.

![The hangar: a light aircraft with round handles on its wing, tail and propeller, and a job tag showing the distance to beat](docs/hangar.jpg)

It is plain HTML, CSS and JavaScript with no build step. The only library is [three.js](https://threejs.org/) (r187, MIT), vendored unmodified in `vendor/three/` for the 3D view; the simulator has its own copy, r170. All calculations run in the page.

## How it fits together

| Part | What it does | Where |
|---|---|---|
| Hangar and engineering bench | Shape the aircraft, compare it with the original and run six test jobs | [`index.html`](index.html), [`js/`](js/), [`css/`](css/) |
| Test lab | Airfoil in a smoke tunnel, air loads on the whole aircraft, wing and fuselage loaded until they break | [`js/lab*.js`](js/), [`js/airfoil.js`](js/airfoil.js), [`js/lattice.js`](js/lattice.js), [`js/structure.js`](js/structure.js), [`js/fuselage.js`](js/fuselage.js) |
| Flight simulator | Fly the design or one of eleven ready aircraft from real runways, with wind, turbulence, an autopilot and a landing score | [`fly/`](fly/) |
| Flight model in Python | The reference the simulator is checked against, with validation and a 150-run autoland study | [`flight-model/`](flight-model/README.md) |

**Fly this design** passes the mass, inertias, stability derivatives, propeller thrust, wing strength and dimensions to the simulator. The simulator shows Wingwright's predictions next to what you measure in flight, and **Edit in Wingwright** brings you back with the same design.

![The simulator on a three-mile final to runway 08 at Innsbruck](flight-model/results/simulator_innsbruck.jpg)

## The hangar

Take hold of the aircraft and pull: the wingtips, the back edge of the wing, the tail, the fin and the propeller all have handles, and every number is recalculated as you drag. Keyboard users can tab to a handle and use the arrow keys.

**Control surfaces** brings up the ailerons, elevator and rudder, with handles for their length and chord and sliders for their travel. The tag shows what they do: roll rate at cruise, seconds from 30° left to 30° right, the elevator needed at the stall and the crosswind the rudder can hold. The simulator flies with the sizes you set.

A customer's job hangs on the tag. There are six, each with bronze, silver and gold:

| Job | What counts | Based on |
|---|---|---|
| The short strip | Distance to clear 50 ft trees at the end of a 380 m field | Standard take-off obstacle |
| The bush contest | Take-off roll plus landing roll | [Valdez STOL contest](https://www.aopa.org/news-and-media/all-news/2018/may/17/valdez-stol-distances-get-shorter) scoring |
| The mountain altiport | Runway left after take-off, 537 m long at 2,008 m | [Courchevel](https://en.wikipedia.org/wiki/Courchevel_Altiport) |
| Over the Rockies | Service ceiling with four people and full tanks | [Leadville](https://en.wikipedia.org/wiki/Lake_County_Airport_(Colorado)) |
| The green flight prize | Passenger miles per gallon over 200 miles in under two hours | [Green Flight Challenge, 2011](https://www.nasa.gov/news-release/nasa-nasa-awards-historic-green-aviation-prize) |
| New York to Paris | Range, alone, 5,800 km | [Spirit of St. Louis, 1927](https://en.wikipedia.org/wiki/Spirit_of_St._Louis) |

![The six jobs on the board](docs/jobs.jpg)

The tag is primer green while the aircraft is fit to fly. It turns red and says why when the aircraft is overweight, out of balance or unstable, and the test cannot be run until that is fixed. **Run the test** plays the take-off, climb or flight from the calculated speeds and distances.

![A test run: the aircraft lifts off from the farm strip](docs/test-run.jpg)

**Blow smoke** puts the aircraft in smoke lines. Their paths come from the same lifting-line solution as the results, with a horseshoe vortex for each strip of the wing, and the wing is coloured by how close each section is to its stall.

![Smoke lines curling around the wingtips](docs/smoke.jpg)

What is a game rule and what is calculated: the aircraft results come from the physics described below, with no changes for the game. Workshop hours, medal limits and the budget for each job are my own rules. The Courchevel runway slopes 18.6 %, but the model has no slope, so it is flat here. The smoke does not separate from the wing after the stall.

**Paint** opens the paint shop: 13 themes from a plain cheat line to flames, a shark mouth or camouflage, five sets of ready colours for each, any colours of your own, and a gloss, matt or metallic finish. Wing tips, tail tips and spinner take the main colour of the fuselage unless you choose another. The simulator shows the same paint. The artwork is drawn by [`js/livery.js`](js/livery.js), with no picture files.

![Six paint themes: flames, lightning, chequers, shark mouth, tiger and colour fade](docs/paint.jpg)

## The test lab

Switch to **Test lab** at the top. It has four stations, and all of them work on the aircraft you have in the hangar.

### Airfoil

![An airfoil in the smoke tunnel with its lift and drag curves](docs/lab-airfoil.jpg)

Drag points on the outline to reshape the airfoil, turn it in the flow, or load another one: 14 are built in, any NACA four-digit code works, and you can open a `.dat` file. Lift, drag, pitching moment and the point where the flow turns turbulent follow at once. **Put it on the wing** gives the airfoil to the aircraft.

**Contours** show the speed, pressure, temperature or Mach number of the air around the section, in real units, at the height you choose. Point anywhere to read the values there.

![Air speed around an airfoil at the design's cruise height](docs/lab-contours.jpg)

### Whole aircraft

![Pressure on the whole aircraft at 8,000 ft](docs/lab-aircraft.jpg)

Colours show the pressure on wing, tailplane and fin, and arrows show the lift along the span. Change the angle of attack, sideslip, aileron, twist and taper, or slow down and watch where the stall starts. The station also lists the stability derivatives the simulator uses. Speed, pressure, temperature and Mach number can be shown on the whole surface too, at any height up to 8,000 m, and the simulator can start you at that height and speed with **At cruise**. The **cut plane** is a coloured slice through the air. Drag it along the span, from one wing tip to the other, to see how the flow changes, or hide it.

### Wing structure

![Equivalent stress in the wing at 3.8 g](docs/lab-structure.jpg)

Choose how the wing is built: one to five spars and where they stand, the number of ribs and stringers, their sizes, the skin, the strut and the material. Then pull. **Contours** show the total deformation, equivalent (von Mises) stress and strain, spanwise stress and strain, shear stress, skin buckling and the strength used, on the skin or on the spars, ribs and stringers inside. A flag marks the highest value, a table lists the peak of every quantity, and pointing at a part reads all of them there. **Pull until it breaks** loads the wing until something gives way. **Size it** finds the lightest skin, webs, caps and stringers that carry one and a half times the largest load in service. The vibration view plays the wing's modes, with contours that show which parts swing and which stay still, and gives the speed at which they flutter.

![Ribs, spars and stringers inside the wing, with the weight of 21 layouts in a chart](docs/lab-layouts.jpg)

**Compare layouts** sizes 21 wings for the same loads, with one, two or three spars and 6 to 31 ribs, and plots what they weigh. A click on a point builds that wing. For the four-seat trainer the lightest has one spar and 20 ribs: 99 kg for both wings, against 111 kg as it starts. With few ribs the stringers bow early because nothing holds them in between. The wing can then still stand on its spars, so the card gives both loads.

### Fuselage structure

![Lengthwise stress in the fuselage at 3.8 g, pulled along the back and pressed along the belly](docs/lab-fuselage.jpg)

The fuselage is a thin skin held in shape by ring frames and stiffened by stringers that run from nose to tail. You choose how many of each, their sizes, the skin and the material, and load the body in three tests:

- **Pull-up:** the wing lifts, the tail pushes, and engine, cabin and tail resist with their own weight times the load factor. The worst moment counts: the start of the pull, holding it, or stopping it.
- **Hard landing:** the aircraft drops onto its main wheels while the wing still carries two thirds of the weight. More gear travel makes a softer landing.
- **Cabin pressure:** for a body with a pressure cabin. Light aircraft have none, so the station offers to fit one.

Each test can be taken up to the break, with arrows for the loads and the same contours as the wing, plus lengthwise and hoop stress. **Size it** finds the lightest skin, stringers and frames for the layout you chose, and **Compare layouts** weighs 18 bodies with 8, 14 or 20 stringers and 9 to 32 frames.

![Frames and stringers inside the fuselage in a hard landing, with the weight of 18 layouts in a chart](docs/lab-frames.jpg)

For the four-seat trainer the lightest has 8 stringers and 11 frames: 52 kg, against 67 kg as it starts. Fewer frames leave the stringers long enough to buckle, more frames weigh more than they save. With a pressure cabin of 23 kPa the starting layout needs 110 kg at its lightest, because pressure bends the frames of an oval cabin. That is why airliners are round.

| Station | Method | Checked against |
|---|---|---|
| Airfoil | [NeuralFoil](https://github.com/peterdsharpe/NeuralFoil) by Peter Sharpe, a neural network trained on XFOIL, rewritten in JavaScript. Smoke lines from a source and vortex panel method | The Python package at 240 points: lift coefficient within 0.003. NACA 2412: zero-lift angle −2.2° (tunnel −2.0°), pitching moment −0.053 (tunnel −0.047) |
| Whole aircraft | Vortex lattice of wing, tailplane and fin with the airfoil curves on top for drag and stall, as in AVL and XFLR5. Fuselage by slender-body theory | Bertin and Smith's swept wing within 0.2 %. Eleven Cessna 172 derivatives from the UIUC flight-dynamics model: lift slope, elevator and pitch damping within 5 %, the others within 17 % |
| Wing structure | Finite elements: 4-node panels for skin, webs and ribs, rods for caps, stringers and strut. Yield, stringers that bow between the ribs, skin that wrinkles and passes its load on. Flutter by strip theory with unsteady lift | Beam theory within 4 % for 1, 2, 3 and 5 spars with 4 to 21 ribs. Flutter of the Goland wing: 137.4 m/s against 137.2 |
| Fuselage structure | Beam theory on the real cross-sections: bending and shear flow in skin and stringers, buckled skin by effective width and diagonal tension, frames as elastic rings held by the skin. Loads from the light-aircraft rules (14 CFR 23 before Amendment 64) | Closed formulas for rings, tubes, cones, buckling, hoop stress and Shanley's frame stiffness: within 2.5 %. Raymer's statistics give 83 kg for the trainer's fuselage with doors and windows |

Wind tunnels measure about 11 % less peak lift than the network gives, so the aircraft gets the lower value. The structure has no rivets, cut-outs or fittings, and the holes in the ribs are only drawn. The fuselage model takes doors and windows as closed skin and does not show the local stress around them or where the wing is joined on. Rudder loads, twisting and fatigue are left out. Contour values are carried from the middle of each panel to its corners; the strength check uses the middle. Where the skin has wrinkled, the stress shown is the mean across the panel. The structures of the four starting aircraft come from this program; they are not the makers' own.

## The simulator

Select **Flight desk** in the menu, tap it during flight or press **O**. Choose a camera, adjust the weather, enable advanced systems or contact the simulated tower. Open **Career** to start a lesson or a contract. **Replay** shows the most recent five minutes and highlights the active runway direction. **Tunnel** can import the current flight conditions for comparison.

![A320 approach, Career, Replay and a winter cockpit view](docs/versions/1.4.0.jpg)

![The C-101 on approach over the Inn valley](docs/c101.jpg)

- **Places:** Innsbruck, San Francisco, Gibraltar, Queenstown and London City. Fields, woods, rivers and buildings come from Sentinel-2 satellite pictures, ESA land cover and Overture Maps. With an internet connection, sharper photos are laid on top.
- **Graphics:** Low, Medium, High or Ultra in the settings. Auto picks the level your computer can keep up with.
- **Steering help:** on by default. The aircraft keeps its attitude when you let go, stays clear of the stall, holds the runway line in a crosswind and softens the touchdown. Press T to switch it off and move the surfaces yourself.
- **Start where you like:** on the runway, on a three-mile final, or at the design's cruise height and speed. The glider starts after the tow, 600 m above the runway.
- **Automatic landing:** the autopilot flies the approach, touches down and brakes to a stop. It adds speed for gusts. Each aircraft has a wind limit, 23 kt or 12 kt from the side for the Cessna 172P. In more wind, in rough air or where the runway is too short, the start page says why it is not on offer.
- **Wing strength:** the wing breaks at the load the test lab calculated. **Try to break the wing** in the settings starts you high enough to do it.
- **Engine switch:** press I, or the button, to stop and start the engine. Two seconds after a landing has come to a stop the parking brake goes on, then the engine shuts down and the propeller runs out. Open the throttle and it starts again.
- **Controls on the screen:** every key is shown with what it does and lights up when pressed. K hides them.
- **On a phone:** the throttle is under the left thumb and the stick under the right, upright or sideways. Flaps, gear, brakes and view are next to them; everything else is behind the menu button at the top left, which pauses the flight.
- **Map:** the small round map is always on the screen, with your heading at the top. Its range grows with the distance, so the runway stays on it. Press M or click it for the large map: the whole scenery, 66 nautical miles across, with towns, distances from the runway and the way you have flown. The flight waits while it is open. A flag marks the runway in the view, and a message gives the heading back before the scenery ends.
- **Water:** the waves follow the wind you set and the size of the bay or lake, and each airport has its own water colour. Sun, sky and mountains are mirrored in them.
- **Landing on water:** with a slow, flat approach the aircraft stays in one piece, skims, digs in and stops, then floats until it fills up and sinks. Fixed wheels usually tip it over its nose. Coming down too fast or too steep breaks it up. Run, g-load and time afloat are shown afterwards. The forces act on slices of the hull, wing, tail and wheels, and the runs are checked against the ditching tests in [NACA Report 1347](https://ntrs.nasa.gov/citations/19930092335). How fast each part fills with water is an assumption.
- **Collisions:** buildings, trees, parked cars and aircraft and water are solid. The aircraft breaks into its parts, slides, burns or sinks, depending on how it hits.
- **Menu:** Esc opens it at any time, also after a crash. Drag with the mouse to turn the view.

![The large map over the Inn valley: the way flown in amber, the line back to the runway in pink](docs/map.jpg)

### Six landings to win

![The six landing challenges in the start menu](docs/challenges.jpg)

**Take a challenge** in the start menu sets the aircraft, the airport and the weather, and scores the landing out of 100: 40 points for the touchdown spot, 40 for a soft touch and 20 for a straight roll-out. Bronze starts at 45, silver at 65 and gold at 85. The page remembers your best score for each.

| Challenge | Aircraft | Where and when |
|---|---|---|
| [First landing](https://wingwrightaero.vercel.app/fly/#challenge=first) | Cessna 172P | Innsbruck, calm air |
| [No engine](https://wingwrightaero.vercel.app/fly/#challenge=glider) | ASK 21 | Queenstown, released 600 m above the runway |
| [Crosswind at the Rock](https://wingwrightaero.vercel.app/fly/#challenge=rock) | Robin DR400 | Gibraltar, 12 kt almost straight across the runway |
| [Docklands commuter](https://wingwrightaero.vercel.app/fly/#challenge=docks) | Twin Otter | London City at 8 in the morning, moderate turbulence |
| [Airliner at dusk](https://wingwrightaero.vercel.app/fly/#challenge=bay) | Airbus A320 | San Francisco, coming in over the bay |
| [Fighter in rough air](https://wingwrightaero.vercel.app/fly/#challenge=storm) | F-16C | Innsbruck, 14 kt of wind and moderate turbulence |

[`check_challenges.mjs`](flight-model/tests/js/check_challenges.mjs) lets a simulated beginner fly each one six times. All six can be won: at least five of the six landings succeed, and the best one reaches bronze or more.

### Eleven ready aircraft

![The page to pick an aircraft, with the C-101, the F-16 and the A320](docs/pick.jpg)

| Aircraft | Type | Top speed | Model and cockpit from |
|---|---|---|---|
| [Cessna 172P](https://wingwrightaero.vercel.app/fly/#aircraft=c172p) | Four-seat trainer | 123 kt | [FlightGear](fly/aircraft/c172p/README.md), GPL 2 |
| [C-101 Aviojet](https://wingwrightaero.vercel.app/fly/#aircraft=c101) | Jet trainer | 370 kt | [OpenC101](fly/aircraft/c101/README.md), AGPL 3 |
| [F-16C](https://wingwrightaero.vercel.app/fly/#aircraft=f16) | Fighter | 795 kt | [FlightGear](fly/aircraft/f16/README.md), GPL 2 |
| [Airbus A320](https://wingwrightaero.vercel.app/fly/#aircraft=a320) | Airliner | 487 kt | [FlightGear](fly/aircraft/a320/README.md), GPL 2 |
| [P-51D Mustang](https://wingwrightaero.vercel.app/fly/#aircraft=p51d) | Fighter of 1944 | 382 kt | [FlightGear](fly/aircraft/p51d/README.md), GPL 2 |
| [Spitfire Mk IIa](https://wingwrightaero.vercel.app/fly/#aircraft=spitfire) | Fighter of 1940 | 308 kt | [FlightGear](fly/aircraft/spitfire/README.md), GPL 2 |
| [Piper J-3 Cub](https://wingwrightaero.vercel.app/fly/#aircraft=cub) | Light two-seater | 76 kt | [FlightGear](fly/aircraft/cub/README.md), GPL 3 |
| [ASK 21](https://wingwrightaero.vercel.app/fly/#aircraft=ask21) | Two-seat glider | 135 kt | [FlightGear](fly/aircraft/ask21/README.md), GPL 2 |
| [Robin DR400](https://wingwrightaero.vercel.app/fly/#aircraft=dr400) | Four-seat tourer | 150 kt | [FlightGear](fly/aircraft/dr400/README.md), GPL 2 |
| [Twin Otter](https://wingwrightaero.vercel.app/fly/#aircraft=dhc6) | Bush airliner | 187 kt | [FlightGear](fly/aircraft/dhc6/README.md), GPL 2 |
| [Navion](https://wingwrightaero.vercel.app/fly/#aircraft=navion) | Four-seat tourer | 130 kt | drawn by this project |

![Cockpits of the F-16, the A320, the P-51D and the Twin Otter in flight](docs/cockpits.jpg)

The ten with a 3D model have their own cockpit, with instruments, levers and pedals that move, and surfaces and landing gear that move outside. The numbers they fly on are published figures for size, weight, power, speeds and load limits, joined with this project's own analysis for stability and wing strength. [`tools/ready.js`](tools/ready.js) and [`tools/c101.js`](tools/c101.js) name the source of every published value and list the assumptions. They are not certified data for any of these aircraft.

Your own design has a cockpit too: a flight display, an engine display with a moving map, three standby dials, two yokes, and a pedestal with throttle, mixture, flap lever and trim wheel. The levers follow the flight, and you can push the throttle lever with the mouse or a finger.

The 3D models are the work of others, converted for the browser with [`tools/models`](tools/models). Authors, sources and licences are in each aircraft's folder, linked in the table.

A simulated beginner tests the flying: [`check_flying.mjs`](flight-model/tests/js/check_flying.mjs) sends 18 aircraft, the ready ones and some Wingwright designs, through take-offs, turns and landings in light wind, stronger wind with moderate turbulence, random key presses and a dead engine. In light wind all 90 landings succeed. In winds of up to 20 kt with moderate turbulence 141 of 162 do; most of the others touch down too hard.

## The engineering bench

Switch to **Engineering bench** at the top for the full tool, with the same design loaded.

![Wingwright with the Cessna 172S: modification sliders, the 3D aircraft coloured by section lift coefficient, key results and the performance table](docs/workstation.jpg)

- **3D view:** a procedural model built from the inputs, with NACA wing and tail sections, taper, twist, fuselage, fin, propeller, gear and struts. You can orbit, zoom and pan, or jump to 3/4, top, side and front views. The wing can be coloured by local c_l / c_l,max at cruise or at stall onset, so you can see where it stalls first. A dashed outline shows the baseline aircraft, and CG and neutral-point markers drop to the ground with labels. A drawing-style title block in the corner gives the aircraft, configuration, take-off mass, CG and cruise speed.

![A Dutch roll in cruise over farmland, with its eigenvalue, period, damping and time trace](docs/animate.jpg)

- **Animated stability modes:** choose short period, phugoid, Dutch roll, roll mode or spiral under "Animate" and the 3D aircraft flies that mode in cruise, high above farmland, controls fixed. The motion is the exact linear modal solution, x(t) = Re(c·v·e^(λt)), from the eigenvector v of the computed state matrix, started at a reference amplitude (α 3°, Δu 5 kt, β 5°, or φ 15°). Height, forward, sideways and heading changes are integrated from the same solution; in a motion that does not swing, such as the spiral, they start from zero and the track follows the heading. The camera flies alongside at the trimmed speed and keeps the whole motion in the picture. Angles are drawn true. Displacements are drawn to scale where they fit, otherwise at a stated scale from 1/2 to 1/20, and an aircraft that flies off for good is followed. Slow or fast modes are replayed at a stated speed (for example ×0.25 for the short period, ×10 for the phugoid). A panel shows the eigenvalue, period, damping, a time trace with a cursor and live values. A mode-shape table on the Stability & control tab lists each eigenvector's components with phase.
- **Layout:** an engineering-workstation screen. Modifications on the left, the 3D model in the centre, key results and checks on the right, and the analyses in a tabbed dock below the model (Performance, Field & loads, Mass & balance, Stability & control, Validation). Each tab shows how many of its quantities differ from the baseline, and a "Changed rows only" switch hides the rest. On narrower screens the panels stack.
- **Trade studies** (its own tab):
  - *Parameter sweep:* vary any numeric input over a range, re-running the full analysis at each point, and plot up to four outputs (any datasheet quantity) against it, with the current value and the baseline marked.
  - *Carpet plot:* vary two inputs together and plot one output against another. Each line holds one input constant, so you can read off the combination that meets two requirements, for example stall speed and range for span and area.
  - *Payload-range diagram:* the MTOW-limited and tank-capacity-limited boundaries at the cruise condition, with the current loading and a pilot-only (77 kg) point. CG limits are not re-checked along the lines.
  - *Design variants:* save the current design under a name, compare saved variants with the baseline and current design on twelve key results, and load one back. Variants are stored in the browser only.
- **Reports and sharing** (menu next to **Fly this design**):
  - *Link:* the address bar always holds the current design (preset plus only the values that differ), so copying the link shares the exact design. Values that are unknown or outside an input's range are ignored and reported.
  - *Files:* download the design as JSON and open it again later (same range checks), or download the full datasheet, baseline against modified, as CSV.
  - *Report:* a printable A4 report (save as PDF from the print dialog) with the 3D view, key results, checks, the list of modifications, the main charts, the full datasheet and the C172S validation table.
  - *Undo/redo* (buttons, or Ctrl+Z / Ctrl+Y outside a text box) steps through the last 100 design states, including preset changes and baseline locks.
  - *Fly this design* (top bar): opens the design in the [flight simulator](fly/), in the browser, with nothing to install. The aircraft travels inside the link: mass, inertias, derivatives, propeller thrust against speed and altitude, trimmed C_L,max, gear and outline dimensions (`js/flysim.js`). The simulator shows a flight-test card with Wingwright's predictions next to what you fly. Both use the same estimates, so a match shows that the design flies as calculated, not that the calculation is right for a real aircraft. The control-surface assumptions are those of the OpenFLIGHT export below.
  - *Fly it in OpenFLIGHT:* download the design as an aircraft file for [OpenFLIGHT](https://github.com/Openflight-sim/OpenFLIGHT_2026_v4), a separate open-source Julia and browser flight simulator, and fly it in its linear-aerodynamics mode. The file holds the take-off mass, inertias, geometry and every stability and control derivative of the linear model at the cruise point; its header says where to put it and which mission settings to use. See *OpenFLIGHT export* below for what is assumed.
- **Key results:** stall speed, best climb, cruise L/D, range, service ceiling and static margin, each with its change from the baseline. The checks list underneath shows envelope and stability flags.
- **Modifications panel:** every input has a number box and a slider, shows the baseline value, and reports the change in %.
- **Datasheet** (split across the tabs): about 90 quantities (aerodynamics, cruise, envelope, take-off and landing, structural flight envelope, trim, dynamic stability, range and endurance, weight and balance, mass and stability), with baseline, modified and the change. Green means better, red means worse, grey means neutral.
- **Charts:** power required and available against speed, best rate of climb against altitude, the drag polar with the maximum-L/D tangent, section lift along the span at stall onset (showing where the wing stalls first), the weight-and-balance envelope with the take-off, landing and zero-fuel points and the neutral point, the V-n diagram with manoeuvre and gust lines, the elevator angle to trim against speed at the forward limit, take-off CG and aft limit, and the controls-fixed response to a 5-kt speed disturbance (phugoid) and a 5° sideslip disturbance (Dutch roll).
- **Drag buildup:** each component's drag area, D/q, and its share of C_D0.
- **Flags:** over maximum take-off mass, CG outside the limits at take-off, landing or zero fuel, an aft CG limit too close to the neutral point, a mode outside MIL-F-8785C Level 1 or dynamically unstable, unstable or very nose-heavy CG, cruise below or near stall, too little power, tip stall, Mach above 0.4, and no climb at sea level.

The 3D model is a visual aid. Its fuselage shape, canopy, struts, gear layout and propeller are drawn for illustration and do not feed the physics. Dihedral and the wing position (high or low) are drawn and also feed the lateral stability estimates. The fuselage is a Cessna 172-style loft through stations I estimated from published C172S overall dimensions, scaled by the length and width inputs; it is not a surveyed shape. Only the inputs listed in the modifications panel do.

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
| Engine | Normally aspirated piston lapse P/P₀ = 1.132σ − 0.132 (Gagg–Ferrar). At full throttle the torque is taken as constant, so power is proportional to rpm: P = P_rated·lapse·n/n_rated. Against the C172S handbook this reproduces the handbook's maximum available power within about 2 % at 8,000, 10,000 and 12,000 ft. | Gudmundsson, *General Aviation Aircraft Design* |
| Propeller | Blade-element momentum theory (Glauert) with Prandtl tip loss: 24 radial stations, constant geometric pitch, tapered chord (activity factor about 109 per blade), cambered section with stall; past stall the section drag rises towards flat-plate drag (C_D = 1.2 at 90°). Fixed pitch: the rpm settles where the propeller absorbs the full-throttle engine power, capped at rated rpm. Constant speed: rpm is held and the blade angle is set to absorb the power. C_T(J) and C_P(J) tables are built once per propeller and interpolated. Compressibility is neglected (the handbook data show no Mach effect on C_P at tip Mach 0.63–0.83). | McCormick, *Aerodynamics, Aeronautics and Flight Mechanics*, ch. 6 |
| Performance | Steady level flight (L = W). Golden-section searches find the minimum-drag speed, minimum-power speed and best-climb speed. Bisection finds the maximum level speed and the absolute (0 ft/min) and service (100 ft/min) ceilings. | Anderson, *Aircraft Performance and Design* |
| Take-off | Ground roll integrated in 0.1 m/s speed steps: m·dV/dt = T − D − μ(W − L), μ = 0.04 (dry paved), with blade-element full-throttle thrust at each speed. Flaps 10° assumed to give 40 % of the full-flap ΔC_L,max (from the C172S stall speeds 53/51/48 KCAS for flaps up/10°/full). Flap drag ΔC_D0 = 0.9(c_f/c)^1.38(S_flap/S)sin²δ with c_f/c = 0.3 and half-span flaps; induced drag in ground effect × (16h/b)²/(1 + (16h/b)²), wing height 2.2 m (high wing) or 1.0 m (low wing). Lift-off at 1.1 V_s, 1 s rotation, transition arc at 1.15 V_s and n = 1.2, then a steady climb to 50 ft. | Raymer, *Aircraft Design: A Conceptual Approach*, ch. 17; McCormick (ground effect) |
| Landing | Power-off glide at 1.3 V_s0 with full flap (30°), flare arc at 1.23 V_s0 and n = 1.2, touch-down at 1.15 V_s0, 1 s free roll, then braking with μ = 0.4, integrated in speed steps. | Raymer, ch. 17 |
| V-n diagram | At the design maximum take-off weight. Normal category, 14 CFR Part 23 before Amendment 23-64 (now ASTM F3116): n₊ = 2.1 + 24,000/(W + 10,000), not above 3.8, n₋ = −0.4 n₊ (§23.337); V_C,min = 33√(W/S) kt and V_D,min = 1.40 V_C,min (§23.335, W/S in lb/ft²); gusts of 50 ft/s at V_C and 25 ft/s at V_D (§23.333); Δn = ρ₀·V·U_de·a·K_g/(2W/S) with K_g = 0.88μ/(5.3 + μ), μ = 2(W/S)/(ρ·c̄·a·g) (§23.341, written in SI), using the lifting-line wing lift slope. Negative C_L,max is taken as −0.6 × the clean C_L,max (an assumption). V_NE is shown as 0.9 V_D. | 14 CFR 23.333–23.341 (2016 edition, govinfo.gov) |
| Weight and balance | Loads at stations (empty aircraft, front seats, rear seats, baggage, fuel): m = Σm_i, x_CG = Σm_i·x_i/m, checked at take-off, at landing (fuel burned down to the reserve) and at zero fuel. CG limits are inputs in % of the wing MAC, so they move with the wing: forward limit constant up to a break mass, then a straight line to the value at maximum take-off mass; aft limit constant. The take-off CG feeds the static margin. | Method of the C172S handbook, Section 6 |
| Wing weight change | Changing the wing's span, area, taper or thickness, or the maximum take-off mass, changes the wing's weight. The change is the difference between two evaluations of Raymer's general-aviation wing equation, W = 0.036 S^0.758 W_fw^0.0035 A^0.6 q^0.006 λ^0.04 (100 t/c)^−0.3 (N_z W_dg)^0.49 (lb, ft; N_z = 1.5 n₊), for the modified wing and for the preset's own wing. The entered empty mass already contains the original wing, so an unchanged wing adds exactly nothing. The difference is added at 40 % of the MAC and counts in every result, including payload-range. The fuel and dynamic-pressure factors are held at 1.02 each (their C172S cruise values), so loading and cruise speed do not change the wing. Switch: *Estimate wing weight change* (on by default); turn it off to enter a known empty mass by hand. | Raymer, *Aircraft Design: A Conceptual Approach*, ch. 15; same terms in the open-source AeroSandbox library |
| Trim | Wing plus tailplane, moments about the take-off CG, thrust line through the CG, fuselage moment neglected: tail lift L_t = (W·d + q·S·c̄·C_m,ac)/l_t with d the CG distance aft of the wing a.c. and l_t the tail arm; the wing then carries W − L_t. This feeds all level-flight performance: wing C_L, wing induced drag, and the tail's induced drag (e = 0.8). Stall speeds use the trimmed airplane C_L,max = (C_L,max,wing + c̄·C_m,ac/l_t)/(1 − d/l_t). Elevator angle from the tail angle of attack (fuselage angle + tail incidence − downwash) and the elevator effectiveness τ = 0.85 × thin-airfoil value for the elevator chord ratio. | Etkin & Reid; Nelson, *Flight Stability and Automatic Control* |
| Dynamic stability | Linear small-perturbation equations about cruise, stability axes, controls fixed, I_xz = 0: 4 × 4 longitudinal (u, w, q, θ) and lateral-directional (β, p, r, φ) systems, eigenvalues from the characteristic polynomial. Derivatives are estimated from the geometry: tail-based C_mq, C_mα̇, C_Lq, C_Lα̇ (C_mq +10 % for the fuselage), C_mα = −C_Lα × static margin (C_Lα of wing plus tail); fin with Helmbold lift slope and Nelson's sidewash factor; fuselage C_Yβ and C_nβ (Raymer); C_lβ from dihedral, wing–fuselage position (Raymer) and fin; C_lp from lifting-line theory for elliptic loading; strip-theory C_np, C_lr, C_nr. Constant-power thrust, dT/dV = −T/V. Inertias from Roskam's non-dimensional radii of gyration. Modes are rated against MIL-F-8785C, Class I, Category B (cruise), Level 1: short period ζ 0.30–2.0, phugoid ζ ≥ 0.04, Dutch roll ζ ≥ 0.08, ζω ≥ 0.15 rad/s, ω ≥ 0.4 rad/s, roll time constant ≤ 1.4 s, spiral time to double ≥ 20 s (Tables IV, VI, VII, VIII and §3.2.1.2, checked in the specification text). With the CG behind the neutral point one pitch root is real and grows; it is listed in place of its stable partner, with the time in which it doubles. | Nelson ch. 4–5; Etkin & Reid; Raymer ch. 16; Roskam, *Airplane Design* Part V; MIL-F-8785C |
| Range and endurance | Breguet equations for propeller aircraft, using L/D and propeller efficiency at the chosen condition. Maximum range maximises η·L/D and maximum endurance maximises η·C_L^1.5/C_D, both over the speeds at which level flight is possible (endurance no slower than 1.2 V_s). Because η varies with speed, the best-range speed is usually a little above the max-L/D speed; both are shown. The flyable speeds and the maximum level speed come from a speed scan from the stall speed to 160 m/s, refined where the excess power is near zero, so split or narrow feasible ranges near the ceiling are found. Neither maximum depends on the chosen cruise speed. Reserve fuel is not burned. | Anderson; Raymer ch. 17 |
| Stability | Stick-fixed neutral point from wing plus tailplane: h_n = h_ac + η_t·V_H·(a_t/a)·(1 − dε/dα), with a = a_w + η_t·(S_t/S)·a_t·(1 − dε/dα) the lift slope of wing plus tail and V_H based on the a.c.-to-a.c. tail arm. Wing slope a_w from lifting-line theory, tail slope a_t from Helmbold's formula, downwash dε/dα = 2a_w/(πA), η_t = 0.9. | Nelson, *Flight Stability and Automatic Control* |

Stall speeds are given as equivalent airspeed (EAS). Cruise and max-range speeds are true airspeed (TAS).

## OpenFLIGHT export

The export writes the documented aircraft-file layout of OpenFLIGHT (schema 3.0, `*.linearized.aero_prop.yaml`) with the key names its loader reads in linear mode; no OpenFLIGHT code is used (it is GPL-3.0). The simulator's linear model is C_L = C_L0 + C_Lα·α + C_Lq·q̂ + C_Lδe·δe, C_D = C_D0 + C_L²/(πAe), C_m likewise, lateral terms linear in β, p̂, r̂, δa, δr, and thrust = throttle × one constant maximum. So:

- the model is linearised at the cruise point (altitude, speed, take-off mass and CG), with α the fuselage angle of attack; C_L0 and C_m0 are set so that the cruise trim (angle and elevator) is reproduced exactly;
- there are no α̇ terms in the simulator, so C_mα̇ is added to C_mq and C_Lα̇ to C_Lq (exact in the short-period approximation, where α̇ ≈ q);
- the drag polar is fitted through the cruise point (its e includes trim and viscous drag-due-to-lift), so drag is right at cruise and approximate elsewhere;
- thrust is constant: the full-throttle value at V_y at sea level. OpenFLIGHT's linear thrust does not fall with speed or altitude, so top speed and ceiling in the simulator will be too high;
- Wingwright does not model ailerons or the rudder. The aileron is strip theory over 54–95 % of the semi-span with an assumed chord ratio of 0.25, scaled by one factor (0.535) so the stock C172S gives the UIUC Cessna 172 value, 0.178 /rad. The rudder (chord ratio 0.4, assumed) uses the Helmbold fin lift slope and the same flap effectiveness as the elevator, and is not calibrated; on the C172S it lands within 2 % of the UIUC value. Adverse aileron yaw is not modelled (0). Deflection limits are the UIUC C172 values (elevator 28°, aileron 20°, rudder 16°) for every preset;
- flaps, ground handling and stall are left to the simulator: a linear model is only valid away from the stall and at small sideslip.

The file format was checked against the OpenFLIGHT loader source (repository as published on 26 April 2026), and the stock C172S export was flown in OpenFLIGHT's own physics code (Julia 1.13.5, linear mode, auto-trim off, 60 Hz frames driven by a script in place of the browser, including the simulator's 4-decimal rounding of the state each frame). The loader read all 23 derivatives, the mass, inertias, thrust and deflection limits exactly as written, with no fallback defaults. Results, with Wingwright's own predictions for the same aircraft:

| Test | OpenFLIGHT | Wingwright |
|---|---|---|
| 150 s hands-off from the exported trim (8,000 ft, 61.2 m/s, thrust = cruise drag) | α within 0.19° of trim, speed within 1.4 m/s, +26 m altitude | trim |
| Phugoid after a 5 m/s speed loss | period 35.4 s, ζ 0.092 | 32.2 s, ζ 0.127 |
| Dutch roll after a rudder doublet | period 2.75 s, ζ 0.21 | 2.67 s, ζ 0.19 |
| Steady roll rate, 10° aileron | 0.67 rad/s | 0.70 rad/s (one-degree-of-freedom estimate) |
| Stick back, right pedal | nose up; nose right | as expected |

The phugoid is less damped in OpenFLIGHT mainly because its thrust is constant, while Wingwright's propeller gives roughly constant power, which adds phugoid damping (the constant-thrust estimate ζ ≈ C_D/(√2 C_L) is 0.08 here). The short period is too well damped (ζ 0.64) for its period to be read from the time history. These runs check that the export carries the design into the simulator faithfully; they are not a validation of either model against the real aircraft.

## Validation

Run `node tests/validate.js` (Node 18 or later). The current result is **267 passed, 0 failed**. `node tests/flysim.js` checks the record sent to the flight simulator (24 passed): trim, drag, thrust, signs and link.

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
| Propeller | Blade-element efficiency stays below the ideal actuator-disk limit for J = 0.2–0.9; positive static thrust; activity factor in the light-aircraft range | pass |
| Breguet | Same range case computed in SI and in US units | identical |
| Feasible envelope and range | 384 configurations (4 presets × 8 power levels × 4 altitudes × full, half and reserve-only fuel) against a 241-point speed grid: every flyable grid speed lies in the reported feasible set; max level speed at or above every flyable speed; max range at or above η·L/D range at every flyable speed; cruise range never above max range; changing only cruise speed leaves the maxima unchanged; no level flight gives no results; reserve-only fuel gives zero range. Also: the capped case (160 m/s search limit), 30 m below and 200 m above each preset's absolute ceiling, and the below-stall warning at 15 m/s | pass; cruise/max worst 2e-16 |
| V-n diagram | n₊ formula below the 3.8 cap (12,500 lb), n₋ = −0.4 n₊, V_C and V_D evaluated independently in US units, SI gust increment against the §23.341 US form with its constant 498, mass ratio in SI against US units | exact; gust 0.1 % (rounded constant) |
| Weight and balance | Forward-limit line at 1,800, 2,250 and 2,550 lb (35.0, 38.0, 41.0 in); points just inside and outside each limit and above maximum weight; a two-item CG against a hand sum; landing and zero-fuel masses | exact |
| Trim | Pitching moment about the CG is zero at the cruise trim (independent sum of forces × arms); wing + tail lift = weight; elevator effectiveness against the thin-airfoil closed form | exact |
| Neutral point | For every preset: the neutral point equals the CG at which the elevator angle to trim stops changing with C_L (solved from the trim equations); C_mα equals the sum of the wing and tail moment slopes about the CG | exact |
| Dynamics | Eigenvalue solver on a matrix with known eigenvalues; full 4 × 4 modes against the classic short-period, phugoid (Lanchester), roll and Dutch roll approximations; eigenvectors satisfy A·v = λ·v; animated mode histories obey dh/dt = u0·θ − w, dψ/dt = r and dy/dt = u0(ψ + β) and decay by e^(σT) per period | exact; approximations within 1–13 % |
| OpenFLIGHT export | For every preset: all 26 derivative keys the simulator's linear model reads are written as numbers; the exported model gives the cruise C_L and zero pitching moment at the trim angle and elevator, and the cruise C_D; signs follow the simulator's control conventions. Stock C172S control derivatives against the UIUC Cessna 172 model: aileron (calibrated), rudder yaw and roll, rudder side force, elevator. The files were also parsed with PyYAML and level flight recomputed from the file alone (lift = weight to 4 decimals) | exact; rudder 1.8 % and 2.2 %, side force 16 % low, elevator 0.2 % |
| Wing weight | Estimate against the equation written out separately; zero change for every preset; mass, moment and payload-range bookkeeping; span^1.2 scaling at constant area; independent of loading, power and cruise speed | exact |
| Payload-range | Current loading reproduces the analysis range; every MTOW-line point sums to MTOW; reserve-only point has zero range; pilot-only range equals the Breguet formula evaluated independently | exact |
| Take-off | Numerical ground roll against Raymer's closed form with thrust taken at 0.7 V_LOF (same inputs, independent method) | 0.5 % apart |
| C172S vs handbook | See below | within the recorded limits |

### Cessna 172S against its handbook

Reference: Cessna Model 172S NAV III Information Manual 172SIMAUS-03, which reproduces POH 172SPHAUS-04: Section 1 engine and propeller data, Section 2 airspeed and load-factor limits, Section 4 take-off power check, Section 6 weight and balance (Figs. 6-1, 6-3, 6-5, 6-8), Fig. 5-1 airspeed calibration, Fig. 5-3 stall speeds, Fig. 5-5 short-field take-off, Fig. 5-7 climb, Fig. 5-8 cruise performance, Fig. 5-11 short-field landing. All figures are at 2,550 lb on a standard day. The transcribed tables are in `js/c172s_poh.js`. The same comparison is shown on the page, in the Validation panel.

Three inputs are **calibrated** by `node tools/calibrate_c172.js`; everything else is a **prediction**:

1. **Propeller blade chord c/D = 0.077 at 75 % radius, and section zero-lift angle −4.29°.** The chord is set so that the full-throttle static engine speed is 2,350 rpm, the middle of the handbook's "approximately 2300 - 2400 RPM" take-off power check (Section 4). For each chord, the zero-lift angle is fitted to the power coefficient C_P(J) implied by the handbook cruise table, which lists power, rpm and true airspeed together, so neither fit involves airframe drag. Blade pitch (60 in) and diameter (76 in) come from the McCauley 1A170E/JHA7660 designation.
2. **"Struts, cooling, other" drag area: 0.209 m².** It is fitted to the 37 handbook cruise speeds, replacing my earlier estimate of 0.13 m². It is a lumped term: it also absorbs installation losses that the isolated-propeller model leaves out, such as cowl blockage and slipstream scrubbing. That is why the effective C_D0 (0.035) is above the 0.027–0.032 usually quoted for the bare airframe.

| Quantity | Status | Model | Handbook |
|---|---|---|---|
| Full-throttle static engine speed | calibrated | 2,349 rpm | approx. 2,300–2,400 rpm (Section 4) |
| Propeller C_P(J), 37 points | calibrated | rms error 4.4 % | from Fig. 5-8 |
| Cruise true airspeed, 37 points, 2,000–12,000 ft | calibrated | rms error 1.0 kt | Fig. 5-8 |
| Cruise shaft power, 37 points | predicted | rms error 1.7 % of max continuous power | Fig. 5-8 |
| Cruise fuel flow | consistency check (bsfc 274 g/kWh was taken from the handbook) | rms error 0.39 US gal/h | Fig. 5-8 |
| Max rate of climb, sea level | predicted | 818 ft/min (+12 %) | 730 ft/min (Fig. 5-7) |
| Max rate of climb, 8,000–12,000 ft | predicted | about 20–30 ft/min high | 410–220 ft/min |
| Service ceiling | predicted | 15,500 ft (+11 %) | 14,000 ft |
| Clean stall speed | predicted | 55.3 KEAS (+4 %) | 53 KCAS (Fig. 5-3) |
| Full-throttle rpm at best-climb speed | predicted | about 2,350 rpm | not tabulated |
| Handbook sample loading problem (Fig. 6-3), run through the app's weight-and-balance code | consistency | 2,550 lb at FS 44.24 in, inside the envelope | 2,550 lb, moment 112.8, inside |
| Mean aerodynamic chord from span, area and taper | predicted | 58.54 in (−0.4 %) | 58.80 in (Fig. 6-1) |
| Model neutral point vs handbook aft CG limit | predicted | NP at 49.1 % MAC, 12.5 % MAC aft of the limit | aft limit 47.3 in = 36.4 % MAC |
| Stability derivatives, longitudinal (model / published) | predicted | C_Lα 5.06, C_mα −0.99, C_mq −13.4, C_mα̇ −4.8, C_mδe −1.28 | 5.143, −0.89, −12.4, −5.2, −1.28 |
| Stability derivatives, lateral (model / published) | predicted | C_Yβ −0.34, C_lβ −0.089, C_nβ 0.040, C_lp −0.49, C_nr −0.082 | −0.31, −0.089, 0.065, −0.47, −0.099 |
| Modes at the C172S cruise (model derivatives / published derivatives, same inertia) | predicted | short period 5.30 rad/s, ζ 0.64; phugoid 32.2 s, ζ 0.127; Dutch roll 2.67 s, ζ 0.19; roll τ 0.100 s; spiral half-time 44 s | 5.05 rad/s, ζ 0.66; 32.4 s, ζ 0.128; 2.26 s, ζ 0.18; 0.105 s; 59 s |
| Limit load factors | predicted (§23.337) | +3.80 / −1.52 g | +3.8 / −1.52 g (Section 2) |
| Design cruising speed V_C (§23.335 minimum) | predicted | 126 KEAS | V_NO 126 KCAS |
| 0.9 V_D (§23.335 minimum) | predicted | 159 KEAS | V_NE 160 KCAS |
| Manoeuvring speed V_A = V_s√n | predicted | 108 KEAS (+6 %) | 102 KCAS |
| Short-field take-off ground roll, SL to 8,000 ft, ISA | predicted | 14–16 % short (816 ft at SL) | 960 ft at SL (Fig. 5-5) |
| Short-field take-off over 50 ft | predicted | 17–22 % short (1,342 ft at SL) | 1,633 ft at SL |
| Short-field landing ground roll | predicted | 17–19 % short (477 ft at SL) | 575 ft at SL (Fig. 5-11) |
| Short-field landing over 50 ft | predicted | 27–30 % short (965 ft at SL) | 1,335 ft at SL |

The handbook distances are interpolated to the ISA temperature at each altitude. The model is consistently shorter than the handbook, by a near-constant factor at all altitudes, so the trend with altitude is right (take-off ground roll grows 1.85× from sea level to 8,000 ft in the model and 1.90× in the handbook). Likely reasons, none tuned away: handbook distances come from flight tests flown to a procedure, with real rotation, flare and float times, and the landing figure assumes a 61 KIAS approach with power off and a longer float than the textbook flare; the friction and braking coefficients are textbook values; and the take-off thrust is the isolated-propeller value without installation losses at low speed. The stability derivatives are compared with the published Cessna 172 set of the University of Illinois linear flight-simulator model (J. Scott and M. Selig, 2000, values attributed to Roskam), which also supplies the inertias (948, 1,346 and 1,967 slug·ft² at 2,300 lb) used to set the default radii of gyration. This is a comparison with another estimate, not with flight test, and the reference's flight condition and CG are not stated; I found no published flight-test values for the C172's modes. The phugoid agrees almost exactly because it depends mainly on C_L, C_D and speed, which both runs share. The largest difference is C_nβ (model 38 % low), where the fuselage term is the most uncertain. The tailplane incidence (−1.8°) is not published: it is set so the elevator is near zero at the preset cruise. Dihedral 1°44′ is from a published Cessna 172 performance assessment (J. McIver, 2003, citing the 1956 prototype wing data), not from Cessna documents. For weight and balance, the model places the handbook datum (lower front face of the firewall, FS 0) so that the handbook MAC leading edge, FS 25.90, falls on the model's MAC leading edge. Stations then convert as x = 1.560 m + FS × 0.0254 m from the nose. The C172S preset loads the handbook's sample empty airplane (1,642 lb at FS 38.12), 340 lb in the front seats (FS 37), 194 lb in the rear (FS 73), 56 lb of baggage (FS 95) and full fuel (FS 48): 2,549 lb with the CG at FS 43.1 in. The handbook's sample loading uses FS 82 for its baggage moment, while Fig. 6-5 gives FS 95 as the centre of area A; the preset uses FS 95. The neutral point comparison is only a plausibility check: the model leaves out the fuselage's destabilising contribution, so its neutral point is too far aft. The V-n speeds are certification minimums from the rules, not values Cessna chose, which is why V_C and V_D land on the handbook's V_NO and V_NE.

Before the blade-element propeller, the model gave 1,040 ft/min at sea level and an 18,800 ft service ceiling: 43 % and 35 % high. Most of that error came from treating the fixed-pitch propeller as if it could absorb full rated power at climb speed. Adding the trim calculation did not reduce it: the tail load of a C172 at its normal CG is small (about 3 % of weight down at cruise), and its induced drag is about 0.2 % of total drag. The remaining climb overestimate is more likely extra cooling drag and propeller slipstream effects in the climb, which the model does not include. I have not tuned the model to close it, so it stays visible as a known limitation.

Passing these checks shows that the equations are implemented correctly and that, after the three stated calibrations, the model reproduces one real aircraft's handbook cruise data and predicts its climb, field lengths and flight-envelope limits to within the errors listed. It does not show the same accuracy for other aircraft or for large modifications.

## Assumptions and limitations

- Wings are straight-tapered with an unswept quarter-chord line. The wing has one airfoil section and linear twist. Dihedral affects only the lateral stability derivatives. Lifting-line theory loses accuracy for aspect ratios below about 4 and for swept wings.
- The flow is incompressible and attached. Stall is the first section reaching c_l,max; post-stall behaviour is not modelled. Results are flagged above Mach 0.4.
- Section c_l,max, a₀ and the flap increment are inputs. Reynolds-number effects on them are ignored.
- Trim assumes the thrust line passes through the CG and neglects the fuselage pitching moment and flap pitching moment; the tail incidence and elevator chord are assumed. The trim and stall calculations use the take-off CG throughout the flight.
- Dynamic stability is linear, controls fixed, at the cruise condition only. The mode animations show each mode on its own (a pure eigenvector solution), not the mixed response to a real disturbance; the free-response chart shows that. Derivatives are textbook estimates; propeller effects (normal force, slipstream), I_xz, control-free (stick-free) behaviour and aeroelasticity are not modelled. The default radii of gyration come from one Cessna 172 dataset and are applied to every preset; enter better ones when known.
- The neutral point leaves out the fuselage, nacelle and propeller contributions, which usually move it forward by several % MAC. The static margin shown is therefore optimistic.
- Only the wing's weight reacts to a modification, through a statistical equation, not a structural calculation. It was fitted to general-aviation aircraft as a group: it does not know about the C172's wing strut and does not include stiffness or flutter, so treat it as a rough estimate, least reliable for large span changes. The test lab calculates the wing's structural weight separately and does not feed it back into the empty mass. It puts the C172S wing at 111 kg for both sides; I found no published wing weight to check that against. The fuselage is different: a body you change in the test lab changes the empty mass by the difference to the one the aircraft came with. The added mass is placed on the wing, but the original wing's mass stays in the entered empty CG when the wing is moved. Tail, engine and propeller changes still need their mass and CG entered by hand. Only the normal category is modelled; the C172S utility category (2,200 lb, CG 35.0–40.5 in) is recorded in `js/c172s_poh.js` but not checked. Baggage-area weight limits and the start/taxi fuel allowance are not checked. The V-n diagram gives the load factors the structure must be designed for; the test lab checks wing and fuselage against them. Tail and engine mount are not checked.
- The propeller blade section, chord distribution and constant-pitch twist are generic. Only the chord and zero-lift angle are calibrated, and only for the C172S. Compressibility and the effect of the propeller slipstream on the airframe are not modelled. Engine power ignores mixture setting and temperature deviation.
- Climb is computed with level-flight drag plus trim. Extra cooling drag and slipstream effects in the climb are not modelled, which is probably why climb rates still come out high.
- Only still-air ISA conditions are covered: no wind, runway slope, temperature deviation, turns or soft-field surfaces. Take-off and landing are short-field technique at the aircraft mass entered, on a dry paved runway; the flap settings (10° take-off, 30° landing), flap chord and span, and the wing height above the runway are fixed assumptions, not inputs. The V-n diagram is for the normal category at sea level; negative C_L,max is an assumed −0.6 × clean C_L,max.
- The results are for learning and comparing modifications. They are not for flight planning, operations or certification.

## Run locally

Serve the folder with any static web server (for example `npx serve .` or `python -m http.server`) and open it in a browser with WebGL. Opening `index.html` straight from disk does not work, because browsers block ES modules from `file://` pages. To check the physics, run:

```
node tests/validate.js
node tests/missions.js
node tests/flysim.js
node tests/airfoil.js
node tests/flow2d.js
node tests/lattice.js
node tests/structure.js
node tests/fuselage.js
node tests/surfaces.js
node tests/field.js
node tests/body.js
node tests/charts.js
node flight-model/tests/js/check_design.mjs
node flight-model/tests/js/check_any_design.mjs
node flight-model/tests/js/check_crash.mjs
node flight-model/tests/js/check_ditching.mjs
node flight-model/tests/js/check_ground.mjs
node flight-model/tests/js/check_engine.mjs
node flight-model/tests/js/check_challenges.mjs
node flight-model/tests/js/check_autoland.mjs
node flight-model/tests/js/check_flying.mjs
node flight-model/tests/js/check_flying.mjs --ready
```

The last two take several minutes; add an aircraft's name, for example `--ready f16`, to test only that one.

Three more checks need [Playwright](https://playwright.dev/) with Chromium:

- `node tests/browser/first_drag.js` opens every screen as after a fresh load and turns the aircraft with the mouse.
- `node tests/browser/same_aircraft.js` sends seven very different designs from the hangar to the simulator and compares the two drawings point by point.
- `node tests/browser/livery.js` checks the colours and tips of all 65 ready paint jobs and takes one from the paint shop to the simulator.
- `node tests/browser/shaders.js` looks for drawing steps whose result the WebGL standard leaves open, such as a power of a negative number. Graphics chips answer those differently, so the scenery could be right on one device and black on another.
- `node tests/browser/inputs.js` opens broken design files, runs trade studies with ends outside the limits, and compares every slider in the hangar and the Test lab with the number beside it for extreme designs.
- `node tests/browser/slow_network.js` flies while the scenery files arrive late or are missing.
- `node tests/browser/map.js` checks the map in 11 window sizes.
- `node tests/browser/in_the_air.js` plays the five stability modes for nine designs in all four views: the aircraft must be high above the land, wholly in the picture and clear of the panels. It also checks that nothing is sunk into the floor in the hangar, the bench and the test lab.
- `node tests/browser/ground.js` measures the drawn aircraft and compares it with what the simulator lets touch the ground.
- `node tests/browser/view_and_menu.js` drags the view from about 60 places on the screen in every situation, opens the menu with Esc, and crashes three aircraft to see how far the wreck slides.

The simulator is at `/fly/` on the same server. Its Python model and checks are described in [`flight-model/README.md`](flight-model/README.md).

The site needs no build, so any static host will do. The live one runs on Vercel: [`vercel.json`](vercel.json) sets the cache times and [`.vercelignore`](.vercelignore) leaves out the tests, tools and the Python model.

Files: `js/physics.js` holds the physics core (shared by the page and the tests), `js/presets.js` the starting aircraft, `js/c172s_poh.js` the transcribed Cessna 172S handbook tables, `js/validation.js` the model-versus-handbook comparison, `js/scene3d.js` the procedural 3D aircraft, `js/missions.js` the six jobs, `js/hangar.js`, `js/world.js` and `js/smoke.js` the hangar, its scenery and the smoke lines, `js/lab.js` the test lab with its stations `js/lab-foil.js`, `js/lab-air.js`, `js/lab-wing.js` and `js/lab-body.js`, `js/airfoil.js`, `js/flow2d.js`, `js/lattice.js`, `js/body.js`, `js/field.js`, `js/structure.js` and `js/fuselage.js` the analyses behind them, `js/contour.js` the drawing of the contours, `js/analysis.js` what joins them, `js/charts.js` the SVG charts, `js/openflight.js` and `js/flysim.js` the simulator exports, `js/app.js` the interface, `tests/validate.js` the validation, `tools/calibrate_c172.js` the three-parameter calibration, and `vendor/three/` the three.js library and its licence.

## Credit

Inspired by [PlaneMod Pro](https://github.com/saxenatrishir9/planemod-pro) by Trishir Saxena ([live app](https://planemodpro.vercel.app/)), a 3D aircraft design app with a vortex-lattice solver. Both apps put an interactive 3D aircraft next to a live physics model. Wingwright is an independent implementation: its code, text, 3D geometry and visual design are its own. It also uses different methods: lifting-line theory, critical-section stall, a blade-element propeller calibrated against the Cessna 172S handbook, and baseline-versus-modified comparison.

The airfoil analysis is [NeuralFoil](https://github.com/peterdsharpe/NeuralFoil) by Peter Sharpe ([MIT licence](vendor/LICENSE-NeuralFoil.txt)). The test lab takes ideas from [XFLR5](https://www.xflr5.tech/) and [OpenJFEM](https://github.com/flt-acdesign/OpenJFEM_2026_12_08), and the simulator from [OpenFLIGHT](https://github.com/Openflight-sim/OpenFLIGHT_2026_v4); no code of theirs is used. The C-101 models are from [OpenC101](https://github.com/flt-acdesign/OpenC101). The other nine aircraft models come from [FlightGear](https://www.flightgear.org/) add-ons; their authors are named in each aircraft's folder.

3D rendering uses [three.js](https://github.com/mrdoob/three.js) (MIT licence, copyright the three.js authors).

## Licence

MIT, see [LICENSE](LICENSE), with three exceptions: the C-101 models in [`fly/aircraft/c101/`](fly/aircraft/c101/README.md) are under the GNU AGPL 3.0, the nine FlightGear models beside them under the GNU GPL 2 or 3 as stated in each folder, and the scenery in [`fly/scenery/`](fly/scenery/LICENCE.md) keeps the terms of its sources. three.js keeps its own MIT licence in `vendor/three/LICENSE`, and the Saira font its SIL Open Font Licence in `fonts/LICENSE-Saira.txt`. The Cessna 172S handbook figures in `js/c172s_poh.js` are quoted for comparison and are not covered.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { AC, gearForces, aero, thrust, isa, dcm, eulerFromQuat, maxLift, stallAngle } from "./physics.js";
import { Flight, DT, tas } from "./flight.js";
import { Between, Follower } from "./motion.js";
import { GeoFrame, curvatureDrop } from "./geo.js";
import { Terrain } from "./terrain.js";
import { Runway } from "./runway.js";
import { Scenery } from "./scenery.js";
import { AIRPORTS } from "./airports.js";
import { SkySystem } from "./sky.js";
import { Precipitation, Seat } from "./precipitation.js";
import { HANGAR } from "./ready.js";
import { CHALLENGES, MEDALS, medal, landingScore } from "./challenges.js";
import { buildNavion, buildDesign, animateNavion, bendWings } from "./aircraft3d.js";
import { buildCabin } from "./cockpit.js";
import { Windows } from "./windows.js";
import { Hud } from "./hud.js";
import { Sound } from "./sound.js";
import { PilotInput, bindTouchControls, bindKeys } from "./controls.js";
import { wrap } from "./autopilot.js";
import { AP_TARGET, parseTarget } from "./aplogic.js";
import { WindField } from "./turbulence.js";
import { readDesign, setupDesign, check, READY, WINGWRIGHT } from "./design.js";
import { FlightTest, predicted } from "./flighttest.js";
import { Wreck } from "./wreck.js";
import { CrashView } from "./crashview.js";
import { turning } from "./turn.js";
import { pauseMenu } from "./pause.js";
import { phoneScreen } from "./phone.js";
import { flightMap } from "./map.js";
import { installDesk } from "./desk.js";
import { ICE_LIMIT } from "./systems.js";
import { Graphics } from "./graphics.js";
import { shaded } from "./shade.js";
import { Mirror } from "./mirror.js";
import { Waves } from "./water.js";
import { finishAircraft, finishCabin, updateFinish } from "./finish.js";

const D2R = Math.PI / 180, KT = 0.514444;
const $ = id => document.getElementById(id);

// ------------------------------------------------------------------ aircraft: the Navion, a Wingwright design in the link, or a ready aircraft (#aircraft=c101)
let design = null, designError = null, drawing = null;
const ready = Object.hasOwn(READY, files.start.plane ?? "") ? READY[files.start.plane] : null, challenge = CHALLENGES.find(c => c.id === files.start.challenge) ?? null;
try {
  const d = ready ? JSON.parse(await (await files.get(ready)).text()) : readDesign(location.hash); if (ready) check(d); if (d) design = setupDesign(d);
  if (design?.model) drawing = design.model === "c101" ? await import("./jet.js").then(j => [j.buildJet, j.jetCabin]) : await import("./fgmodel.js").then(j => [j.buildModel, j.modelCabin]);
  else if (design) drawing = await import("./craft.js").then(j => [j.buildCraft]);
}
catch (e) { design = null; designError = e.message; }
const flightTest = design ? new FlightTest(design.predict) : null;
addEventListener("hashchange", () => { if (/^#(design|aircraft|challenge)=/.test(location.hash) || design) location.reload(); });
const VNE = design?.strength ? 0.9 * Math.min(design.strength.vd, design.strength.vf || Infinity) : Infinity;                             // never exceed, on the dial [m/s]
const AP_SPD = design ? [Math.ceil(1.1 * design.predict.vsEAS / KT), Math.min(design.jet || design.kind === "warbird" ? 420 : 220, ready ? Math.floor(0.092 * VNE / KT) * 10 : Infinity)] : AP_TARGET.spd;
const mine = HANGAR.find(a => a.key === (ready ? design?.model : null)) || (design ? null : HANGAR.at(-1)), glider = design?.kind === "glider";     // the one being flown, if it is a ready one

// ------------------------------------------------------------------ renderer and scene
let renderer, gfx = null;
try { gfx = new Graphics(matchMedia("(pointer: coarse)").matches); renderer = gfx.renderer; }                                    // quality levels, shadows, sharpness: graphics.js
catch {                                    // no WebGL: fly on the instruments, with a note where the scenery would be
  renderer = { domElement: document.createElement("div"), getPixelRatio: () => 1, setPixelRatio() {}, setSize() {}, render() {} };
  $("no3d").hidden = false;
}
// A page that ends properly takes this note away again. If it is still there, the phone ran out of memory and closed the page: then with less from now on.
if (gfx?.phone) {
  const note = on => { try { on ? sessionStorage.setItem("sixdof-open", 1) : sessionStorage.removeItem("sixdof-open"); } catch { /* private window */ } };
  try { if (sessionStorage.getItem("sixdof-open")) gfx.spare(); } catch { /* private window */ } note(true); addEventListener("pagehide", () => note(false)); addEventListener("pageshow", () => note(true)); document.addEventListener("visibilitychange", () => note(!document.hidden));
}
const quality = gfx?.quality ?? { small: true, buildings: 0, trees: 0, reach: 0.5, aniso: 1, photoZ: 0, photos: 0 };
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$("view").appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 2, 0.1, 3.5e5);
const sky = new SkySystem(scene, renderer);
const drops = gfx ? new Precipitation(scene) : null, seat = new Seat();
const mirror = gfx?.L.mirror !== undefined ? new Mirror(renderer, sky) : null; const sea = gfx ? new Waves(renderer) : null; let rainfall = 0;
const drawn = drawing && await drawing[0](design).catch(e => { console.warn("Drawing a simple shape instead:", e); return null; });
if (drawn && gfx) { const art = new Set(); drawn.traverse(o => { if (o.material?.userData?.paint && o.material.map) art.add(o.material.map); }); art.forEach(t => renderer.initTexture(t)); }      // the painted pictures go to the graphics card while loading, not in flight
const plane = drawn || (design ? buildDesign(design) : buildNavion()); scene.add(plane); shaded(plane);
finishAircraft(plane, drawn ? design?.model : null, AC.b);
const model = drawn && drawing[1], cabin = model ? model(plane) : buildCabin(plane.userData.parts.eye, ...plane.userData.parts.cabin, { high: !!design?.geom.high, retract: design ? design.retract : true, flaps: !!design?.ac.flaps, nose: plane.userData.parts.nose, plate: placard() }); if (!model) plane.add(cabin.group); else renderer.localClippingEnabled = true; let cabinTick = false;
if (!model) finishCabin(cabin.group);
const windows = new Windows(plane, () => !model || cabin.ready, [plane.userData.parts.prop]);
/** What the plate on the panel says about the aircraft. */
function placard() { const kt = v => `${Math.round(v / KT)} KT`; return [design?.name ?? "Navion", ["MAX MASS", `${Math.round(AC.m)} KG`], ["WINGSPAN", `${AC.b.toFixed(1)} M`], ...(design ? [["STALL", kt(design.predict.vsEAS)], ...(VNE < Infinity ? [["NEVER EXCEED", kt(VNE)]] : [])] : [])]; }
const blob = rgb => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  r.addColorStop(0, `rgba(${rgb},1)`); r.addColorStop(0.55, `rgba(${rgb},${rgb[0] === "0" ? 0.6 : 0.15})`); r.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); }, shadowTex = blob("0,0,0"), glowTex = blob("255,255,255");
// position lights: red on the left wing, green on the right, white at the tail, and a flash twice every 1.2 s
const lamps = [[0xff2a1a, -1], [0x22ff66, 1], [0xffffff, 0], [0xffffff, -1], [0xffffff, 1]].map(([color, side], i) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); s.userData = { side, flash: i > 2 }; scene.add(s); return s; });
/** Where the lamps sit, just clear of the skin: the outermost point of each drawn wing, which moves with it as it bends, and the rearmost point of the aircraft. */
let lampsAt = null;
function lampSpots() {
  if (lampsAt) return lampsAt; plane.updateMatrixWorld(true); const back = plane.matrixWorld.clone().invert(), m = new THREE.Matrix4(), v = new THREE.Vector3(), best = new Map([-1, 1, 0].map(k => [k, { d: -1e9 }]));
  plane.traverse(o => {
    const p = o.isMesh && !o.userData.blur && o.geometry.attributes.position; if (!p) return; m.multiplyMatrices(back, o.matrixWorld);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); for (const [k, b] of best) { const d = k ? k * v.y + 0.01 * v.x : -v.x - 0.2 * Math.abs(v.y); if (d > b.d) Object.assign(b, { d, o, p, i }); } }
  });
  return lampsAt = new Map([...best].map(([k, { o, p, i }]) => [k, to => { o.updateWorldMatrix(true, false); return to.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).add(v.set(-0.06 * !k, 0.06 * k, 0).applyQuaternion(plane.quaternion)); }]));
}
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false, fog: false }));
shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = 11; scene.add(shadow);
const hud = new Hud($("hud"), $("dials")), sound = new Sound(design?.kind, matchMedia("(pointer: coarse)").matches);
const input = new PilotInput(renderer.domElement); input.lever = design?.lever ?? 1;
const drawTouch = bindTouchControls(input, $("touch"));
const drawKeys = bindKeys(input, $("keys")), sideKeys = ["btnFlaps", "btnGear", "btnAirbrake", "btnEngine", "btnAssist", "apAP", "btnCam", "btnSound", "btnPause", "btnAll"].map($);
const placeKeys = () => { const touch = document.body.classList.contains("touch"); sideKeys.forEach(b => touch ? $("btnMore").before(b) : $("acts").append(b)); };       // with a keyboard they stand at the side, with their key
const useTouch = () => { document.body.classList.add("touch"); placeKeys(); layout(); };
// The picture fills the window, with the instruments on top of it. A wide, low window keeps at most 90 degrees across.
const view = { w: 0, h: 0, board: 0, aside: 0, lift: 0, near: 1, pan: [0, 0] };      // near: share of the usual distance; pan: how far two fingers moved the picture, as a share of it
const menu = { on: false, at: 0, turn: 0, tilt: 0, rest: 0, own: false };              // the start menu; see further down
const inCabin = () => S.cam === "cockpit" && !menu.on && !wreck.on && !phone.on && view.w > view.h * 1.15;                      // room for the panel: the dials are on it
const tall = () => phone.on && !menu.on && view.w < view.h;            // a phone held upright: a wider lens, and the camera stands back until the whole wing is in the picture
const baseFov = () => menu.on ? 38 : tall() ? 62 : S.cam === "cockpit" ? (inCabin() ? 68 : 60) : Math.min(52, 2 * Math.atan(1 / camera.aspect) / D2R);
function layout() {
  hud.ow = view.w = $("out").clientWidth; hud.oh = view.h = $("out").clientHeight; view.board = innerHeight + innerWidth * 1e4;
  document.body.classList.toggle("cabin", inCabin());
  if (!phone.on) document.body.style.setProperty("--board-space", $("board").offsetHeight + "px");
  hud.resize();                                    // sets the height of the dials
  hud.low = Math.max(0, $("board").offsetHeight - (inCabin() ? 0 : 50)); let lift = hud.low * 0.45, aside = 0;
  if (phone.on) { const [top, low] = phone.room(); hud.low = low; lift = (low - top) / 2; if (menu.on && innerWidth > innerHeight) aside = -0.21 * innerWidth; }      // held sideways, the menu stands left of the aircraft

  hud.side = $("keys").offsetWidth ? $("keys").offsetWidth + 24 : 0; hud.resize();
  (gfx ?? renderer).resize?.(view.w, view.h); camera.aspect = view.w / Math.max(1, view.h); camera.fov = baseFov();
  view.aside = aside; view.lift = lift; aim();
  map.place(); if (menu.on) { const tabs = $("navTop").parentElement; tabs.scrollLeft = tabs.scrollWidth; }      // where large text needs more room than there is, the tab one is on stays in sight
}
/** The middle of the view sits above the instruments; two fingers move it from there (pan). */
function aim() { camera.setViewOffset(view.w, view.h, view.aside - view.pan[0] * view.w, view.lift - view.pan[1] * view.h, view.w, view.h); }
/** Back to the usual look at the aircraft: straight ahead, from the usual distance, in the middle. */
function lookAhead() { S.look = [0, 0]; view.near = 1; view.pan = [0, 0]; aim(); }
if (matchMedia("(pointer: coarse)").matches) document.body.classList.add("touch");   // sized with everything else at the start
else addEventListener("pointerdown", e => { if (e.pointerType === "touch" && !document.body.classList.contains("touch")) useTouch(); });
placeKeys(); try { document.body.classList.toggle("nokeys", localStorage.getItem("sixdof-keys") === "0"); } catch { /* shown */ } $("btnKeys").setAttribute("aria-pressed", !document.body.classList.contains("nokeys"));
if (design) { hud.vMax = ready ? Math.ceil(1.1 * VNE / KT / 20) * 20 : Math.max(220, Math.ceil(1.35 * Math.max(0, ...(design.predict.vmax || [])) / KT / 20) * 20); hud.vsMax = design.jet ? 6000 : 3000; }
const orbit = new OrbitControls(camera, renderer.domElement); orbit.enabled = false; orbit.enableDamping = true; orbit.enablePan = false; orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.ROTATE };

// ------------------------------------------------------------------ world state: the flight (flight.js) plus what the page adds
let desk;
const S = Object.assign(new Flight(design, { crash, touchdown, stopped, parked, engine, tailwind, broken, scrape, sample }), {
  place: null, frame: null, land: null, acc: 0, paused: false,
  cam: "chase", camModes: ["cockpit", "chase", "tower", "orbit"], look: [0, 0],
  wind: [0, 0, 0], turb: 0, message: null, msgUntil: 0, landing: null, off: 0,
  rec: [], nextRecT: 0, lastV: 0, Vtrend: 0, showHud: true, apDiscAt: -1e9,
});
const phone = phoneScreen({ S, input, hud, menu, layout, away: () => S.cam !== "tower" && (Math.hypot(...S.look) > 0.06 || Math.abs(view.near - 1) > 0.05 || Math.hypot(...view.pan) > 0.02), ahead: lookAhead });
const map = flightMap({ S, hud, menu, phone, camera, windows, flash, again: () => resetOnApproach(), small: quality.small });
const knownGround = (N, E) => S.known(N, E), displayGround = (N, E) => S.shown(N, E);
let task = challenge;                                               // the challenge being flown; free flight ends it
const wreck = new Wreck(scene, (N, E) => displayGround(N, E) - curvatureDrop(N, E));
const crashView = new CrashView((x, z) => displayGround(-z, x) - curvatureDrop(-z, x), (x, z, r) => (S.obstacles?.within(-z, x, r) ?? []).filter(o => !o.tree), (x, y, z, list) => !!S.obstacles?.hit(-z, x, y + curvatureDrop(-z, x), list));

/** Runway, ground and everything that stands on it, at S.place. */
function world() {
  if (S.land) { S.town.dispose(); S.land.dispose(); S.strip.dispose(scene); }
  S.strip = new Runway(S.place, S.frame);   S.land = new Terrain(scene, S.frame, (N, E, h) => S.strip.flatten(N, E, h), S.place.icao, quality); S.strip.build(scene, S.land); S.town = new Scenery(scene, S.land, S.strip, S.place.icao, quality); S.terrain = (N, E) => S.land.hMid ? S.land.raw(N, E) : null; S.obstacles = S.town.obstacles; S.water = (N, E) => S.strip.core(N, E) === null && S.land.water(N, E);
}
if (gfx) {                                                        // the phone took the graphics chip away: the flight waits, and the landscape is loaded again when it comes back
  const text = $("no3d").textContent, note = t => { $("no3d").textContent = t ?? text; $("no3d").hidden = !t; };
  gfx.onlost = late => {
    if (!menu.on && !S.crashed) S.paused = true; note("The graphics chip was needed elsewhere. The picture comes back in a moment."); if (!late) return;
    let before = 0; try { before = +sessionStorage.getItem("sixdof-again") || 0; sessionStorage.setItem("sixdof-again", Date.now()); } catch { before = Date.now(); }
    if (Date.now() - before > 120000) location.reload(); else note("The graphics chip did not come back. Load the page again.");
  };
  gfx.onback = () => { note(); if (!S.land) return; world(); applySky(); };
}

function setAirport(i) {
  S.place = AIRPORTS[i];
  const mid = { lat: (S.place.le.lat + S.place.he.lat) / 2, lon: (S.place.le.lon + S.place.he.lon) / 2 };
  S.frame = new GeoFrame(mid.lat, mid.lon); world();
  $("end").innerHTML = `<option value="0">Runway ${S.place.le.id}</option><option value="1">Runway ${S.place.he.id}</option>`;
  $("end").value = String(S.end);
  $("apnote").textContent = `${S.place.name}: ${S.place.note}. Runway ${S.place.le.id}/${S.place.he.id}, ${Math.round(S.strip.L)} m x ${Math.round(S.strip.W)} m, elevation ${Math.round(S.strip.hA)} m.`;
  turnWind(); applyWind(); applySky(); applyClouds();
  resetOnRunway();
}

const rwyName = () => (S.end === 0 ? S.place.le.id : S.place.he.id);
function resetOnRunway() {
  if (glider) { S.startReleased(input); return afterReset("Released from the tow", `600 m above runway ${rwyName()}. ${Math.round(design.cruise.V / KT)} kt glides farthest. Turn back to the runway with about 250 m left, and use the speed brake to come down`); }
  S.startOnRunway(input);
  const V = design ? Math.round(design.vRotate / KT) : 55;
  afterReset("Ready for take-off", `Runway ${rwyName()}: ${hud.touch ? "full throttle, then drag the stick down" : "hold + for full throttle, then hold S or the down arrow"} at ${V} kt`);
}
function resetOnApproach(shortFinal = false) {
  S.startOnApproach(input, shortFinal);
  afterReset((shortFinal ? "Short final, runway " : "3 mile final, runway ") + rwyName(), glider ? `On the glide path. ${hud.touch ? "Tap Speed brake" : "Press X for the speed brake"}: out when too high, in when too low. Lights on the left: two white, two red` : "Level flight: reduce the throttle to start down the glide path. Lights on the left: two white, two red");
}
function resetAtCruise() {
  if (!design?.cruise) return;
  const holds = S.startAtCruise(input), h = -S.x[2]; S.gearUp = !S.fixedGear;
  afterReset(`Cruise at ${(Math.round(h / 0.3048 / 10) * 10).toLocaleString("en-GB")} ft`, `${Math.round(design.cruise.V / KT)} kt true airspeed, ${Math.round(design.cruise.V * Math.sqrt(isa(h).rho / 1.225) / KT)} kt on the dial in this air. ${holds ? "Trimmed for level flight" : "It needs more than full throttle to hold that speed here"}`);
}
function resetOnWingTest() {
  if (!design?.strength) return;
  S.startWingTest(input); setAssist(false); S.gearUp = !S.fixedGear;
  afterReset("Break the wing", `${hud.touch ? "Drag the stick all the way down" : "Hold Shift and S together"} for a full pull. The structure should give way at ${design.strength.breaks[0].toFixed(1)} g`);
}
function afterReset(msg, sub) {
  desk?.reset();
  seat.reset();
  pause.show(false); S.paused = false; crashView.stop(); const down = wreck.on; wreck.reset(); S.town.stand(); if (down) { orbit.enabled = S.cam === "orbit"; plane.visible = true; document.body.classList.remove("wrecked"); layout(); }
  S.landing = null; $("score").hidden = true; S.apDiscAt = -1e9; apButtons(); flapButton(); gearButton(); engineButton(); $("btnAirbrake").setAttribute("aria-pressed", false);
  S.acc = 0; S.rec = []; S.nextRecT = 0; S.lastV = Math.hypot(S.x[3], S.x[4], S.x[5]);
  if (flightTest) flightTest.restart(); map.restart();
  flash(msg, sub, 6, "#1f2a1b");
  placeCameraBehind();
}
function showKeys(on) { document.body.classList.toggle("nokeys", !on); $("btnKeys").setAttribute("aria-pressed", on); try { localStorage.setItem("sixdof-keys", on ? 1 : 0); } catch { /* not kept */ } layout(); }
$("btnKeys").onclick = () => showKeys(document.body.classList.contains("nokeys"));
$("btnPause").onclick = () => holdOn(); $("btnAll").onclick = () => $("help").classList.toggle("open");
function holdOn() { if (pause.open) pause.show(false); else S.paused = !S.paused; }                                        // the P key: only the picture stands still
function flash(msg, sub, secs, color) { S.message = { msg, sub, color }; S.msgUntil = performance.now() + secs * 1000; }

// ------------------------------------------------------------------ UI
const pressed = (list, b) => list.forEach(e => e.setAttribute("aria-pressed", e === b));
AIRPORTS.forEach((a, i) => $("airport").insertAdjacentHTML("beforeend", `<option value="${i}">${a.icao}: ${a.name}</option>`));
$("airport").onchange = e => { freeFlight(); setAirport(+e.target.value); };
$("end").onchange = e => { S.end = +e.target.value; turnWind(); applyWind(); resetOnRunway(); };
$("btnRunway").onclick = () => resetOnRunway();
$("btnApproach").onclick = () => resetOnApproach();
document.querySelectorAll("[data-cruise]").forEach(b => { b.hidden = !design?.cruise || glider; }); $("btnCruise").onclick = () => resetAtCruise();
$("btnBreak").hidden = !design?.strength; $("btnBreak").onclick = () => { resetOnWingTest(); if (innerWidth < 1100) settings(false); };
function applyRain() {
  rainfall = +$("rain").value;
  if (S.systems) S.systems.wet = rainfall;
  $("rainLbl").textContent = rainfall ? Math.round(100 * rainfall) + " %" : "Off";
  if (S.strip) sky.rainAt(rainfall, camera.position.y - S.strip.hA);
  autoNote();
}
function applySky() {
  const hr = +$("time").value;
  $("timeLbl").textContent = `${String(Math.floor(hr)).padStart(2, "0")}:${String(Math.round(hr % 1 * 60)).padStart(2, "0")}`;
  sky.set(S.place.le.lat, S.place.le.lat > 0 ? 200 : 18, hr);                                  // summer, like the satellite pictures
  if (plane.userData.parts.reflect) plane.userData.parts.reflect(sky.reflections());
}
function applyClouds() { if (!S.strip) return; const c = +$("clouds").value; $("cloudLbl").textContent = `${Math.round(c * 100)} %`; sky.setClouds(c, S.strip.hA + 1400); }
// Turbulence seed: random, or fixed with ?seed=N in the URL (repeatable runs; same turbulence as Python with that seed)
const seedParam = new URLSearchParams(location.search).get("seed");
let windSeed = seedParam !== null && Number.isFinite(+seedParam) ? +seedParam : Math.floor(Math.random() * 4294967296);
function applyWind() {
  const spd = +$("wspd").value * KT, dir = +$("wdir").value * D2R;
  $("windLbl").textContent = `${String(+$("wdir").value).padStart(3, "0")}° / ${$("wspd").value} kt`;
  if (S.strip) {                                                   // what it means for the runway in use
    const a = dir - S.course(), head = Math.round(+$("wspd").value * Math.cos(a)), side = Math.round(+$("wspd").value * Math.sin(a));
    $("windNote").textContent = !+$("wspd").value ? "No wind." : `On runway ${rwyName()}: ${Math.abs(head)} kt ${head < 0 ? "tailwind" : "headwind"}, ${Math.abs(side)} kt crosswind${side ? ` from the ${side > 0 ? "right" : "left"}` : ""}.`;
  }
  S.wind = [-spd * Math.cos(dir), -spd * Math.sin(dir), 0];       // wind FROM dir at 20 ft (W20), NED velocity of the air
  S.turb = +$("turb").value; $("turbLbl").textContent = ["none", "light", "moderate", "severe"][Math.round(S.turb * 3)];
  // Dryden intensity from the MIL-HDBK-1797 reference winds: light 15 kt, moderate 30 kt, severe 45 kt at 20 ft
  const turbW20 = S.turb * 45 * KT;
  if (!S.wf || S.wf.turbW20 !== turbW20) S.wf = new WindField({ W20: S.wind, turbW20, seed: windSeed });
  else S.wf.W20 = S.wind;
  autoNote();
}
$("time").oninput = e => { if (e.isTrusted) menu.own = true; applySky(); }; $("clouds").oninput = () => { pressed(airs, null); applyClouds(); };
$("rain").oninput = () => { freeFlight(); pressed(airs, null); applyRain(); };
$("rain").onchange = applySky;
["wspd", "wdir", "turb"].forEach(id => $(id).addEventListener("input", e => { if (e.isTrusted) { freeFlight(); S.off = null; pressed(airs, null); } applyWind(); }));
// ready-made weather: cloud, wind speed, turbulence, and the wind's angle to the runway, kept when the runway changes
const airs = [...document.querySelectorAll("[data-air]")], AIR = ["clouds", "wspd", "turb", "wdir", "rain"];
function weather(set) {
  const v = set.split(",").map(Number); S.off = v[3];
  $("rain").value = v[4] ?? 0;
  const wasWet = rainfall;
  applyRain();
  if (S.strip && wasWet !== rainfall) applySky();
  ["clouds", "wspd", "turb"].forEach((id, i) => { $(id).value = v[i]; }); turnWind(); applyClouds(); applyWind();
  airs.forEach(b => b.setAttribute("aria-pressed", b.dataset.air === set));
}
function turnWind() { if (S.off !== null && S.strip) $("wdir").value = ((Math.round((S.course() / D2R + S.off) / 5) * 5) % 360 + 360) % 360; }
airs.forEach(b => { b.onclick = () => { freeFlight(); weather(b.dataset.air); }; });
// picture quality: a level, or automatic
function drawGraphics() {
  const b = [...document.querySelectorAll("[data-graphics]")]; if (!gfx) return b.forEach(e => { e.disabled = true; }); pressed(b, b.find(e => e.dataset.graphics === (gfx.auto ? "" : gfx.level)));
  $("graphicsNote").textContent = `${gfx.auto ? `Automatic, now ${gfx.level}` : `${gfx.level[0].toUpperCase()}${gfx.level.slice(1)}`}: ${Math.round(view.w * gfx.ratio)} x ${Math.round(view.h * gfx.ratio)} pixels${gfx.fps ? `, ${gfx.fps} pictures a second` : ""}. The sharpness follows what your device can keep up with.${gfx.card ? ` Drawn by: ${gfx.card}.` : ""}${/^Intel(?!.*\bArc\b)/.test(gfx.card) && /Windows/.test(navigator.userAgent) ? " If this computer has a second, faster graphics card, your browser is not using it. To change that, open Windows Settings, System, Display, Graphics, choose your browser, pick High performance and start the browser again." : ""}`;
}
document.querySelectorAll("[data-graphics]").forEach(b => { b.onclick = () => { gfx?.choose(b.dataset.graphics || null); drawGraphics(); }; });
if (gfx) gfx.changed = () => { S.land?.renew(); if (S.town) { S.town.ring = S.town.at = null; } };
document.querySelectorAll("[data-cam]").forEach(b => b.onclick = () => setCam(b.dataset.cam));
$("btnHelp").onclick = () => $("help").classList.toggle("open");
$("help").onclick = () => $("help").classList.remove("open");
$("btnCsv").onclick = downloadCsv;
const settings = open => { $("panel").classList.toggle("collapsed", !(open ?? $("panel").classList.contains("collapsed"))); layout(); };
$("panelToggle").onclick = () => { settings(false); $("btnMore").focus(); }; $("btnMore").onclick = () => settings();
// Esc: closes what lies on top (the help, the large map, the settings opened from the menu), otherwise it opens or closes the menu
const pause = pauseMenu({ S, about: () => S.crashed ? { title: "Crashed", text: `${S.why}.`, again: task ? "Try again" : "" } : { title: "Paused", text: `${mine ? mine.short : design.name} at ${S.place.name.split(",")[0]}, runway ${rwyName()}.`, again: task ? "Start the challenge again" : "" }, closed: () => { settings(false); layout(); } });
function escape(focus = true) {
  const help = $("help").classList, side = !$("panel").classList.contains("collapsed"); if (help.contains("open")) return help.remove("open");
  if (pause.open) return side ? settings(false) : pause.show(false); if (map.open) return map.close(); settings(false); if (menu.on) return; if (phone.on) return phone.toggle(); pause.show(true, focus);
}
addEventListener("keydown", e => { if (e.key !== "Escape" || e.repeat) return; e.preventDefault(); escape(); });
$("pauseRunway").onclick = () => resetOnRunway(); $("pauseApproach").onclick = () => resetOnApproach(); $("pauseCruise").onclick = () => resetAtCruise(); $("pauseAgain").onclick = () => $("scoreAgain").click();
$("pauseSettings").onclick = () => settings(); $("pauseHelp").onclick = () => $("help").classList.add("open"); $("pauseMain").onclick = () => { pause.show(false); openMenu(); };

// ------------------------------------------------------------------ steering help and flaps
function setAssist(on) {
  S.setAssisted(on); $("btnAssist").textContent = on ? "Assist on" : "Assist off"; $("btnAssist").setAttribute("aria-pressed", on);
  flash(on ? "Assist on" : "Assist off", on ? "Let go and it holds its attitude. It will not stall" : hud.touch ? "The stick moves the control surfaces directly. The aircraft can stall and it drifts in the wind" : "The keys move the control surfaces directly. It can stall and it drifts in the wind", 4, "#1f2a1b");
}
$("btnAssist").onclick = () => setAssist(!S.assisted);
function setSound() { sound.on = !sound.on; $("btnSound").textContent = sound.on ? "Sound on" : "Sound off"; $("btnSound").setAttribute("aria-pressed", sound.on); }
$("btnSound").onclick = setSound;
const FLAP_NAME = ["up", "take-off", "landing"];
function flapButton() { $("btnFlaps").hidden = !AC.flaps; $("btnFlaps").textContent = `Flaps ${FLAP_NAME[S.flapLever]}`; document.body.classList.toggle("noflaps", !AC.flaps); }
function flaps(d) {
  if (S.systems?.enabled && S.systems.hydraulic) return flash("Flaps jammed", "Hydraulic loss", 3, "#a35200");
  const to = S.moveFlaps(d);
  if (to === null) flash("No flaps", "This aircraft's data has none", 2.5, "#1f2a1b");
  else { flapButton(); flash(`Flaps ${FLAP_NAME[to]}`, `Stall speed ${Math.round(S.vStall([0, 0.4, 1][to]) / KT)} kt with them there`, 2.5, "#1f2a1b"); }
}
function airbrake() {
  if (!design?.airbrake) return flash("No speed brake", "This aircraft has none", 2.5, "#1f2a1b");
  S.airbrakeOut = !S.airbrakeOut; $("btnAirbrake").setAttribute("aria-pressed", S.airbrakeOut); flash(S.airbrakeOut ? "Speed brake out" : "Speed brake in", "", 2, "#1f2a1b");
}
function gearButton() { $("btnGear").hidden = !!S.fixedGear; $("btnGear").textContent = S.gearUp ? "Gear up" : "Gear down"; }
function gear() {
  if (S.systems?.enabled && S.systems.gear) return flash("Gear jammed", "Repair in Flight desk", 3, "#a35200");
  if (S.fixedGear) return flash("Fixed gear", "This design's landing gear does not retract", 2.5, "#1f2a1b");
  if (-S.x[2] - displayGround(S.x[0], S.x[1]) < 3) return flash("Gear stays down", "It only moves in the air", 2.5, "#1f2a1b");
  S.gearUp = !S.gearUp; gearButton(); flash(S.gearUp ? "Gear up" : "Gear down", "", 2, "#1f2a1b");
}
// The engine switch. After a landing the flight itself shuts the engine down (flight.js).
const TURBINE = ["turboprop", "jet"].includes(design?.kind), PROP = !["jet", "glider"].includes(design?.kind);
function engineButton() { $("btnEngine").textContent = S.running ? "Engine running" : "Engine off"; $("btnEngine").setAttribute("aria-pressed", S.running); }
function engine(on) {
  engineButton(); if (menu.on) return; const air = !S.contacts.length;
  if (on) flash("Engine starting", air ? "Power comes back in a moment" : "Parking brake released", 2.5, "#1f2a1b");
  else flash("Engine shut down", air ? `You are gliding. ${phone.on ? "Tap Engine off in the menu" : hud.touch ? "Tap Engine off" : "Press I"} to start it again` : `${PROP ? `The propeller ${TURBINE ? "runs out" : "stops"}` : "The turbine runs out"}. Add power to start it again`, 5, "#1f2a1b");
}
const switchEngine = () => { if (glider || S.crashed) return; if (!S.running && S.contacts.length) input.throttle = 0; S.setEngine(!S.running); };
$("btnEngine").onclick = switchEngine; $("btnEngine").hidden = glider;
$("btnGear").onclick = gear;
$("btnAirbrake").onclick = airbrake; $("btnAirbrake").hidden = !design?.airbrake;
$("btnFlaps").onclick = () => { if (S.flapLever === 2) { flaps(-1); flaps(-1); } else flaps(1); };

// ------------------------------------------------------------------ autopilot / flight director
// The control laws are in autopilot.js (port of sixdof/autopilot.py) and run inside flight.js; with only the
// flight director on, they compute cues but move nothing.
const apM = () => S.measured(), dial = (V, h = -S.x[2]) => V * Math.sqrt(isa(h).rho / 1.225);      // true airspeed to the one on the dial
const apSpeed = v => { S.ap.setSpd(tas(v, -S.x[2])); S.ap.V_ias = v; };
const airborne = () => S.airborneFor > 1 && !S.crashed;
function apStart() {               // initialise guidance with the current condition held
  const m = apM();
  S.ap.engage(m, S.c.de, input.throttle); S.ap.on = false;
  S.ap.psi_sel = Math.round(m.psi / D2R) * D2R;              // targets default to the current values
  S.ap.h_sel = Math.round(m.h / 0.3048 / 10) * 10 * 0.3048;
  S.ap.V_ias = Math.round(dial(m.V) / KT) * KT;
}
function apEngage() {
  if (S.systems?.enabled && S.systems.electric) { flash("No electrical power", "Repair in Flight desk", 3); return false; }
  if (S.env.systems?.ice > ICE_LIMIT) { flash("Too much ice for the autopilot", "Switch anti-ice on in Flight desk and fly by hand until it is gone", 5, "#a35200"); return false; }
  if (!airborne()) { flash("The autopilot works in the air only", "Take off first, or start from the 3 mile final", 2.5, "#a35200"); return false; }
  if (S.fdOn) S.ap.sync(apM(), S.c.de, input.throttle); else apStart();
  S.apOn = true; S.ap.on = true; S.apDiscAt = -1e9;
  return true;
}
function apDisengage(override) {
  if (!S.apOn) return;
  S.apOn = false; S.ap.on = false;
  input.trim = Math.max(-10 * D2R, Math.min(10 * D2R, S.ap.out.de));   // trim takes over: no elevator jump
  if (override) S.apDiscAt = performance.now();
  else flash("Autopilot off", "", 1.5, "#1f2a1b");
}
function apGuidance() { if (S.systems?.enabled && S.systems.electric) return; if (!S.apOn && !S.fdOn) { apStart(); S.fdOn = true; } }
const rwyCourse = () => (S.end === 0 ? S.strip.hdg : S.strip.hdg + Math.PI);
function apButtons() {
  const on = (id, v, arm) => { $(id).classList.toggle("on", !!v); $(id).classList.toggle("arm", !!arm && !v); };
  const g = S.apOn || S.fdOn;
  on("apAP", S.apOn); on("apFD", S.fdOn);
  on("apHDG", g && S.ap.lat === "HDG"); on("apALT", g && S.ap.vert === "ALT"); on("apSPD", g && S.ap.thr === "SPD");
  on("apAPR", g && S.ap.rwy && ["LOC", "ROLLOUT"].includes(S.ap.lat));
}
function apSelFields(force = false) {
  const hdg = ((Math.round(S.ap.psi_sel / D2R) % 360) + 360) % 360;
  if (force || document.activeElement !== $("selHdg")) $("selHdg").value = hdg;
  if (force || document.activeElement !== $("selAlt")) $("selAlt").value = Math.round(S.ap.h_sel / 0.3048 / 10) * 10;
  if (force || document.activeElement !== $("selSpd")) $("selSpd").value = Math.round(S.ap.V_ias / KT);
}
// Selected-target fields: validate the raw entry before converting it. A blank or non-numeric
// entry (an <input type=number> reports "" for both) or one outside the range is rejected: the
// previous target and mode stay, and the field shows the target again. An entered 0 is a value.
const AP_FIELD = { selHdg: [AP_TARGET.hdg, "Heading", "°"], selAlt: [AP_TARGET.alt, "Altitude", " ft"], selSpd: [AP_SPD, "Speed", " kt"] };
function apField(id) {
  const el = $(id), raw = String(el.value).trim(), [range, what, unit] = AP_FIELD[id], [lo, hi] = range;
  const v = parseTarget(raw, el.validity?.badInput, range);
  if (v !== null) return v;
  flash(`${what} not changed`, `${raw === "" ? "The field was empty" : `${raw}${unit} is outside ${lo}-${hi}${unit}`}: the previous target is kept`, 3, "#a35200");
  apSelFields(true);
  return null;
}
$("apAP").onclick = () => { S.apOn ? apDisengage(false) : apEngage(); apButtons(); };
$("apFD").onclick = () => { if (S.systems?.enabled && S.systems.electric) return; if (S.fdOn) S.fdOn = false; else { if (!S.apOn) apStart(); S.fdOn = true; } apButtons(); };
$("apHDG").onclick = () => {
  if ((S.apOn || S.fdOn) && S.ap.lat === "HDG") S.ap.setRol(0);
  else { apGuidance(); const m = apM(); S.ap.setHdg(Math.round(m.psi / D2R) * D2R); }
  apSelFields(); apButtons();
};
$("apALT").onclick = () => {
  const m = apM();
  if ((S.apOn || S.fdOn) && S.ap.vert === "ALT") S.ap.setPit(m);
  else { apGuidance(); S.ap.setAlt(m, Math.round(m.h / 0.3048 / 10) * 10 * 0.3048); }
  apSelFields(); apButtons();
};
$("apSPD").onclick = () => {
  if ((S.apOn || S.fdOn) && S.ap.thr === "SPD") S.ap.setMan();
  else { apGuidance(); apSpeed(Math.round(dial(apM().V) / KT) * KT); }
  apSelFields(); apButtons();
};
$("apAPR").onclick = () => {
  const m = apM(), aim = S.strip.aimPoint(S.end), crs = rwyCourse();
  const dN = m.N - aim.N, dE = m.E - aim.E, along = dN * Math.cos(crs) + dE * Math.sin(crs), cross = -dN * Math.sin(crs) + dE * Math.cos(crs);
  const id = S.end === 0 ? S.place.le.id : S.place.he.id;
  if (!airborne() || along > -500 || along < -25000 || Math.abs(cross) > 2500 || Math.abs(wrap(m.psi - crs)) > 90 * D2R) {
    flash("The ILS is not available from here", `Fly towards runway ${id} within 25 km and 2.5 km of the extended centreline (${hud.touch ? "the 3 mile final button" : "Y"} puts you there)`, 4, "#a35200");
    return;
  }
  if (!S.apOn && !apEngage()) return;
  S.fdOn = true;
  const Vapp = S.approachSpeed(); S.ap.setApr(m, { N: aim.N, E: aim.E, h: aim.h, course: crs }, tas(Vapp, m.h)); S.ap.V_ias = Vapp;
  S.ap.psi_sel = crs; apSelFields(); apButtons();
  const bar = S.autolandBar(); if (bar === "ice") flash("Switch anti-ice on", "Ice builds up here. The autopilot hands over when there is too much of it", 6, "#a35200");
  else if (bar) flash("Take over before touchdown", `${barText(bar)}. Until then the autopilot flies the approach`, 6, "#a35200");
};
/** Why the autopilot does not land this aircraft here in this weather. */
function barText(bar) {
  const [all, side] = S.autolandWind().map(v => Math.floor(v / KT + 0.01));
  return { ice: "Ice builds up here, and the autopilot lands only with anti-ice on", wet: "This runway is too short for the autopilot to stop on while it is wet", runway: "This runway is too short for the autopilot to stop on", turbulence: "Too rough for the autopilot to land", wind: `Too windy: the autopilot lands this aircraft in up to ${all} kt`, crosswind: `Too much crosswind: the autopilot lands this aircraft in up to ${side} kt from the side` }[bar];
}
/** The menu offers the automatic landing only where the autopilot can do it. */
function autoNote() {
  if (!S.strip || !S.wf || glider) return;
  const b = document.querySelector("#mStart [data-start=auto]"), bar = S.autolandBar(); b.dataset.said ??= b.lastElementChild.textContent; b.dataset.bar = bar ?? "";
  b.setAttribute("aria-disabled", !!bar); b.lastElementChild.textContent = bar ? `${barText(bar)}. ${bar === "runway" ? "Choose another airport" : bar === "wet" ? "Choose another airport or dry weather" : bar === "ice" ? "Choose weather without ice" : "Choose a calmer sky"}` : b.dataset.said;
}
$("selHdg").onchange = () => { if (S.apOn || S.fdOn) { const v = apField("selHdg"); if (v !== null) { S.ap.setHdg((v % 360) * D2R); apButtons(); } } };
$("selAlt").onchange = () => { if (S.apOn || S.fdOn) { const v = apField("selAlt"); if (v !== null) { S.ap.setAlt(apM(), v * 0.3048); apButtons(); } } };
$("selSpd").onchange = () => { if (S.apOn || S.fdOn) { const v = apField("selSpd"); if (v !== null) { apSpeed(v * KT); apButtons(); } } };
// leaving a field with an unsent edit (e.g. cleared, then clicked away without a change event) restores the target
["selHdg", "selAlt", "selSpd"].forEach(id => $(id).addEventListener("blur", () => { if (S.apOn || S.fdOn) apSelFields(true); }));

function setCam(m) {
  desk?.clearCamera(m);
  seat.reset();
  S.cam = m; orbit.enabled = m === "orbit"; S.look = [0, 0]; view.near = 1; view.pan = [0, 0]; layout();
  document.querySelectorAll("[data-cam]").forEach(b => b.classList.toggle("on", b.dataset.cam === m));
  camera.fov = baseFov(); camera.updateProjectionMatrix();
  if (m === "orbit") { const p = planePos(); orbit.target.copy(p); camera.position.copy(p).add(new THREE.Vector3(12, 5, 12)); }
  if (m === "chase") placeCameraBehind();
}
// The throttle lever in the cabin can be taken with the mouse or a finger and pushed: it follows the pointer along the way it moves on the screen.
const grip = {
  on: null, v: new THREE.Vector3(),
  /** Where the handle is on the screen with the throttle at f, in pixels; null while it can't be seen. */
  spot(f) { const l = cabin.levers.throttle, was = l.rotation.x; l.rotation.x = cabin.swing(f); l.updateWorldMatrix(true, false); const v = cabin.handle(this.v); l.rotation.x = was; l.updateWorldMatrix(true, false); v.project(camera); const r = $("view").getBoundingClientRect(); return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1 && v.z > -1 ? [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height] : null; },
  near(e) { if (!cabin.handle || !cabin.group.visible || S.cam !== "cockpit" || menu.on || S.crashed || S.paused || desk?.viewName || e.target.closest?.("a, button, #panel, #map, #help")) return false; const p = this.spot(input.throttle); return !!p && Math.hypot(e.clientX - p[0], e.clientY - p[1]) < (e.pointerType === "touch" ? 46 : view.h * 0.04); },
  take(e) { if (e.button || !this.near(e)) return false; const a = this.spot(0), b = this.spot(1); if (!a || !b) return false; const d = [b[0] - a[0], b[1] - a[1]]; this.on = { id: e.pointerId, x: e.clientX, y: e.clientY, from: input.throttle, d, l: Math.max(900, d[0] ** 2 + d[1] ** 2) }; document.body.classList.add("grip"); return true; },
};
addEventListener("pointermove", e => {
  if (grip.on?.id === e.pointerId) { const g = grip.on; if (e.pointerType !== "touch" && !e.buttons) { grip.on = null; return; } input.throttle = Math.max(0, Math.min(1, g.from + ((e.clientX - g.x) * g.d[0] + (e.clientY - g.y) * g.d[1]) / g.l)); }
  else if (!grip.on && e.pointerType !== "touch" && !e.buttons && cabin.handle) document.body.classList.toggle("grip", grip.near(e));
});
for (const t of ["pointerup", "pointercancel"]) addEventListener(t, e => { if (grip.on?.id === e.pointerId) { grip.on = null; document.body.classList.remove("grip"); } }, true);
addEventListener("blur", () => { grip.on = null; });
// Turning the view by dragging, in every situation (turn.js). The aircraft follows the mouse, as in the hangar; in the cockpit the pilot looks where the mouse goes.
const drag = turning({
  may: e => !(document.body.classList.contains("ready-to-fly") && grip.take(e)) && document.body.classList.contains("ready-to-fly") && !(S.cam === "orbit" && !menu.on && !wreck.on),                          // the orbit view turns itself (OrbitControls)
  two: () => !grip.on && S.cam !== "tower" && !menu.on && !wreck.on,
  both(dx, dy, k) {
    const most = v => Math.max(-0.45, Math.min(0.45, v)); view.pan = [most(view.pan[0] + dx / view.w), most(view.pan[1] + dy / view.h)]; aim();
    if (S.cam !== "orbit") view.near = Math.max(S.cam === "cockpit" ? 0.5 : 0.35, Math.min(S.cam === "cockpit" ? 1.2 : 4, view.near / k));               // the orbit view zooms by itself
    if (S.cam === "cockpit") { camera.fov = baseFov() * view.near; camera.updateProjectionMatrix(); }
  },
  turn(dx, dy, e) {
    const k = 0.005;
    if (menu.on) { menu.turn += dx * k; if (e.pointerType !== "touch") menu.tilt = Math.max(-0.4, Math.min(1.1, menu.tilt + dy * k)); menu.rest = 1.5; return; }      // a finger that moves up or down scrolls the page
    if (wreck.on) return crashView.turn(dx, dy);
    S.look = [S.look[0] + (S.cam === "chase" ? dx : -dx) * k, Math.max(-1.2, Math.min(1.2, S.look[1] - dy * k))];
  },
});
$("view").addEventListener("wheel", e => { if (wreck.on && !menu.on) crashView.zoom(Math.exp(Math.max(-120, Math.min(120, e.deltaMode ? e.deltaY * 30 : e.deltaY)) * 0.0022)); }, { passive: true });
addEventListener("resize", layout);

function downloadCsv() {
  const cols = ["t", "N", "E", "h_msl", "V", "alpha_deg", "beta_deg", "phi_deg", "theta_deg", "psi_deg", "p_dps", "q_dps", "r_dps", "nz", "de_deg", "da_deg", "dr_deg", "throttle", "thrust_N"];
  if (S.rec.some(r => r.advanced)) cols.push("advanced", "fuel_kg", "mass_kg", "cg_aft_pct", "ice_pct", "grip", "wake", "motor");
  const txt = [cols.join(","), ...S.rec.map(r => cols.map(c => +r[c].toFixed(5)).join(","))].join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/csv" }));
  a.download = `${design ? "wingwright" : "navion"}_${S.place.icao}_${new Date().toISOString().slice(0, 19).replace(/:/g, "")}.csv`; a.click();
}

// ------------------------------------------------------------------ what the flight reports back (flight.js)
function sample(c) { if (S.t >= S.nextRecT - 1e-9) { record(c); if (flightTest) sampleTest(c); S.nextRecT += 0.05; } }   // 20 Hz in simulation time
function tailwind() {
  flash("Tailwind: outside the flight model", "Air from behind is beyond the linear aerodynamic model, so the aircraft cannot be brought to rest here." +
    (S.apOn && S.ap.lat === "ROLLOUT" ? " Autoland will not report a stop." : ""), 10, "#a35200");
}
function stopped({ onRunway }) {
  apButtons(); S.parkThrottle = input.throttle;
  if (onRunway) flash("Autoland complete", "Stopped on the runway. Autopilot off, parking brake on", 3, "#1f6b3c");
  else flash("Stopped off the runway", "Autoland not completed. Autopilot off, parking brake set", 6, "#a35200");
}
function parked() { S.parkThrottle = 0; }              // the end of a landing flown by hand: throttle closed, parking brake on
// One flight-recorder row for the current state (simulation time S.t).
function record(c) {
  if (S.rec.length >= 72000) return;
  const a = aero(S.x, c, 0, S.env), g = gearForces(S.x, c, S.env);
  const [phi, theta, psi] = eulerFromQuat(S.x);
  S.rec.push({ t: S.t, N: S.x[0], E: S.x[1], h_msl: -S.x[2], V: a.diag.V, alpha_deg: a.diag.alpha / D2R, beta_deg: a.diag.beta / D2R,
    phi_deg: phi / D2R, theta_deg: theta / D2R, psi_deg: psi / D2R, p_dps: S.x[6] / D2R, q_dps: S.x[7] / D2R, r_dps: S.x[8] / D2R,
    nz: -(a.F[2] + g.F[2]) / (AC.W * (S.env.systems?.massRatio ?? 1)), de_deg: c.de / D2R, da_deg: c.da / D2R, dr_deg: c.dr / D2R, throttle: input.throttle, thrust_N: a.diag.T,
    advanced: +!!S.env.systems, fuel_kg: S.env.systems?.fuel ?? 0, mass_kg: AC.m * (S.env.systems?.massRatio ?? 1),
    cg_aft_pct: (S.env.systems?.cg ?? 0) * 100, ice_pct: (S.env.systems?.ice ?? 0) * 100, grip: S.env.systems?.grip ?? 1,
    wake: S.env.systems?.wake ?? 0, motor: S.env.systems?.motor ?? 0 });
}
// Flight-test card (designs only): one 20 Hz sample, see flighttest.js
function sampleTest(c) {
  const a = aero(S.x, c, 0, S.env), m = apM();
  flightTest.sample({ t: S.t, V: a.diag.V, h: m.h, rho: a.diag.rho, phi: m.phi, alpha: a.diag.alpha, alphaStall: AC.alphaStall, nz: -a.F[2] / AC.W,
    throttle: input.throttle, wheels: S.contacts.length, N: m.N, E: m.E, groundSpeed: Math.hypot(m.vN, m.vE), helix: Math.abs(S.x[6]) * AC.b / (2 * a.diag.V), full: Math.abs(c.da) > 0.98 * design.lim.da });
}
function drawTestCard() {
  const p = flightTest.p, n = v => v.toFixed(0), at = k => predicted(p, k, S.strip.hA), rows = [   // before a test: predictions at this airport
    ["toRoll", "Take-off roll", at("toRoll"), v => `${n(v)} m`], ["stall", "Stall speed (EAS)", p.vsEAS, v => `${n(v / KT)} kt`],
    ["helix", "Roll rate at 100 kt", p.helix ?? null, v => `${n(v * 2 * 100 * KT / AC.b / D2R)}°/s`],
    ["climb", "Best climb", at("roc"), v => `${n(v * 196.85)} ft/min`], ["vmax", "Top speed, level", at("vmax"), v => `${n(v / KT)} kt`]];
  $("cardRows").innerHTML = rows.map(([k, name, ref, f]) => {
    const d = flightTest.done[k], r = d ? d.ref : ref;
    return `<tr><td>${name}</td><td>${r === null ? "none" : f(r)}</td><td>${d ? `${f(d.got)}${d.ref ? ` <small>${d.got >= d.ref ? "+" : "−"}${Math.abs((d.got / d.ref - 1) * 100).toFixed(0)} %</small>` : ""}` : "–"}</td></tr>`;
  }).join("") + (design.strength ? `<tr><td>Wing breaks at</td><td>${design.strength.breaks[0].toFixed(1)} g</td><td>${S.broken && !S.broken.flutter ? `${S.broken.load.toFixed(1)} g` : `<small>most so far</small> ${S.loadMax.toFixed(1)} g`}</td></tr>` : "");
}
// The wing gave way: it flies off on its own, the rest falls.
function broken(b) {
  apButtons(); if (!menu.on) sound.hit(1, true); setAssistOff();
  const w = plane.userData.parts.wings?.find(w => w.side === b.side), off = plane.userData.parts.breakOff?.(b.side);
  if (w || off) { const mesh = off || w.group.clone(); (off ? plane : w.group).matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale); scene.add(mesh); const C = dcm(S.x), v = i => C[i] * S.x[3] + C[3 + i] * S.x[4] + C[6 + i] * S.x[5];
    wreck.lose(mesh, plane, { side: b.side, up: b.struck ? 0.3 : (b.load ?? 1) < 0 ? -1 : 1, v: [v(1), -v(2), -v(0)], load: 0.3 * AC.W / 9.81 / AC.S, of: off ? plane.userData.parts.gone(b.side) : (x, y) => b.side * y > 0.52 * (design?.geom.w ?? 1.2), worn: off ? null : w.group, skip: model ? null : cabin.group }, around()); }
  if (b.struck) return flash("A wing is gone", `It hit a ${b.struck}`, 12, "#b3201b");
  flash(b.flutter ? `The wing fluttered off at ${Math.round(b.eas / KT)} kt` : `The wing broke at ${b.load.toFixed(1)} g`, b.flutter ? "Air and structure fed each other's vibration. A stiffer skin or a lower speed prevents it" : `What gave way first: ${b.what}. Design limit ${design.strength.limit[b.load > 0 ? 0 : 1].toFixed(1)} g`, 12, "#b3201b");
}
/** The tail came down on the ground while the wheels still roll, or in the flare. */
function scrape() { if (menu.on) return; sound.hit(0.5); flash("Tail strike", "The tail scrapes along the ground. Let the nose down a little", 4, "#a35200"); }
function setAssistOff() { S.setAssisted(false); $("btnAssist").textContent = "Assist off"; $("btnAssist").setAttribute("aria-pressed", false); }
function crash(why, how) {
  desk?.crash();
  S.landing = null; apButtons(); if (!menu.on) sound.hit(how.kind === "water" && !how.violent ? 0.8 : 1, how.kind !== "water" || how.violent);
  if (!menu.on) breakUp(how);
  if (S.broken) why = S.broken.struck ? `A wing hit a ${S.broken.struck}` : S.broken.flutter ? `The wing fluttered off at ${Math.round(S.broken.eas / KT)} kt` : `The wing broke at ${S.broken.load.toFixed(1)} g: ${S.broken.what}`;
  const ditched = how.kind === "water" && !how.violent && !S.broken; S.why = why; flash(ditched ? "Ditched" : "CRASH", `${why}. ${flyAgain()}`, 1e6, ditched ? "#a35200" : "#b3201b"); lostTask(why);
}
const flyAgain = () => hud.touch ? "Press On the runway or 3 mile final to fly again." : "Press R for the runway, Y for the 3 mile final or Esc for the menu.";
/** On the water in one piece: says how it went once the aircraft lies still, and when it has sunk. */
function tellAfloat() {
  const d = wreck.on && wreck.slide?.stopped ? wreck.slide : null; if (!d || menu.on || !S.message || !$("score").hidden) return; const now = d.sunk ? "sunk" : d.settled ? d.over ? "over" : "up" : null; if (!now || d.told === now) return; d.told = now;
  const { run, t, most } = d.stopped, how = `It stopped within ${Math.round(run)} m and ${t.toFixed(t < 10 ? 1 : 0)} s, with up to ${most.toFixed(1)} g`; S.why = `You came down on water. ${how}`;
  flash(now === "sunk" ? "The aircraft has sunk" : now === "over" ? "Ditched: it turned over" : "Ditched: in one piece", `${now === "sunk" ? `It floated for ${d.afloat < 90 ? `${Math.round(d.afloat)} s` : `${Math.round(d.afloat / 60)} minutes`}` : how}. ${flyAgain()}`, 1e6, "#a35200");
}
const around = () => ({ obstacles: S.obstacles, water: S.water, wave: sea ? (N, E) => sea.swell.height(N, E) : null, runway: (N, E) => S.strip.paved(N, E), fell: o => S.town.fell(o), wind: [S.wind[1], 0, -S.wind[0]] });      // what the wreck meets
function breakUp(how) {
  planePos(plane.position); planeQuat(plane.quaternion); renderer.localClippingEnabled = true;
  plane.userData.stop?.(); wreck.start(plane, S.x, how, { lost: S.env.lost, skip: model ? null : cabin.group, fuel: how.V > 22, load: AC.W / 9.81 / AC.S, craft: { wheels: !S.gearUp, geom: design?.geom ?? null, kind: design?.kind ?? "prop" }, ...around() });
  plane.visible = !wreck.pieces.length; orbit.enabled = false; crashView.start(camera, wreck.focus(plane)); document.body.classList.add("wrecked"); layout();
}
function touchdown({ sink: fpm, along, cross, onRunway }) {
  if (!menu.on) sound.hit(Math.min(1, fpm / 600));
  if (S.landing) S.landing.sink = Math.max(S.landing.sink, fpm);                               // a bounce counts with its hardest touch
  else if (onRunway) S.landing = { sink: fpm, along, wide: Math.abs(cross), auto: S.apOn };
  const grade = !onRunway ? "off the runway" : fpm < 200 ? "smooth" : fpm < 400 ? "firm" : "hard";
  flash(`Touchdown: ${fpm} ft/min (${grade})`, `${Math.abs(along).toFixed(0)} m ${along >= 0 ? "past" : "short of"} the aiming point, ${Math.abs(cross).toFixed(1)} m ${cross >= 0 ? "right" : "left"} of centreline, ${Math.round(dial(S.airspeed()) / KT)} kt`, 8, onRunway ? "#1f6b3c" : "#a35200");
}

// ------------------------------------------------------------------ landing score, shown when the aircraft has stopped
const store = { get: k => { try { return +localStorage.getItem(k) || 0; } catch { return 0; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window: the score is not kept */ } } };
const bestKey = icao => `sixdof-landing-${icao}`;
function scoreLanding() {
  const l = S.landing; S.landing = null; if (menu.on) return;
  const { parts, total } = landingScore(l, S.strip.W / 2), key = task ? `sixdof-challenge-${task.id}` : bestKey(S.place.icao), before = store.get(key), won = task && !l.auto ? medal(total) : 0;
  desk?.land(l, total);
  if (!l.auto && total > before) store.set(key, total);
  $("scoreM").hidden = !won; $("scoreM").className = `coin c${won}`; $("scoreM").title = won ? MEDALS[won - 1][0] : "";
  $("scoreN").textContent = total; $("scoreT").textContent = l.auto ? "The autopilot landed. Can you beat it?" : task ? taskLine(total, won, before) : total > before ? before ? `Your best at ${S.place.name.split(",")[0]}, up from ${before}` : `Your first landing at ${S.place.name.split(",")[0]}` : `Your best here is ${before}`;
  $("scoreP").innerHTML = parts.map(p => `<li><span>${p.name}</span><b>${p.points} of ${p.most}</b><i><u style="width:${p.points / p.most * 100}%"></u></i><small>${p.fact}</small></li>`).join("");
  scoreButtons(); $("score").hidden = false; S.message = null; placeNote();
}
const taskLine = (total, won, before) => `${won ? `${MEDALS[won - 1][0]}. ` : ""}${won < 3 ? `${MEDALS[won][0]} needs ${MEDALS[won][1]} points` : "Nothing left to win here"}${before && total <= before ? `. Your best is ${before}` : ""}`;
const nextTask = () => CHALLENGES[(CHALLENGES.indexOf(task) + 1) % CHALLENGES.length];
function scoreButtons() { $("scoreAgain").textContent = task ? "Try again" : "Land again"; $("scoreNext").textContent = task ? "Next challenge" : "Next airport"; }
/** A challenge that ends in a crash: the card offers another try. */
function lostTask(why) { if (!task || menu.on) return; clearTimeout(lostTask.t); lostTask.t = setTimeout(() => { if (!S.crashed || menu.on) return; $("scoreM").hidden = true; $("scoreN").textContent = "0"; $("scoreT").textContent = why; $("scoreP").innerHTML = ""; scoreButtons(); $("score").hidden = false; S.message = null; placeNote(); }, 3500); }
$("scoreAgain").onclick = () => task?.tow ? resetOnRunway() : resetOnApproach();
$("scoreNext").onclick = () => { if (task) { location.hash = `#challenge=${nextTask().id}`; return; } const i = (AIRPORTS.indexOf(S.place) + 1) % AIRPORTS.length; $("airport").value = i; setAirport(i); resetOnApproach(); };
$("scoreClose").onclick = () => { $("score").hidden = true; };

// ------------------------------------------------------------------ rendering helpers
const UP = new THREE.Vector3(0, 1, 0), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const between = new Between(), follow = new Follower(5);
/** The state of the aircraft that this picture shows (motion.js). */
const inPicture = () => S.crashed ? S.x : between.at(S.x, S.acc / DT);
function planePos(out = new THREE.Vector3()) {
  const [N, E, D] = inPicture(), h = S.strip?.core(N, E) ?? null, lift = h === null ? 0 : 0.08 * Math.max(0, Math.min(1, 2 - (-D - h) / 4));      // the runway is drawn 8 cm above the ground (runway.js)
  return out.set(E, -D - curvatureDrop(N, E) + lift, -N);
}
function planeQuat(out = new THREE.Quaternion()) {
  const C = dcm(inPicture());
  // M = P C^T, P maps NED to three.js (x = E, y = Up, z = -N)
  _m.set(C[1], C[4], C[7], 0, -C[2], -C[5], -C[8], 0, -C[0], -C[3], -C[6], 0, 0, 0, 0, 1);
  return out.setFromRotationMatrix(_m);
}
const camBody = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(0, 0, -1, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 1));
function placeCameraBehind() {
  if (!S.x) return;
  const psi = eulerFromQuat(inPicture())[2], p = planePos();
  const [back, up] = behind(); camera.position.set(p.x - Math.sin(psi) * back, p.y + up, p.z + Math.cos(psi) * back);
}
/** How far behind the aircraft the camera follows, and how far above it [m]. */
function behind() {
  const back = plane.userData.parts.back ?? 16, far = tall() ? Math.max(back, AC.b / 2 / (0.8 * Math.tan(baseFov() * D2R / 2) * view.w / view.h)) : back; return [far * view.near, 4 * far / back * view.near];
}
let wide = 0;                                                      // how much the view behind the aircraft opens with speed [deg]
function updateCamera(dt) {
  const clear = S.town.view?.value; if (clear) clear.w = wreck.on ? 1 : 0;
  if (wreck.on) { crashView.update(dt, camera, wreck.focus(plane), (plane.userData.parts.back ?? 16) * (wreck.rest ? 1.3 : 1.7), wreck.rest); clear?.set(crashView.at.x, crashView.at.y, crashView.at.z, 1); return; }      // after a crash the camera leaves the aircraft, and trees in front of the wreck fade
  if (desk?.shot()) return;
  const p = planePos(), q = planeQuat();
  if (S.cam === "cockpit") {
    camera.position.copy(new THREE.Vector3(...(plane.userData.parts.eye || [1.0, -0.33, -0.82])).applyQuaternion(q).add(p));
    camera.quaternion.copy(q).multiply(camBody)
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(S.look[1] - (plane.userData.parts.tilt?.[inCabin() ? 0 : 1] ?? (inCabin() ? 0.3 : 0.1)), S.look[0], 0, "YXZ")));
  } else if (S.cam === "chase") {
    const psi = eulerFromQuat(inPicture())[2] + S.look[0];
    const [back, up] = behind(), want = new THREE.Vector3(p.x - Math.sin(psi) * back * Math.cos(S.look[1]), p.y + up + back * Math.sin(-S.look[1]), p.z + Math.cos(psi) * back * Math.cos(S.look[1]));
    follow.update(camera.position, want, dt);
    const gh = displayGround(-camera.position.z, camera.position.x) - curvatureDrop(-camera.position.z, camera.position.x);
    camera.position.y = Math.max(camera.position.y, gh + 1.5); follow.keep(camera.position);
    camera.lookAt(p.x, p.y + 1, p.z);
    // the faster, the wider the view: up to 7 degrees more, between 1.5 and 4 times the stall speed
    const f = still || tall() ? 0 : Math.max(0, Math.min(1, (S.lastV / S.vStall(0) - 1.5) / 2.5)) || 0; wide += (7 * f * f * (3 - 2 * f) - wide) * (1 - Math.exp(-dt * 1.2));
    camera.fov = baseFov() + wide; camera.updateProjectionMatrix();
  } else if (S.cam === "tower") {
    const aim = S.strip.aimPoint(S.end), side = S.strip.point(S.strip.local(aim.N, aim.E).s, (S.end === 0 ? 1 : -1) * (S.strip.W / 2 + 140));
    camera.position.set(side.E, aim.h + 22 - curvatureDrop(side.N, side.E), -side.N);
    camera.lookAt(p);
    const d = camera.position.distanceTo(p);
    if (!drag.on && !S.paused) S.look = S.look.map(v => v * Math.exp(-dt * 1.5)); const away = Math.min(1, Math.hypot(...S.look) * 6);      // a look around from the tower, then back to the aircraft
    camera.fov = Math.max(1.5, Math.min(baseFov(), 2 * Math.atan(14 / d) / D2R)); camera.fov += (baseFov() - camera.fov) * away; camera.updateProjectionMatrix(); camera.rotateX(S.look[1]); camera.rotateOnWorldAxis(UP, S.look[0]);
  } else if (S.cam === "orbit") {
    const delta = p.clone().sub(orbit.target);
    orbit.target.copy(p); camera.position.add(delta); orbit.update();
  }
}

// ------------------------------------------------------------------ start menu: the world runs behind it
// The autopilot flies an approach while the reader scrolls; the camera circles with the scroll position.
const pages = $("menu"), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
AIRPORTS.forEach((a, i) => {
  const b = document.createElement("button"), t = (a.le.hdg - 90) * D2R, x = 24 * Math.cos(t), y = 24 * Math.sin(t);
  b.type = "button"; b.innerHTML = `<svg viewBox="0 0 54 54" aria-hidden="true"><path d="M${27 - x} ${27 - y}L${27 + x} ${27 + y}"/></svg><b>${a.name.split(",")[0]}</b><span>${a.note[0].toUpperCase() + a.note.slice(1)}</span><em></em>`;
  b.onclick = () => { freeFlight(); $("airport").value = i; setAirport(i); showOff(); placeNote(); }; $("mTiles").append(b);
});
function placeNote() {
  pressed([...$("mTiles").children], $("mTiles").children[+$("airport").value]);
  [...$("mTiles").children].forEach((b, i) => { const n = store.get(bestKey(AIRPORTS[i].icao)); b.lastChild.textContent = n ? `Best landing ${n}` : ""; });
  $("mNote").textContent = `Runway ${S.place.le.id}/${S.place.he.id}: ${Math.round(S.strip.L).toLocaleString("en-GB")} m long, ${Math.round(S.strip.hA).toLocaleString("en-GB")} m above the sea.`;
}
function showOff() { if (glider) resetOnRunway(); else { resetOnApproach(); $("apAPR").click(); } S.message = null; }              // an approach flown by the autopilot
function clock(v) { $("time").value = v; $("time").dispatchEvent(new Event("input")); $("clock").value = v; $("clockOut").value = $("timeLbl").textContent; }
$("clock").oninput = e => { menu.own = true; clock(+e.target.value); };
function openMenu() {
  desk?.leaveFlight();
  pause.show(false); menu.on = true; menu.at = menu.turn = menu.tilt = 0; document.body.classList.remove("flying"); settings(false); S.paused = false; pages.scrollTop = 0; camera.fov = 38; layout(); showOff(); placeNote(); autoNote(); $("clock").value = $("time").value; $("clockOut").value = $("timeLbl").textContent;
  $("mKeys").textContent = hud.touch ? glider ? "The stick is on the right." : "The stick is on the right, the throttle on the left." : glider ? "Arrow keys steer, X works the speed brake. Press H for the rest." : "Arrow keys steer, + and \u2212 set the throttle. Press H for the rest.";
}
function fly(start) {
  if (start === "task") start = task.tow ? "runway" : "air"; else if (task) freeFlight();
  menu.on = false; document.body.classList.add("flying"); layout(); desk.applyCamera();
  if (start === "runway") resetOnRunway();
  else if (start === "cruise") resetAtCruise();
  else resetOnApproach(start === "short");
  if (start === "auto") {
    flash(`Automatic landing, runway ${rwyName()}`, `The autopilot flies the approach and brakes to a stop. ${hud.touch ? "To take over, tap Autopilot in the menu" : "Press Z to take over"}`, 6); $("apAPR").click();
  }
  document.activeElement?.blur();
}
document.querySelectorAll("[data-start]").forEach(b => { b.onclick = () => (b.dataset.start === "auto" && b.dataset.bar ? pages.scrollTo({ top: $(["runway", "wet"].includes(b.dataset.bar) ? "mPlace" : "mSky").offsetTop, behavior: still ? "auto" : "smooth" }) : fly(b.dataset.start)); });
$("btnMenu").onclick = e => { if (phone.on) openMenu(); else pause.show(true, !e.detail); }; $("btnCam").onclick = () => setCam(S.camModes[(S.camModes.indexOf(S.cam) + 1) % S.camModes.length]);
pages.addEventListener("keydown", e => e.stopPropagation());                                  // keys in the menu do not move the aircraft
const SIZE = design ? Math.max(0.8, Math.hypot(design.geom.b, design.geom.L) / 16.2) : 1;                                                    // the pictures below are for an aircraft as large as the C-101
const SHOTS = [[2.5, 0.10, 15, 0.16], [2.15, -0.02, 27, 0.29], [0.75, 0.13, 42, 0.12], [-0.45, -0.04, 19, 0.2], [-2.3, 0.16, 13, 0.16]];   // around the nose, up, distance, how far above the middle of the picture
function menuCamera(dt) {
  const want = pages.scrollTop / Math.max(1, pages.clientHeight), last = SHOTS.length - 1; menu.at = still ? want : menu.at + (want - menu.at) * (1 - Math.exp(-dt * 5)); if (drag.on) menu.rest = 1.5; else menu.rest -= dt; if (!still && menu.rest < 0) menu.turn += dt * 0.025 * Math.min(1, -menu.rest);
  if (S.crashed || S.autolandDone || S.t > (glider ? 200 : 400)) showOff();
  if (!menu.own && (!design || ready)) { const v = +(8.7 + 2.6 * Math.min(1, menu.at / 2)).toFixed(1); if (v !== +$("time").value) clock(v); }
  const f = Math.min(last - 1e-6, Math.max(0, menu.at)), i = Math.floor(f), t = (f - i) ** 2 * (3 - 2 * (f - i)), [az, el, d0, up] = SHOTS[i].map((a, k) => a + (SHOTS[i + 1][k] - a) * t);
  const p = planePos(), psi = eulerFromQuat(inPicture())[2] + az + menu.turn, high = Math.max(-0.5, Math.min(1.35, el + menu.tilt)), d = d0 * SIZE * Math.max(1, 1.15 / camera.aspect);
  camera.position.set(p.x + Math.sin(psi) * Math.cos(high) * d, p.y + Math.sin(high) * d, p.z - Math.cos(psi) * Math.cos(high) * d);
  const gh = displayGround(-camera.position.z, camera.position.x) - curvatureDrop(-camera.position.z, camera.position.x); camera.position.y = Math.max(camera.position.y, gh + 1.2);
  camera.lookAt(p); camera.rotateX(-(camera.aspect < 0.8 ? Math.min(0.3, up * 1.7) : up) * camera.fov * D2R);
}

// ------------------------------------------------------------------ main loop
let last = performance.now(), knocked = 0, tileTimer = 0, cardTimer = 0, counterTimer = 0;
const COUNT = ["Power", "Above ground", "Angle of attack", "Sideslip", "Load", "Trim", "Gear", "Brakes"].map(k => {
  const d = document.createElement("div"); d.innerHTML = `<span>${k}</span><b></b>`; $("counters").appendChild(d); return d.lastChild; });
$("counters").insertAdjacentHTML("beforeend", `<div id="cYoke" title="Stick position"><div id="yoke"><i></i></div></div>`);
function showCounters({ a, nz, agl }) {
  const deg = v => Number.isFinite(v) ? `${(v / D2R).toFixed(1).replace(/^-(?=0\.0$)/, "")}°` : "--", air = a.V > 10;
  const put = [S.running ? `${Math.round(input.throttle * 100)} %` : "off", Number.isFinite(agl) ? `${Math.round(agl / 0.3048).toLocaleString("en-GB")} ft` : "--", air ? deg(a.alpha) : "--", air ? deg(a.beta) : "--", `${nz.toFixed(2)} g`, deg(input.trim), S.gearUp ? "up" : "down", S.park ? "parked" : input.brake > 0 ? "on" : "off"];
  COUNT.forEach((e, i) => { if (e.textContent !== put[i]) e.textContent = put[i]; });
  COUNT[7].classList.toggle("lit", S.park || input.brake > 0); COUNT[6].classList.toggle("lit", S.gearUp);
  $("kPower").firstChild.style.height = `${input.throttle * 100}%`; $("kPower").children[1].textContent = S.running ? `${Math.round(input.throttle * 100)} %` : "Off"; $("kBrake").lastChild.textContent = S.park ? "Parking brake is set" : input.brake > 0 ? S.contacts.length ? "Wheel brakes on" : "Wheel brakes: only on the ground" : "Wheel brakes (hold)";
  for (const [id, text] of [["btnAirbrake", S.airbrakeOut ? "Speed brake out" : "Speed brake in"], ["btnCam", `View: ${desk?.viewName || { cockpit: "cockpit", chase: "behind", tower: "tower", orbit: "orbit" }[S.cam]}`], ["btnPause", S.paused ? "Continue" : "Pause"], ["apAP", S.apOn ? "Autopilot on" : "Autopilot off"]]) if (!hud.touch && $(id).textContent !== text) $(id).textContent = text;
  $("yoke").firstChild.style.transform = `translate(${input.stick[0] * 11}px, ${input.stick[1] * 11}px)`;
}
function frame(now) {
  requestAnimationFrame(frame);
  const since = (now - last) / 1000, dtReal = Math.min(0.1, since); last = now; phone.before();
  for (const ev of desk?.open ? [] : input.update(dtReal, !S.x || input.keys.has("ShiftLeft") || input.keys.has("ShiftRight") ? undefined : S.reach(), S.assisted)) {
    if (menu.on) continue;
    if (ev === "camera") setCam(S.camModes[(S.camModes.indexOf(S.cam) + 1) % S.camModes.length]);
    if (ev === "pause") holdOn();
    if (ev === "reset") resetOnRunway();
    if (ev === "approach") resetOnApproach();
    if (ev === "cruise") resetAtCruise();
    if (ev === "gear") gear();
    if (ev === "airbrake") airbrake();
    if (ev === "map") { pause.show(false); map.toggle(); }
    if (ev === "help") $("help").classList.toggle("open");
    if (ev === "hud" && !desk?.restore()) { S.showHud = !S.showHud; document.body.classList.toggle("clean", !S.showHud); layout(); }
    if (ev === "keys") showKeys(document.body.classList.contains("nokeys"));
    if (ev === "assist") setAssist(!S.assisted);
    if (ev === "sound") setSound();
    if (ev === "engine") switchEngine();
    if (ev === "flapsDown" || ev === "flapsUp") flaps(ev === "flapsDown" ? 1 : -1);
    if (ev === "autopilot") { S.apOn ? apDisengage(false) : apEngage(); apButtons(); }
    if (ev === "mouse") flash(input.mouseYoke ? "Mouse yoke ON" : "Mouse yoke off", input.mouseYoke ? "Stick follows the mouse pointer from the middle of the view" : "", 2.5, "#1f2a1b");
  }
  // pilot override: stick moved beyond 0.35 disconnects the AP (flight director stays on)
  if (!desk?.open && S.apOn && (Math.abs(input.stick[0]) > 0.35 || Math.abs(input.stick[1]) > 0.35)) { apDisengage(true); apButtons(); }
  if (menu.on && S.systems) S.systems.ice = 0;                                   // the aircraft behind the menu flies on for as long as somebody reads
  if (S.apOn && S.env.systems?.ice > ICE_LIMIT) { apDisengage(false); apButtons(); flash("Autopilot off: too much ice", "Fly by hand. Switch anti-ice on in Flight desk", 8, "#a35200"); }
  if (!desk?.open && S.park && input.throttle > S.parkThrottle + 0.02) { S.park = false; S.landed = false; if (S.running) flash("Parking brake released", "", 2, "#1f2a1b"); }
  if (!S.paused && !S.crashed && ground()) {                                   // nobody flies behind the curtain
    S.acc += dtReal;
    let n = 0;
    while (S.acc >= DT && n < 40 && !S.crashed) { const was = S.x; S.step(input); between.step(was, S.x); S.acc -= DT; n++; }   // stop at a crash
    if (S.landing) S.landing.wide = S.airborneFor > 8 ? NaN : S.contacts.length ? Math.max(S.landing.wide, Math.abs(S.strip.local(S.x[0], S.x[1]).c)) : S.landing.wide;
    if (S.landing && !(S.landing.wide >= 0)) S.landing = null;                                 // a touch and go: score the next one
  }
  if (flightTest && (cardTimer -= dtReal) < 0) { cardTimer = 0.5; drawTestCard(); }
  // autoland completion is checked inside step() (checkAutolandStop), once per physics step
  if (S.apOn || S.fdOn) apSelFields();
  // telemetry and derived values
  const c = S.c;
  const a = aero(S.x, { ...c, thrust: S.env.systems ? c.thrust : thrust(S.power, S.airspeed(), isa(-S.x[2]).rho) }, 0, S.env);
  const [phi, theta, psi] = eulerFromQuat(S.x);
  const C = dcm(S.x), vN = [C[0] * S.x[3] + C[3] * S.x[4] + C[6] * S.x[5], C[1] * S.x[3] + C[4] * S.x[4] + C[7] * S.x[5], C[2] * S.x[3] + C[5] * S.x[4] + C[8] * S.x[5]];
  const gnd = gearForces(S.x, c, S.env);
  const nz = -(a.F[2] + gnd.F[2]) / (AC.W * (S.env.systems?.massRatio ?? 1));
  S.Vtrend += ((a.diag.V - S.lastV) / Math.max(dtReal, 1e-3) * 10 - S.Vtrend) * Math.min(1, dtReal * 2); S.lastV = a.diag.V;
  const kg = knownGround(S.x[0], S.x[1]);                 // null while the terrain below is not loaded
  const gh = kg === null ? S.strip.hA : kg;
  // scene
  planePos(plane.position); planeQuat(plane.quaternion);
  if (!S.paused) { const again = wreck.update(dtReal, S.x, [S.wind[1], 0, -S.wind[0]], camera, gfx?.pixels ?? 1, 0.25 + 0.75 * (1 - sky.night), plane); if (again) { sound.hit(1, true); breakUp(again); if (again.kind === "water" && !menu.on) { S.why = "The water broke the aircraft up"; flash("CRASH", `${S.why}. ${flyAgain()}`, 1e6, "#b3201b"); } } else if (wreck.knock && !menu.on && now - knocked > 160) { knocked = now; sound.hit(wreck.knock * 0.6); } }
  if (model) plane.userData.drive({ c, motor: S.env.systems?.motor || 0, dt: S.paused || S.crashed ? 0 : dtReal, gearUp: S.gearUp || wreck.folded, side: S.env.lost, power: S.crashed ? 0 : S.power, turning: S.crashed ? 0 : S.turning, contacts: S.contacts, alpha: a.diag.V > 10 ? a.diag.alpha : 0 });
  else animateNavion(plane, c, S.crashed ? 0 : S.power, S.paused || S.crashed ? 0 : dtReal, S.contacts, S.gearUp || wreck.folded, S.crashed ? 0 : S.turning);
  if (design?.strength) bendWings(plane, Math.max(-1.5, Math.min(2.5, design.strength.tip * S.bend[0])) + (S.shake ? 0.35 * S.shake * Math.sin(now * 0.05) : 0), S.env.lost);
  plane.userData.parts.disc.material.opacity *= S.cam === "cockpit" ? 0.7 : 1; plane.userData.within = S.cam === "cockpit";
  const inside = S.cam === "cockpit" && !menu.on && !wreck.on; plane.userData.parts.canopy.visible = plane.userData.parts.dash.visible = !inside; plane.userData.parts.hull.forEach(m => { m.visible = !inside; }); plane.userData.parts.cowl.visible = inside; cabin.group.visible = inside; cabin.show?.(inside);
  const sh = Math.max(0, -S.x[2] - gh);
  shadow.position.set(S.x[1], gh - curvatureDrop(S.x[0], S.x[1]) + 0.12, -S.x[0]);
  shadow.scale.set(AC.b / 2.04, 3.4, 1); shadow.rotation.z = -psi + Math.PI / 2;
  shadow.visible = plane.visible && !gfx?.shade.size; shadow.material.opacity = 0.38 * Math.max(0, 1 - sh / 80) * (0.3 + 0.7 * (1 - sky.night));
  desk?.scene();
  sky.follow(plane.position);
  updateFinish(plane, inside, S.land, sh);
  lamps.forEach(l => { const { side, flash } = l.userData, t = now / 1000 % 1.2; l.visible = !(S.systems?.enabled && S.systems.electric) && plane.visible && !(side && side === S.env.lost) && sky.night > 0.35 && !(inside && !side) && (!flash || t < 0.06 || (t > 0.16 && t < 0.22)); l.scale.setScalar(flash ? 2.2 : 0.7); l.position.set(0, 0, 0); lampSpots().get(side)(l.position); if (!side) { _v.subVectors(camera.position, l.position).normalize(); const back = -_v.dot(_v2.set(1, 0, 0).applyQuaternion(plane.quaternion)); l.material.opacity = Math.max(0, Math.min(1, (back - 0.17) / 0.34)); } });      // the white one shines backwards, 70 degrees to each side, and fades out beyond
  S.strip.updatePapi(S.x[0], S.x[1], -S.x[2] + 0.8, (gfx?.pixels ?? 1) / Math.tan(camera.fov * D2R / 2) / 2);
  if (S.landing && S.contacts.length > 2 && Math.hypot(S.x[3], S.x[4]) < 1) scoreLanding();
  if (menu.on) { if (!desk?.open) menuCamera(dtReal); } else updateCamera(dtReal);
  const visualDt = S.paused ? 0 : dtReal;
  const wheels = S.contacts.length ? Math.hypot(S.x[3], S.x[4]) : 0;
  if (inside && !still) seat.update(visualDt, camera, nz, wheels, S.shake, S.turb);
  const rain = sky.rainAt(rainfall, camera.position.y - S.strip.hA);
  drops?.update(visualDt, camera, S.wind, quality, still);
  if (gfx) gfx.glass(visualDt, inside && !still ? rain : 0, a.diag.V);
  if (S.crashed) tellAfloat();
  tileTimer += dtReal;
  if (tileTimer > 0.15 || !S.land.fine || S.land.more) {
    tileTimer = 0;
    const cN = -camera.position.z, cE = camera.position.x;
    S.land.update(cN, cE, Math.max(1, camera.position.y + curvatureDrop(cN, cE) - displayGround(cN, cE)), camera);
    const ts = S.land.stats; $("tiles").textContent = S.land.problem ?? (S.land.hMid ? `${ts.loaded} ground tiles${ts.photos ? `, ${ts.photos} with satellite photos` : ""}` : "Loading the scenery");
    $("tiles").classList.toggle("warn", !!S.land.problem);
    const near = $("esri"), of = ts.photos ? S.place.icao : ""; if ((near.dataset.of ?? "") !== of) { near.dataset.of = of; near.hidden = !of; if (of) near.innerHTML = `. ${S.land.source.credit}`; layout(); }      // the credit gets longer: make room
  }
  if ($("out").clientWidth !== view.w || $("out").clientHeight !== view.h) layout();
  sky.update(visualDt, camera, S.wind); sea?.update(visualDt, S.wind, S.place.icao); S.town.update(camera, S.wind, dtReal);
  S.land.deliver(); if (gfx) { gfx.shade.update(camera, Math.max(1, camera.position.y + curvatureDrop(-camera.position.z, camera.position.x) - displayGround(-camera.position.z, camera.position.x)), plane, Math.max(12, AC.b * 0.75), S.town.group.children, S.town.stamp); gfx.dark(sky.night); mirror?.update(inside || !gfx.L.mirror || !gfx.target ? null : [gfx.target.width, gfx.target.height].map(v => Math.max(1, Math.round(v * gfx.L.mirror))), camera, plane, plane.position.y - sh, lamps); gfx.render(scene, camera); } curtain(); gfx?.tune(since, document.hidden || !opened || !S.land.there);
  if (hud.touch) drawTouch(); else drawKeys();
  if ((counterTimer -= dtReal) < 0) { counterTimer = 0.1; if (!$("panel").classList.contains("collapsed")) drawGraphics(); showCounters({ a: a.diag, nz, agl: kg === null ? NaN : S.clearance(kg) }); }
  // HUD
  const msg = S.message && performance.now() < S.msgUntil ? S.message : null;
  const aLim = design ? stallAngle(S.flap) - .065 * (S.env.systems?.ice || 0) : 12 * D2R, linLimit = a.diag.alpha > aLim && !gnd.contacts.length;
  const apG = S.apOn || S.fdOn, MAG = "#e06cff";
  const Vlim = S.vStall(), wing = design?.strength, vne = wing && VNE, Veas = dial(a.diag.V);      // speeds as on the dial
  const alive = Math.max(0, Math.min(1, (Veas / KT - 10) / 15));      // a pitot tube gives no reading in a light wind: the needle comes alive between 10 and 25 kt
  const strain = !wing || S.env.lost || S.contacts.length ? null : S.shake ? "FLUTTER: slow down now" : S.load > wing.limit[0] || S.load < wing.limit[1] ? `${S.load.toFixed(1)} g: past the design limit of ${wing.limit[S.load > 0 ? 0 : 1].toFixed(1)} g` : Veas > vne ? "Faster than this design is made for: slow down" : null;
  const ils = S.strip.aimPoint(S.end), away = Math.hypot(ils.N - S.x[0], ils.E - S.x[1]), bearing = Math.atan2(ils.E - S.x[1], ils.N - S.x[0]), course = rwyCourse();
  const shown = {
    power: S.power, flap: S.flap, airbrake: S.airbrake, mach: a.diag.V / isa(-S.x[2]).a, Veas: Veas * alive, course, bearing, dme: away / 1852, cdi: wrap(bearing - course) / (2.5 * D2R), gs: (3 * D2R - Math.atan2(-S.x[2] - ils.h, away)) / (0.7 * D2R),
    card: $("score").hidden ? 0 : $("score").offsetLeft + $("score").offsetWidth, inCabin: inCabin(), show: S.showHud && !menu.on, phi, theta, psi, V: a.diag.V, Vtrend: S.Vtrend, hMSL: -S.x[2], agl: kg === null ? NaN : S.clearance(kg),
    vs: -vN[2], fpa: a.diag.V > 5 ? Math.atan2(-vN[2], Math.hypot(vN[0], vN[1])) : NaN,
    alpha: a.diag.V > 10 ? a.diag.alpha : NaN, beta: a.diag.V > 10 ? a.diag.beta : NaN, nz, throttle: input.throttle, trim: input.trim, brake: input.brake, park: S.park, gearUp: S.gearUp,
    slip: -(a.F[1] + gnd.F[1]) / (AC.W * (S.env.systems?.massRatio ?? 1)), turnRate: (S.x[7] * Math.sin(phi) + S.x[8] * Math.cos(phi)) / Math.max(0.2, Math.cos(theta)), stick: input.stick, pedal: input.pedal, speedBugs: [[Vlim / KT, "#ffb000"], ...(wing ? [[vne / KT, "#ff4b3a"]] : []), ...(apG && S.ap.thr === "SPD" ? [[S.ap.V_ias / KT, MAG]] : [])],
    altBugs: apG && S.ap.vert === "ALT" ? [[S.ap.h_sel / 0.3048, MAG]] : null,
    hdgBug: apG && (S.ap.lat === "HDG" || S.ap.lat === "LOC") ? (S.ap.lat === "LOC" ? S.ap.rwy.course : S.ap.psi_sel) : null,
    fma: apG && !(phone.on && S.crashed) ? { modes: S.ap.fma(), ap: S.apOn, fd: S.fdOn } : null,
    selSpd: apG && S.ap.thr === "SPD" ? S.ap.V_ias / KT : 0, selAlt: apG && S.ap.vert === "ALT" ? S.ap.h_sel / 0.3048 : 0,
    fd: apG && (S.fdOn || S.apOn) && S.ap.lat !== "ROLLOUT" ? { phi: S.ap.phi_cmd, theta: S.ap.vert === "PIT" ? S.ap.th_hold : S.ap.th_cmd } : null,
    apDisc: performance.now() - S.apDiscAt < 4000 ? (performance.now() - S.apDiscAt) % 500 < 330 : false,
    message: msg ? msg.msg : (S.paused ? "Paused" : null), submessage: msg ? msg.sub : (S.paused ? (hud.touch ? "Tap Pause to continue" : "Press P to continue") : null),
    messageColor: msg && msg.color ? msg.color : "#1f2a1b",
    warning: S.crashed ? null : strain ? strain : S.env.lost ? null : S.assist.limiting && !S.contacts.length ? "Too slow: add power or lower the nose" : S.gearUp && !S.crashed && kg !== null && -S.x[2] - kg < 150 && vN[2] > 1 ? "The landing gear is still up" : linLimit ? design ? "STALL: push the nose down" : "Angle of attack above 12°: outside the range of the linear model" : null,
  };
  if (phone.on && S.paused || pause.open) shown.message = shown.submessage = null;                                  // a button in the middle says it there
  windows.update(inside && !desk?.viewName, dtReal); desk?.update(shown); map.update(); hud.draw(shown); phone.show(shown);
  // Only the stationary tower hears a fly-by. Relative velocity projected
  // on the line of sight is positive as the aeroplane moves away.
  const tower = S.cam === "tower" && !menu.on && !wreck.on;
  const distance = tower ? camera.position.distanceTo(plane.position) : 0;
  const radial = distance > 1 ? ((plane.position.x - camera.position.x) * vN[1] -
    (plane.position.y - camera.position.y) * vN[2] - (plane.position.z - camera.position.z) * vN[0]) / distance : 0;
  sound.update({ distance, radial, throttle: S.power, turning: S.turning, V: a.diag.V, wheels, dt: visualDt, rain, wet: rainfall, stall: !!shown.warning && a.diag.V > 12, inside, silent: menu.on || S.paused || S.crashed });
  if (cabin.group.visible && (!model || (cabinTick = !cabinTick))) { const y = S.systems?.enabled ? S.systems : null; cabin.update(hud, shown, { running: S.running && !S.crashed, turning: S.turning, fixed: !!S.fixedGear, fuel: y ? y.fuel : null, low: !!y && y.fuel < 0.12 * y.capacity, lights: !!desk?.lights, electric: !!y?.electric }, map.paint, now); }
}

// ------------------------------------------------------------------ start
document.querySelectorAll("[data-wingwright]").forEach(a => { a.href = WINGWRIGHT; });
if (design) {
  document.body.classList.add("design"); document.title = `${design.name} · 6-DOF flight simulator`;
  $("acName").textContent = design.name; $("acSub").textContent = ready ? `${mine.role}, flown on published data and Wingwright's own analysis` : "Your Wingwright design, flown in real time";
  $("editLink").href = design.editUrl; const at = design.editUrl.indexOf("#"); if (at > 0) document.querySelectorAll('a[href*="?view="]').forEach(a => a.setAttribute("href", a.getAttribute("href") + design.editUrl.slice(at)));   // the other sections open with this design $("helpTitle").textContent = "Flying your design";
  $("selSpd").min = AP_SPD[0]; $("selSpd").max = AP_SPD[1];
  if (!design.retract) S.fixedGear = true; gearButton();
  if (ready) { document.body.classList.add("ready"); $("cardFrom").textContent = "Calculated"; $("credit").href = `aircraft/${design.model}/README.md`; }
  document.body.classList.toggle("braked", design.airbrake); document.body.classList.toggle("glider", glider);
  if (glider) { $("btnRunway").textContent = "After the tow"; $("mRun").textContent = "Start after the tow"; $("mRunNote").textContent = "600 m above the runway, without an engine"; }
}
if (ready || !design) try { localStorage.setItem("sixdof-aircraft", ready ? design.model : "navion"); } catch { /* private window: starts with the Cessna next time */ }
if (challenge) { $("mTitle").textContent = challenge.name; $("mIntro").textContent = challenge.brief; $("mGo").dataset.start = "task"; $("mGo").textContent = "Start"; $("toTasks").textContent = "Other challenges"; $("helpTitle").textContent = `Flying the ${mine.short}`; }
else if (mine) { $("mTitle").textContent = `Take the ${mine.short} up`; $("mIntro").textContent = `${mine.text} Go now, or scroll to choose where and when.`; $("helpTitle").textContent = `Flying the ${mine.short}`; }
else { $("mTitle").textContent = "Take your design up"; $("mIntro").textContent = "It flies on the stability, drag and structure that Wingwright worked out for it."; }
// the challenges in the menu
for (const c of CHALLENGES) {
  const e = document.createElement("a"), best = store.get(`sixdof-challenge-${c.id}`), m = medal(best); e.className = "task"; e.href = `./#challenge=${c.id}`; if (c === challenge) e.setAttribute("aria-current", "true");
  e.innerHTML = `<img src="aircraft/pictures/${c.plane}.webp" width="640" height="400" alt="" loading="lazy" draggable="false"><b></b><span></span><em></em>`; e.children[1].textContent = c.name; e.children[2].textContent = c.facts;
  e.children[3].innerHTML = m ? `<i class="coin c${m}"></i>${MEDALS[m - 1][0]}, ${best} points` : best ? `${best} points` : `Bronze from ${MEDALS[0][1]} points`; $("mTasks").append(e);
  e.onclick = ev => { if (c === challenge && task) { ev.preventDefault(); pages.scrollTo({ top: 0 }); } };
}
/** Choosing the place, the weather or the start oneself ends the challenge. */
function freeFlight() { if (!task) return; task = null; $("mTitle").textContent = `Take the ${mine.short} up`; $("mIntro").textContent = `${mine.text}`; $("mGo").dataset.start = "air"; $("mGo").textContent = "Fly now"; $("toTasks").textContent = "Take a challenge"; }
// the line of aircraft in the menu
for (const a of HANGAR) {
  const e = document.createElement("a"); e.href = `./#aircraft=${a.key}`; if (a === mine && !challenge) e.setAttribute("aria-current", "true");
  e.innerHTML = `<img src="aircraft/pictures/${a.key}.webp" width="640" height="400" alt="" loading="lazy" draggable="false"><b></b><span></span><dl><div><dt>Top speed</dt><dd></dd></div><div><dt>Wingspan</dt><dd></dd></div><div><dt>Weight</dt><dd></dd></div></dl>`;
  e.children[1].textContent = a.name; e.children[2].textContent = a === mine && !challenge ? "You are flying this one" : a.role; e.querySelectorAll("dd").forEach((d, i) => { d.textContent = a.facts[i]; }); $("line").append(e);
  e.onclick = ev => { if (a === mine && !challenge) { ev.preventDefault(); pages.scrollTo({ top: 0 }); } };
}
const slide = d => $("line").scrollBy({ left: d * $("line").clientWidth * 0.8, behavior: still ? "auto" : "smooth" }), ends = () => { const l = $("line"); $("lineBack").disabled = l.scrollLeft < 4; $("lineOn").disabled = l.scrollLeft > l.scrollWidth - l.clientWidth - 4; };
$("lineBack").onclick = () => slide(-1); $("lineOn").onclick = () => slide(1); $("line").addEventListener("scroll", ends, { passive: true }); addEventListener("resize", ends); ends();
const toPlanes = () => { pages.scrollTo({ top: $("mPlane").offsetTop, behavior: still ? "auto" : "smooth" }); };
$("toPlanes").onclick = e => { e.preventDefault(); toPlanes(); }; $("toTasks").onclick = e => { e.preventDefault(); pages.scrollTo({ top: $("mTask").offsetTop, behavior: still ? "auto" : "smooth" }); }; document.querySelectorAll("[data-planes]").forEach(b => { b.onclick = () => { openMenu(); toPlanes(); }; });
if (design && !ready && innerWidth >= 1100) settings(true);   // a design starts with its flight-test card open
desk = installDesk({ S, AC, design, input, menu, plane, camera, scene, displayGround, fly, setCam, layout, weather, clock, rwyName, gear, flaps, switchEngine,
  airbrake, autoNote, freeFlight, pause, map, settings, setAssist, apGuidance, apSelFields, apButtons, apDisengage });
phone.start(); layout();
// a click leaves no focus on the board, so the space bar stays the wheel brake
$("board").addEventListener("click", e => { if (e.detail) e.target.closest("button")?.blur(); });
weather(challenge ? challenge.air : design && !ready ? "0.2,0,0,0" : "0.35,6,0.3333,10");             // a new design makes its first flight in calm air
if (challenge) { $("airport").value = AIRPORTS.findIndex(a => a.icao === challenge.place); menu.own = true; S.end = challenge.end ?? 0; }
const kept = challenge || design && !ready ? null : files.start.kept, keptAt = kept ? AIRPORTS.findIndex(a => a.icao === kept.place) : -1;             // chosen before this aircraft
if (keptAt >= 0) {
  $("airport").value = keptAt; S.end = kept.end === 1 ? 1 : 0;
  if (kept.air) weather(kept.air); else { AIR.forEach((id, i) => { if (Number.isFinite(kept.set?.[i])) $(id).value = kept.set[i]; }); S.off = null; pressed(airs, null); applyRain(); }
}
// Optional local preview link. Keep missions and custom design starts intact.
const rainPreview = !challenge && (!design || ready) && new URLSearchParams(location.search).get("weather") === "rain";
if (rainPreview) {
  weather("0.9,9,0.3333,25,0.75");
  // A subsequent aircraft selection or refresh should retain the pilot's settings.
  const url = new URL(location.href); url.searchParams.delete("weather");
  history.replaceState(history.state, "", url);
}
setAirport(+$("airport").value); if (challenge) clock(challenge.time); else if (keptAt >= 0 && Number.isFinite(kept.time)) { menu.own = true; clock(kept.time); }
addEventListener("pagehide", () => {
  if (task || design && !ready) return;
  try { sessionStorage.setItem("sixdof-where", JSON.stringify({ place: S.place.icao, end: S.end, air: airs.find(b => b.getAttribute("aria-pressed") === "true")?.dataset.air ?? null, set: AIR.map(id => +$(id).value), time: menu.own ? +$("time").value : null })); } catch { /* private window */ }
});
if (rainPreview) { menu.own = true; clock(17.4); }
setCam("chase");
if (design && !ready) fly("runway"); else { openMenu(); if (location.hash === "#choose") pages.scrollTop = $("mPlane").offsetTop; }
const designNote = ["Design not loaded", `Flying the Navion instead: ${designError}. Open the design in Wingwright and press Fly this design again`, 12, "#a35200"];
{ const on = () => !!document.fullscreenElement, full = document.querySelectorAll("[data-full]"); let wanted = false;
  full.forEach(f => { f.hidden = !document.fullscreenEnabled; f.onclick = async () => { try { if (on()) { wanted = true; await document.exitFullscreen(); } else { await document.documentElement.requestFullscreen(); await navigator.keyboard?.lock?.(["Escape"]); } } catch { /* not allowed here */ } }; });      // with the lock, Esc opens the menu here too
  document.addEventListener("fullscreenchange", () => { full.forEach(f => { f.textContent = on() ? "Leave full screen" : "Full screen"; }); if (on()) return; navigator.keyboard?.unlock?.(); if (!wanted && !menu.on && !phone.on && !map.open) pause.show(true); wanted = false; }); }      // a browser without the lock took the key to leave full screen: the menu comes all the same
// The curtain stays down until there is ground under the aircraft: before that the runway would hang in the sky. It comes
// down again when a flight starts at an airport that is still on its way.
let opened = false;
function ground() { return S.land.there || !!S.land.problem || !renderer.capabilities; }
function curtain() {
  const there = ground(); document.body.classList.toggle("ready-to-fly", there || opened && menu.on); document.body.classList.toggle("no-ground", !there);
  if (there && !opened) { opened = true; gfx?.extras(); if (design && !ready) fly("runway"); if (designError) flash(...designNote); }
  if (S.land.problem && !S.land.told) { S.land.told = true; flash("Part of the scenery is missing", S.land.problem, S.land.hMid ? 12 : 1e6, "#a35200"); }
}
requestAnimationFrame(frame);
window.__setSeed = n => { windSeed = n; S.wf = new WindField({ W20: S.wind, turbW20: S.turb * 45 * KT, seed: n }); };
window.__sim = S; window.__gfx = gfx; window.__input = input; window.__plane = plane; window.__THREE = THREE; window.__euler = () => eulerFromQuat(S.x); window.__ap = () => S.ap; window.__map = map; window.__camera = camera; window.__wreck = wreck; window.__menu = menu; window.__crashView = crashView; window.__pause = pause; window.__windows = windows; window.__cabin = cabin;   // for automated checks

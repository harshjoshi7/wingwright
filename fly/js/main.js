import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { AC, setAircraft, LIMITS, GEAR, AIRFRAME_POINTS, rk4, rk4Wind, gearForces, aero, thrust, isa, dcm, eulerFromQuat, quatFromEuler, trimLevel, G0 } from "./physics.js";
import { GeoFrame, curvatureDrop } from "./geo.js";
import { Terrain } from "./terrain.js";
import { Runway } from "./runway.js";
import { AIRPORTS } from "./airports.js";
import { SkySystem } from "./sky.js";
import { buildNavion, buildDesign, animateNavion } from "./aircraft3d.js";
import { buildCabin } from "./cockpit.js";
import { Hud } from "./hud.js";
import { PilotInput, bindTouchControls } from "./controls.js";
import { Autopilot, measure as apMeasure, wrap } from "./autopilot.js";
import { AUTOLAND_STOP, stopTimer, AP_TARGET, parseTarget, reversedFlowTimer, REVERSED_FLOW } from "./aplogic.js";
import { WindField } from "./turbulence.js";
import { readDesign, setupDesign, WINGWRIGHT } from "./design.js";
import { FlightTest, predicted } from "./flighttest.js";

const D2R = Math.PI / 180, DT = 1 / 240, KT = 0.514444;
const $ = id => document.getElementById(id);

// ------------------------------------------------------------------ aircraft: the Navion, or a Wingwright design in the link
let design = null, designError = null;
try { const d = readDesign(location.hash); if (d) { design = setupDesign(d); setAircraft(design); } }
catch (e) { design = null; designError = e.message; }
const flightTest = design ? new FlightTest(design.predict) : null;
addEventListener("hashchange", () => { if (/^#design=/.test(location.hash) || design) location.reload(); });
const newAutopilot = () => (design ? new Autopilot(design.gains, design.lim) : new Autopilot());
const tas = (eas, h) => eas * Math.sqrt(1.225 / isa(h).rho);            // equivalent to true airspeed
const AP_SPD = design ? [Math.ceil(1.1 * design.predict.vsEAS / KT), 220] : AP_TARGET.spd;

// ------------------------------------------------------------------ renderer and scene
let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, powerPreference: "high-performance" }); }
catch {                                    // no WebGL: fly on the instruments, with a note where the scenery would be
  renderer = { domElement: document.createElement("div"), setPixelRatio() {}, setSize() {}, render() {} };
  $("no3d").hidden = false;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$("view").appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 2, 0.1, 3.5e5);
const sky = new SkySystem(scene, renderer);
const plane = design ? buildDesign(design) : buildNavion(); scene.add(plane);
const cabin = buildCabin(plane.userData.parts.eye, ...plane.userData.parts.cabin); plane.add(cabin.group); let cabinTick = false;
const shadowTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  r.addColorStop(0, "rgba(0,0,0,1)"); r.addColorStop(0.55, "rgba(0,0,0,0.6)"); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false, fog: false }));
shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = 11; scene.add(shadow);
const hud = new Hud($("hud"), $("dials"));
const input = new PilotInput(renderer.domElement);
const drawTouch = bindTouchControls(input, $("touch"));
const useTouch = () => { document.body.classList.add("touch"); layout(); };
// The picture fills the window, with the instruments on top of it. A wide, low window keeps at most 90 degrees across.
const view = { w: 0, h: 0, board: 0 };
const menu = { on: false, at: 0, turn: 0, own: false };              // the start menu; see further down
const inCabin = () => S.cam === "cockpit" && !menu.on && view.w > view.h * 1.15;                      // room for the panel: the dials are on it
const baseFov = () => menu.on ? 38 : S.cam === "cockpit" ? (inCabin() ? 68 : 60) : Math.min(52, 2 * Math.atan(1 / camera.aspect) / D2R);
function layout() {
  hud.resize();                                    // sets the height of the dials
  hud.low = Math.max(0, $("board").offsetHeight - (inCabin() ? 0 : 50));
  hud.ow = view.w = $("out").clientWidth; hud.oh = view.h = $("out").clientHeight; view.board = innerHeight + innerWidth * 1e4;
  hud.resize();
  renderer.setSize(view.w, view.h); camera.aspect = view.w / Math.max(1, view.h); camera.fov = baseFov();
  camera.setViewOffset(view.w, view.h, 0, hud.low * 0.45, view.w, view.h);                     // the middle of the view sits above the instruments
}
if (matchMedia("(pointer: coarse)").matches) document.body.classList.add("touch");   // sized with everything else at the start
else addEventListener("pointerdown", e => { if (e.pointerType === "touch" && !document.body.classList.contains("touch")) useTouch(); });
if (design) { hud.vMax = Math.max(220, Math.ceil(1.35 * Math.max(0, ...(design.predict.vmax || [])) / KT / 20) * 20); hud.vsMax = 3000; }
const orbit = new OrbitControls(camera, renderer.domElement); orbit.enabled = false; orbit.enableDamping = true;

// ------------------------------------------------------------------ world state
const S = {
  ap: null, frame: null, terrain: null, runway: null, end: 0,
  x: null, t: 0, acc: 0, paused: false, crashed: false, gearUp: false,
  cam: "chase", camModes: ["cockpit", "chase", "tower", "orbit"], look: [0, 0],
  wind: [0, 0, 0], turb: 0, contacts: [], airborneFor: 0, message: null, msgUntil: 0,
  rec: [], nextRecT: 0, td: null, lastV: 0, Vtrend: 0, showHud: true, diag: {}, nz: 1,
  apOn: false, fdOn: false, apDiscAt: -1e9,
};
let ap = newAutopilot();

// Ground height [m MSL] where it is known (runway core or a loaded terrain tile), else null.
function knownGround(N, E) {
  const core = S.runway.core(N, E);
  return core !== null ? core : S.terrain.heightAt(N, E);
}
// Flight model: no surface is invented where terrain has not loaded (-1e4 m = no contact).
function groundHeight(N, E) {
  const h = knownGround(N, E);
  return h === null ? -1e4 : h;
}
// Camera, shadow and tile level of detail: fall back to the runway elevation, not -10 km.
function displayGround(N, E) {
  const h = knownGround(N, E);
  return h === null ? S.runway.hA : h;
}
const env = { ground: groundHeight, wind: null, gearUp: false };

function setAirport(i) {
  if (S.terrain) { S.terrain.dispose(); S.runway.dispose(scene); }
  S.ap = AIRPORTS[i];
  const mid = { lat: (S.ap.le.lat + S.ap.he.lat) / 2, lon: (S.ap.le.lon + S.ap.he.lon) / 2 };
  S.frame = new GeoFrame(mid.lat, mid.lon);
  S.runway = new Runway(S.ap, S.frame); S.runway.build(scene);
  S.terrain = new Terrain(scene, S.frame, (N, E, h) => S.runway.flatten(N, E, h));
  $("end").innerHTML = `<option value="0">Runway ${S.ap.le.id}</option><option value="1">Runway ${S.ap.he.id}</option>`;
  $("end").value = String(S.end);
  $("apnote").textContent = `${S.ap.name}: ${S.ap.note}. Runway ${S.ap.le.id}/${S.ap.he.id}, ${Math.round(S.runway.L)} m x ${Math.round(S.runway.W)} m, elevation ${Math.round(S.runway.hA)} m.`;
  applySky(); applyClouds();
  resetOnRunway();
}

function resetOnRunway() {
  const th = S.runway.threshold(S.end);
  S.x = [th.N, th.E, -(th.h + GEAR.points[1].r[2] - 0.07), 0, 0, 0, 0, 0, 0, ...quatFromEuler(0, 0, th.hdg)];
  input.throttle = 0; input.trim = design ? trimLevel(tas(1.2 * design.predict.vsEAS, th.h), th.h).de : -2 * D2R; S.gearUp = false;
  afterReset("Ready for take-off", `Runway ${S.end === 0 ? S.ap.le.id : S.ap.he.id}: ${hud.touch ? "full throttle, then drag the stick down" : "full throttle (+ or PageUp), rotate with S / Down arrow"} at about ${design ? Math.round(tas(design.vRotate, th.h) / KT) : 55} kt`);
}

function resetOnApproach() {
  // 3 nm final on a 3 deg glide path, trimmed level at 75 kt with the gear down
  const aim = S.runway.aimPoint(S.end), hdg = S.end === 0 ? S.runway.hdg : S.runway.hdg + Math.PI;
  const d = 5556, h = aim.h + d * Math.tan(3 * D2R) + 2;
  const V = design ? tas(1.05 * design.vApp, h) : 75 * KT, tr = trimLevel(V, h, hdg);
  S.x = tr.x.slice();
  S.x[0] = aim.N - d * Math.cos(hdg); S.x[1] = aim.E - d * Math.sin(hdg); S.x[2] = -h;
  // trim is solved in still air; add the mean wind at this height so the airspeed starts at the trimmed value
  const C = dcm(S.x), w = S.wf.mean(h - aim.h);
  for (let i = 0; i < 3; i++) S.x[3 + i] += C[3 * i] * w[0] + C[3 * i + 1] * w[1] + C[3 * i + 2] * w[2];
  input.trim = tr.de; input.throttle = Math.min(1, tr.thrust / thrust(1, V, isa(h).rho)); S.gearUp = false;
  afterReset("3 mile final, runway " + (S.end === 0 ? S.ap.le.id : S.ap.he.id), "Trimmed for level flight: reduce throttle to start down the glide path. PAPI on the left: two white, two red");
}

function restartGusts() { if (S.wf.dry) S.wf.dry.started = false; }
function afterReset(msg, sub) {
  restartGusts(); S.lastAgl = NaN;
  input.stick = [0, 0]; input.pedal = 0;
  ap = newAutopilot(); S.apOn = false; S.fdOn = false; S.apDiscAt = -1e9; apButtons();
  S.crashed = false; S.landing = null; $("score").hidden = true; S.t = 0; S.acc = 0; S.rec = []; S.nextRecT = 0; S.td = null; S.airborneFor = Math.hypot(S.x[3], S.x[4], S.x[5]) > 20 ? 10 : 0; S.contacts = [];
  if (flightTest) flightTest.restart();
  S.stopFor = 0; S.autolandDone = false; S.autolandResult = null; S.reversedFor = 0; S.reversedFlow = false;
  S.park = false; env.anchors = null;
  S.lastV = Math.hypot(S.x[3], S.x[4], S.x[5]);
  flash(msg, sub, 6, "#061a38");
  placeCameraBehind();
}
function flash(msg, sub, secs, color) { S.message = { msg, sub, color }; S.msgUntil = performance.now() + secs * 1000; }

// ------------------------------------------------------------------ UI
AIRPORTS.forEach((a, i) => $("airport").insertAdjacentHTML("beforeend", `<option value="${i}">${a.icao}: ${a.name}</option>`));
$("airport").onchange = e => setAirport(+e.target.value);
$("end").onchange = e => { S.end = +e.target.value; resetOnRunway(); };
$("btnRunway").onclick = () => resetOnRunway();
$("btnApproach").onclick = () => resetOnApproach();
const doy = Math.floor((Date.now() - Date.UTC(new Date().getUTCFullYear(), 0, 0)) / 864e5);
function applySky() {
  const hr = +$("time").value;
  $("timeLbl").textContent = `${String(Math.floor(hr)).padStart(2, "0")}:${String(Math.round(hr % 1 * 60)).padStart(2, "0")}`;
  sky.set(S.ap.le.lat, doy, hr);
  S.terrain && S.terrain.setTint(sky.terrainTint);
  S.runway.surfaceMat.color.copy(sky.terrainTint);
  S.runway.setLightLevel(sky.night);
}
function applyClouds() { const c = +$("clouds").value; $("cloudLbl").textContent = `${Math.round(c * 100)} %`; sky.setClouds(c, S.runway.hA + 1400); }
// Turbulence seed: random, or fixed with ?seed=N in the URL (repeatable runs; same turbulence as Python with that seed)
const seedParam = new URLSearchParams(location.search).get("seed");
let windSeed = seedParam !== null && Number.isFinite(+seedParam) ? +seedParam : Math.floor(Math.random() * 4294967296);
function applyWind() {
  const spd = +$("wspd").value * KT, dir = +$("wdir").value * D2R;
  $("windLbl").textContent = `${String(+$("wdir").value).padStart(3, "0")}° / ${$("wspd").value} kt`;
  S.wind = [-spd * Math.cos(dir), -spd * Math.sin(dir), 0];       // wind FROM dir at 20 ft (W20), NED velocity of the air
  S.turb = +$("turb").value; $("turbLbl").textContent = ["none", "light", "moderate", "severe"][Math.round(S.turb * 3)];
  // Dryden intensity from the MIL-HDBK-1797 reference winds: light 15 kt, moderate 30 kt, severe 45 kt at 20 ft
  const turbW20 = S.turb * 45 * KT;
  if (!S.wf || S.wf.turbW20 !== turbW20) S.wf = new WindField({ W20: S.wind, turbW20, seed: windSeed });
  else S.wf.W20 = S.wind;
}
$("time").oninput = applySky; $("clouds").oninput = applyClouds;
["wspd", "wdir", "turb"].forEach(id => $(id).oninput = applyWind);
document.querySelectorAll("[data-cam]").forEach(b => b.onclick = () => setCam(b.dataset.cam));
$("btnHelp").onclick = () => $("help").classList.toggle("open");
$("help").onclick = () => $("help").classList.remove("open");
$("btnCsv").onclick = downloadCsv;
const settings = open => { $("panel").classList.toggle("collapsed", !(open ?? $("panel").classList.contains("collapsed"))); };
$("panelToggle").onclick = () => { settings(false); $("btnMore").focus(); }; $("btnMore").onclick = () => settings();
addEventListener("keydown", e => { if (e.key === "Escape") { settings(false); $("help").classList.remove("open"); } });

// ------------------------------------------------------------------ autopilot / flight director
// The control laws are in autopilot.js (port of sixdof/autopilot.py). They run inside the fixed
// 1/240 s physics step; with only the flight director on, they compute cues but move nothing.
const apM = () => apMeasure(S.x, env.wind, apGround(S.x[0], S.x[1]), design ? design.mainGear : undefined);
// Height reference for the flare: the runway surface where the aircraft is over the runway strip,
// otherwise the selected runway's aiming-point elevation (or the terrain/runway fallback).
function apGround(N, E) {
  const core = S.runway.core(N, E);
  if (core !== null) return core;
  return ap.rwy ? ap.rwy.h : displayGround(N, E);
}
const airborne = () => S.airborneFor > 1 && !S.crashed;
function apStart() {               // initialise guidance with the current condition held
  const c = controls(), m = apM();
  ap.engage(m, c.de, input.throttle); ap.on = false;
  ap.psi_sel = Math.round(m.psi / D2R) * D2R;              // targets default to the current values
  ap.h_sel = Math.round(m.h / 0.3048 / 10) * 10 * 0.3048;
  ap.V_sel = Math.round(m.V / KT) * KT;
}
function apEngage() {
  if (!airborne()) { flash("The autopilot works in the air only", "Take off first, or start from the 3 mile final", 2.5, "#a35200"); return false; }
  if (S.fdOn) ap.sync(apM(), controls().de, input.throttle); else apStart();
  S.apOn = true; ap.on = true; S.apDiscAt = -1e9;
  return true;
}
function apDisengage(override) {
  if (!S.apOn) return;
  S.apOn = false; ap.on = false;
  input.trim = Math.max(-10 * D2R, Math.min(10 * D2R, ap.out.de));   // trim takes over: no elevator jump
  if (override) S.apDiscAt = performance.now();
  else flash("Autopilot off", "", 1.5, "#061a38");
}
function apGuidance() { if (!S.apOn && !S.fdOn) { apStart(); S.fdOn = true; } }
const rwyCourse = () => (S.end === 0 ? S.runway.hdg : S.runway.hdg + Math.PI);
function apButtons() {
  const on = (id, v, arm) => { $(id).classList.toggle("on", !!v); $(id).classList.toggle("arm", !!arm && !v); };
  const g = S.apOn || S.fdOn;
  on("apAP", S.apOn); on("apFD", S.fdOn);
  on("apHDG", g && ap.lat === "HDG"); on("apALT", g && ap.vert === "ALT"); on("apSPD", g && ap.thr === "SPD");
  on("apAPR", g && ap.rwy && ["LOC", "ROLLOUT"].includes(ap.lat));
}
function apSelFields(force = false) {
  const hdg = ((Math.round(ap.psi_sel / D2R) % 360) + 360) % 360;
  if (force || document.activeElement !== $("selHdg")) $("selHdg").value = hdg;
  if (force || document.activeElement !== $("selAlt")) $("selAlt").value = Math.round(ap.h_sel / 0.3048 / 10) * 10;
  if (force || document.activeElement !== $("selSpd")) $("selSpd").value = Math.round(ap.V_sel / KT);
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
$("apFD").onclick = () => { if (S.fdOn) S.fdOn = false; else { if (!S.apOn) apStart(); S.fdOn = true; } apButtons(); };
$("apHDG").onclick = () => {
  if ((S.apOn || S.fdOn) && ap.lat === "HDG") ap.setRol(0);
  else { apGuidance(); const m = apM(); ap.setHdg(Math.round(m.psi / D2R) * D2R); }
  apSelFields(); apButtons();
};
$("apALT").onclick = () => {
  const m = apM();
  if ((S.apOn || S.fdOn) && ap.vert === "ALT") ap.setPit(m);
  else { apGuidance(); ap.setAlt(m, Math.round(m.h / 0.3048 / 10) * 10 * 0.3048); }
  apSelFields(); apButtons();
};
$("apSPD").onclick = () => {
  if ((S.apOn || S.fdOn) && ap.thr === "SPD") ap.setMan();
  else { apGuidance(); ap.setSpd(Math.round(apM().V / KT) * KT); }
  apSelFields(); apButtons();
};
$("apAPR").onclick = () => {
  const m = apM(), aim = S.runway.aimPoint(S.end), crs = rwyCourse();
  const dN = m.N - aim.N, dE = m.E - aim.E, along = dN * Math.cos(crs) + dE * Math.sin(crs), cross = -dN * Math.sin(crs) + dE * Math.cos(crs);
  const id = S.end === 0 ? S.ap.le.id : S.ap.he.id;
  if (!airborne() || along > -500 || along < -25000 || Math.abs(cross) > 2500 || Math.abs(wrap(m.psi - crs)) > 90 * D2R) {
    flash("The ILS is not available from here", `Fly towards runway ${id} within 25 km and 2.5 km of the extended centreline (${hud.touch ? "the 3 mile final button" : "Y"} puts you there)`, 4, "#a35200");
    return;
  }
  if (!S.apOn && !apEngage()) return;
  S.fdOn = true;
  ap.setApr(m, { N: aim.N, E: aim.E, h: aim.h, course: crs }, design ? tas(design.vApp, aim.h) : 70 * KT);
  ap.psi_sel = crs; apSelFields(); apButtons();
};
$("selHdg").onchange = () => { if (S.apOn || S.fdOn) { const v = apField("selHdg"); if (v !== null) { ap.setHdg((v % 360) * D2R); apButtons(); } } };
$("selAlt").onchange = () => { if (S.apOn || S.fdOn) { const v = apField("selAlt"); if (v !== null) { ap.setAlt(apM(), v * 0.3048); apButtons(); } } };
$("selSpd").onchange = () => { if (S.apOn || S.fdOn) { const v = apField("selSpd"); if (v !== null) { ap.setSpd(v * KT); apButtons(); } } };
// leaving a field with an unsent edit (e.g. cleared, then clicked away without a change event) restores the target
["selHdg", "selAlt", "selSpd"].forEach(id => $(id).addEventListener("blur", () => { if (S.apOn || S.fdOn) apSelFields(true); }));

function setCam(m) {
  S.cam = m; orbit.enabled = m === "orbit"; S.look = [0, 0]; document.body.classList.toggle("cabin", inCabin()); layout();
  document.querySelectorAll("[data-cam]").forEach(b => b.classList.toggle("on", b.dataset.cam === m));
  camera.fov = baseFov(); camera.updateProjectionMatrix();
  if (m === "orbit") { const p = planePos(); orbit.target.copy(p); camera.position.copy(p).add(new THREE.Vector3(12, 5, 12)); }
  if (m === "chase") placeCameraBehind();
}
let drag = null;
renderer.domElement.addEventListener("pointerdown", e => { if (S.cam === "cockpit" || S.cam === "chase") drag = [e.clientX, e.clientY, ...S.look, e.pointerId]; });
for (const t of ["pointerup", "pointercancel"]) addEventListener(t, e => { if (drag && e.pointerId === drag[4]) drag = null; });
addEventListener("pointermove", e => { if (drag && e.pointerId === drag[4]) S.look = [drag[2] - (e.clientX - drag[0]) * 0.004, Math.max(-1.2, Math.min(1.2, drag[3] - (e.clientY - drag[1]) * 0.004))]; });
addEventListener("resize", layout);

function downloadCsv() {
  const cols = ["t", "N", "E", "h_msl", "V", "alpha_deg", "beta_deg", "phi_deg", "theta_deg", "psi_deg", "p_dps", "q_dps", "r_dps", "nz", "de_deg", "da_deg", "dr_deg", "throttle", "thrust_N"];
  const txt = [cols.join(","), ...S.rec.map(r => cols.map(c => +r[c].toFixed(5)).join(","))].join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/csv" }));
  a.download = `${design ? "wingwright" : "navion"}_${S.ap.icao}_${new Date().toISOString().slice(0, 19).replace(/:/g, "")}.csv`; a.click();
}

// ------------------------------------------------------------------ simulation step
function controls() {
  return {
    de: Math.max(-LIMITS.de * D2R, Math.min(LIMITS.de * D2R, input.trim - input.stick[1] * LIMITS.de * D2R)),
    da: -input.stick[0] * LIMITS.da * D2R,
    dr: -input.pedal * LIMITS.dr * D2R,
    brake: S.park ? 1 : input.brake,
    park: S.park,
    thrust: 0,
  };
}
// Parking brake: anchors follow the braked wheels while they slide (or before first contact) and stay
// put once the wheel is held. Set when autoland stops the aircraft; released by advancing the throttle.
function updateParkAnchors() {
  if (!S.park) { env.anchors = null; return; }
  env.anchors = env.anchors || {};
  for (const k of S.contacts) if (k.name !== "nose" && (!env.anchors[k.name] || k.slip)) env.anchors[k.name] = [k.N, k.E];
  for (const n of Object.keys(env.anchors)) if (!S.contacts.some(k => k.name === n)) delete env.anchors[n];
}

function step(c) {
  // wind: MIL-F-8785C log profile from the 20 ft wind, Dryden turbulence (sixdof/turbulence.py port),
  // held linear over the RK4 step so alpha-dot sees the gust rate
  const agl = -S.x[2] - displayGround(S.x[0], S.x[1]);    // turbulence and wind-shear height only
  // The gust filter needs a steady airspeed. Standing still, the airspeed is the gusts themselves, and feeding
  // that back made them grow until the aircraft was thrown off the runway, so 15 m/s (below any flying speed) is the least used.
  // It also carries its state from one height to the next. After a jump in height (terrain just loaded) that state
  // no longer fits and gives huge gusts, so the filter starts again. afterReset() does the same.
  if (Math.abs(agl - S.lastAgl) > 5) restartGusts();
  S.lastAgl = agl;
  const ws = S.wf.sample(S.x, dcm(S.x), DT, Math.max(15, airspeed()), agl);
  env.wind = ws.W;
  env.gearUp = S.gearUp;
  if (S.apOn || S.fdOn) {
    const wow = S.contacts.some(k => k.name !== "nose");
    const cmd = ap.update(apM(), DT, wow);
    if (S.apOn) {
      c.de = cmd.de; c.da = cmd.da; c.dr = cmd.dr; c.brake = Math.max(input.brake, cmd.brake);
      if (ap.thr !== "MAN") input.throttle = cmd.throttle;
    }
  }
  const V = airspeed();
  c.thrust = thrust(input.throttle, V, isa(-S.x[2]).rho);
  if (S.t >= S.nextRecT - 1e-9) { record(c); if (flightTest) sampleTest(c); S.nextRecT += 0.05; }   // 20 Hz in simulation time
  S.x = rk4Wind(S.x, c, env, DT, ws.W, ws.rate);
  S.t += DT;
  checkGround(c);
  updateParkAnchors();
  if (!S.crashed) { checkAutolandStop(); checkReversedFlow(); }
}
// Tailwind on the ground: air from behind is outside the aerodynamic model (see aplogic.js).
// Reported once per flight; while it lasts, autoland cannot (and does not) report a stop.
function checkReversedFlow() {
  const C = dcm(S.x), w = env.wind || [0, 0, 0];
  const uAir = S.x[3] - (C[0] * w[0] + C[1] * w[1] + C[2] * w[2]);
  S.reversedFor = reversedFlowTimer(S.reversedFor, { wheels: S.contacts.map(k => k.name), uAir, airspeed: airspeed(), dt: DT });
  if (S.reversedFor < REVERSED_FLOW.HOLD || S.reversedFlow) return;
  S.reversedFlow = true;
  flash("Tailwind: outside the flight model", "Air from behind is beyond the linear aerodynamic model, so the aircraft cannot be brought to rest here." +
    (S.apOn && ap.lat === "ROLLOUT" ? " Autoland will not report a stop." : ""), 10, "#a35200");
}
// Autoland completion (rule in aplogic.js: three wheels down and ground speed below 0.3 m/s for 2 s).
// A crash ends the flight first. Checked every physics step; reported once.
function groundSpeed() {
  const C = dcm(S.x), u = S.x[3], v = S.x[4], w = S.x[5];
  return Math.hypot(C[0] * u + C[3] * v + C[6] * w, C[1] * u + C[4] * v + C[7] * w);
}
function checkAutolandStop() {
  if (!S.apOn || ap.lat !== "ROLLOUT" || S.autolandDone) { S.stopFor = 0; return; }
  S.stopFor = stopTimer(S.stopFor, { wheels: S.contacts.map(k => k.name), groundSpeed: groundSpeed(), dt: DT });
  if (S.stopFor < AUTOLAND_STOP.HOLD) return;
  S.autolandDone = true;
  const loc = S.runway.local(S.x[0], S.x[1]), onRunway = loc.s > 0 && loc.s < S.runway.L && Math.abs(loc.c) < S.runway.W / 2;
  S.autolandResult = { t: S.t, onRunway, s: loc.s, c: loc.c };
  apDisengage(false); S.fdOn = false; apButtons();
  S.park = true; S.parkThrottle = input.throttle;                       // hold the aircraft where it stopped
  if (onRunway) flash("Autoland complete", "Stopped on the runway. Autopilot off, parking brake set (advance the throttle to release)", 6, "#1f6b3c");
  else flash("Stopped off the runway", "Autoland not completed. Autopilot off, parking brake set", 6, "#a35200");
}
// One flight-recorder row for the current state (simulation time S.t).
function record(c) {
  if (S.rec.length >= 72000) return;
  const a = aero(S.x, c, 0, env), g = gearForces(S.x, c, env);
  const [phi, theta, psi] = eulerFromQuat(S.x);
  S.rec.push({ t: S.t, N: S.x[0], E: S.x[1], h_msl: -S.x[2], V: a.diag.V, alpha_deg: a.diag.alpha / D2R, beta_deg: a.diag.beta / D2R,
    phi_deg: phi / D2R, theta_deg: theta / D2R, psi_deg: psi / D2R, p_dps: S.x[6] / D2R, q_dps: S.x[7] / D2R, r_dps: S.x[8] / D2R,
    nz: -(a.F[2] + g.F[2]) / AC.W, de_deg: c.de / D2R, da_deg: c.da / D2R, dr_deg: c.dr / D2R, throttle: input.throttle, thrust_N: a.diag.T });
}
// Flight-test card (designs only): one 20 Hz sample, see flighttest.js
function sampleTest(c) {
  const a = aero(S.x, c, 0, env), m = apM();
  flightTest.sample({ t: S.t, V: a.diag.V, h: m.h, rho: a.diag.rho, phi: m.phi, alpha: a.diag.alpha, alphaStall: AC.alphaStall, nz: -a.F[2] / AC.W,
    throttle: input.throttle, wheels: S.contacts.length, N: m.N, E: m.E, groundSpeed: Math.hypot(m.vN, m.vE) });
}
function drawTestCard() {
  const p = flightTest.p, n = v => v.toFixed(0), at = k => predicted(p, k, S.runway.hA), rows = [   // before a test: predictions at this airport
    ["toRoll", "Take-off roll", at("toRoll"), v => `${n(v)} m`], ["stall", "Stall speed (EAS)", p.vsEAS, v => `${n(v / KT)} kt`],
    ["climb", "Best climb", at("roc"), v => `${n(v * 196.85)} ft/min`], ["vmax", "Top speed, level", at("vmax"), v => `${n(v / KT)} kt`]];
  $("cardRows").innerHTML = rows.map(([k, name, ref, f]) => {
    const d = flightTest.done[k], r = d ? d.ref : ref;
    return `<tr><td>${name}</td><td>${r === null ? "none" : f(r)}</td><td>${d ? `${f(d.got)}${d.ref ? ` <small>${d.got >= d.ref ? "+" : "−"}${Math.abs((d.got / d.ref - 1) * 100).toFixed(0)} %</small>` : ""}` : "–"}</td></tr>`;
  }).join("");
}
function airspeed() {
  const C = dcm(S.x), w = env.wind || [0, 0, 0];
  const wb = [C[0] * w[0] + C[1] * w[1] + C[2] * w[2], C[3] * w[0] + C[4] * w[1] + C[5] * w[2], C[6] * w[0] + C[7] * w[1] + C[8] * w[2]];
  return Math.hypot(S.x[3] - wb[0], S.x[4] - wb[1], S.x[5] - wb[2]);
}

// Evaluated every fixed DT = 1/240 s physics step, so crash detection and touchdown grading do
// not depend on the display refresh rate. The touchdown sink rate is the peak downward speed of
// the wheel(s) that touched first, over the first 0.25 s of contact after more than 3 s airborne
// (a nose wheel slamming down afterwards still counts for the crash limit, not for the grade).
const TD_WINDOW = 0.25;
function checkGround(c) {
  const C = dcm(S.x);
  const toNed = r => [C[0] * r[0] + C[3] * r[1] + C[6] * r[2], C[1] * r[0] + C[4] * r[1] + C[7] * r[2], C[2] * r[0] + C[5] * r[1] + C[8] * r[2]];
  const pts = S.gearUp ? [...AIRFRAME_POINTS, ...(design ? [[1, 0, 0.56 * design.geom.w], [-1, 0, 0.56 * design.geom.w]] : [[1.0, 0, 0.72], [-1.5, 0, 0.62]])] : AIRFRAME_POINTS;
  for (const r of pts) {
    const p = toNed(r), N = S.x[0] + p[0], E = S.x[1] + p[1], h = -(S.x[2] + p[2]);
    if (h < groundHeight(N, E) - 0.05) return crash(S.gearUp ? "Belly landing: gear was up" : "Airframe struck the ground");
  }
  const g = gearForces(S.x, c, env);
  S.contacts = g.contacts;
  if (g.contacts.length) {
    const vUp = Math.min(...g.contacts.map(k => k.vUp));
    if (vUp < -3.6) return crash(`Hard landing: ${Math.round(-vUp * 196.85)} ft/min at touchdown (gear limit ~700)`);
    if (S.airborneFor > 3 && !S.td) S.td = { peak: 0, t: 0, wheels: g.contacts.map(k => k.name) };
    if (S.td) {
      for (const k of g.contacts) if (S.td.wheels.includes(k.name)) S.td.peak = Math.max(S.td.peak, -k.vUp);
      S.td.t += DT;
      if (S.td.t >= TD_WINDOW) { touchdownReport(S.td.peak); S.td = null; }
    }
    if (S.landing) S.landing.wide = Math.max(S.landing.wide, Math.abs(S.runway.local(S.x[0], S.x[1]).c));
    S.airborneFor = 0;
  } else {
    if (S.landing && S.airborneFor > 8) S.landing = null;                                      // a touch and go: score the next one
    if (S.td) { touchdownReport(S.td.peak); S.td = null; }     // bounced before the window closed
    S.airborneFor += DT;
  }
}
function crash(why) {
  S.crashed = true; S.landing = null;
  flash("CRASH", why + (hud.touch ? ". Press On the runway or 3 mile final to fly again." : ". Press R for the runway or Y for the 3 mile final."), 1e6, "#b3201b");
}
function touchdownReport(sink) {
  const aim = S.runway.aimPoint(S.end), loc = S.runway.local(S.x[0], S.x[1]), aimLoc = S.runway.local(aim.N, aim.E);
  const dir = S.end === 0 ? 1 : -1, along = (loc.s - aimLoc.s) * dir, cross = loc.c * dir;
  const onRunway = loc.s > 0 && loc.s < S.runway.L && Math.abs(loc.c) < S.runway.W / 2;
  const fpm = Math.round(sink * 196.85);
  if (S.landing) S.landing.sink = Math.max(S.landing.sink, fpm);                               // a bounce counts with its hardest touch
  else if (onRunway) S.landing = { sink: fpm, along, wide: Math.abs(cross), auto: S.apOn };
  const grade = !onRunway ? "off the runway" : fpm < 200 ? "smooth" : fpm < 400 ? "firm" : "hard";
  flash(`Touchdown: ${fpm} ft/min (${grade})`, `${Math.abs(along).toFixed(0)} m ${along >= 0 ? "past" : "short of"} the aiming point, ${Math.abs(cross).toFixed(1)} m ${cross >= 0 ? "right" : "left"} of centreline, ${Math.round(airspeed() / KT)} kt`, 8, onRunway ? "#1f6b3c" : "#a35200");
}

// ------------------------------------------------------------------ landing score, shown when the aircraft has stopped
const store = { get: k => { try { return +localStorage.getItem(k) || 0; } catch { return 0; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window: the score is not kept */ } } };
const bestKey = icao => `sixdof-landing-${icao}`, full = (v, good, bad) => Math.max(0, Math.min(1, (bad - v) / (bad - good)));
function scoreLanding() {
  const l = S.landing; S.landing = null; if (menu.on) return;
  const parts = [["Close to the aiming point", 40 * full(Math.abs(l.along), 30, 450), `${Math.round(Math.abs(l.along))} m ${l.along >= 0 ? "past it" : "short of it"}`],
    ["Soft touch", 40 * full(l.sink, 120, 600), `${l.sink} ft/min`], ["Straight roll-out", 20 * full(l.wide, 1, S.runway.W / 2), `up to ${l.wide.toFixed(1)} m off centre`]];
  const total = Math.round(parts.reduce((a, p) => a + p[1], 0)), before = store.get(bestKey(S.ap.icao));
  if (!l.auto && total > before) store.set(bestKey(S.ap.icao), total);
  $("scoreN").textContent = total; $("scoreT").textContent = l.auto ? "The autopilot landed. Can you beat it?" : total > before ? before ? `Your best at ${S.ap.name.split(",")[0]}, up from ${before}` : `Your first landing at ${S.ap.name.split(",")[0]}` : `Your best here is ${before}`;
  $("scoreP").innerHTML = parts.map((p, i) => `<li><span>${p[0]}</span><b>${Math.round(p[1])} of ${[40, 40, 20][i]}</b><i><u style="width:${p[1] / [40, 40, 20][i] * 100}%"></u></i><small>${p[2]}</small></li>`).join("");
  $("score").hidden = false; S.message = null; placeNote();
}
$("scoreAgain").onclick = () => resetOnApproach();
$("scoreNext").onclick = () => { const i = (AIRPORTS.indexOf(S.ap) + 1) % AIRPORTS.length; $("airport").value = i; setAirport(i); resetOnApproach(); };
$("scoreClose").onclick = () => { $("score").hidden = true; };

// ------------------------------------------------------------------ rendering helpers
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3();
function planePos(out = new THREE.Vector3()) {
  return out.set(S.x[1], -S.x[2] - curvatureDrop(S.x[0], S.x[1]), -S.x[0]);
}
function planeQuat(out = new THREE.Quaternion()) {
  const C = dcm(S.x);
  // M = P C^T, P maps NED to three.js (x = E, y = Up, z = -N)
  _m.set(C[1], C[4], C[7], 0, -C[2], -C[5], -C[8], 0, -C[0], -C[3], -C[6], 0, 0, 0, 0, 1);
  return out.setFromRotationMatrix(_m);
}
const camBody = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(0, 0, -1, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 1));
function placeCameraBehind() {
  if (!S.x) return;
  const psi = eulerFromQuat(S.x)[2], p = planePos();
  camera.position.set(p.x - Math.sin(psi) * 16, p.y + 4, p.z + Math.cos(psi) * 16);
}
function updateCamera(dt) {
  const p = planePos(), q = planeQuat();
  if (S.cam === "cockpit") {
    camera.position.copy(new THREE.Vector3(...(plane.userData.parts.eye || [1.0, -0.33, -0.82])).applyQuaternion(q).add(p));
    camera.quaternion.copy(q).multiply(camBody)
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(S.look[1] - (inCabin() ? 0.27 : 0.1), S.look[0], 0, "YXZ")));
  } else if (S.cam === "chase") {
    const psi = eulerFromQuat(S.x)[2] + S.look[0];
    const want = new THREE.Vector3(p.x - Math.sin(psi) * 16 * Math.cos(S.look[1]), p.y + 4 + 16 * Math.sin(-S.look[1]), p.z + Math.cos(psi) * 16 * Math.cos(S.look[1]));
    const k = 1 - Math.exp(-dt * 5);
    camera.position.lerp(want, k);
    const gh = displayGround(-camera.position.z, camera.position.x) - curvatureDrop(-camera.position.z, camera.position.x);
    camera.position.y = Math.max(camera.position.y, gh + 1.5);
    camera.lookAt(p.x, p.y + 1, p.z);
  } else if (S.cam === "tower") {
    const aim = S.runway.aimPoint(S.end), side = S.runway.point(S.runway.local(aim.N, aim.E).s, (S.end === 0 ? 1 : -1) * (S.runway.W / 2 + 140));
    camera.position.set(side.E, aim.h + 22 - curvatureDrop(side.N, side.E), -side.N);
    camera.lookAt(p);
    const d = camera.position.distanceTo(p);
    camera.fov = Math.max(1.5, Math.min(baseFov(), 2 * Math.atan(14 / d) / D2R)); camera.updateProjectionMatrix();
  } else if (S.cam === "orbit") {
    const delta = p.clone().sub(orbit.target);
    orbit.target.copy(p); camera.position.add(delta); orbit.update();
  }
}

// ------------------------------------------------------------------ start menu: the world runs behind it
// The autopilot flies an approach while the reader scrolls; the camera circles with the scroll position.
const pages = $("menu"), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const pressed = (list, b) => list.forEach(e => e.setAttribute("aria-pressed", e === b));
AIRPORTS.forEach((a, i) => {
  const b = document.createElement("button"), t = (a.le.hdg - 90) * D2R, x = 24 * Math.cos(t), y = 24 * Math.sin(t);
  b.type = "button"; b.innerHTML = `<svg viewBox="0 0 54 54" aria-hidden="true"><path d="M${27 - x} ${27 - y}L${27 + x} ${27 + y}"/></svg><b>${a.name.split(",")[0]}</b><span>${a.note[0].toUpperCase() + a.note.slice(1)}</span><em></em>`;
  b.onclick = () => { $("airport").value = i; setAirport(i); showOff(); placeNote(); }; $("mTiles").append(b);
});
function placeNote() {
  pressed([...$("mTiles").children], $("mTiles").children[+$("airport").value]);
  [...$("mTiles").children].forEach((b, i) => { const n = store.get(bestKey(AIRPORTS[i].icao)); b.lastChild.textContent = n ? `Best landing ${n}` : ""; });
  $("mNote").textContent = `Runway ${S.ap.le.id}/${S.ap.he.id}: ${Math.round(S.runway.L).toLocaleString("en-GB")} m long, ${Math.round(S.runway.hA).toLocaleString("en-GB")} m above the sea.`;
}
function showOff() { resetOnApproach(); $("apAPR").click(); S.message = null; }              // an approach flown by the autopilot
function clock(v) { $("time").value = v; $("time").dispatchEvent(new Event("input")); $("clock").value = v; $("clockOut").value = $("timeLbl").textContent; }
$("clock").oninput = e => { menu.own = true; clock(+e.target.value); };
const airs = [...document.querySelectorAll("[data-air]")];
airs.forEach(b => { b.onclick = () => { b.dataset.air.split(",").forEach((v, i) => { const e = $(["clouds", "wspd", "turb"][i]); e.value = v; e.dispatchEvent(new Event("input")); }); pressed(airs, b); }; });
pressed(airs, airs[1]);
function openMenu() {
  menu.on = true; menu.at = 0; document.body.classList.remove("flying"); settings(false); S.paused = false; pages.scrollTop = 0; camera.fov = 38; layout(); showOff(); placeNote(); $("clock").value = $("time").value; $("clockOut").value = $("timeLbl").textContent;
  $("mKeys").textContent = hud.touch ? "The stick is on the right, the throttle on the left." : "Arrow keys steer, + and \u2212 set the throttle. Press H for the rest.";
}
function fly(start) {
  menu.on = false; document.body.classList.add("flying"); layout(); setCam("chase"); (start === "runway" ? resetOnRunway : resetOnApproach)(); if (start === "auto") $("apAPR").click(); document.activeElement?.blur();
}
document.querySelectorAll("[data-start]").forEach(b => { b.onclick = () => fly(b.dataset.start); });
$("btnMenu").onclick = openMenu; $("btnCam").onclick = () => setCam(S.camModes[(S.camModes.indexOf(S.cam) + 1) % S.camModes.length]);
pages.addEventListener("keydown", e => e.stopPropagation());                                  // keys in the menu do not move the aircraft
let grab = null;
pages.addEventListener("pointerdown", e => { if (e.pointerType === "mouse" && !e.target.closest("button, input, label")) grab = e.clientX; });
addEventListener("pointermove", e => { if (grab !== null) { menu.turn -= (e.clientX - grab) * 0.005; grab = e.clientX; } }); addEventListener("pointerup", () => { grab = null; });
const SHOTS = [[2.5, 0.10, 15, 0.16], [0.75, 0.13, 42, 0.12], [-0.45, -0.04, 19, 0.2], [-2.3, 0.16, 13, 0.16]];   // around the nose, up, distance, how far above the middle of the picture
function menuCamera(dt) {
  const want = pages.scrollTop / Math.max(1, pages.clientHeight), last = SHOTS.length - 1; menu.at = still ? want : menu.at + (want - menu.at) * (1 - Math.exp(-dt * 5)); if (!still) menu.turn += dt * 0.025;
  if (S.crashed || S.autolandDone || S.t > 400) showOff();
  if (!menu.own && !design) { const v = +(8.7 + 2.6 * Math.min(1, menu.at / 2)).toFixed(1); if (v !== +$("time").value) clock(v); }
  const f = Math.min(last - 1e-6, Math.max(0, menu.at)), i = Math.floor(f), t = (f - i) ** 2 * (3 - 2 * (f - i)), [az, el, d0, up] = SHOTS[i].map((a, k) => a + (SHOTS[i + 1][k] - a) * t);
  const p = planePos(), psi = eulerFromQuat(S.x)[2] + az + menu.turn, d = d0 * Math.max(1, 1.15 / camera.aspect);
  camera.position.set(p.x + Math.sin(psi) * Math.cos(el) * d, p.y + Math.sin(el) * d, p.z - Math.cos(psi) * Math.cos(el) * d);
  const gh = displayGround(-camera.position.z, camera.position.x) - curvatureDrop(-camera.position.z, camera.position.x); camera.position.y = Math.max(camera.position.y, gh + 1.2);
  camera.lookAt(p); camera.rotateX(-up * (camera.aspect < 0.8 ? 1.7 : 1) * camera.fov * D2R);
}

// ------------------------------------------------------------------ main loop
let last = performance.now(), tileTimer = 0, cardTimer = 0, counterTimer = 0;
const COUNT = ["Power", "Above ground", "Angle of attack", "Sideslip", "Load", "Trim", "Gear", "Brakes"].map(k => {
  const d = document.createElement("div"); d.innerHTML = `<span>${k}</span><b></b>`; $("counters").appendChild(d); return d.lastChild; });
$("counters").insertAdjacentHTML("beforeend", `<div id="cYoke" title="Stick position"><div id="yoke"><i></i></div></div>`);
function showCounters({ a, nz, agl }) {
  const deg = v => Number.isFinite(v) ? `${(v / D2R).toFixed(1)}°` : "--", air = a.V > 10;
  const put = [`${Math.round(input.throttle * 100)} %`, Number.isFinite(agl) ? `${Math.round(agl / 0.3048).toLocaleString("en-GB")} ft` : "--", air ? deg(a.alpha) : "--", air ? deg(a.beta) : "--", `${nz.toFixed(2)} g`, deg(input.trim), S.gearUp ? "up" : "down", S.park ? "parked" : input.brake > 0 ? "on" : "off"];
  COUNT.forEach((e, i) => { if (e.textContent !== put[i]) e.textContent = put[i]; });
  COUNT[7].classList.toggle("lit", S.park || input.brake > 0); COUNT[6].classList.toggle("lit", S.gearUp);
  $("yoke").firstChild.style.transform = `translate(${input.stick[0] * 11}px, ${input.stick[1] * 11}px)`;
}
function frame(now) {
  requestAnimationFrame(frame);
  const dtReal = Math.min(0.1, (now - last) / 1000); last = now;
  for (const ev of input.update(dtReal)) {
    if (menu.on) continue;
    if (ev === "camera") setCam(S.camModes[(S.camModes.indexOf(S.cam) + 1) % S.camModes.length]);
    if (ev === "pause") S.paused = !S.paused;
    if (ev === "reset") resetOnRunway();
    if (ev === "approach") resetOnApproach();
    if (ev === "gear" && S.fixedGear) flash("Fixed gear", "This design's landing gear does not retract", 2.5, "#061a38");
    else if (ev === "gear" && -S.x[2] - groundHeight(S.x[0], S.x[1]) > 3) { S.gearUp = !S.gearUp; flash(S.gearUp ? "Gear up" : "Gear down", "", 2, "#061a38"); }
    if (ev === "help") $("help").classList.toggle("open");
    if (ev === "hud") { S.showHud = !S.showHud; document.body.classList.toggle("clean", !S.showHud); layout(); }
    if (ev === "autopilot") { S.apOn ? apDisengage(false) : apEngage(); apButtons(); }
    if (ev === "mouse") flash(input.mouseYoke ? "Mouse yoke ON" : "Mouse yoke off", input.mouseYoke ? "Stick follows the mouse pointer from the middle of the view" : "", 2.5, "#061a38");
  }
  // pilot override: stick moved beyond 0.35 disconnects the AP (flight director stays on)
  if (S.apOn && (Math.abs(input.stick[0]) > 0.35 || Math.abs(input.stick[1]) > 0.35)) { apDisengage(true); apButtons(); }
  if (S.crashed && S.apOn) { S.apOn = false; ap.on = false; apButtons(); }
  if (S.park && input.throttle > S.parkThrottle + 0.02) { S.park = false; env.anchors = null; flash("Parking brake released", "", 2, "#061a38"); }
  const c = controls();
  if (!S.paused && !S.crashed) {
    S.acc += dtReal;
    let n = 0;
    while (S.acc >= DT && n < 40 && !S.crashed) { step(c); S.acc -= DT; n++; }   // stop at a crash
    if (!S.x.every(Number.isFinite)) crash("Numerical failure");
  }
  if (flightTest && (cardTimer -= dtReal) < 0) { cardTimer = 0.5; drawTestCard(); }
  // autoland completion is checked inside step() (checkAutolandStop), once per physics step
  if (S.apOn || S.fdOn) apSelFields();
  // telemetry and derived values
  const a = aero(S.x, { ...c, thrust: thrust(input.throttle, airspeed(), isa(-S.x[2]).rho) }, 0, env);
  const [phi, theta, psi] = eulerFromQuat(S.x);
  const C = dcm(S.x), vN = [C[0] * S.x[3] + C[3] * S.x[4] + C[6] * S.x[5], C[1] * S.x[3] + C[4] * S.x[4] + C[7] * S.x[5], C[2] * S.x[3] + C[5] * S.x[4] + C[8] * S.x[5]];
  const gnd = gearForces(S.x, c, env);
  const nz = -(a.F[2] + gnd.F[2]) / AC.W;
  S.Vtrend += ((a.diag.V - S.lastV) / Math.max(dtReal, 1e-3) * 10 - S.Vtrend) * Math.min(1, dtReal * 2); S.lastV = a.diag.V;
  const kg = knownGround(S.x[0], S.x[1]);                 // null while the terrain below is not loaded
  const gh = kg === null ? S.runway.hA : kg;
  // scene
  planePos(plane.position); planeQuat(plane.quaternion);
  animateNavion(plane, c, input.throttle, S.paused || S.crashed ? 0 : dtReal, S.contacts, S.gearUp);
  plane.userData.parts.disc.material.opacity *= S.cam === "cockpit" ? 0.15 : 1;
  const inside = S.cam === "cockpit" && !menu.on; plane.userData.parts.canopy.visible = plane.userData.parts.dash.visible = !inside; plane.userData.parts.hull.forEach(m => { m.visible = !inside; }); plane.userData.parts.cowl.visible = inside; cabin.group.visible = inside;
  const sh = Math.max(0, -S.x[2] - gh);
  shadow.position.set(S.x[1], gh - curvatureDrop(S.x[0], S.x[1]) + 0.12, -S.x[0]);
  shadow.scale.set(AC.b / 2.04, 3.4, 1); shadow.rotation.z = -psi + Math.PI / 2;
  shadow.material.opacity = 0.38 * Math.max(0, 1 - sh / 80) * (0.3 + 0.7 * (1 - sky.night));
  sky.follow(plane.position);
  S.runway.updatePapi(S.x[0], S.x[1], -S.x[2] + 0.8);
  if (S.landing && S.contacts.length > 2 && Math.hypot(S.x[3], S.x[4]) < 1) scoreLanding();
  if (menu.on) menuCamera(dtReal); else updateCamera(dtReal);
  tileTimer += dtReal;
  if (tileTimer > 0.15) {
    tileTimer = 0;
    const cN = -camera.position.z, cE = camera.position.x;
    S.terrain.update(cN, cE, Math.max(1, camera.position.y + curvatureDrop(cN, cE) - displayGround(cN, cE)));
    const ts = S.terrain.stats, problems = [];
    // Elevation service failing recently (and not since recovered): terrain heights may be missing.
    const elevDown = ts.lastElevFail > ts.lastElevOk && performance.now() - ts.lastElevFail < 30000;
    if (ts.elevMissing) problems.push(`elevation unavailable for ${ts.elevMissing} tile${ts.elevMissing > 1 ? "s" : ""} (retrying)`);
    else if (elevDown) problems.push("elevation downloads failing (retrying)");
    if (ts.elevCoarse) problems.push(`${ts.elevCoarse} using coarser elevation`);
    if (ts.imageryMissing) problems.push(`${ts.imageryMissing} without imagery`);
    $("tiles").textContent = `${ts.loaded} tiles loaded${S.terrain.queue.length ? `, ${S.terrain.queue.length} queued` : ""}` +
      (problems.length ? ` · ${problems.join(", ")}` : "");
    $("tiles").classList.toggle("warn", ts.elevMissing > 0 || elevDown);
  }
  if ($("out").clientWidth !== view.w || $("out").clientHeight !== view.h) layout();
  renderer.render(scene, camera);
  if (hud.touch) drawTouch();
  if ((counterTimer -= dtReal) < 0) { counterTimer = 0.1; showCounters({ a: a.diag, nz, agl: kg === null ? NaN : -S.x[2] - kg }); }
  // HUD
  const msg = S.message && performance.now() < S.msgUntil ? S.message : null;
  const aLim = design ? AC.alphaStall : 12 * D2R, linLimit = a.diag.alpha > aLim && !gnd.contacts.length;
  const apG = S.apOn || S.fdOn, MAG = "#e06cff";
  const Vlim = Math.sqrt(2 * AC.W / (a.diag.rho * AC.S * (design ? AC.CLmax : AC.CL0 + AC.CLa * 12 * D2R)));
  const shown = {
    inCabin: inCabin(), show: S.showHud && !menu.on, phi, theta, psi, V: a.diag.V, Vtrend: S.Vtrend, hMSL: -S.x[2], agl: kg === null ? NaN : -S.x[2] - kg,
    vs: -vN[2], fpa: a.diag.V > 5 ? Math.atan2(-vN[2], Math.hypot(vN[0], vN[1])) : NaN,
    alpha: a.diag.V > 10 ? a.diag.alpha : NaN, beta: a.diag.V > 10 ? a.diag.beta : NaN, nz, throttle: input.throttle, trim: input.trim, brake: input.brake, park: S.park, gearUp: S.gearUp,
    slip: -(a.F[1] + gnd.F[1]) / AC.W, turnRate: (S.x[7] * Math.sin(phi) + S.x[8] * Math.cos(phi)) / Math.max(0.2, Math.cos(theta)), stick: input.stick, pedal: input.pedal, speedBugs: [[Vlim / KT, "#ffb000"], ...(apG && ap.thr === "SPD" ? [[ap.V_sel / KT, MAG]] : [])],
    altBugs: apG && ap.vert === "ALT" ? [[ap.h_sel / 0.3048, MAG]] : null,
    hdgBug: apG && (ap.lat === "HDG" || ap.lat === "LOC") ? (ap.lat === "LOC" ? ap.rwy.course : ap.psi_sel) : null,
    fma: apG ? { modes: ap.fma(), ap: S.apOn, fd: S.fdOn } : null,
    fd: apG && (S.fdOn || S.apOn) && ap.lat !== "ROLLOUT" ? { phi: ap.phi_cmd, theta: ap.vert === "PIT" ? ap.th_hold : ap.th_cmd } : null,
    apDisc: performance.now() - S.apDiscAt < 4000 ? (performance.now() - S.apDiscAt) % 500 < 330 : false,
    message: msg ? msg.msg : (S.paused ? "Paused" : null), submessage: msg ? msg.sub : (S.paused ? (hud.touch ? "Tap Pause to continue" : "Press P to continue") : null),
    messageColor: msg && msg.color ? msg.color : "#061a38",
    warning: linLimit ? design ? "STALL: push the nose down" : "Angle of attack above 12°: outside the range of the linear model" : null,
  };
  hud.draw(shown);
  if (cabin.group.visible && (cabinTick = !cabinTick)) cabin.update(hud, shown, [["Runway", S.end === 0 ? S.ap.le.id : S.ap.he.id], ["Above ground", kg === null ? "--" : `${Math.round((-S.x[2] - kg) / 0.3048)} ft`],
    ["Power", `${Math.round(input.throttle * 100)} %`], ["Trim", `${(input.trim / D2R).toFixed(1)}°`], ["Gear", S.gearUp ? "Up" : "Down"], ["Brakes", S.park ? "Parked" : input.brake > 0.05 ? "On" : "Off"], ["Autopilot", S.apOn ? "On" : "Off"]]);
}

// ------------------------------------------------------------------ start
document.querySelectorAll("[data-wingwright]").forEach(a => { a.href = WINGWRIGHT; });
if (design) {
  document.body.classList.add("design"); document.title = `${design.name} · 6-DOF flight simulator`;
  $("acName").textContent = design.name; $("acSub").textContent = "Your Wingwright design, flown in real time";
  $("editLink").href = design.editUrl; $("helpTitle").textContent = "Flying your design";
  $("selSpd").min = AP_SPD[0]; $("selSpd").max = AP_SPD[1];
  if (!design.retract) S.fixedGear = true;
}
applyWind();
if (design && innerWidth >= 1100) settings(true);   // a design starts with its flight-test card open
layout();
// a click leaves no focus on the board, so the space bar stays the wheel brake
$("board").addEventListener("click", e => { if (e.detail) e.target.closest("button")?.blur(); });
setAirport(0);
setCam("chase");
if (design) fly("runway"); else openMenu();
if (designError) flash("Design not loaded", `Flying the Navion instead: ${designError}. Open the design in Wingwright and press Fly this design again`, 12, "#a35200");
requestAnimationFrame(frame);
window.__setSeed = n => { windSeed = n; S.wf = new WindField({ W20: S.wind, turbW20: S.turb * 45 * KT, seed: n }); };
window.__sim = S; window.__input = input; window.__euler = () => eulerFromQuat(S.x); window.__ap = () => ap;   // for automated checks

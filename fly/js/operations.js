import { KT, trafficAt, clamp } from "./systems.js";

export const degrees = a => (Math.round(a*180/Math.PI)%360+360)%360;
const key = "wingwright.pilot.1";
export const routes = { final:"Final fix", runway:"Threshold", beacon:"Search beacon", circuit:"Downwind" };
export const jobs = {
  launch: ["First departure", "Take off and climb through 165 ft above the ground.", 60, "runway"],
  steady: ["Stable flight", "Fly level for 10 seconds. Keep bank below 8° and vertical speed within 300 ft/min.", 75, "air"],
  school: ["Landing school", "Hand-fly the last 3 miles. Land and stop on the runway.", 100, "air"],
  pax: ["Passenger hop", "Stop on the runway with a touchdown below 300 ft/min and bank below 25° throughout.", 135, "air"],
  cargo: ["Freight run", "Carry an extra 6% of aircraft mass. Land and stop with a score of at least 60.", 165, "air"],
  search: ["Search patrol", "Locate the beacon within 150 seconds. Pass within 400 m at 150–1,500 ft above the ground.", 125, "air"],
  engine: ["Engine failure", "Power loss after 12 s. Singles start on short final. Call Mayday after the failure, then land and stop.", 225, "air"],
  night: ["Night courier", "Earn 150 XP to unlock. Complete a night landing and stop on the runway.", 195, "air"]
};
export function operations({S, design, rwyName, input, missionChanged, solarHour}) {
  const s = S.systems;
  let xp = 0, log = [], mission, result = "", route = "", pending = "", reply = "", stage, hold, maxBank, last, declared, saved = true, lastLanding;
  try {
    const stored = JSON.parse(localStorage.getItem(key) || "{}");
    if (Number.isSafeInteger(stored.xp) && stored.xp >= 0) xp = stored.xp;
    if (Array.isArray(stored.log)) log = stored.log.filter(r => r && Object.hasOwn(jobs,r.id) &&
      Number.isFinite(r.points) && Number.isFinite(r.time) && Number.isFinite(r.score) && /^[A-Z0-9]{4}$/.test(r.field)).slice(0,30);
  } catch { saved = false; }
  function releaseMission() {
    if (!mission) return;
    if (mission === "engine") s.timed = 0;
    mission = ""; route = "";
    missionChanged?.(false);
  }
  function reset() {
    releaseMission();
    route = mission = reply = result = pending = ""; lastLanding = null;
    stage = 0; declared = false; last = maxBank = hold = 0;
  }
  reset();
  function target(id = route) {
    const a = S.strip.aimPoint(S.end), h = S.course(), u = Math.cos(h), v = Math.sin(h);
    const [along,cross] = id === "circuit" ? [400,1750] : id === "beacon" ? [-2450,490] : [-5556,0];
    const p = id === "runway" ? S.strip.threshold(S.end) : {N:a.N+along*u-cross*v, E:a.E+along*v+cross*u};
    const n = p.N-S.x[0], e = p.E-S.x[1];
    return { ...p, d:Math.hypot(n,e), hdg:degrees(Math.atan2(e,n)), label:routes[id] };
  }
  function direct(id) { route = Object.hasOwn(routes,id) ? id : ""; }
  function locked(id) {
    if (id === "night" && xp < 150) return "150 XP";
    if (!s.engines && ["launch","pax","cargo","engine","night"].includes(id)) return "Powered only";
    return "";
  }
  function start(id) {
    if (!Object.hasOwn(jobs,id) || locked(id)) return false;
    reset(); mission = id; missionChanged?.(true);
    if (id === "cargo") s.payload = s.mass*.06;
    if (id === "engine") s.timed = 12;
    if (id !== "launch" && id !== "steady") direct(id === "search" ? "beacon" : "runway");
    return true;
  }
  function end(ok, reason, score=0) {
    if (!mission) return;
    const [name,,points] = jobs[mission];
    result = name + "  /  " + (ok ? "+" + points + " XP" : reason);
    if (ok) {
      xp += points;
      log.unshift({ field:S.place.icao, id:mission, points, score, time:Math.round(S.t) }); log.length = Math.min(log.length,30);
      try { localStorage.setItem(key,JSON.stringify({xp,log})); saved = true; } catch { saved = false; }
    }
    releaseMission();
  }
  function land(l, score) {
    lastLanding = { ...l, score };
    if (!mission) return;
    if (l.auto) return end(false,"Automatic landing");
    if (mission === "night" && solarHour && solarHour() !== 21) return end(false,"Night conditions changed");
    if (["launch","steady","search"].includes(mission)) return end(false,"Objective missed");
    if (!S.onRunway()) return end(false,"Stopped off runway");
    if (mission === "engine" && (!declared || !s.motor)) return end(false,"Emergency call or failure missing");
    if (mission === "pax" && (l.sink >= 300 || maxBank >= 25)) return end(false,"Comfort limit exceeded");
    if (mission === "cargo" && score < 60) return end(false,"Score below 60");
    end(true, "", score);
  }
  function step(v) {
    if (!mission) return;
    const dt = clamp(S.t-last,0,.25); last = S.t;
    if (S.crashed) return end(false,"Aircraft lost");
    if (S.apOn) return end(false,"Autopilot used");
    const bank = Math.abs(v.phi)*180/Math.PI;
    maxBank = Math.max(maxBank,bank);
    if (mission === "launch") {
      if (v.agl > 50.3 && S.airborneFor > 1) return end(true);
      stage = S.airborneFor > .25 ? 2 : v.Veas > S.vStall(S.flap)*1.12 ? 1 : 0;
    }
    if (mission === "steady") {
      hold = bank < 8 && Math.abs(v.vs) <= 1.524 && S.airborneFor > 1 ? hold+dt : 0;
      if (hold >= 10) return end(true);
    }
    if (mission === "search") {
      if (S.t > 150) return end(false,"Time expired");
      if (target("beacon").d <= 400 && v.agl >= 45.72 && v.agl <= 457.2) return end(true);
    }
    if (mission === "pax" && maxBank >= 25) return end(false,"Bank exceeded 25°");
  }
  function guidance(v) {
    switch (mission) {
      case "launch": return ["Full throttle  /  Stay on centreline","Gently pull back on the stick","Climb to 165 ft above ground"][stage];
      case "steady": return "Level the wings and hold altitude  /  " + hold.toFixed(1) + " of 10 s";
      case "search": return "Find beacon  /  150–1,500 ft AGL  /  " + Math.ceil(150-S.t) + " s";
      case "engine": if (s.timed) return "Power loss in " + Math.ceil(s.timed) + " s"; if (!declared) return "Open Flight desk → Radio → Mayday"; break;
      case "pax": return "Bank below 25°  /  Touch down below 300 ft/min";
      case "cargo": return Math.round(s.payload) + " kg cargo  /  Score 60 or more";
      case "night": case "school": break;
      default: return result;
    }
    return S.contacts.length ? "Hold brakes to stop on the runway" : v.agl < 12 ? "Ease the nose up and close the throttle" :
      "Stay on the glide path  /  " + Math.round(1.3*S.vStall(1)/KT) + " kt target";
  }
  function radio(call) {
    const field = S.place.icao, runway = rwyName(), at = target("runway");
    const air = S.airborneFor > 1, lead = trafficAt(S.strip,S.t);
    const distance = Math.hypot(lead.N-S.x[0],lead.E-S.x[1]), altitude = Math.round(lead.h/.3048);
    const conflict = s.traffic && distance < 1200 && Math.abs(-S.x[2]-lead.h) < 220;
    const spd = Math.round(Math.hypot(...S.wind)/KT);
    const wind = spd ? "Wind " + degrees(Math.atan2(-S.wind[1],-S.wind[0])) + "° at " + spd + " kt." : "Wind calm.";
    if (s.enabled && s.electric) return reply = "Radio unavailable. Restore electrical power.";
    if (call === "read") {
      reply = pending ? "Readback correct. " + pending : "No outstanding clearance.";
      pending = ""; return reply;
    }
    if (call === "info") return reply = field + " tower · Runway " + runway + ". " + wind + (s.wet > .05 ? " Wet runway." : " Dry runway.");
    if (call === "traffic") return reply = s.traffic ? "Commuter bearing " + degrees(Math.atan2(lead.E-S.x[1],lead.N-S.x[0])) + "°, " + (distance/1852).toFixed(1) + " nm, " + altitude + " ft." + (conflict ? " Traffic alert." : "") : "No simulated traffic.";
    pending = "";
    if (call === "sos") {
      declared = !!s.motor; return reply = "Mayday received. Priority runway " + runway + ". Emergency crews standing by. " + wind;
    }
    if (call === "go") return reply = air ? "Go around. Climb on runway heading. Report downwind." : "Remain on the ground.";
    if (conflict) return reply = "Stand by. Traffic nearby at " + altitude + " ft.";
    // Use ground track on final, where crab into a crosswind is normal.
    // At rest only the nose direction identifies which end is lined up.
    const m = S.measured();
    const aligned = angle => Math.cos(angle - S.course()) >= Math.cos(40*Math.PI/180);
    if (call === "takeoff") {
      if (air || !S.onRunway() || !aligned(m.psi)) return reply = "Request departure when lined up on runway " + runway + ".";
      pending = "Cleared for takeoff, runway " + runway + ".";
    } else {
      const diff = Math.abs((at.hdg-degrees(S.course())+540)%360-180);
      if (!air || at.d > 18520 || diff > 40 || Math.hypot(m.vN,m.vE) < 1 || !aligned(Math.atan2(m.vE,m.vN))) return reply = "Report established on final within 10 nm.";
      pending = "Cleared to land, runway " + runway + ".";
    }
    return reply = pending + " " + wind + " Read back.";
  }
  return { reset, target, direct, locked, start, end, land, step, guidance, radio,
    get state() {return {xp, log, mission, reply, pending, route, result, saved, lastLanding,
      rank:xp>=650?"Captain":xp>=150?"First officer":"Cadet"};} };
}

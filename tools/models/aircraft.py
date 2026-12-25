#!/usr/bin/env python3
"""The ready aircraft made from FlightGear models. Writes outside.raw.glb and cabin.raw.glb; pack.mjs shrinks them for the browser.

    pip install numpy pillow mapbox_earcut
    git clone https://github.com/c172p-team/c172p sources/c172p        (the address of each original is in fly/aircraft/<name>/README.md)
    python3 aircraft.py c172p out/c172p
    npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
    node pack.mjs out/c172p/outside.raw.glb ../../fly/aircraft/c172p/c172p.glb 60000 0.0006
    node pack.mjs out/c172p/cabin.raw.glb ../../fly/aircraft/c172p/cockpit.glb 90000 0.0008      (A320: 170000)

The originals are read from the folder `sources` beside this file, or from the one named in FG_SOURCES. Files they share are fetched from FlightGear's own collection."""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from flightgear import *
from paint import PAINT

# What the simulator can tell a model: FlightGear property -> its own name, factor, offset
LIVE = {
    "surface-positions/left-aileron-pos-norm": "ail", "surface-positions/right-aileron-pos-norm": ("ail", -1), "surface-positions/aileron-pos-norm": "ail", "surface-positions/elevator-pos-norm": "elev", "surface-positions/rudder-pos-norm": "rud", "surface-positions/flap-pos-norm": "flap",
    "controls/flight/aileron": "stickX", "controls/flight/elevator": "stickY", "controls/flight/rudder": "pedal", "controls/flight/flaps": "flapLever", "controls/gear/gear-down": "gearLever",
    "controls/engines/engine/throttle": "throttle", "controls/engines/current-engine/throttle": "throttle", "controls/engines/engine/throttle-fwd": "throttle", "controls/engines/engine[1]/throttle-fwd": "throttle", "controls/engines/engine/throttle-movement": "throttle", "controls/flight/flaplever-pos": "flapLever", "controls/flight/flaps-lever": "flapLever", "controls/engines/engine[1]/throttle": "throttle",
    "gear/gear/position-norm": "gear", "gear/gear[1]/position-norm": "gear", "gear/gear[2]/position-norm": "gear", "gear/gear/compression-norm": "squat", "gear/gear[1]/compression-norm": "squat", "gear/gear[2]/compression-norm": "squat",
    "engines/engine/rpm": "rpm", "engines/engine[1]/rpm": "rpm", "engines/engine/n1": "n1", "engines/engine[1]/n1": "n1", "engines/engine/n2": "n2", "engines/engine[1]/n2": "n2",
    "orientation/pitch-deg": "pitch", "orientation/roll-deg": "roll", "orientation/heading-deg": "hdg", "orientation/heading-magnetic-deg": "hdg", "orientation/alpha-deg": "alpha",
    "instrumentation/attitude-indicator/indicated-pitch-deg": "pitch", "instrumentation/attitude-indicator/indicated-roll-deg": "roll", "instrumentation/attitude-indicator/internal-pitch-deg": "pitch", "instrumentation/attitude-indicator/internal-roll-deg": "roll",
    "instrumentation/heading-indicator/indicated-heading-deg": "hdg", "instrumentation/magnetic-compass/indicated-heading-deg": "hdg", "instrumentation/turn-indicator/indicated-turn-rate": "turn", "instrumentation/slip-skid-ball/indicated-slip-skid": "slip",
    "instrumentation/airspeed-indicator/indicated-speed-kt": "ias", "instrumentation/airspeed-indicator/true-speed-kt": "tas", "velocities/airspeed-kt": "ias", "velocities/mach": "mach", "instrumentation/airspeed-indicator/indicated-mach": "mach",
    "instrumentation/altimeter/indicated-altitude-ft": "alt", "position/altitude-ft": "alt", "instrumentation/vertical-speed-indicator/indicated-speed-fpm": "vs", "velocities/vertical-speed-fps": ("vs", 1 / 60), "position/altitude-agl-ft": "agl",
    "accelerations/pilot-g": "g", "accelerations/pilot-gdamped": "g",
    "autopilot/settings/heading-bug-deg": "bug", "instrumentation/nav/radials/selected-deg": "course", "instrumentation/nav[1]/radials/selected-deg": "course", "instrumentation/nav/heading-needle-deflection": ("cdi", 10), "instrumentation/nav[1]/heading-needle-deflection": ("cdi", 10), "instrumentation/nav/heading-needle-deflection-norm": "cdi", "instrumentation/nav/gs-needle-deflection": ("gs", 3.5), "instrumentation/nav/gs-needle-deflection-norm": "gs", "instrumentation/nav[1]/gs-needle-deflection": ("gs", 3.5),
    "instrumentation/adf/indicated-bearing-deg": "brg", "controls/flight/elevator-trim": "trim", "controls/gear/brake-left": "brake", "controls/gear/brake-right": "brake", "controls/gear/brake-parking": "park", "velocities/groundspeed-kt": "gspd", "instrumentation/dme/indicated-distance-nm": "dme",
    "instrumentation/clock/indicated-hour": "hour", "instrumentation/clock/indicated-min": "min", "instrumentation/clock/indicated-sec": "sec",
}
AIRCRAFT = {}
# The F-16 has one surface on each wing for roll and flaps: both droop, the one on the rising wing more
def flaperon(side): return {"op": "clip", "a": [{"op": "sum", "a": [{"v": "ail", "f": -1}, {"v": "flap", "f": side}]}], "lo": -1, "hi": 1}
SKIP = [r"marker\.xml", "tiedown", "[Cc]hock", "[Ss]hadow", "ground-serv", "engine-cover|pitot-cover", "rembrandt", "[Ss]moke", "contrail", "towbar", "[Ee]xhaust[LR]?_", "tyre-?s", "rain", "spray"]
# The aircraft in service: power on, everything serviceable, tuned to the runway's ILS, daylight
READY = {"instrumentation/altimeter/setting-inhg": 29.92, "instrumentation/nav/in-range": 1, "instrumentation/nav/gs-in-range": 1, "instrumentation/nav/to-flag": 1, "instrumentation/nav/from-flag": 0, "instrumentation/nav/has-gs": 1, "instrumentation/nav/nav-loc": 1, "instrumentation/nav[1]/in-range": 1, "instrumentation/nav[1]/gs-in-range": 1, "instrumentation/nav[1]/to-flag": 1, "instrumentation/nav[1]/has-gs": 1,
         "environment/temperature-degc": 15, "sim/model/occupants": 1, "pax/pilot/present": 1, "instrumentation/attitude-indicator/horizon-offset-deg": 0}

def build(key, out, report=False):
    A = AIRCRAFT[key]; t = time.time(); root = os.path.join(SOURCES, A["from"]); f = Files(root, key, A.get("pictures")); ps = read_xml(os.path.join(root, A["set"]), f)
    if "livery" in A: ps.copy_from(read_xml(os.path.join(root, A["livery"]), f))
    for at, src in A.get("graft", {}).items(): ps.at(at, True).copy_from(read_xml(os.path.join(root, src), f))
    base = {"sim/current-view/internal": "0", "sim/current-view/view-number": "1", "sim/current-view/name": "Helicopter View", "sim/rendering/als-filters/use-filtering": "0", "sim/rendering/shaders/skydome": "1"}
    live_map = {**LIVE, **A.get("live", {})}; live_map = {k: v for k, v in live_map.items() if v is not None}
    model = f.find(ps.get("sim/model/path") if "model" not in A else A["model"], root); got = {}
    for view in ("out", "in"):
        o = {**base, **READY}; o.update(A.get("props", {}))
        if view == "in": o.update({"sim/current-view/internal": "1", "sim/current-view/view-number": "0", "sim/current-view/name": "Cockpit View"}); o.update(A.get("inside_props", {}))
        HIDDEN.clear(); m = Model(f, ps, live_map, o, (*SKIP, *A.get("skip", ()))); g = m.load(model); L = flatten(g); hide = [re.compile(x) for x in [*A.get("hide", ()), "procedural_light|[Hh]ot-?[Ss]pot"]]
        L = [x for x in L if not any(h.search(x[5].name or "") or h.search("/".join(x[5].src.split("/")[-2:]) + ":" + (x[5].name or "")) for h in hide)]
        got[view] = (m, L, [(names(o2)[:6], os.path.relpath(o2.src, root), sorted(set(words(a[2]))) if len(a) > 2 else "") for o2, a in HIDDEN])
    if "--cards" in sys.argv:
        for x in got["out"][1] + got["in"][1]:
            if x[4] and len(x[4][3]) <= 36:
                V = x[4][3] @ x[3][:3, :3].T + x[3][:3, 3]; d = V.max(0) - V.min(0)
                if max(d) > 0.25: print("CARD", x[5].name, os.path.relpath(x[5].src, root), x[4][1], np.round(V.mean(0), 2), np.round(d, 2), round(1 - x[4][0]["trans"], 2))
    if report:
        for n, src, w in got["out"][2]: print("HIDDEN", n, src, w)
        m = got["in"][0]; print("USED", sorted(set(m.used.values()))); print("UNKNOWN", [k for k, v in sorted(m.unknown.items(), key=lambda x: -x[1])])
    key_of = lambda x: (x[5].src, x[5].name, json.dumps([a[1:] if a[0] != "in" else 0 for a in x[0]], default=float) if len(x[0]) < 9 else "", tuple(np.round((x[4][3][:3] @ x[3][:3, :3].T + x[3][:3, 3]).ravel(), 4)) if x[4] else 0, len(x[4][3]) if x[4] else 0)
    outs = {key_of(x) for x in got["out"][1]}; ins = {key_of(x) for x in got["in"][1]}; cab = [re.compile(x) for x in A.get("cabin", ("Interior/", "Instruments", "Cockpit/", "Flight[Dd]eck/", "Panel"))]
    is_cab = lambda x: any(c.search(os.path.relpath(x[5].src, root) + ":" + (x[5].name or "")) for c in cab)
    # the aircraft as seen from outside, without the inside of the cabin; what the pilot does not see is marked "out"
    ext = [((("in", "out"),) + x[0], *x[1:]) if key_of(x) not in ins else x for x in got["out"][1] if not is_cab(x)]
    cabin = [x for x in got["in"][1] if key_of(x) not in outs or is_cab(x)]; also = [x for x in got["out"][1] if is_cab(x) and key_of(x) not in ins]
    cabin = [((("in", "in"),) + x[0], *x[1:]) if key_of(x) not in outs else x for x in cabin] + [((("in", "out"),) + x[0], *x[1:]) for x in also]
    os.makedirs(out, exist_ok=True); T = Textures(got["out"][0], 1024); T.paint = PAINT.get(key, {}); print(key, "missing", sorted(f.missing)[:10], round(time.time() - t, 1), "s")
    write_glb(os.path.join(out, "outside.raw.glb"), ext, T, key, A.get("tex", 1024), sizes=A.get("sizes")); T.m = got["in"][0]
    write_glb(os.path.join(out, "cabin.raw.glb"), cabin, T, key + "-cabin", A.get("tex_in", 1024), sizes=A.get("sizes"), screens=A.get("screens"), dim=A.get("dim", ()))

AIRCRAFT["c172p"] = {"from": "c172p", "set": "c172p-set.xml",
    "live": {"surface-positions/right-aileron-pos-norm": "ail", "engines/active-engine/rpm": "rpm", "engines/engine[2]/rpm": "rpm", "sim/model/c172p/cockpit/yoke-aileron": "stickX", "sim/model/c172p/cockpit/yoke-aileron-abs": None, "sim/model/c172p/cockpit/yoke-elevator-norm": "stickY", "sim/model/c172p/cockpit/yoke-elevator": "stickY", "sim/model/c172p/cockpit/pedals-rudder": "pedal", "sim/model/c172p/cockpit/flaps-lever": "flapLever", "sim/model/c172p/cockpit/parking-lever": "park", "fdm/jsbsim/fcs/steer-pos-deg": "steer", "instrumentation/magnetic-compass/indicated-heading-deg-final": "hdg", "fdm/jsbsim/velocities/vias-kts": "ias"},
    "graft": {"sim/model/crew/pilot/pose": "Models/Human/pose-pilot.xml"},
    "props": {"sim/model/crew/pilot/gender": 0, "sim/model/crew/pilot/enabled": 1, "sim/model/crew/pilot/character": 0, "sim/model/crew/pilot/outfit": 0, "sim/model/crew/pilot/headgear": 1, "sim/model/hide-yoke-alpha": 1, "sim/model/c172p/lighting/comm0": 1, "sim/model/c172p/lighting/comm0-power": 1, "sim/model/variant": 0, "sim/model/c172p/fairing1": 1, "sim/model/c172p/fairing2": 1, "sim/model/c172p/fairing3": 1},
    "skip": ["Effects/(damage|pontoon|skis|exhaust|tyre|propspray|lights|bushkit)", "Immat", "marker", "[Ss]ound", "securing|tiedown|chock", "towbar"], "hide": ["HotSpot|Hotspot", "^Label"]}
AIRCRAFT["p51d"] = {"from": "p51d", "set": "p51d-jsbsim-set.xml", "livery": "Models/Liveries/DD.xml", "pictures": ["Models/Liveries/2k", "Models/Liveries"],
    "live": {"fdm/jsbsim/propulsion/engine/propeller-rpm": "rpm", "engines/engine[6]/rpm": "rpm", "aircraft/surface-positions/rudder-pos-norm": ("rud", -1), "aircraft/surface-positions/aileron-pos-norm": "ail", "aircraft/surface-positions/elevator-pos-norm": "elev", "aircraft/surface-positions/pitch-trim-pos-norm": "trim", "fdm/jsbsim/fcs/rudder-cmd-norm-actuator": "pedal", "fdm/jsbsim/fcs/elevator-cmd-norm-actuator": "stickY", "fdm/jsbsim/fcs/aileron-cmd-norm-actuator": "stickX",
             "instrumentation/airspeed-indicator/ias-mph": ("ias", 1.15078), "instrumentation/remote-compass-indicator/indicated-heading-deg": "hdg", "engines/engine/mp-osi": "mp", "accelerations/pilot/z-accel-fps_sec": ("g", -32.174), "instrumentation/clock/local-sec": "daysec"},
    "props": {"canopy/position-norm": 0, "controls/canopy/open-command": 0, "fdm/jsbsim/systems/engine/coolant-temp-degC": 95, "fdm/jsbsim/systems/engine/oil-temp-degC": 75, "fdm/jsbsim/systems/engine/oil-pressure-psi": 75, "fdm/jsbsim/systems/engine/fuel-pump-psi": 15, "systems/vacuum/suction-inhg": 4, "instrumentation/attitude-indicator/serviceable": 1, "aircraft/cooling/coolant-pos-norm": 0.3, "aircraft/cooling/oil-pos-norm": 0.3, "fdm/jsbsim/propulsion/engine/blade-angle": 30, "controls/engines/engine/mixture": 0.8, "controls/engines/engine/propeller-pitch": 0.8},
    "skip": ["Effects/", "weapons", "marker", "tiedown", "K14-pipper"]}
AIRCRAFT["spitfire"] = {"from": "spitfire", "set": "spitfireIIa-set.xml",
    "live": {"gear/gear[2]/caster-angle-deg": "steer", "instrumentation/heading-indicator-dg/indicated-heading-deg": "hdg", "engines/engine/boost-gauge-psi": "boost", "controls/gear/gear-lever": None, "gear/gear/wow": "squat", "gear/gear[1]/wow": "squat"},
    "props": {"gear/canopy/position-norm": 0, "controls/flight/door-position-norm": 0, "controls/flight/canopy-slide": 0, "engines/engine/oil-temperature-degf": 160, "sim/model/spitfire/show-pilot": 1, "controls/engines/engine/propeller-pitch": 0.8, "consumables/oxygen/tank/pressure-psi": 1500}, "inside_props": {"sim/model/spitfire/show-pilot": 0},
    "skip": ["marker", "light-(white|red|green)", "smoke", "contrail"], "hide": ["Panel-Construction", "^line$", "Chocks", "[Ee]xhaust"], "cabin": ["^Models/(?!spitfire_model|prop|pilot|light)", "fgdata"]}
AIRCRAFT["dhc6"] = {"from": "dhc6", "set": "dhc6-set.xml", "livery": "Models/Liveries/C-FMJO.xml", "pictures": ["Models/Liveries"],
    "live": {"engines/engine/turbine-rpm": "rpm", "engines/engine[1]/turbine-rpm": "rpm", "engines/engine[0]/turbine-rpm": "rpm", "instrumentation/heading-indicator-real-dg/indicated-heading-deg": "hdg", "instrumentation/altimeter[1]/indicated-altitude-ft": "alt", "instrumentation/heading-indicator-real-dg/heading-bug-deg": "bug", "controls/flight/aileron-smooth": "stickX"},
    "props": {"sim/model/livery/texture": "Liveries/D-IVER.png", "sim/model/blunt-nose": 0, "sim/model/display-callsign": 0, "instrumentation/altimeter/setting-hpa": 1013, "instrumentation/altimeter[1]/setting-hpa": 1013, "sim/signals/fdm-initialized": 1, "engines/engine/running": 1, "engines/engine[1]/running": 1, "fdm/jsbsim/propulsion/engine/blade-angle": 20, "fdm/jsbsim/propulsion/engine[1]/blade-angle": 20},
    "skip": ["marker", "tiedown", "[Ss]trobe|[Ff]lare|[Bb]eacon|nav-?light|landing-?light|taxi-?light|lights/", "ground-serv|external-power|gpu", "shadow", "[Ss]moke", "floats|skis"], "hide": ["cable", "chock"]}
AIRCRAFT["f16"] = {"from": "f16", "set": "f16-block-52-set.xml",
    "live": {"surface-positions/speedbrake-pos-norm": "brk", "surface-positions/speedbrake-pos-anim-lag": "brk", "gear/gear/steering-norm": "steer", "fdm/jsbsim/fcs/fly-by-wire/pitch/alpha-indicated": "alpha", "engines/engine/augmentation": "burn", "fdm/jsbsim/fcs/right-flaperon-norm": flaperon(1), "fdm/jsbsim/fcs/left-flaperon-norm": flaperon(-1)},
    "screens": {"HUDImage2": "hud", "MFDimage[12]": ["hsd", "sys"], r"poly\.003@canvas\.png": "ded", "PFDscreen": "pfl"}, "props": {}, "skip": ["marker", "chocks", "shadow", "[Ss]moke", "contrail", "Armament", "vapor|Vapor", "Effects/"], "hide": []}
AIRCRAFT["a320"] = {"from": "A320-family", "set": "A320-200-CFM-set.xml", "pictures": ["Models/Liveries", "Models/Liveries/CFM", "Models/Liveries/CFM/2k"],
    "live": {"sim/multiplay/generic/float[4]": ("elev", 28), "sim/multiplay/generic/float[5]": ("elev", 28), "sim/multiplay/generic/float[6]": ("ail", 25), "sim/multiplay/generic/float[7]": ("ail", -25), "sim/multiplay/generic/float[8]": ("rud", 25), "fdm/jsbsim/fcs/flap-pos-norm": "flap", "fdm/jsbsim/fcs/slat-pos-norm": "flap", "engines/engine[3]/n1": "n1", "engines/engine[4]/n1": "n1", "controls/cockpit/elevator-sidestick-capt": "stickY", "controls/cockpit/aileron-sidestick-capt": "stickX", "controls/cockpit/rudder-pedal": "pedal", "controls/cockpit/gear-lever": "gearLever", "controls/cockpit/throttle-lever": "throttle", "controls/cockpit/throttle-lever[1]": "throttle",
             **{f"systems/fcs/spoiler-{c}{i}/final-deg": ("brk", 40) for c in "lr" for i in (2, 3, 4)}},
    "sizes": {"Fuse-Main.png": 2048}, "dim": ["fd_buttons.png"], "screens": {r"pfd\d\.screen": "pfd", r"ND(_R)?\.screen": "nd", r"uecam\.screen": "ewd", r"lecam\.screen": "sd", r"iesi\.screen": "iesi", r"mcdu\d\.screen": "mcdu"}, "props": {}, "skip": ["Lights/", "marker", "[Pp]ushback", "Services", "shadow", "[Ss]moke", "contrail", "Effects/", "Firetruck|fire-serv|[Hh]umvee"], "hide": []}
AIRCRAFT["ask21"] = {"from": "ASK21", "set": "ask21-jsb-set.xml", "livery": "Models/Liveries/D-3981.xml",
    "live": {"surface-positions/speedbrake-pos-norm": "brk", "controls/flight/spoilers": "brk", "instrumentation/variometer/te-reading-mps": ("vs", 0.00508), "instrumentation/airspeed-indicator/indicated-corr-speed-kt": "ias", "instrumentation/yawstring": ("slip", 25)},
    "props": {"instrumentation/heading-indicator/serviceable": 1, "sim/model/pilots-enabled": 1, "instrumentation/altimeter/setting-hpa": 1013}, "skip": ["marker", "shadow", "[Ss]moke", "contrail"], "hide": []}
AIRCRAFT["dr400"] = {"from": "DR400", "set": "dr400-180-set.xml",
    "live": {}, "props": {"instrumentation/altimeter/setting-hpa": 1013, "engines/engine/running": 1, "systems/electrical/volts": 14, "engines/engine/oil-pressure-psi": 65, "engines/engine/fuel-pressure-psi": 5, "engines/engine/oil-temperature-degf": 180, "engines/engine/egt-degf": 1300, "consumables/fuel/tank/level-gal_us": 20, "consumables/fuel/tank[1]/level-lbs": 80, "consumables/fuel/tank[2]/level-lbs": 80},
    "skip": ["marker", "[Ss]hadow", "[Ss]moke", "rain", "[Ll]ights/"], "hide": []}
AIRCRAFT["cub"] = {"from": "J3Cub", "set": "Cub-set.xml", "livery": "Models/Liveries/default.xml",
    "live": {}, "props": {}, "skip": ["marker", "[Ss]hadow", "[Ss]moke", "[Gg]armin", "damage|pontoon|skis|tyre|spray|Effects/lights|securing|tiedown|chock"], "hide": []}

if __name__ == "__main__":
    k = sys.argv[1]; build(k, sys.argv[2] if len(sys.argv) > 2 else f"out/{k}", "--report" in sys.argv)

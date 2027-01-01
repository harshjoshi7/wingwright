// Fetches the simulator's big files. This small script runs before the modules, so the aircraft and the landscape are
// on their way while the program itself still loads. It also counts what has arrived, for the bar on the screen.
window.files = (() => {
  // browsers keep the scenery for days: count up when a file changes and has to match the code
  const NEWER = { "airport.bin": "?v=2", "buildings.bin": "?v=4", "parked.bin": "?v=2", "a320.glb": "?v=2" };
  // rough sizes in kB, for the bar only
  const KB = { "airport.bin": 75, "ground.bin": 865, "parked.bin": 110, "height.bin": 2350, "buildings.bin": 535, "streets.bin": 220, "trees.png": 380, "cover.png": 110, "far.avif": 400, "field.avif": 1000, "near.avif": 1500, "mid.avif": 1800, "field-quick.avif": 60, "near-quick.avif": 60, "mid-quick.avif": 60,
    "a320/a320.glb": 1510, "a320/cockpit.glb": 4160, "ask21/ask21.glb": 220, "ask21/cockpit.glb": 1140, "c101/c101.glb": 1300, "c101/cockpit.glb": 1860, "c172p/c172p.glb": 1040, "c172p/cockpit.glb": 1810, "cub/cockpit.glb": 10, "cub/cub.glb": 490, "dhc6/cockpit.glb": 2290, "dhc6/dhc6.glb": 1130, "dr400/cockpit.glb": 1280, "dr400/dr400.glb": 660, "f16/cockpit.glb": 2200, "f16/f16.glb": 740, "p51d/cockpit.glb": 2760, "p51d/p51d.glb": 1080, "spitfire/cockpit.glb": 920, "spitfire/spitfire.glb": 540 };
  const kept = new Map(), size = url => KB[url.split("/").pop()] || KB[url.split("/").slice(-2).join("/")] || 50; let asked = 0, got = 0, wait = null; const note = () => { if (!wait) wait = requestAnimationFrame(() => { wait = null; show(); }); };
  async function read(url, priority) {
    const all = size(url); let n = 0; asked += all;
    // A stalled connection never rejects by itself. Only time out inactivity,
    // so a large model can continue downloading on a slow phone connection.
    const controller = new AbortController();
    let timer;
    function progress() { clearTimeout(timer); timer = setTimeout(() => controller.abort(), 12000); }
    progress();
    try {
      const r = await fetch(url + (NEWER[url.split("/").pop()] || ""), { priority, signal: controller.signal }); if (!r.ok) throw new Error(`${url}: ${r.status}`); progress();
      const parts = [], from = r.body.getReader();
      for (;;) {
        const { done, value } = await from.read(); if (done) break;
        if (value.length) progress();
        parts.push(value); const add = Math.min(all - n, value.length / 1000); n += add; got += add; note();
      }
      return new Blob(parts, { type: r.headers.get("content-type") || "" });
    } finally { clearTimeout(timer); got += all - n; note(); }
  }
  function show() {
    const bar = document.getElementById("load"); if (!bar) return; const f = asked ? got / asked : 1; if (f > 0.999) { asked = got = 0; }
    bar.hidden = f > 0.999; bar.firstElementChild.style.width = `${f * 100}%`; bar.lastElementChild.textContent = `Loading the aircraft and the landscape: ${Math.floor(f * 100)} %`;
  }
  // a line that drops for a moment, as on a phone: two more tries before the file counts as missing
  const again = (url, priority, waits = [1000, 3000]) => read(url, priority).catch(e => { if (!waits.length) throw e; return new Promise(r => setTimeout(r, waits[0])).then(() => again(url, priority, waits.slice(1))); });
  /** The file as a Blob. Asked for twice, it comes over the line once. */
  const get = (url, priority = "auto") => { let p = kept.get(url); if (!p) { p = again(url, priority); kept.set(url, p); p.catch(() => kept.delete(url)); } return p; };
  const FIRST = ["height.bin", "field-quick.avif", "near-quick.avif", "mid-quick.avif"], THEN = ["far.avif", "cover.png", "trees.png", "buildings.bin", "parked.bin", "field.avif", "near.avif", "mid.avif"], all = (dir, list, how) => Promise.allSettled(list.map(f => get(dir + f, how)));
  return {
    get, forget: start => { for (const k of kept.keys()) if (k.startsWith(start)) kept.delete(k); },
    /** Everything an airport needs. The ground and a first look come before the rest, so that they do not share the line. */
    airport: (dir, before = []) => all("", before, "high") && all(dir, FIRST, "high").then(() => all(dir, THEN)),
  };
})();
// What to fly: an aircraft or a challenge named in the link, a design in the link, or else the aircraft flown last.
files.start = (() => {
  const h = location.hash, id = h.slice(11), tasks = { first: "c172p LOWI", glider: "ask21 NZQN", rock: "dr400 LXGB", docks: "dhc6 EGLC", bay: "a320 KSFO", storm: "f16 LOWI" };   // as in challenges.js
  if (h.startsWith("#design=")) return { place: "LOWI" };
  if (h.startsWith("#challenge=") && Object.hasOwn(tasks, id)) { const [plane, place] = tasks[id].split(" "); return { plane, place, challenge: id }; }
  let plane = h.startsWith("#aircraft=") ? h.slice(10) : null; try { plane ??= localStorage.getItem("sixdof-aircraft"); } catch { /* private window */ }
  // Another aircraft loads the page again: airport, weather and time stay as they were chosen in this tab (kept by main.js).
  let kept = null; try { kept = JSON.parse(sessionStorage.getItem("sixdof-where")); } catch { /* private window, or not readable */ }
  if (!/^[A-Z]{4}$/.test(kept?.place)) kept = null;
  return { plane: plane === "navion" ? null : plane || "c172p", place: kept?.place ?? "LOWI", kept };
})();
{
  const name = files.start.plane;
  files.airport(`scenery/${files.start.place}/`, name ? [`aircraft/${name}.json`, `aircraft/${name}/${name}.glb`] : []);
  if (name) for (const m of [...(name === "c101" ? ["js/jet.js"] : ["js/fgmodel.js", "js/screens.js"]), "js/modelkit.js", "vendor/three/addons/loaders/GLTFLoader.js", "vendor/three/addons/libs/meshopt_decoder.module.js", "vendor/three/addons/utils/BufferGeometryUtils.js"]) addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("link"), { rel: "modulepreload", href: m })));
}

// Fetches the simulator's big files. This small script runs before the modules, so the aircraft and the landscape are
// on their way while the program itself still loads. It also counts what has arrived, for the bar on the screen.
window.files = (() => {
  // rough sizes in kB, for the bar only
  const KB = { "height.bin": 2350, "buildings.bin": 390, "trees.png": 380, "cover.png": 110, "far.avif": 400, "field.avif": 1000, "near.avif": 1500, "mid.avif": 1800, "field-quick.avif": 60, "near-quick.avif": 60, "mid-quick.avif": 60, "c101.glb": 1270, "cockpit.glb": 1860 };
  const kept = new Map(), size = url => KB[url.split("/").pop()] || 50; let asked = 0, got = 0, wait = null; const note = () => { if (!wait) wait = requestAnimationFrame(() => { wait = null; show(); }); };
  async function read(url, priority) {
    const all = size(url); let n = 0; asked += all;
    try {
      const r = await fetch(url, { priority }); if (!r.ok) throw new Error(`${url}: ${r.status}`); const parts = [], from = r.body.getReader();
      for (;;) { const { done, value } = await from.read(); if (done) break; parts.push(value); const add = Math.min(all - n, value.length / 1000); n += add; got += add; note(); }
      return new Blob(parts, { type: r.headers.get("content-type") || "" });
    } finally { got += all - n; note(); }
  }
  function show() {
    const bar = document.getElementById("load"); if (!bar) return; const f = asked ? got / asked : 1; if (f > 0.999) { asked = got = 0; }
    bar.hidden = f > 0.999; bar.firstElementChild.style.width = `${f * 100}%`; bar.lastElementChild.textContent = `Loading the aircraft and the landscape: ${Math.floor(f * 100)} %`;
  }
  /** The file as a Blob. Asked for twice, it comes over the line once. */
  const get = (url, priority = "auto") => { let p = kept.get(url); if (!p) { p = read(url, priority); kept.set(url, p); p.catch(() => kept.delete(url)); } return p; };
  const FIRST = ["height.bin", "field-quick.avif", "near-quick.avif", "mid-quick.avif"], THEN = ["far.avif", "cover.png", "trees.png", "buildings.bin", "field.avif", "near.avif", "mid.avif"], all = (dir, list, how) => Promise.allSettled(list.map(f => get(dir + f, how)));
  return {
    get, forget: start => { for (const k of kept.keys()) if (k.startsWith(start)) kept.delete(k); },
    /** Everything an airport needs. The ground and a first look come before the rest, so that they do not share the line. */
    airport: (dir, before = []) => all("", before, "high") && all(dir, FIRST, "high").then(() => all(dir, THEN)),
  };
})();
{
  const name = location.hash.startsWith("#aircraft=") ? location.hash.slice(10) : null;
  files.airport("scenery/LOWI/", name ? [`aircraft/${name}.json`, `aircraft/${name}/${name}.glb`] : []);
  if (name) for (const m of ["js/jet.js", "vendor/three/addons/loaders/GLTFLoader.js", "vendor/three/addons/libs/meshopt_decoder.module.js", "vendor/three/addons/utils/BufferGeometryUtils.js"]) addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("link"), { rel: "modulepreload", href: m })));
}

/*
 * Where the camera stands. Every view is framed the same way: take the outline of the aircraft, find the part of the window
 * that no panel covers, and step back until the outline fits into it. The camera never leaves the hangar; when a wall is in
 * the way a wider lens does the rest.
 */
import * as THREE from 'three';

const PANELS = '.topbar, .tag-card, .side, .shop, .tray, .tunnel, .stations, .lab-ck, .lab-side, .legend, .titleblock, .modepanel, .vtools, .home-head, .doors';
const UP = new THREE.Vector3(0, 1, 0), lerp = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);

export function createFraming(view, world, stageEl, calm) {
  const cam = view.camera, ctl = view.controls, shift = { x: 0, y: 0 };
  let move = null, last = null, own = false, hullOf = null, hull = [], hullN = 0;

  /** The outermost points of the aircraft, parked, in 26 directions; in 98 with n = 2, for an aircraft that turns. */
  function outline(n = 1) {
    if (hullOf === view.craft && hullN === n) return hull;
    const dirs = []; for (let x = -n; x <= n; x++) for (let y = -n; y <= n; y++) for (let z = -n; z <= n; z++) if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === n) dirs.push([x, y, z]);
    const best = dirs.map(() => -Infinity), at = dirs.map(() => null), p = new THREE.Vector3(), rig = view.rig, m = new THREE.Matrix4(); view.craft.grp.updateWorldMatrix(true, true); m.copy(rig.matrixWorld).invert().premultiply(new THREE.Matrix4().setPosition(view.cg));
    view.craft.grp.traverse((o) => { const g = o.isMesh && o.geometry.attributes.position; if (!g) return; const k = m.clone().multiply(o.matrixWorld); for (let i = 0; i < g.count; i += g.count > 4000 ? 3 : 1) { p.fromBufferAttribute(g, i).applyMatrix4(k); dirs.forEach((d, j) => { const v = p.x * d[0] + p.y * d[1] + p.z * d[2]; if (v > best[j]) { best[j] = v; at[j] = p.clone(); } }); } });
    hullOf = view.craft; hullN = n; hull = at.filter(Boolean); return hull;
  }

  /** The largest part of the stage that no panel covers, in pixels. */
  function free() {
    const s = stageEl.getBoundingClientRect(), W = s.width, H = s.height, r = { l: 0, t: 0, r: W, b: H }, upright = W <= 900 && H > 480;
    document.querySelectorAll(PANELS).forEach((el) => {
      if (upright && el.classList.contains('side')) return;
      const q = el.getBoundingClientRect(), style = getComputedStyle(el); if (q.width < 8 || q.height < 8 || style.visibility === 'hidden' || q.right <= s.left || q.left >= s.right || q.bottom <= s.top || q.top >= s.bottom) return;
      const l = q.left - s.left, t = q.top - s.top, R = q.right - s.left, B = q.bottom - s.top;
      if ((q.width > 2 * q.height || (upright && q.width > 0.8 * W)) && !el.classList.contains('home-head')) { if (t + B < H) r.t = Math.max(r.t, B); else r.b = Math.min(r.b, t); } else if (l + R < W) r.l = Math.max(r.l, R); else r.r = Math.min(r.r, l);
    });
    if (r.r - r.l < 180) { r.l = 0; r.r = W; } if (r.b - r.t < 90) { r.t = 0; r.b = H; }
    return { l: r.l, t: r.t, w: r.r - r.l, h: r.b - r.t, W, H };
  }

  /**
   * o: { from: direction from the aircraft to the camera, part: keeps the points worth showing, also: more points to show, moved: the outline carried
   * through a motion, open: no walls to respect, pad: pixels, door: may stand outside the open door }. Returns the camera's place, lens and the shift of the picture.
   */
  function solve(o) {
    const f = free(), pad = Math.min(o.pad == null ? 24 : o.pad, 0.1 * f.w, 0.1 * f.h), w = Math.max(80, f.w - 2 * pad), h = Math.max(80, f.h - 2 * pad), pts = o.moved ? o.moved(outline(2)) : (o.part ? outline().map(o.part) : outline()).concat(o.also || []), box = new THREE.Box3().setFromPoints(pts), c = box.getCenter(new THREE.Vector3());
    const back = new THREE.Vector3(...o.from).normalize(), right = new THREE.Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right), rel = pts.map((p) => { const d = p.clone().sub(c); return [d.dot(right), d.dot(up), d.dot(back)]; });
    const size = (t, k) => { let a = Infinity, b = -Infinity, u = Infinity, v = -Infinity; rel.forEach(([x, y, z]) => { const q = k / Math.max(0.5, t - z), X = x * q, Y = y * q; a = Math.min(a, X); b = Math.max(b, X); u = Math.min(u, Y); v = Math.max(v, Y); }); return { w: b - a, h: v - u, x: (a + b) / 2, y: (u + v) / 2 }; };
    const lens = (deg) => f.H / 2 / Math.tan(deg * Math.PI / 360), base = f.W / f.H > 1.15 ? 38 : 52; let far = o.open ? 600 : 6; while (far < 60 && world.inside(c.x + back.x * (far + 0.25), c.y + back.y * (far + 0.25), c.z + back.z * (far + 0.25), view.craft.Lo.groundY, o.door)) far += 0.25;
    let lo = 4, hi = o.open ? 600 : 80; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2, q = size(m, lens(base)); if (q.w > w || q.h > h) lo = m; else hi = m; }
    const t = Math.min(hi, far), one = size(t, 1), fov = t < hi ? Math.min(80, 2 * Math.atan(f.H / 2 / Math.min(w / one.w, h / one.h)) * 180 / Math.PI) : base, s = size(t, lens(fov));
    return { pos: c.clone().addScaledVector(back, t), tgt: c, fov, x: f.l + f.w / 2 - f.W / 2 - s.x, y: f.t + f.h / 2 - f.H / 2 + s.y };
  }
  // two fingers move the picture; pinching to zoom is up to OrbitControls
  const pan = { x: 0, y: 0 }, down = new Map(); let mid = null; const middle = () => { const [a, b] = down.values(); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  stageEl.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') return; if (e.isPrimary) down.clear(); down.set(e.pointerId, [e.clientX, e.clientY]); mid = down.size === 2 ? middle() : null; });
  stageEl.addEventListener('pointermove', (e) => {
    if (!down.has(e.pointerId)) return; down.set(e.pointerId, [e.clientX, e.clientY]); if (!mid || !ctl.enabled) return;
    const m = middle(), most = (v, l) => Math.max(-0.45 * l, Math.min(0.45 * l, v)); pan.x = most(pan.x + m[0] - mid[0], stageEl.clientWidth); pan.y = most(pan.y + m[1] - mid[1], stageEl.clientHeight); mid = m; own = true; lens(cam.fov);
  });
  for (const t of ['pointerup', 'pointercancel']) stageEl.addEventListener(t, (e) => { down.delete(e.pointerId); mid = null; });
  function lens(fov) { cam.fov = fov; const w = stageEl.clientWidth, h = stageEl.clientHeight; if (w && h) { cam.aspect = w / h; cam.setViewOffset(w, h, -shift.x - pan.x, -shift.y - pan.y, w, h); } cam.updateProjectionMatrix(); }
  function put(s) { cam.position.copy(s.pos); ctl.target.copy(s.tgt); shift.x = s.x; shift.y = s.y; lens(s.fov); }

  function step(now) { const e = Math.min(1, (now - move.t) / 900), k = ease(e), a = move.from, b = move.to; cam.position.lerpVectors(a.pos, b.pos, k); ctl.target.lerpVectors(a.tgt, b.tgt, k); shift.x = lerp(a.x, b.x, k); shift.y = lerp(a.y, b.y, k); lens(lerp(a.fov, b.fov, k)); if (e >= 1) move = null; }
  /**
   * Turning the aircraft can carry the camera through a wall. The picture is then taken from the last point indoors, with a
   * wider lens that keeps the aircraft its size; the camera itself goes back to its orbit once the picture is drawn.
   */
  let orbit = null, wide = 0, was = false; const ray = new THREE.Vector3();
  function indoors(door) {
    const t = ctl.target, floor = view.craft.Lo.groundY, in_ = (d) => world.inside(t.x + ray.x * d, t.y + ray.y * d, t.z + ray.z * d, floor, door); ray.copy(cam.position).sub(t); const R = ray.length(); ray.divideScalar(R || 1);
    if (in_(R)) { if (was) { was = false; lens(cam.fov); } } else { was = true; let lo = 2, hi = R; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (in_(m)) lo = m; else hi = m; } orbit = cam.position.clone(); wide = cam.fov; cam.position.copy(t).addScaledVector(ray, lo); lens(Math.min(88, 2 * Math.atan(Math.tan(wide * Math.PI / 360) * R / lo) * 180 / Math.PI)); }
    cam.lookAt(t);
  }
  view.onDrawn(() => { if (orbit) { cam.position.copy(orbit); orbit = null; cam.fov = wide; } });

  let held = false;
  ctl.addEventListener('start', () => { move = null; held = true; });
  ctl.addEventListener('end', () => { held = false; if (last && last.at && cam.position.distanceTo(last.at) > 0.15) own = true; });
  return {
    free,
    /** Shows the aircraft (or a part of it) in the free part of the window. */
    frame(o, cut) {
      if (!view.craft || !stageEl.clientWidth) return; const s = solve(o); pan.x = pan.y = 0; last = { o, at: s.pos.clone() }; own = false; cam.near = o.open ? 1 : 0.5; cam.far = o.open ? 30000 : 9000; ctl.maxDistance = o.open ? 2 * s.pos.distanceTo(s.tgt) : 34; ctl.maxPolarAngle = Math.PI * (o.open ? 0.8 : 0.5);
      if (cut || calm) { move = null; put(s); } else move = { t: performance.now(), from: { pos: cam.position.clone(), tgt: ctl.target.clone(), fov: cam.fov, x: shift.x, y: shift.y }, to: s };
    },
    /** After a change of the window or of a panel: the same view again, unless the visitor has moved the camera. */
    again(cut) { if (!last) return; if (own) { const f = free(); shift.x = f.l + f.w / 2 - f.W / 2; shift.y = f.t + f.h / 2 - f.H / 2; lens(cam.fov); } else this.frame(last.o, cut); },
    /** Picture centred, for the test runs, which steer the camera themselves. */
    centre() { move = null; last = null; shift.x = shift.y = 0; lens(cam.fov); },
    /** Each frame, before the picture is drawn. */
    tick(now, door, outside) { if (move) step(now); if (!outside) indoors(door); },
    /** A slow sway of the camera on the start screen. */
    drift(now) { if (calm || move || !last || own || held) return; const a = 0.07 * Math.sin((now - (last.t0 = last.t0 || now)) / 5200), d = last.at.clone().sub(ctl.target).applyAxisAngle(UP, a); cam.position.copy(ctl.target).add(d); cam.lookAt(ctl.target); },
    get moving() { return !!move; },
  };
}

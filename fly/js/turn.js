// Turning the view by dragging, the same way everywhere: on the start page, in flight, paused, after a crash. A drag may
// begin on anything that does not need the pointer itself. On a link or a button it stays a click until the pointer has
// moved a few pixels. A drag always ends, also when the button is let go outside the window or the browser takes over.
const KEEP = "input, select, textarea, label, [data-hold], #touch, #panel, #help, #map canvas, #pSheet, #pShade", CLICKS = "a, button", FAR = 5;

/**
 * may(event): false while there is nothing to turn. turn(dx, dy, event): the pointer moved by so many pixels.
 * two(event): true while two fingers may move and zoom the picture. both(dx, dy, k): they moved by so many pixels, their distance changed by the factor k.
 * Returns { on }, true while the view is being turned.
 */
export function turning({ may = () => true, turn, end = () => {}, two = () => false, both = () => {} }) {
  let d = null, pair = null, clicked = false, menuOff = false; const fingers = new Map(), state = { on: false }, body = document.body.classList;
  const stop = () => { if (!d) return; const was = d; d = null; if (!state.on) return; state.on = false; body.remove("turning"); try { document.documentElement.releasePointerCapture(was.id); } catch { /* gone already */ } end(); };
  addEventListener("pointerdown", e => {
    // the second finger: from here on the two move the picture together, and nothing turns until both have been lifted
    if (e.pointerType === "touch" && !e.isPrimary && fingers.size === 1 && !fingers.has(e.pointerId) && !e.target.closest?.(KEEP) && two(e)) { fingers.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = fingers.values(); pair = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, far: Math.hypot(a[0] - b[0], a[1] - b[1]) }; stop(); clicked = menuOff = true; return; }
    if (pair) return; if (e.isPrimary) fingers.clear(); if (e.pointerType === "touch" && !e.target.closest?.(KEEP)) fingers.set(e.pointerId, [e.clientX, e.clientY]);
    clicked = menuOff = false; if (d && d.id !== e.pointerId) { if (d.touch) return; stop(); }
    const t = e.target.closest ? e.target : document.body; if (t.closest(KEEP) || !may(e)) return; const soft = !!t.closest(CLICKS), touch = e.pointerType === "touch";
    d = { id: e.pointerId, x: e.clientX, y: e.clientY, touch, far: soft ? FAR : touch ? 3 : 0, soft };
  }, true);
  addEventListener("pointermove", e => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pair) {
      if (fingers.size < 2 || !fingers.has(e.pointerId)) return; const [a, b] = fingers.values(), x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, far = Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1]));
      both(x - pair.x, y - pair.y, far / Math.max(20, pair.far)); pair = { x, y, far }; return;
    }
    if (!d || e.pointerId !== d.id) return; if (!d.touch && !e.buttons) return stop();                     // let go somewhere else
    const dx = e.clientX - d.x, dy = e.clientY - d.y; if (!state.on) { if (Math.hypot(dx, dy) <= d.far) return; state.on = true; body.add("turning"); clicked = d.soft; menuOff = true; try { document.documentElement.setPointerCapture(d.id); } catch { /* the pointer has gone */ } }
    d.x = e.clientX; d.y = e.clientY; turn(dx, dy, e);
  }, true);
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, e => { if (fingers.delete(e.pointerId) && !fingers.size) pair = null; if (d && e.pointerId === d.id) stop(); }, true);
  const drop = () => { fingers.clear(); pair = null; stop(); }; addEventListener("blur", drop); document.addEventListener("visibilitychange", drop);
  addEventListener("click", e => { if (clicked && e.detail) { e.preventDefault(); e.stopPropagation(); } clicked = false; }, true);      // the end of a drag is no click
  addEventListener("dragstart", e => { if (!e.target.closest?.("input, textarea")) e.preventDefault(); }, true);                              // links and pictures stay where they are
  addEventListener("contextmenu", e => { if (menuOff) e.preventDefault(); menuOff = false; }, true); addEventListener("mousedown", e => { if (e.button === 1 && d) e.preventDefault(); }, true);
  return state;
}

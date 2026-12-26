// Turning the view by dragging, the same way everywhere: on the start page, in flight, paused, after a crash. A drag may
// begin on anything that does not need the pointer itself. On a link or a button it stays a click until the pointer has
// moved a few pixels. A drag always ends, also when the button is let go outside the window or the browser takes over.
const KEEP = "input, select, textarea, label, [data-hold], #touch, #panel, #help, #map canvas, #pSheet, #pShade", CLICKS = "a, button", FAR = 5;

/**
 * may(event): false while there is nothing to turn. turn(dx, dy, event): the pointer moved by so many pixels.
 * Returns { on }, true while the view is being turned.
 */
export function turning({ may = () => true, turn, end = () => {} }) {
  let d = null, clicked = false, menuOff = false; const state = { on: false }, body = document.body.classList;
  const stop = () => { if (!d) return; const was = d; d = null; if (!state.on) return; state.on = false; body.remove("turning"); try { document.documentElement.releasePointerCapture(was.id); } catch { /* gone already */ } end(); };
  addEventListener("pointerdown", e => {
    clicked = menuOff = false; if (d && d.id !== e.pointerId) { if (d.touch) return; stop(); }
    const t = e.target.closest ? e.target : document.body; if (t.closest(KEEP) || !may(e)) return; const soft = !!t.closest(CLICKS), touch = e.pointerType === "touch";
    d = { id: e.pointerId, x: e.clientX, y: e.clientY, touch, far: soft ? FAR : touch ? 3 : 0, soft };
  }, true);
  addEventListener("pointermove", e => {
    if (!d || e.pointerId !== d.id) return; if (!d.touch && !e.buttons) return stop();                     // let go somewhere else
    const dx = e.clientX - d.x, dy = e.clientY - d.y; if (!state.on) { if (Math.hypot(dx, dy) <= d.far) return; state.on = true; body.add("turning"); clicked = d.soft; menuOff = true; try { document.documentElement.setPointerCapture(d.id); } catch { /* the pointer has gone */ } }
    d.x = e.clientX; d.y = e.clientY; turn(dx, dy, e);
  }, true);
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, e => { if (d && e.pointerId === d.id) stop(); }, true);
  addEventListener("blur", stop); document.addEventListener("visibilitychange", stop);
  addEventListener("click", e => { if (clicked && e.detail) { e.preventDefault(); e.stopPropagation(); } clicked = false; }, true);      // the end of a drag is no click
  addEventListener("dragstart", e => { if (!e.target.closest?.("input, textarea")) e.preventDefault(); }, true);                              // links and pictures stay where they are
  addEventListener("contextmenu", e => { if (menuOff) e.preventDefault(); menuOff = false; }, true); addEventListener("mousedown", e => { if (e.button === 1 && d) e.preventDefault(); }, true);
  return state;
}

// The menu behind the Esc key (#pause in index.html). It opens in every situation: in flight, on the ground, after a
// crash. The flight waits behind it; a wreck goes on until it lies still.
const $ = id => document.getElementById(id);

/** S: the flight. about(): { title, text, again } for the situation. closed(): after it has closed. */
export function pauseMenu({ S, about, closed = () => {} }) {
  const box = $("pause"), list = () => [...box.querySelectorAll("button")].filter(b => b.offsetParent); let open = false;
  function show(v, focus = false) {
    if (v === open) return; open = v; box.hidden = !v; document.body.classList.toggle("halted", v);
    if (!v) { S.paused = false; if (box.contains(document.activeElement)) document.activeElement.blur(); return closed(); }
    if (!S.crashed) S.paused = true; const a = about(); $("pauseT").textContent = a.title; $("pauseP").textContent = a.text; $("pauseGo").hidden = S.crashed; $("pauseLook").hidden = !S.crashed; $("pauseAgain").hidden = !a.again; if (a.again) $("pauseAgain").textContent = a.again;
    box.firstElementChild.scrollTop = 0; if (focus) list()[0]?.focus();
  }
  $("pauseGo").onclick = $("pauseLook").onclick = () => show(false);
  addEventListener("keydown", e => {
    if (!open || e.target.closest?.("#panel, #help, #fd")) return; const b = list(), i = b.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i < 0 ? -1 : i - 1, Home: 0, End: -1 }[e.key]; if (to !== undefined) { e.preventDefault(); b.at(to % b.length)?.focus(); }
    if (to !== undefined || ["Enter", " ", "Tab"].includes(e.key)) e.stopPropagation();                       // these work the menu; the letters keep their meaning
  }, true);
  return { get open() { return open; }, show };
}

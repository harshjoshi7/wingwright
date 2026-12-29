/*
 * One rule for every slider beside the 3D view: thumb, number and spoken text show the same value. A design can hold more
 * than a slider usually offers, such as NACA 2426 with its 26 % on a slider up to 25 %. The slider then reaches as far as
 * that value, and goes back to its usual ends once the value is inside them again. An airfoil that was loaded keeps the
 * longer slider until the next one is loaded, so that its own thickness and camber stay within reach.
 */
const EPS = 1e-9, MOVES = /^(Arrow|Page|Home|End)/;

/** Puts the thumb on v. A value between two steps is kept exactly; the steps come back when the slider is used. */
function thumb(i, v) {
  const q = i.dataset, lo = +q.lo, hi = +q.hi, st = +q.st || 1, tidy = (x) => +x.toFixed(6);
  // An editable imported section keeps its original endpoints until the next load.
  const anchor = q.anchor === undefined ? v : +q.anchor;
  const low = Math.min(anchor, v), high = Math.max(anchor, v);
  i.min = low < lo - EPS ? tidy(lo - Math.ceil((lo - low) / st - EPS) * st) : lo;
  i.max = high > hi + EPS ? tidy(hi + Math.ceil((high - hi) / st - EPS) * st) : hi;
  i.step = q.st; i.value = v;
  if (Math.abs(+i.value - v) > st / 100) { i.step = 'any'; i.value = v; }
}

/** Puts slider i on value v with its text. A slider that is being dragged keeps its place; last is a new usual upper end. */
export function setSlider(i, v, text, last) {
  if (!i) return;
  const q = i.dataset;
  if (q.lo === undefined) {
    q.lo = i.min; q.hi = i.max; q.st = i.step; let moved = false;
    i.addEventListener('keydown', (e) => { if (MOVES.test(e.key)) i.step = q.st; });
    i.addEventListener('pointerdown', () => { moved = false; i.step = q.st; });
    i.addEventListener('input', () => { moved = true; });
    i.addEventListener('pointerup', () => { if (!moved) thumb(i, +q.v); });
    i.addEventListener('change', () => thumb(i, +i.value));
  }
  if (last !== undefined) q.hi = last;
  if (Number.isFinite(v)) { q.v = v; if (document.activeElement !== i || !i.matches(':active')) thumb(i, v); }
  const o = document.querySelector(`output[for="${i.id}"]`) || document.getElementById(i.id.replace(/^d-/, 'o-'));
  if (o) o.textContent = text;
  i.setAttribute('aria-valuetext', text);
}

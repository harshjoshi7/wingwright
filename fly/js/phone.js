// The flight screen for phones: a free picture, the controls for two thumbs in the lower corners, speed and height
// at the top, and everything else on a sheet behind one button. The buttons are the same elements that computers and
// tablets show; here they are only moved. css/phone.css holds the looks, behind the same media query.
export const SMALL = matchMedia("(pointer: coarse) and (max-width: 600px), (pointer: coarse) and (max-height: 500px)");
const $ = id => document.getElementById(id), KT = 0.514444, FT = 0.3048;
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const BARS = "M3 5h18v3H3zM3 10.5h18v3H3zM3 16h18v3H3z", HOLD = "M6 4h4.5v16H6zM13.5 4H18v16h-4.5z", GO = "M6 3.5 20 12 6 20.5z";

const BAR = `<button type="button" id="pMenu" aria-label="Flight menu">${icon(BARS)}</button>
  <div id="pRead"><p><b id="pSpeed"></b><span id="pCourse"></span></p><canvas id="pBall" role="img" aria-label="Artificial horizon"></canvas><p><b id="pHeight"></b><span id="pClimb"></span></p></div>
  <button type="button" id="pPause"></button>`;
const SHEET = `<header><div><h2 id="pName"></h2><p id="pPlace"></p></div><button type="button" id="pClose">Close</button></header>
  <h3>Start again</h3><div data-row="start"></div>
  <h3 class="power">Autopilot</h3><div class="power" data-row="auto"></div>
  <h3>Aircraft</h3><div data-row="plane"></div>
  <h3>More</h3><div data-row="more"></div>
  <h3>Flight data</h3><div data-row="data"></div>`;
const HELP = `<dl><dt>Stick, right thumb</dt><dd>Drag down to raise the nose, up to lower it, sideways to roll. Let go and it centres.</dd>
  <dt class="power">Throttle, left thumb</dt><dd class="power">Slide up for more power.</dd>
  <dt>Take-off</dt><dd>Full throttle. Drag the stick down gently at the speed shown when you start.</dd>
  <dt>Landing</dt><dd>Start with 3 mile final in the menu. Reduce the power and keep two of the four lights beside the runway white and two red. Raise the nose just before the ground, then hold Brake.</dd>
  <dt>On the ground</dt><dd>At low speed the stick steers the nose wheel when you push it sideways.</dd>
  <dt>At the top</dt><dd>Left: airspeed and heading. Right: height above the ground and climb in feet per minute. The speed turns amber close to the stall and red when it is too fast for the wing.</dd>
  <dt>Map</dt><dd>The way you are heading is at the top. The pink mark on the edge points to the runway. Tap the map for the large one.</dd>
  <dt>Assist</dt><dd>It holds the attitude, prevents a stall and works the rudder. Switch it off in the menu and you get the rudder and the trim yourself.</dd>
  <dt>Look around</dt><dd>Drag with one finger to turn the view, with two to move it, and pinch to zoom. View ahead puts it back.</dd></dl><p class="note">Tap anywhere to close.</p>`;
// where the existing controls go on a phone
const ROWS = { start: ["btnRunway", "btnApproach", "btnCruise"], auto: ["apAPR", "apAP"], plane: ["btnEngine", "btnAssist", "btnSound"], more: ["btnMenu", "btnMore"], data: ["counters"] };
const CLOSES = "#btnRunway, #btnApproach, #btnCruise, #apAPR, #apAP, #btnEngine, #btnMenu, #btnMore, #pHow, #pClose";

/** S: the flight. menu: { on } while the start menu is open. away(): the view has been turned, moved or zoomed; ahead(): puts it back. layout: to call when the free part of the picture changes. */
export function phoneScreen({ S, input, hud, menu, layout, away, ahead }) {
  const make = (tag, id, html) => { const e = document.createElement(tag); e.id = id; e.innerHTML = html; return e; };
  let on = false, moved = [], open = false, held = false, was = false, state = "", tick = 0, creditTimer = 0, lock = null;
  let bar, sheet, shade, again, go, info, how, help, acts, yaw, front;

  function build() {
    bar = make("div", "pBar", BAR); shade = make("div", "pShade", ""); sheet = make("div", "pSheet", SHEET); sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-label", "Flight menu");
    again = make("div", "pAgain", `<button type="button">On the runway</button><button type="button">3 mile final</button>`);
    go = make("button", "pGo", `${icon(GO)}<span>Continue</span>`); info = make("button", "pInfo", "i"); info.setAttribute("aria-label", "Map sources"); how = make("button", "pHow", "How to fly"); help = make("div", "pHelp", HELP);
    acts = make("div", "pActs", ""); yaw = make("div", "pYaw", ""); front = make("button", "pAhead", "View ahead"); front.type = "button"; front.hidden = true; front.onclick = ahead; acts.append(front);
    $("board").append(bar, again, go); document.body.append(shade, sheet, info); $("touch").append(yaw, acts); document.querySelector("#help .card").append(help); sheet.querySelector("[data-row=more]").append(how);
    $("pMenu").onclick = () => show(true); shade.onclick = $("pClose").onclick = () => show(false);
    $("pPause").onclick = go.onclick = () => { S.paused = !S.paused; };
    how.onclick = () => $("help").classList.add("open");
    again.children[0].onclick = () => $("btnRunway").click(); again.children[1].onclick = () => $("btnApproach").click();
    sheet.addEventListener("click", e => { const b = e.target.closest(CLOSES); if (!b) return; if (b.id !== "pClose") was = false; show(false); });
    info.onclick = () => credit(12); $("menu").addEventListener("scroll", () => { if (on && $("menu").scrollTop > 40 && document.body.classList.contains("credit")) credit(0); }, { passive: true });
  }
  function show(v) {
    open = v; sheet.classList.toggle("open", v); shade.classList.toggle("open", v); if (!v) return; sheet.scrollTop = 0;
    $("pName").textContent = $("acName").textContent; $("pPlace").textContent = `${S.place.name.split(",")[0]}, runway ${S.end === 0 ? S.place.le.id : S.place.he.id}`; again.children[0].textContent = $("btnRunway").textContent;
  }
  /** The map credit in full for some seconds, then behind the i. */
  function credit(secs) { clearTimeout(creditTimer); document.body.classList.toggle("credit", secs > 0); layout(); if (secs) creditTimer = setTimeout(() => credit(0), secs * 1000); }
  const move = (e, to) => { const mark = document.createComment(""); e.before(mark); moved.push([e, mark]); to.append(e); };
  function place(v) {
    if (v === on) return; on = v; state = ""; document.body.classList.toggle("phone", v); input.thumb = v; $("btnMenu").textContent = v ? "Main menu" : "Menu"; $("btnAssist").setAttribute("aria-pressed", S.assisted);
    if (!bar) build();
    // Phone CSS is unloaded on tablet sizes. Hide the generated controls there,
    // including the otherwise unstyled Continue button and its large SVG.
    for (const part of [bar, again, go, shade, sheet, info, yaw, acts, help]) part.hidden = !v;
    if (!v) {
      show(false); clearTimeout(creditTimer);
      // The phone sheet has gone away. Release only its own temporary pause.
      if (held) { S.paused = was; held = false; }
      document.body.style.removeProperty("--phone-top");
      awake(false);
      for (const [e, mark] of moved.reverse()) mark.replaceWith(e);
      moved = []; document.body.classList.remove("credit", "crashed", "direct", "paused");
      hud.clear = null; return;
    }
    for (const [row, ids] of Object.entries(ROWS)) for (const id of ids) move($(id), sheet.querySelector(`[data-row=${row}]`));
    sheet.querySelector("[data-row=more]").append(how); if (document.fullscreenEnabled) move(document.querySelector("#menu [data-full]"), sheet.querySelector("[data-row=more]"));
    const hold = k => document.querySelector(`#touch [data-hold=${k}]`);
    for (const e of [hold("BracketRight"), $("tRudder"), hold("BracketLeft")]) move(e, yaw);
    for (const e of [$("btnFlaps"), $("btnGear"), $("btnAirbrake"), $("btnCam"), hold("KeyB")]) move(e, acts);
    const view = document.querySelector("meta[name=viewport]"); if (!/cover/.test(view.content)) view.content += ", viewport-fit=cover";      // use the strips beside the camera too
    credit(8);
  }
  const awake = async v => { try { if (v && !lock) { lock = await navigator.wakeLock?.request("screen"); lock?.addEventListener("release", () => { lock = null; }); } else if (!v && lock) { lock.release(); lock = null; } } catch { lock = null; } };      // the screen stays lit while the autopilot flies

  SMALL.addEventListener("change", () => { place(SMALL.matches); layout(); });
  document.addEventListener("visibilitychange", () => { if (on && document.hidden && !menu.on && !S.crashed) { if (held) was = true; else S.paused = true; } });      // a call or another app pauses the flight
  return {
    get on() { return on; }, get open() { return open; }, toggle: () => show(!open), start: () => place(SMALL.matches),
    /** The part of the picture that nothing covers: from the top, from the bottom, and the width in the middle [CSS px]. */
    room() {
      if (!on || menu.on) { hud.clear = null; return [0, 0]; }
      const box = e => e.getBoundingClientRect(), W = innerWidth, H = innerHeight, top = Math.max(box(bar).bottom, document.body.classList.contains("credit") ? box($("attrib")).bottom : 0) + 8, t = box($("touch")), flat = W > H;
      const side = flat && t.height ? Math.max(box(acts).right, W - box($("tStick")).left) : 0, low = flat ? 8 : H - (t.height ? t.top : box(again).height ? box(again).top : H);
      document.body.style.setProperty("--phone-top", `${top}px`);
      // In portrait, flight instructions share the left column with the desk button.
      const desk = $("fd-open");
      const messageTop = !flat && desk ? Math.max(top, box(desk).bottom + 6) : top;
      hud.clear = { top: messageTop, wide: W - (flat ? 140 : 16), foot: W - 2 * side - 16 }; return [top, low];
    },
    /** Once per frame, before the pilot's input is read. */
    before() {
      if (!on) return;
      if (menu.on) { held = false; if (open) show(false); awake(false); return; }
      const busy = open || !$("panel").classList.contains("collapsed") || $("help").classList.contains("open");      // the flight waits behind whatever covers it
      if (busy !== held) { held = busy; if (busy) { was = S.paused; S.paused = true; } else S.paused = was; }
      const x = input.touch.stick?.[0] ?? 0;
      if (S.assisted) input.touch.pedal = S.contacts.length && Math.hypot(S.x[3], S.x[4]) < 15 && Math.abs(x) > 0.15 ? Math.sign(x) * (Math.abs(x) - 0.15) / 0.85 : null;      // no rudder on the screen: the stick steers on the ground
      const now = `${S.crashed} ${S.assisted} ${S.paused && !busy}`;
      if (now !== state) { state = now; const c = document.body.classList; c.toggle("crashed", S.crashed); c.toggle("direct", !S.assisted); c.toggle("paused", S.paused && !busy); $("pPause").innerHTML = icon(S.paused ? GO : HOLD); $("pPause").setAttribute("aria-label", S.paused ? "Continue" : "Pause"); layout(); awake(!S.paused && !S.crashed); }
    },
    /** Once per frame, with what the instruments show. */
    show(s) {
      if (!on || menu.on) return;
      const c = $("pBall"), px = c.clientWidth, d = hud.dpr, g = c.getContext("2d"); if (!px) return; if (c.width !== Math.round(px * d)) c.width = c.height = Math.round(px * d);
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, px, px); g.save(); g.translate(px / 2, px / 2); g.textAlign = "center"; g.textBaseline = "middle"; hud.ball(g, px / 2, s); g.restore();
      const t = performance.now(); if (t - tick < 100) return; tick = t; if (front.hidden === away()) front.hidden = !front.hidden;
      const put = (id, v) => { if ($(id).textContent !== v) $(id).textContent = v; }, v = s.Veas / KT, [stall, most] = [s.speedBugs[0][0], s.speedBugs.find(b => b[1] === "#ff4b3a")?.[0] ?? Infinity], rate = Math.round(s.vs / FT * 60 / 10) * 10, h = Math.max(0, s.agl) / FT;
      put("pSpeed", `${Math.round(v)} kt`); put("pCourse", `${String(Math.round(s.psi * 180 / Math.PI + 360) % 360).padStart(3, "0")}°`);
      put("pHeight", Number.isFinite(h) ? `${(h < 200 ? Math.round(h) : Math.round(h / 10) * 10).toLocaleString("en-GB")} ft` : "--"); put("pClimb", `${rate > 0 ? "+" : rate < 0 ? "−" : ""}${Math.abs(rate).toLocaleString("en-GB")} ft/min`);
      $("pSpeed").className = v > most ? "fast" : !S.contacts.length && v < stall * 1.1 ? "slow" : "";
    },
  };
}

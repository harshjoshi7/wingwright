// Can the challenges in the simulator's menu be won? The simulated beginner of pilot.mjs flies each landing six times in
// that challenge's wind, and the landings are scored as in the simulator. The glider starts on the final here, not at the tow.
//   node tests/js/check_challenges.mjs [id ...]     (exit code 1 on failure)
import { setup, fly, pilots, AIRPORTS } from "./pilot.mjs";
import { CHALLENGES, MEDALS, medal, landingScore } from "../../../fly/js/challenges.js";

let fails = 0; const only = process.argv.slice(2);
// the total on the card is the sum of its parts, as it stands there, for every landing
let odd = 0; for (let along = -500; along <= 500; along += 7) for (let sink = 60; sink <= 700; sink += 9) for (const wide of [0.4, 2.3, 7.7, 11.9, 30]) { const { parts, total } = landingScore({ along, sink, wide }, 22.5); odd += parts.some(p => !Number.isInteger(p.points) || p.points < 0 || p.points > p.most) || total !== parts.reduce((a, p) => a + p.points, 0); }
fails += !!odd; console.log(`${odd ? "FAIL" : "PASS"}  landing score: the total is the sum of its parts`);
for (const c of CHALLENGES.filter(c => !only.length || only.includes(c.id))) {
  const [, kt, turb, from] = c.air.split(",").map(Number), airport = AIRPORTS.findIndex(a => a.icao === c.place), points = [];
  for (let seed = 1; seed <= 6; seed++) {
    const s = setup(c.plane, { wind: { kt, turb, from, seed }, airport, end: c.end ?? 0 }), down = () => s.events.some(e => e[0] === "touchdown"); s.f.startOnApproach(s.inp); const look = pilots.land(s.f);
    fly(s, 700, o => look({ ...o, done: down() }), o => down() && Math.abs(o.vAlong) < 2);
    const t = s.events.filter(e => e[0] === "touchdown").map(e => e[1])[0], ok = !s.f.crashed && t?.onRunway && s.log.wide < s.f.strip.W / 2;
    points.push(ok ? landingScore({ along: t.along, sink: t.sink, wide: s.log.wide }, s.f.strip.W / 2).total : 0);
  }
  const best = Math.max(...points), landed = points.filter(p => p).length, ok = landed >= 3 && best >= MEDALS[0][1]; fails += !ok;
  console.log(`${ok ? "PASS" : "FAIL"}  ${c.name}: ${landed} of 6 landed, points ${points.join(", ")}${medal(best) ? `, best ${MEDALS[medal(best) - 1][0].toLowerCase()}` : ""}`);
}
process.exit(fails ? 1 : 0);

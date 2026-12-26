// Landings to win a medal with, in the link as #challenge=<id>. air: cloud, wind in kt, turbulence, angle of the wind to the
// runway, as on the weather buttons. end: 1 for the runway from the other side. tow: the glider starts where the tow aircraft let it go; the others start on a 3 mile final.
export const CHALLENGES = [
  { id: "first", name: "First landing", plane: "c172p", place: "LOWI", air: "0.2,0,0,0", time: 10.5, facts: "Cessna, calm air",
    brief: "You are three miles out from Innsbruck in a Cessna, in calm air. Ease the power back, follow the lights on the left down and touch down close to the white blocks on the runway." },
  { id: "glider", name: "No engine", plane: "ask21", place: "NZQN", air: "0.35,0,0,0", time: 9.5, tow: true, facts: "Glider, one try",
    brief: "The tow aircraft has let you go 600 m above Queenstown. A glider cannot go round again, so plan the turn back and use the speed brake (X) to come down." },
  { id: "rock", name: "Crosswind at the Rock", plane: "dr400", place: "LXGB", air: "0.35,12,0.3333,70", time: 15, facts: "12 kt from the side",
    brief: "At Gibraltar 12 kt of wind blow almost straight across the runway. Point the nose into the wind and straighten it just before the wheels touch." },
  { id: "docks", name: "Docklands commuter", plane: "dhc6", place: "EGLC", air: "0.7,14,0.6666,30", time: 8, facts: "Short runway, bumpy",
    brief: "London City has the shortest runway of the five, 1,508 m, and the air over the docks is bumpy this morning. Bring the Twin Otter in slowly." },
  { id: "bay", name: "Airliner at dusk", plane: "a320", place: "KSFO", end: 1, air: "0.35,6,0.3333,10", time: 19, facts: "64.5 t, by hand",
    brief: "64.5 tonnes of A320 come in low over San Francisco Bay as the light goes. It answers slowly, so correct early and a little at a time." },
  { id: "storm", name: "Fighter in rough air", plane: "f16", place: "LOWI", air: "0.7,14,0.6666,30", time: 17, facts: "F-16, moderate turbulence",
    brief: "An F-16 comes down the final in the Inn valley at well over 100 kt, and the wind off the mountains shakes it all the way. Keep it on the centre line." },
];
/** Points needed, out of the 100 of the landing score. */
export const MEDALS = [["Bronze", 45], ["Silver", 65], ["Gold", 85]];
export const medal = points => MEDALS.reduce((m, [, need], i) => points >= need ? i + 1 : m, 0);

const part = (v, good, bad, most) => Math.round(most * Math.max(0, Math.min(1, (bad - v) / (bad - good))));
/** The landing score. l: m past the aiming point, touchdown in ft/min, widest m off the centre line; half: half the runway width in m.
 *  Each part is a whole number of points, so the total is always the sum of what the card shows. */
export function landingScore(l, half) {
  const parts = [
    { name: "Close to the aiming point", most: 40, points: part(Math.abs(l.along), 30, 450, 40), fact: `${Math.round(Math.abs(l.along))} m ${l.along >= 0 ? "past it" : "short of it"}` },
    { name: "Soft touch", most: 40, points: part(l.sink, 120, 600, 40), fact: `${l.sink} ft/min` },
    { name: "Straight roll-out", most: 20, points: part(l.wide, 1, half, 20), fact: `up to ${l.wide.toFixed(1)} m off centre` },
  ];
  return { parts, total: parts.reduce((a, p) => a + p.points, 0) };
}

// Even motion on the screen. The flight is worked out in fixed steps of 1/240 s, but a screen shows a picture whenever it
// likes: at 144 a second, one step falls into some pictures and two into others, and ground and aircraft moved in jerks.

const AXES = ["x", "y", "z"];

/** Between two steps of the flight: the state of the aircraft at the moment that the picture shows. */
export class Between {
  constructor() { this.from = this.to = null; this.mix = []; }
  step(from, to) { this.from = from; this.to = to; }
  /** x: the state now; part: how much of the next step has gone by, 0 to 1. A state that no step led to (a new start) is shown as it is. */
  at(x, part) {
    const a = this.from, m = this.mix; if (!a || x !== this.to || !(part < 1)) return x;
    const turn = a[9] * x[9] + a[10] * x[10] + a[11] * x[11] + a[12] * x[12] < 0 ? -1 : 1;               // the same attitude has two signs
    for (let i = 0; i < x.length; i++) { const f = i > 8 && i < 13 ? turn * a[i] : a[i]; m[i] = f + (x[i] - f) * part; } return m;
  }
}

/** A camera that follows softly. It stays behind by a distance that depends on the speed only, not on how long each picture took:
 *  moving a fixed share of the way per picture let the aircraft jump back and forth whenever a picture came late. */
export class Follower {
  constructor(rate) { this.rate = rate; this.want = { x: 0, y: 0, z: 0 }; this.was = null; }
  update(position, want, dt) {
    const w = this.want, was = this.was, known = was && AXES.every(c => position[c] === was[c]), e = Math.exp(-dt * this.rate), k = dt > 0 ? (1 - e) / (this.rate * dt) : 1;
    for (const c of AXES) { const from = known ? w[c] : want[c]; position[c] = want[c] + (position[c] - from) * e - (want[c] - from) * k; w[c] = want[c]; }       // not known: somebody else put the camera there
  }
  /** After the camera was moved for the last time in a picture, so that it is known again in the next one. */
  keep({ x, y, z }) { this.was = { x, y, z }; }
}

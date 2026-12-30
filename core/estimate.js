// Where a vehicle probably is right now. An estimate, and always labelled as one.
//
// From its last real position the vehicle drives on at the pace of its own
// timetable, but only as far as the next stop. There it waits until a newer
// position shows that it has moved on, so a wrong guess stays within about one
// stop. Corrections never drive it backwards: when ahead it slows down or waits,
// when behind it catches up.

import { opacityForAge } from './playback.js';
import { pointAt } from './shape.js';

const SETTLE = 5; // seconds over which a difference with the estimate is made up
const TOP_SPEED = 18; // m/s, a little more when very far behind
const PULL = 2; // m/s2, how fast the drawn speed may change
const SLIDE = 3; // seconds, for changes that do not follow the route
const PAUSE = 10; // seconds without drawing, such as a hidden page, after which it starts afresh
const MAX_JUMP = 1500; // metres; further than this the earlier place was simply wrong

/** Metres along the route at `time`, going no further than the next stop. */
export function estimate(fix, time) {
  const { next } = fix;
  if (!next || next.s <= fix.s) return { s: fix.s, speed: 0 };
  const run = time - fix.t - next.wait;
  if (run <= 0) return { s: fix.s, speed: 0 };
  if (run >= next.seconds) return { s: next.s, speed: 0 };
  const speed = (next.s - fix.s) / next.seconds;
  return { s: fix.s + speed * run, speed };
}

export class EstimatedTrack {
  constructor() {
    this.fix = null;
    this.drawn = null; // { time, x, y } as last put on screen
    this.s = null;
    this.speed = 0;
    this.off = [0, 0]; // metres from the route, while sliding to it
  }

  /** @param {object} fix { mode, t, s, x, y, stop, next: { s, seconds, wait } | null } */
  push(info, shape, fix) {
    if (this.fix && fix.t <= this.fix.t) return;
    const same = this.info?.trip === info.trip && this.fix?.mode === 'shape' && fix.mode === 'shape';
    Object.assign(this, { info, shape, fix });
    if (!same) { this.s = null; this.speed = 0; }
  }

  at(now) {
    const { fix, shape, info, drawn } = this;
    if (!fix) return null;
    if (drawn && now === drawn.time) return this.shown;
    const dt = drawn ? now - drawn.time : Infinity;
    const fresh = dt < 0 || dt > PAUSE;
    let place;
    let waiting = false;
    if (fix.mode === 'shape') {
      const goal = estimate(fix, now);
      const started = this.s == null;
      if (fresh || started || Math.abs(goal.s - this.s) > MAX_JUMP) {
        this.s = goal.s;
        this.speed = goal.speed;
      } else this.drive(goal, fix, dt);
      place = pointAt(shape, this.s);
      waiting = goal.speed === 0 && Math.abs(goal.s - this.s) < 5;
      if (!fresh && started) this.slideFrom(drawn, place);
    } else {
      place = { x: fix.x, y: fix.y };
      if (!fresh && this.slid !== fix) this.slideFrom(drawn, place);
      this.slid = fix;
      waiting = true;
    }
    if (fresh) this.off = [0, 0];
    else { const k = Math.exp(-dt / SLIDE); this.off = [this.off[0] * k, this.off[1] * k]; }
    const x = place.x + this.off[0];
    const y = place.y + this.off[1];
    this.drawn = { time: now, x, y };
    const age = Math.max(0, now - fix.t);
    const sliding = Math.hypot(...this.off) > 1;
    this.shown = {
      ...(fix.mode === 'shape' && !sliding ? { mode: 'shape', s: this.s, heading: place.heading } : { mode: 'raw' }),
      x, y, age, opacity: opacityForAge(age), stop: fix.stop ?? null, info, shape, waiting,
      held: waiting && fix.next != null && this.s >= fix.next.s - 5, // at the next stop, until GPS says otherwise
      gps: fix.mode === 'shape' ? pointAt(shape, fix.s) : { x: fix.x, y: fix.y },
    };
    return this.shown;
  }

  drive(goal, fix, dt) {
    const behind = goal.s - this.s;
    const top = Math.min(22, Math.max(TOP_SPEED, behind / 20));
    const wish = Math.min(top, Math.max(0, goal.speed + behind / SETTLE));
    this.speed += Math.min(PULL * dt, Math.max(-2 * PULL * dt, wish - this.speed));
    const end = Math.max(this.s, fix.next?.s ?? fix.s); // never past the next stop
    this.s = Math.min(end, this.s + this.speed * dt);
    if (this.s === end) this.speed = 0;
  }

  slideFrom(from, to) {
    const dx = from.x - to.x;
    const dy = from.y - to.y;
    this.off = Math.hypot(dx, dy) < 500 ? [dx, dy] : [0, 0];
  }
}

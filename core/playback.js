// Draws a vehicle between two fixes that have both already happened.
// The picture runs a fixed delay behind real time, so nothing is guessed ahead:
// when the next fix has not arrived, the vehicle waits at the last one.

import { pointAt } from './shape.js';

export const AGEING = { fadeFrom: 60, fadeTo: 180, removeAt: 300 }; // seconds

/** 1 when fresh, falling to 0.25 while old, 0 once it should be removed. */
export function opacityForAge(age, a = AGEING) {
  if (age >= a.removeAt) return 0;
  if (age <= a.fadeFrom) return 1;
  return Math.max(0.25, 1 - (0.75 * (age - a.fadeFrom)) / (a.fadeTo - a.fadeFrom));
}

const CATCH_UP_SPEED = 25; // m/s, the fastest a vehicle is ever drawn on average

export class Track {
  constructor({ shape = null, delay = 30, maxJump = 1500, keep = 12 } = {}) {
    Object.assign(this, { shape, delay, maxJump, keep });
    this.fixes = [];
  }

  /**
   * Each fix keeps its real time `t` (used for age) and a play time `p` (when it
   * is reached on screen). They are the same unless the fix arrived too late to
   * be played on time; then the vehicle drives on from where it is waiting and
   * catches up, instead of jumping.
   * @param {object} fix output of Matcher.push
   * @param {number} now arrival time in seconds
   */
  push(fix, now) {
    const last = this.fixes[this.fixes.length - 1];
    if (last && fix.t <= last.t) return;
    let p = fix.t;
    if (last) {
      const playing = now - this.delay;
      if (playing > last.p) last.p = playing;
      const gap = this.gap(last, fix);
      const shortest = gap > this.maxJump ? 1 : Math.max(1, gap / CATCH_UP_SPEED);
      p = Math.max(p, last.p + shortest);
    }
    this.fixes.push({ ...fix, p, slope: null });
    if (this.fixes.length > this.keep) this.fixes.shift();
  }

  gap(a, b) {
    if (a.mode === 'shape' && b.mode === 'shape' && this.shape) return Math.abs(b.s - a.s);
    const pa = this.still(a);
    const pb = this.still(b);
    return Math.hypot(pb.x - pa.x, pb.y - pa.y);
  }

  /** @returns null before there is anything to show, otherwise where to draw it */
  at(now) {
    const f = this.fixes;
    if (!f.length) return null;
    const lastFix = f[f.length - 1];
    const age = Math.max(0, now - lastFix.t);
    const opacity = opacityForAge(age);
    const time = now - this.delay;
    let i = f.length - 1;
    while (i > 0 && f[i].p > time) i--;
    const a = f[i];
    const b = f[i + 1];
    const base = { age, opacity };
    if (!b || time <= a.p) return { ...base, ...this.still(a), waiting: !b };

    const span = b.p - a.p;
    const u = (time - a.p) / span;
    if (a.mode === 'shape' && b.mode === 'shape' && this.shape) {
      const ds = b.s - a.s;
      if (Math.abs(ds) > this.maxJump) return { ...base, ...this.still(u < 0.5 ? a : b), waiting: false };
      this.setSlopes(i);
      const s = hermite(a.s, b.s, a.slope * span, b.slope * span, u);
      return { ...base, mode: 'shape', s, speed: ds / span, ...pointAt(this.shape, s), waiting: false };
    }
    const pa = this.still(a);
    const pb = this.still(b);
    if (Math.hypot(pb.x - pa.x, pb.y - pa.y) > this.maxJump) {
      return { ...base, ...(u < 0.5 ? pa : pb), waiting: false };
    }
    return {
      ...base, mode: 'raw', x: pa.x + (pb.x - pa.x) * u, y: pa.y + (pb.y - pa.y) * u, waiting: false,
    };
  }

  still(fix) {
    if (fix.mode === 'shape' && this.shape) {
      return { mode: 'shape', s: fix.s, ...pointAt(this.shape, fix.s) };
    }
    return { mode: 'raw', x: fix.x, y: fix.y };
  }

  // Speed at each fix, so the vehicle does not visibly change gear at every
  // update. Limited so that it can never overshoot either fix. Once a segment
  // has started to play its slopes are frozen: a later fix must not move a
  // vehicle that is already on screen.
  setSlopes(i) {
    const f = this.fixes;
    const seg = (k) => {
      const a = f[k];
      const b = f[k + 1];
      return a && b && a.mode === 'shape' && b.mode === 'shape' ? (b.s - a.s) / (b.p - a.p) : null;
    };
    const here = seg(i);
    const blend = (p, q) => (p == null || q == null || p * q <= 0 ? 0 : (2 * p * q) / (p + q));
    const limit = (m) => (here === 0 || m * here <= 0 ? 0 : Math.sign(here) * Math.min(Math.abs(m), 3 * Math.abs(here)));
    f[i].slope ??= blend(seg(i - 1), here) || here;
    f[i].slope = limit(f[i].slope);
    f[i + 1].slope ??= i + 2 < f.length ? blend(here, seg(i + 1)) : here;
    f[i + 1].slope = limit(f[i + 1].slope);
  }
}

function hermite(p0, p1, m0, m1, u) {
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1;
}

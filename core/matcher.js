// Turns a vehicle's raw GPS fixes into progress along its trip's shape.
//
// Where a shape doubles back or crosses itself, one fix cannot say which pass
// the vehicle is on. So we keep several possible answers alive, score each new
// fix against all of them, and let the following fixes settle it. This is a
// small version of the usual hidden Markov map matching.

import { candidates, headingOf, toMetres } from './shape.js';

export const DEFAULTS = {
  detourEnter: 75,      // metres from the shape before we call it a detour
  detourLeave: 50,      // metres from the shape before we trust it again
  maxSpeed: 22,         // m/s, about 80 km/h; faster progress is implausible
  noiseBack: 80,        // metres backwards that we treat as GPS noise
  minMove: 15,          // metres moved before the direction of travel is trusted
  ambiguousMargin: 25,  // score gap under which two answers are "too close"
  acceptBackAfter: 3,   // consecutive backward fixes before we believe them
  expected: 10,         // cost per fix of being far from where the timetable puts the vehicle;
                        // settles which end of a circular line it is waiting at
  keep: 8,              // possible answers kept per vehicle
  memory: 0.97,         // how much of an answer's past score carries over; lower forgets
                        // which lap of a loop we are on, 1 never forgives a bad start
};

const angle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

export class Matcher {
  constructor(shape, options = {}) {
    this.shape = shape;
    this.o = { ...DEFAULTS, ...options };
    this.hyps = [];
    this.last = null;
    this.anchor = null;
    this.travel = null;
    this.detour = false;
    this.backs = 0;
  }

  /**
   * @param {{lat: number, lon: number, t: number, bearing?: number, expected?: number}} fix
   *   t in seconds, expected in metres along the shape
   * @returns null for a repeated or older fix, otherwise
   *   {mode: 'shape', t, x, y, s, offset, ambiguous} or {mode: 'raw', t, x, y}
   */
  push(fix) {
    const o = this.o;
    if (this.last && fix.t <= this.last.t) return null;
    const [x, y] = toMetres(fix.lat, fix.lon);

    // Direction comes from real movement. Fixes closer than minMove are noise.
    if (!this.anchor) this.anchor = { x, y };
    const ax = x - this.anchor.x;
    const ay = y - this.anchor.y;
    if (Math.hypot(ax, ay) >= o.minMove) {
      this.travel = headingOf(ax, ay);
      this.anchor = { x, y };
    }
    const direction = fix.bearing ?? this.travel;

    const reach = this.detour ? o.detourLeave : o.detourEnter;
    const cands = candidates(this.shape, x, y, reach);
    if (!cands.length) {
      this.detour = true;
      this.last = { x, y, t: fix.t };
      return { mode: 'raw', t: fix.t, x, y };
    }
    this.detour = false;

    const moved = this.last ? Math.hypot(x - this.last.x, y - this.last.y) : 0;
    const next = [];
    for (const c of cands) {
      let score = c.offset;
      if (direction != null) score += 60 * (angle(direction, c.heading) / 180);
      if (fix.expected != null) score += o.expected * Math.min(1, Math.abs(c.s - fix.expected) / 3000);
      let s = c.s;
      let back = false;
      if (this.hyps.length) {
        let best = null;
        for (const h of this.hyps) {
          const step = this.step(h, c.s, fix.t, moved);
          const total = h.score * o.memory + step.cost;
          if (!best || total < best.total) best = { total, ...step };
        }
        score += best.total;
        s = best.s;
        back = best.back;
      }
      next.push({ s, measured: c.s, offset: c.offset, score, t: fix.t, back });
    }
    next.sort((a, b) => a.score - b.score);
    const base = next[0].score;
    for (const h of next) h.score -= base;
    this.hyps = next.slice(0, o.keep);
    this.last = { x, y, t: fix.t };

    const top = this.hyps[0];
    // A few backward fixes are noise. A run of them means we were too far ahead.
    this.backs = top.back ? this.backs + 1 : 0;
    if (this.backs >= o.acceptBackAfter) {
      top.s = top.measured;
      this.backs = 0;
    }
    const ambiguous = this.hyps.some(
      (h) => h !== top && h.score < o.ambiguousMargin && Math.abs(h.s - top.s) > 100,
    );
    return { mode: 'shape', t: fix.t, x, y, s: top.s, offset: top.offset, ambiguous };
  }

  /** Cost of moving from a kept answer to progress s. */
  step(h, s, t, moved) {
    const o = this.o;
    const ds = s - h.s;
    const dt = t - h.t;
    if (ds < 0) {
      if (-ds <= o.noiseBack) return { cost: -ds * 0.3, s: h.s, back: -ds > 25 };
      return { cost: 150 + Math.min(-ds, 2000) * 0.05, s, back: false };
    }
    const excess = ds - (o.maxSpeed * dt + 50);
    if (excess > 0) return { cost: 150 + Math.min(excess, 2000) * 0.05, s, back: false };
    return { cost: Math.min(Math.abs(ds - moved) * 0.1, 60), s, back: false };
  }
}

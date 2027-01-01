// The game as a shift: drive a line's route, stop at its stops for passengers, and get points.
import { candidates, pointAt } from './shape.js';

export const MOST_STOPS = 10; // a shift is a part of a long line, about as long as a coffee break
const FRONT = 5; // metres from the middle of the bus to its front door, which should be at the stop
const AT_STOP = 12; // metres from there within which the doors open
const PASSED = 25; // metres beyond the stop after which it is missed
const SEATS = 80;
const BUMP = 20; // points lost
export const placePoints = (metres) => (metres <= 1.5 ? 100 : metres <= 5 ? 70 : 40);
export const IN_TIME = 50;
export const EACH = 10; // points for a passenger who gets on

/** Where the stops lie along the path, in order: a path may pass the same street twice. Those not on it are left out. */
export function alongPath(shape, stops, from) {
  const out = [];
  let least = from;
  for (const stop of stops) {
    const found = candidates(shape, stop.x, stop.y, 60).filter((c) => c.s > least)
      .sort((a, b) => a.offset + (a.s - least) * 0.01 - b.offset - (b.s - least) * 0.01)[0];
    if (!found) continue;
    out.push({ ...stop, s: found.s });
    least = found.s + 20;
  }
  return out;
}

export class Shift {
  /**
   * @param shape the path of the trip, and `s` how far along it the bus is
   * @param stops [{ id, name, x, y, eta }] still ahead, in order; eta in seconds, or null
   */
  constructor({ shape, stops, s, random = Math.random }) {
    this.shape = shape;
    this.s = s;
    this.off = false; // away from the route
    this.stops = alongPath(shape, stops, s + FRONT + 30).slice(0, MOST_STOPS)
      .map((stop) => ({ ...stop, waiting: 1 + Math.floor(random() * 6) }));
    if (this.stops.length) this.stops.at(-1).waiting = 0; // everybody gets off there
    Object.assign(this, { random, next: 0, aboard: 0, carried: 0, points: 0, served: 0, doors: 0, ended: false, hits: 0, wait: 0 });
    this.allow();
  }

  get stop() { return this.ended ? null : this.stops[this.next] ?? null; }
  /** Metres for the front of the bus to the stop, along the route. Negative beyond it. */
  get left() { return this.stop ? this.stop.s - this.s - FRONT : null; }

  /** The time for the next stretch: as the timetable has it, but always possible and never endless. */
  allow() {
    if (!this.stop) return;
    const metres = Math.max(0, this.left);
    const before = this.stops[this.next - 1];
    const planned = before?.eta != null && this.stop.eta != null ? this.stop.eta - before.eta : metres / 5 + 15;
    this.time = Math.min(metres / 3 + 40, Math.max(metres / 6 + 15, planned));
  }

  /**
   * @param drive the bus of core/drive.js
   * @returns {object[]} what happened: { type: 'doors' | 'served' | 'missed' | 'bump' | 'ended', ... }
   */
  update(dt, drive) {
    const news = [];
    if (this.ended) return news;
    if (drive.hits > this.hits) { this.hits = drive.hits; this.points = Math.max(0, this.points - BUMP); news.push({ type: 'bump', points: -BUMP }); }
    if (this.doors > 0) {
      this.doors -= dt;
      if (this.doors <= 0) this.leave(news);
      return news;
    }
    this.time -= dt;
    this.wait -= dt;
    if (this.wait <= 0) { this.wait = 0.1; this.follow(drive); }
    while (this.stop && this.left < -PASSED) {
      news.push({ type: 'missed', stop: this.stop });
      this.go(news);
    }
    if (this.stop && !this.off && Math.abs(drive.speed) < 0.1 && Math.abs(this.left) <= AT_STOP) this.arrive(news);
    return news;
  }

  /** Finds the bus on the route again: near where it was, or further on if it took another street. */
  follow({ x, y }) {
    const near = candidates(this.shape, x, y, 15);
    const close = near.filter((c) => c.s > this.s - 60 && c.s < this.s + 120).sort((a, b) => Math.abs(a.s - this.s) - Math.abs(b.s - this.s))[0];
    const found = close ?? near.find((c) => c.s > this.s);
    this.off = !found;
    if (found) this.s = found.s;
  }

  arrive(news) {
    const { stop } = this;
    const last = this.next === this.stops.length - 1;
    const metres = Math.abs(this.left);
    const out = last ? this.aboard : Math.floor(this.random() * this.aboard * 0.4);
    const into = Math.min(stop.waiting, SEATS - this.aboard + out);
    const inTime = this.time >= 0;
    const points = placePoints(metres) + (inTime ? IN_TIME : 0) + into * EACH;
    this.aboard += into - out;
    this.carried += into;
    this.points += points;
    this.served++;
    this.opened = this.doors = 2 + Math.max(into, out) * 0.35;
    news.push({ type: 'doors', stop, metres, into, out, inTime, points });
  }

  leave(news) { this.doors = 0; news.push({ type: 'served', stop: this.stop }); this.go(news); }

  go(news) {
    this.next++;
    if (this.next >= this.stops.length) { this.ended = true; news.push({ type: 'ended' }); } else this.allow();
  }

  /** How many still stand at the stop: they get on one by one. */
  get standing() {
    if (!this.stop) return 0;
    return this.doors > 0 ? Math.min(this.stop.waiting, Math.floor((this.doors - 0.75) / 0.35)) : this.stop.waiting;
  }

  /** Whether a place is on the route ahead. */
  near(x, y) {
    for (let s = this.s; s < this.s + 160; s += 5) { const p = pointAt(this.shape, s); if (Math.hypot(p.x - x, p.y - y) < 6) return true; }
    return false;
  }

  /** The place the driver should aim for: a little ahead on the route. */
  aim(speed) { return pointAt(this.shape, this.s + 25 + Math.abs(speed) * 2); }

  /** The middle of the bay where the bus should stop, and the kerb where people wait, on the right. */
  bay() {
    const { s, x, y } = this.stop;
    const middle = pointAt(this.shape, s - FRONT);
    const door = pointAt(this.shape, s);
    const h = (door.heading * Math.PI) / 180;
    const right = Math.max(4.6, Math.min(9, (x - door.x) * Math.cos(h) - (y - door.y) * Math.sin(h)));
    return { ...middle, kerb: { x: door.x + Math.cos(h) * right, y: door.y - Math.sin(h) * right, heading: door.heading } };
  }
}

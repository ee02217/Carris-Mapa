// The metro of the city, the urban trains of CP and Fertagus, the ferries of Lisbon and the trams of Porto. No operator says where its trains or
// boats are, so they are drawn where the timetable puts them, and never called live. Only Lisbon's metro
// announces waiting times: its trains are drawn where these put them, and called estimated. Lines,
// stations and trains carry the prefix "metro:", "train:" (CP), "fertagus:", "ferry:" or "tram:" in the page, because buses may
// use the same numbers. A boat or a tram is a train here, and its terminal or stop a station.
import { pointAt, toMetres } from '../core/shape.js';
import { Api } from './sources.js';

const SLOT = 900; // seconds, as in server/index.js
// Seconds at the first and last station (the server allows for 60 at most), and at others
// where the timetable gives one time only.
const RAIL = { end: 60, stop: 30 };
const WAITS = { metro: { end: 30, stop: 20 }, train: RAIL, fertagus: RAIL, ferry: { end: 60, stop: 60 }, tram: { end: 60, stop: 15 } };

const RENEW = 10; // seconds between looks at the waiting times
const OLD = 60; // seconds after which they are no longer used, and the timetable is
const FASTEST = 25; // metres a second at which a train on screen may catch up with a new estimate
const FAR = 800; // metres ahead of a new estimate that are too much to wait for

const KIND = /^(metro|train|fertagus|ferry|tram):/;
/** 'metro', 'train', 'fertagus', 'ferry' or 'tram' for what is known by timetable only, null for the rest. */
export const timetabled = (key) => KIND.exec(key)?.[1] ?? null;
/** The filter and the map layer it belongs to: the trains of both operators share one. */
export const filterOf = (key) => { const kind = timetabled(key); return kind === 'fertagus' ? 'train' : kind; };
export const isMetro = (key) => timetabled(key) === 'metro';
export const bare = (key) => String(key).replace(/^(metro|train|fertagus|ferry|tram|cm):/, '');

/** Black or white, whichever reads better on this colour ("#rrggbb"). */
export function inkOn(colour) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  return r * 0.3 + g * 0.59 + b * 0.11 > 150 ? '#1d2329' : '#fff';
}
export const tintOf = (colour) => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255);

/** Where the timetable puts a train: { s, from, to, moving } or null when it is not running. */
export function placeOf({ at }, row, time, { end, stop } = WAITS.metro) {
  const n = at.length;
  const clock = time - row[2];
  const arrive = (i) => row[3 + 2 * i];
  const leave = (i) => row[4 + 2 * i];
  if (clock < -end || clock > arrive(n - 1) + end) return null;
  let i = 0;
  while (i + 1 < n && leave(i + 1) <= clock) i++;
  if (i === n - 1 || clock <= leave(i)) return { s: at[i], from: i, to: i, moving: false };
  const span = leave(i + 1) - leave(i);
  const there = arrive(i + 1) < leave(i + 1) || i + 1 === n - 1 ? arrive(i + 1) : leave(i + 1) - Math.min(stop, span * 0.4);
  if (clock >= there) return { s: at[i + 1], from: i + 1, to: i + 1, moving: false };
  const u = (clock - leave(i)) / (there - leave(i));
  return { s: at[i] + (at[i + 1] - at[i]) * u * u * (3 - 2 * u), from: i, to: i + 1, moving: true }; // sets off and brakes gently
}

/** Paths as strokes without repeats: a ferry or tram goes back the way it came, and round trips share stretches with others.
 * `within`: metres between two strokes that count as one. Trams bend in short steps, so theirs must be small.
 * `back`: a path may go back over itself. If not, short steps near each other are all kept. */
export function once(shapes, within = 30, back = true) {
  const seen = []; // drawn already, in metres
  const drawn = ([x, y]) => seen.some(([[ax, ay], [bx, by]]) => {
    const [dx, dy] = [bx - ax, by - ay];
    const f = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - ax - dx * f, y - ay - dy * f) < within; // the same way may be published with other points
  });
  const out = [];
  for (const { points } of shapes) {
    let stroke = null;
    const own = [];
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [toMetres(...points[i - 1]), toMetres(...points[i])];
      if ([0, 0.25, 0.5, 0.75, 1].every((u) => drawn([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]))) { stroke = null; continue; }
      (back ? seen : own).push([a, b]);
      if (!stroke) out.push(stroke = [[points[i - 1][1], points[i - 1][0]]]);
      stroke.push([points[i][1], points[i][0]]);
    }
    seen.push(...own);
  }
  return out;
}

class Train {
  constructor(metro, row, pattern) {
    Object.assign(this, { metro, row, pattern, train: true, line: metro.keyOf(pattern.line), heading: null, previous: null, drawn: null });
    this.info = { line: this.line, dest: pattern.dest, shape: pattern.shape };
  }

  at(time) {
    const place = placeOf(this.pattern, this.row, time, this.metro.waits);
    const shape = this.metro.api.shapes.get(this.pattern.shape);
    if (!place || !shape) return null;
    const { row, pattern, metro: { waits: { end }, keyOf } } = this;
    const into = time - row[2] + end;
    const left = row[row.length - 2] + end - (time - row[2]);
    const next = place.moving ? place.to : place.from;
    return {
      mode: 'shape', s: place.s, ...pointAt(shape, place.s), shape, info: this.info, moving: place.moving,
      opacity: Math.max(0.01, Math.min(1, into / 5, left / 5)), next: place.moving ? next : next + 1, stop: keyOf(pattern.stops[next]),
      when: row[2] + (place.moving ? row[3 + 2 * next] : row[4 + 2 * next]), last: next === pattern.stops.length - 1,
    };
  }
}

/**
 * Where to draw a train that was drawn at `before` { s, time } when the newest estimate puts it at `s`.
 * It never slides back: it waits until the estimate has caught up, unless that was far wrong.
 */
export function smooth(before, s, time) {
  if (!before || time < before.time || time - before.time > 5 || before.s - s > FAR) return s;
  return s <= before.s ? before.s : Math.min(s, before.s + (time - before.time) * Math.max(FASTEST, (s - before.s) / 8));
}

/** A train placed by the waiting times. Each answer brings new ones, and the train on the map stays the same. */
class LiveTrain extends Train {
  constructor(...all) { super(...all); this.live = true; this.shown = null; }
  update(row, pattern) {
    Object.assign(this, { row, pattern });
    this.info = { ...this.info, dest: pattern.dest };
  }
  at(time) {
    const p = super.at(time);
    if (!p) return null;
    const s = smooth(this.shown, p.s, time);
    this.shown = { s, time };
    return s === p.s ? p : { ...p, s, ...pointAt(p.shape, s) };
  }
}

/** The stops a train has still to reach, from the place `next` in its list on, as [stop, timetabled arrival]. */
export const stopsLeft = ({ stops }, row, next) => stops.slice(next).map((stop, i) => [stop, row[2] + row[3 + 2 * (next + i)]]);

const NONE = new Set();

export class Metro {
  /** @param kind 'metro', 'train', 'fertagus', 'ferry' or 'tram'; base address of the city's data; now: the server's clock; changed: called when lines or trains were loaded */
  constructor({ kind, base, now, changed }) {
    this.api = new Api(false, `${base}/${kind}`);
    this.keyOf = (id) => `${kind}:${id}`;
    this.waits = WAITS[kind];
    Object.assign(this, { kind, now, changed, lines: new Map(), stops: new Map(), colours: new Map(), slots: new Map(), paths: [], latest: null });
    this.state = 'loading'; // then 'ok', 'ended' (its last day has passed) or 'down'
  }

  async run() {
    if (this.kind === 'metro') this.renew();
    for (;;) {
      const wait = await this.look().catch((e) => {
        console.warn(`${this.kind}: ${e.message}`);
        if (!this.slots.size) this.state = 'down';
        this.changed(this, false);
        return 20;
      });
      await new Promise((r) => setTimeout(r, wait * 1000));
      if (document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
    }
  }

  /** For ever: asks where the trains are now, if the server says that it knows. */
  async renew() {
    for (;;) {
      if (this.asks && this.api.version) await this.#ask().catch((e) => console.warn(`${this.kind}: ${e.message}`));
      if (this.latest && !this.liveLines.size) this.latest = null;
      if (this.asks) this.changed(this, false);
      await new Promise((r) => setTimeout(r, (this.asks ? RENEW : 2) * 1000));
      if (document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
    }
  }
  async #ask() {
    const data = await this.api.get('/now', true);
    if (data.version !== this.api.version || !data.lines.length) { this.latest = null; return; }
    await this.api.needShapes(data.patterns.map((p) => p.shape));
    const trains = new Map(data.trains.map((row) => {
      const id = this.keyOf(row[0]);
      const pattern = data.patterns[row[1]];
      const known = this.latest?.trains.get(id);
      if (known?.pattern.shape !== pattern.shape) return [id, new LiveTrain(this, row, pattern)];
      known.update(row, pattern);
      return [id, known];
    }));
    this.latest = { t: data.t, lines: new Set(data.lines.map(this.keyOf)), trains };
  }
  /** The lines whose trains are placed by the waiting times and not by the timetable. */
  get liveLines() { return this.latest && this.now() - this.latest.t < OLD ? this.latest.lines : NONE; }
  /** True for a train that no longer stands for anything, because its line has gone over to the other source. */
  outdated(id, train) { return train.live ? this.latest?.trains.get(id) !== train || !this.liveLines.has(train.line) : this.liveLines.has(train.line); }

  /** Loads the trains of this quarter of an hour, and of the next one when it is near. @returns seconds until the next look */
  async look() {
    const slot = Math.floor(this.now() / SLOT);
    for (const known of this.slots.keys()) if (known < slot) this.slots.delete(known);
    const near = (slot + 1) * SLOT - this.now() < 90;
    for (const wanted of near ? [slot, slot + 1] : [slot]) {
      if (this.slots.has(wanted)) continue;
      const data = await this.api.get(`/trains/${wanted}`, true);
      if (!data.version) { this.state = data.failed ? 'down' : 'loading'; this.changed(this, false); return data.failed ? 60 : 4; }
      const fresh = data.version !== this.api.version;
      if (fresh) await this.load(data.version);
      await this.api.needShapes(data.patterns.map((p) => p.shape));
      this.slots.set(wanted, data.trains.map((row) => new Train(this, row, data.patterns[row[1]])));
      this.asks = data.now === true;
      this.state = data.inForce ? 'ok' : 'ended';
      this.changed(this, fresh);
    }
    return 15;
  }

  async load(version) {
    const { keyOf } = this;
    const net = await this.api.loadNetwork(version);
    this.slots.clear();
    this.lines = new Map(net.lines.map(([id, name]) => [keyOf(id), name]));
    this.colours = new Map(net.lines.map(([id, , colour]) => [keyOf(id), `#${/^[\da-f]{6}$/i.test(colour) ? colour : '777777'}`]));
    this.stops = new Map(net.stops.map(([id, name, lat, lon, at]) => [keyOf(id), { id: keyOf(id), name, lat, lon, lines: at.map((i) => keyOf(net.lines[i][0])) }]));
    const infos = await Promise.all(net.lines.map(([id]) => this.api.line(id)));
    if (this.kind !== 'metro') {
      const rail = this.waits === RAIL;
      this.paths = infos.map(({ shapes }, i) => {
        let all = shapes.map((id) => this.api.shapes.get(id)).filter(Boolean);
        // Railway lines share long stretches. Drawn from north to south, all of them, they do not swap sides.
        if (rail) all = all.sort((a, b) => b.length - a.length).map(({ points }) => ({ points: points[0][0] < points.at(-1)[0] ? [...points].reverse() : points }));
        return { line: keyOf(net.lines[i][0]), type: 'MultiLineString', coordinates: once(all, this.kind === 'tram' ? 2 : 30, !rail) };
      });
      return;
    }
    // One path per line, all drawn outwards from the centre, so that lines side by side do not swap sides.
    this.paths = infos.map(({ shapes, stops }, i) => {
      const all = shapes.map((id) => this.api.shapes.get(id)).filter(Boolean);
      if (!all.length) return null;
      const { points } = all.reduce((a, b) => (b.length > a.length ? b : a));
      // The published path of a line may go on beyond the last station it serves (line F in Porto).
      const served = stops.map((id) => {
        const { lat, lon } = this.stops.get(keyOf(id));
        const away = (p) => (p[0] - lat) ** 2 + ((p[1] - lon) * 0.77) ** 2;
        return points.reduce((best, p, at) => (away(p) < away(points[best]) ? at : best), 0);
      });
      const coordinates = points.slice(Math.min(...served), Math.max(...served) + 1).map(([lat, lon]) => [lon, lat]);
      if (coordinates[0][0] < coordinates[coordinates.length - 1][0]) coordinates.reverse();
      return { line: keyOf(net.lines[i][0]), type: 'LineString', coordinates };
    }).filter(Boolean);
  }

  /** Trains running now, as [id, train]. */
  * trains() {
    const time = this.now();
    const slot = this.slots.get(Math.floor(time / SLOT)) ?? [];
    const { liveLines } = this;
    for (const [id, t] of liveLines.size ? this.latest.trains : []) if (liveLines.has(t.line) && placeOf(t.pattern, t.row, time, this.waits)) yield [id, t];
    for (const t of slot) if (!liveLines.has(t.line) && placeOf(t.pattern, t.row, time, this.waits)) yield [this.keyOf(t.row[0]), t];
  }
}

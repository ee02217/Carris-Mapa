// The metro of the city, the ferries of Lisbon and the trams of Porto. No operator says where its trains or
// boats are, so they are drawn where the timetable puts them, and never called live. Lines,
// stations and trains carry the prefix "metro:", "ferry:" or "tram:" in the page, because buses may
// use the same numbers. A boat or a tram is a train here, and its terminal or stop a station.
import { pointAt, toMetres } from '../core/shape.js';
import { Api } from './sources.js';

const SLOT = 900; // seconds, as in server/index.js
// Seconds at the first and last station (the server allows for 60 at most), and at others
// where the timetable gives one time only.
const WAITS = { metro: { end: 30, stop: 20 }, ferry: { end: 60, stop: 60 }, tram: { end: 60, stop: 15 } };

const KIND = /^(metro|ferry|tram):/;
/** 'metro', 'ferry' or 'tram' for what is known by timetable only, null for the rest. */
export const timetabled = (key) => KIND.exec(key)?.[1] ?? null;
export const isMetro = (key) => timetabled(key) === 'metro';
export const bare = (key) => String(key).replace(KIND, '');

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
 * `within`: metres between two strokes that count as one. Trams bend in short steps, so theirs must be small. */
export function once(shapes, within = 30) {
  const seen = []; // drawn already, in metres
  const drawn = ([x, y]) => seen.some(([[ax, ay], [bx, by]]) => {
    const [dx, dy] = [bx - ax, by - ay];
    const f = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - ax - dx * f, y - ay - dy * f) < within; // the same way may be published with other points
  });
  const out = [];
  for (const { points } of shapes) {
    let stroke = null;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [toMetres(...points[i - 1]), toMetres(...points[i])];
      if ([0, 0.25, 0.5, 0.75, 1].every((u) => drawn([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]))) { stroke = null; continue; }
      seen.push([a, b]);
      if (!stroke) out.push(stroke = [[points[i - 1][1], points[i - 1][0]]]);
      stroke.push([points[i][1], points[i][0]]);
    }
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

/** The stops a train has still to reach, from the place `next` in its list on, as [stop, timetabled arrival]. */
export const stopsLeft = ({ stops }, row, next) => stops.slice(next).map((stop, i) => [stop, row[2] + row[3 + 2 * (next + i)]]);

export class Metro {
  /** @param kind 'metro', 'ferry' or 'tram'; base address of the city's data; now: the server's clock; changed: called when lines or trains were loaded */
  constructor({ kind, base, now, changed }) {
    this.api = new Api(false, `${base}/${kind}`);
    this.keyOf = (id) => `${kind}:${id}`;
    this.waits = WAITS[kind];
    Object.assign(this, { kind, now, changed, lines: new Map(), stops: new Map(), colours: new Map(), slots: new Map(), paths: [] });
    this.state = 'loading'; // then 'ok', 'ended' (its last day has passed) or 'down'
  }

  async run() {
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
    if (this.kind !== 'metro') { this.paths = infos.map(({ shapes }, i) => ({ line: keyOf(net.lines[i][0]), type: 'MultiLineString', coordinates: once(shapes.map((id) => this.api.shapes.get(id)).filter(Boolean), this.kind === 'tram' ? 2 : 30) })); return; }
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
    for (const t of slot) if (placeOf(t.pattern, t.row, time, this.waits)) yield [this.keyOf(t.row[0]), t];
  }
}

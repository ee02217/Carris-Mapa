// Demo mode: made-up vehicles on the real network. They are written as the same
// kind of feed Carris sends, with the same habits, and go through the same code.
import { readFile } from 'node:fs/promises';
import { buildShape, pointAt, toLatLon, unpackPoints } from '../core/shape.js';

const EVERY = 40; // seconds between positions, as measured
const LATE = 45; // seconds old on arrival, as measured

export class DemoFeed {
  constructor({ vehicles = 400, random = Math.random } = {}) {
    this.count = vehicles;
    this.random = random;
    this.timetable = null;
  }

  setUp(timetable, now) {
    this.timetable = timetable;
    this.lines = [...timetable.lines.values()]
      .map(({ patterns }) => patterns.filter((p) => p.at && p.stops.length > 3 && this.duration(p.runs[0]) > 300))
      .filter((patterns) => patterns.length);
    const total = this.lines.reduce((n, l) => n + l.reduce((m, p) => m + p.runs.length, 0), 0);
    this.vehicles = [];
    for (const patterns of this.lines) {
      const trips = patterns.reduce((m, p) => m + p.runs.length, 0);
      const share = Math.max(2, Math.round((this.count * trips) / total));
      for (let i = 0; i < share; i++) {
        const n = this.vehicles.length;
        const v = { id: `D${n + 1}`, patterns, phase: this.random() * EVERY, detour: n % 40 === 7, t: now - 400 };
        this.newTrip(v);
        v.clock = this.random() * this.duration(v.run);
        this.vehicles.push(v);
      }
    }
  }
  duration(run) {
    const { times } = this.timetable;
    return times[run.first + run.pattern.stops.length - 1] - times[run.first];
  }
  newTrip(v) {
    const from = v.run?.pattern.dest;
    const common = v.patterns.filter((p) => p.runs.length * 5 >= Math.max(...v.patterns.map((q) => q.runs.length)));
    const back = common.filter((p) => p !== v.run?.pattern);
    const choice = from && back.length ? back : common;
    const pattern = choice[Math.floor(this.random() * choice.length)];
    v.run = pattern.runs[Math.floor(this.random() * pattern.runs.length)];
    v.clock = 0;
    // Most run about on time, some clearly late.
    v.late = this.random() < 0.15 ? 360 + this.random() * 600 : -60 + this.random() * 240;
  }

  /** The feed as it would look at `now`. */
  at(now) {
    const { times, shapes } = this.timetable;
    const seen = [];
    for (const v of this.vehicles) {
      const t = Math.floor((now - LATE - v.phase) / EVERY) * EVERY + v.phase;
      if (t > v.t) {
        const driven = (t - v.t) * (0.6 + this.random() * 0.8);
        v.clock += driven;
        v.late += t - v.t - driven;
        v.t = t;
        if (v.clock > this.duration(v.run) + 60) this.newTrip(v);
      }
      const { pattern, first } = v.run;
      const { at, stops } = pattern;
      const clock = times[first] + v.clock;
      let i = 0;
      while (i + 2 < stops.length && times[first + i + 1] <= clock) i++;
      const span = times[first + i + 1] - times[first + i];
      const s = at[i] + (at[i + 1] - at[i]) * Math.min(1, span > 0 ? (clock - times[first + i]) / span : 1);
      const p = pointAt(shapes.get(pattern.shape).geometry, s);
      const off = v.detour && Math.floor(t / 240) % 2 ? 160 : 0; // now and then a block away from its route
      const side = ((p.heading + 90) * Math.PI) / 180;
      const noise = () => (this.random() - 0.5) * 10;
      v.noise = v.noiseAt === t ? v.noise : [noise(), noise()];
      v.noiseAt = t;
      const [latitude, longitude] = toLatLon(p.x + Math.sin(side) * off + v.noise[0], p.y + Math.cos(side) * off + v.noise[1]);
      const [routeId, directionId] = pattern.key.split('|');
      seen.push({
        entityId: v.id, trip: { tripId: v.run.id, routeId, directionId: Number(directionId) },
        position: { latitude, longitude }, timestamp: Math.round(t), stopId: stops[i], vehicle: { id: v.id },
        demoLate: Math.round(v.late), // not something Carris sends
      });
    }
    return { vehicles: seen };
  }

  /** A source for LivePoller. Fills in the last few minutes the first time. */
  source(state) {
    return (timetable) => {
      const now = Date.now() / 1000;
      if (this.timetable !== timetable) {
        this.setUp(timetable, now);
        for (let t = now - 340; t < now; t += 20) state.ingest(this.at(t), timetable, t);
      }
      return this.at(now);
    };
  }
}

// A small copy of three lines, so the demo also works when Carris cannot be reached at all.
export function packTimetable(tt, wanted, owner = 'Carris') {
  const shapes = {};
  const stops = {};
  const patterns = [];
  for (const line of wanted) {
    for (const p of tt.lines.get(line).patterns) {
      if (!p.at || p.runs.length < 50) continue;
      shapes[p.shape] = tt.shapes.get(p.shape).packed;
      for (const id of p.stops) { const { name, lat, lon } = tt.stops.get(id); stops[id] = [name, lat, lon]; }
      const run = p.runs[Math.floor(p.runs.length / 2)];
      patterns.push({
        line, name: tt.lines.get(line).name, key: p.key, shape: p.shape, stops: p.stops, at: p.at.map(Math.round), dest: p.dest,
        times: [...tt.times.subarray(run.first, run.first + p.stops.length)],
      });
    }
  }
  return { source: `${owner} GTFS, version ${tt.version}`, shapes, stops, patterns };
}

export async function readBundled(path) {
  const data = JSON.parse(await readFile(path, 'utf8'));
  const tt = {
    version: 'demo', lines: new Map(), routes: new Map(), trips: new Map(), byDirection: new Map(), services: new Map(),
    times: Int32Array.from(data.patterns.flatMap((p) => p.times)),
    shapes: new Map(Object.entries(data.shapes).map(([id, packed]) => [id, { packed, geometry: buildShape(unpackPoints(packed)) }])),
    stops: new Map(Object.entries(data.stops).map(([id, [name, lat, lon]]) => [id, { id, name, lat, lon, lines: new Map() }])),
  };
  let first = 0;
  for (const { times, name, ...p } of data.patterns) {
    const pattern = { ...p, runs: [] };
    const trip = { id: `demo-${p.key}`, pattern, first, service: null };
    first += times.length;
    pattern.runs.push(trip);
    tt.trips.set(trip.id, trip);
    tt.routes.set(p.key.split('|')[0], p.line);
    if (!tt.lines.has(p.line)) tt.lines.set(p.line, { name, patterns: [] });
    tt.lines.get(p.line).patterns.push(pattern);
    if (!tt.byDirection.has(p.key)) tt.byDirection.set(p.key, []);
    tt.byDirection.get(p.key).push(pattern);
    p.stops.forEach((id, i) => {
      const { lines } = tt.stops.get(id);
      if (!lines.has(p.line)) lines.set(p.line, new Set());
      if (i < p.stops.length - 1) lines.get(p.line).add(p.dest);
    });
  }
  return tt;
}

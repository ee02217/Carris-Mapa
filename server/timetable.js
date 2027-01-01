// Downloads a timetable once a day and keeps the small part we need.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { gtfsSeconds, openGtfs } from '../core/gtfs-static.js';
import { buildShape, packPoints, simplify, stopPositions, unpackPoints } from '../core/shape.js';
import { dayLike, runsOn, serviceDays } from './schedule.js';
import { alongTracks, fromBerths } from './tracks.js';
import { endsOf, withSkipped } from './trains.js';

const DAY = 24 * 3600 * 1000;
const SOONER = 6 * 3600 * 1000; // between looks for a new timetable once the old one is over

/** A string of its own. A cut-out one would keep the whole piece of the file it came from in memory. */
const copied = (text) => Buffer.from(text).toString();

/** Lets the server answer pages in between, when it has been busy for a while. */
function pauses(busy = 30) {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < busy) return;
    await new Promise((r) => setImmediate(r));
    since = performance.now();
  };
}

const NOT_IN_V1 = new Set(['51E', '52E', '53E', '54E', '55E']); // funiculars and the lift

/** An array of whole numbers that grows, without the cost of a normal array. */
class Ints {
  constructor() { this.a = new Int32Array(1 << 20); this.n = 0; }
  push(v) {
    if (this.n === this.a.length) { const a = new Int32Array(this.n * 2); a.set(this.a); this.a = a; }
    this.a[this.n++] = v;
  }
}

/**
 * The parts of the timetable the app needs:
 * `name` may tidy the names of stops and lines. `metro` is for the metros and ferries, with
 * the tracks of the metros or the berths of the ferries: platforms become one station, and times of departure are kept as well (`leaves`).
 * CP's trains also have `metro.lineOf`, as its file does not say which line a train is on, see server/trains.js.
 * `days` is for a timetable too large to hold: only what runs on so many days, from yesterday on, is read. `tolerance`: metres by which paths may be made simpler.
 * `keepAfterEnd`: go on with this timetable when it is over and there is no new one, see dayLike in server/schedule.js.
 *   lines     line number -> { name, patterns }
 *   patterns  one per distinct path and list of stops: { line, key, shape, stops, at, dest, runs }
 *   trips     trip_id -> { id, pattern, first, service }; its times are times[first .. first + number of stops]
 *   stops     stop_id -> { name, lat, lon, lines: Map(line -> Set of destinations) }
 *   shapes    shape_id -> { packed, geometry }
 */
export async function readTimetable(path, { name = (n) => n, metro = null, days = null, tolerance = 1, keepAfterEnd = false, now = Date.now() / 1000 } = {}) {
  const gtfs = await openGtfs(path);
  const pause = pauses();
  try {
    const all = async (name) => { const out = []; for await (const r of gtfs.rows(name)) out.push(r); return out; };
    // The metros do not give every timetable its own version, so take a fingerprint of the file.
    const published = metro ? await fingerprint(path) : (await all('feed_info.txt'))[0]?.feed_version || 'unversioned';
    const window = days && Array.from({ length: days }, (_, i) => serviceDays(now + (i - 1) * 86400)[0].date);
    const version = days ? `${published}-${window[1]}` : published; // another day has other trips, so it is another timetable

    const allStops = [];
    const written = new Map(); // stop_id -> its name as it was written
    const stopIndex = new Map();
    const platforms = [];
    for await (const r of gtfs.rows('stops.txt')) {
      stopIndex.set(r.stop_id, allStops.length);
      if (metro?.lineOf) written.set(r.stop_id, r.stop_name);
      allStops.push({ id: r.stop_id, name: name(r.stop_name), lat: +r.stop_lat, lon: +r.stop_lon, lines: new Map() });
      if (metro && r.parent_station) platforms.push([r.stop_id, r.parent_station]);
    }
    for (const [platform, station] of platforms) if (stopIndex.has(station)) stopIndex.set(platform, stopIndex.get(station));

    const routes = new Map(); // route_id -> line number
    const lines = new Map();
    for (const r of await all('routes.txt')) {
      if (NOT_IN_V1.has(r.route_short_name)) continue;
      if (metro?.lineOf) { // CP: a line has many routes, and no name or colour
        const found = metro.lineOf(r.route_short_name, ...endsOf(r.route_id).map((id) => written.get(id)));
        if (!found) continue;
        const [line, colour] = found;
        routes.set(r.route_id, line);
        if (!lines.has(line)) lines.set(line, { name: line, id: r.route_id, patterns: [], colour });
        continue;
      }
      routes.set(r.route_id, r.route_short_name);
      const known = lines.get(r.route_short_name);
      // A line has several route variants. The first one, ending in _0, has the usual name.
      if (!known) lines.set(r.route_short_name, { name: name(r.route_long_name), id: r.route_id, patterns: [], ...(metro && { colour: r.route_color }) });
      else if (r.route_id < known.id) Object.assign(known, { name: name(r.route_long_name), id: r.route_id });
    }

    const services = new Map(); // service_id -> { days, from, to, exceptions }
    const service = (id) => {
      if (!services.has(id)) services.set(id, { days: [], from: '', to: '', exceptions: new Map() });
      return services.get(id);
    };
    for await (const r of gtfs.rows('calendar.txt')) {
      const days = [r.sunday, r.monday, r.tuesday, r.wednesday, r.thursday, r.friday, r.saturday].map((d) => d === '1');
      Object.assign(service(r.service_id), { days, from: r.start_date, to: r.end_date });
    }
    for await (const r of gtfs.rows('calendar_dates.txt')) service(r.service_id).exceptions.set(r.date, r.exception_type === '1');

    const inWindow = new Map();
    const runs = (id) => {
      if (!inWindow.has(id)) inWindow.set(id, window.some((date) => runsOn(services.get(id), date)));
      return inWindow.get(id);
    };
    const raw = [];
    const tripIndex = new Map();
    for await (const r of gtfs.rows('trips.txt')) {
      if (!routes.has(r.route_id) || (window && !runs(r.service_id))) continue;
      const id = days ? copied(r.trip_id) : r.trip_id;
      tripIndex.set(id, raw.length);
      raw.push({ id, route: r.route_id, direction: r.direction_id, service: r.service_id, sign: r.trip_headsign?.trim() ?? '', shape: r.shape_id });
    }

    const rows = new Map();
    const used = new Set(raw.map((t) => t.shape));
    for await (const p of gtfs.rows('shapes.txt')) {
      if (!used.has(p.shape_id)) continue;
      let list = rows.get(p.shape_id);
      if (!list) rows.set(p.shape_id, (list = []));
      list.push([+p.shape_pt_sequence, +p.shape_pt_lat, +p.shape_pt_lon]);
    }
    const shapes = new Map();
    const same = new Map();
    const sameAs = new Map();
    for (const [id, list] of rows) {
      await pause();
      let points = list.sort((a, b) => a[0] - b[0]).map((p) => [p[1], p[2]]);
      if (metro) points = metro.berths ? fromBerths(points, allStops, metro.berths) : alongTracks(points, allStops, metro.tracks);
      // The page rebuilds the geometry from the packed points, so measure on exactly those.
      const packed = packPoints(simplify(points, tolerance));
      // The same path may be published again for every period, under another name.
      const key = days && packed.join();
      if (days && same.has(key)) { sameAs.set(id, same.get(key)); continue; }
      try { shapes.set(id, { packed, geometry: buildShape(unpackPoints(packed)) }); if (days) same.set(key, id); } catch { /* fewer than two points */ }
    }
    for (const t of raw) t.shape = shapes.has(t.shape) ? t.shape : sameAs.get(t.shape) ?? null;

    // Carris writes stop_times in no useful order, so gather and then sort.
    const tripOf = new Ints();
    const stopOf = new Ints();
    const seqOf = new Ints();
    const timeOf = new Ints();
    const leaveOf = metro && new Ints();
    const size = new Int32Array(raw.length + 1);
    // Of a large timetable most lines are of trips left out: look only at the last column, the trip.
    const keep = days && ((line, head) => head[head.length - 1] !== 'trip_id' || tripIndex.has(line.slice(line.lastIndexOf(',') + 1)));
    for await (const r of gtfs.rows('stop_times.txt', keep)) {
      const trip = tripIndex.get(r.trip_id);
      const stop = stopIndex.get(r.stop_id);
      if (trip === undefined || stop === undefined) continue;
      tripOf.push(trip);
      stopOf.push(stop);
      seqOf.push(+r.stop_sequence);
      timeOf.push(gtfsSeconds(r.arrival_time || r.departure_time) ?? -1);
      leaveOf?.push(gtfsSeconds(r.departure_time || r.arrival_time) ?? -1);
      size[trip]++;
    }
    const n = tripOf.n;
    const first = new Int32Array(raw.length + 1);
    for (let i = 0; i < raw.length; i++) first[i + 1] = first[i] + size[i];
    const order = new Int32Array(n);
    const next = first.slice();
    for (let k = 0; k < n; k++) order[next[tripOf.a[k]]++] = k;

    // CP publishes no paths: follow the tracks from station to station, also past those where a train does not stop.
    const ordered = (i) => order.subarray(first[i], first[i + 1]).sort((a, b) => seqOf.a[a] - seqOf.a[b]);
    const passing = metro?.lineOf && withSkipped([...new Set(raw.map((_, i) => [...ordered(i)].map((k) => stopOf.a[k]).join()))].map((l) => l.split(',').map(Number)));
    const railway = (stops) => {
      const list = passing(stops).map((s) => allStops[s]);
      const id = list.map((s) => s.id).join('|');
      if (!same.has(id)) {
        same.set(id, `p${same.size}`);
        const packed = packPoints(simplify(alongTracks(list.map((s) => [s.lat, s.lon]), list, metro.tracks, 1), tolerance));
        shapes.set(same.get(id), { packed, geometry: buildShape(unpackPoints(packed)) });
      }
      return same.get(id);
    };

    const times = new Int32Array(n);
    const leaves = metro && new Int32Array(n);
    const patterns = new Map();
    const trips = new Map();
    for (let i = 0; i < raw.length; i++) {
      if (i % 50 === 0) await pause();
      const own = ordered(i);
      // A trip that starts at 00:xx to 03:xx belongs to the end of its service day.
      const start = own.length ? timeOf.a[own[0]] : -1;
      // CP writes it under the day on the calendar.
      let shift = start >= 0 && start < 4 * 3600 && !metro?.lineOf ? 86400 : 0;
      let before = -1;
      const stops = [];
      own.forEach((k, j) => {
        stops.push(stopOf.a[k]);
        let t = timeOf.a[k];
        if (t >= 0) {
          if (t + shift < before - 12 * 3600) shift += 86400; // written as 00:xx after midnight
          t += shift;
          before = t;
        }
        times[first[i] + j] = t;
        if (leaves) leaves[first[i] + j] = t + Math.max(0, leaveOf.a[k] - timeOf.a[k]);
      });
      const { route, direction, sign } = raw[i];
      const shape = passing && stops.length > 1 ? railway(stops) : raw[i].shape;
      const key = `${route}|${direction}|${shape}|${sign}|${stops.join()}`;
      let pattern = patterns.get(key);
      if (!pattern) {
        const list = stops.map((s) => allStops[s]);
        const last = list[list.length - 1];
        // The metros name the last station, except on a round trip, which may end where it began.
        pattern = {
          line: routes.get(route), key: `${route}|${direction}`, shape,
          stops: list.map((s) => s.id),
          at: shape ? stopPositions(shapes.get(shape).geometry, list) : null,
          dest: ((!metro || new Set(list).size < list.length) && sign) || (last?.name ?? null), runs: [],
        };
        patterns.set(key, pattern);
        lines.get(pattern.line).patterns.push(pattern);
        // The last stop is where people get off, so it does not "serve" that destination.
        for (const s of list.slice(0, -1)) {
          if (!s.lines.has(pattern.line)) s.lines.set(pattern.line, new Set());
          s.lines.get(pattern.line).add(pattern.dest);
        }
        if (last && !last.lines.has(pattern.line)) last.lines.set(pattern.line, new Set());
      }
      const trip = { id: raw[i].id, pattern, first: first[i], service: raw[i].service };
      pattern.runs.push(trip);
      trips.set(trip.id, trip);
    }

    const byDirection = new Map();
    for (const p of patterns.values()) {
      if (!byDirection.has(p.key)) byDirection.set(p.key, []);
      byDirection.get(p.key).push(p);
    }
    if (!trips.size || !shapes.size || !n) throw new Error('Timetable is missing trips, shapes or stop times');
    return {
      version, keepAfterEnd, lines, routes, services, trips, times, leaves, shapes, byDirection,
      stops: new Map(allStops.filter((s) => s.lines.size).map((s) => [s.id, s])),
    };
  } finally { gtfs.close(); }
}

/**
 * The paths an unknown trip may be on, usual ones first, when its route and direction
 * have several. The start of an STCP trip ID, such as 205_1_1, names the variant.
 */
export function possiblePatterns(timetable, trip) {
  if (timetable.trips.has(trip.tripId)) return [];
  const same = (timetable.byDirection.get(`${trip.routeId}|${trip.directionId}`) ?? []).filter((p) => p.shape);
  const variant = /^[^|]+\|/.exec(trip.tripId ?? '')?.[0];
  const own = variant ? same.filter((p) => p.runs.some((r) => r.id.startsWith(variant))) : [];
  const byShape = new Map(); // of the patterns on one path, the usual one
  for (const p of own.length ? own : same) if (!(byShape.get(p.shape)?.runs.length >= p.runs.length)) byShape.set(p.shape, p);
  return [...byShape.values()].sort((a, b) => b.runs.length - a.runs.length);
}

/**
 * What we know about a live trip. An unknown trip ID falls back to its route and
 * direction, but only for the facts on which every trip of that pair agrees.
 */
export function patternFor(timetable, trip) {
  const known = timetable.trips.get(trip.tripId);
  if (known) return { pattern: known.pattern, first: known.first };
  const same = timetable.byDirection.get(`${trip.routeId}|${trip.directionId}`);
  if (!same) return null;
  if (same.length === 1) return { pattern: same[0], first: null };
  const agreed = (field) => (same.every((p) => p[field] === same[0][field]) ? same[0][field] : null);
  const usual = same.reduce((a, b) => (b.runs.length > a.runs.length ? b : a));
  const shape = agreed('shape');
  const dest = agreed('dest');
  return { pattern: dest && shape ? { ...usual, shape, dest } : { ...usual, shape, dest, stops: [], at: null }, first: null };
}

async function fingerprint(path) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex').slice(0, 12);
}

export class TimetableStore {
  /** @param download gets the timetable: (timeout) => Response */
  constructor(dir, download, { log = console, ...reading } = {}) {
    this.reading = reading; // see readTimetable
    this.dir = dir;
    this.download = download;
    this.log = log;
    this.current = null;
    this.read = 0; // when, in milliseconds
    this.error = null;
    this.busy = null;
  }

  refresh() {
    this.busy ??= this.#refresh().finally(() => { this.busy = null; });
    return this.busy;
  }

  async #refresh() {
    const file = join(this.dir, 'gtfs.zip');
    const age = await stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity);
    const today = serviceDays(Date.now() / 1000)[0].date;
    const due = age >= (this.current && dayLike(this.current, today) !== today ? SOONER : DAY);
    if (!due && this.current) return;
    if (due) {
      const part = `${file}.part`;
      try {
        await mkdir(this.dir, { recursive: true });
        const res = await this.download(600_000);
        await pipeline(res.body, createWriteStream(part));
        const next = await readTimetable(part, this.reading); // only replace a good file with a good file
        await rename(part, file);
        this.current = next;
        this.read = Date.now();
        this.error = null;
        this.log.info(`Timetable ${next.version}: ${next.trips.size} trips, ${next.stops.size} stops`);
        return;
      } catch (e) {
        await rm(part, { force: true });
        this.error = `Timetable download failed: ${e.cause?.message ?? e.message}`;
        this.log.error(this.error);
        // Keep what we have; retried hourly. One that holds a few days only is read again once these run out.
        if (age === Infinity || (this.current && !(this.reading.days && Date.now() - this.read > DAY))) return;
      }
    }
    this.current = await readTimetable(file, this.reading);
    this.read = Date.now();
    this.log.info(`Timetable ${this.current.version} read from disk`);
  }
}

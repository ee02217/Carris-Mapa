// Downloads the Carris timetable once a day and keeps the small part we need.
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { openGtfs } from '../core/gtfs-static.js';
import { buildShape } from '../core/shape.js';

const URL_ = 'https://gateway.carris.pt/gateway/gtfs/api/v2.11/GTFS';
const DAY = 24 * 3600 * 1000;

export async function readTimetable(path) {
  const gtfs = await openGtfs(path);
  try {
    let version = '';
    for await (const r of gtfs.rows('feed_info.txt')) version = r.feed_version;
    const lines = new Map(); // route_id -> line number shown to the public
    for await (const r of gtfs.rows('routes.txt')) lines.set(r.route_id, r.route_short_name);

    const trips = new Map(); // trip_id -> { shape, headsign }
    const byDirection = new Map(); // route_id|direction_id -> { shape, headsign }, null when it varies
    for await (const t of gtfs.rows('trips.txt')) {
      const trip = { shape: t.shape_id || null, headsign: t.trip_headsign };
      trips.set(t.trip_id, trip);
      const key = `${t.route_id}|${t.direction_id}`;
      const same = byDirection.get(key);
      if (same === undefined) byDirection.set(key, trip);
      else if (same && same.shape !== trip.shape) byDirection.set(key, null);
    }

    const rows = new Map();
    for await (const p of gtfs.rows('shapes.txt')) {
      if (!rows.has(p.shape_id)) rows.set(p.shape_id, []);
      rows.get(p.shape_id).push([+p.shape_pt_sequence, +p.shape_pt_lat, +p.shape_pt_lon]);
    }
    const shapes = new Map(); // shape_id -> { points, geometry }
    for (const [id, list] of rows) {
      const points = list.sort((a, b) => a[0] - b[0]).map((p) => [p[1], p[2]]);
      try { shapes.set(id, { points, geometry: buildShape(points) }); } catch { /* fewer than two points */ }
    }
    if (!trips.size || !shapes.size || !lines.size) throw new Error('Timetable is missing routes, trips or shapes');
    return { version: version || 'unversioned', lines, trips, byDirection, shapes };
  } finally { gtfs.close(); }
}

/** The path for a live trip. Unknown trip IDs fall back to route and direction,
 *  but only where the timetable has a single path for that pair. */
export function pathFor(timetable, trip) {
  const known = timetable.trips.get(trip.tripId);
  if (known) return { ...known, exact: true };
  const same = timetable.byDirection.get(`${trip.routeId}|${trip.directionId}`);
  return same ? { ...same, exact: false } : { shape: null, headsign: null, exact: false };
}

export class TimetableStore {
  constructor(dir, log = console) {
    this.dir = dir;
    this.log = log;
    this.current = null;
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
    if (age < DAY && this.current) return;
    if (age >= DAY) {
      const part = `${file}.part`;
      try {
        await mkdir(this.dir, { recursive: true });
        const res = await fetch(URL_, { signal: AbortSignal.timeout(180_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await pipeline(res.body, createWriteStream(part));
        const next = await readTimetable(part); // only replace a good file with a good file
        await rename(part, file);
        this.current = next;
        this.error = null;
        this.log.info(`Timetable ${next.version}: ${next.trips.size} trips, ${next.shapes.size} shapes`);
        return;
      } catch (e) {
        await rm(part, { force: true });
        this.error = `Timetable download failed: ${e.cause?.message ?? e.message}`;
        this.log.error(this.error);
        if (this.current || age === Infinity) return; // keep what we have; retried hourly
      }
    }
    this.current = await readTimetable(file);
    this.log.info(`Timetable ${this.current.version} read from disk`);
  }
}

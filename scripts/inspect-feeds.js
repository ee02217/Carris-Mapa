// Measures the real Carris feeds and writes what it finds. It reports only what
// is on the wire. Usage:
//   node scripts/inspect-feeds.js [--minutes 10] [--every 5] [--out data/inspect]
//   node scripts/inspect-feeds.js --gtfs file.zip --snapshots dir   (offline)
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { decodeVehiclePositions } from '../core/gtfs-rt.js';
import { gtfsSeconds, openGtfs } from '../core/gtfs-static.js';
import { Matcher } from '../core/matcher.js';
import { buildShape, candidates, toMetres } from '../core/shape.js';

const BASE = 'https://gateway.carris.pt/gateway/gtfs/api/v2.11/GTFS';
const PROOF_LINES = ['28E', '15E', '736'];

const { values: arg } = parseArgs({
  options: {
    minutes: { type: 'string', default: '10' },
    every: { type: 'string', default: '5' },
    out: { type: 'string', default: 'data/inspect' },
    gtfs: { type: 'string' },
    snapshots: { type: 'string' },
  },
});

const quantiles = (list) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const q = (p) => +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1);
  return { n: s.length, min: q(0), p10: q(0.1), median: q(0.5), p90: q(0.9), p99: q(0.99), max: q(1) };
};
const count = (map, key) => { map[key] = (map[key] || 0) + 1; };
const share = (n, of) => (of ? `${((100 * n) / of).toFixed(1)}% (${n}/${of})` : 'no data');

async function fetchOk(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000), headers: { 'user-agent': 'lisbon-live-map/0.1' } });
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}

async function readStatic(path) {
  const gtfs = await openGtfs(path);
  const report = { files: gtfs.files };
  const all = async (name) => { const out = []; for await (const r of gtfs.rows(name)) out.push(r); return out; };

  report.agency = await all('agency.txt');
  report.feedInfo = await all('feed_info.txt');
  const routes = new Map((await all('routes.txt')).map((r) => [r.route_id, r]));
  report.routes = routes.size;
  report.routeTypes = {};
  for (const r of routes.values()) count(report.routeTypes, r.route_type);
  report.electricLines = [...routes.values()].filter((r) => /E$/.test(r.route_short_name))
    .map((r) => ({ route_id: r.route_id, short: r.route_short_name, long: r.route_long_name, type: r.route_type }));

  const trips = new Map();
  let tripColumns = null;
  for await (const t of gtfs.rows('trips.txt')) {
    tripColumns ??= Object.keys(t);
    trips.set(t.trip_id, { route: t.route_id, shape: t.shape_id, service: t.service_id, direction: t.direction_id });
  }
  report.trips = trips.size;
  report.tripColumns = tripColumns;
  report.tripsWithShape = share([...trips.values()].filter((t) => t.shape).length, trips.size);

  let from = null;
  let to = null;
  const see = (d) => { if (d) { if (!from || d < from) from = d; if (!to || d > to) to = d; } };
  for await (const r of gtfs.rows('calendar.txt')) { see(r.start_date); see(r.end_date); }
  report.calendar = { from, to };
  from = to = null;
  for await (const r of gtfs.rows('calendar_dates.txt')) see(r.date);
  report.calendarDates = { from, to };

  const points = new Map();
  for await (const p of gtfs.rows('shapes.txt')) {
    if (!points.has(p.shape_id)) points.set(p.shape_id, []);
    points.get(p.shape_id).push([+p.shape_pt_sequence, +p.shape_pt_lat, +p.shape_pt_lon]);
  }
  const shapes = new Map();
  const spacing = [];
  for (const [id, pts] of points) {
    pts.sort((a, b) => a[0] - b[0]);
    try {
      const s = buildShape(pts.map((p) => [p[1], p[2]]));
      shapes.set(id, s);
      for (let i = 1; i < s.cum.length; i++) spacing.push(s.cum[i] - s.cum[i - 1]);
    } catch { count(report, 'unusableShapes'); }
  }
  report.shapes = shapes.size;
  report.shapePointSpacingMetres = quantiles(spacing);

  const stops = new Map();
  for await (const s of gtfs.rows('stops.txt')) stops.set(s.stop_id, { lat: +s.stop_lat, lon: +s.stop_lon, name: s.stop_name });
  report.stops = stops.size;

  // One pass over stop_times. Keep stop lists for the proof lines only.
  const nameOf = (tripId) => routes.get(trips.get(tripId)?.route)?.route_short_name;
  const tripStops = new Map();
  const first = new Map();
  let rows = 0;
  let over24 = 0;
  let backwards = 0;
  let previous = { id: null, t: null };
  for await (const r of gtfs.rows('stop_times.txt')) {
    rows++;
    const t = gtfsSeconds(r.departure_time || r.arrival_time);
    if (t >= 86400) over24++;
    if (previous.id === r.trip_id && t != null && previous.t != null && t < previous.t) backwards++;
    previous = { id: r.trip_id, t };
    const seq = +r.stop_sequence;
    const f = first.get(r.trip_id);
    if (!f || seq < f.seq) first.set(r.trip_id, { seq, t });
    if (PROOF_LINES.includes(nameOf(r.trip_id))) {
      if (!tripStops.has(r.trip_id)) tripStops.set(r.trip_id, []);
      tripStops.get(r.trip_id).push([seq, r.stop_id]);
    }
  }
  report.stopTimes = {
    rows, atOrOver24h: over24, timeGoesBackwardsWithinTrip: backwards,
    tripsStartingBefore04h: [...first.values()].filter((f) => f.t != null && f.t < 4 * 3600).length,
  };

  report.proofLines = {};
  for (const line of PROOF_LINES) {
    const own = [...trips].filter(([id]) => nameOf(id) === line);
    const used = [...new Set(own.map(([, t]) => t.shape))].filter((id) => shapes.has(id));
    report.proofLines[line] = {
      trips: own.length,
      shapes: used.map((id) => {
        const s = shapes.get(id);
        // How much of the route passes within 15 m of another part of itself?
        let shared = 0;
        let n = 0;
        for (let i = 0; i < s.xs.length; i++, n++) {
          if (candidates(s, s.xs[i], s.ys[i], 15).some((c) => Math.abs(c.s - s.cum[i]) > 100)) shared++;
        }
        return { id, km: +(s.length / 1000).toFixed(2), points: n, nearAnotherPass: share(shared, n) };
      }),
    };
  }
  gtfs.close();
  return { report, routes, trips, shapes, stops, tripStops, nameOf };
}

async function collect(dir) {
  await mkdir(dir, { recursive: true });
  const until = Date.now() + arg.minutes * 60_000;
  let n = 0;
  while (Date.now() < until) {
    const started = Date.now();
    try {
      const res = await fetchOk(`${BASE}/realtime/vehiclepositions`);
      const body = new Uint8Array(await res.arrayBuffer());
      if (!n) await writeFile(join(dir, 'headers.json'), JSON.stringify(Object.fromEntries(res.headers), null, 2));
      await writeFile(join(dir, `${Date.now()}.pb`), body);
      n++;
    } catch (e) { console.error(`poll failed: ${e.message}`); }
    await new Promise((r) => setTimeout(r, Math.max(0, arg.every * 1000 - (Date.now() - started))));
  }
  if (!n) throw new Error('No live snapshot could be fetched');
}

async function readLive(dir, gtfs) {
  const files = (await readdir(dir)).filter((f) => /^\d+\.pb$/.test(f)).sort();
  if (!files.length) throw new Error(`No snapshots in ${dir}`);
  const report = { snapshots: files.length };
  const present = {};
  const unknown = {};
  const headerSteps = [];
  const changes = [];
  const vehicleSteps = [];
  const ages = [];
  const offsets = [];
  const speeds = [];
  const stopGap = [];
  const unmatched = new Set();
  const lines = {};
  const seen = new Map();
  const perSnapshot = [];
  let total = 0; let withTrip = 0; let matched = 0; let withShape = 0; let ambiguous = 0; let fixes = 0;
  let lastHash = null; let lastChange = null; let lastHeader = null;

  const walk = (o, path) => {
    for (const [k, v] of Object.entries(o)) {
      const p = path ? `${path}.${k}` : k;
      if (v && typeof v === 'object') walk(v, p);
      else {
        present[p] ??= { present: 0, zeroOrEmpty: 0, examples: new Set() };
        present[p].present++;
        if (v === 0 || v === '') present[p].zeroOrEmpty++;
        if (present[p].examples.size < 4) present[p].examples.add(v);
      }
    }
  };

  for (const file of files) {
    const when = parseInt(file, 10) / 1000;
    const body = new Uint8Array(await readFile(join(dir, file)));
    const feed = decodeVehiclePositions(body);
    for (const [k, n] of Object.entries(feed.unknownFields)) unknown[k] = (unknown[k] || 0) + n;
    const hash = createHash('sha1').update(body).digest('hex');
    if (hash !== lastHash) {
      if (lastChange != null) changes.push(when - lastChange);
      lastChange = when;
      lastHash = hash;
    }
    const ht = feed.header.timestamp;
    if (lastHeader != null && ht !== lastHeader) headerSteps.push(ht - lastHeader);
    lastHeader = ht ?? lastHeader;
    perSnapshot.push(feed.vehicles.length);

    for (const v of feed.vehicles) {
      total++;
      walk(v, '');
      const tripId = v.trip?.tripId;
      const trip = gtfs.trips.get(tripId);
      if (tripId) withTrip++;
      if (trip) matched++; else if (tripId) unmatched.add(tripId);
      if (v.timestamp) ages.push(when - v.timestamp);
      if (!v.timestamp || v.position?.latitude == null) continue;

      const key = v.vehicle?.id ?? v.entityId;
      const old = seen.get(key);
      if (old && v.timestamp <= old.t) continue;
      if (old) vehicleSteps.push(v.timestamp - old.t);
      const shape = trip && gtfs.shapes.get(trip.shape);
      const state = old && old.tripId === tripId ? old : { tripId, matcher: shape ? new Matcher(shape) : null, s: null };
      const at = state.t;
      state.t = v.timestamp;
      seen.set(key, state);
      if (!state.matcher) continue;
      withShape++;
      const [x, y] = toMetres(v.position.latitude, v.position.longitude);
      const near = candidates(shape, x, y, Infinity).reduce((m, c) => Math.min(m, c.offset), Infinity);
      offsets.push(near);
      const fix = state.matcher.push({ lat: v.position.latitude, lon: v.position.longitude, t: v.timestamp });
      fixes++;
      if (fix.ambiguous) ambiguous++;
      if (fix.mode === 'shape') {
        if (state.s != null) speeds.push((fix.s - state.s) / (v.timestamp - at));
        state.s = fix.s;
      } else state.s = null;

      const line = gtfs.nameOf(tripId);
      if (!PROOF_LINES.includes(line)) continue;
      lines[line] ??= { vehicles: new Set(), fixes: 0, detours: 0, ambiguous: 0, offsets: [] };
      const l = lines[line];
      l.vehicles.add(key); l.fixes++; l.offsets.push(near);
      if (fix.mode === 'raw') l.detours++;
      if (fix.ambiguous) l.ambiguous++;
      // Is stop_id behind the vehicle (passed) or ahead of it (next)?
      const stop = gtfs.stops.get(v.stopId);
      if (stop && fix.mode === 'shape' && !fix.ambiguous) {
        const [sx, sy] = toMetres(stop.lat, stop.lon);
        const gaps = candidates(shape, sx, sy, 60).map((c) => c.s - fix.s);
        if (gaps.length) stopGap.push(gaps.reduce((m, g) => (Math.abs(g) < Math.abs(m) ? g : m)));
      }
    }
  }

  report.vehiclesPerSnapshot = quantiles(perSnapshot);
  report.bodyChangesEverySeconds = quantiles(changes);
  report.headerTimestampStepSeconds = quantiles(headerSteps);
  report.vehicleFixIntervalSeconds = quantiles(vehicleSteps);
  report.fixAgeWhenFetchedSeconds = quantiles(ages);
  report.fields = Object.fromEntries(Object.entries(present).map(([k, v]) => [k, {
    present: share(v.present, total), zeroOrEmpty: v.zeroOrEmpty, examples: [...v.examples],
  }]));
  report.unknownFields = unknown;
  report.tripIdPresent = share(withTrip, total);
  report.tripIdInTimetable = share(matched, withTrip);
  report.unmatchedTripExamples = [...unmatched].slice(0, 10);
  report.newFixesWithShape = withShape;
  report.metresFromShape = quantiles(offsets);
  report.ambiguousFixes = share(ambiguous, fixes);
  report.matchedSpeedMetresPerSecond = quantiles(speeds);
  report.stopIdMinusVehicleMetres = {
    ...quantiles(stopGap),
    behindVehicle: share(stopGap.filter((g) => g < -20).length, stopGap.length),
    aheadOfVehicle: share(stopGap.filter((g) => g > 20).length, stopGap.length),
  };
  report.proofLines = Object.fromEntries(Object.entries(lines).map(([k, l]) => [k, {
    vehicles: l.vehicles.size, fixes: l.fixes, detourFixes: l.detours, ambiguous: l.ambiguous, metresFromShape: quantiles(l.offsets),
  }]));
  return report;
}

await mkdir(arg.out, { recursive: true });
const zip = arg.gtfs ?? join(arg.out, 'gtfs.zip');
if (!arg.gtfs) {
  console.error('Fetching the timetable...');
  const res = await fetchOk(BASE);
  await pipeline(res.body, createWriteStream(zip));
}
console.error('Reading the timetable...');
const gtfs = await readStatic(zip);
const dir = arg.snapshots ?? join(arg.out, `live-${Date.now()}`);
if (!arg.snapshots) {
  console.error(`Polling the live feed every ${arg.every} s for ${arg.minutes} min...`);
  await collect(dir);
}
const result = { measuredAt: new Date().toISOString(), timetable: gtfs.report, live: await readLive(dir, gtfs) };
await writeFile(join(arg.out, 'report.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));

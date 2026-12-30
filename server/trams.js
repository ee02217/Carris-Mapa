// The historic trams of Porto. STCP leaves them out of its timetable file and its live data,
// so their times were copied by hand from its website into server/trams/porto.json, which says
// from where and when. To change a time, edit that file. See docs/porto-trams.md.
import { createHash } from 'node:crypto';
import { buildShape, packPoints, simplify, stopPositions, unpackPoints } from '../core/shape.js';
import { alongTracks } from './tracks.js';

const seconds = (clock) => { const [h, m] = clock.split(':').map(Number); return h * 3600 + m * 60; };

/** Every start of a way: "09:00-18:40/20" is each 20 minutes, "18:55" is one. In seconds. */
export function startsOf(list) {
  return list.flatMap((entry) => {
    const [, from, to, every] = /^(\d\d:\d\d)(?:-(\d\d:\d\d)\/(\d+))?$/.exec(entry) ?? [];
    if (!from) throw new Error(`Not a time: ${entry}`);
    if (!to) return [seconds(from)];
    const out = [];
    for (let t = seconds(from); t <= seconds(to); t += every * 60) out.push(t);
    return out;
  }).sort((a, b) => a - b);
}

/** A store like TimetableStore, for a timetable that comes with the app. */
export const tramStore = ({ data, tracks }) => ({ current: tramTimetable(data, tracks), error: null, refresh: async () => {} });

/** The same kind of object that readTimetable makes from a file, see server/timetable.js. */
export function tramTimetable(data, tracks) {
  const everyDay = Array(7).fill(true);
  const stops = new Map(Object.entries(data.stops).map(([id, [name, lat, lon]]) => [id, { id, name, lat, lon, lines: new Map() }]));
  const [lines, services, trips, shapes, byDirection] = [new Map(), new Map(), new Map(), new Map(), new Map()];
  const times = [];
  for (const [line, { name, colour, from, to, not = {}, ways }] of Object.entries(data.lines)) {
    lines.set(line, { name, id: line, colour, patterns: [] });
    services.set(line, { days: everyDay, from, to, exceptions: new Map() });
    // On a day that ends early, the trips that would still be on the way then do not run.
    for (const date of Object.keys(not)) {
      services.get(line).exceptions.set(date, false);
      services.set(`${line}|${date}`, { days: [], from: '', to: '', exceptions: new Map([[date, true]]) });
    }
    ways.forEach(({ dest, starts, stops: own }, w) => {
      const list = own.map(([id]) => stops.get(id));
      const packed = packPoints(simplify(alongTracks(list.map((s) => [s.lat, s.lon]), list, tracks, 1), 1));
      const shape = `${line}-${w}`;
      shapes.set(shape, { packed, geometry: buildShape(unpackPoints(packed)) });
      const pattern = { line, key: `${line}|${w}`, shape, stops: list.map((s) => s.id), at: stopPositions(shapes.get(shape).geometry, list), dest, runs: [] };
      lines.get(line).patterns.push(pattern);
      byDirection.set(pattern.key, [pattern]);
      const add = (id, start, service) => {
        const trip = { id, pattern, first: times.length, service };
        for (const [, minutes] of own) times.push(start + minutes * 60);
        pattern.runs.push(trip);
        trips.set(id, trip);
      };
      for (const start of startsOf(starts)) {
        const id = `${shape}-${start / 60}`;
        add(id, start, line);
        for (const [date, end] of Object.entries(not)) if (start + own[own.length - 1][1] * 60 <= seconds(end)) add(`${id}-${date}`, start, `${line}|${date}`);
      }
      list.forEach((s, i) => {
        if (!s.lines.has(line)) s.lines.set(line, new Set());
        if (i < list.length - 1) s.lines.get(line).add(dest);
      });
    });
  }
  const all = Int32Array.from(times);
  const version = createHash('sha256').update(JSON.stringify([data, tracks])).digest('hex').slice(0, 12);
  return { version, lines, routes: new Map(), services, trips, times: all, leaves: all, shapes, byDirection, stops: new Map([...stops].filter(([, s]) => s.lines.size)) };
}

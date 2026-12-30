// The metro timetables draw a line as straight strokes from station to station.
// The real tracks between them come from OpenStreetMap, gathered beforehand by
// scripts/make-tracks.js. A stretch without tracks, such as a new station, stays straight.
import { toMetres, unpackPoints } from '../core/shape.js';

const far = (a, b) => { const [p, q] = [toMetres(...a), toMetres(...b)]; return Math.hypot(p[0] - q[0], p[1] - q[1]); };
const AT_STATION = 120; // metres

/** The points of a path that are stations: [{ at: index in points, id }]. `reach`: metres a point may be from its station. */
export function stationsAlong(points, stops, reach = AT_STATION) {
  const places = stops.map((s) => ({ id: s.id, p: toMetres(s.lat, s.lon) }));
  const out = [];
  points.forEach(([lat, lon], at) => {
    const [x, y] = toMetres(lat, lon);
    let best = null;
    for (const { id, p } of places) {
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < reach && !(best?.d <= d)) best = { id, d }; // the first, so a station and not its platform
    }
    if (best && out[out.length - 1]?.id !== best.id) out.push({ at, id: best.id });
  });
  return out;
}

/** The same path, with each terminal replaced by its berth on the water. `berths`: stop -> [lat, lon]. */
export const fromBerths = (points, stops, berths) => points.map((p) => {
  const stop = stops.find((s) => far(p, [s.lat, s.lon]) < 30);
  return berths[stop?.id] ?? p;
});

/** The same path, along the tracks where those are known. `tracks`: "from|to" -> packed points. */
export function alongTracks(points, stops, tracks, reach = AT_STATION) {
  const hits = stationsAlong(points, stops, reach);
  if (hits.length < 2) return points;
  const out = points.slice(0, hits[0].at);
  const add = (part) => {
    // Where two lines part at a station, one of them has its own track a little to the side: cross over gently.
    if (out.length && far(out[out.length - 1], part[0]) > 5) {
      const from = out[out.length - 1];
      const to = part[0];
      while (out.length > 1 && far(out[out.length - 1], from) < 60) out.pop();
      while (part.length > 1 && far(part[0], to) < 60) part.shift();
    }
    out.push(...part);
  };
  for (let i = 0; i + 1 < hits.length; i++) {
    const [a, b] = [hits[i], hits[i + 1]];
    const there = tracks[`${a.id}|${b.id}`];
    const back = tracks[`${b.id}|${a.id}`];
    if (there) add(unpackPoints(there));
    else if (back) add(unpackPoints(back).reverse());
    else out.push(...points.slice(a.at, b.at + 1));
  }
  return [...out, ...points.slice(hits[hits.length - 1].at + 1)];
}

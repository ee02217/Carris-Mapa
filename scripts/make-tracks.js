// Finds the real tracks between metro stations in the OpenStreetMap tiles of the base map,
// and keeps them in server/tracks/. Run it again when a metro opens a new stretch:
//   node scripts/make-tracks.js lisboa path/to/metro-gtfs.zip
//   node scripts/make-tracks.js porto path/to/metro-gtfs.zip
// The trams of Porto have no timetable file. Their stops come from server/trams/porto.json:
//   node scripts/make-tracks.js porto-trams server/trams/porto.json
// The urban trains of CP, whose file is for the whole country:
//   node scripts/make-tracks.js cp-lisboa path/to/cp-gtfs.zip
//   node scripts/make-tracks.js cp-porto path/to/cp-gtfs.zip
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';
import { packPoints, simplify, toLatLon, toMetres } from '../core/shape.js';
import { openGtfs } from '../core/gtfs-static.js';
import { stationsAlong } from '../server/tracks.js';
import { lineOf, withSkipped } from '../server/trains.js';

const KINDS = { lisboa: ['subway'], porto: ['light_rail', 'subway', 'tram'], 'porto-trams': ['tram'], 'cp-lisboa': ['rail'], 'cp-porto': ['rail'] };
const Z = 14;
const [city, file] = process.argv.slice(2);
if (!KINDS[city] || !file) throw new Error('Usage: node scripts/make-tracks.js lisboa|porto|porto-trams|cp-lisboa|cp-porto gtfs.zip|trams.json');
const trams = city === 'porto-trams';
const cp = city.startsWith('cp-');
const NEAR = trams ? 120 : 750; // three times the metres a station may be from its track

const stops = [];
const routes = []; // the stations of each, in order
if (trams) {
  const data = JSON.parse(await readFile(file, 'utf8'));
  for (const [id, [name, lat, lon]] of Object.entries(data.stops)) stops.push({ id, name, lat, lon });
  for (const { ways } of Object.values(data.lines)) for (const way of ways) routes.push(way.stops.map(([id]) => id));
} else if (cp) {
  const gtfs = await openGtfs(file);
  const all = new Map();
  for await (const r of gtfs.rows('stops.txt')) all.set(r.stop_id, { id: r.stop_id, name: r.stop_name, lat: +r.stop_lat, lon: +r.stop_lon });
  const kinds = new Map();
  for await (const r of gtfs.rows('routes.txt')) kinds.set(r.route_id, r.route_short_name);
  const trips = new Map();
  for await (const r of gtfs.rows('trips.txt')) if (kinds.get(r.route_id) === 'U') trips.set(r.trip_id, []);
  for await (const r of gtfs.rows('stop_times.txt')) trips.get(r.trip_id)?.push([+r.stop_sequence, r.stop_id]);
  gtfs.close();
  const lists = [...trips.values()].map((l) => l.sort((a, b) => a[0] - b[0]).map((s) => s[1])).filter((l) => lineOf(city.slice(3), 'U', all.get(l[0]).name, all.get(l.at(-1)).name));
  const distinct = [...new Set(lists.map((l) => l.join('|')))].map((l) => l.split('|'));
  const passing = withSkipped(distinct);
  routes.push(...[...new Set(distinct.map((l) => passing(l).join('|')))].map((l) => l.split('|')));
  for (const id of new Set(routes.flat())) stops.push(all.get(id));
} else {
  const gtfs = await openGtfs(file);
  for await (const r of gtfs.rows('stops.txt')) if (!r.parent_station) stops.push({ id: r.stop_id, name: r.stop_name, lat: +r.stop_lat, lon: +r.stop_lon });
  const shapes = new Map();
  for await (const p of gtfs.rows('shapes.txt')) {
    if (!shapes.has(p.shape_id)) shapes.set(p.shape_id, []);
    shapes.get(p.shape_id).push([+p.shape_pt_sequence, +p.shape_pt_lat, +p.shape_pt_lon]);
  }
  gtfs.close();
  routes.push(...[...shapes.values()].map((l) => stationsAlong(l.sort((a, b) => a[0] - b[0]).map((p) => [p[1], p[2]]), stops).map((h) => h.id)));
}
routes.sort((a, b) => b.length - a.length);

// --- Tracks from the tiles, cut at each tile's edge so that neighbours meet exactly ---
const size = 2 ** Z;
const tileOf = (lat, lon) => [((lon + 180) / 360) * size, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * size];
const place = (x, y) => toMetres((Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI, (x / size) * 360 - 180);
const spots = stops.map((s) => tileOf(s.lat, s.lon));
const range = (k) => [Math.floor(Math.min(...spots.map((s) => s[k]))) - 1, Math.floor(Math.max(...spots.map((s) => s[k]))) + 1];
const [x0, x1] = range(0);
const [y0, y1] = range(1);
const template = (await (await fetch('https://tiles.openfreemap.org/planet')).json()).tiles[0];

const nodes = []; // { x, y, to: [[node, cost, length]] }
const cells = new Map();
/** One node for all points within 1.5 m of each other. */
function node([x, y]) {
  const [i, j] = [Math.floor(x / 1.5), Math.floor(y / 1.5)];
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
    for (const n of cells.get(`${a},${b}`) ?? []) if (Math.hypot(nodes[n].x - x, nodes[n].y - y) < 1.5) return n;
  }
  nodes.push({ x, y, to: [] });
  const key = `${i},${j}`;
  if (!cells.has(key)) cells.set(key, []);
  cells.get(key).push(nodes.length - 1);
  return nodes.length - 1;
}
function join(p, q, factor) {
  const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 25)); // so a station finds a point beside it
  let a = node(p);
  for (let k = 1; k <= steps; k++) {
    const b = node([p[0] + ((q[0] - p[0]) * k) / steps, p[1] + ((q[1] - p[1]) * k) / steps]);
    if (a !== b) {
      const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
      nodes[a].to.push([b, d * factor]);
      nodes[b].to.push([a, d * factor]);
    }
    a = b;
  }
}
/** The part of a stroke inside the tile, or null. */
function cut(a, b) {
  let from = 0;
  let to = 1;
  for (const k of [0, 1]) {
    const d = b[k] - a[k];
    if (d === 0) { if (a[k] < 0 || a[k] > 1) return null; continue; }
    const [near, far] = [(0 - a[k]) / d, (1 - a[k]) / d].sort((m, n) => m - n);
    from = Math.max(from, near);
    to = Math.min(to, far);
  }
  const at = (u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  return from < to ? [at(from), at(to)] : null;
}
const tiles = [];
if (cp) { // long lines through much empty country: only the tiles near them
  const near = new Set();
  const spot = new Map(stops.map((s, i) => [s.id, spots[i]]));
  for (const route of routes) route.slice(1).forEach((id, i) => {
    const [a, b] = [spot.get(route[i]), spot.get(id)];
    const steps = Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) * 2) + 1;
    for (let k = 0; k <= steps; k++) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) near.add(`${Math.floor(a[0] + ((b[0] - a[0]) * k) / steps) + dx},${Math.floor(a[1] + ((b[1] - a[1]) * k) / steps) + dy}`);
  });
  tiles.push(...[...near].map((t) => t.split(',').map(Number)));
} else for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([x, y]);
async function read([x, y]) {
  const url = template.replace('{z}', Z).replace('{x}', x).replace('{y}', y);
  const res = await fetch(url).catch(() => fetch(url));
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const layer = new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer()))).layers.transportation;
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const f = layer.feature(i);
    const { subclass, service } = f.properties;
    if (!KINDS[city].includes(subclass)) continue;
    for (const part of f.loadGeometry()) {
      for (let k = 0; k + 1 < part.length; k++) {
        const piece = cut(...[part[k], part[k + 1]].map((p) => [p.x / layer.extent, p.y / layer.extent]));
        if (piece) join(...piece.map((p) => place(x + p[0], y + p[1])), service ? 3 : 1); // rather not through a siding
      }
    }
  }
}
for (let i = 0; i < tiles.length; i += 12) await Promise.all(tiles.slice(i, i + 12).map(read));
console.info(`${tiles.length} tiles, ${nodes.length} points of track`);

// Lines that cross in separate tunnels look joined here, so a train may not turn sharply.
const edges = []; // { a, b, cost, heading: degrees, or null when too short to tell }
const leaving = nodes.map(() => []);
nodes.forEach((n, a) => {
  for (const [b, cost] of n.to) {
    const [dx, dy] = [nodes[b].x - n.x, nodes[b].y - n.y];
    leaving[a].push(edges.length);
    edges.push({ a, b, cost, heading: Math.hypot(dx, dy) < 4 ? null : (Math.atan2(dy, dx) * 180) / Math.PI });
  }
});
const gentle = (h, k) => h == null || k == null || Math.abs(((h - k + 540) % 360) - 180) < 50;

/** Shortest ways along the tracks from a node, entered with this heading: edge -> { cost, via, heading }. */
function reach(start, entered, limit) {
  const best = new Map();
  const queue = new Map(); // edge -> cost
  const offer = (from, node, cost, via) => {
    for (const e of leaving[node]) {
      const next = cost + edges[e].cost;
      if (!gentle(from, edges[e].heading) || next > limit || next >= (best.get(e)?.cost ?? Infinity)) continue;
      best.set(e, { cost: next, via, heading: edges[e].heading ?? from });
      queue.set(e, next);
    }
  };
  offer(entered, start, 0, null);
  while (queue.size) {
    let e = null;
    let low = Infinity;
    for (const [k, c] of queue) if (c < low) { low = c; e = k; }
    queue.delete(e);
    offer(best.get(e).heading, edges[e].b, low, e);
  }
  return best;
}

// --- One place on the tracks per station of a route, then the way between them ---
const station = new Map(stops.map((s) => [s.id, { ...s, p: toMetres(s.lat, s.lon) }]));
const used = new Map(); // station -> nodes chosen for an earlier route, so routes share them
/** Three for every metre off, or a route would stop short of its station to save on track. */
const away = (id, n) => 3 * Math.hypot(nodes[n].x - station.get(id).p[0], nodes[n].y - station.get(id).p[1]);
function options(id) {
  const own = [];
  nodes.forEach((_, n) => { const d = away(id, n); if (d < NEAR) own.push([n, d]); });
  own.sort((a, b) => a[1] - b[1]);
  const picked = [...(used.get(id) ?? [])].map((n) => [n, away(id, n) - 60]);
  // Nodes nearby on the same track add nothing: keep those that are the nearest of their neighbours.
  for (const [n, d] of own) if (nodes[n].to.length > 2 || nodes[n].to.every(([m]) => away(id, m) >= d)) picked.push([n, d]);
  return picked.slice(0, cp ? 40 : 16); // a railway station may have many tracks side by side
}
/** Every place where the next station can be reached, from each of the places at the one before. */
function onwards(before, last, id) {
  const here = [];
  const [a, b] = [station.get(last), station.get(id)];
  const straight = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]);
  const from = before.map((o) => ({ o, ways: reach(o.n, o.heading, straight * 1.8 + 600) }));
  for (const [n, d] of options(id)) {
    edges.forEach((edge, e) => { // arriving here by each possible track
      if (edge.b !== n) return;
      let best = null;
      for (const { o, ways } of from) { const w = ways.get(e); if (w && o.cost + w.cost < (best?.cost ?? Infinity)) best = { cost: o.cost + w.cost, o, ways, heading: w.heading }; }
      if (!best) return;
      const way = [n];
      for (let k = e; k != null; k = best.ways.get(k).via) way.unshift(edges[k].a);
      here.push({ n, cost: best.cost + d, heading: best.heading, trail: [...best.o.trail, n], ways: [...best.o.ways, [`${last}|${id}`, way]] });
    });
  }
  return here;
}
const tracks = {};
const missing = new Set();
for (const route of routes) {
  if (route.slice(1).every((id, i) => tracks[`${route[i]}|${id}`] || tracks[`${id}|${route[i]}`] || missing.has([route[i], id].sort().join('|')))) continue;
  let before = null; // [{ n, cost, path }]
  route.forEach((id, i) => {
    let here = before ? onwards(before, route[i - 1], id) : options(id).map(([n, d]) => ({ n, cost: d, heading: null, trail: [n], ways: [] }));
    // The trams of Porto have a cab at both ends, and turn back at a stop.
    if (trams && before && !here.length) here = onwards(before.map((o) => ({ ...o, heading: null })), route[i - 1], id);
    // At a large station the points between two of its tracks may be missing: go on from another one.
    if (cp && before && !here.length) {
      const again = onwards(options(route[i - 1]).map(([n, d]) => ({ n, cost: d, heading: null, trail: [n], ways: [] })), route[i - 1], id);
      if (again.length) { settle(before, route.slice(0, i)); here = again; }
    }
    if (before) {
      if (!here.length) { // a gap: finish what there is, and start afresh from here
        missing.add([route[i - 1], id].sort().join('|'));
        settle(before, route.slice(0, i));
        before = options(id).map(([n, d]) => ({ n, cost: d, heading: null, trail: [n], ways: [] }));
        return;
      }
    }
    before = here;
  });
  settle(before, route);
}
function settle(ends, route) {
  if (!ends?.length) return;
  const best = ends.reduce((a, b) => (b.cost < a.cost ? b : a));
  for (const [key, way] of best.ways) {
    if (tracks[key] || tracks[key.split('|').reverse().join('|')]) continue;
    tracks[key] = packPoints(simplify(way.map((n) => toLatLon(nodes[n].x, nodes[n].y)), 1));
  }
  const ids = route.slice(-best.trail.length); // the last part, when it began after a gap
  best.trail.forEach((n, i) => { if (!used.has(ids[i])) used.set(ids[i], new Set()); used.get(ids[i]).add(n); });
}
await mkdir('server/tracks', { recursive: true });
const lines = Object.entries(tracks).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`);
await writeFile(`server/tracks/${city}.json`, `{\n${lines.join(',\n')}\n}\n`);
console.info(`${lines.length} stretches of track${missing.size ? `, none found for ${[...missing].join(' ')}` : ''}`);
for (const [key, packed] of Object.entries(tracks)) {
  const [a, b] = key.split('|').map((id) => station.get(id));
  let len = 0; let lat = 0; let lon = 0; let last = null;
  for (let i = 0; i < packed.length; i += 2) { lat += packed[i]; lon += packed[i + 1]; const p = toMetres(lat / 1e6, lon / 1e6); if (last) len += Math.hypot(p[0] - last[0], p[1] - last[1]); last = p; }
  const straight = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]);
  if (len > straight * 1.35) console.info(`  check ${a.name} to ${b.name}: ${Math.round(len)} m of track, ${Math.round(straight)} m straight`);
}

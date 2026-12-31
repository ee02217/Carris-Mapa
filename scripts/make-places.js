// Makes web/places-<city>.json, the places and streets that the search box finds, from
// the same OpenStreetMap tiles as the map. Searching then needs no outside service.
// Run it now and then, to get new places: node scripts/make-places.js
import { readFile, writeFile } from 'node:fs/promises';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { southBank } from '../core/planner.js';
import { unpackPoints } from '../core/shape.js';

const ZOOM = 14;
const AREAS = { // west, south, east, north: where the stops are, and a little more
  lisboa: [-9.27, 38.62, -8.97, 38.83],
  porto: [-8.75, 41.06, -8.48, 41.27],
};
// The map's classes, in the few kinds the page names. The rest is left out: nobody looks for a bench.
const KINDS = {
  sight: ['castle', 'monument', 'attraction', 'museum', 'art_gallery', 'place_of_worship', 'theatre', 'zoo', 'aquarium', 'town_hall', 'theme_park', 'cinema', 'library', 'music', 'stadium'],
  hospital: ['hospital'],
  school: ['college', 'school'],
  station: ['railway', 'ferry_terminal'],
  hotel: ['lodging', 'campsite'],
  park: ['park', 'garden', 'golf', 'swimming'],
  shop: ['shop', 'grocery'],
  food: ['restaurant', 'cafe', 'fast_food', 'bar', 'beer', 'ice_cream'],
  police: ['police'],
};
// South of the Tagus, places one can walk to from the ferries and line 753. More follow near the railway stations.
const SOUTH = [[38.6741, -9.1737], [38.6679, -9.1641], [38.6779, -9.2067], [38.7002, -9.006], [38.6476, -9.0958], [38.688, -9.148], [38.6742, -9.231], [38.6518, -9.0784]];
// The trains go much further. Near their other stations only what visitors look for, or the list would get too long.
const BY_TRAIN = new Set(['area', 'sight', 'hospital', 'station', 'park']);
// The stations of Fertagus where CP does not stop, from its timetable: Pragal, Corroios, Foros de Amora, Fogueteiro, Coina and Penalva.
const FERTAGUS = [[38.66567, -9.17947], [38.63643, -9.151594], [38.62099, -9.1285], [38.61026, -9.10142], [38.5853, -9.05094], [38.59056, -8.99545]];
const WALK = 2500; // metres from such a station
const SHOPS = new Set(['mall', 'department_store', 'marketplace', 'supermarket']); // not every corner shop: the page has to download this
const kindOf = Object.fromEntries(Object.entries(KINDS).flatMap(([kind, all]) => all.map((c) => [c, kind])));

const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111_000, (a[1] - b[1]) * 86_000);
const column = (lon) => Math.floor(((lon + 180) / 360) * 2 ** ZOOM);
const row = (lat) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** ZOOM); };

async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'ola-bus-places (github.com/ee02217/ola-bus)' }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) { if (i === tries) throw e; await new Promise((r) => setTimeout(r, 1000 * i)); }
  }
}

/** Where the trains stop: for CP, the ends of the stretches of track between stations. */
async function stationsOf(city) {
  const tracks = JSON.parse(await readFile(new URL(`../server/tracks/cp-${city}.json`, import.meta.url), 'utf8'));
  return [...Object.values(tracks).flatMap((packed) => { const p = unpackPoints(packed); return [p[0], p.at(-1)]; }), ...(city === 'lisboa' ? FERTAGUS : [])];
}

async function collect([west, south, east, north], stations) {
  const { tiles: [address] } = await (await get('https://tiles.openfreemap.org/planet')).json();
  const jobs = [];
  for (let x = column(west); x <= column(east); x++) for (let y = row(north); y <= row(south); y++) jobs.push([x, y]);
  const known = new Set(jobs.map(String));
  for (const [lat, lon] of stations) {
    const [dy, dx] = [WALK / 111_000, WALK / 84_000];
    for (let x = column(lon - dx); x <= column(lon + dx); x++) for (let y = row(lat + dy); y <= row(lat - dy); y++) if (!known.has(`${x},${y}`)) { known.add(`${x},${y}`); jobs.push([x, y]); }
  }
  const found = [];
  const streets = new Map();
  const inside = (lon, lat) => lon >= west && lon <= east && lat >= south && lat <= north
    && (southBank({ lat, lon }) ? SOUTH.some((p) => metres(p, [lat, lon]) < 2500) : lat > 40 || lon < -9.08);
  const take = (p) => { if (inside(p.lon, p.lat)) found.push(p); else if (BY_TRAIN.has(p.kind) && stations.some((s) => metres(s, [p.lat, p.lon]) < WALK && southBank({ lat: s[0], lon: s[1] }) === southBank(p))) found.push({ ...p, rank: p.rank + 100 }); }; // after those in the city
  const work = async () => {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const [x, y] = job;
      const url = address.replace('{z}', ZOOM).replace('{x}', x).replace('{y}', y);
      const { layers } = new VectorTile(new PbfReader(new Uint8Array(await (await get(url)).arrayBuffer())));
      const each = (name, use) => { const l = layers[name]; for (let i = 0; i < (l?.length ?? 0); i++) use(l.feature(i)); };
      const nameOf = (p) => (p['name:pt'] || p.name || '').trim();
      each('poi', (f) => {
        const kind = kindOf[f.properties.class];
        const name = nameOf(f.properties);
        if (kind === 'shop' && !SHOPS.has(f.properties.subclass)) return;
        if (!kind || name.length < 3 || f.properties.subclass === 'bus_stop') return;
        const [lon, lat] = f.toGeoJSON(x, y, ZOOM).geometry.coordinates;
        take({ kind, name, lat, lon, rank: f.properties.rank ?? 99, en: f.properties['name:en'] });
      });
      each('aerodrome_label', (f) => {
        if (f.properties.class === 'military') return;
        const [lon, lat] = f.toGeoJSON(x, y, ZOOM).geometry.coordinates;
        take({ kind: 'airport', name: nameOf(f.properties), lat, lon, rank: 0, en: f.properties['name:en'] });
      });
      each('place', (f) => {
        if (!/suburb|quarter|neighbourhood|town|village|city/.test(f.properties.class)) return;
        const [lon, lat] = f.toGeoJSON(x, y, ZOOM).geometry.coordinates;
        take({ kind: 'area', name: nameOf(f.properties), lat, lon, rank: 0 });
      });
      each('transportation_name', (f) => {
        const name = nameOf(f.properties);
        if (name.length < 5) return;
        const { type, coordinates } = f.toGeoJSON(x, y, ZOOM).geometry;
        for (const part of type === 'LineString' ? [coordinates] : coordinates) {
          for (const [lon, lat] of part ?? []) if (inside(lon, lat)) (streets.get(name) ?? streets.set(name, []).get(name)).push([lat, lon]);
        }
      });
    }
  };
  await Promise.all([work(), work(), work(), work()]); // no more at once, by OpenFreeMap's rules
  return { found, streets };
}

/** A name can be several streets, in different towns: points further apart than this are another one. */
function groups(points, gap = 400) {
  const left = new Set(points);
  const out = [];
  for (const start of left) {
    left.delete(start);
    const own = [start];
    for (const p of own) for (const q of left) if (metres(p, q) < gap) { left.delete(q); own.push(q); }
    out.push(own);
  }
  return out;
}

for (const [city, area] of Object.entries(AREAS)) {
  const { found, streets } = await collect(area, await stationsOf(city));
  // An airport's own point is in the middle of the runways. People go to its station.
  for (const p of found.filter((q) => q.kind === 'airport')) {
    const station = found.find((q) => q.kind === 'station' && /aeroporto/i.test(q.name) && metres([p.lat, p.lon], [q.lat, q.lon]) < 2500);
    if (station) Object.assign(p, { lat: station.lat, lon: station.lon });
  }
  const kept = [];
  const near = new Map(); // name -> those already kept
  const add = (p) => {
    const same = near.get(p.name) ?? near.set(p.name, []).get(p.name);
    if (same.some((q) => metres([p.lat, p.lon], [q.lat, q.lon]) < 250)) return;
    same.push(p);
    kept.push(p);
  };
  const order = ['area', 'airport', ...Object.keys(KINDS)];
  found.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.rank - b.rank).forEach(add);
  for (const [name, points] of streets) {
    for (const own of groups(points)) {
      const middle = [0, 1].map((i) => own.reduce((n, p) => n + p[i], 0) / own.length);
      const [lat, lon] = own.reduce((a, b) => (metres(b, middle) < metres(a, middle) ? b : a)); // on the street itself
      add({ kind: 'street', name, lat, lon });
    }
  }
  const kinds = [...order, 'street'];
  const rows = kept.map(({ kind, name, lat, lon, en }) => [name, kinds.indexOf(kind), Math.round(lat * 1e5), Math.round(lon * 1e5), ...(en && en !== name ? [en] : [])]);
  await writeFile(new URL(`../web/places-${city}.json`, import.meta.url), `{"source":"OpenStreetMap contributors, ODbL, through OpenFreeMap","kinds":${JSON.stringify(kinds)},"places":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`);
  console.info(`${city}: ${rows.length} places, ${Object.entries(Object.groupBy(kept, (p) => p.kind)).map(([k, l]) => `${l.length} ${k}`).join(', ')}`);
}

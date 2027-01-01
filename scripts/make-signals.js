// Makes web/signals-lisboa.bin, the junctions of Lisbon with traffic lights, from the city's open data
// "Cruzamentos semaforizados" (2020, licence PDDL), downloaded as GeoJSON:
//   https://services.arcgis.com/1dSrzEWVQn5kHHyK/arcgis/rest/services/CruzamentosSemaforizados/FeatureServer/0/query?outFields=*&where=1%3D1&f=geojson
//   node scripts/make-signals.js signals.geojson
// The city gives an area around each junction, often more than 100 m wide, and not the posts. So the place is where
// the map's own streets meet inside that area, nearest to its middle, and the middle itself where none do.
import { readFile, writeFile } from 'node:fs/promises';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { LAMP_ZOOM, packLamps } from '../core/lamps.js';

const [file] = process.argv.slice(2);
if (!file) throw new Error('Usage: node scripts/make-signals.js signals.geojson');
const ZOOM = 14; // of the map's tiles
const METRES = (40_075_017 * Math.cos((38.74 * Math.PI) / 180)) / 2 ** ZOOM; // across one tile
const WEIGHT = { motorway: 4, trunk: 4, primary: 4, secondary: 3, tertiary: 2, minor: 1 };
const toTile = ([lon, lat]) => [((lon + 180) / 360) * 2 ** ZOOM, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** ZOOM];
const { tiles: [address] } = await (await fetch('https://tiles.openfreemap.org/planet')).json();

/** Where streets meet in a tile: [x, y, weight], in tiles. */
async function junctions(tx, ty) {
  const res = await fetch(address.replace('{z}', ZOOM).replace('{x}', tx).replace('{y}', ty));
  if (!res.ok) throw new Error(`Tile ${tx}/${ty}: HTTP ${res.status}`);
  const layer = new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer()))).layers.transportation;
  const ends = new Map();
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const road = layer.feature(i);
    const weight = WEIGHT[road.properties.class];
    if (!weight || road.properties.brunnel === 'tunnel') continue;
    for (const part of road.loadGeometry()) {
      part.forEach(({ x, y }, k) => {
        const at = ends.get(`${x}/${y}`) ?? { x, y, arms: 0, weight: 0 };
        const arms = k && k < part.length - 1 ? 2 : 1; // a street goes on both ways from a point in its middle
        at.arms += arms; at.weight += arms * weight;
        ends.set(`${x}/${y}`, at);
      });
    }
  }
  return [...ends.values()].filter((p) => p.arms > 2).map((p) => [tx + p.x / layer.extent, ty + p.y / layer.extent, p.weight]);
}

const inside = ([x, y], ring) => ring.reduce((odd, [x1, y1], i) => {
  const [x2, y2] = ring[(i + 1) % ring.length];
  return (y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !odd : odd;
}, false);
function middle(ring) {
  const [ox, oy] = ring[0]; let [a, x, y] = [0, 0, 0];
  ring.forEach(([px, py], i) => { const [qx, qy] = ring[(i + 1) % ring.length]; const k = (px - ox) * (qy - oy) - (qx - ox) * (py - oy); a += k; x += k * (px + qx - 2 * ox); y += k * (py + qy - 2 * oy); });
  return [ox + x / 3 / a, oy + y / 3 / a];
}

const areas = JSON.parse(await readFile(file, 'utf8')).features.map((f) => f.geometry.coordinates[0].map(toTile));
const needed = new Set(areas.flatMap((ring) => ring.map((p) => p.map(Math.floor).join('/'))));
const meeting = (await Promise.all([...needed].map((key) => junctions(...key.split('/').map(Number))))).flat();
const away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * METRES;
let found = 0; const moved = [];
const places = areas.map((ring) => {
  const centre = middle(ring);
  const own = meeting.filter((p) => inside(p, ring));
  if (!own.length) return centre;
  found++;
  // Big streets count for more: 10 m nearer for each bit of weight.
  const best = own.reduce((a, b) => (away(a, centre) - 10 * a[2] <= away(b, centre) - 10 * b[2] ? a : b));
  const near = own.filter((p) => away(p, best) < 25); // a street with two roadways meets another in several places
  const at = [0, 1].map((k) => near.reduce((n, p) => n + p[k], 0) / near.length);
  moved.push(away(at, centre));
  return at;
});
moved.sort((a, b) => a - b);
const packed = packLamps(places.map((p) => p.map((v) => v * 2 ** (LAMP_ZOOM - ZOOM))), { apart: 40 }); // about 20 m
await writeFile(new URL('../web/signals-lisboa.bin', import.meta.url), packed);
console.log(`${areas.length} junctions, ${found} placed where streets meet, half of them within ${moved[moved.length >> 1].toFixed(0)} m of the middle, ${(packed.length / 1e3).toFixed(1)} kB`);

// Works out how tall each building is, from two height models of DGT, the Portuguese mapping agency:
// MDS (the surface: roofs and treetops) minus MDT (the bare ground). Licence CC BY 4.0.
// Needs the GeoTIFF files in one folder, as DGT names them, and a reader that the app itself does not use:
//   npm install --no-save geotiff@3.0.5
//   node scripts/building-heights.js path/to/tiffs out.csv.gz
// Every line of the result is one building: lon, lat of a point in it, ground area in square metres,
// median height, height that 9 in 10 of its roof stay under, height of the ground, number of cells measured.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

const ZOOM = 14;

// ETRS89 / PT-TM06 (EPSG:3763), the grid of DGT and of Lisbon's open data. To and from degrees.
const A = 6378137; const F = 1 / 298.257222101; const E2 = F * (2 - F); const EP = E2 / (1 - E2); const RAD = Math.PI / 180;
const LAT0 = (39 + 40 / 60 + 5.73 / 3600) * RAD; const LON0 = -(8 + 7 / 60 + 59.19 / 3600) * RAD;
const arc = (p) => A * ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * p - ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * p)
  + ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * p) - ((35 * E2 ** 3) / 3072) * Math.sin(6 * p));
export function toGrid(lon, lat) {
  const p = lat * RAD; const n = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  const t = Math.tan(p) ** 2; const c = EP * Math.cos(p) ** 2; const a = (lon * RAD - LON0) * Math.cos(p);
  return [n * (a + ((1 - t + c) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * EP) * a ** 5) / 120),
    arc(p) - arc(LAT0) + n * Math.tan(p) * (a ** 2 / 2 + ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24)];
}
export function fromGrid(x, y) {
  let lon = -8.13; let lat = 39.67;
  for (let i = 0; i < 12; i++) { const [a, b] = toGrid(lon, lat); lat += (y - b) / 111_000; lon += (x - a) / (111_320 * Math.cos(lat * RAD)); }
  return [lon, lat];
}

/** The cells of a raster whose centre lies in a building: calls each(index). box: west, south, east, north. */
export function cellsIn(rings, { width, height, box: [west, south, east, north] }, each) {
  const w = (east - west) / width; const h = (north - south) / height;
  const ys = rings[0].map((p) => p[1]);
  const first = Math.max(0, Math.floor((north - Math.max(...ys)) / h)); const last = Math.min(height - 1, Math.floor((north - Math.min(...ys)) / h));
  for (let row = first; row <= last; row++) {
    const y = north - (row + 0.5) * h;
    const cuts = [];
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x0, y0] = ring[j]; const [x1, y1] = ring[i];
      if ((y0 > y) !== (y1 > y)) cuts.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
    }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      for (let col = Math.max(0, Math.ceil((cuts[k] - west) / w - 0.5)); col < width && west + (col + 0.5) * w < cuts[k + 1]; col++) each(row * width + col);
    }
  }
}

const area = (ring) => { let a = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; return a / 2; };

/** The buildings of a map tile, each { rings } in metres on the grid. Parts that hang over its edge belong to the neighbour. */
export function buildingsOf(bytes, tx, ty) {
  const layer = new VectorTile(new PbfReader(bytes)).layers.building;
  const out = [];
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i);
    let building = null;
    for (const raw of feature.loadGeometry()) {
      const points = raw.slice(0, -1).map((p) => [p.x, p.y]);
      if (points.length < 3) continue;
      const turn = area(points);
      if (turn > 0) { // an outline. Those the other way round are its courtyards
        const mx = points.reduce((s, p) => s + p[0], 0) / points.length; const my = points.reduce((s, p) => s + p[1], 0) / points.length;
        building = mx >= 0 && mx < layer.extent && my >= 0 && my < layer.extent ? { rings: [] } : null;
        if (building) out.push(building);
      }
      building?.rings.push(points.map(([x, y]) => {
        const n = Math.PI * (1 - (2 * (ty + y / layer.extent)) / 2 ** ZOOM);
        return toGrid(((tx + x / layer.extent) / 2 ** ZOOM) * 360 - 180, Math.atan(Math.sinh(n)) / RAD);
      }));
    }
  }
  return out;
}

/** The values of a raster at the cells of another one. By the sea the surface covers only part of the square. NaN outside. */
export function onto(grid, values, from) {
  if (grid.width === from.width && grid.height === from.height && grid.box.every((v, i) => Math.abs(v - from.box[i]) < 0.01)) return values;
  const side = (g) => [(g.box[2] - g.box[0]) / g.width, (g.box[3] - g.box[1]) / g.height];
  const [[w, h], [fw, fh]] = [side(grid), side(from)];
  return Float32Array.from({ length: grid.width * grid.height }, (_, i) => {
    const col = Math.floor((grid.box[0] + ((i % grid.width) + 0.5) * w - from.box[0]) / fw);
    const row = Math.floor((from.box[3] - (grid.box[3] - (Math.floor(i / grid.width) + 0.5) * h)) / fh);
    return col >= 0 && col < from.width && row >= 0 && row < from.height ? values[row * from.width + col] : NaN;
  });
}

/** Adds to each building what a pair of rasters says about it. Both cover the same box with the same cells. */
export function measure(buildings, { surface, ground, ...grid }, valid = () => true) {
  const [west, south, east, north] = grid.box;
  for (const b of buildings) {
    b.box ??= [0, 1].flatMap((k) => [Math.min(...b.rings[0].map((p) => p[k])), Math.max(...b.rings[0].map((p) => p[k]))]);
    if (b.box[1] < west || b.box[0] > east || b.box[3] < south || b.box[2] > north) continue;
    b.tall ??= []; b.ground ??= []; b.where ??= [];
    cellsIn(b.rings, grid, (i) => {
      const tall = surface[i] - ground[i];
      if (!valid(surface[i]) || !valid(ground[i]) || !(tall > -5 && tall < 250)) return;
      b.tall.push(tall); b.ground.push(ground[i]);
      b.where.push([west + ((i % grid.width) + 0.5) * ((east - west) / grid.width), north - (Math.floor(i / grid.width) + 0.5) * ((north - south) / grid.height)]);
    });
  }
}

const LITTLE = 60; // square metres
const NEAR = 7; // metres from a small building to the trunk of a tree that may hang over it
const toSide = ([px, py], [ax, ay], [bx, by]) => {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
const toRing = (points, ring) => Math.min(...points.flatMap((p) => ring.map((a, i) => toSide(p, a, ring[(i + 1) % ring.length]))));

/** Marks the small buildings that stand on their own, such as kiosks, with `alone`, and with `shaded` if a tree stands by them. */
export function markAlone(buildings, trees = []) {
  const CELL = 20;
  const cells = new Map();
  const at = (x, y) => `${x}/${y}`;
  const over = (ring, by, each) => {
    const [w, e, s, n] = [0, 1].flatMap((k) => [Math.min(...ring.map((p) => p[k])) - by, Math.max(...ring.map((p) => p[k])) + by]).map((v) => Math.floor(v / CELL));
    for (let x = w; x <= e; x++) for (let y = s; y <= n; y++) each(at(x, y));
  };
  const cell = (key) => { if (!cells.has(key)) cells.set(key, { buildings: [], trees: [] }); return cells.get(key); };
  for (const b of buildings) over(b.rings[0], 0, (key) => cell(key).buildings.push(b));
  for (const t of trees) cell(at(...t.map((v) => Math.floor(v / CELL)))).trees.push(t);
  for (const b of buildings) {
    const [ring] = b.rings;
    if (Math.abs(area(ring)) >= (ring.length < 6 ? LITTLE : 80)) continue;
    const others = new Set(); const near = [];
    over(ring, NEAR, (key) => { for (const o of cells.get(key)?.buildings ?? []) others.add(o); near.push(...(cells.get(key)?.trees ?? [])); });
    others.delete(b);
    b.alone = [...others].every((o) => Math.min(toRing(ring, o.rings[0]), toRing(o.rings[0], ring)) > 1);
    b.shaded = near.some((t) => toRing([t], ring) < NEAR);
  }
}

/** The line of a building in the result, or null if too little of it was measured. Small ones that stand alone always get one. */
export function lineOf(b) {
  if ((b.tall?.length ?? 0) < 3) {
    if (!b.alone || !b.tall) return null; // no `tall`: outside the files
    const [lon, lat] = fromGrid(...[0, 1].map((k) => b.rings[0].reduce((s, p) => s + p[k], 0) / b.rings[0].length));
    return [lon.toFixed(6), lat.toFixed(6), Math.round(Math.abs(area(b.rings[0]))), '', '', '', b.tall?.length ?? 0, 1, b.shaded ? 1 : 0].join(',');
  }
  const at = (list, part) => [...list].sort((a, c) => a - c)[Math.min(list.length - 1, Math.floor(list.length * part))];
  const size = b.rings.reduce((s, r, i) => s + (i ? -1 : 1) * Math.abs(area(r)), 0);
  const [lon, lat] = fromGrid(...b.where[Math.floor(b.where.length / 2)]);
  return [lon.toFixed(6), lat.toFixed(6), Math.round(size), at(b.tall, 0.5).toFixed(1), at(b.tall, 0.9).toFixed(1), at(b.ground, 0.5).toFixed(1), b.tall.length, b.alone ? 1 : 0, b.shaded ? 1 : 0].join(',');
}

/** The surface and the ground of each square: [{ MDS, MDT }], from the GeoTIFF files in a folder. */
export async function pairsIn(folder) {
  const { fromFile } = await import('geotiff');
  const files = (await readdir(folder, { recursive: true })).filter((f) => /\.tiff?$/i.test(f)).sort();
  const found = new Map(); // DGT's number of the square and the kind of cell -> { MDS, MDT }. Sorted, so the newest version of a file wins
  for (const file of files) {
    const [, kind, cell, square] = /(MDS|MDT)-(\w+)-(\d+)-/i.exec(file) ?? [];
    if (!kind) continue;
    const key = `${cell}/${square}`.toLowerCase();
    if (!found.has(key)) found.set(key, {});
    found.get(key)[kind.toUpperCase()] = { file, image: await (await fromFile(join(folder, file))).getImage() };
  }
  const pairs = [...found.values()].filter((p) => p.MDS && p.MDT);
  console.log(`${files.length} files, ${pairs.length} complete pairs, ${found.size - pairs.length} without their other half`);
  if (!pairs.length) throw new Error('No MDS file has an MDT file of the same square and cell size');
  return pairs;
}

/** A pair as rasters with the same cells: { surface, ground, width, height, box, valid }. */
export async function rastersOf({ MDS, MDT }) {
  const grid = (of) => ({ width: of.getWidth(), height: of.getHeight(), box: of.getBoundingBox() });
  const [surface] = await MDS.image.readRasters(); const [below] = await MDT.image.readRasters();
  const missing = [MDS.image.getGDALNoData(), MDT.image.getGDALNoData()];
  return { surface, ground: onto(grid(MDS.image), below, grid(MDT.image)), ...grid(MDS.image), valid: (v) => Number.isFinite(v) && v > -100 && v < 2500 && !missing.includes(v) };
}

async function main([folder, target, treeFile]) {
  if (!folder || !target) throw new Error('Usage: node scripts/building-heights.js folder-with-tiffs out.csv.gz [trees.geojson]');
  const pairs = await pairsIn(folder);

  const wanted = new Set();
  for (const { MDS: { image } } of pairs) {
    const [west, south, east, north] = image.getBoundingBox();
    const at = [[west, south], [east, south], [west, north], [east, north]].map(([x, y]) => fromGrid(x, y)).map(([lon, lat]) => [((lon + 180) / 360) * 2 ** ZOOM, ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * 2 ** ZOOM].map(Math.floor));
    for (let x = Math.min(...at.map((a) => a[0])); x <= Math.max(...at.map((a) => a[0])); x++) for (let y = Math.min(...at.map((a) => a[1])); y <= Math.max(...at.map((a) => a[1])); y++) wanted.add(`${x}/${y}`);
  }
  const { tiles: [address] } = await (await fetch('https://tiles.openfreemap.org/planet')).json();
  const buildings = [];
  for (const key of wanted) {
    const [x, y] = key.split('/').map(Number);
    const res = await fetch(address.replace('{z}', ZOOM).replace('{x}', x).replace('{y}', y));
    if (!res.ok) throw new Error(`Map tile ${key}: HTTP ${res.status}`);
    for (const b of buildingsOf(new Uint8Array(await res.arrayBuffer()), x, y)) buildings.push(b);
  }
  console.log(`${buildings.length} buildings on ${wanted.size} map tiles`);
  for (const [i, pair] of pairs.entries()) {
    const { valid, ...rasters } = await rastersOf(pair);
    measure(buildings, rasters, valid);
    console.log(`${i + 1} of ${pairs.length}: ${pair.MDS.file}`);
  }
  const trees = treeFile ? JSON.parse(await readFile(treeFile, 'utf8')).features.filter((f) => f.properties.OCUPACAO === 'Árvore').map((f) => toGrid(...f.geometry.coordinates)) : [];
  markAlone(buildings, trees);
  const lines = buildings.map(lineOf).filter(Boolean);
  await writeFile(target, gzipSync(`lon,lat,area,median,p90,ground,cells,alone,shaded\n${lines.join('\n')}\n`));
  const tall = lines.map((l) => l.split(',')[3]).filter(Boolean).map(Number).sort((a, b) => a - b);
  console.log(`${lines.length} buildings measured. Heights: ${[0.1, 0.25, 0.5, 0.75, 0.9].map((p) => `${p * 100}%: ${tall[Math.floor(tall.length * p)]} m`).join(', ')}`);
  console.log(`${target}: ${((await readFile(target)).length / 1e6).toFixed(2)} MB`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));

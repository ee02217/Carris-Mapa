// Makes web/trees-lisboa.bin, the trees of Lisbon where they really stand, from the city's open data "Arvoredo"
// (licence CC0, one record for each tree) and, for their heights, DGT's surface and ground (CC BY 4.0, docs/heights.md):
//   node scripts/make-trees.js folder-with-tiffs
import { writeFile } from 'node:fs/promises';
import { LAMP_ZOOM, packLamps } from '../core/lamps.js';
import { KINDS, kindOf, packTree } from '../core/trees.js';
import { pairsIn, rastersOf, toGrid } from './building-heights.js';

const [folder] = process.argv.slice(2);
if (!folder) throw new Error('Usage: node scripts/make-trees.js folder-with-tiffs');
const SOURCE = 'https://services.arcgis.com/1dSrzEWVQn5kHHyK/arcgis/rest/services/Ambiente_DMEVAE/FeatureServer/0/query';
const PAGE = 2000;
const ask = async (more) => {
  const res = await fetch(`${SOURCE}?${new URLSearchParams({ where: '1=1', f: 'geojson', outSR: '4326', orderByFields: 'GESP_C_PK', outFields: 'ESPECIE_VA,OCUPACAO,LOCAL', ...more })}`);
  if (!res.ok) throw new Error(`Trees: HTTP ${res.status}`);
  return res.json();
};
const answer = await ask({ returnCountOnly: true, f: 'json' });
const all = [];
for (let from = 0; from < answer.count; from += PAGE) all.push(...(await ask({ resultOffset: from, resultRecordCount: PAGE })).features);
if (all.length !== answer.count) throw new Error(`${all.length} of ${answer.count} records came`);

// The list also has empty places, stumps and dead trees. Where it does not say, only a measured height tells that there is a tree.
const trees = all.filter((f) => f.geometry && ['Árvore', ''].includes(f.properties.OCUPACAO ?? '')).map(({ geometry: { coordinates: [lon, lat] }, properties: p }) => ({
  lon, lat, at: toGrid(lon, lat), sure: p.OCUPACAO === 'Árvore', street: p.LOCAL === 'Via pública', kind: kindOf(p.ESPECIE_VA ?? ''), tall: [],
}));
for (const pair of await pairsIn(folder)) {
  const { surface, ground, width, height, box: [west, south, east, north], valid } = await rastersOf(pair);
  const [w, h] = [(east - west) / width, (north - south) / height];
  for (const t of trees) {
    if (t.at[0] < west || t.at[0] >= east || t.at[1] < south || t.at[1] >= north) continue;
    const [col, row] = [Math.floor((t.at[0] - west) / w), Math.floor((north - t.at[1]) / h)];
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { // the crown, without the houses next to it
      if (col + dx < 0 || col + dx >= width || row + dy < 0 || row + dy >= height) continue;
      const i = (row + dy) * width + col + dx;
      if (valid(surface[i]) && valid(ground[i])) t.tall.push(surface[i] - ground[i]);
    }
  }
}
const LOW = 2; // metres: lower than this a tree was planted after the flight, or hangs no crown over its place
for (const t of trees) { t.tall.sort((a, b) => a - b); const m = t.tall[Math.floor(t.tall.length * 0.6)]; t.height = m >= LOW && m < 40 ? m : null; }
const shown = trees.filter((t) => t.sure || t.height);
const packed = packLamps(shown.map((t) => [
  ((t.lon + 180) / 360) * 2 ** LAMP_ZOOM, ((1 - Math.asinh(Math.tan((t.lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** LAMP_ZOOM, packTree({ ...t, height: t.height ?? 4 }),
]), { size: 3, apart: 2 });
await writeFile(new URL('../web/trees-lisboa.bin', import.meta.url), packed);
console.log(`${all.length} records, ${shown.length} trees, ${shown.filter((t) => t.height).length} of them measured, ${(packed.length / 1e3).toFixed(0)} kB`);
for (const [k, name] of KINDS.entries()) {
  const tall = shown.filter((t) => t.kind === k && t.height).map((t) => t.height).sort((a, b) => a - b);
  console.log(`${name}: ${shown.filter((t) => t.kind === k).length}, heights ${[0.1, 0.5, 0.9, 0.99].map((p) => tall[Math.floor(tall.length * p)]?.toFixed(0)).join(', ')} m`);
}

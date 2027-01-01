// Makes web/lamps-lisboa.bin, the places of Lisbon's street lamps, from the city's open data
// "Instalações Iluminação Pública - 2020" (licence CC0): download and unzip
// https://dados.cm-lisboa.pt/en/dataset/instalacoes-de-iluminacao-publica, then
//   node scripts/make-lamps.js folder-with-the-shp-files
// The files name no coordinate system. They fit the streets as EPSG:3763, the national grid.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LAMP_ZOOM, packLamps } from '../core/lamps.js';
import { fromGrid } from './building-heights.js';

const [folder] = process.argv.slice(2);
if (!folder) throw new Error('Usage: node scripts/make-lamps.js folder-with-the-shp-files');
const places = [];
for (const name of (await readdir(Buffer.from(folder), { encoding: 'buffer', recursive: false })).filter((n) => n.toString('latin1').endsWith('.shp'))) { // the names have damaged accents
  const shp = await readFile(Buffer.concat([Buffer.from(join(folder, '/')), name]));
  if (shp.readInt32BE(0) !== 9994 || shp.readInt32LE(32) !== 1) throw new Error(`${name.toString('latin1')} is not a file of points`);
  for (let p = 100; p < shp.length; p += 8 + shp.readInt32BE(p + 4) * 2) {
    if (shp.readInt32LE(p + 8) !== 1) continue;
    const [lon, lat] = fromGrid(shp.readDoubleLE(p + 12), shp.readDoubleLE(p + 20));
    places.push([((lon + 180) / 360) * 2 ** LAMP_ZOOM, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** LAMP_ZOOM]);
  }
}
const packed = packLamps(places);
await writeFile(new URL('../web/lamps-lisboa.bin', import.meta.url), packed);
console.log(`${places.length} lamps, ${(packed.length / 1e3).toFixed(0)} kB`);

// Packs the heights of a city for the page: node scripts/make-heights.js lisboa heights.csv.gz
// The file comes from scripts/building-heights.js. See docs/heights.md.
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { STEP } from '../core/heights.js';
import { LAMP_ZOOM, packLamps } from '../core/lamps.js';

const [city, file] = process.argv.slice(2);
if (!['lisboa', 'porto'].includes(city) || !file) throw new Error('Usage: node scripts/make-heights.js lisboa|porto heights.csv.gz');
const LOW = 2; // metres. Lower than this, the building was not there yet when it was measured, or is gone: leave the map's own height
const rows = gunzipSync(await readFile(file)).toString().trim().split('\n').slice(1).map((l) => l.split(',').map(Number));
const places = rows.filter((r) => r[3] >= LOW).map(([lon, lat, , median]) => [
  ((lon + 180) / 360) * 2 ** LAMP_ZOOM, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** LAMP_ZOOM, Math.min(255, Math.round(median / STEP)),
]);
const packed = packLamps(places, { size: 3, apart: 0 });
await writeFile(new URL(`../web/heights-${city}.bin`, import.meta.url), packed);
console.log(`${places.length} of ${rows.length} buildings, ${(packed.length / 1e3).toFixed(0)} kB`);

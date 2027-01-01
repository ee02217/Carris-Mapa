// Packs the heights of a city for the page: node scripts/make-heights.js lisboa heights.csv.gz
// The file comes from scripts/building-heights.js. See docs/heights.md.
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { LITTLE, STEP } from '../core/heights.js';
import { LAMP_ZOOM, packLamps } from '../core/lamps.js';

const [city, file] = process.argv.slice(2);
if (!['lisboa', 'porto'].includes(city) || !file) throw new Error('Usage: node scripts/make-heights.js lisboa|porto heights.csv.gz');
const LOW = 2; // metres. Lower than this, the building was not there yet when it was measured, or is gone: leave the map's own height
const rows = gunzipSync(await readFile(file)).toString().trim().split('\n').slice(1).map((l) => l.split(',').map((v) => (v === '' ? NaN : Number(v))));
/** A small building on its own is a kiosk, a shelter or a shed, 2.5 to 3.5 m high. Measured from the air it can be as tall as the tree
 *  over it: one stands by it, or its top is uneven. Without such a sign it may be a tower, and keeps its height. */
function heightOf([, , size, median, high, , , alone, shaded]) {
  if (!alone) return median >= LOW ? median : null;
  const tree = shaded || (high - median > 1.5 && size < 40);
  if (median > 4.5 && !tree) return median;
  return median > 4.5 || Number.isNaN(median) ? 3 : Math.min(LITTLE, Math.max(2.5, median));
}
let little = 0;
for (const r of rows) { r.height = heightOf(r); if (r[7] && r.height <= LITTLE) little++; }
const places = rows.filter((r) => r.height != null).map(({ 0: lon, 1: lat, height }) => [
  ((lon + 180) / 360) * 2 ** LAMP_ZOOM, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** LAMP_ZOOM, Math.min(255, Math.round(height / STEP)),
]);
const packed = packLamps(places, { size: 3, apart: 0 });
await writeFile(new URL(`../web/heights-${city}.bin`, import.meta.url), packed);
console.log(`${places.length} of ${rows.length} buildings, ${little} of them kiosks, sheds and the like, ${(packed.length / 1e3).toFixed(0)} kB`);

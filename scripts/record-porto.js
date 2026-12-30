// Records the live STCP positions, for the check scripts.
// Usage: node scripts/record-porto.js [minutes]     writes to data/porto/live-<number>/
import { mkdir, writeFile } from 'node:fs/promises';
import { CITIES } from '../server/cities.js';

const end = Date.now() + Number(process.argv[2] ?? 10) * 60_000;
const dir = `data/porto/live-${Date.now()}`;
await mkdir(dir, { recursive: true });
let n = 0;
let failed = 0;
let last = '';
while (Date.now() < end) {
  try {
    const text = await CITIES.porto.raw();
    if (text !== last) { await writeFile(`${dir}/${Date.now()}.json`, text); n++; }
    last = text;
  } catch { failed++; }
  await new Promise((r) => setTimeout(r, 5000));
}
console.log(`${n} different answers in ${dir}, ${failed} failed downloads`);

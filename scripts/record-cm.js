// Records the live positions of Carris Metropolitana, for the check scripts.
// Usage: node scripts/record-cm.js [minutes]     writes to data/cm/live-<number>/
import { mkdir, writeFile } from 'node:fs/promises';
import { METROPOLITANA_LIVE } from '../server/cities.js';

const end = Date.now() + Number(process.argv[2] ?? 10) * 60_000;
const dir = `data/cm/live-${Date.now()}`;
await mkdir(dir, { recursive: true });
let n = 0;
let failed = 0;
while (Date.now() < end) {
  try {
    const res = await fetch(METROPOLITANA_LIVE, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await writeFile(`${dir}/${Date.now()}.pb`, new Uint8Array(await res.arrayBuffer()));
    n++;
  } catch { failed++; }
  await new Promise((r) => setTimeout(r, 5000));
}
console.log(`${n} answers in ${dir}, ${failed} failed downloads`);

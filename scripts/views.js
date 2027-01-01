// Prints which lines, stops and features people open, from the totals the server keeps. See docs/how-it-works.md.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CITIES } from '../server/cities.js';
import { DAYS, FEATURES, FEWEST, readViews, totalsOf } from '../server/views.js';

const days = Number(process.argv[2] ?? DAYS);
if (!Number.isInteger(days) || days < 1) { console.error('Usage: node scripts/views.js [days]   (30 if left out)'); process.exit(1); }
const file = join(process.env.DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url)), 'views.json');

let data;
try { data = readViews(file); } catch (e) {
  console.error(e.code === 'ENOENT' ? 'Nothing has been counted yet.' : `${file} cannot be read: ${e.message}`);
  process.exit(1);
}

/** The names of the lines or stops of one source, asked of the running server. Without it, only their numbers are shown. */
const networks = new Map();
function network(city, kind) {
  const base = `http://localhost:${process.env.PORT ?? 8080}/api/${CITIES[city].prefix}${kind ? `${kind}/` : ''}`;
  const get = async (path) => { const r = await fetch(base + path, { signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
  if (!networks.has(base)) {
    networks.set(base, get('health').then(({ timetable }) => get(`network/${encodeURIComponent(timetable)}`))
      .then((net) => ({ line: new Map(net.lines), stop: new Map(net.stops) })).catch(() => null));
  }
  return networks.get(base);
}

for (const city of Object.keys(CITIES)) {
  const { from, totals } = totalsOf(data, city, undefined, days);
  console.info(`\n${city === 'porto' ? 'Porto' : 'Lisboa'}, visits that opened each, since ${from}`);
  for (const [what, title] of [['line', 'Lines'], ['stop', 'Stops']]) {
    const own = totals.filter(([thing]) => thing.startsWith(`${what}:`));
    const shown = own.filter(([, n]) => n >= FEWEST).slice(0, 20);
    console.info(`\n  ${title}${own.length ? '' : ': none'}`);
    for (const [thing, n] of shown) {
      const [, kind, id] = /^\w+:(?:(metro|train|fertagus|ferry|tram|cm):)?(.+)$/.exec(thing);
      const name = (await network(city, kind))?.[what].get(id) ?? '';
      console.info(`  ${String(n).padStart(7)}  ${[kind, id, name !== id && name].filter(Boolean).join(' ')}`);
    }
    if (own.length > shown.length) console.info(`           and ${own.length - shown.length} more, with fewer`);
  }
  console.info('\n  Features');
  for (const [key, words] of Object.entries(FEATURES)) console.info(`  ${String(totals.find(([thing]) => thing === key)?.[1] ?? 0).padStart(7)}  ${words}`);
}

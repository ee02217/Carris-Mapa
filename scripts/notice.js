// Switches notices of strikes and disruptions on and off, while the server runs. See docs/notices.md.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CITIES } from '../server/cities.js';
import { TARGETS, check, lisbonTime, readNotices, writeNotices } from '../server/notices.js';

const HELP = `Usage:
  node scripts/notice.js list
  node scripts/notice.js on <who> --until "2026-12-31 23:59" [--from "2026-12-31 00:00"] [--lines 28E,15E] [--reason disruption] [--warn]
  node scripts/notice.js off <who>      (or: off all)

  <who>     ${Object.keys(TARGETS).join(', ')}
  --until   when it ends, on the clocks of Lisbon. "23:59" alone is today. Needed, at most 31 days after the start
  --from    when it begins. Now, if left out
  --lines   only these lines
  --reason  strike (if left out) or disruption
  --warn    only show the notice, and keep showing vehicles and times`;

const file = join(process.env.DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url)), 'notices.json');
const clock = (t) => new Date(t * 1000).toLocaleString('sv-SE', { timeZone: 'Europe/Lisbon' }).slice(0, 16);
const say = (n) => `${n.target}${n.lines ? ` (${n.lines.join(', ')})` : ''}: ${n.reason}, ${clock(n.from)} to ${clock(n.until)}${n.warn ? ', warning only' : ''}`;

/** The lines the running server knows for this operator, or null when it cannot be asked. */
async function knownLines({ city, kind }) {
  const base = `http://localhost:${process.env.PORT ?? 8080}/api/${CITIES[city].prefix}${kind === 'live' ? '' : `${kind}/`}`;
  const get = async (path) => { const r = await fetch(base + path, { signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
  try {
    const { timetable } = await get('health');
    return (await get(`network/${encodeURIComponent(timetable)}`)).lines.map(([id, name]) => [id, name]);
  } catch { return null; }
}

try {
  const { values, positionals: [action, target] } = parseArgs({
    allowPositionals: true,
    options: { until: { type: 'string' }, from: { type: 'string' }, lines: { type: 'string' }, reason: { type: 'string', default: 'strike' }, warn: { type: 'boolean', default: false } },
  });
  const now = Math.floor(Date.now() / 1000);
  if (!['list', 'on', 'off'].includes(action) || (action !== 'list' && !(Object.hasOwn(TARGETS, target ?? '') || (action === 'off' && target === 'all')))) throw new Error(HELP);
  let list = readNotices(file).filter((n) => n.until > now);
  if (action === 'on') {
    if (!values.until) throw new Error('Say when it ends, with --until');
    const lines = values.lines?.split(',').map((l) => l.trim()).filter(Boolean) ?? null;
    const notice = check({ target, lines, from: values.from ? lisbonTime(values.from) : now, until: lisbonTime(values.until), reason: values.reason, warn: values.warn });
    if (notice.until <= now) throw new Error('That end has already passed');
    if (lines) {
      const known = await knownLines(TARGETS[target]);
      const unknown = known && lines.filter((l) => !known.some(([id]) => id === l));
      if (unknown?.length) throw new Error(`Unknown line: ${unknown.join(', ')}. The lines are: ${known.map(([id, name]) => (/\p{L}{2}/u.test(name) && known.length < 20 ? `${id} (${name})` : id)).join(', ')}`);
      if (!known) console.warn('The server did not answer, so the line names were not checked.');
    }
    // The same thing said again replaces what was said before.
    const same = (n) => n.target === target && String(n.lines) === String(lines) && n.from < notice.until && notice.from < n.until;
    list = [...list.filter((n) => !same(n)), notice];
  }
  if (action === 'off') list = list.filter((n) => target !== 'all' && n.target !== target);
  if (action !== 'list') { writeNotices(file, list); console.info('Saved. Open maps change within about 15 seconds.'); }
  console.info(list.length ? list.map(say).join('\n') : 'No notices.');
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

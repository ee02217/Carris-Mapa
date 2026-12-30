// Streams tables out of a GTFS zip. The Carris stop_times table is the bulk of
// about 160 MB unzipped, so rows are never all held in memory here.
import { createRequire } from 'node:module';

const yauzl = createRequire(import.meta.url)('yauzl');

/**
 * Streaming CSV: quotes, escaped quotes, newlines in quotes, CRLF and BOM.
 * @param keep optional: (line, head) => false for lines not worth taking apart, which is most of the work
 */
export async function* parseCsv(chunks, keep = null) {
  const dec = new TextDecoder();
  let head = null;
  let rest = '';
  const row = (line) => {
    if (head && keep && !keep(line, head)) return null;
    const cells = line.includes('"') ? quotedCells(line) : line.split(',');
    if (cells.length === 1 && cells[0] === '') return null;
    if (!head) { head = cells.map((h) => h.trim()); return null; }
    const out = {};
    for (let i = 0; i < head.length; i++) out[head[i]] = cells[i] ?? '';
    return out;
  };
  const strip = (line) => (line.endsWith('\r') ? line.slice(0, -1) : line);
  for await (const chunk of chunks) {
    rest += dec.decode(chunk, { stream: true });
    let from = 0;
    let search = 0;
    for (;;) {
      const end = rest.indexOf('\n', search);
      if (end < 0) break;
      const line = rest.slice(from, end);
      search = end + 1;
      if (line.includes('"') && line.split('"').length % 2 === 0) continue; // the newline is inside quotes
      from = search;
      const r = row(strip(line));
      if (r) yield r;
    }
    rest = rest.slice(from);
  }
  const r = row(strip(rest));
  if (r) yield r;
}

function quotedCells(line) {
  const cells = [];
  let i = 0;
  for (;;) {
    if (line[i] === '"') {
      let cell = '';
      i++;
      for (;;) {
        const q = line.indexOf('"', i);
        if (q < 0) { cell += line.slice(i); i = line.length; break; }
        cell += line.slice(i, q);
        i = q + 1;
        if (line[i] !== '"') break;
        cell += '"';
        i++;
      }
      cells.push(cell);
    } else {
      const c = line.indexOf(',', i);
      const end = c < 0 ? line.length : c;
      cells.push(line.slice(i, end));
      i = end;
    }
    if (i >= line.length) return cells;
    i++; // the comma
    if (i === line.length) { cells.push(''); return cells; }
  }
}

export async function openGtfs(path) {
  const zip = await yauzl.openPromise(path, { lazyEntries: true, autoClose: false });
  const entries = new Map();
  for await (const e of zip.eachEntry()) entries.set(e.fileName.split('/').pop(), e);
  return {
    files: [...entries].map(([name, e]) => ({ name, bytes: e.uncompressedSize })),
    has: (name) => entries.has(name),
    async* rows(name, keep) {
      const e = entries.get(name);
      if (!e) return;
      yield* parseCsv(await zip.openReadStreamPromise(e), keep);
    },
    close: () => zip.close(),
  };
}

/** "25:10:00" to seconds; blank to null. */
export function gtfsSeconds(value) {
  const m = /^\s*(\d+):(\d\d):(\d\d)\s*$/.exec(value ?? '');
  return m ? m[1] * 3600 + m[2] * 60 + +m[3] : null;
}

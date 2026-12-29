// Streams tables out of a GTFS zip. The Carris stop_times table is the bulk of
// about 160 MB unzipped, so rows are never all held in memory here.
import { createRequire } from 'node:module';

const yauzl = createRequire(import.meta.url)('yauzl');

/** Streaming CSV: quotes, escaped quotes, newlines in quotes, CRLF and BOM. */
export async function* parseCsv(chunks) {
  const dec = new TextDecoder();
  let head = null;
  let row = [];
  let cell = '';
  let quoted = false;
  let quoteSeen = false; // a quote inside a quoted cell: end of cell, or half of ""
  const done = () => {
    row.push(cell);
    cell = '';
    const cells = row;
    row = [];
    if (cells.length === 1 && cells[0] === '') return null;
    if (!head) { head = cells.map((h) => h.trim()); return null; }
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? '']));
  };
  for await (const chunk of chunks) {
    for (const c of dec.decode(chunk, { stream: true })) {
      if (quoted) {
        if (quoteSeen) {
          quoteSeen = false;
          if (c === '"') { cell += '"'; continue; }
          quoted = false; // fall through: c is outside the quotes
        } else {
          if (c === '"') quoteSeen = true; else cell += c;
          continue;
        }
      }
      if (c === '"' && cell === '') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n') { const r = done(); if (r) yield r; }
      else if (c !== '\r') cell += c;
    }
  }
  if (cell !== '' || row.length) { const r = done(); if (r) yield r; }
}

export async function openGtfs(path) {
  const zip = await yauzl.openPromise(path, { lazyEntries: true, autoClose: false });
  const entries = new Map();
  for await (const e of zip.eachEntry()) entries.set(e.fileName.split('/').pop(), e);
  return {
    files: [...entries].map(([name, e]) => ({ name, bytes: e.uncompressedSize })),
    has: (name) => entries.has(name),
    async* rows(name) {
      const e = entries.get(name);
      if (!e) return;
      yield* parseCsv(await zip.openReadStreamPromise(e));
    },
    close: () => zip.close(),
  };
}

/** "25:10:00" to seconds; blank to null. */
export function gtfsSeconds(value) {
  const m = /^\s*(\d+):(\d\d):(\d\d)\s*$/.exec(value ?? '');
  return m ? m[1] * 3600 + m[2] * 60 + +m[3] : null;
}

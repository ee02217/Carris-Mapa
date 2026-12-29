// The whole backend: static files, route shapes on demand, and live positions.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { LivePoller, LiveState } from './live.js';
import { TimetableStore } from './timetable.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.PORT ?? 8080);
const LINES = (process.env.LINES_SHOWN ?? '28E,15E,736').split(',').map((s) => s.trim()).filter(Boolean);

const store = new TimetableStore(process.env.DATA_DIR ?? join(ROOT, 'data'));
const state = new LiveState({ only: LINES[0] === 'all' ? null : new Set(LINES) });
const poller = new LivePoller({ store, state });

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
};
// Only these folders are served, and nothing outside them.
const MOUNTS = [
  ['/vendor/maplibre/', join(ROOT, 'node_modules/maplibre-gl/dist')],
  ['/core/', join(ROOT, 'core')],
  ['/demo/', join(ROOT, 'demo')],
  ['/', join(ROOT, 'web')],
];

function send(req, res, status, type, body, cache) {
  const headers = {
    'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff', vary: 'accept-encoding',
  };
  let out = Buffer.from(body);
  if (out.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    out = gzipSync(out);
    headers['content-encoding'] = 'gzip';
  }
  headers['content-length'] = out.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : out);
}
const json = (req, res, status, value, cache = 'no-store') => send(req, res, status, 'application/json', JSON.stringify(value), cache);

async function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(req, res, 405, { error: 'method not allowed' });
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);

  if (path === '/api/health') {
    return json(req, res, 200, { timetable: store.current?.version ?? null, timetableError: store.error, liveError: poller.error, polling: poller.running });
  }
  if (path === '/api/live') {
    await poller.watch();
    return json(req, res, 200, {
      now: Date.now() / 1000,
      feedOk: !poller.error,
      feedLastOk: poller.lastOk && poller.lastOk / 1000,
      version: state.version,
      vehicles: state.snapshot(),
    }, 'public, max-age=2');
  }
  const shape = /^\/api\/shapes\/([^/]+)\/([^/]+)$/.exec(path);
  if (shape) {
    const found = store.current?.version === shape[1] && store.current.shapes.get(shape[2]);
    if (!found) return json(req, res, 404, { error: 'unknown shape or timetable version' });
    return json(req, res, 200, found.points, 'public, max-age=86400, immutable');
  }

  const [prefix, dir] = MOUNTS.find(([p]) => path.startsWith(p));
  const file = normalize(join(dir, path === '/' ? 'index.html' : path.slice(prefix.length)));
  if (!file.startsWith(dir + sep)) return json(req, res, 404, { error: 'not found' });
  const body = await readFile(file).catch(() => null);
  if (!body) return json(req, res, 404, { error: 'not found' });
  return send(req, res, 200, TYPES[extname(file)] ?? 'application/octet-stream', body,
    prefix.startsWith('/vendor') ? 'public, max-age=86400' : 'no-cache');
}

createServer((req, res) => {
  handle(req, res).catch((e) => {
    const bad = e instanceof URIError;
    if (!bad) console.error(e);
    if (!res.headersSent) json(req, res, bad ? 400 : 500, { error: bad ? 'bad request' : 'internal error' });
    else res.destroy();
  });
}).listen(PORT, () => console.info(`Open http://localhost:${PORT} (demo: http://localhost:${PORT}/?demo=1)`));

const refresh = () => store.refresh().catch((e) => { store.error = e.message; console.error(`Timetable: ${e.message}`); });
refresh();
setInterval(refresh, 3600 * 1000);

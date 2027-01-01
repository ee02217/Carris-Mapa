// The whole backend: static files, route shapes on demand, and live positions.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip, gzipSync } from 'node:zlib';
import { halted } from '../core/notices.js';
import { Alerts } from './alerts.js';
import { CITIES } from './cities.js';
import { DemoFeed, readBundled } from './demo.js';
import { Collector } from './learn.js';
import { LivePoller, LiveState } from './live.js';
import { planData } from './plan.js';
import { Budget, DATA_HEADERS, pageHeaders, visitor } from './protect.js';
import { inForce, lastDay, trainsBetween, upcoming } from './schedule.js';
import { MetroLive } from './metro-live.js';
import { MetroState } from './metro-state.js';
import { Notices } from './notices.js';
import { TimetableStore } from './timetable.js';
import { tramStore } from './trams.js';
import { Views } from './views.js';
import { Visits } from './visits.js';
import { Weather } from './weather.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.PORT ?? 8080);
const ONLY = (process.env.LINES_SHOWN ?? 'all').split(',').map((s) => s.trim()).filter(Boolean);

const DATA = process.env.DATA_DIR ?? join(ROOT, 'data');
const only = ONLY.includes('all') ? null : new Set(ONLY);
// Real travel times are saved only where asked for, because it means asking the operators all day.
const COLLECT = process.env.COLLECT === 'on';
const wanted = (process.env.CITIES ?? 'lisboa,porto').split(',').map((c) => c.trim()).filter((c) => CITIES[c]);

// Each city has its own timetable, poll and demo, all through the same code.
async function open(city) {
  const { timetable, live: source, every, always, demo: file, prefix, name, keepAfterEnd, ahead, metro, ferry, tram, train, fertagus, cm } = CITIES[city];
  const store = new TimetableStore(join(DATA, prefix), timetable, { name, keepAfterEnd });
  const collecting = (dir, always) => (COLLECT ? { always, collector: new Collector(join(dir, 'travel')) } : {});
  const saved = collecting(join(DATA, prefix), always);
  const state = new LiveState({ only, ahead, collector: saved.collector });
  // The demo uses today's network when we have it, and a small bundled one when we do not.
  const bundled = await readBundled(join(ROOT, file));
  const demoStore = { get current() { return store.current ?? bundled; } };
  const demoState = new LiveState({ ahead });
  const demoSource = new DemoFeed({ vehicles: Number(process.env.DEMO_VEHICLES ?? 400) }).source(demoState);
  // The other buses around Lisbon: a second operator with a feed of its own.
  const polled = (dir, { timetable, live, every, always, ahead, spacing, alerts, ...reading }) => {
    const saved = collecting(dir, always);
    const store = new TimetableStore(dir, timetable, reading);
    const state = new LiveState({ ahead, spacing, collector: saved.collector });
    return { store, state, poller: new LivePoller({ store, state, source: live, every, always: saved.always }), alerts: alerts && new Alerts(alerts) };
  };
  // The metro, the ferries, the trains and the trams of Porto have a timetable only, so there is nothing to poll.
  const byTimetable = (dir, source) => ({
    store: source.data ? tramStore(source) : new TimetableStore(join(DATA, prefix, dir), source.timetable, { metro: source, name: source.name }),
    state: new LiveState(), poller: { status: 'timetable', error: null, running: false, watch() {} }, timetableOnly: true,
  });
  return {
    ...(cm && process.env.METROPOLITANA !== 'off' && { cm: polled(join(DATA, prefix, 'cm'), cm) }),
    metro: byTimetable('metro', metro),
    ...(ferry && { ferry: byTimetable('ferry', ferry) }),
    train: byTimetable('train', train),
    ...(fertagus && { fertagus: byTimetable('fertagus', fertagus) }),
    ...(tram && { tram: byTimetable('tram', tram) }),
    live: { store, state, poller: new LivePoller({ store, state, source, every, always: saved.always }) },
    demo: { store: demoStore, state: demoState, poller: new LivePoller({ store: demoStore, state: demoState, source: demoSource }) },
  };
}
const cities = {};
for (const city of wanted) cities[CITIES[city].prefix] = await open(city);

// The same for the demo, whose vehicles are made up but whose sky need not be.
const weathers = Object.fromEntries(wanted.map((city) => {
  const { place, ...sources } = CITIES[city].weather;
  return [CITIES[city].prefix, new Weather(sources, { place })];
}));

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
};
// Only these folders are served, and nothing outside them.
const MOUNTS = [
  ['/vendor/maplibre/', join(ROOT, 'node_modules/maplibre-gl/dist')],
  ['/core/', join(ROOT, 'core')],
  ['/', join(ROOT, 'web')],
];
// The page loads its code from /a/<build>/, where <build> changes with the code itself.
// So browsers and Cloudflare may keep it for good, and an update still arrives at once.
async function fingerprint() {
  const hash = createHash('sha256').update(await readFile(join(ROOT, 'node_modules/maplibre-gl/package.json')));
  for (const dir of ['core', 'web']) {
    for (const name of (await readdir(join(ROOT, dir))).sort()) hash.update(name).update(await readFile(join(ROOT, dir, name)));
  }
  return hash.digest('hex').slice(0, 12);
}
const BUILD = await fingerprint();
const versioned = (html) => html.replace(/(href|src)="\/(vendor\/[^"]+|core\/[^"]+|[\w-]+\.(?:js|css))"/g,
  (_, attribute, file) => `${attribute}="/a/${BUILD}/${/^(vendor|core)\//.test(file) ? '' : 'web/'}${file}"`);

// Files change only when the app is updated, so each is read and compressed once per change.
const files = new Map();
// Both cities use one page. What search engines and shared links read is about its own city.
const forPorto = (html) => html.replaceAll('Olá Bus', 'Olá Bus Porto')
  .replace(/(description" content=")[^"]*/g, '$1Autocarros da STCP ao vivo, num mapa 3D do Porto, com o metro, os comboios urbanos e os elétricos históricos. Live STCP buses on a 3D map of Porto, with the metro, urban trains and the historic trams.')
  .replace('/manifest.json', '/manifest-porto.json');
async function load(file, porto = false) {
  const { mtimeMs } = await stat(file);
  const key = porto ? `${file} porto` : file;
  let known = files.get(key);
  if (known?.mtimeMs !== mtimeMs) {
    let body = await readFile(file);
    if (porto) body = Buffer.from(forPorto(body.toString()));
    if (extname(file) === '.html') body = Buffer.from(versioned(body.toString()));
    files.set(key, (known = { mtimeMs, body, zipped: await promisify(gzip)(body, { level: 9 }) }));
  }
  return known;
}

const budget = new Budget();
const visits = new Visits(join(DATA, 'visits.json'));
const views = new Views(join(DATA, 'views.json'));
const viewing = new Budget({ most: 100, perSecond: 1 / 60 }); // things opened that count for one address: 100, then one a minute. Many phones may share it
const notices = new Notices(join(DATA, 'notices.json'));
const metroState = new MetroState({ recent: () => metroLive.recent() });
const metroLive = new MetroLive({ ask: (what) => metroState.ask(what) });
/** Where the trains are, for the only metro that announces waiting times and only with its key, or null. */
const liveOf = (city, kind) => (city === 'lisboa' && kind === 'metro' && metroState.ready ? metroLive : null);
/** What a city's pages are told: what was switched on by hand, and in Lisbon what the metro says of its lines. */
function noticesOf(city, demo) {
  const byHand = notices.of(city, { demo });
  const timetable = city === 'lisboa' && cities['']?.metro.store.current;
  if (!timetable) return byHand;
  metroState.watch(timetable);
  if (metroState.ready) metroLive.watch(timetable); // so that trains are ready when a page asks for them
  // What was said by hand about the whole metro says more than that its service is silent.
  const now = Date.now() / 1000;
  const told = byHand.some((n) => n.kind === 'metro' && !n.lines && n.from <= now);
  return [...byHand, ...metroState.notices(timetable).filter((n) => !(told && n.reason === 'silent'))];
}
function send(req, res, status, type, body, cache, zipped = null) {
  const headers = {
    'content-type': type, 'cache-control': cache, vary: 'accept-encoding', ...(/^(?:text|image\/svg)/.test(type) ? pageHeaders() : DATA_HEADERS),
  };
  let out = Buffer.from(body);
  if (out.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    out = zipped ?? gzipSync(out, { level: 4 }); // live data is new each time: be quick
    headers['content-encoding'] = 'gzip';
  }
  headers['content-length'] = out.length;
  if (req.method !== 'HEAD') budget.sent(visitor(req), out.length);
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : out);
}
const json = (req, res, status, value, cache = 'no-store') => send(req, res, status, 'application/json', JSON.stringify(value), cache);

const FOREVER = 'public, max-age=86400'; // the address holds the timetable version
const IMMUTABLE = 'public, max-age=31536000, immutable'; // the address holds the version of the code
const network = new WeakMap(); // timetable -> stops and lines, worked out once
const allShapes = new WeakMap(); // timetable -> all its paths, the same

// Live answers are the same for everybody who asks the same thing, so each is made and
// compressed once and then shared. Cloudflare may share them too, for as long as the
// cache header says. See docs/hosting.md.
const LIVE = { keep: 1000, cache: 'public, max-age=2' };
const TRAINS = { keep: 60_000, cache: 'public, max-age=60' };
const NOW = { keep: 3000, cache: 'public, max-age=3' };
const SLOT = 900; // seconds, as in web/metro.js
const PLAN = { keep: 600_000, cache: 'public, max-age=600' };
const ALERTS = { keep: 60_000, cache: 'public, max-age=60' };
const SKY = { keep: 60_000, cache: 'public, max-age=60' };
const TOP = { keep: 60_000, cache: 'public, max-age=60' };
const STOP = { keep: 5000, cache: 'public, max-age=5' };
const pack = (value) => { const body = Buffer.from(JSON.stringify(value)); return { body, zipped: gzipSync(body, { level: 4 }) }; };
const shared = new Map(); // what was asked -> { until, body, zipped }
function share(req, res, key, { keep, cache }, make) {
  const now = Date.now();
  let known = shared.get(key);
  if (!known || known.until <= now) {
    if (shared.size >= 500) for (const [k, v] of shared) if (v.until <= now) shared.delete(k);
    if (shared.size >= 500) shared.clear(); // somebody asks for nonsense: do not grow
    shared.set(key, (known = { until: now + keep, ...pack(make()) }));
  }
  return send(req, res, 200, 'application/json', known.body, cache, known.zipped);
}

async function answer(req, res, url, { store, state, poller, alerts, timetableOnly }, [what, version, id], { place, city, kind }) {
  const told = () => noticesOf(city, kind === 'demo');
  const trainsNow = liveOf(city, kind);
  if (what === 'health') {
    return json(req, res, 200, {
      timetable: store.current?.version ?? null, timetableEnds: (store.current && lastDay(store.current)) || null, timetableError: store.error ?? null,
      live: poller.status, liveError: poller.error, polling: poller.running, vehicles: state.vehicles.size, ...(alerts && { alerts: alerts.known() ? alerts.list.length : null, alertsError: alerts.error }),
      ...(state.collector && { travel: state.collector.known() }), // what was saved of real travel times
      process: { cpu: process.cpuUsage().user / 1e6 + process.cpuUsage().system / 1e6, memory: Math.round(process.memoryUsage().rss / 2 ** 20) }, // seconds, MB
    });
  }
  if (what === 'trains' && timetableOnly) {
    // Trains of one quarter of an hour, by its number since 1970. Only about now, or anybody could make us work.
    const slot = Number(version);
    if (!Number.isInteger(slot) || Math.abs(slot - Date.now() / 1000 / SLOT) > 3) return json(req, res, 404, { error: 'only trains about now' });
    const tt = store.current;
    if (!tt) return json(req, res, 200, { version: null, failed: Boolean(store.error) });
    return share(req, res, `${place} trains ${tt.version} ${slot}`, TRAINS, () => ({
      version: tt.version, inForce: inForce(tt, Date.now() / 1000), now: Boolean(trainsNow), ...trainsBetween(tt, slot * SLOT - 60, (slot + 1) * SLOT + 60),
    }));
  }
  if (what === 'now' && trainsNow) {
    // Trains placed by the waiting times the metro announces. For lines not listed, the timetable is all there is.
    const tt = store.current;
    trainsNow.watch(tt);
    return share(req, res, `${place} now`, NOW, () => trainsNow.trains(tt));
  }
  if (what === 'plan') {
    // The timetable of the hours after this one, for the page to plan trips with. Also only about now.
    const hour = Number(version);
    if (!Number.isInteger(hour) || Math.abs(hour - Date.now() / 3.6e6) > 2) return json(req, res, 404, { error: 'only trips about now' });
    const tt = store.current;
    if (!tt) return json(req, res, 503, { error: 'no timetable yet' });
    return share(req, res, `${place} plan ${tt.version} ${hour}`, PLAN, () => ({ version: tt.version, inForce: tt.services.size === 0 || inForce(tt, hour * 3600), ...planData(tt, hour) }));
  }
  if (what === 'live' && !timetableOnly) {
    await poller.watch();
    // The page sends back what it last had, and gets only what is new since then.
    const [epoch, seq] = (url.searchParams.get('after') ?? '').split('.');
    // Anything it cannot have had from us counts as nothing, or made-up numbers would each cost us a new answer.
    const had = epoch === state.epoch && /^\d{1,15}$/.test(seq ?? '') ? Number(seq) : 0;
    const after = had <= state.seq && had && had >= state.oldest() ? had : 0;
    // Stops and timetables come from the timetable alone, so they work without live data.
    // After a new timetable, positions placed on the old one are no use.
    const version = store.current?.version ?? null;
    const usable = version === state.version;
    return share(req, res, `${place} live ${state.epoch} ${after}`, LIVE, () => ({
      now: Date.now() / 1000, feed: poller.status, fits: !store.current || state.timetableFits(store.current), every: poller.every, // milliseconds between looks at the feed
      notices: told(), metroState: city === 'lisboa' && metroState.heard(), // false: closed metro lines are not known
      version, cursor: usable ? `${state.epoch}.${state.seq}` : '', vehicles: usable ? state.snapshot(after) : [],
    }));
  }
  if (what === 'alerts' && alerts) {
    const tt = store.current;
    if (!tt) return json(req, res, 503, { error: 'no timetable yet' });
    await alerts.watch();
    return share(req, res, `${place} alerts ${tt.version}`, ALERTS, () => alerts.of(tt));
  }
  const tt = store.current;
  if (!tt || tt.version !== version) return json(req, res, 404, { error: 'unknown timetable version' });
  if (what === 'network') {
    if (!network.has(tt)) {
      const names = [...tt.lines.keys()];
      const index = new Map(names.map((n, i) => [n, i]));
      network.set(tt, pack({
        lines: names.map((n) => { const { name, colour } = tt.lines.get(n); return colour === undefined ? [n, name] : [n, name, colour]; }),
        stops: [...tt.stops.values()].map((s) => [s.id, s.name, +s.lat.toFixed(6), +s.lon.toFixed(6), [...s.lines.keys()].map((l) => index.get(l))]),
      }));
    }
    const { body, zipped } = network.get(tt);
    return send(req, res, 200, 'application/json', body, FOREVER, zipped);
  }
  if (what === 'shapes') {
    // Without ids, all paths: one answer that everybody shares, where a choice of ids is hardly ever asked for twice.
    if (!url.searchParams.has('ids')) {
      if (!allShapes.has(tt)) allShapes.set(tt, pack(Object.fromEntries([...tt.shapes].map(([i, s]) => [i, s.packed]))));
      const { body, zipped } = allShapes.get(tt);
      return send(req, res, 200, 'application/json', body, FOREVER, zipped);
    }
    const ids = (url.searchParams.get('ids') ?? '').split(',').slice(0, 100);
    return json(req, res, 200, Object.fromEntries(ids.filter((i) => tt.shapes.has(i)).map((i) => [i, tt.shapes.get(i).packed])), FOREVER);
  }
  if (what === 'line' && tt.lines.has(id)) {
    const { patterns } = tt.lines.get(id);
    return json(req, res, 200, {
      shapes: [...new Set(patterns.map((p) => p.shape).filter(Boolean))], stops: [...new Set(patterns.flatMap((p) => p.stops))],
    }, FOREVER);
  }
  if (what === 'stop' && tt.stops.has(id)) {
    await poller.watch();
    return share(req, res, `${place} stop ${version} ${id}`, STOP, () => {
      const now = Date.now() / 1000;
      trainsNow?.watch(tt);
      const coming = trainsNow ? trainsNow.approaching(tt, id, now) : state.version === tt.version ? state.approaching(tt, id, now) : [];
      const halts = told();
      const scheduled = upcoming(tt, id, coming, now, { halted: (line, t) => halted(halts, kind === 'demo' ? 'live' : kind, line, t) });
      const old = scheduled.some((d) => d.old);
      const order = new Intl.Collator('pt', { numeric: true }).compare;
      return {
        now, timetableFits: !old && state.timetableFits(tt), ...(old && { ended: lastDay(tt) }), coming: coming.slice(0, 12), scheduled,
        lines: [...tt.stops.get(id).lines].map(([line, dests]) => ({ line, dests: [...dests].filter(Boolean) })).sort((a, b) => order(a.line, b.line)),
      };
    });
  }
  if (what === 'vehicle' && !timetableOnly) {
    // Asked only for the vehicle that is open, and again only once it has sent a new position.
    await poller.watch();
    if (state.version !== tt.version || !state.vehicles.has(id)) return json(req, res, 404, { error: 'unknown vehicle' });
    return share(req, res, `${place} vehicle ${version} ${id}`, STOP, () => state.nextStops(tt, id, Date.now() / 1000));
  }
  return json(req, res, 404, { error: 'not found' });
}

async function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(req, res, 405, { error: 'method not allowed' });
  const who = visitor(req);
  if (who && !budget.allows(who)) {
    res.setHeader('retry-after', '10');
    return json(req, res, 429, { error: 'too many requests' });
  }
  const url = new URL(req.url, 'http://x');
  let path = decodeURIComponent(url.pathname);

  if (path === '/api/here') {
    const page = url.searchParams.get('page') ?? '';
    if (!/^\w{8,40}$/.test(page)) return json(req, res, 400, { error: 'bad request' });
    if (req.method === 'GET') {
      const gone = url.searchParams.has('gone');
      if (!gone) visits.seen(page, who, url.searchParams.has('first'));
      const at = url.searchParams.get('at') === 'porto' ? 'porto' : 'lisboa';
      const city = cities[CITIES[at].prefix];
      if (city && visits.pages.has(page)) views.add(at, city, url.searchParams.getAll('opened'), () => !who || viewing.allows(who));
      if (gone) visits.gone(page);
    }
    return json(req, res, 200, visits.counts());
  }
  const top = /^\/api\/(porto\/)?top$/.exec(path);
  if (top) {
    const city = cities[top[1] ?? ''];
    if (!city) return json(req, res, 404, { error: 'this city is turned off' });
    return share(req, res, `${top[1] ?? ''}top`, TOP, () => views.top(top[1] ? 'porto' : 'lisboa', city));
  }
  const sky = /^\/api\/(porto\/)?weather$/.exec(path);
  if (sky) {
    const weather = weathers[sky[1] ?? ''];
    if (!weather) return json(req, res, 404, { error: 'this city is turned off' });
    await weather.watch();
    return share(req, res, `${sky[1] ?? ''}weather`, SKY, () => weather.now());
  }
  const api = /^\/api\/(porto\/)?(demo\/|metro\/|ferry\/|train\/|fertagus\/|tram\/|cm\/)?(.+)$/.exec(path);
  if (api) {
    const city = cities[api[1] ?? ''];
    if (!city) return json(req, res, 404, { error: 'this city is turned off' });
    const kind = api[2]?.slice(0, -1) ?? 'live';
    const source = city[kind];
    if (!source) return json(req, res, 404, { error: 'not found' }); // Porto has no ferries, and the trams of Lisbon are live
    return answer(req, res, url, source, api[3].split('/'), { place: `${api[1] ?? ''}${api[2] ?? ''}`, city: api[1] ? 'porto' : 'lisboa', kind });
  }
  if (path === '/porto/') { res.writeHead(301, { location: `/porto${url.search}` }); return res.end(); }

  const code = /^\/a\/(\w+)\/(?:web(?=\/))?(\/?.+)$/.exec(path);
  if (code) path = code[2].startsWith('/') ? code[2] : `/${code[2]}`;
  const [prefix, dir] = MOUNTS.find(([p]) => path.startsWith(p)) ?? [];
  if (!dir) return json(req, res, 404, { error: 'not found' }); // an address without a path
  const file = normalize(join(dir, path === '/' ? 'index.html' : path === '/porto' ? 'index.html' : path.slice(prefix.length)));
  if (!file.startsWith(dir + sep)) return json(req, res, 404, { error: 'not found' });
  const found = await load(file, path === '/porto').catch(() => null);
  if (!found) return json(req, res, 404, { error: 'not found' });
  return send(req, res, 200, TYPES[extname(file)] ?? 'application/octet-stream', found.body,
    code?.[1] === BUILD ? IMMUTABLE : prefix.startsWith('/vendor') ? FOREVER : 'no-cache', found.zipped);
}

const server = createServer((req, res) => {
  handle(req, res).catch((e) => {
    const bad = e instanceof URIError || e.code === 'ERR_INVALID_URL';
    if (!bad) console.error(e);
    if (!res.headersSent) json(req, res, bad ? 400 : 500, { error: bad ? 'bad request' : 'internal error' });
    else res.destroy();
  });
}).listen(PORT, () => console.info(`Open http://localhost:${PORT} (demo: http://localhost:${PORT}/?demo=1)`));

// Longer than Cloudflare Tunnel keeps an idle connection (90 s), so it never sends a request
// down one that we are just closing. Pages ask every few seconds, so this also saves reconnecting.
server.keepAliveTimeout = 120_000;

// One after the other: reading a timetable is the heaviest thing the server does.
async function refresh() {
  for (const { store } of Object.values(cities).flatMap((c) => [c.live, c.metro, c.ferry, c.train, c.fertagus, c.tram, c.cm]).filter(Boolean)) {
    await store.refresh().catch((e) => { store.error = e.message; console.error(`Timetable: ${e.message}`); });
  }
}
refresh();
setInterval(refresh, 3600 * 1000);
setInterval(() => { visits.save(); views.save(); }, 30_000);
const collected = Object.values(cities).flatMap((c) => [c.live, c.cm]).filter((source) => source?.state.collector);
const saveTravel = () => Promise.all(collected.map(({ state }) => state.collector.save()));
if (COLLECT) {
  const collect = () => { for (const { poller } of collected) poller.collect(); }; // again every morning
  collect();
  setInterval(collect, 60_000);
  setInterval(saveTravel, 300_000);
}
// Stop at once when Docker or Ctrl+C asks, instead of being killed after ten seconds.
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, async () => { visits.save(); views.save(); server.close(); await saveTravel(); process.exit(0); });

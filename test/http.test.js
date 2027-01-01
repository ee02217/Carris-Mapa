// The web server itself, running the bundled demo with the network turned off.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const PORT = 18_000 + (process.pid % 10_000);
const base = `http://localhost:${PORT}`;
let server;
let data;
before(async () => {
  data = await mkdtemp(join(tmpdir(), 'carris-'));
  server = spawn(process.execPath, [
    '--import', 'data:text/javascript,globalThis.fetch=()=>Promise.reject(new Error("no network in tests"))',
    fileURLToPath(new URL('../server/index.js', import.meta.url)),
  ], { env: { ...process.env, PORT, DATA_DIR: data }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => { server.stdout.once('data', resolve); server.once('exit', reject); });
});
after(async () => { const gone = once(server, 'exit'); server.kill(); await gone; await rm(data, { recursive: true, force: true }); });

test('code has a versioned address that may be kept, and the page itself does not', async () => {
  for (const page of ['/', '/porto']) {
    const res = await fetch(base + page);
    assert.equal(res.headers.get('cache-control'), 'no-cache');
    const html = await res.text();
    const files = [...html.matchAll(/(?:href|src)="(\/a\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(files.length >= 4, files.join());
    for (const f of files) {
      const r = await fetch(base + f);
      assert.equal(r.status, 200, f);
      assert.match(r.headers.get('cache-control'), /immutable/);
    }
    // Everything the code imports has to exist under the same version, and be kept too.
    const seen = new Set();
    const follow = async (url) => {
      if (seen.has(url)) return;
      seen.add(url);
      const r = await fetch(url);
      assert.equal(r.status, 200, url);
      assert.match(r.headers.get('cache-control'), /immutable/, url);
      const text = await r.text();
      if (url.includes('/vendor/')) return;
      for (const m of text.matchAll(/^import .*?from '([^']+)'/gm)) await follow(new URL(m[1], url).href);
    };
    await follow(base + files.find((f) => f.endsWith('app.js')));
    assert.ok(seen.size > 10);
    // The page names all of it, so a phone need not find out file by file.
    assert.deepEqual([...seen].map((u) => u.slice(base.length)).filter((u) => !files.includes(u)), []);
  }
  const old = await fetch(`${base}/a/123456789abc/web/app.js`); // from before an update
  assert.deepEqual([old.status, old.headers.get('cache-control')], [200, 'no-cache']);
});

test('nothing outside the served folders can be read, also through a versioned address', async () => {
  for (const path of ['/a/x/..%2f..%2fpackage.json', '/a/x/core/..%2f..%2fserver/index.js', '/..%2fpackage.json']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
});

test('the same question gets one shared answer, each city and the demo have their own', async () => {
  const get = async (path) => { const r = await fetch(base + path); return { cache: r.headers.get('cache-control'), body: await r.json() }; };
  const a = await get('/api/demo/live?after=');
  assert.equal(a.cache, 'public, max-age=2');
  assert.equal(a.body.feed, 'ok');
  assert.ok(a.body.vehicles.length);
  assert.equal(a.body.every, 5000);
  const b = await get('/api/demo/live?after=');
  assert.equal(b.body.now, a.body.now);
  const news = await get(`/api/demo/live?after=${a.body.cursor}`);
  assert.ok(news.body.vehicles.length < a.body.vehicles.length);
  const porto = await get('/api/porto/demo/live?after=');
  assert.notDeepEqual(porto.body.vehicles, a.body.vehicles);
  await new Promise((r) => setTimeout(r, 1100));
  assert.ok((await get('/api/demo/live?after=')).body.now > a.body.now);
  const net = await get('/api/demo/network/demo');
  assert.ok(net.body.stops.length);
  const stop = await get(`/api/demo/stop/demo/${net.body.stops[0][0]}`);
  assert.equal(stop.cache, 'public, max-age=5');
  assert.equal((await get('/api/demo/network/other')).cache, 'no-store');
});

test('the stops ahead are given for a vehicle that is there, and shared like the stops', async () => {
  const live = await (await fetch(`${base}/api/demo/live?after=`)).json();
  const res = await fetch(`${base}/api/demo/vehicle/demo/${live.vehicles[0].id}`);
  assert.deepEqual([res.status, res.headers.get('cache-control')], [200, 'public, max-age=5']);
  const { trip, t, stops } = await res.json();
  assert.ok(trip && t && Array.isArray(stops));
  for (const wrong of ['demo/nobody', `other/${live.vehicles[0].id}`]) assert.equal((await fetch(`${base}/api/demo/vehicle/${wrong}`)).status, 404);
  assert.equal((await fetch(`${base}/api/metro/vehicle/x/y`)).status, 404); // the page knows these from the timetable
});

test('the timetable for planning trips is shared, and only given about now', async () => {
  const hour = Math.floor(Date.now() / 3.6e6);
  const res = await fetch(`${base}/api/demo/plan/${hour}`);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=600');
  const plan = await res.json();
  assert.deepEqual([plan.version, plan.inForce, plan.start], ['demo', true, hour * 3600]);
  assert.ok(plan.patterns.length);
  for (const wrong of [hour + 9, 'x', 0]) assert.equal((await fetch(`${base}/api/demo/plan/${wrong}`)).status, 404);
  assert.equal((await fetch(`${base}/api/plan/${hour}`)).status, 503); // no real timetable in this test
});

test('all paths can be had in one answer, the same as one by one', async () => {
  const res = await fetch(`${base}/api/demo/shapes/demo`);
  assert.deepEqual([res.status, res.headers.get('cache-control')], [200, 'public, max-age=86400']);
  const all = await res.json();
  const ids = Object.keys(all);
  assert.ok(ids.length > 3);
  assert.deepEqual(await (await fetch(`${base}/api/demo/shapes/demo?ids=${ids.slice(0, 2).map(encodeURIComponent)}`)).json(), Object.fromEntries(ids.slice(0, 2).map((i) => [i, all[i]])));
  assert.deepEqual(await (await fetch(`${base}/api/demo/shapes/demo?ids=`)).json(), {});
});

test('Carris Metropolitana answers at its own address, and only in Lisbon', async () => {
  const health = await (await fetch(`${base}/api/cm/health`)).json();
  assert.equal(health.timetable, null); // no network in this test
  assert.equal((await fetch(`${base}/api/porto/cm/health`)).status, 404);
});

test('made-up cursors all get the one full answer', async () => {
  const get = async (after) => (await fetch(`${base}/api/demo/live?after=${after}`)).json();
  const { cursor } = await get('');
  const [epoch] = cursor.split('.');
  const full = await get('');
  // Shared answers have the same time, so equal times mean no new work was done.
  for (const seq of ['-1', '0.5', '1e3', '99999999', 'x', '']) assert.deepEqual(await get(`${epoch}.${seq}`), full, seq);
});

test('pages and code carry the protections, and data the short set', async () => {
  const policy = async (path) => (await fetch(base + path)).headers;
  for (const path of ['/', '/porto', '/app.js', '/vendor/maplibre/maplibre-gl-worker.mjs', '/style.css', '/icon.svg']) {
    const h = await policy(path);
    assert.match(h.get('content-security-policy'), /default-src 'none'.*frame-ancestors 'none'/, path);
    assert.doesNotMatch(h.get('content-security-policy'), /unsafe/, path);
    assert.equal(h.get('x-frame-options'), 'DENY', path);
  }
  const nonce = async () => /'nonce-([^']+)'/.exec((await policy('/')).get('content-security-policy'))[1];
  assert.notEqual(await nonce(), await nonce());
  const h = await policy('/api/demo/live?after=');
  assert.deepEqual([h.get('x-content-type-options'), h.get('content-security-policy')], ['nosniff', null]);
});

test('one visitor who asks far too much is slowed down, and others are not', async () => {
  const ask = (ip) => fetch(`${base}/api/demo/health`, { headers: ip ? { 'cf-connecting-ip': ip } : {} });
  const statuses = [];
  for (let i = 0; i < 16; i++) statuses.push(...await Promise.all(Array.from({ length: 50 }, async () => { const r = await ask('203.0.113.7'); await r.arrayBuffer(); return r.status; })));
  assert.deepEqual([...new Set(statuses)].sort(), [200, 429]);
  assert.ok(statuses.slice(0, 600).every((s) => s === 200));
  const refused = await ask('203.0.113.7');
  if (refused.status === 429) assert.deepEqual([refused.headers.get('cache-control'), refused.headers.get('retry-after')], ['no-store', '10']);
  assert.equal((await ask('203.0.113.8')).status, 200);
  assert.equal((await ask()).status, 200);
});

test('a page that says it is open is a visit, and only once', async () => {
  const say = async (query) => { const r = await fetch(`${base}/api/here${query}`); return [r.status, r.headers.get('cache-control'), await r.json()]; };
  const [status, cache, { here, total, since }] = await say('?page=abcdefgh1&first=1');
  assert.deepEqual([status, cache, here, total], [200, 'no-store', null, 1]); // just started: how many are here is not known yet
  assert.match(since, /^\d{4}-\d\d-\d\d$/);
  assert.equal((await say('?page=abcdefgh1&first=1'))[2].total, 1);
  assert.equal((await say('?page=abcdefgh2'))[2].total, 1); // a reload in the same tab
  for (const wrong of ['', '?page=x', '?page=a%20b%20c%20d%20e']) assert.equal((await say(wrong))[0], 400);
});

test('a notice is switched on and off by a command while the server runs, and by no address', async () => {
  const run = (...args) => promisify(execFile)(process.execPath, [fileURLToPath(new URL('../scripts/notice.js', import.meta.url)), ...args], { env: { ...process.env, PORT, DATA_DIR: data } });
  const told = async (path) => (await (await fetch(`${base}${path}/live?after=`)).json()).notices;
  const later = new Date(Date.now() + 5 * 86400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
  assert.deepEqual(await told('/api/porto'), []);
  await run('on', 'trams-porto', '--until', `${later} 12:00`, '--lines', '1,22');
  await new Promise((r) => setTimeout(r, 2100));
  for (const path of ['/api/porto', '/api/porto/demo']) {
    const [n, ...more] = await told(path);
    assert.deepEqual([n.kind, n.lines, n.reason, n.warn, more.length], ['tram', ['1', '22'], 'strike', false, 0]);
  }
  assert.deepEqual(await told('/api'), []);
  assert.match((await run('list')).stdout, /trams-porto \(1, 22\): strike/);
  // The running server knows its lines, so a wrong one is caught.
  await assert.rejects(run('on', 'trams-porto', '--until', `${later} 12:00`, '--lines', '99'), (e) => /Unknown line: 99/.test(e.stderr));
  for (const wrong of [['on', 'trams-porto'], ['on', 'nobody', '--until', '23:59'], ['on', 'stcp', '--until', '2020-01-01 10:00'], []]) await assert.rejects(run(...wrong));
  assert.equal((await fetch(`${base}/api/notices`, { method: 'POST', body: '[]' })).status, 405);
  await run('off', 'all');
  await new Promise((r) => setTimeout(r, 2100));
  assert.deepEqual(await told('/api/porto'), []);
});

test('opened things count only for a page that is open, and the list is shared', async () => {
  // Porto's trams are the one timetable that needs no network.
  const here = (query) => fetch(`${base}/api/here${query}`);
  const open = '&at=porto&opened=line:tram:1&opened=line:tram:nonsense';
  await here(`?page=stranger1&gone=1${open}`); // never said it was open
  for (let i = 0; i < 4; i++) await here(`?page=opened_${i}aa${open}`);
  await here('?page=opened_4aa');
  await here(`?page=opened_4aa&gone=1${open}`); // closed right after
  const res = await fetch(`${base}/api/porto/top`);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=60');
  const { lines, from } = await res.json();
  assert.match(from, /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual(lines.map(([line, , n]) => [line, n]), [['tram:1', 5]]);
  assert.deepEqual((await (await fetch(`${base}/api/top`)).json()).lines, []);
});

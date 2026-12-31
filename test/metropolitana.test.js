// The buses of Carris Metropolitana. The networks here are synthetic, with made-up values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bindings from 'gtfs-realtime-bindings';
import { parseCsv } from '../core/gtfs-static.js';
import { network, plan } from '../core/planner.js';
import { CITIES, metropolitana } from '../server/cities.js';
import { packPoints } from '../core/shape.js';
import { LiveState } from '../server/live.js';
import { TARGETS } from '../server/notices.js';
import { readTimetable } from '../server/timetable.js';
import { about } from '../web/about.js';
import { Api } from '../web/sources.js';
import { Suburb, suburban } from '../web/suburb.js';
import { zip } from './zip.js';

const noon = Date.parse('2026-12-30T12:00:00Z') / 1000;
const lat = (i) => 38.8 + i * 0.01;
const path = (id) => [0, 1, 2].map((i) => `${id},${lat(i)},-9.1,${i}`).join('\n');
const FILES = {
  'feed_info.txt': 'feed_publisher_name,feed_version\nX,v7\n',
  'routes.txt': 'route_id,route_short_name,route_long_name,route_type\nR,4600,Synthetic,3\n',
  'trips.txt': 'route_id,service_id,trip_id,direction_id,trip_headsign,shape_id\nR,NOW,T1,0,,P1\nR,NOW,T2,0,,P2\nR,LATER,T3,0,,P3\n',
  'calendar_dates.txt': 'service_id,date,exception_type\nNOW,20261230,1\nLATER,20270115,1\n',
  'shapes.txt': `shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n${['P1', 'P2', 'P3'].map(path).join('\n')}\n`,
  'stops.txt': `stop_id,stop_name,stop_lat,stop_lon\nA,First,${lat(0)},-9.1\nB,Last,${lat(2)},-9.1\n`,
  'stop_times.txt': `arrival_time,departure_time,stop_id,stop_sequence,trip_id\n${['T1', 'T2', 'T3'].map((t, i) => `1${i}:00:00,1${i}:00:00,A,1,${t}\n1${i}:10:00,1${i}:10:00,B,2,${t}`).join('\n')}\n`,
};
async function withZip(use) {
  const dir = await mkdtemp(join(tmpdir(), 'cm-'));
  try { await writeFile(join(dir, 'g.zip'), zip(FILES)); await use(join(dir, 'g.zip')); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('of a large timetable only the days around now are read, and equal paths once', () => withZip(async (file) => {
  const few = await readTimetable(file, { days: 4, tolerance: 3, now: noon });
  assert.deepEqual([...few.trips.keys()], ['T1', 'T2']);
  assert.equal(few.version, 'v7-20261230');
  assert.equal(few.shapes.size, 1);
  assert.equal(few.trips.get('T1').pattern, few.trips.get('T2').pattern);
  assert.deepEqual([...few.times], [36000, 36600, 39600, 40200]);
  assert.equal((await readTimetable(file, { days: 4, now: noon + 86400 })).version, 'v7-20261231'); // tomorrow is another timetable
  const all = await readTimetable(file);
  assert.deepEqual([all.trips.size, all.shapes.size, all.version], [3, 3, 'v7']);
}));

test('CSV lines can be left out before they are taken apart, but never the head', async () => {
  const rows = [];
  for await (const r of parseCsv([new TextEncoder().encode('n,id\n1,a\n2,b\n3,a')], (line) => line.endsWith(',a'))) rows.push(r.n);
  assert.deepEqual(rows, ['1', '3']);
});

test('the stop named in the live data is not used, as half of them are old numbers', () => {
  const { FeedMessage } = bindings.transit_realtime;
  const feed = metropolitana(FeedMessage.encode(FeedMessage.fromObject({
    header: { gtfsRealtimeVersion: '2.0', timestamp: noon },
    entity: [{ id: 'e', vehicle: { trip: { tripId: 'T1', routeId: 'R' }, stopId: '060099', timestamp: noon, position: { latitude: 38.8, longitude: -9.1 }, vehicle: { id: 'V' } } }],
  })).finish());
  assert.equal(feed.vehicles[0].trip.tripId, 'T1');
  assert.equal(feed.vehicles[0].stopId, undefined);
});

test('positions that follow too soon are skipped, except when a new trip begins', () => withZip(async (file) => {
  const tt = await readTimetable(file, { days: 4, now: noon });
  const s = new LiveState({ spacing: 25 });
  const send = (t, tripId = 'T1') => s.ingest({ vehicles: [{ entityId: 'e', trip: { tripId, routeId: 'R', directionId: 0 }, position: { latitude: lat((t - noon) / 100), longitude: -9.1 }, timestamp: t, vehicle: { id: 'V' } }] }, tt, t);
  const times = () => s.snapshot()[0].legs.flatMap((l) => l.fixes.map((f) => f[0] - noon));
  for (const t of [0, 19, 38, 57]) send(noon + t);
  assert.deepEqual(times(), [0, 38]);
  send(noon + 65, 'T2');
  assert.equal(times().at(-1), 65);
}));

test('trips are planned over stops with a prefix, mixed with those of another operator', () => {
  const stop = (id, y) => [id, { id, name: id, lat: 38.8 + y, lon: -9.1 }];
  const places = new Map([stop('A', 0), stop('B', 0.05), stop('cm:A', 0.0501), stop('cm:B', 0.1)]);
  const data = { start: 0, stops: ['A', 'B'], patterns: [['1', 'B', null, [0, 1], [[600]], [600, 1800, 3000].map((t) => [t, 0, `t${t}`])]] };
  const n = network([{ data, stopOf: (id) => places.get(id) }, { data, stopOf: (id) => places.get(id), prefix: 'cm:' }]);
  const [way] = plan(n, places.get('A'), places.get('cm:B'), 0);
  assert.deepEqual(way.legs.map((l) => l.line), ['1', 'cm:1']);
});

test('in the page everything of it has a prefix, and switching off puts all away', async () => {
  const real = globalThis.fetch;
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const live = { now: noon, cursor: 'x.1', version: 'v7', feed: 'ok', vehicles: [], every: 20 };
  const answers = { live, network: { lines: [['4600', 'Synthetic']], stops: [['A', 'First', 38.8, -9.1, [0]]] }, stop: { coming: [{ line: '4600', id: 'V' }], scheduled: [{ line: '4600' }], lines: [] } };
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return Response.json(answers[/\/api\/cm\/(\w+)/.exec(url)[1]]);
  };
  try {
    let ready;
    const loaded = new Promise((r) => { ready = r; });
    const s = new Suburb({ base: '/api', use: () => ready(), changed() {} });
    s.set(true);
    await loaded;
    assert.deepEqual([[...s.lines.keys()], [...s.stops.keys()], s.stops.get('cm:A').lines], [['cm:4600'], ['cm:A'], ['cm:4600']]);
    const { coming, scheduled } = await s.api.stop('A');
    assert.deepEqual([coming[0].line, coming[0].id, scheduled[0].line], ['cm:4600', 'cm:V', 'cm:4600']);
    assert.ok(asked.every((u) => u.includes('/api/cm/')));
    s.set(false);
    assert.deepEqual([s.lines.size, s.stops.size, s.feed], [0, 0, null]);
    await new Promise((r) => setTimeout(r, 100));
    const before = asked.length;
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(asked.length, before); // and it asks no more
  } finally { globalThis.fetch = real; delete globalThis.document; }
  assert.deepEqual(['cm:1', '28E', null].map(suburban), [true, false, false]);
});

test('the paths come in one answer, and in groups if that one fails', async () => {
  const real = globalThis.fetch;
  const points = packPoints([[38.8, -9.1], [38.81, -9.1]]);
  const ids = Array.from({ length: 130 }, (_, i) => `P${i}`);
  const load = async (whole, broken) => {
    const asked = [];
    globalThis.fetch = async (url) => {
      asked.push(url);
      if (url.includes('/network/')) return Response.json({ lines: [], stops: [] });
      const some = new URL(url, 'http://x').searchParams.get('ids');
      if (!some && broken) return new Response('', { status: 500 });
      return Response.json(Object.fromEntries((some ? some.split(',') : ids).filter((i) => i !== 'P129').map((i) => [i, points])));
    };
    const api = new Api(false, '/api/cm', whole);
    await api.loadNetwork('v');
    await api.needShapes(ids.slice(0, 129));
    assert.equal([...api.shapes.values()].filter(Boolean).length, 129);
    await api.needShapes(['P129']); // the server has none
    assert.equal(api.shapes.get('P129'), null);
    return asked.filter((u) => u.includes('/shapes/')).length;
  };
  try {
    assert.deepEqual([await load(true, false), await load(true, true), await load(false)], [2, 5, 4]);
  } finally { globalThis.fetch = real; }
});

test('a server that leaves it out is not asked again', async () => {
  const real = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = async () => { asked++; return Response.json({ error: 'not found' }, { status: 404 }); };
  try {
    const s = await new Promise((resolve) => {
      const own = new Suburb({ base: '/api', use() {}, changed: () => resolve(own) });
      own.set(true);
    });
    assert.deepEqual([s.on, s.absent, asked], [false, true, 1]);
  } finally { globalThis.fetch = real; }
});

test('it can have notices of its own, and is credited as its licence asks', () => {
  assert.deepEqual(TARGETS.metropolitana, { city: 'lisboa', kind: 'cm' });
  assert.equal(CITIES.porto.cm, undefined);
  for (const lang of ['pt', 'en']) {
    const links = about(lang).sections.flatMap((s) => s.links ?? []);
    assert.ok(links.some(([name, , words]) => name.includes('Carris Metropolitana') && words));
    assert.ok(links.some(([, address]) => address === 'https://creativecommons.org/licenses/by/4.0/'));
    assert.ok(!JSON.stringify(about(lang, 'porto')).includes('Metropolitana'));
  }
});

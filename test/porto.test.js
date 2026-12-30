// The network here is synthetic. The entity has the fields STCP really sends, with made-up values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { decodeEntities } from '../core/fiware.js';
import { readableName } from '../core/names.js';
import { PathChooser } from '../core/paths.js';
import { buildShape, toLatLon, toMetres } from '../core/shape.js';
import { newestTimetable } from '../server/cities.js';
import { readBundled } from '../server/demo.js';
import { LiveState, towardsNextStop } from '../server/live.js';

const X = 1000;
const Y = toMetres(41.15, -8.61)[1];
const ll = (x, y) => { const [lat, lon] = toLatLon(X + x, Y + y); return { lat, lon }; };
const path = (...points) => buildShape(points.map(([x, y]) => { const { lat, lon } = ll(x, y); return [lat, lon]; }));
const entity = (x, y, t, o = {}) => ({
  id: 'urn:1', type: 'Vehicle',
  annotations: { type: 'Array', value: ['stcp:route:200', 'stcp:nr_turno:na', `stcp:nr_viagem:${o.trip ?? '200_0_1|355|D6|T1|N5'}`, 'stcp:sentido:0'] },
  bearing: { value: 0 }, speed: { value: 7.5 }, fleetVehicleId: { value: o.id ?? '1834' },
  location: { value: { type: 'Point', coordinates: [ll(x, y).lon, ll(x, y).lat] } },
  observationDateTime: { value: new Date(t * 1000).toISOString() },
});

// Two paths, the same for the first kilometre. Then one goes on and the other turns right.
function world() {
  const shapes = new Map([['on', { geometry: path([0, 0], [0, 3000]) }], ['turn', { geometry: path([0, 0], [0, 1000], [2000, 1000]) }]]);
  const pattern = (shape, dest, last, runs, first) => ({
    line: '200', key: '200|0', shape, dest, stops: ['A', 'B', last], at: [0, 900, 2500],
    runs: Array.from({ length: runs }, (_, i) => ({ id: `200_0_1|350|D1|${dest}${i}`, first })),
  });
  const patterns = [pattern('on', 'North', 'N', 5, 0), pattern('turn', 'East', 'E', 2, 3)];
  return {
    version: 'p', shapes, services: new Map(), times: Int32Array.from([36000, 36180, 36480, 36000, 36180, 36480]), trips: new Map(patterns.flatMap((p) => p.runs.map((r) => [r.id, { ...r, pattern: p }]))),
    routes: new Map([['200', '200']]), byDirection: new Map([['200|0', patterns]]), stops: new Map(['A', 'B', 'N', 'E'].map((id) => [id, { id }])),
  };
}

test('both cities keep their own scale, and places come back exactly', () => {
  for (const [lat, lon, metresPerDegree] of [[38.71, -9.14, 86_840], [41.15, -8.61, 83_810]]) {
    const [a, b] = toLatLon(...toMetres(lat, lon));
    assert.ok(Math.abs(a - lat) < 1e-9 && Math.abs(b - lon) < 1e-9);
    const wide = toMetres(lat, lon + 0.01)[0] - toMetres(lat, lon)[0];
    assert.ok(Math.abs(wide * 100 - metresPerDegree) < 100, `${wide * 100}`);
  }
});

test('STCP entities: what is sent, nothing made up, and errors are not empty lists', () => {
  const [v] = decodeEntities([entity(0, 0, 1000)]).vehicles;
  assert.deepEqual(v.trip, { tripId: '200_0_1|355|D6|T1|N5', routeId: '200', directionId: 0 });
  assert.deepEqual([v.timestamp, v.vehicle.id, v.position.speed, 'stopId' in v], [1000, '1834', 7.5, false]);
  const [bare] = decodeEntities([{ id: 'urn:2' }]).vehicles;
  assert.deepEqual([bare.timestamp, bare.position.latitude, bare.trip.routeId, bare.trip.directionId], [undefined, undefined, undefined, undefined]);
  assert.throws(() => decodeEntities({ error: 'TooManyRequests' }), /TooManyRequests/);
});

test('a trip missing from the timetable finds its path as it goes', () => {
  const tt = world();
  const s = new LiveState();
  const at = (x, y, t) => { s.ingest(decodeEntities([entity(x, y, t)]), tt, t + 30); return s.vehicles.get('1834').legs.at(-1); };
  const first = at(0, 300, 1000);
  assert.deepEqual([first.shape, first.dest, first.fixes[0].stop], ['on', 'East / North', 'A']); // still either
  assert.deepEqual(s.approaching(tt, 'B', 1030).map((v) => v.stopsAway), [1]);
  assert.deepEqual(s.approaching(tt, 'N', 1030).map((v) => v.maybe), [true]); // not promised while it may turn off
  assert.deepEqual(s.nextStops(tt, '1834', 1030).stops.map(([id, , maybe]) => [id, maybe]), [['B', undefined], ['N', 1]]);
  at(0, 950, 1060);
  at(500, 1000, 1120);
  const last = at(1100, 1000, 1180);
  assert.deepEqual([last.shape, last.dest, Math.round(last.fixes[0].s)], ['turn', 'East', 2100]);
  assert.deepEqual(s.approaching(tt, 'E', 1210).map((v) => [v.id, v.dest]), [['1834', 'East']]);
});

test('a loop keeps all its stops while a shorter path from the same first stop still fits', () => {
  // Like line 301: it ends where it began, and some trips end halfway.
  const tt = world();
  const loop = path([0, 0], [0, 1000], [1000, 1000], [1000, 0], [0, 0]);
  const pattern = (shape, dest, stops, at, runs) => ({ line: '200', key: '200|0', shape, dest, stops, at, runs: Array.from({ length: runs }, (_, i) => ({ id: `200_0_1|350|D1|${dest}${i}`, first: 0 })) });
  const patterns = [pattern('loop', 'Home', ['A', 'B', 'N', 'A'], [0, 900, 2500, 4000], 5), pattern('half', 'Bee', ['A', 'B'], [0, 900], 1)];
  Object.assign(tt, { shapes: new Map([['loop', { geometry: loop }], ['half', { geometry: path([0, 0], [0, 900]) }]]), times: Int32Array.from([36000, 36180, 36480, 36780]), trips: new Map(), byDirection: new Map([['200|0', patterns]]) });
  const s = new LiveState();
  const ahead = (x, y, t) => { s.ingest(decodeEntities([entity(x, y, t)]), tt, t + 30); return s.nextStops(tt, '1834', t + 30).stops.map(([id, , maybe]) => id + (maybe ? '?' : '')); };
  ahead(0, 100, 940);
  assert.deepEqual(ahead(0, 400, 1000), ['B', 'N?', 'A?']);
  assert.deepEqual(s.approaching(tt, 'A', 1030).map((v) => v.maybe), [true]); // the other path only begins there
  assert.deepEqual(ahead(300, 1000, 1060), ['N', 'A']); // past the end of the shorter one
});

test('off every path is a detour, and one bad position changes nothing', () => {
  const tt = world();
  const c = new PathChooser(tt.byDirection.get('200|0').map((pattern) => ({ pattern, geometry: tt.shapes.get(pattern.shape).geometry })));
  const push = (x, y, t) => c.push({ ...ll(x, y), t });
  push(0, 1500, 0);
  assert.equal(push(400, 1000, 60).pattern.shape, 'on');
  assert.equal(push(0, 2000, 120).pattern.shape, 'on');
  assert.equal(push(-900, 2200, 180).result.mode, 'raw');
  assert.equal(push(0, 2400, 240).result.mode, 'shape');
});

test('says when the timetable is not the one being run', () => {
  const tt = world();
  const fleet = (trip) => decodeEntities(Array.from({ length: 25 }, (_, i) => entity(0, i * 20, 1000, { id: `v${i}`, trip })));
  const s = new LiveState();
  s.ingest(fleet('200_0_1|355|D6|T1|N5'), tt, 1030);
  assert.equal(s.timetableFits(tt), false);
  const known = new LiveState();
  known.ingest(fleet('200_0_1|350|D1|North0'), tt, 1030);
  assert.equal(known.timetableFits(tt), true);
});

test('the newest listed timetable is used, whatever the order', () => {
  const file = (url, last_modified, format = 'ZIP') => ({ url, last_modified, format });
  assert.equal(newestTimetable({ result: { resources: [file('https://x/a', '2026-09-04T11:00:00'), file('https://x/b', '2026-12-16T12:23:05'), file('https://x/c', '2026-11-16T16:47:12'), file('https://x/d', '2027-01-01T00:00:00', 'PDF')] } }), 'https://x/b');
  assert.throws(() => newestTimetable({ result: { resources: [] } }), /No timetable/);
});

test('the bundled Porto demo holds real lines', async () => {
  const tt = await readBundled(fileURLToPath(new URL('../demo/porto.json', import.meta.url)));
  assert.deepEqual([...tt.lines.keys()].sort(), ['200', '500', '600']);
  for (const { lat, lon } of tt.stops.values()) assert.ok(lat > 41 && lat < 41.4 && lon > -8.8 && lon < -8.4);
});

test('names in capitals become readable, and nothing else changes', () => {
  for (const [from, to] of [
    ["AV.ALIADOS - VILA D'ESTE", "Av. Aliados - Vila d'Este"], ['PRAÇA LIBERDADE-MATOSINHOS (MERCADO)', 'Praça Liberdade - Matosinhos (Mercado)'],
    ['H.S.JOÃO - ERMESINDE(EST)VIA MTE PENEDO', 'H.S. João - Ermesinde (Est) via Mte Penedo'], ['1º DE DEZEMBRO', '1º de Dezembro'],
    ['CAMPANHÃ (TIC) - HOSP. S. JOÃO', 'Campanhã (TIC) - Hosp. S. João'], ['CAPELA S.RA SAÚDE', 'Capela S.ra Saúde'], ['D. MANUEL II', 'D. Manuel II'],
    ['CORDOARIA-AEROPORTO (Via MAR Shopping)', 'Cordoaria - Aeroporto (Via Mar Shopping)'], ['Cast. Queijo', 'Cast. Queijo'],
  ]) assert.equal(readableName(from), to);
});

test('how far ahead a vehicle may be estimated', () => {
  const tt = world();
  const pattern = tt.byDirection.get('200|0')[0];
  const next = (s, ahead) => towardsNextStop(tt, { pattern, first: 0 }, { s, t: Date.parse('2026-12-30T10:01:00Z') / 1000 }, { ahead });
  assert.deepEqual(next(450, 1), [900, 90, 0]);
  assert.deepEqual(next(450, 2), [2500, 390, 0]);
  assert.deepEqual(next(1000, 2)[0], 2500); // never past the last stop
  assert.equal(next(2495, 2), null);
});

test('the information panel is about its own city', async () => {
  const { about } = await import('../web/about.js');
  for (const lang of ['pt', 'en']) {
    const [lisbon, porto] = ['lisbon', 'porto'].map((c) => JSON.stringify(about(lang, c)));
    assert.match(lisbon, /Olá Bus.*Carris GTFS/);
    assert.doesNotMatch(lisbon, /STCP/);
    assert.match(porto, /Olá Bus.*dadosabertos/);
    assert.doesNotMatch(porto, /Carris/);
  }
});

// The urban trains of CP. The network here is synthetic, with made-up times.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { toMetres, unpackPoints } from '../core/shape.js';
import { CITIES } from '../server/cities.js';
import { TARGETS } from '../server/notices.js';
import { planData } from '../server/plan.js';
import { departures, trainsBetween } from '../server/schedule.js';
import { readTimetable } from '../server/timetable.js';
import { endsOf, lineOf, stationName, withSkipped } from '../server/trains.js';
import { once, timetabled } from '../web/metro.js';
import { MODELS, PARTS, kindOf } from '../web/models.js';
import { zip } from './zip.js';

test('the line of a train follows from its ends, and only urban trains are shown', () => {
  const line = (...all) => lineOf(...all)?.[0] ?? null;
  assert.equal(line('lisboa', 'U', 'Alverca', 'Sintra'), 'Sintra');
  assert.equal(line('lisboa', 'U', 'Alcantara - Terra', 'Alverca'), 'Azambuja');
  assert.equal(line('lisboa', 'U', 'Sao Pedro do Estoril', 'Cais do Sodre'), 'Cascais');
  assert.equal(line('porto', 'U', 'Ovar', 'Leca do Balio'), 'Leixões');
  assert.equal(line('porto', 'U', 'Ovar', 'Porto Campanha'), 'Aveiro');
  assert.equal(line('lisboa', 'U', 'Coimbra-B', 'Figueira da Foz'), null);
  assert.equal(line('porto', 'U', 'Cais do Sodre', 'Cascais'), null);
  assert.equal(line('porto', 'R', 'Aveiro', 'Coimbra-B'), null);
  assert.deepEqual(endsOf('21-94_2006-94_30007'), ['94_2006', '94_30007']);
});

test('names get their accents back, and nothing else', () => {
  assert.deepEqual(['Porto Sao Bento', 'Alcantara -  Mar', 'Leca do Balio', 'Praias do Sado-A', 'Cais do Sodre'].map(stationName),
    ['Porto São Bento', 'Alcântara - Mar', 'Leça do Balio', 'Praias do Sado-A', 'Cais do Sodré']);
});

test('stations a fast train passes are put back, in both directions', () => {
  const passing = withSkipped([['A', 'B', 'C', 'D'], ['C', 'X', 'D', 'E'], ['A', 'D']]);
  assert.deepEqual(passing(['A', 'C']), ['A', 'B', 'C']);
  assert.deepEqual(passing(['C', 'A']), ['C', 'B', 'A']);
  assert.deepEqual(passing(['A', 'E']), ['A', 'E']); // no train shows the way
  assert.deepEqual(passing(['B', 'C']), ['B', 'C']);
});

const places = { a: ['Porto Sao Bento', 41.14, -8.61], b: ['Contumil', 41.16, -8.60], c: ['Braga', 41.18, -8.61] };
const FILES = {
  'routes.txt': 'route_id,agency_id,route_short_name,route_long_name,route_type,route_color\n21-a-c,CP,U,,109,FFFFFF\n21-c-a,CP,U,,109,FFFFFF\n22-a-c,CP,R,,2,FFFFFF\n',
  'stops.txt': `stop_id,stop_name,stop_lat,stop_lon,parent_station\n${Object.entries(places).map(([id, p]) => `${id},${p.join()},`).join('\n')}\n`,
  'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nW,1,1,1,1,1,0,0,20261201,20271211\n',
  'calendar_dates.txt': 'service_id,date,exception_type\nW,20261225,2\n',
  'trips.txt': 'route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\n21-a-c,W,slow,Braga,,\n21-a-c,W,fast,Braga,,\n21-c-a,W,night,Porto Sao Bento,,\n22-a-c,W,regional,Braga,,\n',
  'stop_times.txt': `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${[
    'slow,08:00:00,08:00:00,a,0', 'slow,08:05:00,08:06:00,b,1', 'slow,08:10:00,08:10:00,c,2',
    'fast,09:00:00,09:00:00,a,0', 'fast,09:07:00,09:07:00,c,1',
    'night,00:30:00,00:30:00,c,0', 'night,00:40:00,00:40:00,a,1',
    'regional,10:00:00,10:00:00,a,0', 'regional,10:09:00,10:09:00,c,1'].join('\n')}\n`,
};
async function timetable() {
  const dir = await mkdtemp(join(tmpdir(), 'cp-'));
  try {
    await writeFile(join(dir, 'g.zip'), zip(FILES));
    return await readTimetable(join(dir, 'g.zip'), { metro: { tracks: {}, lineOf: (...r) => lineOf('porto', ...r) }, name: stationName });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

test('a timetable without paths, lines or accents becomes a line on the map', async () => {
  const tt = await timetable();
  assert.deepEqual([...tt.lines.keys()], ['Braga']);
  assert.deepEqual([...tt.trips.keys()].sort(), ['fast', 'night', 'slow']);
  const [slow, fast] = ['slow', 'fast'].map((id) => tt.trips.get(id).pattern);
  assert.equal(slow.dest, 'Braga');
  assert.equal(slow.shape, fast.shape); // the fast one takes the same tracks, past Contumil
  assert.equal(slow.at[2], fast.at[1]);
  assert.equal(tt.stops.get('a').name, 'Porto São Bento');
  const hour = Date.parse('2026-12-30T08:00:00Z') / 3.6e6;
  assert.deepEqual(planData(tt, hour).patterns.map((p) => [p[0], p[5].length]), [['Braga', 1], ['Braga', 1]]);
});

test('a train at half past midnight runs early on its own day, not a day later', async () => {
  const tt = await timetable();
  const at = (iso) => trainsBetween(tt, Date.parse(iso) / 1000, Date.parse(iso) / 1000 + 60).trains.map((r) => r[0]);
  assert.deepEqual(at('2026-12-28T00:35:00Z'), ['night@20261228']); // Monday
  assert.deepEqual(at('2027-01-02T00:35:00Z'), []); // Saturday: it runs from Monday to Friday
  assert.deepEqual(at('2026-12-25T00:35:00Z'), []); // a holiday
  assert.equal(departures(tt, 'c', Date.parse('2026-12-29T00:20:00Z') / 1000).length, 1);
});

test('the kept tracks are whole, and gentle enough for a railway', () => {
  for (const [city, count] of [['lisboa', 65], ['porto', 86]]) {
    const tracks = JSON.parse(readFileSync(new URL(`../server/tracks/cp-${city}.json`, import.meta.url)));
    assert.equal(Object.keys(tracks).length, count);
    for (const [key, packed] of Object.entries(tracks)) {
      const p = unpackPoints(packed).map((x) => toMetres(...x));
      for (let i = 2; i < p.length; i++) {
        const [h, k] = [[p[i - 2], p[i - 1]], [p[i - 1], p[i]]].map(([a, b]) => Math.atan2(b[1] - a[1], b[0] - a[0]));
        assert.ok(Math.cos(h - k) > 0.7, key);
      }
    }
  }
});

test('a winding railway is drawn without holes, and a second train on it not at all', () => {
  const points = Array.from({ length: 40 }, (_, i) => [41.2 - i * 0.0001, -8.6 + Math.sin(i / 5) * 0.0002]);
  const drawn = once([{ points }, { points: points.slice(5, 30) }], 30, false);
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0].length, 40);
});

test('both cities have trains, a model for them and a notice', () => {
  assert.equal(timetabled('train:Sintra'), 'train');
  assert.equal(kindOf('train:Sintra'), 'train');
  for (const kind of ['train', 'trainPorto']) assert.ok(PARTS[kind].parts.every((p) => MODELS[p.model]));
  for (const city of ['lisboa', 'porto']) {
    assert.ok(CITIES[city].train);
    assert.deepEqual(TARGETS[`trains-${city}`], { city, kind: 'train' });
  }
});

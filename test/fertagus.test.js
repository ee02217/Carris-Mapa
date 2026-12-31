// The trains of Fertagus. The timetable here is synthetic, in the form of the real one, with made-up times.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CITIES } from '../server/cities.js';
import { TARGETS } from '../server/notices.js';
import { trainsBetween } from '../server/schedule.js';
import { readTimetable } from '../server/timetable.js';
import { bare, filterOf, timetabled } from '../web/metro.js';
import { MODELS, PARTS, kindOf } from '../web/models.js';
import { zip } from './zip.js';

const FILES = {
  'routes.txt': 'route_id,agency_id,route_short_name,route_long_name,route_type,route_color\nA_0,15,Fertagus,Lisboa - Setúbal,2,c74f4f\nA_1,15,Fertagus,Lisboa - Coina,2,c74f4f\n',
  'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon\na,Sete-Rios,38.74,-9.16\nb,Pragal,38.66,-9.17\nc,Coina,38.58,-9.05\n',
  'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nDS,1,1,1,1,1,0,0,20261228,20270628\n',
  'calendar_dates.txt': 'service_id,date,exception_type\nDS,20270101,2\n',
  'trips.txt': 'route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\nA_1,DS,t1,Coina,0,s\nA_1,DS,t2,Coina,0,s\n',
  'stop_times.txt': 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt1,10:00:00,10:00:00,a,1\nt1,10:12:00,10:12:00,b,2\nt1,10:30:00,10:30:00,c,3\nt2,24:23:00,24:23:00,a,1\nt2,24:35:00,24:35:00,b,2\nt2,24:56:00,24:56:00,c,3\n',
  'shapes.txt': 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\ns,38.7401,-9.16,1\ns,38.70,-9.19,2\ns,38.6601,-9.17,3\ns,38.62,-9.12,4\ns,38.5801,-9.05,5\n',
};

test('Fertagus keeps its own paths, tidy names and trains after midnight', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fertagus-'));
  try {
    const { name, ...metro } = CITIES.lisboa.fertagus;
    await writeFile(join(dir, 'gtfs.zip'), zip(FILES));
    const tt = await readTimetable(join(dir, 'gtfs.zip'), { metro, name });
    assert.deepEqual([...tt.lines.keys()], ['Fertagus']);
    assert.equal(tt.lines.get('Fertagus').colour, 'c74f4f');
    assert.equal(tt.stops.get('a').name, 'Sete Rios');
    const [pattern] = tt.lines.get('Fertagus').patterns;
    assert.equal(pattern.dest, 'Coina');
    assert.ok(tt.shapes.get(pattern.shape).geometry.length > 20_000); // by way of the bridge, not straight
    assert.ok(pattern.at[0] < pattern.at[1] && pattern.at[1] < pattern.at[2]);
    const at = (iso) => { const t = Date.parse(iso) / 1000; return trainsBetween(tt, t, t + 60).trains.map((r) => r[0].split('@')[0]); };
    assert.deepEqual(at('2026-12-31T10:15:00Z'), ['t1']);
    assert.deepEqual(at('2027-01-01T00:40:00Z'), ['t2']); // still Thursday's service
    assert.deepEqual(at('2027-01-01T10:15:00Z'), []); // a holiday
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('its trains are told apart from those of CP, and share their filter', () => {
  assert.deepEqual([timetabled('fertagus:Fertagus'), filterOf('fertagus:Fertagus'), filterOf('train:Sintra'), filterOf('metro:Azul'), filterOf('28E')], ['fertagus', 'train', 'train', 'metro', null]);
  assert.equal(bare('fertagus:FTStop4'), 'FTStop4');
  assert.equal(kindOf('fertagus:Fertagus'), 'fertagus');
  assert.ok(PARTS.fertagus.parts.every((p) => MODELS[p.model]?.every(Number.isFinite)));
  assert.deepEqual(TARGETS.fertagus, { city: 'lisboa', kind: 'fertagus' });
  assert.equal(CITIES.porto.fertagus, undefined);
});

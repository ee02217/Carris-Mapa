import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bindings from 'gtfs-realtime-bindings';
import { gtfsSeconds, openGtfs, parseCsv } from '../core/gtfs-static.js';
import { zip } from './zip.js';

const { FeedMessage } = bindings.transit_realtime;
const bytes = (s) => new TextEncoder().encode(s);

test('CSV: BOM, CRLF, quotes and a character split across chunks', async () => {
  const src = bytes('\ufeffid,name\r\n1,"Praça ""X"", Lisboa"\r\n\r\n2,\r\n3,"two\nlines"');
  const cut = src.indexOf(0xc3) + 1;
  const rows = [];
  for await (const r of parseCsv([src.subarray(0, cut), src.subarray(cut)])) rows.push(r);
  assert.deepEqual(rows, [
    { id: '1', name: 'Praça "X", Lisboa' }, { id: '2', name: '' }, { id: '3', name: 'two\nlines' },
  ]);
});

test('times: past midnight, blank and malformed', () => {
  assert.equal(gtfsSeconds('25:10:05'), 90605);
  assert.equal(gtfsSeconds(''), null);
  assert.equal(gtfsSeconds('nope'), null);
});

test('bytes after the end of a zip do no harm, and a zip cut off is still refused', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'zip-'));
  try {
    const file = join(dir, 'g.zip');
    const whole = zip({ 'agency.txt': 'agency_id,agency_name\n1,Metro\n', 'stops.txt': 'stop_id\nA\nB\n' });
    const stray = Buffer.from('00000c000c00df0300006ac305000000', 'hex'); // as Porto's metro had them
    for (const extra of [Buffer.alloc(0), stray, Buffer.concat([Buffer.from('PK\x05\x06'), Buffer.alloc(40)])]) { // the last one looks like another end
      await writeFile(file, Buffer.concat([whole, extra]));
      const gtfs = await openGtfs(file);
      const stops = [];
      for await (const { stop_id: id } of gtfs.rows('stops.txt')) stops.push(id);
      assert.deepEqual([gtfs.has('agency.txt'), stops], [true, ['A', 'B']]);
      gtfs.close();
    }
    for (const bad of [whole.subarray(0, -10), whole.subarray(0, 40), Buffer.from('<html>not found</html>'), Buffer.alloc(0)]) {
      await writeFile(file, bad);
      await assert.rejects(openGtfs(file));
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the inspector runs end to end on a synthetic feed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'inspect-'));
  try {
    const lat = (i) => 38.71 + i * 0.001;
    await writeFile(join(dir, 'g.zip'), zip({
      'agency.txt': 'agency_id,agency_name\n1,SYNTHETIC\n',
      'routes.txt': 'route_id,route_short_name,route_long_name,route_type\nR,28E,Synthetic,3\n',
      'trips.txt': 'route_id,service_id,trip_id,direction_id,shape_id\nR,S,T,0,P\n',
      'calendar_dates.txt': 'service_id,date,exception_type\nS,20261229,1\n',
      'shapes.txt': `shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n${[10, 2, 1].map((i) => `P,${lat(i)},-9.13,${i}`).join('\n')}\n`,
      'stops.txt': `stop_id,stop_name,stop_lat,stop_lon\nA,First,${lat(1)},-9.13\n`,
      'stop_times.txt': 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nT,23:59:00,23:59:00,A,1\nT,00:05:00,00:05:00,A,2\n',
    }));
    const gtfs = await openGtfs(join(dir, 'g.zip'));
    assert.ok(gtfs.has('shapes.txt') && !gtfs.has('calendar.txt'));
    gtfs.close();
    await mkdir(join(dir, 'live'));
    for (let i = 0; i < 4; i++) {
      const t = 1767000000 + i * 20;
      await writeFile(join(dir, 'live', `${(t + 5) * 1000}.pb`), FeedMessage.encode(FeedMessage.create({
        header: { gtfsRealtimeVersion: '2.0', timestamp: t },
        entity: [{ id: 'e', vehicle: { trip: { tripId: 'T' }, position: { latitude: lat(3 + i), longitude: -9.13 }, timestamp: t, stopId: 'A', vehicle: { id: 'V' } } }],
      })).finish());
    }
    execFileSync(process.execPath, ['scripts/inspect-feeds.js', '--gtfs', join(dir, 'g.zip'), '--snapshots', join(dir, 'live'), '--out', dir], { cwd: new URL('..', import.meta.url) });
    const r = JSON.parse(await readFile(join(dir, 'report.json')));
    assert.equal(r.timetable.stopTimes.timeGoesBackwardsWithinTrip, 1);
    assert.equal(r.timetable.proofLines['28E'].shapes[0].points, 3);
    assert.equal(r.live.vehicleFixIntervalSeconds.median, 20);
    assert.equal(r.live.tripIdInTimetable, '100.0% (4/4)');
    assert.ok(r.live.metresFromShape.max < 1);
    assert.ok(!('position.bearing' in r.live.fields));
    assert.match(r.live.stopIdMinusVehicleMetres.behindVehicle, /^100/);
  } finally { await rm(dir, { recursive: true }); }
});

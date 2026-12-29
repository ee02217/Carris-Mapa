import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync, crc32 } from 'node:zlib';
import bindings from 'gtfs-realtime-bindings';
import { gtfsSeconds, openGtfs, parseCsv } from '../core/gtfs-static.js';

const { FeedMessage } = bindings.transit_realtime;
const bytes = (s) => new TextEncoder().encode(s);

function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content);
    const body = deflateRawSync(raw);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(8, 4);
    h.writeUInt32LE(crc32(raw), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(raw.length, 18);
    h.writeUInt16LE(name.length, 22);
    const c = Buffer.alloc(16);
    c.writeUInt32LE(offset, 12);
    const l = Buffer.concat([Buffer.from('PK\x03\x04'), h, Buffer.from(name), body]);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00'), h, c.subarray(2), Buffer.from(name)]));
    local.push(l);
    offset += l.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(central.length, 4); end.writeUInt16LE(central.length, 6);
  end.writeUInt32LE(dir.length, 8); end.writeUInt32LE(offset, 12);
  return Buffer.concat([...local, dir, Buffer.from('PK\x05\x06'), end]);
}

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

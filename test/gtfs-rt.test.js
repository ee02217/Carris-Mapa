import test from 'node:test';
import assert from 'node:assert/strict';
import bindings from 'gtfs-realtime-bindings';
import { decodeVehiclePositions } from '../core/gtfs-rt.js';

const { FeedMessage } = bindings.transit_realtime;
const header = { gtfsRealtimeVersion: '2.0', timestamp: 1767000000 };
const encode = (entity) => FeedMessage.encode(FeedMessage.create({ header, entity })).finish();

test('reads what the official library writes', () => {
  const out = decodeVehiclePositions(encode([{
    id: 'e1',
    vehicle: {
      trip: { tripId: 'T1', routeId: '28E', startDate: '20261229', directionId: 1 },
      position: { latitude: 38.7139, longitude: -9.1334, bearing: 270, speed: 4.5, odometer: 1234.5 },
      timestamp: 1767000001, stopId: 'S9', currentStatus: 2, vehicle: { id: 'V7', label: '573' },
    },
  }]));
  assert.equal(out.header.timestamp, 1767000000);
  const [v] = out.vehicles;
  assert.deepEqual(v.trip, { tripId: 'T1', routeId: '28E', startDate: '20261229', directionId: 1 });
  assert.ok(Math.abs(v.position.latitude - 38.7139) < 1e-5);
  assert.ok(Math.abs(v.position.longitude + 9.1334) < 1e-5);
  assert.equal(v.position.bearing, 270);
  assert.equal(v.position.odometer, 1234.5);
  assert.equal(v.stopId, 'S9');
  assert.deepEqual(v.vehicle, { id: 'V7', label: '573' });
  assert.deepEqual(out.unknownFields, {});
});

test('absent fields stay absent and an explicit zero is kept', () => {
  const [a, b] = decodeVehiclePositions(encode([
    { id: 'a', vehicle: { position: { latitude: 38.7, longitude: -9.1 } } },
    { id: 'b', vehicle: { position: { latitude: 38.7, longitude: -9.1, bearing: 0, speed: 0 } } },
  ])).vehicles;
  assert.ok(!('bearing' in a.position) && !('speed' in a.position));
  assert.ok(!('trip' in a) && !('timestamp' in a));
  assert.equal(b.position.bearing, 0);
  assert.equal(b.position.speed, 0);
});

test('unknown fields are counted, not dropped silently', () => {
  const good = encode([]);
  const out = decodeVehiclePositions(Uint8Array.from([...good, 0x98, 0x06, 0x01])); // field 99, varint
  assert.deepEqual(out.unknownFields, { 'feed.99:wire0': 1 });
});

test('deleted entities are ignored', () => {
  assert.equal(decodeVehiclePositions(encode([{ id: 'x', isDeleted: true, vehicle: {} }])).vehicles.length, 0);
});

test('truncated, empty and non-protobuf bodies throw', () => {
  const good = encode([{ id: 'a', vehicle: { stopId: 'S1' } }]);
  assert.throws(() => decodeVehiclePositions(good.subarray(0, good.length - 2)));
  assert.throws(() => decodeVehiclePositions(new Uint8Array()));
  assert.throws(() => decodeVehiclePositions(new TextEncoder().encode('<html>Service unavailable</html>')));
});

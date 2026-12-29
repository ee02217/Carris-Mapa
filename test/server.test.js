import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShape } from '../core/shape.js';
import { LivePoller, LiveState } from '../server/live.js';
import { pathFor } from '../server/timetable.js';

const points = [[38.71, -9.14], [38.72, -9.14]];
const timetable = {
  version: 'v1',
  lines: new Map([['R', '28E'], ['F', '51E'], ['X', '758']]),
  trips: new Map([['T', { shape: 'P', headsign: 'H' }], ['N', { shape: null, headsign: '' }]]),
  byDirection: new Map([['R|0', { shape: 'P', headsign: 'H' }], ['R|1', null]]),
  shapes: new Map([['P', { points, geometry: buildShape(points) }]]),
};
const vehicle = (o = {}) => ({
  entityId: 'e', trip: { tripId: 'T', routeId: 'R', directionId: 0 },
  position: { latitude: 38.711, longitude: -9.14 }, timestamp: 1000, vehicle: { id: 'V' }, ...o,
});

test('unknown trips use route and direction only when that is unambiguous', () => {
  assert.deepEqual(pathFor(timetable, { tripId: 'new', routeId: 'R', directionId: 0 }), { shape: 'P', headsign: 'H', exact: false });
  assert.equal(pathFor(timetable, { tripId: 'new', routeId: 'R', directionId: 1 }).shape, null);
});

test('ghosts, funiculars and vehicles without a position are left out', () => {
  const s = new LiveState();
  s.ingest({ vehicles: [
    vehicle({ vehicle: { id: 'old' }, timestamp: 100 }),
    vehicle({ vehicle: { id: 'lift' }, trip: { tripId: 'q', routeId: 'F' } }),
    vehicle({ vehicle: { id: 'nowhere' }, position: undefined }),
    vehicle(),
  ] }, timetable, 1040);
  assert.deepEqual(s.snapshot().map((v) => v.id), ['V']);
});

test('fixes accumulate, repeats do not, and a trip change starts a leg', () => {
  const s = new LiveState();
  s.ingest({ vehicles: [vehicle()] }, timetable, 1040);
  s.ingest({ vehicles: [vehicle()] }, timetable, 1045);
  s.ingest({ vehicles: [vehicle({ timestamp: 1040, position: { latitude: 38.712, longitude: -9.14 } })] }, timetable, 1080);
  s.ingest({ vehicles: [vehicle({ timestamp: 1080, trip: { tripId: 'N', routeId: 'X', directionId: 0 } })] }, timetable, 1120);
  const [v] = s.snapshot();
  assert.deepEqual(v.legs.map((l) => [l.trip, l.shape, l.fixes.length]), [['T', 'P', 2], ['N', null, 1]]);
  assert.ok(Math.abs(v.legs[0].fixes[1][1] - 222) < 1);
  assert.equal(v.legs[1].fixes[0][1], null);
  s.ingest({ vehicles: [] }, timetable, 1080 + 301);
  assert.equal(s.snapshot().length, 0);
});

test('polling is shared, and stops when nobody is watching', async () => {
  const p = new LivePoller({ store: {}, state: {}, every: 5, idleAfter: 20 });
  let polls = 0;
  p.poll = async () => { polls++; };
  await Promise.all([p.watch(), p.watch(), p.watch()]);
  assert.equal(polls, 1);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(p.running, false);
  const stopped = polls;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(polls, stopped);
});

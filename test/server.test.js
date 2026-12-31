// The network here is synthetic. It is not Carris data, except where the bundled demo copy is named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildShape, offsetFrom, packPoints, pointAt, simplify, stopPositions, toLatLon, toMetres, unpackPoints } from '../core/shape.js';
import { DemoFeed, readBundled } from '../server/demo.js';
import { LivePoller, LiveState, Pace, Stretches, arrival, lateness, nextVisit, runSeconds, towardsNextStop } from '../server/live.js';
import { departures, lisbonSeconds, runsOn, upcoming } from '../server/schedule.js';
import { patternFor } from '../server/timetable.js';

const ll = (x, y) => { const [lat, lon] = toLatLon(x, y); return { lat, lon }; };
const geometry = buildShape([[0, 0], [0, 2000]].map(([x, y]) => toLatLon(x, y)));
const every = { days: Array(7).fill(true), from: '20260101', to: '20271231', exceptions: new Map([['20261225', false]]) };
function world() {
  const pattern = { line: '28E', key: 'R|0', shape: 'P', stops: ['A', 'B', 'C', 'D'], at: [0, 500, 1000, 2000], dest: 'Dee', runs: [] };
  // Two trips: 10:00 and 23:58, each taking 2, 2 and 6 minutes between stops.
  const times = Int32Array.from([36000, 36120, 36240, 36600, 86280, 86400, 86520, 86880]);
  const trips = new Map([['T1', { id: 'T1', pattern, first: 0, service: 'S' }], ['T2', { id: 'T2', pattern, first: 4, service: 'S' }]]);
  pattern.runs.push(...trips.values());
  return {
    version: 'v1', times, trips, routes: new Map([['R', '28E']]), services: new Map([['S', every]]),
    lines: new Map([['28E', { name: 'x', patterns: [pattern] }]]), byDirection: new Map([['R|0', [pattern]]]),
    shapes: new Map([['P', { geometry }]]),
    stops: new Map(pattern.stops.map((id, i) => [id, { id, name: id, ...ll(0, pattern.at[i]), lines: new Map([['28E', new Set(['Dee'])]]) }])),
  };
}
const vehicle = (y, t, o = {}) => {
  const { lat, lon } = ll(0, y);
  return { entityId: 'e', trip: { tripId: 'T1', routeId: 'R', directionId: 0 }, position: { latitude: lat, longitude: lon }, timestamp: t, vehicle: { id: 'V' }, stopId: 'A', ...o };
};
const winter = (h, m = 0, d = '2026-12-29') => Date.parse(`${d}T00:00:00Z`) / 1000 + h * 3600 + m * 60;

test('unknown trips use only the facts all trips of that direction share', () => {
  const tt = world();
  assert.equal(patternFor(tt, { tripId: 'T1' }).first, 0);
  assert.equal(patternFor(tt, { tripId: 'new', routeId: 'R', directionId: 0 }).pattern.dest, 'Dee');
  tt.byDirection.get('R|0').push({ ...tt.byDirection.get('R|0')[0], dest: 'Elsewhere', runs: [] });
  const { pattern } = patternFor(tt, { tripId: 'new', routeId: 'R', directionId: 0 });
  assert.deepEqual([pattern.shape, pattern.dest, pattern.stops], ['P', null, []]);
  assert.equal(patternFor(tt, { tripId: 'new', routeId: 'Q', directionId: 0 }), null);
});

test('ghosts, unknown routes and vehicles without a position are left out', () => {
  const s = new LiveState();
  s.ingest({ vehicles: [
    vehicle(0, 100, { vehicle: { id: 'old' } }), vehicle(0, 1000, { vehicle: { id: 'lift' }, trip: { tripId: 'q', routeId: 'F' } }),
    vehicle(0, 1000, { vehicle: { id: 'nowhere' }, position: undefined }), vehicle(0, 1000),
  ] }, world(), 1040);
  assert.deepEqual(s.snapshot().map((v) => v.id), ['V']);
});

test('a page gets only what is new since its last visit', () => {
  const s = new LiveState();
  const tt = world();
  s.ingest({ vehicles: [vehicle(0, 1000)] }, tt, 1040);
  const first = s.seq;
  s.ingest({ vehicles: [vehicle(0, 1000)] }, tt, 1045);
  assert.equal(s.seq, first);
  assert.deepEqual(s.snapshot(first), []);
  s.ingest({ vehicles: [vehicle(200, 1040), vehicle(0, 990)] }, tt, 1080);
  const [v] = s.snapshot(first);
  assert.deepEqual(v.legs[0].fixes.map((f) => [f[0], Math.round(f[1])]), [[1040, 200]]);
  assert.equal(s.snapshot(0)[0].legs[0].fixes.length, 2);
  s.ingest({ vehicles: [] }, tt, 1040 + 301);
  assert.equal(s.snapshot().length, 0);
});

test('vehicles heading to a stop: order, passed stops and estimates', () => {
  const tt = world();
  const s = new LiveState();
  s.ingest({ vehicles: [vehicle(250, 1000), vehicle(700, 1000, { vehicle: { id: 'W' } })] }, tt, 1040);
  const c = s.approaching(tt, 'C', 1040);
  assert.deepEqual(c.map((v) => [v.id, v.stopsAway, v.eta]), [['W', 1, 1000 + 72], ['V', 2, 1000 + 60 + 120]]);
  assert.deepEqual(s.approaching(tt, 'B', 1040).map((v) => v.id), ['V']);
  assert.deepEqual([c[0].ends, s.approaching(tt, 'D', 1040)[0].ends], [false, true]);
  assert.deepEqual(s.approaching(tt, 'C', 1000 + 241), []); // too old to promise anything
});

test('the stops ahead of a vehicle get the same times as the stops themselves', () => {
  const tt = world();
  const s = new LiveState();
  s.ingest({ vehicles: [vehicle(250, 1000)] }, tt, 1040);
  const ahead = s.nextStops(tt, 'V', 1040);
  assert.deepEqual([ahead.trip, ahead.t, ahead.stops.map(([id]) => id)], ['T1', 1000, ['B', 'C', 'D']]);
  for (const [id, eta] of ahead.stops) assert.equal(s.approaching(tt, id, 1040)[0].eta, eta);
  assert.deepEqual(s.nextStops(tt, 'V', 1241).stops, [['B', null], ['C', null], ['D', null]]); // too old to promise anything
  assert.equal(s.nextStops(tt, 'nobody', 1040), null);
});

test('off its route the stops ahead are known from the last one, without times', () => {
  const tt = world();
  const s = new LiveState();
  const { lat, lon } = ll(900, 800);
  s.ingest({ vehicles: [vehicle(0, 1000, { position: { latitude: lat, longitude: lon }, stopId: 'B' })] }, tt, 1040);
  assert.deepEqual(s.nextStops(tt, 'V', 1040).stops, [['C', null], ['D', null]]);
});

test('a vehicle waiting to leave is expected after its departure, not at once', () => {
  const tt = world();
  const s = new LiveState();
  const t = winter(9, 50);
  s.ingest({ vehicles: [vehicle(0, t)] }, tt, t + 40);
  assert.deepEqual(s.nextStops(tt, 'V', t + 40).stops, [['B', winter(10, 2)], ['C', winter(10, 4)], ['D', winter(10, 10)]]);
  assert.equal(s.approaching(tt, 'C', t + 40)[0].eta, winter(10, 4));
});

test('a vehicle driving against its trip is promised at no stop, until it drives on', () => {
  const tt = world();
  const s = new LiveState();
  [1900, 1700, 1500, 1300].forEach((y, i) => s.ingest({ vehicles: [vehicle(y, 1000 + i * 40)] }, tt, 1040 + i * 40));
  assert.deepEqual(s.nextStops(tt, 'V', 1160), { trip: 'T1', t: 1120, stops: [], against: true });
  assert.deepEqual(s.approaching(tt, 'D', 1160), []);
  [1500, 1700].forEach((y, i) => s.ingest({ vehicles: [vehicle(y, 1160 + i * 40)] }, tt, 1200 + i * 40));
  assert.deepEqual(s.nextStops(tt, 'V', 1240).stops.map(([id]) => id), ['D']);
  // Many only drive to where their trip begins. There they are believed again.
  [1500, 1300, 1000, 700, 400, 200, 10].forEach((y, i) => s.ingest({ vehicles: [vehicle(y, 1240 + i * 40)] }, tt, 1280 + i * 40));
  assert.deepEqual(s.nextStops(tt, 'V', 1520).stops.map(([id]) => id), ['B', 'C', 'D']);
});

test('a stop visited twice counts the next visit; without a path the last stop is used', () => {
  const p = { stops: ['A', 'B', 'A', 'C'], at: [0, 500, 1000, 2000] };
  assert.deepEqual(nextVisit(p, { s: 600 }, 'A'), { index: 2, stopsAway: 1 });
  assert.equal(nextVisit(p, { s: 1100 }, 'A'), null);
  assert.deepEqual(nextVisit({ stops: ['A', 'B', 'C'], at: null }, { s: null, stop: 'A' }, 'C'), { index: 2, stopsAway: 2 });
  assert.equal(nextVisit({ stops: ['A', 'B', 'C'], at: null }, { s: null, stop: null }, 'C'), null);
});

test('arrivals follow how long the last vehicles took on each stretch, and forget it with time', () => {
  const tt = world();
  const leg = { pattern: tt.byDirection.get('R|0')[0], first: 0 };
  const t = winter(10, 1);
  const fix = { s: 250, t }; // halfway from A to B, with two minutes planned for each of the next two stretches
  const stretches = new Stretches();
  stretches.now = t;
  assert.equal(arrival(tt, leg, fix, 2, 1, stretches) - t, 180); // nothing known: the timetable
  stretches.learn([{ from: 'B', to: 'C', seconds: 420 }]); // a jam, whatever the line of the vehicle in it
  assert.equal(arrival(tt, leg, fix, 1, 1, stretches) - t, 60);
  assert.equal(arrival(tt, leg, fix, 2, 1, stretches) - t, 380); // 60 + (half of 120 + 420) / 1.5
  assert.equal(arrival(tt, leg, fix, 2, 1) - t, 180);
  stretches.now += 12 * 3600;
  assert.equal(arrival(tt, leg, fix, 2, 1, stretches) - t, 180);
  stretches.learn([{ from: 'B', to: 'C', seconds: 90_000 }]); // one that broke down does not count in full
  assert.equal(arrival(tt, leg, fix, 2, 1, stretches) - t, 500);
});

test('one vehicle in a jam makes the next one, of any trip, later on the same stretch', () => {
  const tt = world();
  const state = new LiveState();
  const drive = (id, fixes) => fixes.forEach(([y, s]) => state.ingest({ vehicles: [vehicle(y, winter(10) + s, { vehicle: { id } })] }, tt, winter(10) + s));
  drive('V', [[450, 0], [550, 30], [600, 130], [700, 230], [950, 330], [1050, 360]]);
  drive('W', [[300, 400]]);
  const eta = (stop) => state.approaching(tt, stop, winter(10) + 400).find((v) => v.id === 'W').eta - winter(10) - 400;
  assert.ok(eta('C') > 48 + 200 && eta('C') < 48 + 330, String(eta('C'))); // the timetable says 168
});

test('towards the next stop: distance, pace, and waiting for departure', () => {
  const tt = world();
  const leg = { pattern: tt.byDirection.get('R|0')[0], first: 0 };
  assert.deepEqual(towardsNextStop(tt, leg, { s: 250, t: winter(10, 1) }), [500, 60, 0]);
  assert.deepEqual(towardsNextStop(tt, leg, { s: 495, t: winter(10, 2) }), [1000, 121, 0]); // B counts as reached
  assert.deepEqual(towardsNextStop(tt, leg, { s: 5, t: winter(9, 57) }), [500, 119, 180]); // leaves at 10:00
  assert.equal(towardsNextStop(tt, leg, { s: 1990, t: winter(10, 9) }), null); // end of the trip
  // The 23:58 trip, still at its first stop just before and just after midnight.
  assert.equal(towardsNextStop(tt, { ...leg, first: 4 }, { s: 5, t: winter(23, 57) })[2], 60);
  assert.equal(towardsNextStop(tt, { ...leg, first: 4 }, { s: 5, t: winter(24, 1) })[2], 0);
});

test('pace: learnt from real driving, blended with the timetable, and forgotten with time', () => {
  const tt = world();
  const leg = { pattern: tt.byDirection.get('R|0')[0], first: 0, line: '28E' };
  const pace = new Pace();
  pace.age(0);
  assert.equal(pace.of('28E'), 1);
  // 250 m to 500 m is planned to take 60 s; vehicles do it in 45 s.
  for (let i = 0; i < 100; i++) pace.learn(tt, leg, { s: 250, t: 0 }, { s: 500, t: 45 });
  assert.ok(pace.of('28E') > 0.75 && pace.of('28E') < 0.85, String(pace.of('28E')));
  assert.ok(pace.of('other line') < 0.85); // a line without its own data follows the rest
  const before = pace.all.plan;
  pace.learn(tt, leg, { s: 0, t: 0 }, { s: 0, t: 60 }); // waiting at the start
  pace.learn(tt, leg, { s: 600, t: 0 }, { s: 300, t: 30 }); // backwards
  assert.equal(pace.all.plan, before);
  pace.age(36000);
  assert.ok(pace.of('28E') > 0.99);
});

test('a circular line waiting to leave is placed at its start, not its end', () => {
  const tt = world();
  const pattern = tt.byDirection.get('R|0')[0];
  const ring = buildShape([[0, 0], [0, 600], [600, 600], [600, 0], [0, 0]].map(([x, y]) => toLatLon(x, y)));
  tt.shapes.set('P', { geometry: ring });
  pattern.at = [0, 600, 1200, 2400];
  const s = new LiveState();
  const t = winter(9, 58); // leaves at 10:00
  s.ingest({ vehicles: [vehicle(-4, t), vehicle(-4, t + 30)] }, tt, t + 40);
  assert.ok(s.snapshot()[0].legs[0].fixes.every((f) => f[1] < 100));
  const late = new LiveState();
  late.ingest({ vehicles: [vehicle(-4, winter(10, 11))] }, tt, winter(10, 11));
  assert.ok(late.snapshot()[0].legs[0].fixes[0][1] > 2300); // due at the end by now
});

test('no estimate where the timetable has no real times', () => {
  const tt = world();
  tt.times.fill(33000);
  const pattern = tt.byDirection.get('R|0')[0];
  assert.equal(runSeconds(tt, { pattern, first: 0 }, { s: 100 }, 2, 0), null);
});

test('departures: calendar, exceptions, last stop, and trips running past midnight', () => {
  const tt = world();
  assert.equal(lisbonSeconds(winter(10)), 36000);
  assert.equal(lisbonSeconds(Date.parse('2026-07-01T09:00:00Z') / 1000), 36000); // summer time
  assert.deepEqual(departures(tt, 'B', winter(9, 50)).map((d) => d.t), [winter(10, 2)]);
  assert.deepEqual(departures(tt, 'D', winter(9, 50)), []); // everybody gets off there
  // At 00:01 on the 30th, the 23:58 trip of the 29th is still to reach C at 00:02.
  assert.deepEqual(departures(tt, 'C', winter(24, 1)).map((d) => d.t), [winter(24, 2)]);
  assert.deepEqual(departures(tt, 'B', winter(9, 50, '2026-12-25')), []);
  assert.equal(runsOn({ ...every, days: Array(7).fill(false) }, '20261229'), false);
});

test('the timetable list leaves out what live data already covers', () => {
  const tt = world();
  const now = winter(9, 50);
  assert.equal(upcoming(tt, 'B', [], now).length, 1);
  assert.equal(upcoming(tt, 'B', [], now, { halted: (line) => line === '28E' }).length, 0); // on strike
  assert.equal(upcoming(tt, 'B', [{ trip: 'T1', line: '28E', dest: 'Dee', eta: now + 60 }], now).length, 0);
  assert.equal(upcoming(tt, 'B', [{ trip: 'unknown', line: '28E', dest: 'Dee', eta: winter(10, 3) }], now).length, 0);
});

test('stops are placed on the right pass of a street used both ways', () => {
  const shape = buildShape([[0, 0], [1000, 0], [1000, 8], [0, 8]].map(([x, y]) => toLatLon(x, y)));
  const at = stopPositions(shape, [ll(100, 2), ll(800, 3), ll(700, 5), ll(100, 5)]);
  assert.deepEqual(at.map(Math.round), [100, 800, 1308, 1908]);
  assert.equal(stopPositions(shape, [ll(0, 900)]), null);
});

test('simplifying moves the path by at most the tolerance, and packing is exact to 0.1 m', () => {
  const points = Array.from({ length: 200 }, (_, i) => toLatLon(i * 10, 80 * Math.sin(i / 9)));
  const fewer = simplify(points, 1);
  assert.ok(fewer.length < 120);
  const back = unpackPoints(packPoints(fewer));
  const shape = buildShape(back);
  for (const [lat, lon] of points) assert.ok(offsetFrom(shape, ...toMetres(lat, lon)) < 1.1);
  back.forEach((p, i) => assert.ok(Math.abs(p[0] - fewer[i][0]) < 6e-7));
});

test('the bundled demo runs without Carris, on its routes, through the live code', async () => {
  const tt = await readBundled(fileURLToPath(new URL('../demo/timetable.json', import.meta.url)));
  assert.deepEqual([...tt.lines.keys()].sort(), ['15E', '28E', '736']);
  const state = new LiveState();
  const demo = new DemoFeed({ vehicles: 30 });
  const real = Date.now;
  let now = 1_800_000_000;
  Date.now = () => now * 1000;
  try {
    const source = demo.source(state);
    for (let i = 0; i < 60; i++, now += 20) state.ingest(source(tt), tt, now);
  } finally { Date.now = real; }
  assert.ok(state.vehicles.size >= 28);
  const fixes = state.snapshot().flatMap((v) => v.legs.flatMap((l) => l.fixes));
  assert.ok(fixes.filter((f) => f[1] != null).length / fixes.length > 0.9);
  const near = [...tt.stops.keys()].some((id) => state.approaching(tt, id, now).length);
  assert.ok(near);
  assert.ok(pointAt(tt.shapes.values().next().value.geometry, 0));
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

test('departures follow the clock on the day the clocks change', () => {
  const tt = world();
  // 28 March 2027: 01:00 becomes 02:00, so 10:02 in Lisbon is 09:02 UTC.
  const at = (time) => Date.parse(`2027-03-28T${time}Z`) / 1000;
  assert.deepEqual(departures(tt, 'B', at('00:10:00'), 36000).map((d) => d.t).filter((x) => x > at('08:00:00')), [at('09:02:00')]);
  assert.deepEqual(departures(tt, 'B', at('08:50:00')).map((d) => d.t), [at('09:02:00')]);
});

test('status: starting, one failure, a real outage, and a feed that stands still', async () => {
  const store = { current: null, error: null };
  const state = new LiveState();
  let feed = { vehicles: [vehicle(100, Date.now() / 1000 - 30)] };
  const p = new LivePoller({ store, state, log: { error() {} }, source: async () => { if (!feed) throw new Error('down'); return feed; } });
  await p.poll();
  assert.deepEqual([p.status, p.failures], ['starting', 0]);
  store.current = world();
  await p.poll();
  assert.equal(p.status, 'ok');
  feed = null;
  await p.poll();
  assert.equal(p.status, 'ok');
  p.lastOk -= 31_000;
  assert.equal(p.status, 'down');
  feed = { vehicles: [] };
  await p.poll();
  assert.equal(p.status, 'ok');
  state.newest -= 200;
  assert.equal(p.status, 'frozen');
});

test('a failing feed is asked less often, and recovers', async () => {
  let fail = true;
  const p = new LivePoller({
    store: { current: world() }, state: new LiveState(), every: 5, idleAfter: 150, log: { error() {} },
    source: async () => { if (fail) throw new Error('down'); return { vehicles: [] }; },
  });
  let calls = 0;
  const { source } = p;
  p.source = () => { calls++; return source(); };
  await p.watch();
  assert.equal(p.error, 'down');
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(calls <= 5, `${calls} calls`);
  fail = false;
  await p.poll();
  assert.deepEqual([p.error, p.failures], [null, 0]);
});

test('late or early: measured at the GPS time, and unknown rather than guessed', () => {
  const tt = world();
  const pattern = tt.byDirection.get('R|0')[0];
  const of = (trip, s, t, late) => lateness(tt, { of: trip, pattern, first: trip === 'T2' ? 4 : 0, late }, { s, t });
  assert.equal(of('T1', 250, winter(10, 1)), 0); // halfway from A (10:00) to B (10:02)
  assert.equal(of('T1', 750, winter(10, 10)), 420);
  assert.equal(of('T1', 1500, winter(10, 5)), -120);
  assert.equal(of('T1', 5, winter(9, 50)), null); // waiting to leave
  assert.equal(of('T1', 200, winter(9, 50)), null); // the same, a little further on
  assert.equal(of('T1', 0, winter(10, 8)), 480); // should have left
  assert.equal(of('T1', 1995, winter(10, 40), 120), 120); // arrived: as it was, however long it stands there
  assert.equal(of('T1', 1995, winter(10, 40)), null);
  assert.equal(of('T2', 750, winter(24, 7)), 360); // 00:07, on yesterday's service day
  assert.equal(of('T1', 750, winter(14)), null); // hours off: not really this trip
  assert.equal(of('T1', 750, winter(10, 3, '2026-12-25')), null); // does not run that day
  assert.equal(lateness(tt, { of: 'new', pattern, first: null }, { s: 750, t: winter(10, 3) }), null);
});

test('the page and the stops are told how late a vehicle is, until it leaves its route', () => {
  const tt = world();
  const s = new LiveState();
  const t = winter(10, 10);
  s.ingest({ vehicles: [vehicle(750, t)] }, tt, t + 40);
  assert.ok(Math.abs(s.snapshot()[0].legs[0].late - 420) < 3);
  assert.ok(Math.abs(s.approaching(tt, 'D', t + 40)[0].late - 420) < 3);
  const { lat, lon } = ll(900, 800);
  s.ingest({ vehicles: [vehicle(0, t + 40, { position: { latitude: lat, longitude: lon } })] }, tt, t + 80);
  assert.equal(s.snapshot()[0].legs[0].late, null);
});

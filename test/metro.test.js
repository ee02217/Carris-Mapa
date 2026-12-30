import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { toMetres, unpackPoints } from '../core/shape.js';
import { inForce, trainsBetween } from '../server/schedule.js';
import { alongTracks } from '../server/tracks.js';
import { placeOf, stopsLeft } from '../web/metro.js';

const pattern = { at: [0, 1000, 2500], stops: ['A', 'B', 'C'], line: 'Az', dest: 'C', shape: 's' };

test('a train stands at stations, moves between them, and is gone outside its trip', () => {
  const row = ['x', 0, 10_000, 0, 0, 100, 130, 300, 300]; // arrival and departure at each stop
  assert.equal(placeOf(pattern, row, 9_960), null);
  assert.deepEqual(placeOf(pattern, row, 9_980), { s: 0, from: 0, to: 0, moving: false });
  assert.equal(placeOf(pattern, row, 10_050).s, 500);
  assert.deepEqual(placeOf(pattern, row, 10_115), { s: 1000, from: 1, to: 1, moving: false });
  assert.equal(placeOf(pattern, row, 10_310).s, 2500);
  assert.equal(placeOf(pattern, row, 10_331), null);
});

test('the stations ahead come with their timetabled arrivals', () => {
  const row = ['x', 0, 10_000, 0, 0, 100, 130, 300, 300];
  assert.deepEqual(stopsLeft(pattern, row, 1), [['B', 10_100], ['C', 10_300]]);
  assert.deepEqual(stopsLeft(pattern, row, 3), []);
});

test('with one time per station the train arrives a little before it, and never goes back', () => {
  const row = ['x', 0, 0, 0, 0, 120, 120, 300, 300];
  assert.equal(placeOf(pattern, row, 105).moving, false);
  assert.equal(placeOf(pattern, row, 105).s, 1000);
  let last = 0;
  for (let time = 0; time <= 300; time++) { const { s } = placeOf(pattern, row, time); assert.ok(s >= last); last = s; }
  assert.equal(last, 2500);
});

test('only trains of the right day and time are listed, also after midnight', () => {
  const services = new Map([['wed', { days: [false, false, false, true, false, false, false], from: '20261201', to: '20261231', exceptions: new Map() }]]);
  const times = Int32Array.from([8 * 3600, 8 * 3600 + 100, 8 * 3600 + 300, 86400 + 600, 86400 + 700, 86400 + 900]);
  const trips = new Map([['early', { id: 'early', pattern, first: 0, service: 'wed' }], ['late', { id: 'late', pattern, first: 3, service: 'wed' }]]);
  const tt = { services, times, leaves: times, trips };
  const at = (iso) => { const t = Date.parse(iso) / 1000; return trainsBetween(tt, t, t + 60).trains.map((r) => r[0]); };
  assert.deepEqual(at('2026-12-30T08:01:00Z'), ['early@20261230']);
  assert.deepEqual(at('2026-12-31T00:11:00Z'), ['late@20261230']); // Thursday, but still Wednesday's service
  assert.deepEqual(at('2026-12-31T08:01:00Z'), []);
  assert.equal(inForce(tt, Date.parse('2026-12-31T12:00:00Z') / 1000), true);
  assert.equal(inForce(tt, Date.parse('2027-01-01T12:00:00Z') / 1000), false);
});

test('a path follows the tracks where they are known, in both directions', () => {
  const stops = [{ id: 'A', lat: 38.7, lon: -9.1 }, { id: 'B', lat: 38.71, lon: -9.1 }, { id: 'C', lat: 38.72, lon: -9.1 }];
  const path = stops.map((s) => [s.lat, s.lon]);
  const tracks = { 'A|B': [38700000, -9100000, 5000, 2000, 5000, -2000] }; // bends to the east
  assert.deepEqual(alongTracks(path, stops, tracks).map((p) => p[1]), [-9.1, -9.098, -9.1, -9.1, -9.1]);
  assert.deepEqual(alongTracks([...path].reverse(), stops, tracks).map((p) => p[1]), [-9.1, -9.1, -9.1, -9.098, -9.1]);
});

test('every kept stretch of track is whole, with no long gaps', () => {
  for (const [city, count] of [['lisboa', 52], ['porto', 84]]) {
    const tracks = JSON.parse(readFileSync(new URL(`../server/tracks/${city}.json`, import.meta.url)));
    assert.equal(Object.keys(tracks).length, count);
    for (const packed of Object.values(tracks)) {
      const points = unpackPoints(packed).map((p) => toMetres(...p));
      assert.ok(points.length >= 2);
      for (let i = 1; i < points.length; i++) assert.ok(Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]) < 2500);
    }
  }
});

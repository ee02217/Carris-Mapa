import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITIES } from '../server/cities.js';
import { fromBerths } from '../server/tracks.js';
import { bare, once, placeOf, timetabled } from '../web/metro.js';

test('ferry lines and terminals are told apart from metro and buses with the same number', () => {
  assert.deepEqual(['ferry:5', 'metro:5', '5', null].map(timetabled), ['ferry', 'metro', null, null]);
  assert.equal(bare('ferry:CA'), 'CA');
  assert.ok(CITIES.lisboa.ferry);
  assert.equal(CITIES.porto.ferry, undefined);
});

test('a boat waits at the pier for a minute, and moves only between terminals', () => {
  const waits = { end: 60, stop: 60 };
  const pattern = { at: [0, 2000, 4000] };
  const row = ['x', 0, 10_000, 0, 0, 600, 600, 1200, 1200];
  assert.equal(placeOf(pattern, row, 9_939, waits), null);
  assert.equal(placeOf(pattern, row, 9_941, waits).moving, false);
  assert.equal(placeOf(pattern, row, 10_539, waits).moving, true);
  assert.deepEqual(placeOf(pattern, row, 10_541, waits), { s: 2000, from: 1, to: 1, moving: false });
  assert.equal(placeOf(pattern, row, 11_261, waits), null);
});

test('a way back, or the shared part of a round trip, is drawn once', () => {
  const [a, b, c, d] = [[38.70, -9.14], [38.68, -9.13], [38.65, -9.10], [38.65, -9.08]];
  const drawn = once([{ points: [a, b, c] }, { points: [c, [38.68001, -9.13001], a] }, { points: [a, b, c, d] }]);
  assert.deepEqual(drawn, [[a, b, c], [c, d]].map((l) => l.map(([lat, lon]) => [lon, lat])));
});

test('a crossing begins and ends at the berth, not at the terminal building', () => {
  const stops = [{ id: '6', lat: 38.688, lon: -9.148 }];
  assert.deepEqual(fromBerths([[38.688, -9.148], [38.7, -9.14]], stops, { 6: [38.6884, -9.1479] }), [[38.6884, -9.1479], [38.7, -9.14]]);
  assert.deepEqual(fromBerths([[38.688, -9.148]], stops, {}), [[38.688, -9.148]]);
});

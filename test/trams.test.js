import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITIES } from '../server/cities.js';
import { planData } from '../server/plan.js';
import { departures, trainsBetween } from '../server/schedule.js';
import { startsOf, tramStore } from '../server/trams.js';
import { unpackPoints } from '../core/shape.js';
import { bare, once, timetabled } from '../web/metro.js';
import { kindOf } from '../web/models.js';

const tt = tramStore(CITIES.porto.tram).current;
const unix = (iso) => Date.parse(iso) / 1000;
const leaving = (stop, iso, line, within = 3600) => departures(tt, stop, unix(iso), within).filter((d) => d.line === line)
  .map((d) => new Date(d.t * 1000).toISOString().slice(11, 16)); // Lisbon is on UTC in winter

test('starts are written one by one or as every so many minutes', () => {
  assert.deepEqual(startsOf(['10:00', '09:00-09:40/20']).map((s) => s / 60), [540, 560, 580, 600]);
  assert.throws(() => startsOf(['9:00']));
});

test('departures are those on the STCP website', () => {
  assert.deepEqual(leaving('INF1', '2026-12-30T18:00:00Z', '1', 7200), ['18:00', '18:20', '18:40', '18:55', '19:15', '19:35']);
  assert.deepEqual(leaving('MCE3', '2026-12-30T18:30:00Z', '1'), ['18:48']); // the last ones end here
  assert.deepEqual(leaving('DL6', '2026-12-30T09:00:00Z', '1'), ['09:33', '09:53']);
  assert.deepEqual(leaving('ALFG5', '2026-12-30T08:30:00Z', '1'), ['08:44', '09:04', '09:24']);
  assert.deepEqual(leaving('CMO1', '2026-12-30T19:30:00Z', '18', 7200), ['19:45', '20:15', '20:43']);
  assert.deepEqual(leaving('VTO4', '2026-12-30T09:00:00Z', '18'), ['09:06', '09:36']);
  assert.deepEqual(leaving('VTO4', '2026-12-30T20:00:00Z', '18', 7200), ['20:06', '20:36']);
  assert.deepEqual(leaving('SCAT2', '2026-12-30T19:00:00Z', '22'), ['19:06', '19:36']);
});

test('line 22 ends early on 31 December 2026, and line 1 with its winter timetable', () => {
  assert.deepEqual(leaving('CMO3', '2026-12-31T16:30:00Z', '22', 4 * 3600), ['16:45', '17:15']);
  assert.equal(leaving('CMO3', '2026-12-30T16:30:00Z', '22', 4 * 3600).length, 6);
  assert.equal(leaving('INF1', '2027-03-27T10:00:00Z', '1').length, 4);
  assert.equal(leaving('INF1', '2027-03-28T10:00:00Z', '1').length, 0);
  assert.equal(leaving('CMO1', '2027-03-29T10:00:00Z', '18').length, 2);
});

test('every way follows the tracks, forward only, at the speed of a tram', () => {
  assert.equal(Object.keys(CITIES.porto.tram.tracks).length, 45);
  for (const { patterns } of tt.lines.values()) {
    for (const { at, runs: [{ first }] } of patterns) {
      assert.ok(at);
      for (let i = 1; i < at.length; i++) {
        const speed = ((at[i] - at[i - 1]) / (tt.times[first + i] - tt.times[first + i - 1])) * 3.6;
        assert.ok(speed > 2 && speed < 30, `${speed} km/h`);
      }
    }
  }
});

test('trams appear on the map and in trip planning', () => {
  const at = unix('2026-12-30T12:00:00Z');
  const { patterns, trains } = trainsBetween(tt, at, at + 60);
  assert.deepEqual([...new Set(trains.map((r) => patterns[r[1]].line))].sort(), ['1', '18', '22']);
  assert.ok(planData(tt, at / 3600).patterns.some(([line]) => line === '22'));
  assert.equal(timetabled('tram:18'), 'tram');
  assert.equal(bare('tram:18'), '18');
  assert.equal(kindOf('tram:1'), 'tram');
  assert.equal(CITIES.lisboa.tram, undefined);
});

test('the lines on the map have no gaps at bends', () => {
  for (const { patterns } of tt.lines.values()) {
    const { packed } = tt.shapes.get(patterns[0].shape);
    const strokes = once([{ points: unpackPoints(packed) }], 2);
    for (let i = 1; i < strokes.length; i++) {
      const [a, b] = [strokes[i - 1].at(-1), strokes[i][0]];
      assert.ok(Math.hypot((a[1] - b[1]) * 111_000, (a[0] - b[0]) * 84_000) < 6 || strokes.length < 4, `${strokes.length} strokes`);
    }
  }
});

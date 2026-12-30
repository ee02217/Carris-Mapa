import test from 'node:test';
import assert from 'node:assert/strict';
import { EstimatedTrack, estimate } from '../core/estimate.js';
import { buildShape, toLatLon } from '../core/shape.js';

const shape = buildShape([toLatLon(0, 0), toLatLon(0, 5000)]);
const fix = (t, s, next = null) => ({ mode: 'shape', t, s, stop: 'A', next: next && { s: next[0], seconds: next[1], wait: next[2] ?? 0 } });
const trip = { trip: 'T1', line: '28E' };
const play = (track, from, to) => {
  const out = [];
  for (let t = from; t <= to; t += 0.1) out.push(track.at(t));
  return out;
};

test('the estimate moves at timetable pace, waits for departure, and stops at the next stop', () => {
  const f = fix(1000, 100, [400, 60, 30]);
  assert.equal(estimate(f, 1020).s, 100); // not due to leave yet
  assert.equal(estimate(f, 1060).s, 250);
  assert.equal(estimate(f, 1500).s, 400);
  assert.equal(estimate(fix(1000, 100), 1500).s, 100); // nothing known about the next stop
});

test('it waits at the next stop, then goes on, without steps back or jumps', () => {
  const track = new EstimatedTrack();
  track.push(trip, shape, fix(1000, 100, [400, 60]));
  const first = play(track, 1040, 1100);
  assert.ok(Math.abs(first[0].s - 300) < 1);
  assert.ok(Math.abs(first.at(-1).s - 400) < 1);
  assert.equal(first.at(-1).held, true);
  track.push(trip, shape, fix(1055, 600, [900, 60]));
  const second = play(track, 1100.1, 1145);
  const all = [...first, ...second].map((p) => p.s);
  all.slice(1).forEach((s, i) => assert.ok(s >= all[i] && s - all[i] < 2.3, `${all[i]} to ${s}`));
  assert.ok(Math.abs(all.at(-1) - 900) < 5);
});

test('when the guess was too far ahead it waits, and never drives back', () => {
  const track = new EstimatedTrack();
  track.push(trip, shape, fix(1000, 100, [400, 60]));
  play(track, 1040, 1060);
  const before = track.at(1060).s;
  track.push(trip, shape, fix(1030, 150, [400, 200]));
  const after = play(track, 1060.1, 1100).map((p) => p.s);
  assert.ok(after.every((s) => s >= before) && after.at(-1) < before + 60);
});

test('leaving the route slides to the GPS position instead of jumping, and a hidden page starts afresh', () => {
  const track = new EstimatedTrack();
  track.push(trip, shape, fix(1000, 100, [400, 60]));
  const a = track.at(1040);
  track.push(trip, shape, { mode: 'raw', t: 1035, s: null, x: 150, y: 300, stop: null, next: null });
  const b = track.at(1040.1);
  assert.ok(Math.hypot(b.x - a.x, b.y - a.y) < 10);
  assert.ok(Math.hypot(track.at(1049).x - 150) < 12);
  assert.equal(track.at(1100).x, 150);
});

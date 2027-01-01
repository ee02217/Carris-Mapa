import assert from 'node:assert/strict';
import test from 'node:test';
import { Pace, startDetail } from '../core/pace.js';

const run = (times) => { const pace = new Pace(); return times.some((ms) => pace.add(ms)); };
const many = (n, ms) => Array.from({ length: n }, () => ms);

test('a device that draws slowly is found out, a fast one never', () => {
  assert.equal(run(many(60, 80)), true);
  assert.equal(run(many(59, 80)), false); // not yet
  assert.equal(run(many(5000, 16.7)), false);
  assert.equal(run(many(5000, 33.4)), false); // an iPhone saving power
});
test('a few slow moments, or a page that was away, do not count', () => {
  assert.equal(run(Array.from({ length: 1000 }, (_, i) => (i % 3 ? 17 : 300))), false);
  assert.equal(run(many(1000, 60_000)), false);
});
test('a device that becomes slow later is found out too', () => assert.equal(run([...many(500, 17), ...many(120, 90)]), true));

test('the more realistic map starts on, except where it would be slow or cost data', () => {
  assert.deepEqual(startDetail(null), { on: true, byHand: false });
  assert.equal(startDetail(null, { memory: 8 }).on, true);
  assert.equal(startDetail(null, { memory: 2 }).on, false);
  assert.equal(startDetail(null, { saveData: true }).on, false);
  assert.equal(startDetail('damaged').on, true);
});
test('a choice made by hand always wins', () => {
  assert.deepEqual(startDetail('on', { saveData: true, memory: 1 }), { on: true, byHand: true });
  assert.deepEqual(startDetail('off', { memory: 8 }), { on: false, byHand: true });
});
test('a device found too slow gets another chance after a month', () => {
  const day = 24 * 3600_000;
  assert.equal(startDetail(`slow:${100 * day}`, {}, 101 * day).on, false);
  assert.equal(startDetail(`slow:${100 * day}`, {}, 131 * day).on, true);
});

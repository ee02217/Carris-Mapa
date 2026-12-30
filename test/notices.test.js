import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { halted, noticesFor, withoutHalted } from '../core/notices.js';
import { Notices, check, lisbonTime, writeNotices } from '../server/notices.js';

const notice = (over) => ({ kind: 'ferry', lines: null, from: 100, until: 200, reason: 'strike', warn: false, ...over });
const stored = (over) => ({ target: 'ferries', lines: null, from: 1000, until: 2000, reason: 'strike', warn: false, ...over });

test('a notice covers its kind, its lines and its hours only', () => {
  const all = [notice()];
  assert.deepEqual([99, 100, 199, 200].map((t) => halted(all, 'ferry', 'CA', t)), [false, true, true, false]);
  assert.equal(halted(all, 'metro', 'Az', 150), false);
  assert.equal(halted(all, 'ferry', 'CA', 50, 120), true); // a trip that runs into it
  const one = [notice({ lines: ['CA'] })];
  assert.deepEqual(['CA', 'BR'].map((l) => halted(one, 'ferry', l, 150)), [true, false]);
  const warning = [notice({ warn: true })];
  assert.equal(halted(warning, 'ferry', 'CA', 150), false);
  assert.equal(noticesFor(warning, 'ferry', 'CA', 150).length, 1);
});

test('trips are planned without those a notice covers, even in part', () => {
  const data = { start: 0, stops: ['a', 'b'], patterns: [['CA', 'x', null, [0, 1], [[30], [60]], [[10, 0, 'before'], [50, 1, 'into'], [150, 0, 'during'], [200, 0, 'after']]], ['BR', 'y', null, [0, 1], [[30]], [[150, 0, 'other']]]] };
  const left = (n) => withoutHalted(data, 'ferry', n).patterns.flatMap((p) => p[5].map((t) => t[2]));
  assert.deepEqual(left([notice()]), ['before', 'after']);
  assert.deepEqual(left([notice({ lines: ['CA'] })]), ['before', 'after', 'other']);
  assert.equal(withoutHalted(data, 'ferry', [notice({ warn: true })]), data);
  assert.equal(withoutHalted(data, 'metro', [notice()]), data);
});

test('the server tells each city its own notices, until they end', () => {
  const dir = mkdtempSync(join(tmpdir(), 'notices-'));
  try {
    const file = join(dir, 'notices.json');
    assert.deepEqual(new Notices(file).of('lisboa'), []); // no file
    writeNotices(file, [stored(), stored({ target: 'carris' }), stored({ target: 'stcp', from: 500_000, until: 500_100 })]);
    const n = new Notices(file);
    const kinds = (city, options) => n.of(city, options).map((x) => x.kind);
    assert.deepEqual(kinds('lisboa', { now: 1500 }), ['ferry', 'live']);
    assert.deepEqual(kinds('lisboa', { now: 1500, demo: true }), ['ferry']); // simulated buses do not strike
    assert.deepEqual(kinds('lisboa', { now: 2000 }), []);
    assert.deepEqual(kinds('porto', { now: 1500 }), []); // days ahead
    assert.deepEqual(kinds('porto', { now: 450_000 }), ['live']);
    // Damaged: what was known stays.
    writeFileSync(file, '[{"target":"ferries"');
    n.looked = 0;
    const { error } = console;
    console.error = () => {};
    try { assert.deepEqual(kinds('lisboa', { now: 1500 }), ['ferry', 'live']); } finally { console.error = error; }
  } finally { rmSync(dir, { recursive: true }); }
});

test('a notice needs a known target and an end within 31 days', () => {
  assert.ok(check(stored()));
  for (const wrong of [{ target: 'toString' }, { until: undefined }, { until: 1000 }, { until: 1000 + 32 * 86400 }, { reason: 'x' }, { lines: [] }, { lines: 'CA' }, { warn: 1 }]) assert.throws(() => check(stored(wrong)), JSON.stringify(wrong));
});

test('times are read on the clocks of Lisbon, in winter and in summer', () => {
  assert.equal(lisbonTime('2026-12-31 23:59') * 1000, Date.parse('2026-12-31T23:59:00Z'));
  assert.equal(lisbonTime('2027-07-01 00:30') * 1000, Date.parse('2027-06-30T23:30:00Z'));
  assert.equal(lisbonTime('23:59', Date.parse('2027-07-01T10:00:00Z') / 1000) * 1000, Date.parse('2027-07-01T22:59:00Z'));
  for (const wrong of ['', 'tomorrow', '24:00', '2026-02-30 10:00', '2026-12-31']) assert.throws(() => lisbonTime(wrong), wrong);
});

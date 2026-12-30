import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Visits } from '../server/visits.js';

let dir;
let n = 0;
const file = () => join(dir, `${n++}`, 'visits.json');
before(async () => { dir = await mkdtemp(join(tmpdir(), 'visits-')); });
after(() => rm(dir, { recursive: true, force: true }));

test('pages count while they keep calling, and are forgotten after that', () => {
  const v = new Visits(file(), { now: 1000 });
  v.seen('a', null, true, 1000);
  v.seen('b', null, true, 1050);
  assert.equal(v.counts(1050).here, null); // others may not have called since the start
  assert.equal(v.counts(1066).here, 2);
  v.seen('a', null, true, 1120); // the same page again, its first answer lost
  assert.deepEqual([v.counts(1120).here, v.counts(1120).total], [2, 2]);
  assert.equal(v.counts(1185).here, 1); // b was closed
  assert.equal(v.counts(1300).here, 0);
  v.seen('c', null, false, 4990);
  v.gone('c'); // closed, and said so
  v.seen('a', null, false, 5000); // back from the background
  assert.deepEqual([v.counts(5000).here, v.counts(5000).total], [1, 2]);
});

test('the total and its first day survive a restart', async () => {
  const f = file();
  const v = new Visits(f, { now: Date.UTC(2026, 11, 30, 12) / 1000 });
  for (const p of ['a', 'b', 'c']) v.seen(p, null, true);
  v.save();
  assert.deepEqual(JSON.parse(await readFile(f, 'utf8')), { total: 3, since: '2026-12-30' }); // and nothing about anybody
  assert.equal(existsSync(`${f}.new`), false);
  const later = new Visits(f, { now: Date.UTC(2027, 5, 1) / 1000 });
  later.seen('d', null, true);
  assert.deepEqual([later.total, later.since], [4, '2026-12-30']);
});

test('a damaged file is neither counted on nor written over', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const bad of ['', '{"total":-1,"since":"2026-12-30"}', 'null']) {
    const f = join(dir, `bad${n++}`);
    await writeFile(f, bad);
    const v = new Visits(f, { now: 0 });
    v.seen('a', null, true, 100);
    v.save();
    assert.deepEqual(v.counts(100), { here: 1, total: null, since: null });
    assert.equal(await readFile(f, 'utf8'), bad);
  }
});

test('one address cannot run the numbers up, and memory does not grow without end', () => {
  const v = new Visits(file(), { now: 0, most: 20, perAddress: 5 });
  for (let i = 0; i < 100; i++) v.seen(`x${i}`, '203.0.113.7', true, 100);
  assert.deepEqual([v.counts(100).here, v.total], [5, 5]);
  v.seen('y', '203.0.113.8', true, 100);
  assert.equal(v.total, 6);
  for (let i = 0; i < 100; i++) v.seen(`z${i}`, null, true, 100);
  assert.equal(v.counts(100).here, 20);
});

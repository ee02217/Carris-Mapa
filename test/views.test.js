import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Views } from '../server/views.js';

let dir;
let n = 0;
const file = () => join(dir, `${n++}.json`);
before(async () => { dir = await mkdtemp(join(tmpdir(), 'views-')); });
after(() => rm(dir, { recursive: true, force: true }));

const source = (lines, stops = []) => ({ store: { current: { lines: new Map(lines.map((l) => [l, { name: `name of ${l}` }])), stops: new Map(stops.map((s) => [s, {}])) } } });
const city = { live: source(['28E', '736'], ['1001']), metro: source(['Azul']), cm: { store: { current: null } } };
const noon = (day) => Date.parse(`${day}T12:00:00Z`) / 1000;
const times = (k, action) => { for (let i = 0; i < k; i++) action(); };

test('only real lines, stops and features count, each once in a call', async () => {
  const f = file();
  const v = new Views(f, { now: noon('2027-01-01') });
  v.add('lisboa', city, ['line:28E', 'line:28E', 'line:metro:Azul', 'stop:1001', 'go', 'line:999', 'line:metro:28E', 'line:cm:1001', 'vehicle:12', 'toString', '__proto__', 'line:', ''], undefined, noon('2027-01-01'));
  v.save();
  assert.deepEqual(JSON.parse(await readFile(f, 'utf8')), { // and nothing about anybody
    since: '2027-01-01', days: { '2027-01-01': { lisboa: { 'line:28E': 1, 'line:metro:Azul': 1, 'stop:1001': 1, go: 1 } } },
  });
});

test('the list has the lines of the last 30 days, without small numbers, and survives a restart', () => {
  const f = file();
  const v = new Views(f, { now: noon('2027-01-01') });
  const add = (day, things, k) => times(k, () => v.add('lisboa', city, things, undefined, noon(day)));
  add('2027-01-01', ['line:736', 'stop:1001'], 50);
  add('2027-01-31', ['line:28E'], 6);
  add('2027-02-02', ['line:metro:Azul'], 7);
  add('2027-02-02', ['line:736'], 4);
  v.save();
  const later = new Views(f);
  assert.deepEqual(later.top('lisboa', city, noon('2027-02-02')), { from: '2027-01-04', fewest: 5, lines: [['metro:Azul', 'name of Azul', 7], ['28E', 'name of 28E', 6]] });
  assert.deepEqual(later.top('lisboa', city, noon('2027-01-01')).lines[0], ['736', 'name of 736', 54]);
  assert.deepEqual(later.top('porto', city, noon('2027-02-02')).lines, []);
  assert.deepEqual(later.top('lisboa', { live: source(['736']) }, noon('2027-02-02')).lines, []); // gone from the timetable
});

test('a limit stops the count, and days older than 400 are dropped', () => {
  const v = new Views(file(), { now: noon('2027-01-01') });
  let left = 3;
  times(10, () => v.add('lisboa', city, ['line:28E'], () => left-- > 0, noon('2027-01-01')));
  assert.equal(v.data.days['2027-01-01'].lisboa.get('line:28E'), 3);
  v.add('lisboa', city, ['go'], undefined, noon('2028-03-01'));
  assert.deepEqual(Object.keys(v.data.days), ['2028-03-01']);
});

test('a damaged file is neither counted on nor written over', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const bad of ['', 'null', '{"since":"2027-01-01"}']) {
    const f = file();
    await writeFile(f, bad);
    const v = new Views(f);
    v.add('lisboa', city, ['line:28E']);
    v.save();
    assert.deepEqual(v.top('lisboa', city), { from: null, fewest: 5, lines: [] });
    assert.equal(await readFile(f, 'utf8'), bad);
  }
});

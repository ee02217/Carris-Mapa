// Real travel times between stops: measuring them, and keeping them.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Collector, driven } from '../server/learn.js';
import { LivePoller } from '../server/live.js';

const timetable = { times: Int32Array.from([36000, 36060, 36180, 36300, 36600]) };
const pattern = { stops: ['A', 'B', 'C', 'D', 'E'], at: [0, 400, 800, 1200, 2000], runs: [{ first: 0 }] };
const T = 1.8e9;
/** Drives past [seconds, metres] and gives the stretches finished. */
const drive = (fixes, leg = { line: '28E', pattern, first: 0 }) => fixes.map(([t, s]) => ({ t: T + t, s })).flatMap((f, i, all) => driven(timetable, leg, all[i - 1], f));
const brief = (rows) => rows.map((r) => [r.from + r.to, Math.round(r.t - T), Math.round(r.seconds), r.plan, r.metres]);

test('a stretch is timed from stop to stop, also with several stops between two positions', () => {
  assert.deepEqual(brief(drive([[0, 200], [40, 600], [80, 1000]])), [['BC', 20, 40, 120, 400]]);
  assert.deepEqual(brief(drive([[0, 300], [90, 1200]])), [['BC', 10, 40, 120, 400], ['CD', 50, 40, 120, 400]]);
});

test('the first stretch is left out, because a vehicle waits there before it leaves', () => {
  assert.deepEqual(brief(drive([[0, 0], [100, 0], [140, 500]])), []);
});

test('a trip is over a little before its last stop', () => {
  assert.deepEqual(brief(drive([[0, 1100], [40, 1500], [90, 1990]])).map(([k]) => k), ['DE']);
});

test('nothing is measured over a silence, off the route, or by a corrected position', () => {
  assert.deepEqual(drive([[0, 300], [30, 500], [200, 900]]), []);
  assert.deepEqual(drive([[0, 300], [30, 500], [60, null], [90, 900]]), []);
  assert.deepEqual(drive([[0, 300], [5, 900]]), []);
  assert.deepEqual(drive([[0, 900], [30, 500], [60, 300]]), []);
});

test('standing at a stop is kept apart from standing in the street', () => {
  const stood = (at) => drive([[0, 300], [40, 500], [70, at], [110, at], [140, 900]]).map((r) => r.stood);
  assert.deepEqual(stood(790), [40]);
  assert.deepEqual(stood(600), [0]);
});

test('a trip that is not in the timetable is compared with the nearest one of its route', () => {
  assert.equal(drive([[0, 300], [60, 900]], { line: '200', pattern, first: null })[0].plan, 120);
});

let dir;
before(async () => { dir = await mkdtemp(join(tmpdir(), 'ola-learn-')); });
after(() => rm(dir, { recursive: true, force: true }));
const noon = (date) => Date.parse(`${date}T12:00:00Z`) / 1000;
const row = (t) => ({ t, line: '28E', from: 'A', to: 'B', metres: 400.4, plan: 60, seconds: 71.6, stood: 20 });

test('stretches are saved by day, packed once the day is over, and deleted when old', async () => {
  const c = new Collector(join(dir, 'a'), { keep: 5 });
  const leg = {};
  c.add(leg, [row(noon('2027-01-10'))]);
  await c.save(noon('2027-01-10') * 1000);
  c.add(leg, [row(noon('2027-01-10') + 60)]);
  await c.save(noon('2027-01-10') * 1000 + 60_000);
  const text = await readFile(join(dir, 'a/2027-01-10.csv'), 'utf8');
  assert.deepEqual(text.split('\n').filter(Boolean).map((l) => l.split(',').toSpliced(1, 1).join()), ['1799582400,28E,A,B,400,60,72,20', '1799582460,28E,A,B,400,60,72,20']);
  assert.equal(new Set(text.split('\n').filter(Boolean).map((l) => l.split(',')[1])).size, 1); // one journey
  await c.save(noon('2027-01-11') * 1000);
  assert.deepEqual(await readdir(join(dir, 'a')), ['2027-01-10.csv.gz']);
  assert.equal(gunzipSync(await readFile(join(dir, 'a/2027-01-10.csv.gz'))).toString(), text);
  assert.deepEqual([c.known().days, c.known().stretches, c.known().error], [1, 2, null]);
  await c.save(noon('2027-01-17') * 1000);
  assert.deepEqual(await readdir(join(dir, 'a')), []);
});

test('when the disk refuses, stretches wait for the next time', async () => {
  await writeFile(join(dir, 'b'), 'a file, not a folder');
  const c = new Collector(join(dir, 'b'), { log: { error() {} } });
  c.add({}, [row(noon('2027-01-10'))]);
  await c.save();
  assert.ok(c.known().error && !c.known().error.includes(dir));
  await rm(join(dir, 'b'));
  await c.save(noon('2027-01-10') * 1000);
  assert.deepEqual([c.known().error, c.known().stretches], [null, 1]);
});

test('collecting goes on with nobody watching, rests at night, and hurries for a visitor', async () => {
  let night = false;
  const p = new LivePoller({ store: {}, state: {}, every: 5, idleAfter: 10, always: 60, resting: () => night });
  let polls = 0;
  p.poll = async () => { polls++; };
  p.collect();
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(polls >= 2 && polls <= 4, `${polls} polls`);
  const before = polls;
  await p.watch();
  await new Promise((r) => setTimeout(r, 8));
  assert.ok(polls > before);
  night = true;
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(p.running, false);
  p.collect();
  assert.equal(p.running, false);
});

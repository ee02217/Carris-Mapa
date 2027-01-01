// What happens when a timetable is over and there is no new one. The network here is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planData } from '../server/plan.js';
import { dayLike, departures, inForce, isHoliday, lastDay, upcoming } from '../server/schedule.js';
import { lateness } from '../server/live.js';

const service = (...dates) => ({ days: [], from: '', to: '', exceptions: new Map(dates.map((d) => [d, true])) });
// Two weeks as STCP publishes them: dates only, a holiday on Friday 25 December, and an end on Friday 1 January.
function world(keepAfterEnd = true) {
  const services = new Map([
    ['week', service('20261217', '20261218', '20261221', '20261222', '20261223', '20261224', '20261228', '20261229', '20261230', '20261231', '20270101')],
    ['sat', service('20261219', '20261226')], ['sun', service('20261220', '20261225', '20261227')],
  ]);
  const pattern = { line: '200', key: '200|0', shape: 's', dest: 'End', stops: ['A', 'B'], at: [0, 1000], runs: [] };
  const times = [];
  const trips = new Map();
  // One departure for each kind of day, and one after midnight.
  for (const [id, hour] of [['week', 10], ['sat', 11], ['sun', 12], ['week', 24.5]]) {
    const run = { id: `${id}${hour}`, pattern, first: times.length, service: id };
    times.push(hour * 3600, hour * 3600 + 600);
    pattern.runs.push(run);
    trips.set(run.id, run);
  }
  return {
    version: 'v', keepAfterEnd, services, trips, times: Int32Array.from(times), lines: new Map([['200', { name: '', patterns: [pattern] }]]),
    stops: new Map(['A', 'B'].map((id) => [id, { id, lines: new Map([['200', new Set(['End'])]]) }])),
  };
}
const unix = (iso) => Date.parse(iso) / 1000;
const day = (tt, date) => departures(tt, 'A', unix(`${date}T09:00:00Z`), 4 * 3600).map((d) => [d.trip, Boolean(d.old)]);

test('national holidays, also those that move with Easter', () => {
  for (const d of ['20270101', '20270326', '20270328', '20270527', '20270425', '20280414', '20280416', '20280615']) assert.equal(isHoliday(d), true, d);
  for (const d of ['20270102', '20270327', '20270329', '20270624', '20271224']) assert.equal(isHoliday(d), false, d);
});

test('each day takes the last one like it, and a holiday a Sunday', () => {
  const tt = world();
  assert.equal(lastDay(tt), '20270101');
  for (const [date, like] of [
    ['20261230', '20261230'], ['20270101', '20270101'], // still covered
    ['20270102', '20261226'], ['20270103', '20261227'], ['20270104', '20261228'],
    ['20270108', '20261218'], // a Friday: neither New Year's Day nor Christmas
    ['20270326', '20261227'], // Good Friday
  ]) assert.equal(dayLike(tt, date), like, date);
  tt.services.get('week').exceptions.delete('20261218');
  assert.equal(dayLike(tt, '20270108'), '20261231'); // no such Friday: another working day
  tt.services.delete('sat');
  assert.equal(dayLike(tt, '20270102'), null); // but never a working day for a Saturday
});

test('departures go on after the end, and say that they are old', () => {
  const tt = world();
  assert.deepEqual(day(tt, '2026-12-30'), [['week10', false]]);
  assert.deepEqual(day(tt, '2027-01-02'), [['sat11', true]]);
  assert.deepEqual(day(tt, '2027-01-03'), [['sun12', true]]);
  assert.deepEqual(day(tt, '2027-01-04'), [['week10', true]]);
  // The night after the last day still belongs to it.
  assert.deepEqual(departures(tt, 'A', unix('2027-01-02T00:10:00Z')).map((d) => [d.trip, d.old]), [['week24.5', undefined]]);
  assert.deepEqual(upcoming(tt, 'A', [], unix('2027-01-04T09:30:00Z')), [{ line: '200', dest: 'End', t: unix('2027-01-04T10:00:00Z'), old: true }]);
});

test('planning goes on too, with the day the timetable ended', () => {
  const at = (iso) => { const { ended, patterns } = planData(world(), unix(iso) / 3600); return [ended, patterns.flatMap((p) => p[5].map((t) => t[2]))]; };
  assert.deepEqual(at('2026-12-30T08:00:00Z'), [undefined, ['week10']]);
  assert.deepEqual(at('2027-01-01T22:00:00Z'), [undefined, ['week24.5']]); // tomorrow begins, but none of its trips yet
  assert.deepEqual(at('2027-01-02T08:00:00Z'), ['20270101', ['sat11']]);
  assert.equal(inForce(world(), unix('2027-01-02T08:00:00Z')), true);
});

test('without the setting nothing is shown after the end', () => {
  const tt = world(false);
  assert.deepEqual(day(tt, '2027-01-04'), []);
  assert.equal(inForce(tt, unix('2027-01-04T09:00:00Z')), false);
});

test('no vehicle is called late by a timetable that is over', () => {
  const tt = world();
  const run = tt.trips.get('week10');
  const leg = { trip: run.id, of: run.id, pattern: run.pattern, first: run.first };
  assert.equal(lateness(tt, leg, { s: 500, t: unix('2026-12-30T10:07:00Z') }), 120);
  assert.equal(lateness(tt, leg, { s: 500, t: unix('2027-01-04T10:07:00Z') }), null);
});

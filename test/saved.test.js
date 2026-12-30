import test from 'node:test';
import assert from 'node:assert/strict';
import { Saved, findStop, nextFrom, parse } from '../web/saved.js';

const stop = (id, name, lat = 38.7, lon = -9.1) => ({ id, name, lat, lon });
const map = (...stops) => new Map(stops.map((s) => [s.id, s]));

test('stored stops: the old list of ids, the new one, and damaged text', () => {
  assert.deepEqual(parse('["1","metro:2","1"]'), [{ id: '1' }, { id: 'metro:2' }]);
  assert.deepEqual(parse(JSON.stringify([stop('1', 'A'), null, 7, {}])), [stop('1', 'A')]);
  for (const bad of [null, '', '{', '{}', '5', 'null']) assert.deepEqual(parse(bad), []);
});

test('a saved stop is found again after a new timetable', () => {
  const saved = stop('1', 'Rossio');
  assert.equal(findStop(saved, map(stop('1', 'Rossio (new name)'))).id, '1');
  assert.equal(findStop(saved, map(stop('1', 'Elsewhere', 38.8), stop('9', 'Rossio', 38.7005))).id, '9'); // its id went to another stop
  assert.equal(findStop(saved, map(stop('9', 'Rossio', 38.75))), null); // the same name, far away
  assert.equal(findStop(saved, map(stop('metro:9', 'Rossio'))), null); // a station is another thing
  assert.equal(findStop({ id: '1' }, map(stop('1', 'Any'))).id, '1'); // saved before names were
  assert.equal(findStop({ id: '1' }, map()), null);
});

test('next departures: estimates and timetable in order, without those that end or have left', () => {
  const next = nextFrom({
    coming: [{ line: 'A', dest: 'x', eta: 300 }, { line: 'B', dest: 'x', eta: 200, ends: true }, { line: 'C', dest: 'x', eta: null, stopsAway: 2 }],
    scheduled: [{ line: 'D', dest: 'y', t: 50 }, { line: 'E', dest: 'y', t: 250 }],
  }, 100);
  assert.deepEqual(next.map((d) => [d.line, d.live]), [['E', false], ['A', true], ['C', true]]);
});

test('saving and removing; a stop missing today stays in the list', () => {
  let kept = null;
  let stops = map(stop('1', 'A'), stop('2', 'B', 38.8));
  const s = new Saved({ text: '["1","gone"]', keep: (x) => { kept = JSON.parse(x); }, stops: () => stops, loaded: () => true, changed() {} });
  assert.deepEqual(kept[0], stops.get('1')); // saved by an earlier version, without its name
  s.toggle(stops.get('2'));
  assert.deepEqual(kept.map((x) => x.id), ['1', 'gone', '2']);
  s.toggle(stops.get('1'));
  assert.deepEqual(kept.map((x) => x.id), ['gone', '2']);
  stops = map(stop('22', 'B', 38.8));
  s.match();
  assert.ok(s.has('22'));
  s.toggle(stops.get('22'));
  assert.deepEqual(kept.map((x) => x.id), ['gone']);
});

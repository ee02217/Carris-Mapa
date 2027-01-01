import assert from 'node:assert/strict';
import test from 'node:test';
import { buildShape, toLatLon } from '../core/shape.js';
import { MOST_STOPS, Shift } from '../core/shift.js';

const path = (...points) => buildShape(points.map(([x, y]) => toLatLon(x, y)));
const NORTH = path([0, 0], [0, 3000]);
const at = (...ys) => ys.map((y, i) => ({ id: `${i}`, name: `Stop ${i}`, x: 5, y, eta: null }));
const begin = (stops, more = {}) => new Shift({ shape: NORTH, stops, s: 0, random: () => 0.5, ...more });
const bus = (y, speed = 0, x = 0) => ({ x, y, heading: 0, speed, hits: 0 });
/** Lets time pass with the bus in one place, and returns what happened. */
const stay = (shift, where, seconds) => { const news = []; for (let i = 0; i < seconds * 20; i++) news.push(...shift.update(0.05, where)); return news; };

test('stopping with the front door at the stop opens the doors and gives the most points', () => {
  const shift = begin(at(200, 500));
  assert.deepEqual(stay(shift, bus(195, 5), 1), []); // driving by opens nothing
  const [doors] = stay(shift, bus(195), 0.3);
  assert.deepEqual([doors.type, doors.into, doors.points], ['doors', 4, 100 + 50 + 40]);
  assert.ok(doors.metres < 0.1);
  assert.ok(stay(shift, bus(195), 5).some((e) => e.type === 'served'));
  assert.deepEqual([shift.aboard, shift.next, shift.stop.name], [4, 1, 'Stop 1']);
});
test('far from the stop there are fewer points, and too far the doors stay shut', () => {
  assert.equal(stay(begin(at(200, 500)), bus(192), 0.3)[0].points, 70 + 50 + 40);
  assert.equal(stay(begin(at(200, 500)), bus(185), 0.3)[0].points, 40 + 50 + 40);
  assert.deepEqual(stay(begin(at(200, 500)), bus(170), 0.3), []);
});
test('late there are no points for time', () => {
  const shift = begin(at(200, 500));
  stay(shift, bus(50, 1), 100);
  assert.ok(shift.time < 0);
  assert.equal(stay(shift, bus(195), 0.3).find((e) => e.type === 'doors').inTime, false);
});
test('a stop that is passed is missed, and the next one counts', () => {
  const shift = begin(at(200, 500));
  stay(shift, bus(150, 5), 0.3);
  assert.deepEqual(stay(shift, bus(230, 5), 0.3).map((e) => e.type), ['missed']);
  assert.equal(shift.stop.name, 'Stop 1');
});
test('at the last stop all get off, and the shift ends', () => {
  const shift = begin(at(100, 200));
  stay(shift, bus(95), 5);
  const news = stay(shift, bus(195), 6);
  assert.deepEqual(news.map((e) => e.type), ['doors', 'served', 'ended']);
  assert.equal(news[0].out, 4);
  assert.deepEqual([shift.aboard, shift.carried, shift.served, shift.ended, shift.stop], [0, 4, 2, true, null]);
  assert.deepEqual(stay(shift, bus(300), 1), []);
});
test('away from the route it says so, and it goes on where the bus comes back', () => {
  const shift = begin(at(200, 900, 1500));
  stay(shift, bus(100, 5), 0.3);
  stay(shift, bus(300, 5, 80), 0.3);
  assert.equal(shift.off, true);
  assert.deepEqual(stay(shift, bus(800, 5), 0.3).map((e) => e.type), ['missed']);
  assert.deepEqual([shift.off, shift.stop.name], [false, 'Stop 1']);
});
test('a street driven both ways has each stop on the right pass', () => {
  const shape = path([0, 0], [0, 1000], [6, 1000], [6, 0]);
  const shift = new Shift({ shape, s: 0, stops: [{ id: 'a', name: 'there', x: 3, y: 400, eta: 0 }, { id: 'b', name: 'back', x: 3, y: 400, eta: 200 }] });
  assert.ok(Math.abs(shift.stops[0].s - 400) < 1 && Math.abs(shift.stops[1].s - 1606) < 1);
});
test('the time follows the timetable, within what can be driven', () => {
  const stops = at(200, 700).map((s, i) => ({ ...s, eta: i * 100 }));
  const time = (eta) => { const shift = begin([stops[0], { ...stops[1], eta }]); stay(shift, bus(195), 3.5); return shift.time; };
  assert.ok(Math.abs(time(100) - 100) < 1);
  assert.ok(time(5) > 70);
  assert.ok(time(5000) < 210);
});
test('a bump costs points but never leaves less than none, and a long line is cut short', () => {
  const shift = begin(at(...Array.from({ length: 20 }, (_, i) => 100 + i * 100)));
  assert.equal(shift.stops.length, MOST_STOPS);
  assert.deepEqual(stay(shift, { ...bus(20, 1), hits: 1 }, 0.3).map((e) => e.type), ['bump']);
  assert.equal(shift.points, 0);
});

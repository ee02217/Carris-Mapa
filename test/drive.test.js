import assert from 'node:assert/strict';
import test from 'node:test';
import { Drive } from '../core/drive.js';
import { toMetres } from '../core/shape.js';
import { Streets, TILE_ZOOM, streetsOf, tileAt, turnTo } from '../core/streets.js';

const world = ({ streets = [], walls = [], water = [] }) => {
  const s = new Streets();
  s.add({ streets: Float32Array.from(streets.flat()), walls: Float32Array.from(walls.flat()), water: water.map((w) => Float32Array.from(w)) });
  return s;
};
const run = (drive, seconds, input, streets) => { for (let i = 0; i < seconds * 60; i++) drive.step(1 / 60, input, streets); };
const CROSS = [[0, -500, 0, 500, 4], [-500, 100, 500, 100, 4]]; // a street to the north, and one across it

test('speeds up to the limit of a town, and slower away from the streets', () => {
  const bus = new Drive({ x: 0, y: -400, heading: 0 });
  run(bus, 20, { gas: 1 }, world({ streets: CROSS }));
  assert.ok(Math.abs(bus.speed * 3.6 - 50) < 0.5);
  const lost = new Drive({ x: 200, y: -400, heading: 0 });
  run(lost, 20, { gas: 1 }, world({ streets: CROSS }));
  assert.ok(Math.abs(lost.speed * 3.6 - 15) < 0.5);
});
test('the brake stops the bus first, and drives back only after a moment', () => {
  const bus = new Drive({ x: 0, y: 0, heading: 0 });
  const streets = world({ streets: CROSS });
  bus.speed = 10;
  run(bus, 1.8, { brake: 1 }, streets);
  assert.equal(bus.speed, 0);
  run(bus, 3, { brake: 1 }, streets);
  assert.ok(bus.speed < -2);
});
test('steers to both sides, and the other way round when driving back', () => {
  const streets = world({});
  for (const [steer, sign] of [[1, 1], [-1, -1]]) {
    const bus = new Drive({ x: 0, y: 0, heading: 0 });
    run(bus, 3, { gas: 1, steer }, streets);
    assert.equal(Math.sign(turnTo(0, bus.heading)), sign);
    const back = new Drive({ x: 0, y: 0, heading: 0 });
    run(back, 3, { brake: 1, steer }, streets);
    assert.equal(Math.sign(turnTo(0, back.heading)), -sign);
  }
});
test('with help it follows a bend, goes straight on at a crossing, and without help it does not turn', () => {
  const bend = world({ streets: [[0, 0, 0, 100, 4], [0, 100, 40, 160, 4], [40, 160, 140, 180, 4]] });
  const bus = new Drive({ x: 0, y: 5, heading: 0 });
  for (let i = 0; i < 60 * 60 && bus.x < 120; i++) { bus.step(1 / 60, { gas: bus.speed < 8 ? 1 : 0 }, bend); assert.ok(bend.onStreet(bus.x, bus.y) < 1); }
  assert.ok(bus.x >= 120);
  const straight = new Drive({ x: 1, y: 0, heading: 3 });
  run(straight, 20, { gas: 1 }, world({ streets: CROSS }));
  assert.ok(straight.y > 150 && Math.abs(straight.x) < 0.5);
  const alone = new Drive({ x: 0, y: 5, heading: 0 });
  run(alone, 20, { gas: 1, help: false }, bend);
  assert.ok(Math.abs(alone.x) < 0.01);
});
test('a street is taken by steering into it, and then followed', () => {
  const streets = world({ streets: CROSS });
  const bus = new Drive({ x: 0, y: 50, heading: 0 });
  for (let i = 0; i < 60 * 40 && bus.x < 60; i++) bus.step(1 / 60, { gas: bus.speed < 5 ? 1 : 0, steer: bus.y > 90 && turnTo(0, bus.heading) < 70 ? 1 : 0 }, streets);
  assert.ok(Math.abs(bus.y - 100) < 1 && Math.abs(turnTo(90, bus.heading)) < 5);
});
test('a wall ahead stops the bus, one beside it only turns it, and it can drive away again', () => {
  const streets = world({ walls: [[-50, 30, 50, 30]] });
  const bus = new Drive({ x: 0, y: 0, heading: 0 });
  run(bus, 15, { gas: 1 }, streets);
  assert.ok(bus.y < 25 && bus.y > 20);
  run(bus, 5, { brake: 1 }, streets);
  assert.ok(bus.y < 18);
  const along = new Drive({ x: -40, y: 27, heading: 80 });
  run(along, 8, { gas: 1 }, streets);
  assert.ok(along.x > -20 && along.y < 30);
});
test('it does not drive into the river, but does cross a bridge', () => {
  const river = [-100, 50, 100, 50, 100, 90, -100, 90];
  const bus = new Drive({ x: 30, y: 0, heading: 0 });
  run(bus, 30, { gas: 1 }, world({ water: [river] }));
  assert.ok(bus.y < 46);
  const onBridge = new Drive({ x: 0, y: 0, heading: 0 });
  run(onBridge, 30, { gas: 1 }, world({ water: [river], streets: [[0, -500, 0, 500, 4]] }));
  assert.ok(onBridge.y > 100);
});
test('goes back to the nearest street, facing the way it was going', () => {
  const streets = world({ streets: CROSS });
  const bus = new Drive({ x: 30, y: -100, heading: 170 });
  assert.equal(bus.toStreet(streets), true);
  assert.ok(Math.abs(bus.x) < 0.01 && Math.abs(turnTo(180, bus.heading)) < 0.01);
  assert.equal(new Drive({ x: 3000, y: 3000, heading: 0 }).toStreet(streets), false);
});
test('sees how far it is to a wall', () => {
  const streets = world({ walls: [[-50, 30, 50, 30]] });
  assert.ok(Math.abs(streets.clear(0, 0, 0, 1, 60) - 30) < 1e-6);
  assert.equal(streets.clear(0, 0, 0, 1, 20), 20);
  assert.equal(streets.clear(0, 0, 0, -1, 60), 60);
});

// A tile written by hand, as in walls.test.js.
const varint = (n) => { const out = []; do { out.push((n % 128) + (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return out; };
const bytes = (field, data) => [field * 8 + 2, ...varint(data.length), ...data];
const zigzag = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const line = ([a, b], [c, d]) => [9, zigzag(a), zigzag(b), 10, zigzag(c - a), zigzag(d - b)].flatMap(varint);
const road = (kind) => bytes(3, [
  ...bytes(1, [...Buffer.from('transportation')]), ...bytes(2, [...bytes(2, [0, 0]), 24, 2, ...bytes(4, line([0, 0], [4096, 0]))]),
  ...bytes(3, [...Buffer.from('class')]), ...bytes(4, bytes(1, [...Buffer.from(kind)])), 40, ...varint(4096),
]);
test('reads the streets of a tile in the right place, and leaves out footpaths', () => {
  const at = tileAt(38.7139, -9.1394);
  assert.deepEqual(at, { x: 7776, y: 6278 });
  const { streets } = streetsOf(Uint8Array.from(road('primary')), at);
  assert.equal(streets.length, 5);
  const [x, y] = toMetres(38.7139, -9.1394);
  const size = (40_075_017 * Math.cos((38.71 * Math.PI) / 180)) / 2 ** TILE_ZOOM;
  assert.ok(streets[0] <= x && streets[2] >= x && streets[1] >= y && streets[1] - y < size); // its northern edge
  assert.ok(Math.abs(streets[2] - streets[0] - size) < size * 0.01);
  assert.equal(streetsOf(Uint8Array.from(road('path')), at).streets.length, 0);
});
test('with help, one short push of the wheel takes the next street at any speed, once', () => {
  for (const [steer, goal] of [[0.5, 90], [-1, 270]]) {
    const streets = world({ streets: [...CROSS, [-500, 160, 500, 160, 4]] });
    const bus = new Drive({ x: 0, y: 50, heading: 0 });
    bus.speed = 13;
    run(bus, 0.3, { gas: 1, steer }, streets);
    assert.ok(bus.plan);
    run(bus, 15, { gas: 1 }, streets);
    assert.ok(Math.abs(bus.y - 100) < 1 && Math.abs(turnTo(goal, bus.heading)) < 5);
  }
  const held = new Drive({ x: 0, y: 50, heading: 0 });
  run(held, 25, { gas: 1, steer: 1 }, world({ streets: [...CROSS, [60, -500, 60, 500, 4]] }));
  assert.ok(Math.abs(held.y - 100) < 1 && held.x > 70);
});
test('a push the other way cancels the turn, and without help the wheel is all by hand', () => {
  const streets = world({ streets: CROSS });
  const bus = new Drive({ x: 0, y: 40, heading: 0 });
  bus.speed = 10;
  run(bus, 0.2, { gas: 1, steer: 1 }, streets);
  run(bus, 0.2, { gas: 1, steer: -1 }, streets);
  assert.equal(bus.plan, null);
  run(bus, 10, { gas: 1 }, streets);
  assert.ok(bus.y > 120 && Math.abs(bus.x) < 1);
  const alone = new Drive({ x: 0, y: 50, heading: 0 });
  run(alone, 1, { gas: 1, steer: 1, help: false }, streets);
  assert.equal(alone.plan, null);
});
test('of two turns, the one on the route is taken', () => {
  const streets = world({ streets: [...CROSS, [-500, 140, 500, 140, 4]] });
  const bus = new Drive({ x: 0, y: 70, heading: 0 });
  run(bus, 20, { gas: 1, steer: 1, prefer: (x, y) => Math.abs(y - 140) < 5 }, streets);
  assert.ok(Math.abs(bus.y - 140) < 1);
});

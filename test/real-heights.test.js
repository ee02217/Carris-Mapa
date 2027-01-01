import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Heights, isKiosk, withHeights } from '../core/heights.js';
import { LAMP_ZOOM, packLamps, unpackLamps } from '../core/lamps.js';
import { buildingsIn } from '../core/walls.js';

// Two houses and a tower that starts above the ground, in a tile made by withHeights itself from a first one by hand.
const varint = (n) => { const out = []; do { out.push((n % 128) + (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return out; };
const bytes = (field, data) => [field * 8 + 2, ...varint(data.length), ...data];
const house = (x, y, tags) => bytes(2, [...bytes(2, tags), 24, 3, ...bytes(4, [9, x * 2, y * 2, 26, 80, 0, 0, 80, 79, 0, 15].flatMap(varint))]);
const tile = Uint8Array.from(bytes(3, [
  ...bytes(1, [...Buffer.from('building')]), ...house(100, 100, [0, 0]), ...house(200, 100, [0, 0]), ...house(300, 100, [0, 0, 1, 1]),
  ...['render_height', 'render_min_height'].flatMap((k) => bytes(3, [...Buffer.from(k)])), ...bytes(4, [40, 5]), ...bytes(4, [40, 2]), 40, ...varint(4096),
]));
const at = { z: 14, x: 7776, y: 6278 };
const spot = (x, y, height) => [(at.x + x / 4096) * 2 ** (LAMP_ZOOM - 14), (at.y + y / 4096) * 2 ** (LAMP_ZOOM - 14), height * 2];

test('a building gets the height measured inside it, the others keep the one of the map', () => {
  const heights = new Heights(packLamps([spot(120, 120, 17.5), spot(320, 120, 40)], { size: 3, apart: 0 }));
  const { buildings, extent } = buildingsIn(withHeights(tile, heights, at));
  assert.equal(extent, 4096);
  const found = buildings.map((b) => [b.rings[0][0][0], b.bottom, b.top]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(found, [[100, 0, 17.5], [200, 0, 5], [300, 2, 5]]); // the last is a part drawn by hand
  assert.deepEqual(buildings.find((b) => b.top === 17.5).rings, [[[100, 100], [140, 100], [140, 140], [100, 140]]]);
});
test('a point in a courtyard belongs to no building', () => {
  const heights = new Heights(packLamps([[10.5, 10.5, 30]], { size: 3, apart: 0 }));
  const square = (d) => [[10.5 - d, 10.5 - d], [10.5 + d, 10.5 - d], [10.5 + d, 10.5 + d], [10.5 - d, 10.5 + d]];
  assert.equal(heights.of([square(0.3)]), 15);
  assert.equal(heights.of([square(0.3), square(0.1)]), null);
});
test('the heights of both cities are in them, and could be of buildings', async () => {
  for (const [city, west, south, east, north, least] of [['lisboa', -9.26, 38.67, -9.07, 38.82, 80_000], ['porto', -8.72, 41.11, -8.53, 41.21, 50_000]]) {
    const { first, at, values } = unpackLamps(new Uint8Array(await readFile(new URL(`../web/heights-${city}.bin`, import.meta.url))), 3);
    assert.ok(values.length > least, `${city}: ${values.length}`);
    const size = 2 ** LAMP_ZOOM;
    const column = (lon) => ((lon + 180) / 360) * size;
    const row = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * size;
    for (let i = 0; i < values.length; i += 97) {
      const [x, y] = [first[0] + at[i * 2], first[1] + at[i * 2 + 1]];
      assert.ok(x > column(west) && x < column(east) && y > row(north) && y < row(south) && values[i] >= 4, `${city} ${i}`);
    }
  }
});

const ring = (corners, radius) => Array.from({ length: corners }, (_, i) => [1000 + radius * Math.cos((i / corners) * 2 * Math.PI), 1000 + radius * Math.sin((i / corners) * 2 * Math.PI)]);
test('a small round building is a kiosk, a house or a round tower is not', () => {
  const metre = 2;
  assert.equal(isKiosk([ring(8, 3 * metre)], metre), true);
  assert.equal(isKiosk([ring(6, 2.5 * metre)], metre), true);
  assert.equal(isKiosk([ring(4, 3 * metre)], metre), false);
  assert.equal(isKiosk([ring(12, 15 * metre)], metre), false);
  assert.equal(isKiosk([ring(8, 3 * metre), ring(4, metre)], metre), false); // a courtyard
});
test('the small buildings of Lisbon are low', async () => {
  const heights = new Heights(new Uint8Array(await readFile(new URL('../web/heights-lisboa.bin', import.meta.url))));
  assert.ok([...heights.cells.values()].flat().filter(([, , h]) => h <= 3.5).length > 5000);
});

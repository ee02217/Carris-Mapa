import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { LAMP_ZOOM, packLamps, unpackLamps } from '../core/lamps.js';
import { KINDS, kindOf, packTree, unpackTree } from '../core/trees.js';

test('lamps come back where they were, within half a metre', () => {
  const places = [[124000.25, 100400.5], [124000.75, 100400.1], [124009.5, 100407.9], [124001.1, 100400.9]];
  const { first, at, blocks } = unpackLamps(packLamps(places));
  const back = Array.from({ length: at.length / 2 }, (_, i) => [first[0] + at[i * 2], first[1] + at[i * 2 + 1]]);
  for (const p of places) assert.ok(back.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1 / 256), `${p}`);
  assert.equal(blocks.reduce((n, b) => n + b.count, 0), 4);
  for (const { from, count, box } of blocks) for (let i = from; i < from + count; i++) assert.ok(at[i * 2] >= box[0] && at[i * 2] < box[2] && at[i * 2 + 1] >= box[1] && at[i * 2 + 1] < box[3]);
});
test('two lamps on one post become one', () => assert.equal(unpackLamps(packLamps([[5.5, 5.5], [5.501, 5.5]])).at.length, 2));
test('the lamps of Lisbon are in Lisbon', async () => {
  const { first, at } = unpackLamps(new Uint8Array(await readFile(new URL('../web/lamps-lisboa.bin', import.meta.url))));
  assert.ok(at.length / 2 > 60_000);
  const lon = ((first[0] + at[0]) / 2 ** LAMP_ZOOM) * 360 - 180;
  assert.ok(lon > -9.24 && lon < -9.08, `${lon}`);
});
test('the traffic lights of Lisbon are in Lisbon', async () => {
  const { first, at } = unpackLamps(new Uint8Array(await readFile(new URL('../web/signals-lisboa.bin', import.meta.url))));
  assert.ok(at.length / 2 > 500, `${at.length / 2}`);
  for (let i = 0; i < at.length; i += 2) {
    const lon = ((first[0] + at[i]) / 2 ** LAMP_ZOOM) * 360 - 180;
    assert.ok(lon > -9.24 && lon < -9.08, `${lon}`);
  }
});
test('a tree comes back with its kind, its height and its street', () => {
  assert.deepEqual(unpackTree(packTree({ kind: kindOf('Jacaranda mimosifolia'), height: 9.4, street: true })), { kind: KINDS.indexOf('jacaranda'), height: 10, street: true });
  assert.deepEqual(['Cupressus sempervirens', 'Cupressus macrocarpa', 'Pinus pinea', 'Celtis australis', 'Populus nigra', 'Populus nigra var. italica', 'Washingtonia robusta', 'Olea europaea', ''].map((s) => KINDS[kindOf(s)]),
    ['column', 'pine', 'pine', 'plane', 'plane', 'column', 'palm', 'small', 'leafy']);
});
test('the trees of Lisbon are in Lisbon', async () => {
  const { first, at, values } = unpackLamps(new Uint8Array(await readFile(new URL('../web/trees-lisboa.bin', import.meta.url))), 3);
  assert.ok(values.length > 70_000);
  for (let i = 0; i < values.length; i += 97) { const lon = ((first[0] + at[i * 2]) / 2 ** LAMP_ZOOM) * 360 - 180; assert.ok(lon > -9.25 && lon < -9.08, `${lon}`); }
});

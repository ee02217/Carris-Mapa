import assert from 'node:assert/strict';
import test from 'node:test';
import { PER_WALL, wallsOf } from '../core/walls.js';

// A tile written by hand, in the format of https://github.com/mapbox/vector-tile-spec
const varint = (n) => { const out = []; do { out.push((n % 128) + (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return out; };
const bytes = (field, data) => [field * 8 + 2, ...varint(data.length), ...data];
const number = (field, n) => [field * 8, ...varint(n)];
const words = (s) => [...Buffer.from(s)];
const zigzag = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const ring = (points) => {
  let [x, y] = [0, 0];
  const steps = points.map(([a, b]) => { const s = [zigzag(a - x), zigzag(b - y)]; [x, y] = [a, b]; return s; });
  return [9, ...steps[0], (steps.length - 1) * 8 + 2, ...steps.slice(1).flat(), 15].flatMap(varint);
};
const tile = (layer, points, tags, values) => Uint8Array.from(bytes(3, [
  ...bytes(1, words(layer)),
  ...bytes(2, [...bytes(2, tags), ...number(3, 3), ...bytes(4, ring(points))]),
  ...['render_height', 'render_min_height', 'hide_3d'].flatMap((k) => bytes(3, words(k))),
  ...values.flatMap((v) => bytes(4, v)), ...number(5, 4096),
]));
const rows = ({ walls }) => Array.from({ length: walls.length / PER_WALL }, (_, i) => [...walls.slice(i * PER_WALL, (i + 1) * PER_WALL - 1)]);
const SQUARE = [[10, 10], [50, 10], [50, 50], [10, 50]];

test('reads each wall of a building, with its heights', () => {
  assert.deepEqual(rows(wallsOf(tile('building', SQUARE, [0, 0, 1, 1], [number(5, 20), number(5, 3)]))), [
    [10, 10, 50, 10, 30, 200], [50, 10, 50, 50, 30, 200], [50, 50, 10, 50, 30, 200], [10, 50, 10, 10, 30, 200],
  ]);
});
test('uses the same height as the map where none is given', () => assert.equal(rows(wallsOf(tile('building', SQUARE, [], [])))[0][5], 60));
test('leaves out other layers and buildings hidden in 3D', () => {
  assert.equal(wallsOf(tile('water', SQUARE, [], [])).walls.length, 0);
  assert.equal(wallsOf(tile('building', SQUARE, [2, 0], [number(7, 1)])).walls.length, 0);
});
test('cuts walls at the edge of the tile, so the neighbour does not light them twice', () => {
  assert.deepEqual(rows(wallsOf(tile('building', [[4090, 10], [4110, 10], [4110, 50], [4090, 50]], [], []))).map((r) => r.slice(0, 4)), [
    [4090, 50, 4090, 10], [4090, 10, 4096, 10], [4096, 50, 4090, 50],
  ]);
});
test('puts the longest walls first and says how many there are of each length', () => {
  const { walls, blocks: [{ from, atLeast, box }] } = wallsOf(tile('building', [[0, 0], [5, 0], [5, 30], [0, 30]], [], []));
  assert.deepEqual([...walls.slice(0, 4)], [5, 0, 5, 30]);
  assert.equal(from, 0);
  assert.deepEqual(box, [0, 0, 5, 30, 60]);
  assert.deepEqual(atLeast, [4, 4, 2, 2, 2, 2, 2, 2, 0]);
});
test('puts walls of different places in blocks of their own', () => {
  const { walls, blocks } = wallsOf(tile('building', [[0, 0], [4000, 0], [4000, 40]], [], []));
  assert.equal(blocks.reduce((n, b) => n + b.atLeast[0], 0), 3);
  assert.deepEqual(blocks.map((b) => b.from), [0, 2]);
  assert.deepEqual([...walls.slice(2 * PER_WALL, 2 * PER_WALL + 4)], [4000, 0, 4000, 40]);
});
test('a damaged tile is an error, not an endless loop', () => assert.throws(() => wallsOf(tile('building', SQUARE, [], []).slice(0, 40)), /Damaged/));

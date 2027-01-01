import assert from 'node:assert/strict';
import test from 'node:test';
import { cellsIn, fromGrid, lineOf, markAlone, measure, onto, toGrid } from '../scripts/building-heights.js';

const grid = { width: 10, height: 10, box: [1000, 2000, 1010, 2010] }; // cells of 1 m
const square = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n]];

test('the national grid starts at its origin, and goes there and back', () => {
  const [x, y] = toGrid(-(8 + 7 / 60 + 59.19 / 3600), 39 + 40 / 60 + 5.73 / 3600);
  assert.ok(Math.hypot(x, y) < 0.001);
  const [lon, lat] = fromGrid(...toGrid(-9.1394, 38.7139));
  assert.ok(Math.abs(lon + 9.1394) < 1e-6 && Math.abs(lat - 38.7139) < 1e-6);
});
test('counts the cells of a building, without its courtyard', () => {
  let n = 0;
  cellsIn([square(1001, 2001, 1009, 2009), square(1003, 2003, 1005, 2005)], grid, () => n++);
  assert.equal(n, 64 - 4);
});
test('the height is roof minus ground, also on a slope, and a tree over the roof does not change it', () => {
  const ground = Float32Array.from({ length: 100 }, (_, i) => 50 + (i % 10));
  const surface = ground.map((g, i) => g + (i % 17 === 0 ? 25 : 12));
  const house = { rings: [square(1001, 2001, 1009, 2009)] };
  measure([house], { ...grid, surface, ground });
  const [, , size, median] = lineOf(house).split(',').map(Number);
  assert.deepEqual([size, median], [64, 12]);
});
test('a building outside the files, or too small to measure, gets no height', () => {
  const far = { rings: [square(5000, 5000, 5010, 5010)] }; const tiny = { rings: [square(1001, 2001, 1002, 2002)] };
  measure([far, tiny], { ...grid, surface: new Float32Array(100).fill(9), ground: new Float32Array(100) });
  assert.deepEqual([lineOf(far), lineOf(tiny)], [null, null]);
});
test('takes the ground under a surface that covers only part of it, and nothing from outside', () => {
  const values = Float32Array.from({ length: 100 }, (_, i) => i);
  assert.deepEqual([...onto({ width: 2, height: 2, box: [1008, 2000, 1010, 2002] }, values, grid)], [88, 89, 98, 99]);
  assert.deepEqual([...onto({ width: 2, height: 1, box: [1009, 2000, 1011, 2001] }, values, grid)], [99, NaN]);
  assert.equal(onto(grid, values, grid), values);
});
test('tells the small buildings that stand alone, and those under a tree', () => {
  const kiosk = { rings: [square(0, 0, 4, 4)], tall: [] }; const shop = { rings: [square(50, 0, 55, 5)] }; const house = { rings: [square(55, 0, 75, 20)] };
  markAlone([kiosk, shop, house], [[9, 2]]);
  assert.deepEqual([kiosk, shop, house].map((b) => [b.alone, b.shaded]), [[true, true], [false, false], [undefined, undefined]]);
  assert.match(lineOf(kiosk), /,16,,,,0,1,1$/); // too small to measure, but in the list
});

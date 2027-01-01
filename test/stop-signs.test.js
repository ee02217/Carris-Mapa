import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signOf } from '../web/stop-signs.js';

test('a stop has the sign of what stops there', () => {
  const isTram = (line) => line.endsWith('E');
  const sign = (id, ...lines) => signOf({ id, lines }, isTram);
  assert.equal(sign('1201', '28E'), 'tram');
  assert.equal(sign('1202', '728', '735'), 'bus');
  assert.equal(sign('1203', '15E', '728'), 'both');
  assert.equal(sign('cm:1201', 'cm:3001'), 'suburb');
  for (const kind of ['metro', 'train', 'fertagus', 'ferry', 'tram']) assert.equal(sign(`${kind}:X`, `${kind}:1`), kind);
});

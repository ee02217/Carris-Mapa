import test from 'node:test';
import assert from 'node:assert/strict';
import { isDark, isNight, nextTurn } from '../core/sun.js';

const LISBON = [-9.1385, 38.714];
const PORTO = [-8.614, 41.1465];
const at = Date.parse;

test('the map follows the sun, and a choice lasts until the next sunrise or sunset', () => {
  const noon = at('2026-12-30T12:00Z');
  const evening = at('2026-12-30T19:00Z');
  assert.equal(isDark(noon, LISBON, null), false);
  assert.equal(isDark(evening, LISBON, null), true);
  const light = { dark: false, until: nextTurn(evening, LISBON) }; // chosen in the evening
  assert.equal(isDark(at('2026-12-31T05:00Z'), LISBON, light), false);
  assert.equal(isDark(at('2026-12-31T19:00Z'), LISBON, light), true); // over by the next evening
  const dark = { dark: true, until: nextTurn(noon, LISBON) }; // chosen at noon
  assert.equal(isDark(at('2026-12-30T15:00Z'), LISBON, dark), true);
  assert.equal(isDark(at('2026-12-31T12:00Z'), LISBON, dark), false);
  assert.equal(isDark(noon, LISBON, { dark: true, until: noon + 1e10 }), false); // made with a wrong clock
});

test('a sunrise or sunset always comes within a day, and changes night to day or back', () => {
  for (const place of [LISBON, PORTO]) {
    for (let ms = at('2026-01-01T00:07Z'); ms < at('2028-01-01'); ms += 5 * 3_600_000) {
      const turn = nextTurn(ms, place);
      assert.ok(turn > ms && turn - ms < 16 * 3_600_000);
      assert.notEqual(isNight(turn, place), isNight(ms, place));
    }
  }
});

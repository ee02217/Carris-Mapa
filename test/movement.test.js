// Geometry here is synthetic and chosen to be awkward. It is not Carris data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShape, pointAt, toLatLon, toMetres } from '../core/shape.js';
import { Matcher } from '../core/matcher.js';
import { Track, VehicleTrack, opacityForAge } from '../core/playback.js';

const shapeOf = (pts) => buildShape(pts.map(([x, y]) => toLatLon(x, y)));
// Repeatable pseudo-random noise in [-1, 1].
const noise = (seed) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return (seed / 2147483648) * 2 - 1;
};
const fixAt = (shape, s, t, dx = 0, dy = 0) => {
  const p = pointAt(shape, s);
  const [lat, lon] = toLatLon(p.x + dx, p.y + dy);
  return { lat, lon, t };
};
function drive(shape, { from = 0, to = shape.length, speed = 6, every = 15, jitter = 0, seed = 7 }) {
  const rnd = noise(seed);
  const m = new Matcher(shape);
  const out = [];
  for (let s = from, t = 1000; s <= to; s += speed * every, t += every) {
    out.push({ true: s, ...m.push(fixAt(shape, s, t, rnd() * jitter, rnd() * jitter)) });
  }
  return out;
}

const outAndBack = shapeOf([[0, 0], [1000, 0], [1000, 6], [0, 6]]);
const figureEight = shapeOf([[0, 0], [600, 600], [600, 0], [0, 600]]);
// Goes round the same block twice before leaving.
const twiceRound = shapeOf([
  [-500, 0], [0, 0], [300, 0], [300, 300], [0, 300], [0, 0], [300, 0], [300, 300], [0, 300], [0, 800],
]);

test('projection round-trips to within a centimetre', () => {
  const [x, y] = toMetres(38.7139, -9.1334);
  const [lat, lon] = toLatLon(x, y);
  assert.ok(Math.abs(lat - 38.7139) < 1e-9 && Math.abs(lon + 9.1334) < 1e-9);
});

for (const [name, shape] of Object.entries({ outAndBack, figureEight, twiceRound })) {
  test(`${name}: progress follows the true path under 12 m of noise`, () => {
    for (let seed = 1; seed <= 20; seed++) {
      for (const p of drive(shape, { jitter: 12, seed }).slice(2)) {
        assert.ok(Math.abs(p.s - p.true) < 45, `seed ${seed}: at ${p.true.toFixed(0)} m, got ${p.s.toFixed(0)} m`);
      }
    }
  });
}

test('joining mid-route on a two-way street is settled by movement', () => {
  const run = drive(outAndBack, { from: 1400 });
  assert.equal(run[0].ambiguous, true);
  for (const p of run.slice(1)) assert.ok(Math.abs(p.s - p.true) < 5, `${p.true} vs ${p.s}`);
  assert.equal(run[2].ambiguous, false);
});

test('a reported bearing settles the first fix', () => {
  const west = new Matcher(outAndBack).push({ ...fixAt(outAndBack, 1406, 1), bearing: 270 });
  assert.ok(Math.abs(west.s - 1406) < 5);
  assert.equal(west.ambiguous, false);
});

test('small backward jumps hold position, a sustained run is accepted', () => {
  const line = shapeOf([[0, 0], [3000, 0]]);
  const m = new Matcher(line);
  m.push(fixAt(line, 500, 0));
  assert.ok(Math.abs(m.push(fixAt(line, 600, 15)).s - 600) < 1);
  assert.ok(Math.abs(m.push(fixAt(line, 560, 30)).s - 600) < 1);
  assert.ok(Math.abs(m.push(fixAt(line, 561, 45)).s - 600) < 1);
  assert.ok(Math.abs(m.push(fixAt(line, 562, 60)).s - 562) < 1);
});

test('detour shows raw GPS and rejoins with hysteresis', () => {
  const line = shapeOf([[0, 0], [3000, 0]]);
  const m = new Matcher(line);
  m.push(fixAt(line, 500, 0));
  const off = m.push(fixAt(line, 600, 15, 0, 200));
  assert.equal(off.mode, 'raw');
  assert.ok(Math.abs(off.y - 200) < 0.1);
  assert.equal(m.push(fixAt(line, 700, 30, 0, 60)).mode, 'raw');
  const back = m.push(fixAt(line, 800, 45, 0, 10));
  assert.equal(back.mode, 'shape');
  assert.ok(Math.abs(back.s - 800) < 1);
});

test('repeated and out-of-order fixes are ignored', () => {
  const m = new Matcher(outAndBack);
  assert.ok(m.push(fixAt(outAndBack, 100, 10)));
  assert.equal(m.push(fixAt(outAndBack, 200, 10)), null);
  assert.equal(m.push(fixAt(outAndBack, 200, 5)), null);
});

test('playback is continuous, never reverses and never passes the last fix', () => {
  const shape = shapeOf([[0, 0], [5000, 0]]);
  const track = new Track({ shape, delay: 30 });
  const fixes = [[0, 0], [20, 150], [35, 150], [70, 480], [80, 500], [110, 900]]
    .map(([t, s]) => ({ mode: 'shape', t, s, x: s, y: 0 }));
  let next = 0;
  let prev = null;
  for (let now = 0; now < 200; now += 0.1) {
    while (next < fixes.length && fixes[next].t + 4 <= now) track.push(fixes[next++], now); // 4 s in transit
    const p = track.at(now);
    if (!p) continue;
    const known = fixes[next - 1].s;
    assert.ok(p.s <= known + 1e-6, `ahead of the last real fix at ${now}`);
    if (prev != null) {
      assert.ok(p.s >= prev - 1e-6, `reversed at ${now}`);
      assert.ok(p.s - prev < 5, `jumped ${p.s - prev} m at ${now}`);
    }
    prev = p.s;
  }
  assert.equal(prev, 900);
});

test('old data fades, then goes; age is that of the last real fix', () => {
  assert.equal(opacityForAge(10), 1);
  assert.ok(opacityForAge(180) < 1 && opacityForAge(180) > 0.25);
  assert.equal(opacityForAge(300), 0);
  const track = new Track({ shape: outAndBack });
  track.push({ mode: 'shape', t: 100, s: 10, x: 0, y: 0 }, 101);
  assert.equal(track.at(145).age, 45);
});

test('a late fix is caught up smoothly, and history loads without distortion', () => {
  const shape = shapeOf([[0, 0], [5000, 0]]);
  const fix = (t, s) => ({ mode: 'shape', t, s, x: s, y: 0 });
  const track = new Track({ shape, delay: 100 });
  for (const f of [fix(0, 0), fix(40, 200), fix(80, 400)]) track.push(f); // history
  assert.ok(Math.abs(track.at(160).s - 300) < 1);
  assert.equal(track.at(200).waiting, true);
  track.push(fix(120, 600), 210); // should have been known by 180
  let prev = 400;
  for (let now = 210; now < 240; now += 0.1) {
    const { s } = track.at(now);
    assert.ok(s >= prev - 1e-6 && s - prev < 5);
    prev = s;
  }
  assert.equal(prev, 600);
});

test('a new trip starts only after the old one has finished playing', () => {
  const v = new VehicleTrack({ delay: 100 });
  const fix = (t, s) => ({ mode: 'shape', t, s, x: s, y: 0 });
  v.push({ trip: 'A' }, outAndBack, fix(0, 1900));
  v.push({ trip: 'A' }, outAndBack, fix(40, 2006));
  v.push({ trip: 'B' }, outAndBack, fix(80, 0));
  assert.equal(v.at(120).info.trip, 'A');
  assert.equal(v.at(185).info.trip, 'B');
  assert.equal(v.at(185).age, 105);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { announce, trainsOf } from '../scripts/metro-sim.js';
import { upcoming } from '../server/schedule.js';
import { MetroLive, readWaits } from '../server/metro-live.js';
import { placeOf, smooth } from '../web/metro.js';

const T = Date.UTC(2026, 11, 30, 13, 58, 20) / 1000;
const row = (id, dest, ...trains) => ({ stop_id: id, cais: 'x', hora: '20261230135816', comboio: trains[0][0], tempoChegada1: trains[0][1], comboio2: trains[1]?.[0], tempoChegada2: trains[1]?.[1] ?? '--', comboio3: trains[2]?.[0], tempoChegada3: trains[2]?.[1] ?? '--', destino: dest, sairServico: 0, UT: 2 });

/** The yellow line: Rato to Odivelas, a train every 5 minutes, every second one only to Campo Grande. */
function timetable() {
  const names = ['RA', 'MP', 'CU', 'CG', 'LU', 'OD'];
  const [times, leaves, trips, patterns] = [[], [], new Map(), []];
  const make = (stops, key) => {
    const p = { line: 'Am', key, dest: stops.at(-1), shape: `${key}-${stops.length}`, stops, at: stops.map((s) => 1000 * Math.abs(names.indexOf(s) - (key === 'up' ? 0 : 5))), runs: [] };
    patterns.push(p);
    return p;
  };
  const back = [...names].reverse();
  const ways = [make(names, 'up'), make(names.slice(0, 4), 'up'), make(back, 'down'), make(back.slice(2), 'down')];
  for (let k = 0; k < 200; k++) {
    for (const p of [ways[k % 2], ways[2 + (k % 2)]]) {
      // The short trips of both directions pass each station half way between two long ones.
      const begin = 6 * 3600 + k * 300 + (p === ways[3] ? 260 : 0);
      const run = { id: `${p.key}${k}`, pattern: p, first: times.length, service: 'all' };
      p.stops.forEach((_, i) => { times.push(begin + i * 130); leaves.push(begin + i * 130 + (i && i < p.stops.length - 1 ? 30 : 0)); });
      p.runs.push(run);
      trips.set(run.id, run);
    }
  }
  return {
    version: 'v', times, leaves, trips, lines: new Map([['Am', { patterns }]]),
    stops: new Map(names.map((id) => [id, { id, name: id, lines: new Map([['Am', new Set()]]) }])),
    services: new Map([['all', { days: Array(7).fill(true), from: '20200101', to: '20991231', exceptions: new Map() }]]),
  };
}

test('readings are taken with their own time, in winter, and in summer in UTC or Lisbon time', () => {
  const r = { ...row('CG', '43', ['5B', 100], ['6B', '--'], ['7X', 30]) };
  assert.deepEqual(readWaits({ resposta: [r] }, T), [{ station: 'CG', dest: 'OD', t: T - 4, trains: [['5B', T + 96]] }]); // no time, and a train of no line we know
  const summer = Date.UTC(2026, 6, 1, 13, 0, 0) / 1000; // 14:00 in Lisbon
  for (const hora of ['20260701130000', '20260701140000']) assert.equal(readWaits({ resposta: [{ ...r, hora }] }, summer)[0].t, summer);
});

test('old readings and strange answers place no train', () => {
  const live = new MetroLive({});
  const tt = timetable();
  assert.throws(() => live.take({ resposta: 'erro' }, tt, T));
  live.take({ resposta: [{ ...row('CG', '43', ['5B', 100]), hora: '20260823070234' }, { ...row('CG', '43', ['5B', 100]), hora: null }, row('CG', '99', ['5B', 100]), row('XX', '43', ['5B', 100])] }, tt, T);
  assert.deepEqual([[...live.lines(tt, T)], live.trains(tt, T).trains], [[], []]);
});

test('a train is before the first station that expects it, and the estimate ends when answers stop', () => {
  const live = new MetroLive({});
  const tt = timetable();
  live.take({ resposta: [row('CG', '43', ['5B', 54]), row('LU', '43', ['5B', 184]), row('OD', '48', ['6B', 900]), row('CU', '43', ['7B', 700]), row('MP', '43', ['7B', 570]), row('RA', '43', ['7B', 480])] }, tt, T); // half way of the 100 s from Cidade Universitária
  const { lines, trains: [train], patterns: [p] } = live.trains(tt, T);
  assert.deepEqual([lines, p.dest], [['Am'], 'OD']);
  const at = placeOf(p, train, T);
  assert.deepEqual([p.stops[at.from], p.stops[at.to], at.moving], ['CU', 'CG', true]);
  assert.ok(Math.abs(at.s - 2500) < 5);
  assert.deepEqual([...live.lines(tt, T + 50)], ['Am']);
  assert.equal(live.lines(tt, T + 70).size, 0); // from here on the timetable is all there is
  assert.deepEqual([live.trains(tt, T + 70).trains, live.approaching(tt, 'LU', T + 70)], [[], []]);
});

test('a line with readings from few of its platforms stays with the timetable', () => {
  const live = new MetroLive({});
  const tt = timetable();
  live.take({ resposta: [row('CG', '43', ['5B', 54]), row('LU', '43', ['5B', 184])] }, tt, T);
  assert.deepEqual([live.lines(tt, T).size, live.trains(tt, T).trains, live.approaching(tt, 'LU', T)], [0, [], []]);
});

test('times that contradict each other place no train, until they have agreed for a minute', () => {
  const live = new MetroLive({});
  const tt = timetable();
  const trips = trainsOf(tt, T);
  const lines = (now, change = (r) => r) => { const a = announce(trips, now); a.resposta.forEach((r, i) => change(r, i)); live.take(a, tt, now); return live.lines(tt, now).size; };
  const by = (r, seconds) => { for (const k of ['tempoChegada1', 'tempoChegada2', 'tempoChegada3']) if (r[k] !== '--') r[k] += seconds; };
  assert.equal(lines(T), 1);
  assert.equal(lines(T + 10, (r, i) => by(r, (i % 3) * 200)), 0); // as on 30 December at 17:21: some stations are minutes off
  assert.deepEqual([live.trains(tt, T + 10).trains, live.approaching(tt, 'CU', T + 10)], [[], []]);
  for (let s = 20; s <= 60; s += 10) assert.equal(lines(T + s, s === 20 ? (r, i) => by(r, (i % 3) * 200) : undefined), 0);
  let back = 60;
  while (!lines(T + (back += 10)) && back < 300);
  assert.ok(back >= 80 && back <= 100, String(back));
  assert.equal(lines(T + back + 10, (r) => by(r, 300)), 0); // all agree, but on something else than ten seconds ago
});

test('trains are followed through a day of delays, turning round, and trips that go less far', () => {
  const tt = timetable();
  const trips = trainsOf(tt, T, (first) => (first * 7919) % 100); // up to 100 s late
  const live = new MetroLive({});
  let compared = 0;
  for (let now = T; now < T + 3600; now += 10) {
    live.take(announce(trips, now), tt, now);
    if (now < T + 600) continue;
    const { patterns, trains } = live.trains(tt, now + 5);
    for (const trip of trips) {
      if (trip.leave[0] > now || trip.arrive.at(-1) < now + 5) continue;
      const id = `${trip.id}-${trip.pattern.key === 'up' ? 'OD' : 'RA'}`;
      const found = trains.filter((r) => r[0] === id);
      assert.equal(found.length, 1, `${id} at ${now - T}`);
      const p = patterns[found[0][1]];
      assert.equal(p.dest, trip.stops.at(-1), id);
      const real = [0, 0, trip.leave[0], ...trip.stops.flatMap((_, i) => (i ? [trip.arrive[i] - trip.leave[0], trip.leave[i] - trip.leave[0]] : [0, 0]))];
      const from = (q, r) => placeOf(q, r, now + 5).s - q.at.at(-1);
      assert.ok(Math.abs(from(p, found[0]) - from(trip.pattern, real)) < 120, `${id} at ${now - T}`);
      compared++;
    }
  }
  assert.ok(compared > 1000);
});

test('a station gives the announced times, then the timetable after the last of them', () => {
  const live = new MetroLive({});
  const tt = timetable();
  live.take({ resposta: [row('MP', '43', ['5B', 34]), row('CU', '43', ['5B', 164], ['6B', 400], ['7B', 1000]), row('RA', '43', ['6B', 200]), row('CG', '43', ['5B', 294]), row('LU', '43', ['5B', 424])] }, tt, T);
  const coming = live.approaching(tt, 'CU', T);
  assert.deepEqual(coming.map((c) => [c.id, c.eta - T, c.ends, c.then[0]]), [['5B-OD', 160, false, 'CG'], ['6B-OD', 396, false, 'CG'], ['7B-OD', 996, false, 'CG']]);
  const later = upcoming(tt, 'CU', coming, T).filter((d) => d.dest !== 'RA');
  assert.ok(later.length > 0 && later.every((d) => d.t > T + 996 + 60));
  assert.ok(upcoming(tt, 'CU', coming, T).some((d) => d.dest === 'RA' && d.t < T + 600)); // the other direction announced nothing
});

test('on the screen a train waits instead of sliding back, and catches up without a leap', () => {
  assert.equal(smooth(null, 500, 10), 500);
  assert.equal(smooth({ s: 500, time: 10 }, 450, 10.1), 500);
  assert.equal(smooth({ s: 5000, time: 10 }, 450, 10.1), 450); // far wrong
  assert.equal(smooth({ s: 500, time: 10 }, 600, 11), 525);
  assert.equal(smooth({ s: 500, time: 10 }, 900, 60), 900); // the page was hidden
});

test('it asks at most every 10 seconds, less often while the service fails, and logs a failure once', async () => {
  let calls = 0;
  const logged = [];
  const live = new MetroLive({ ask: async () => { calls++; throw new Error('HTTP 503'); }, log: { info() {}, error: (m) => logged.push(m) } });
  const tt = timetable();
  const again = async (after) => { live.asked = Date.now() - after; live.watch(tt); await new Promise((r) => setImmediate(r)); };
  live.watch(tt); live.watch(tt);
  await new Promise((r) => setImmediate(r));
  assert.equal(calls, 1);
  await again(11_000); assert.equal(calls, 1);
  await again(21_000); assert.equal(calls, 2);
  await again(61_000); assert.deepEqual([calls, logged.length], [3, 1]);
});

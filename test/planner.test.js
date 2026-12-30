// The networks here are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { network, plan, search, southBank } from '../core/planner.js';
import { toLatLon, toMetres } from '../core/shape.js';
import { planData } from '../server/plan.js';
import { Places } from '../web/places.js';

const at = (x, y) => { const [lat, lon] = toLatLon(x, y); return { lat, lon }; };
/** places: { id: [x, y] }; lines: [line, stops, seconds between stops, starts] */
function net(places, lines, start = 0) {
  const stops = Object.keys(places);
  return network([{
    data: { start, stops, patterns: lines.map(([line, own, pace, starts]) => [line, own[own.length - 1], null, own.map((s) => stops.indexOf(s)), [own.slice(1).map(() => pace)], starts.map((s) => [s, 0, `${line}@${s}`])]) },
    stopOf: (id) => ({ id, name: id, ...at(...places[id]) }),
  }]);
}
const lines = (way) => way.legs.map((l) => l.line).join('+');

test('one line: leaves in time for it, and says what comes later', () => {
  const n = net({ A: [0, 0], B: [3000, 0], C: [6000, 0] }, [['1', ['A', 'B', 'C'], 300, [600, 1200, 1800]]]);
  const [way, ...others] = plan(n, at(0, 100), at(6000, 100), 0);
  assert.equal(others.length, 0);
  assert.equal(lines(way), '1');
  assert.deepEqual([way.legs[0].board, way.legs[0].alight, way.legs[0].later], [600, 1200, [1200, 1800]]);
  const walk = Math.round(130 / 1.2);
  assert.deepEqual([way.leave, way.arrive, way.walk], [600 - 60 - walk, 1200 + walk, 2 * walk]);
  assert.equal(plan(n, at(0, 100), at(6000, 100), 3000).length, 0); // the last one has gone
});

test('a change leaves as late as the second vehicle allows, and never misses it', () => {
  const n = net({ A: [0, 0], B: [4000, 0], B2: [4000, 100], C: [4000, 5000] }, [['1', ['A', 'B'], 300, [100, 400, 700, 1000]], ['2', ['B2', 'C'], 300, [1500]]]);
  const [way] = plan(n, at(0, 0), at(4000, 5000), 0);
  assert.equal(lines(way), '1+2');
  assert.equal(way.legs[0].board, 700); // 400 would only mean waiting, and 1000 misses the 1500
  assert.ok(way.legs[0].alight + way.walks[1].seconds + 120 <= way.legs[1].board);
});

test('choices: fewest changes and least walking are offered when they really differ', () => {
  const n = net(
    { A: [0, 0], B: [4000, 0], C: [8000, 0], D: [0, 900], E: [8000, 900], F: [4000, 50] },
    [['fast', ['A', 'B'], 200, [900]], ['fast2', ['F', 'C'], 200, [1300]], ['slow', ['A', 'C'], 1500, [900]], ['far', ['D', 'E'], 300, [1300]]],
  );
  const ways = plan(n, at(0, 0), at(8000, 0), 0);
  assert.ok(ways.length >= 2 && ways.length <= 3);
  assert.ok(ways.some((w) => lines(w) === 'fast+fast2' && w.tags.includes('fastest')));
  const direct = ways.find((w) => lines(w) === 'slow');
  assert.ok(direct);
  const fewest = ways.filter((w) => w.tags.includes('changes'));
  assert.ok(fewest.every((w) => ways.every((o) => o === w || o.legs.length > w.legs.length)));
});

test('near places are walked to, and nothing is made up for far ones', () => {
  const n = net({ A: [0, 0], B: [5000, 0] }, [['1', ['A', 'B'], 300, [600]]]);
  const [way] = plan(n, at(0, 0), at(500, 0), 0);
  assert.equal(way.legs.length, 0);
  assert.deepEqual(plan(n, at(0, 0), at(20000, 9000), 0), []);
});

test('the earliest arrival is the true one, on random networks', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let compared = 0;
  for (let round = 0; round < 150; round++) {
    const places = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`S${i}`, [random() * 9000, random() * 9000]]));
    const names = Object.keys(places);
    const routes = Array.from({ length: 7 }, (_, i) => {
      const own = [...names].sort(() => random() - 0.5).slice(0, 5);
      return [`L${i}`, own, 100 + Math.floor(random() * 400), Array.from({ length: 5 }, () => Math.floor(random() * 5000)).sort((a, b) => a - b)];
    });
    const n = net(places, routes);
    const [from, to] = [n.stops[0], n.stops[1]];
    const walk = (a, b) => Math.round((Math.hypot(a.x - b.x, a.y - b.y) * 1.3) / 1.2);
    const near = (a, b, reach) => Math.hypot(a.x - b.x, a.y - b.y) <= reach;
    // Plainly try every ride after every other, up to four, by the same rules.
    let ready = new Map(n.stops.filter((s) => near(from, s, 1200)).map((s) => [s, walk(from, s) + 60]));
    let best = Infinity;
    for (let k = 0; k < 4; k++) {
      const arrived = new Map();
      for (const p of n.patterns) for (const trip of p.trips) for (let i = 0; i < 5; i++) {
        if (!(ready.get(p.stops[i]) <= trip.t[i])) continue;
        for (let j = i + 1; j < 5; j++) if (trip.t[j] < (arrived.get(p.stops[j]) ?? Infinity)) arrived.set(p.stops[j], trip.t[j]);
      }
      const next = new Map(ready);
      for (const [s, t] of arrived) {
        if (near(s, to, 1200)) best = Math.min(best, t + walk(s, to));
        for (const o of n.stops) if (o === s || near(s, o, 350)) { const r = t + 120 + (o === s ? 0 : walk(s, o)); if (r < (next.get(o) ?? Infinity)) next.set(o, r); }
      }
      ready = next;
    }
    const found = search(n, from, to, 0).map((rides) => { const r = rides[rides.length - 1]; return r.trip.t[r.j] + walk(r.pattern.stops[r.j], to); });
    assert.equal(Math.min(Infinity, ...found), best, `network ${round}`);
    if (best < Infinity) compared++;
    // And every way shown can really be travelled.
    for (const w of plan(n, from, to, 0)) {
      let t = w.leave;
      assert.ok(t >= 0);
      w.legs.forEach((l, k) => { assert.ok(t + w.walks[k].seconds <= l.board); assert.ok(l.alight > l.board); t = l.alight; });
      assert.ok(w.arrive >= t);
    }
  }
  assert.ok(compared > 50, `${compared}`);
});

test('the timetable sent: only trips of the day and hour, also past midnight', () => {
  const service = (days) => ({ days: Array(7).fill(days), from: '20260101', to: '20271231', exceptions: new Map() });
  const pattern = { line: '1', dest: 'B', shape: 'P', stops: ['A', 'B'], runs: [] };
  const times = Int32Array.from([36000, 36600, 36000, 36600, 86400 + 1800, 86400 + 2400, 79200, 79800]);
  pattern.runs.push({ id: 'ten', first: 0, service: 'on' }, { id: 'off', first: 2, service: 'off' }, { id: 'night', first: 4, service: 'on' }, { id: 'late', first: 6, service: 'on' });
  const tt = { times, leaves: null, services: new Map([['on', service(true)], ['off', service(false)]]), lines: new Map([['1', { patterns: [pattern] }]]) };
  const trips = (iso) => { const d = planData(tt, Date.parse(iso) / 3.6e6); return d.patterns.flatMap((p) => p[5].map(([s, , id]) => `${id} ${new Date((d.start + s) * 1000).toISOString().slice(5, 16)}`)); };
  assert.deepEqual(trips('2026-12-29T09:00Z'), ['ten 12-29T10:00']);
  assert.deepEqual(trips('2026-12-29T21:00Z'), ['late 12-29T22:00', 'night 12-30T00:30']); // the day before midnight still runs
  assert.deepEqual(trips('2026-12-30T00:00Z'), ['night 12-30T00:30']);
  assert.deepEqual(trips('2028-02-01T09:00Z'), []);
});

test('places: accents, small words, English names and house numbers', () => {
  const p = new Places('test');
  p.use({ kinds: ['area', 'sight', 'street', 'food'], places: [
    ['Belém', 0, 3870000, -920000], ['Café Castelo', 3, 3871000, -913000], ['Castelo de São Jorge', 1, 3871392, -913348, 'São Jorge Castle'],
    ['Rua Augusta', 2, 3871000, -913700], ['Avenida da Liberdade', 2, 3872000, -914500],
  ] });
  const first = (q) => p.find(q, 5)[0]?.name;
  assert.equal(first('belem'), 'Belém');
  assert.equal(first('castelo'), 'Castelo de São Jorge');
  assert.equal(first('jorge castle'), 'Castelo de São Jorge');
  assert.equal(first('Rua Augusta 100'), 'Rua Augusta');
  assert.equal(first('av liberdade'), 'Avenida da Liberdade');
  assert.equal(first('xyz'), undefined);
  assert.equal(p.find('castelo de', 5).length, 1); // still typing
  assert.equal(p.find('rua augusta', 5)[0].area, 'Belém');
});

test('nobody walks across the Tagus: the ferry is taken, or nothing is offered', () => {
  const sodre = { lat: 38.705, lon: -9.1455 };
  const cacilhas = { lat: 38.688, lon: -9.148 };
  for (const [lat, lon] of [[38.6942, -9.2271], [38.6949, -9.1985], [38.705, -9.1455], [38.707, -9.1336], [38.7139, -9.12], [38.7678, -9.099], [38.6916, -9.216], [41.15, -8.61], [41.13, -8.61]]) assert.equal(southBank({ lat, lon }), false, `${lat} ${lon}`);
  for (const [lat, lon] of [[38.6779, -9.2067], [38.7002, -9.006], [38.6476, -9.0958], [38.688, -9.148], [38.6742, -9.231], [38.6518, -9.0784], [38.6785, -9.1713]]) assert.equal(southBank({ lat, lon }), true, `${lat} ${lon}`);
  const river = (starts) => network([{
    data: { start: 0, stops: ['S', 'C'], patterns: [['CA', 'C', null, [0, 1], [[600]], starts.map((s) => [s, 0, `t${s}`])]] },
    stopOf: (id) => ({ id, name: id, ...(id === 'S' ? sodre : cacilhas) }),
  }]);
  const ways = plan(river([900]), sodre, cacilhas, 0);
  assert.deepEqual(ways.map(lines), ['CA']);
  assert.deepEqual(plan(river([]), sodre, cacilhas, 0), []);
});

// Where the trains of the Lisbon metro are, worked out from the waiting times it announces at
// each platform. The metro publishes no positions: a train is known to be between the last
// station that no longer expects it and the first one that does, and how far along follows from
// the seconds left. So this is an estimate, never GPS. See docs/metro-findings.md.
import { excerpt } from './metro-state.js';
import { lisbonSeconds } from './schedule.js';

const EVERY = 10_000; // milliseconds between looks: the metro renews its times about as often
const REST = 5 * 60_000; // the longest pause between looks while the service fails
const FRESH = 90; // seconds a reading of one platform is believed. Unused platforms keep readings for months
const VALID = 60; // seconds the trains are shown without a new answer
const LOST = 45; // seconds a train is kept when no platform expects it any more, half way along its line
const END = 30; // seconds a train stays at its last station, as in web/metro.js
const AHEAD = 90; // seconds before it leaves its first station that a train is sent to the page
const APART = 75; // seconds by which two stations may disagree about one train. At most 47 when all was well, minutes on 30 December at 17:21
const ROUND = 900; // seconds from which it is no disagreement, but the next round of the train
const ODD = 0.05; // share of such disagreements at which nothing on the line is believed
const CALM = 60; // seconds without them before the line is believed again
const ENOUGH = 0.5; // share of a line's platforms with a recent reading, below which its trains are not believed
const DWELL = 10; // seconds at a station at least

// The last letter of the number of a train -> our line, as in the sample of 30 December 2026.
const LINES = { A: 'Az', B: 'Am', C: 'Vd', D: 'Vm' };
// The numbers of the destinations, from infoDestinos/todos on the same day -> station.
const DESTINATIONS = {
  33: 'RB', 34: 'AS', 35: 'PO', 36: 'CM', 37: 'LA', 38: 'SS', 39: 'AV', 40: 'BC', 41: 'TP', 42: 'SP', 43: 'OD', 44: 'LU', 45: 'CG', 46: 'CP',
  48: 'RA', 50: 'TE', 51: 'AL', 52: 'AM', 53: 'MM', 54: 'CS', 56: 'BV', 57: 'CH', 59: 'MO', 60: 'AP',
};

/** Readings of the platforms not older than FRESH: [{ station, dest, t, trains: [[number, time of arrival]] }]. */
export function readWaits(answer, now) {
  const { resposta } = answer;
  if (!Array.isArray(resposta)) throw new Error(`no waiting times in the answer ${excerpt(answer)}`);
  const read = resposta.map((r) => {
    const [, y, mo, d, h, mi, s] = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(r.hora) ?? [];
    const trains = [[r.comboio, r.tempoChegada1], [r.comboio2, r.tempoChegada2], [r.comboio3, r.tempoChegada3]]
      .filter(([id, wait]) => typeof id === 'string' && LINES[id.at(-1)] && wait !== '' && wait != null && Number(wait) >= 0);
    return { station: r.stop_id, dest: DESTINATIONS[r.destino], t: y ? Date.UTC(y, mo - 1, d, h, mi, s) / 1000 : 0, trains };
  });
  // "hora" does not say whether it is UTC or Lisbon time. They differ in summer: take what is nearest to now.
  const newest = read.reduce((a, r) => Math.max(a, r.t), 0);
  const ahead = (((lisbonSeconds(now) - Math.floor(now)) % 86400) + 86400) % 86400;
  const shift = Math.abs(newest - ahead - now) < Math.abs(newest - now) ? ahead : 0;
  return read.map((r) => ({ ...r, t: r.t - shift, trains: r.trains.map(([id, wait]) => [id, r.t - shift + Number(wait)]) }))
    .filter((r) => Math.abs(now - r.t) <= FRESH);
}

/** One direction of a line, with the times between its stations at this time of day. */
class Way {
  constructor(timetable, pattern, all, clock) {
    const { times, leaves } = timetable;
    const away = (r) => { const d = Math.abs((times[r.first] % 86400) - clock); return Math.min(d, 86400 - d); };
    const { first } = pattern.runs.reduce((a, b) => (away(b) < away(a) ? b : a));
    Object.assign(this, { pattern, line: pattern.line, stops: pattern.stops, last: pattern.stops.length - 1 });
    this.index = new Map(pattern.stops.map((s, i) => [s, i]));
    this.run = pattern.stops.slice(1).map((_, i) => Math.max(20, times[first + i + 1] - leaves[first + i])); // from leaving station i to reaching the next
    this.dwell = pattern.stops.map((_, i) => Math.max(DWELL, leaves[first + i] - times[first + i]));
    // Where the timetable lets trains begin and end. Some go only part of the way.
    const same = all.filter((p) => p.stops.length > 1 && this.index.get(p.stops[0]) < this.index.get(p.stops.at(-1)));
    this.begins = new Set(same.map((p) => this.index.get(p.stops[0])));
    this.ends = new Set(same.map((p) => this.index.get(p.stops.at(-1))));
  }
  /** Seconds from reaching station a to reaching station b. */
  between(a, b) { let sum = 0; for (let i = a; i < b; i++) sum += this.dwell[i] + this.run[i]; return sum; }
}

/** Both directions of every line: line -> [Way, Way]. */
function waysOf(timetable, now) {
  const out = new Map();
  for (const [line, { patterns }] of timetable.lines) {
    const usable = patterns.filter((p) => p.at && p.runs.length);
    const longest = (list) => list.reduce((a, b) => (!a || b.stops.length > a.stops.length || (b.stops.length === a.stops.length && b.runs.length > a.runs.length) ? b : a), null);
    const there = longest(usable);
    if (!there) continue;
    const back = longest(usable.filter((p) => there.stops.indexOf(p.stops[0]) > there.stops.indexOf(p.stops.at(-1))));
    out.set(line, [there, back].filter(Boolean).map((p) => new Way(timetable, p, usable, lisbonSeconds(now))));
  }
  return out;
}

/** What the platforms say about each train: number -> its trips as [{ way, first, etas: Map(place on the way -> arrival) }], soonest first. */
function tripsOf(rows, ways) {
  const seen = new Map(); // number -> Map(way -> Map(place -> { eta, t }))
  for (const { station, dest, t, trains } of rows) {
    for (const [id, eta] of trains) {
      // The destination says the direction of the platform. The train itself may go less far.
      const way = ways.get(LINES[id.at(-1)])?.find(({ index, last }) => index.has(station) && index.has(dest)
        && (index.get(station) < index.get(dest) || (station === dest && index.get(station) === last)));
      if (!way) continue;
      if (!seen.has(id)) seen.set(id, new Map());
      const own = seen.get(id);
      if (!own.has(way)) own.set(way, new Map());
      const at = way.index.get(station);
      const known = own.get(way).get(at);
      if (!known || eta < known) own.get(way).set(at, eta); // some last stations have two platforms that say the same
    }
  }
  const out = new Map();
  const checks = new Map(); // line -> { pairs, odd }: how often two stations in a row agree about a train
  for (const [id, own] of seen) {
    const trips = [];
    for (const [way, etas] of own) {
      let trip = null;
      let before = null;
      for (const [at, eta] of [...etas].sort((a, b) => a[0] - b[0])) {
        // Stations behind the train may expect it too: on its next round.
        const usual = before && way.between(before[0], at);
        const off = before && Math.abs(eta - before[1] - usual);
        const odd = off > APART && off < ROUND;
        if (off < ROUND && before) {
          if (!checks.has(way.line)) checks.set(way.line, { pairs: 0, odd: 0 });
          checks.get(way.line).pairs++;
          if (odd) checks.get(way.line).odd++;
        }
        if (!trip || eta <= before[1] || eta - before[1] > 2 * usual + 300) trips.push(trip = { way, first: at, etas: new Map() });
        trip.etas.set(at, eta);
        if (odd) for (const t of trips.slice(trip.etas.size === 1 ? -2 : -1)) t.odd = true;
        before = [at, eta];
      }
    }
    out.set(id, trips.sort((a, b) => a.etas.get(a.first) - b.etas.get(b.first)));
  }
  return { trips: out, checks };
}

export class MetroLive {
  /** @param ask gets an answer of the metro's service, see MetroState */
  constructor({ ask, log = console }) {
    Object.assign(this, { ask, log, asked: -Infinity, busy: false, failures: 0, error: null });
    this.forget();
  }
  /** The newest answer as it came, while it is new enough to use for something else, or null. */
  recent(now = Date.now()) { return this.answer && now - this.answer.at < 30_000 ? this.answer.value : null; }
  forget() {
    this.version = null;
    this.t = 0; // time of the newest reading
    this.rows = new Map();
    this.trips = new Map();
    this.enough = new Set(); // lines with enough readings
    this.doubted = new Map(); // line -> when its stations last contradicted each other
    this.legs = new Map(); // number -> where the train is: see #follow
    this.past = new Map(); // number -> the trip it has just ended
  }

  /** Looks again when it is time. Nobody waits for it. */
  watch(timetable) {
    if (!timetable || this.busy || Date.now() - this.asked < Math.min(REST, EVERY * 2 ** this.failures)) return;
    this.asked = Date.now();
    this.busy = true;
    this.ask('tempoEspera/Estacao/todos').then((answer) => {
      this.take(answer, timetable, Date.now() / 1000);
      if (this.error) this.log.info('Lisbon metro waiting times: answers again');
      this.error = null;
      this.failures = 0;
    }).catch((e) => {
      const message = e.cause?.message ?? e.message;
      if (message !== this.error) this.log.error(`Lisbon metro waiting times: ${message}`);
      this.error = message;
      this.failures = Math.min(5, this.failures + 1);
    }).finally(() => { this.busy = false; });
  }

  /** Takes in one answer. */
  take(answer, timetable, now) {
    const rows = readWaits(answer, now);
    this.answer = { value: answer, at: now * 1000 };
    if (this.version !== timetable.version || now - this.t > VALID) this.forget(); // nobody was looking for a while
    this.version = timetable.version;
    const ways = waysOf(timetable, now);
    this.t = rows.reduce((a, r) => Math.max(a, r.t), this.t);
    const old = this.rows;
    this.rows = new Map(); // "line station direction" -> reading
    for (const r of rows) {
      for (const line of new Set(r.trains.map(([id]) => LINES[id.at(-1)]))) {
        const way = ways.get(line)?.find(({ index }) => index.get(r.station) < index.get(r.dest));
        if (way) this.rows.set(`${line} ${r.station} ${way.pattern.key}`, r);
      }
    }
    // With only a few platforms left, trains would be missing or misplaced: then the timetable is the better answer.
    for (const [line, list] of ways) {
      const all = list.reduce((n, { last }) => n + last, 0);
      if ([...this.rows.keys()].filter((k) => k.startsWith(`${line} `)).length < ENOUGH * all) ways.delete(line);
    }
    const { trips, checks } = tripsOf(rows, ways);
    // The same station should not change its mind about a train by minutes either.
    for (const [key, { t, trains }] of this.rows) {
      const earlier = old.get(key);
      const check = checks.get(key.split(' ')[0]);
      if (!check || !earlier || earlier.t === t) continue;
      for (const [id, eta] of trains) {
        const known = earlier.trains.find(([other]) => other === id);
        const off = known && Math.abs(eta - known[1]);
        if (!known || off >= ROUND) continue;
        check.pairs++;
        if (off > APART) check.odd++;
      }
    }
    for (const [line, { pairs, odd }] of checks) if (odd > 1 && odd > pairs * ODD) this.doubted.set(line, now);
    this.enough = new Set([...ways.keys()].filter((line) => !(now - this.doubted.get(line) < CALM)));
    this.trips = trips;
    for (const id of [...trips.keys(), ...this.legs.keys()]) {
      // Nothing placed by times that contradict each other is kept for later either.
      if (this.enough.has(LINES[id.at(-1)])) continue;
      trips.delete(id);
      this.legs.delete(id);
      this.past.delete(id);
    }
    for (const trips of this.trips.values()) trips.forEach((trip, i) => { trip.end = this.#endOf(trip, trips[i + 1]); });
    for (const id of new Set([...this.legs.keys(), ...this.trips.keys()])) this.#follow(id, this.trips.get(id)?.[0], now);
    for (const [id, leg] of this.past) if (leg.until < now) this.past.delete(id);
  }

  #reading(way, at) { return this.rows.get(`${way.line} ${way.stops[at]} ${way.pattern.key}`); }

  /** The last station of a trip. The metro gives it for the platform only, so it follows from where the train is expected and where not. */
  #endOf({ way, etas }, next) {
    const [at, eta] = [...etas].at(-1);
    const nearest = (i) => { while (i < way.last && !way.ends.has(i)) i++; return i; };
    if (next && next.way !== way) {
      // Where it is expected first on the way back, it turns round.
      const turn = way.index.get(next.way.stops[next.first]);
      if (turn >= at) return nearest(turn);
    }
    for (let i = at + 1; i < way.last; i++) {
      // Later trains are expected there, and this one is not.
      const trains = this.#reading(way, i)?.trains;
      if (trains?.length === 3 && trains.every(([, t]) => t > 0) && trains[2][1] > eta + way.between(at, i) + 60) return way.ends.has(at) ? at : nearest(i);
    }
    return way.last;
  }

  /** Brings the place of one train up to date with the trip it is on now, or without any. */
  #follow(id, trip, now) {
    const before = this.legs.get(id);
    if (!trip || trip.odd) { // not expected anywhere, or stations disagree about this one
      if (!before) return;
      // The last station does not announce arrivals, so on the way there no platform expects it.
      const until = before.next >= before.end - 1 ? before.arrive[before.end] + END : before.seen + LOST;
      if (until < now) this.legs.delete(id);
      return;
    }
    const { way, first: next, etas, end } = trip;
    const same = before && before.way.pattern === way.pattern && next >= before.next && next <= before.end + 1 ? before : null;
    if (before && !same) {
      const until = before.next >= before.end - 1 ? before.arrive[before.end] + END : 0;
      if (until > now) this.past.set(id, { ...before, until });
    }
    const eta = etas.get(next);
    // It begins here if it has just turned round, or if it would have to be at an earlier station that does not expect it.
    const seen = this.#reading(way, next - 1)?.t; // when the station before was last heard of
    const begins = next === 0 || (way.begins.has(next) && (before ? !same : seen && eta - now > way.run[next - 1] + 60));
    const start = same ? same.start : begins ? next : 0;
    const arrive = [];
    const leave = [];
    if (next > start) {
      const known = same?.next === next ? same.leave[next - 1] : seen ? (same ? seen : now) : Infinity; // without a reading there, it may be further back still
      leave[next - 1] = Math.min(known, eta - way.run[next - 1]);
      for (let i = next - 1; i >= start; i--) {
        arrive[i] = same?.arrive[i] <= leave[i] - DWELL ? same.arrive[i] : leave[i] - way.dwell[i];
        if (i > start) leave[i - 1] = same?.leave[i - 1] < arrive[i] ? same.leave[i - 1] : arrive[i] - way.run[i - 1];
      }
    }
    for (let i = next; i <= end; i++) {
      arrive[i] = etas.get(i) ?? leave[i - 1] + way.run[i - 1];
      if (i === next && same?.next === next) arrive[i] = Math.min(arrive[i], Math.max(same.arrive[i], arrive[i] - 60)); // standing there: it arrived before
      // It leaves in time to reach the next station when announced.
      leave[i] = etas.has(i + 1) ? Math.max(arrive[i] + DWELL, etas.get(i + 1) - way.run[i]) : arrive[i] + way.dwell[i];
      if (etas.has(i + 1)) leave[i] = Math.min(leave[i], etas.get(i + 1) - 1);
      if (i === start) leave[i] = arrive[i] = Math.max(arrive[i], etas.get(i) ?? 0);
    }
    this.legs.set(id, { way, start, end, next, arrive, leave, seen: now });
  }

  /** The lines whose trains are known now. The others are shown by timetable. */
  lines(timetable, now = Date.now() / 1000) {
    if (timetable?.version !== this.version || now - this.t > VALID) return new Set();
    return new Set([...this.legs.values()].map((l) => l.way.line).filter((line) => this.enough.has(line)));
  }

  /** The trains now, written as in trainsBetween(), with the lines they stand for. */
  trains(timetable, now = Date.now() / 1000) {
    const lines = this.lines(timetable, now);
    const patterns = [];
    const numbers = new Map();
    const trains = [];
    if (lines.size) {
      for (const [id, leg] of [...this.past, ...this.legs]) {
        const { way, start, end, arrive, leave } = leg;
        if (leave[start] > now + AHEAD || arrive[end] + END < now) continue;
        const key = `${way.pattern.key} ${start} ${end}`;
        if (!numbers.has(key)) {
          numbers.set(key, patterns.length);
          const { line, shape, stops, at } = way.pattern;
          patterns.push({ line, dest: timetable.stops.get(stops[end])?.name ?? null, shape, stops: stops.slice(start, end + 1), at: at.slice(start, end + 1).map(Math.round) });
        }
        const begin = Math.round(leave[start]);
        const row = [nameOf(id, way), numbers.get(key), begin, 0, 0];
        for (let i = start + 1; i <= end; i++) row.push(Math.round(arrive[i]) - begin, Math.round(i === end ? arrive[i] : leave[i]) - begin);
        trains.push(row);
      }
    }
    return { version: this.version, t: this.t, lines: [...lines], patterns, trains };
  }

  /** The trains a station announces, soonest first, like approaching() for the buses. */
  approaching(timetable, station, now = Date.now() / 1000) {
    const lines = this.lines(timetable, now);
    const out = [];
    for (const [id, trips] of this.trips) {
      for (const [k, { way, etas, end }] of trips.entries()) {
        const at = way.index.get(station);
        const eta = etas.get(at);
        if (eta == null || eta < now - 30 || !lines.has(way.line)) continue;
        out.push({
          id: k ? null : nameOf(id, way), // null while it is still on an earlier trip
          line: way.line, dest: timetable.stops.get(way.stops[end])?.name ?? null, eta: Math.round(eta), t: this.t, ends: at >= end,
          then: way.stops.slice(at + 1, end + 1), // where it goes from here
        });
      }
    }
    return out.sort((a, b) => a.eta - b.eta);
  }
}

/** A train going the other way is another one on the map, as it is in the timetable. */
const nameOf = (id, way) => `${id}-${way.stops[way.last]}`;

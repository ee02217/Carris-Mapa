// Live vehicles: takes in the feed, snaps it, and answers what the page asks.
import { Matcher } from '../core/matcher.js';
import { PathChooser } from '../core/paths.js';
import { AGEING } from '../core/playback.js';
import { driven, nearestRun } from './learn.js';
import { lisbonSeconds, runsOn, serviceDays } from './schedule.js';
import { patternFor, possiblePatterns } from './timetable.js';

const HISTORY = 300; // seconds of positions kept, so a new visitor sees movement at once
const MAX_AHEAD = 30; // seconds a vehicle clock may run ahead of ours
const GRACE = 30_000; // one failed download is no outage: the page still has two minutes to play
const FROZEN = 180; // seconds without a single new position in the whole city (normally under 60 to 90)

export class LiveState {
  /**
   * @param {Set<string>|null} only line numbers to follow, or null for all
   * @param {number} spacing seconds between the positions of a vehicle that are used: more would only be more to send
   * @param {number} ahead how many stops past its last position a vehicle may be estimated to be
   * @param {object|null} collector is given every stretch between two stops that was driven, see learn.js
   */
  constructor({ only = null, ahead = 1, spacing = 0, collector = null } = {}) {
    this.collector = collector;
    this.only = only;
    this.ahead = ahead;
    this.spacing = spacing;
    this.vehicles = new Map();
    this.version = null;
    this.newest = 0; // time of the newest position from any vehicle
    this.seq = 0; // grows with every feed that brought something new
    this.pace = new Pace();
    this.stretches = new Stretches();
    this.epoch = Date.now().toString(36); // tells pages apart from an earlier run of the server
  }

  ingest(feed, timetable, now) {
    if (timetable.version !== this.version) {
      this.vehicles.clear();
      this.version = timetable.version;
      this.epoch = `${Date.now().toString(36)}${this.seq}`;
    }
    const seq = this.seq + 1;
    this.pace.age(now);
    this.stretches.now = now;
    for (const v of feed.vehicles) {
      if (v.timestamp && v.timestamp - now <= MAX_AHEAD) this.newest = Math.max(this.newest, v.timestamp);
      const line = timetable.routes.get(v.trip?.routeId);
      if (!line || (this.only && !this.only.has(line))) continue;
      const { latitude: lat, longitude: lon } = v.position ?? {};
      const t = v.timestamp;
      if (lat == null || lon == null || !t) continue;
      if (now - t > AGEING.removeAt || t - now > MAX_AHEAD) continue; // some entries are years old
      const id = v.vehicle?.id ?? v.entityId;
      let state = this.vehicles.get(id);
      if (!state) this.vehicles.set(id, (state = { id, legs: [], t: 0, seq: 0 }));
      if (t <= state.t) continue;

      let leg = state.legs[state.legs.length - 1];
      if (t - state.t < this.spacing && leg?.of === v.trip.tripId) continue;
      // A vehicle standing still may report any direction.
      const position = { lat, lon, t, bearing: v.position.speed > 1 ? v.position.bearing : undefined };
      const possible = leg?.of === v.trip.tripId && leg.line === line ? null : possiblePatterns(timetable, v.trip);
      let m;
      if (possible ? possible.length > 1 : leg.paths) {
        // Not in the timetable, and its line has several paths: find out which fits.
        const paths = possible ? new PathChooser(possible.map((pattern) => ({ pattern, geometry: timetable.shapes.get(pattern.shape).geometry }))) : leg.paths;
        const { pattern, result, fitting } = paths.push(position);
        const dests = [...new Set(fitting.map((o) => o.pattern.dest))];
        const dest = dests.length > 2 ? null : dests.sort().join(' / '); // both, while either is possible
        if (possible || leg.pattern !== pattern) {
          // A new trip, or it turns out to be on another path: go on as a new leg.
          const part = possible ? 0 : leg.part + 1;
          leg = { of: v.trip.tripId, part, trip: part ? `${v.trip.tripId}#${part}` : v.trip.tripId, line, pattern, first: null, dest, shape: pattern.shape, paths, fixes: [] };
          state.legs.push(leg);
        }
        Object.assign(leg, { fitting, dest });
        m = result;
      } else if (possible) {
        const { pattern, first } = patternFor(timetable, v.trip) ?? { pattern: null, first: null };
        const shape = pattern && timetable.shapes.get(pattern.shape);
        leg = {
          of: v.trip.tripId, trip: v.trip.tripId, line, pattern, first,
          dest: pattern?.dest ?? null,
          shape: shape ? pattern.shape : null,
          matcher: shape ? new Matcher(shape.geometry) : null,
          fixes: [],
        };
        state.legs.push(leg);
      }
      m ??= leg.matcher?.push({ ...position, expected: expectedAt(timetable, leg, t) });
      const fix = {
        seq, t, s: m?.mode === 'shape' ? +m.s.toFixed(1) : null, lat: +lat.toFixed(6), lon: +lon.toFixed(6),
        stop: timetable.stops.has(v.stopId) ? v.stopId : null,
      };
      const before = leg.fixes[leg.fixes.length - 1];
      this.pace.learn(timetable, leg, before, fix);
      const rows = driven(timetable, leg, before, fix);
      this.stretches.learn(rows);
      this.collector?.add(leg, rows);
      leg.against = against(leg, before, fix);
      // STCP does not send the last stop, so take it from the place on the route.
      if (v.stopId === undefined && fix.s != null && leg.pattern?.at) fix.stop = leg.pattern.stops[lastReached(leg.pattern.at, fix.s)] ?? null;
      fix.next = towardsNextStop(timetable, leg, fix, { ahead: this.ahead, pace: this.pace.of(line), stretches: this.stretches });
      // The demo makes up its own delays, because its trips run at any hour.
      if (v.demoLate !== undefined) leg.late = v.demoLate;
      else if (fix.s != null) leg.late = lateness(timetable, leg, fix);
      else if (leg.matcher || leg.paths) leg.late = null; // off its route: nothing to compare with
      leg.fixes.push(fix);
      state.t = t;
      state.seq = seq;
      this.seq = seq;
    }
    for (const [id, state] of this.vehicles) {
      if (now - state.t > AGEING.removeAt) { this.vehicles.delete(id); continue; }
      for (const leg of state.legs) if (now - leg.fixes[0].t > HISTORY) leg.fixes = leg.fixes.filter((f) => now - f.t <= HISTORY);
      state.legs = state.legs.filter((l) => l.fixes.length);
    }
  }

  /** The lowest number of a feed we still hold positions of. A page that is further behind gets everything. */
  oldest() {
    let first = this.seq;
    for (const { legs } of this.vehicles.values()) for (const { fixes } of legs) if (fixes[0]?.seq < first) first = fixes[0].seq;
    return first - 1;
  }

  /** Positions that arrived after `after`, or everything we hold when it is 0. */
  snapshot(after = 0) {
    const out = [];
    for (const { id, legs, seq } of this.vehicles.values()) {
      if (seq <= after) continue;
      const fresh = [];
      for (const { trip, line, dest, shape, late, fixes } of legs) {
        const f = fixes.filter((x) => x.seq > after);
        if (f.length) fresh.push({ trip, line, dest, shape, late: late ?? null, fixes: f.map((x) => [x.t, x.s, x.lat, x.lon, x.stop, ...(x.next ?? [])]) });
      }
      out.push({ id, legs: fresh });
    }
    return out;
  }

  /** False when most trips on the road are not in the timetable: it is then not the one being run today. */
  timetableFits(timetable) {
    let known = 0;
    for (const { legs } of this.vehicles.values()) if (timetable.trips.has(legs[legs.length - 1]?.of)) known++;
    return this.vehicles.size < 20 || known >= this.vehicles.size / 2;
  }

  /** Vehicles whose trip still has to reach this stop, nearest first. */
  approaching(timetable, stopId, now) {
    const out = [];
    for (const { id, legs } of this.vehicles.values()) {
      const leg = legs[legs.length - 1];
      if (!leg?.pattern || !leg.pattern.stops.includes(stopId) || leg.against > WRONG_WAY) continue;
      const fix = leg.fixes[leg.fixes.length - 1];
      if (now - fix.t > AGEING.fadeTo) continue; // too old to promise anything
      const next = nextVisit(leg.pattern, fix, stopId);
      if (!next) continue;
      out.push({
        id, trip: leg.trip, line: leg.line, dest: leg.dest, stopsAway: next.stopsAway, t: fix.t, late: leg.late ?? null,
        ends: next.index === leg.pattern.stops.length - 1, // nobody can board here
        eta: arrival(timetable, leg, fix, next.index, this.pace.of(leg.line), this.stretches),
        ...(!surely(leg, stopId) && { maybe: true }),
      });
    }
    return out.sort((a, b) => (a.eta ?? Infinity) - (b.eta ?? Infinity) || a.stopsAway - b.stopsAway);
  }

  /**
   * The stops a vehicle still has to reach, as [stop, estimated arrival or null], and a third item,
   * 1, where it may end or turn off before, with the time
   * of the position they are worked out from. The same estimates as in approaching(). About 1 in
   * 100 vehicles drives the opposite way of the trip it sends: then `against` is true, and no stops.
   */
  nextStops(timetable, id, now) {
    const leg = this.vehicles.get(id)?.legs.at(-1);
    const fix = leg?.fixes.at(-1);
    if (!fix) return null;
    const out = { trip: leg.trip, t: fix.t, stops: [] };
    if (leg.against > WRONG_WAY) return { ...out, against: true };
    if (!leg.pattern) return out;
    const { stops } = leg.pattern;
    const old = now - fix.t > AGEING.fadeTo; // too old to promise anything
    const reached = reachedStop(leg.pattern, fix);
    if (reached == null) return out;
    const pace = this.pace.of(leg.line);
    for (let i = reached + 1; i < stops.length; i++) {
      out.stops.push([stops[i], old ? null : arrival(timetable, leg, fix, i, pace, this.stretches), ...(surely(leg, stops[i]) ? [] : [1])]);
    }
    return out;
  }
}

/**
 * False while the vehicle may still be on another path of its line that ends or turns off before this stop.
 * The stop has to be ahead on that path too: a loop may begin at the stop where another path of it ends.
 */
function surely({ fitting }, stopId) {
  return !fitting?.some(({ pattern: { stops, at }, s }) => stops.indexOf(stopId, s != null && at ? lastReached(at, s) + 1 : 0) < 0);
}

const WRONG_WAY = 150; // metres driven back along its path before we stop believing the trip a vehicle says it is on
/**
 * Metres driven against the direction of its trip. Driving on takes them off again, and so does reaching
 * the first stop: it was on its way there to begin the trip. A leap is a corrected position, not driving.
 */
function against({ pattern, against: before = 0 }, a, b) {
  if (a?.s == null || b.s == null) return before;
  if (b.s < (pattern?.at?.[0] ?? 0) + AT_START) return 0;
  const on = b.s - a.s;
  if (on < -(22 * (b.t - a.t) + 50)) return before;
  return Math.min(2 * WRONG_WAY, Math.max(0, before - on)); // at most this much, so that it is soon believed again
}

const ARRIVED = 15; // a stop counts as reached from this many metres before it
const AT_START = 60; // metres from the first stop within which a vehicle has not left yet

/** Where the timetable puts this trip at time t, in metres along its path, or undefined when not known. */
function expectedAt({ times }, { pattern, first }, t) {
  if (!pattern?.at || first == null) return undefined;
  const { at } = pattern;
  let clock = lisbonSeconds(t);
  if (clock - times[first] < -43200) clock += 86400; // a trip of yesterday, after midnight
  if (clock <= times[first]) return at[0];
  let i = 0;
  while (i + 1 < at.length && times[first + i + 1] <= clock) i++;
  if (i + 1 === at.length) return at[i];
  return at[i] + ((at[i + 1] - at[i]) * (clock - times[first + i])) / (times[first + i + 1] - times[first + i]);
}

const BELIEVABLE = 3600; // seconds; further off than this it is running some other trip than it says

/**
 * Seconds behind its own timetable at its last GPS position, negative when ahead, or null when
 * that cannot be known. Measured at the time of the position, never at the estimated place.
 */
export function lateness(timetable, leg, fix) {
  const at = leg.pattern?.at;
  if (!at || leg.first == null || fix.s == null) return null;
  const { times } = timetable;
  const reached = lastReached(at, fix.s);
  if (reached === at.length - 1) return leg.late ?? null; // arrived: standing there makes it no later
  const left = runSeconds(timetable, leg, fix, at.length - 1, fix.t);
  if (left == null) return null;
  // Its service day is today's or, after midnight, yesterday's.
  const service = timetable.services.get(timetable.trips.get(leg.of ?? leg.trip)?.service);
  const due = times[leg.first + at.length - 1] - left;
  const late = serviceDays(fix.t).filter(({ date }) => runsOn(service, date)).map(({ start }) => fix.t - start - due)
    .reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a), Infinity);
  if (Math.abs(late) > BELIEVABLE) return null;
  if (late < 0 && reached < 1) return null; // waiting to leave, maybe a little way from the first stop
  return Math.round(late);
}

const HALF_LIFE = 1200; // seconds after which what we learnt counts half
const TRUST = 1800; // seconds of driving before a line is judged mostly by its own vehicles

/**
 * How long vehicles really take compared with the timetable, learnt from the last
 * few positions of all of them: 0.9 means a tenth less time than planned.
 */
export class Pace {
  constructor() { this.all = { real: 0, plan: 0 }; this.lines = new Map(); this.t = null; }

  age(now) {
    const k = this.t == null ? 1 : 0.5 ** (Math.max(0, now - this.t) / HALF_LIFE);
    this.t = now;
    for (const x of [this.all, ...this.lines.values()]) { x.real *= k; x.plan *= k; }
  }

  learn(timetable, leg, a, b) {
    const at = leg.pattern?.at;
    if (!at || leg.first == null || a?.s == null || b.s == null || b.s < a.s || b.t - a.t > 90) return;
    if (a.s < at[0] + 100 || b.s > at[at.length - 1] - 100) return; // waiting at either end says nothing about driving
    const left = runSeconds(timetable, leg, a, at.length - 1, a.t);
    if (left == null) return;
    const plan = left - runSeconds(timetable, leg, b, at.length - 1, b.t);
    const real = b.t - a.t;
    if (plan > 10 * real) return; // not driving, but a corrected position
    if (!this.lines.has(leg.line)) this.lines.set(leg.line, { real: 0, plan: 0 });
    for (const x of [this.all, this.lines.get(leg.line)]) { x.real += real; x.plan += plan; }
  }

  of(line) {
    const general = (this.all.real + TRUST) / (this.all.plan + TRUST);
    const own = this.lines.get(line);
    const ratio = own ? (own.real + TRUST * general) / (own.plan + TRUST) : general;
    return Math.min(1.6, Math.max(0.6, ratio));
  }
}

const FADE = 2400; // seconds after which a vehicle's time on a stretch counts half
const PLAN = 0.5; // the timetable, at the pace of the line, counts as much as this many vehicles
const LONGEST = 600; // seconds; one vehicle that broke down must not hold up all others

/** How long the last vehicles of any line took from one stop to the next: a jam shows here first. */
export class Stretches {
  constructor() { this.known = new Map(); this.now = 0; }

  /** @param rows as driven() in learn.js gives them */
  learn(rows) {
    for (const { from, to, seconds } of rows) {
      const key = `${from}>${to}`;
      const { count, sum } = this.of(key) ?? { count: 0, sum: 0 };
      this.known.set(key, { count: count + 1, sum: sum + Math.min(seconds, LONGEST), t: this.now });
    }
  }

  of(key) {
    const x = this.known.get(key);
    if (!x) return null;
    const k = 0.5 ** (Math.max(0, this.now - x.t) / FADE);
    return { count: x.count * k, sum: x.sum * k };
  }

  /** Seconds a stretch should take, where the timetable at the pace of the line says `plan`. */
  expect(from, to, plan) {
    const x = this.of(`${from}>${to}`);
    return x ? (PLAN * plan + x.sum) / (PLAN + x.count) : plan;
  }
}

function lastReached(at, s) {
  let passed = -1;
  while (passed + 1 < at.length && at[passed + 1] <= s + ARRIVED) passed++;
  return passed;
}

/** For the estimate of where it is now: [metres of the next stop, seconds to get there, seconds until it leaves], or null. */
export function towardsNextStop(timetable, leg, fix, { ahead = 1, pace = 1, stretches = null } = {}) {
  const at = leg.pattern?.at;
  if (fix.s == null || !at) return null;
  const reached = lastReached(at, fix.s);
  if (reached + 1 >= at.length) return null; // end of the trip
  const index = Math.min(reached + ahead, at.length - 1);
  const seconds = driveSeconds(timetable, leg, fix, index, pace, stretches);
  if (seconds == null) return null;
  return [+at[index].toFixed(1), Math.max(1, Math.round(seconds)), Math.round(waitAtStart(timetable, leg, fix))];
}

/** Seconds until a vehicle still at its first stop leaves: at its timetabled time, not before. 0 for all others. */
export function waitAtStart({ times }, { pattern: { at }, first }, fix) {
  if (first == null || fix.s >= at[0] + AT_START || lastReached(at, fix.s) > 0) return 0;
  const early = times[first] - lisbonSeconds(fix.t);
  return Math.max(0, ((early % 86400) + 129600) % 86400 - 43200);
}

/** When a vehicle should reach the stop at this place in its list, or null when that cannot be told. An estimate. */
export function arrival(timetable, leg, fix, index, pace, stretches = null) {
  const run = driveSeconds(timetable, leg, fix, index, pace, stretches);
  return run == null ? null : Math.round(fix.t + waitAtStart(timetable, leg, fix) + run);
}

/** Seconds from the vehicle's position to a stop: stretch by stretch, by the last vehicles there and the pace of its line. */
function driveSeconds(timetable, leg, fix, index, pace, stretches) {
  const first = runFor(timetable, leg, fix, fix.t);
  if (first == null) return null;
  const { stops, at } = leg.pattern;
  const { i, part } = placeBetween(at, fix.s);
  let seconds = 0;
  for (let j = i + 1; j <= index; j++) {
    const plan = (timetable.times[first + j] - timetable.times[first + j - 1]) * pace;
    seconds += (stretches ? stretches.expect(stops[j - 1], stops[j], plan) : plan) * (j === i + 1 ? 1 - part : 1);
  }
  return seconds;
}

/** Place in its list of the last stop reached, -1 before the first, or null when that is not known. */
function reachedStop({ stops, at }, fix) {
  if (fix.s != null && at) return lastReached(at, fix.s);
  const passed = stops.indexOf(fix.stop); // no usable path: rely on the stop the feed says was passed
  return passed < 0 ? null : passed;
}

/** Which visit to the stop comes next, and how many stops away it is. */
export function nextVisit(pattern, fix, stopId) {
  const passed = reachedStop(pattern, fix);
  if (passed == null) return null;
  const index = pattern.stops.indexOf(stopId, passed + 1);
  return index < 0 ? null : { index, stopsAway: index - passed };
}

/**
 * Seconds from the vehicle's position to a stop, at the pace of the timetable for
 * this trip, or for the same pattern at the nearest time of day. An estimate.
 */
export function runSeconds(timetable, leg, fix, index, now) {
  const first = runFor(timetable, leg, fix, now);
  if (first == null) return null;
  const { times } = timetable;
  const { i, part } = placeBetween(leg.pattern.at, fix.s);
  const here = times[first + i] + (times[first + i + 1] - times[first + i]) * part;
  return Math.max(0, times[first + index] - here);
}

/** Where the times to go by begin in the timetable: of this trip, or of the nearest one on its pattern. Null when there are none. */
function runFor(timetable, leg, fix, now) {
  const { at, stops, runs } = leg.pattern;
  if (fix.s == null || !at || !runs.length) return null;
  const { times } = timetable;
  const first = leg.first ?? nearestRun(timetable, leg.pattern, now);
  const n = stops.length;
  return n > 3 && times[first + n - 1] - times[first] < 60 ? null : first; // line 770 has no real times
}

/** Which stretch this place on the path is in, and how far into it, from 0 to 1. */
function placeBetween(at, s) {
  let i = 0;
  while (i + 2 < at.length && at[i + 1] <= s) i++;
  const span = at[i + 1] - at[i];
  return { i, part: span > 0 ? Math.min(1, Math.max(0, (s - at[i]) / span)) : 0 };
}

const smallHours = (t) => { const s = lisbonSeconds(t); return s > 1.5 * 3600 && s < 5 * 3600; };

/**
 * Polls once for everybody, and only while somebody is watching. With `always`, it goes on
 * when nobody is, every so many milliseconds, except in the small hours when little runs.
 */
export class LivePoller {
  constructor({ store, state, source, every = 5000, idleAfter = 30_000, always = null, resting = () => smallHours(Date.now() / 1000), log = console }) {
    Object.assign(this, { store, state, source, every, idleAfter, always, resting, log });
    this.lastWatched = 0;
    this.running = false;
    this.lastOk = null;
    this.error = null;
    this.ready = null;
    this.failures = 0;
  }

  /** 'starting' before the first answer, 'ok', 'down' when the feed cannot be read, or 'frozen' when it answers with old positions only. */
  get status() {
    if (!this.lastOk && !this.error) return 'starting';
    if (!this.lastOk || (this.error && Date.now() - this.lastOk > GRACE)) return 'down';
    return Date.now() / 1000 - this.state.newest > FROZEN ? 'frozen' : 'ok';
  }

  /** Call on every request for live data. Resolves once there is a first answer. */
  watch() {
    const alone = !this.watched;
    this.lastWatched = Date.now();
    if (!this.running) this.start();
    else if (alone) this.wake?.(); // somebody came: do not let them wait for the next slow look
    return this.ready;
  }

  get watched() { return Date.now() - this.lastWatched < Math.max(this.idleAfter, this.every); }

  /** Call now and then to poll with nobody watching. */
  collect() { if (this.always && !this.resting()) this.start(); }

  start() {
    if (this.running) return;
    this.running = true;
    this.ready = this.poll();
    this.loop();
  }

  async loop() {
    await this.ready;
    while (this.watched || (this.always && !this.resting())) {
      // While the feed is failing, ask less and less often, up to once a minute.
      const every = this.watched ? this.every : this.always;
      await new Promise((r) => { this.wake = r; setTimeout(r, Math.min(60_000, every * 2 ** Math.min(this.failures, 6))); });
      await this.poll();
    }
    this.running = false;
  }

  async poll() {
    try {
      if (!this.store.current) {
        if (!this.store.error) return; // still loading, which is no failure
        throw new Error(this.store.error);
      }
      const feed = await this.source(this.store.current);
      this.state.ingest(feed, this.store.current, Date.now() / 1000);
      this.lastOk = Date.now();
      this.error = null;
      this.failures = 0;
    } catch (e) {
      this.failures++;
      this.error = e.cause?.message ?? e.message;
      this.log.error(`Live feed: ${this.error}`);
    }
  }
}

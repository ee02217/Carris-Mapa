// Works out ways to get from one place to another by timetable. It runs in the page,
// so where somebody is and where they go stays with them.
//
// The method is RAPTOR: round 1 finds every stop that can be reached with one vehicle,
// round 2 with two, and so on, each time at the earliest arrival.
import { toMetres } from './shape.js';

const DETOUR = 1.3; // streets are about this much longer than a straight line
const SPEED = 1.2; // metres a second on foot, an unhurried pace
const EARLY = 60; // be at the first stop this many seconds before
const CHANGE = 120; // seconds to spare between two vehicles
const RIDES = 4; // vehicles at most
const REACH = 1200; // metres in a straight line to the first stop and from the last
const FAR = 2500; // the same, where there is no stop that near
const HOP = 350; // and between two vehicles
const LONG_WALK = 30 * 60; // seconds: up to here, walking all the way is offered too

export const walkSeconds = (metres) => Math.round((metres * DETOUR) / SPEED);

// The middle of the Tagus, west to east. Nobody walks across: the bridges are closed to walkers.
const TAGUS = [[-9.32, 38.67], [-9.23, 38.684], [-9.2, 38.686], [-9.17, 38.692], [-9.145, 38.697], [-9.12, 38.7], [-9.08, 38.72], [-9.06, 38.78], [-9, 38.85]];
/** True south of the Tagus. In Porto never: its bridges can be walked. */
export function southBank({ lat, lon }) {
  let i = 1;
  while (i < TAGUS.length - 1 && TAGUS[i][0] < lon) i++;
  const [[a, from], [b, to]] = [TAGUS[i - 1], TAGUS[i]];
  return lat < from + ((to - from) * Math.min(1, Math.max(0, (lon - a) / (b - a))));
}
/** Metres in a straight line, or Infinity with the river between. */
const distance = (a, b) => (a.south === b.south ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity);

/**
 * Prepares what the server sent for searching.
 * @param parts [{ data: see server/plan.js, stopOf: id -> { id, name, lat, lon }, prefix? }], prefix going before its line and stop IDs
 */
export function network(parts) {
  const stops = [];
  const patterns = [];
  for (const { data, stopOf, prefix = '' } of parts) {
    const base = stops.length;
    for (const id of data.stops) {
      const s = stopOf(prefix + id);
      const [x, y] = s ? toMetres(s.lat, s.lon) : [NaN, NaN]; // unknown: near nothing, so never used
      stops.push({ id: prefix + id, name: s?.name ?? '', lat: s?.lat, lon: s?.lon, x, y, south: s ? southBank(s) : false, visits: [], near: [] });
    }
    for (const [line, dest, shape, own, paces, trips] of data.patterns) {
      const pattern = {
        line: prefix + line, dest, shape: shape == null ? null : prefix + shape, stops: own.map((i) => stops[base + i]),
        trips: trips.map(([first, pace, id]) => {
          let t = data.start + first;
          return { id, t: [t, ...paces[pace].map((s) => (t += s))] };
        }),
      };
      pattern.stops.forEach((s, i) => s.visits.push([pattern, i]));
      patterns.push(pattern);
    }
  }
  const cells = new Map();
  const cell = (x, y) => `${Math.floor(x / HOP)} ${Math.floor(y / HOP)}`;
  for (const s of stops) { const k = cell(s.x, s.y); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s); }
  for (const s of stops) {
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      for (const o of cells.get(cell(s.x + dx * HOP, s.y + dy * HOP)) ?? []) {
        const d = distance(o, s);
        if (o !== s && d <= HOP) s.near.push([o, d]);
      }
    }
  }
  return { stops, patterns };
}

/** Stops around a place, with the seconds to walk there. */
function around(net, place, reach) {
  const all = net.stops.map((stop) => [stop, distance(stop, place)]);
  let own = all.filter(([, d]) => d <= reach);
  if (!own.length) own = all.filter(([, d]) => d <= FAR);
  return new Map(own.map(([stop, d]) => [stop, walkSeconds(d)]));
}

/** The first trip of a pattern to leave its i-th stop at `t` or later. Trips may overtake, so all are looked at. */
function firstTrip(pattern, i, t) {
  let best = null;
  for (const trip of pattern.trips) if (trip.t[i] >= t && (!best || trip.t[i] < best.t[i])) best = trip;
  return best;
}

/** For each number of vehicles, the rides that arrive first, when more vehicles also mean arriving earlier. */
export function search(net, from, to, depart, { reach = REACH, hop = HOP, without = null } = {}) {
  const out = around(net, to, reach);
  const arrival = new Map(); // stop -> earliest arrival so far
  const ready = new Map(); // stop -> earliest moment one can board there so far
  let marked = new Map(); // stop -> { t, last }: when one can board, and the ride before
  for (const [stop, walk] of around(net, from, reach)) {
    const t = depart + walk + EARLY;
    marked.set(stop, { t, last: null });
    ready.set(stop, t);
  }
  let goal = Infinity;
  const found = [];
  for (let round = 0; round < RIDES && marked.size; round++) {
    const use = new Map(); // pattern -> the first of its stops where one can board
    for (const stop of marked.keys()) {
      for (const [pattern, i] of stop.visits) if (pattern.line !== without && !(use.get(pattern) <= i)) use.set(pattern, i);
    }
    const arrived = new Map();
    for (const [pattern, begin] of use) {
      let trip = null;
      let on = null; // where that trip was boarded
      for (let i = begin; i < pattern.stops.length; i++) {
        const stop = pattern.stops[i];
        if (trip) {
          const t = trip.t[i];
          if (t < (arrival.get(stop) ?? Infinity) && t < goal) {
            arrival.set(stop, t);
            arrived.set(stop, { pattern, trip, i: on.i, j: i, before: on.last });
          }
        }
        const here = marked.get(stop);
        if (here && (!trip || here.t <= trip.t[i])) {
          const next = firstTrip(pattern, i, here.t);
          if (next && (!trip || next.t[i] < trip.t[i])) { trip = next; on = { i, last: here.last }; }
        }
      }
    }
    let best = null;
    for (const [stop, ride] of arrived) {
      const walk = out.get(stop);
      if (walk === undefined) continue;
      const t = ride.trip.t[ride.j] + walk;
      if (t < goal) { goal = t; best = ride; }
    }
    if (best) {
      const rides = [];
      for (let r = best; r; r = r.before) rides.unshift({ pattern: r.pattern, trip: r.trip, i: r.i, j: r.j });
      found.push(rides);
    }
    marked = new Map();
    const reachable = (stop, t, last) => {
      if (t >= (ready.get(stop) ?? Infinity)) return;
      ready.set(stop, t);
      marked.set(stop, { t, last });
    };
    for (const [stop, ride] of arrived) {
      const t = ride.trip.t[ride.j] + CHANGE;
      reachable(stop, t, ride);
      for (const [other, d] of stop.near) if (d <= hop) reachable(other, t + walkSeconds(d), ride);
    }
  }
  return found;
}

/** Turns rides into a journey with less waiting and less walking, arriving no later. */
function journey(rides, from, to, depart) {
  rides = rides.map((r) => ({ ...r }));
  const last = rides[rides.length - 1];
  // Get off where the walk is short, if that costs less time than it saves effort.
  const cost = (j) => last.trip.t[j] + 1.5 * walkSeconds(distance(last.pattern.stops[j], to));
  for (let j = last.i + 1; j < last.pattern.stops.length; j++) if (cost(j) < cost(last.j)) last.j = j;
  // Leave as late as still catches the next vehicle.
  for (let k = rides.length - 2; k >= 0; k--) {
    const r = rides[k];
    const next = rides[k + 1];
    const latest = next.trip.t[next.i] - CHANGE - walkSeconds(distance(r.pattern.stops[r.j], next.pattern.stops[next.i]));
    for (const trip of r.pattern.trips) if (trip.t[r.j] <= latest && trip.t[r.i] > r.trip.t[r.i]) r.trip = trip;
  }
  // Board the same vehicle at the stop nearest to the start.
  const first = rides[0];
  const toStop = (i) => walkSeconds(distance(from, first.pattern.stops[i]));
  for (let i = 0; i < first.j; i++) if (toStop(i) < toStop(first.i) && depart + toStop(i) + EARLY <= first.trip.t[i]) first.i = i;

  const legs = rides.map(({ pattern, trip, i, j }) => ({
    line: pattern.line, dest: pattern.dest, shape: pattern.shape, stops: pattern.stops.slice(i, j + 1), all: pattern.stops, i, j, trip: trip.id,
    board: trip.t[i], alight: trip.t[j],
    later: pattern.trips.map((x) => x.t[i]).filter((t) => t > trip.t[i]).sort((a, b) => a - b).slice(0, 3),
  }));
  const places = [from, ...legs.flatMap((l) => [l.stops[0], l.stops[l.stops.length - 1]]), to];
  const walks = [];
  for (let k = 0; k < places.length; k += 2) walks.push({ from: places[k], to: places[k + 1], seconds: walkSeconds(distance(places[k], places[k + 1])) });
  return {
    legs, walks, walk: walks.reduce((n, w) => n + w.seconds, 0),
    leave: legs[0].board - walks[0].seconds - EARLY, arrive: legs[legs.length - 1].alight + walks[walks.length - 1].seconds,
  };
}

const MINUTE = 60;
const effort = (j) => j.arrive + 6 * MINUTE * Math.max(0, j.legs.length - 1) + 0.5 * j.walk;
const same = (a, b) => a.legs.map((l) => l.line).join() === b.legs.map((l) => l.line).join();

/**
 * Up to three ways to go, the most sensible first. Each may carry tags, which are true
 * of the ways shown: 'fastest', 'changes' (fewest) and 'walk' (least).
 * @param from,to { lat, lon }
 * @param {number} depart unix seconds
 */
export function plan(net, from, to, depart) {
  const place = ({ lat, lon }) => { const [x, y] = toMetres(lat, lon); return { lat, lon, x, y, south: southBank({ lat, lon }) }; };
  from = place(from);
  to = place(to);
  const seconds = walkSeconds(distance(from, to));
  const onFoot = { legs: [], walks: [{ from, to, seconds }], walk: seconds, leave: depart, arrive: depart + seconds };

  const all = [];
  const collect = (options) => {
    for (const rides of search(net, from, to, depart, options)) {
      const j = journey(rides, from, to, depart);
      if (j.walk < 0.8 * seconds) all.push(j); // else one may as well walk
    }
  };
  collect({});
  collect({ reach: 400, hop: 120 });
  if (all.length) {
    const best = all.reduce((a, b) => (effort(b) < effort(a) ? b : a));
    for (const line of new Set(best.legs.map((l) => l.line))) collect({ without: line });
  }
  all.sort((a, b) => effort(a) - effort(b));
  const ways = [];
  for (const j of all) if (!ways.some((w) => same(w, j) && w.walk <= j.walk + 2 * MINUTE)) ways.push(j);

  const chosen = [];
  if (ways.length) {
    const [best] = ways;
    const slowest = best.arrive + Math.max(15 * MINUTE, 0.6 * (best.arrive - depart));
    const fair = ways.filter((j) => j.arrive <= slowest && j.walk <= best.walk + 15 * MINUTE);
    const least = (f) => fair.reduce((a, b) => (f(b) < f(a) ? b : a));
    const add = (j) => { if (chosen.length < 3 && !chosen.includes(j)) chosen.push(j); };
    add(best);
    const direct = least((j) => j.legs.length);
    if (direct.legs.length < best.legs.length) add(direct);
    const lazy = least((j) => j.walk);
    if (lazy.walk <= best.walk - 3 * MINUTE) add(lazy);
    const quick = least((j) => j.arrive);
    if (quick.arrive <= best.arrive - 2 * MINUTE) add(quick);
    // Another line is a real choice only if no way shown is at least as good in every respect.
    const worse = (j) => chosen.some((c) => c.arrive <= j.arrive - 10 * MINUTE && c.legs.length <= j.legs.length && c.walk <= j.walk);
    for (const j of fair) if (!worse(j) && !chosen.some((c) => same(c, j))) add(j);
  }
  if (seconds <= LONG_WALK || !chosen.length && seconds <= 2 * LONG_WALK) {
    if (chosen.length === 3) chosen.pop();
    if (!chosen.length || onFoot.arrive <= chosen[0].arrive + 2 * MINUTE) chosen.unshift(onFoot); else chosen.push(onFoot);
  }
  return tag(chosen);
}

function tag(ways) {
  if (ways.length < 2) return ways.map((w) => ({ ...w, tags: [] }));
  const alone = (f, list) => { // the one that is really better, if there is one
    const [a, b] = [...list].sort((x, y) => f(x) - f(y));
    return a && (!b || f(b) - f(a) >= 1) ? a : null;
  };
  const rides = ways.filter((w) => w.legs.length); // walking has no changes, but is no answer to that
  const fastest = alone((w) => Math.round(w.arrive / 60), ways);
  const changes = rides.length > 1 ? alone((w) => w.legs.length, rides) : null;
  const walk = rides.length > 1 ? alone((w) => Math.round(w.walk / 60), rides) : null;
  return ways.map((w) => ({ ...w, tags: [w === fastest && 'fastest', w === changes && 'changes', w === walk && 'walk'].filter(Boolean) }));
}
